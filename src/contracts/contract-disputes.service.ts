import { BadRequestException, ForbiddenException, Injectable, Logger, NotFoundException } from '@nestjs/common';
import { PrismaService } from '../prisma/prisma.service';
import { NotificationsService } from '../notifications/notifications.service';
import { ContractsService } from './contracts.service';
import { confirmationDueAt, dueLabel } from './confirmation';
import { DISPUTE_REASONS, supportUserIds } from './disputes';
import { OpenDisputeDto } from './dto/open-dispute.dto';

/**
 * Problemas reportados tras marcarse la entrega (antes de eso existe
 * "Cancelar"). Mientras uno está abierto, el contrato queda DISPUTED: no se
 * cierra solo ni genera comisión. Se resuelve así:
 *  - quien lo reportó lo retira → vuelve a "Por confirmar" con plazo nuevo;
 *  - si lo reportó el solicitante: él confirma, o el ofertante cancela sin cobro;
 *  - soporte decide (completar o cancelar).
 */
@Injectable()
export class ContractDisputesService {
  private readonly logger = new Logger(ContractDisputesService.name);

  constructor(
    private readonly prisma: PrismaService,
    private readonly notifications: NotificationsService,
    private readonly contracts: ContractsService,
  ) {}

  async open(userId: string, contractId: string, dto: OpenDisputeDto) {
    const { profile, contract, isRequester } = await this.party(userId, contractId);
    const allowed: readonly string[] = isRequester ? DISPUTE_REASONS.REQUESTER : DISPUTE_REASONS.PROVIDER;
    if (!allowed.includes(dto.reason)) throw new BadRequestException('Ese motivo no aplica para ti en este contrato');
    const description = dto.description.trim();
    if (description.length < 10) throw new BadRequestException('Cuéntanos qué pasó (mínimo 10 caracteres)');

    const dispute = await this.prisma.$transaction(async (tx) => {
      const { count } = await tx.serviceContract.updateMany({
        where: { id: contractId, status: 'PENDING_CONFIRMATION' },
        data: { status: 'DISPUTED', confirmationDueAt: null },
      });
      if (count === 0) throw new BadRequestException('Solo puedes reportar un problema mientras el servicio está por confirmar');
      return tx.contractDispute.create({ data: { contractId, openedById: profile.id, reason: dto.reason, description } });
    });

    await this.notifications.notify({
      profileId: isRequester ? contract.providerId : contract.requesterId,
      type: 'CONTRACT_DISPUTED',
      title: 'Reportaron un problema',
      body: `${profile.displayName} reportó un problema con "${contract.code}": ${description.slice(0, 140)}`,
      entityType: 'contract',
      entityId: contractId,
    });
    await this.notifySupport(contract.code, contractId, profile.displayName);
    return dispute;
  }

  /** Quien reportó el problema lo da por resuelto: el contrato vuelve a "Por confirmar". */
  async withdraw(userId: string, contractId: string) {
    const { profile, contract, isRequester } = await this.party(userId, contractId);
    const open = await this.prisma.contractDispute.findFirst({ where: { contractId, resolvedAt: null } });
    if (!open) throw new BadRequestException('Este contrato no tiene un problema abierto');
    if (open.openedById !== profile.id) throw new ForbiddenException('Solo quien reportó el problema puede retirarlo');

    const now = new Date();
    const dueAt = confirmationDueAt(now);
    await this.prisma.$transaction(async (tx) => {
      const { count } = await tx.serviceContract.updateMany({
        where: { id: contractId, status: 'DISPUTED' },
        data: { status: 'PENDING_CONFIRMATION', confirmationDueAt: dueAt, confirmationReminders: 0 },
      });
      if (count === 0) throw new BadRequestException('El contrato cambió de estado; vuelve a cargarlo');
      await tx.contractDispute.updateMany({
        where: { contractId, resolvedAt: null },
        data: { resolvedAt: now, resolvedById: profile.id, resolution: 'WITHDRAWN' },
      });
    });
    await this.notifications.notify({
      profileId: isRequester ? contract.providerId : contract.requesterId,
      type: 'DISPUTE_RESOLVED',
      title: 'Retiraron el problema',
      body: `${profile.displayName} dio por resuelto el problema de "${contract.code}". ${isRequester ? 'El solicitante tiene' : 'Tienes'} hasta el ${dueLabel(dueAt)} para confirmar.`,
      entityType: 'contract',
      entityId: contractId,
    });
    return { status: 'PENDING_CONFIRMATION', confirmationDueAt: dueAt };
  }

  /** Soporte decide. COMPLETE devenga la comisión; CANCEL no. */
  async resolveBySupport(userId: string, disputeId: string, outcome: 'COMPLETE' | 'CANCEL', note: string) {
    const dispute = await this.prisma.contractDispute.findUnique({ where: { id: disputeId }, include: { contract: true } });
    if (!dispute) throw new NotFoundException('Reporte no encontrado');
    if (dispute.resolvedAt) throw new BadRequestException('Este reporte ya se resolvió');
    const agent = await this.prisma.userProfile.findUnique({ where: { authorizaUserId: userId }, select: { id: true } });
    // Nadie decide un caso en el que es parte
    if (agent && [dispute.contract.requesterId, dispute.contract.providerId].includes(agent.id)) {
      throw new ForbiddenException('Eres parte de este contrato: debe resolverlo otra persona de soporte');
    }
    const text = note.trim().slice(0, 1000);
    const close = { by: agent?.id ?? null, note: text };
    if (outcome === 'COMPLETE') {
      await this.contracts.complete(dispute.contract, { from: ['DISPUTED'], resolution: 'SUPPORT_COMPLETED', ...close });
    } else {
      await this.contracts.cancelDisputed(dispute.contract, { resolution: 'SUPPORT_CANCELLED', ...close });
    }
    for (const profileId of [dispute.contract.requesterId, dispute.contract.providerId]) {
      await this.notifications.notify({
        profileId,
        type: 'DISPUTE_RESOLVED',
        title: outcome === 'COMPLETE' ? 'Soporte cerró el servicio' : 'Soporte canceló el contrato',
        body: `"${dispute.contract.code}": ${text}`,
        entityType: 'contract',
        entityId: dispute.contractId,
      });
    }
    return { ok: true };
  }

  private async party(userId: string, contractId: string) {
    const profile = await this.prisma.userProfile.findUnique({ where: { authorizaUserId: userId } });
    if (!profile) throw new NotFoundException('Perfil no encontrado');
    const contract = await this.prisma.serviceContract.findUnique({ where: { id: contractId } });
    if (!contract) throw new NotFoundException('Contrato no encontrado');
    const isRequester = contract.requesterId === profile.id;
    if (!isRequester && contract.providerId !== profile.id) throw new ForbiddenException('No eres parte de este contrato');
    return { profile, contract, isRequester };
  }

  private async notifySupport(code: string, contractId: string, who: string) {
    const ids = supportUserIds();
    if (!ids.length) {
      this.logger.warn(`Problema reportado en ${code} y no hay soporte configurado (SHOTRA_SUPPORT_USER_IDS)`);
      return;
    }
    const agents = await this.prisma.userProfile.findMany({ where: { authorizaUserId: { in: ids } }, select: { id: true } });
    for (const a of agents) {
      await this.notifications.notify({
        profileId: a.id, type: 'CONTRACT_DISPUTED', title: 'Soporte: problema reportado',
        body: `${who} reportó un problema con "${code}".`, entityType: 'support', entityId: contractId,
      });
    }
  }
}

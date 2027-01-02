import { Injectable, NotFoundException, BadRequestException, ConflictException } from '@nestjs/common';
import { PrismaService } from '../prisma/prisma.service';
import { CreateProposalDto } from './dto/create-proposal.dto';
import { ContractsService } from '../contracts/contracts.service';
import { NotificationsService } from '../notifications/notifications.service';
import { expiryReason } from '../requests/request-expiry';
import { canSeeRequest } from '../requests/direct-request';
import { isBlockedPair } from '../safety/blocks';
import { PROVIDER_REPUTATION_SELECT } from '../ratings/reputation';
import { ROUTE_BUSY_CONTRACT } from '../routes/route-rules';

/** Fecha propuesta: en el futuro (con 1 h de margen) y a menos de un año. */
export function parseProposedAt(iso?: string, now = new Date()): Date | null {
  if (!iso) return null;
  const at = new Date(iso);
  if (Number.isNaN(at.getTime())) throw new BadRequestException('La fecha propuesta no es válida');
  if (at.getTime() < now.getTime() - 60 * 60 * 1000) throw new BadRequestException('La fecha propuesta ya pasó');
  if (at.getTime() > now.getTime() + 365 * 24 * 60 * 60 * 1000) throw new BadRequestException('La fecha propuesta debe ser dentro del próximo año');
  return at;
}

@Injectable()
export class ProposalsService {
  constructor(
    private readonly prisma: PrismaService,
    private readonly contractsService: ContractsService,
    private readonly notifications: NotificationsService,
  ) {}

  /** Enviar una propuesta/cotización a una solicitud */
  async create(userId: string, dto: CreateProposalDto) {
    const profile = await this.prisma.userProfile.findUnique({
      where: { authorizaUserId: userId },
    });
    if (!profile) throw new BadRequestException('Debes completar tu perfil');
    if (!profile.isProvider) throw new BadRequestException('Debes activar tu perfil como ofertante');

    // Verificar que la solicitud existe y está abierta
    const request = await this.prisma.serviceRequest.findUnique({
      where: { id: dto.requestId },
    });
    if (!request || !canSeeRequest(request, profile.id) || (await isBlockedPair(this.prisma, profile.id, request.requesterId))) throw new NotFoundException('Solicitud no encontrada');
    if (!['PUBLISHED', 'IN_PROPOSALS'].includes(request.status)) {
      throw new BadRequestException('Esta solicitud ya no acepta propuestas');
    }
    // Vencida aunque el cron aún no la haya archivado
    const pendingNow = await this.prisma.proposal.count({ where: { requestId: request.id, status: 'PENDING' } });
    if (expiryReason({ ...request, pendingProposals: pendingNow })) {
      throw new BadRequestException('Esta solicitud venció y ya no acepta propuestas');
    }
    // No puedes cotizar tu propia solicitud
    if (request.requesterId === profile.id) {
      throw new BadRequestException('No puedes cotizar tu propia solicitud');
    }

    const proposedAt = parseProposedAt(dto.proposedAt);

    // Verificar que no haya enviado propuesta ya
    const existing = await this.prisma.proposal.findFirst({
      where: { requestId: dto.requestId, providerId: profile.id, status: { in: ['PENDING', 'ACCEPTED'] } },
    });
    if (existing) throw new ConflictException('Ya enviaste una propuesta a esta solicitud');

    // Las fotos elegidas para esta oferta deben ser del propio portafolio
    // (nunca de otro ofertante), y no más de 3 (el DTO ya lo valida, esto es
    // una segunda barrera contra ids ajenos).
    let imageIds: string[] = [];
    if (dto.imageIds?.length) {
      const owned = await this.prisma.portfolioItem.findMany({
        where: { id: { in: dto.imageIds }, profileId: profile.id },
        select: { id: true },
      });
      imageIds = owned.map((i) => i.id).slice(0, 3);
    }

    // Oferta "En ruta": la ruta es del ofertante, sigue activa, tiene cupo y
    // la solicitud cayó en ella (RouteMatch).
    let routeMatchId: string | null = null;
    if (dto.routeId) {
      const route = await this.prisma.providerRoute.findUnique({ where: { id: dto.routeId } });
      if (!route || route.providerId !== profile.id) throw new BadRequestException('Ruta no encontrada');
      if (route.status !== 'ACTIVE') throw new BadRequestException('Esa ruta ya no está activa');
      const match = await this.prisma.routeMatch.findUnique({
        where: { routeId_requestId: { routeId: route.id, requestId: dto.requestId } },
      });
      if (!match || match.status === 'EXPIRED') throw new BadRequestException('Esta solicitud no está en tu ruta');
      const busy = await this.prisma.proposal.count({
        where: { routeId: route.id, status: 'ACCEPTED', contract: { status: { in: [...ROUTE_BUSY_CONTRACT] } } },
      });
      if (busy >= route.maxOrders) {
        throw new BadRequestException(`Tu ruta ya lleva ${busy} pedido(s), el máximo que elegiste.`);
      }
      routeMatchId = match.id;
    }

    // Crear propuesta
    const proposal = await this.prisma.proposal.create({
      data: {
        requestId: dto.requestId,
        providerId: profile.id,
        price: dto.price,
        description: dto.description,
        estimatedTime: dto.estimatedTime,
        proposedAt,
        imageIds,
        routeId: dto.routeId ?? null,
        status: 'PENDING',
      },
      include: {
        provider: { select: { displayName: true, avatarUrl: true, averageRating: true, ...PROVIDER_REPUTATION_SELECT } },
      },
    });

    if (routeMatchId) {
      await this.prisma.routeMatch.update({ where: { id: routeMatchId }, data: { status: 'PROPOSED' } });
    }

    // Actualizar estado de la solicitud a IN_PROPOSALS si es la primera propuesta
    if (request.status === 'PUBLISHED') {
      await this.prisma.serviceRequest.update({
        where: { id: dto.requestId },
        data: { status: 'IN_PROPOSALS' },
      });
    }

    // Notificar al solicitante que recibió una propuesta
    await this.notifications.notify({
      profileId: request.requesterId,
      type: 'NEW_PROPOSAL',
      title: 'Nueva propuesta recibida',
      body: `${profile.displayName} envió una propuesta por $${dto.price.toLocaleString()} a "${request.title}"`,
      entityType: 'request',
      entityId: request.id,
    });

    return proposal;
  }

  /** Aceptar una propuesta (solo el solicitante) */
  async accept(userId: string, proposalId: string) {
    const profile = await this.prisma.userProfile.findUnique({ where: { authorizaUserId: userId } });
    if (!profile) throw new NotFoundException('Perfil no encontrado');

    const proposal = await this.prisma.proposal.findUnique({
      where: { id: proposalId },
      include: { request: true },
    });
    if (!proposal) throw new NotFoundException('Propuesta no encontrada');
    if (proposal.request.requesterId !== profile.id) {
      throw new BadRequestException('Solo el solicitante puede aceptar propuestas');
    }
    if (proposal.status !== 'PENDING') {
      throw new BadRequestException('Esta propuesta ya no está pendiente');
    }

    // Otras propuestas pendientes que serán rechazadas (para notificar)
    const otherPending = await this.prisma.proposal.findMany({
      where: { requestId: proposal.requestId, id: { not: proposalId }, status: 'PENDING' },
      select: { providerId: true },
    });

    // Aceptar esta propuesta y rechazar las demás
    await this.prisma.$transaction([
      this.prisma.proposal.update({ where: { id: proposalId }, data: { status: 'ACCEPTED' } }),
      this.prisma.proposal.updateMany({
        where: { requestId: proposal.requestId, id: { not: proposalId }, status: 'PENDING' },
        data: { status: 'REJECTED' },
      }),
      this.prisma.serviceRequest.update({
        where: { id: proposal.requestId },
        data: { status: 'ACCEPTED' },
      }),
    ]);

    // Generar automáticamente el contrato de servicio
    const contract = await this.contractsService.generateFromProposal(proposalId);

    // El acto de ACEPTAR la propuesta ES el compromiso del solicitante, así que
    // se registra automáticamente SU firma (no requiere un paso "firmar" aparte).
    // Si el ofertante ya había firmado, el contrato queda SIGNED/en progreso.
    const signedContract = await this.contractsService.signAsRequester(profile.id, contract.id);

    // Notificar al ofertante aceptado
    await this.notifications.notify({
      profileId: proposal.providerId,
      type: 'PROPOSAL_ACCEPTED',
      title: '¡Te aceptaron la propuesta!',
      body: `Tu propuesta para "${proposal.request.title}" fue aceptada. Contrato ${contract.code} generado${signedContract?.status === 'SIGNED' ? ' y firmado' : ''}.`,
      entityType: 'contract',
      entityId: contract.id,
    });

    // Notificar a los ofertantes rechazados
    for (const other of otherPending) {
      await this.notifications.notify({
        profileId: other.providerId,
        type: 'PROPOSAL_REJECTED',
        title: 'Propuesta no seleccionada',
        body: `El solicitante eligió otra propuesta para "${proposal.request.title}".`,
        entityType: 'request',
        entityId: proposal.requestId,
      });
    }

    return {
      message: 'Propuesta aceptada. Contrato de servicio generado.',
      contractId: contract.id,
      contractCode: contract.code,
    };
  }

  /** Rechazar una propuesta (solo el solicitante) */
  async reject(userId: string, proposalId: string) {
    const profile = await this.prisma.userProfile.findUnique({ where: { authorizaUserId: userId } });
    if (!profile) throw new NotFoundException('Perfil no encontrado');

    const proposal = await this.prisma.proposal.findUnique({
      where: { id: proposalId },
      include: { request: true },
    });
    if (!proposal) throw new NotFoundException('Propuesta no encontrada');
    if (proposal.request.requesterId !== profile.id) {
      throw new BadRequestException('Solo el solicitante puede rechazar propuestas');
    }

    const updated = await this.prisma.proposal.update({
      where: { id: proposalId },
      data: { status: 'REJECTED' },
    });

    await this.notifications.notify({
      profileId: proposal.providerId,
      type: 'PROPOSAL_REJECTED',
      title: 'Propuesta rechazada',
      body: `Tu propuesta para "${proposal.request.title}" fue rechazada.`,
      entityType: 'request',
      entityId: proposal.requestId,
    });

    return updated;
  }

  /** Retirar mi propuesta (solo el ofertante) */
  async withdraw(userId: string, proposalId: string) {
    const profile = await this.prisma.userProfile.findUnique({ where: { authorizaUserId: userId } });
    if (!profile) throw new NotFoundException('Perfil no encontrado');

    const proposal = await this.prisma.proposal.findFirst({
      where: { id: proposalId, providerId: profile.id, status: 'PENDING' },
    });
    if (!proposal) throw new NotFoundException('Propuesta no encontrada o no puede retirarse');

    return this.prisma.proposal.update({
      where: { id: proposalId },
      data: { status: 'WITHDRAWN' },
    });
  }

  /** Mis propuestas enviadas (como ofertante) */
  async findMyProposals(userId: string) {
    const profile = await this.prisma.userProfile.findUnique({ where: { authorizaUserId: userId } });
    if (!profile) return [];

    return this.prisma.proposal.findMany({
      where: { providerId: profile.id },
      include: {
        request: { include: { category: true, requester: { select: { displayName: true, city: true } } } },
        contract: { select: { id: true, code: true, status: true } },
      },
      orderBy: { createdAt: 'desc' },
    });
  }
}

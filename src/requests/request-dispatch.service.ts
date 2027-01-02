import { BadRequestException, Injectable, Logger, NotFoundException } from '@nestjs/common';
import { Cron } from '@nestjs/schedule';
import { PrismaService } from '../prisma/prisma.service';
import { NotificationsService } from '../notifications/notifications.service';
import { RouteMatcherService } from '../routes/route-matcher.service';
import { REQUESTER_REPUTATION_SELECT, requesterReputation } from '../ratings/reputation';
import { RequestAlertsService } from './request-alerts.service';
import { computeExpiresAt, expiryReason } from './request-expiry';
import { serviceDateLabel } from '../series/series-dates';
import { isBlockedPair } from '../safety/blocks';

const OPEN = ['PUBLISHED', 'IN_PROPOSALS'] as const;
type OpenReason = 'DECLINED' | 'TIMEOUT' | 'REQUESTER';

/**
 * A quién le llega una solicitud: solo al ofertante elegido mientras es
 * directa, o a los ofertantes en ruta y cercanos cuando está abierta.
 */
@Injectable()
export class RequestDispatchService {
  private readonly logger = new Logger(RequestDispatchService.name);
  private running = false;

  constructor(
    private readonly prisma: PrismaService,
    private readonly notifications: NotificationsService,
    private readonly routeMatcher: RouteMatcherService,
    private readonly alerts: RequestAlertsService,
  ) {}

  /** Avisa sin lanzar: un fallo aquí no debe impedir publicar. */
  async announce(requestId: string): Promise<void> {
    try {
      const request = await this.prisma.serviceRequest.findUnique({
        where: { id: requestId },
        include: { category: true, requester: { select: { displayName: true } } },
      });
      if (!request) return;
      if (request.invitedUntil && request.invitedProviderId) {
        if (request.seriesId && request.scheduledAt) {
          await this.notifications.notify({
            profileId: request.invitedProviderId,
            type: 'DIRECT_REQUEST',
            title: `¿Puedes el ${serviceDateLabel(request.scheduledAt)}?`,
            body: `Confirma "${request.title}" con ${request.requester.displayName}. Si no respondes antes del ${serviceDateLabel(request.invitedUntil)}, se la ofrecemos a otros.`,
            entityType: 'request',
            entityId: request.id,
          });
          return;
        }
        await this.notifications.notify({
          profileId: request.invitedProviderId,
          type: 'DIRECT_REQUEST',
          title: `${request.requester.displayName} quiere volver a contratarte`,
          body: `${request.category.name}: "${request.title}". Por ahora solo te la envió a ti. Envía tu oferta.`,
          entityType: 'request',
          entityId: request.id,
        });
        return;
      }
      if (request.category.requiresRoute) await this.routeMatcher.matchRequest(requestId);
      await this.alerts.alertNearby(requestId);
    } catch (err) {
      this.logger.error(`announce(${requestId}) falló: ${(err as Error).message}`);
    }
  }

  /** Solo se invita (sin bloqueos de por medio) a quien ya completó un trabajo con el solicitante y ofrece ese servicio. */
  async assertInvitable(requesterId: string, providerId: string, categoryId: string) {
    const [done, provider] = await Promise.all([
      this.prisma.serviceContract.count({ where: { requesterId, providerId, status: { in: ['COMPLETED', 'EVALUATED'] } } }),
      this.prisma.userProfile.findUnique({
        where: { id: providerId },
        select: { displayName: true, isProvider: true, skills: { where: { categoryId }, select: { id: true } } },
      }),
    ]);
    if (!done || !provider) throw new BadRequestException('Solo puedes volver a contratar a alguien que ya te completó un trabajo.');
    // Bloqueado: mismo mensaje que si ya no lo ofreciera, para no revelarlo
    if (!provider.isProvider || !provider.skills.length || (await isBlockedPair(this.prisma, requesterId, providerId))) {
      throw new BadRequestException(`${provider.displayName} no ofrece ese servicio en este momento. Elige otra categoría o publícala para todos.`);
    }
  }

  /** Solicitudes directas que esperan mi oferta. */
  async directFor(userId: string) {
    const me = await this.profile(userId);
    if (!me) return [];
    const list = await this.prisma.serviceRequest.findMany({
      where: {
        invitedProviderId: me.id,
        invitedUntil: { not: null },
        status: { in: [...OPEN] },
        proposals: { none: { providerId: me.id, status: 'PENDING' } },
      },
      include: {
        category: true,
        requester: { select: { displayName: true, avatarUrl: true, averageRating: true, city: true, ...REQUESTER_REPUTATION_SELECT } },
      },
      orderBy: { invitedUntil: 'asc' },
    });
    return list
      .filter((r) => !expiryReason({ ...r, pendingProposals: 0 }))
      .map((r) => ({ ...r, requester: { ...r.requester, reputation: requesterReputation(r.requester) } }));
  }

  /** El ofertante elegido no puede: se abre a los demás. */
  async decline(userId: string, requestId: string) {
    const me = await this.profile(userId);
    const request = me && (await this.prisma.serviceRequest.findFirst({
      where: { id: requestId, invitedProviderId: me.id, invitedUntil: { not: null } },
    }));
    if (!me || !request) throw new NotFoundException('Solicitud no encontrada');
    await this.prisma.proposal.updateMany({ where: { requestId, providerId: me.id, status: 'PENDING' }, data: { status: 'WITHDRAWN' } });
    if (!(await this.openToAll(requestId, 'DECLINED'))) throw new BadRequestException('Esta solicitud ya no está abierta.');
    return { message: 'Le avisamos al solicitante y buscaremos a otra persona.' };
  }

  /** El solicitante no quiere esperar más. Si ya hay una oferta, la conserva. */
  async openByRequester(userId: string, requestId: string) {
    const me = await this.profile(userId);
    const request = me && (await this.prisma.serviceRequest.findFirst({
      where: { id: requestId, requesterId: me.id, invitedUntil: { not: null } },
    }));
    if (!request) throw new NotFoundException('Solicitud no encontrada');
    if (!(await this.openToAll(requestId, 'REQUESTER'))) throw new BadRequestException('Esta solicitud ya no está abierta.');
    return { message: 'Tu solicitud ya está abierta a todos los ofertantes.' };
  }

  /** Vencido el plazo sin oferta del elegido, la solicitud se abre sola. */
  @Cron('*/5 * * * *')
  async openDue(now = new Date()): Promise<number> {
    if (this.running) return 0;
    this.running = true;
    let opened = 0;
    try {
      const due = await this.prisma.serviceRequest.findMany({
        where: { status: { in: [...OPEN] }, invitedUntil: { lte: now }, proposals: { none: { status: 'PENDING' } } },
      });
      for (const r of due) {
        // Con la fecha de servicio pasada ya no sirve abrirla: la cierra el vencimiento
        if (expiryReason({ ...r, pendingProposals: 0 }, now)) continue;
        if (await this.openToAll(r.id, 'TIMEOUT', now)) opened++;
      }
    } catch (err) {
      this.logger.error(`No se pudieron abrir solicitudes directas: ${(err as Error).message}`);
    } finally {
      this.running = false;
    }
    return opened;
  }

  /** Pasa de directa a abierta, una sola vez, con plazo completo para recibir ofertas. */
  private async openToAll(requestId: string, reason: OpenReason, now = new Date()): Promise<boolean> {
    const r = await this.prisma.serviceRequest.findUnique({
      where: { id: requestId },
      include: { invitedProvider: { select: { displayName: true } }, _count: { select: { questions: true } } },
    });
    if (!r) return false;
    const { count } = await this.prisma.serviceRequest.updateMany({
      where: {
        id: requestId,
        status: { in: [...OPEN] },
        invitedUntil: { not: null },
        // Pudo llegar la oferta justo al vencer el plazo
        ...(reason === 'TIMEOUT' ? { proposals: { none: { status: 'PENDING' } } } : {}),
      },
      data: { invitedUntil: null, createdAt: now, expiresAt: computeExpiresAt(now, r.isUrgent, r.scheduledAt) },
    });
    if (!count) return false;
    if (reason !== 'REQUESTER') {
      const who = r.invitedProvider?.displayName ?? 'El ofertante';
      await this.notifications.notify({
        profileId: r.requesterId,
        type: 'REQUEST_OPENED',
        title: reason === 'DECLINED' ? `${who} no puede esta vez` : r._count.questions ? `${who} aún no envía su oferta` : `${who} no respondió a tiempo`,
        body: `Abrimos "${r.title}" a los demás ofertantes para que no te quedes sin el servicio.`,
        entityType: 'request',
        entityId: r.id,
      });
    }
    void this.announce(requestId);
    return true;
  }

  private profile(userId: string) {
    return this.prisma.userProfile.findUnique({ where: { authorizaUserId: userId }, select: { id: true } });
  }
}

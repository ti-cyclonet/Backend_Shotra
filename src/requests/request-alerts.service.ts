import { Injectable, Logger } from '@nestjs/common';
import { PrismaService } from '../prisma/prisma.service';
import { NotificationsService } from '../notifications/notifications.service';
import { selectProviders, startPoint } from './request-alerts';
import { blockedWith } from '../safety/blocks';

const DAY_MS = 24 * 60 * 60 * 1000;

/**
 * Avisa de una solicitud nueva a los ofertantes disponibles que tienen esa
 * habilidad y la cubren con su radio. Nunca lanza: un fallo aquí no debe
 * impedir publicar.
 */
@Injectable()
export class RequestAlertsService {
  private readonly logger = new Logger(RequestAlertsService.name);

  constructor(
    private readonly prisma: PrismaService,
    private readonly notifications: NotificationsService,
  ) {}

  async alertNearby(requestId: string, now = new Date()): Promise<number> {
    try {
      const request = await this.prisma.serviceRequest.findUnique({ where: { id: requestId }, include: { category: true } });
      if (!request || request.invitedUntil || !['PUBLISHED', 'IN_PROPOSALS'].includes(request.status)) return 0;

      // Quien ya recibió "Pedido en tu ruta" por esta solicitud no recibe otro aviso
      const viaRoute = await this.prisma.routeMatch.findMany({
        where: { requestId, notifiedAt: { not: null } },
        select: { route: { select: { providerId: true } } },
      });
      const providers = await this.prisma.userProfile.findMany({
        where: {
          isProvider: true,
          isAvailable: true,
          // Al ofertante elegido ya se le había enviado directamente
          id: { notIn: [request.requesterId, ...(request.invitedProviderId ? [request.invitedProviderId] : []), ...viaRoute.map((m) => m.route.providerId), ...(await blockedWith(this.prisma, request.requesterId))] },
          skills: { some: { categoryId: request.categoryId } },
        },
        select: { id: true, latitude: true, longitude: true, serviceRadius: true },
      });
      if (!providers.length) return 0;

      const recent = await this.prisma.notification.groupBy({
        by: ['profileId'],
        where: { type: 'NEW_REQUEST', profileId: { in: providers.map((p) => p.id) }, createdAt: { gte: new Date(now.getTime() - DAY_MS) } },
        _count: { _all: true },
      });
      const recentOf = new Map(recent.map((r) => [r.profileId, r._count._all]));
      const chosen = selectProviders(
        providers.map((p) => ({ ...p, recentAlerts: recentOf.get(p.id) ?? 0 })),
        startPoint(request),
        request.isRemote,
      );
      if (!chosen.length) return 0;

      await this.prisma.serviceRequest.update({ where: { id: requestId }, data: { alertedProviders: chosen.length } });
      for (const { id, km } of chosen) {
        const where = km === null ? 'remoto' : km < 1 ? 'a menos de 1 km' : `a ${Math.round(km)} km`;
        await this.notifications.notify({
          profileId: id,
          type: 'NEW_REQUEST',
          title: request.isUrgent ? 'Solicitud urgente para ti' : 'Nueva solicitud para ti',
          body: `${request.category.name}, ${where}: "${request.title}". Envía tu oferta.`,
          entityType: 'request',
          entityId: requestId,
        });
      }
      return chosen.length;
    } catch (err) {
      this.logger.error(`alertNearby(${requestId}) falló: ${(err as Error).message}`);
      return 0;
    }
  }
}

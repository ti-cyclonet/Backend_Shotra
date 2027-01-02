import { Injectable } from '@nestjs/common';
import { PrismaService } from '../prisma/prisma.service';

type NotificationType =
  | 'NEW_PROPOSAL'
  | 'PROPOSAL_ACCEPTED'
  | 'PROPOSAL_REJECTED'
  | 'CONTRACT_SIGNED'
  | 'CONTRACT_COMPLETED'
  | 'NEW_RATING'
  | 'RATING_REVEALED'
  | 'NEW_MESSAGE'
  | 'REQUEST_EXPIRED'
  | 'ROUTE_MATCH'
  | 'CONTRACT_CANCELLED'
  | 'NEW_REQUEST'
  | 'CONFIRM_REMINDER'
  | 'CONTRACT_DISPUTED'
  | 'DISPUTE_RESOLVED'
  | 'DIRECT_REQUEST'
  | 'REQUEST_OPENED'
  | 'NEW_QUESTION'
  | 'QUESTION_ANSWERED'
  | 'SERIES_CREATED'
  | 'SERIES_UPDATED'
  | 'SERVICE_REMINDER'
  | 'USER_REPORTED'
  | 'REPORT_RESOLVED'
  | 'IDENTITY_SUBMITTED'
  | 'IDENTITY_RESOLVED';

interface NotifyInput {
  profileId: string;
  type: NotificationType;
  title: string;
  body: string;
  entityType?: string;
  entityId?: string;
}

@Injectable()
export class NotificationsService {
  constructor(private readonly prisma: PrismaService) {}

  /**
   * Crear una notificación para un perfil. No lanza si falla (best-effort).
   * Además dispara un push real (Expo Push API) a los dispositivos
   * registrados de ese perfil, para que llegue aunque la app esté minimizada
   * o cerrada — el registro en BD por sí solo solo sirve mientras la app
   * está corriendo y hace polling.
   */
  async notify(input: NotifyInput) {
    try {
      const notification = await this.prisma.notification.create({
        data: {
          profileId: input.profileId,
          type: input.type as any,
          title: input.title,
          body: input.body,
          entityType: input.entityType,
          entityId: input.entityId,
        },
      });

      // Push remoto: llega con la app minimizada o cerrada (Android no
      // distingue un caso del otro). Solo a los dispositivos con sesión de ese
      // perfil: al cerrar sesión la app desvincula su token. Se apaga con
      // SHOTRA_REMOTE_PUSH=false.
      if (process.env.SHOTRA_REMOTE_PUSH !== 'false') {
        this.sendPush(input, notification.id).catch((err) =>
          console.error('[NotificationsService] sendPush failed:', err),
        );
      }

      return notification;
    } catch (err) {
      // No interrumpir el flujo de negocio por un fallo de notificación
      console.error('[NotificationsService] notify failed:', err);
      return null;
    }
  }

  /**
   * Envía la notificación como push real vía Expo Push API a todos los
   * dispositivos registrados del perfil. Best-effort: nunca lanza. Limpia de
   * la base los tokens que Expo reporta como inválidos (app desinstalada,
   * dispositivo reseteado, etc.).
   */
  private async sendPush(input: NotifyInput, notificationId?: string): Promise<void> {
    const tokens = await this.prisma.pushToken.findMany({ where: { profileId: input.profileId } });
    if (tokens.length === 0) {
      console.warn(`[NotificationsService] sendPush: no hay push tokens registrados para profile ${input.profileId}, se omite el push.`);
      return;
    }

    const unread = await this.prisma.notification.count({
      where: { profileId: input.profileId, read: false },
    });

    // priority:'high' + channelId son clave en Android: sin ellos, FCM puede
    // encolar el mensaje con prioridad normal y el sistema operativo lo
    // difiere mientras el dispositivo está en Doze/App Standby, entregándolo
    // recién cuando el usuario reabre la app (exactamente el síntoma
    // reportado: "llega solo al abrir la app"). 'high' fuerza entrega
    // inmediata, despertando el dispositivo si hace falta.
    const messages = tokens.map((t) => ({
      to: t.token,
      title: input.title,
      body: input.body,
      sound: 'default',
      badge: unread,
      priority: 'high',
      channelId: 'default',
      // notificationId: la app no publica una notificación local repetida si
      // esta ya está en la bandeja (ver NotificationsContext)
      data: { notificationId, entityType: input.entityType, entityId: input.entityId, notificationType: input.type },
    }));

    try {
      const res = await fetch('https://exp.host/--/api/v2/push/send', {
        method: 'POST',
        headers: { 'Content-Type': 'application/json', Accept: 'application/json' },
        body: JSON.stringify(messages),
      });
      const data: any = await res.json().catch(() => null);
      const tickets: any[] = data?.data || [];

      // Limpiar tokens que Expo marca como inválidos definitivamente, y dejar
      // rastro de cualquier otro error (credenciales FCM V1 mal configuradas,
      // rate limiting, etc.) para poder diagnosticar vía logs del contenedor.
      const staleTokens: string[] = [];
      tickets.forEach((ticket, i) => {
        if (ticket?.status === 'error') {
          if (ticket?.details?.error === 'DeviceNotRegistered') {
            staleTokens.push(tokens[i].token);
          } else {
            console.error(`[NotificationsService] Expo push ticket error para token ${tokens[i].token}:`, ticket);
          }
        }
      });
      if (staleTokens.length > 0) {
        await this.prisma.pushToken.deleteMany({ where: { token: { in: staleTokens } } });
      }
    } catch (err) {
      console.error('[NotificationsService] Expo push request failed:', err);
    }
  }

  /** Listar notificaciones del usuario autenticado */
  async list(userId: string, onlyUnread = false) {
    const profile = await this.prisma.userProfile.findUnique({ where: { authorizaUserId: userId } });
    if (!profile) return { items: [], unread: 0 };

    const where: any = { profileId: profile.id };
    if (onlyUnread) where.read = false;

    const [items, unread] = await Promise.all([
      this.prisma.notification.findMany({
        where,
        orderBy: { createdAt: 'desc' },
        take: 50,
      }),
      this.prisma.notification.count({ where: { profileId: profile.id, read: false } }),
    ]);

    return { items, unread };
  }

  /** Marcar una notificación como leída */
  async markRead(userId: string, id: string) {
    const profile = await this.prisma.userProfile.findUnique({ where: { authorizaUserId: userId } });
    if (!profile) return { ok: false };
    await this.prisma.notification.updateMany({
      where: { id, profileId: profile.id },
      data: { read: true },
    });
    return { ok: true };
  }

  /** Marcar todas como leídas */
  async markAllRead(userId: string) {
    const profile = await this.prisma.userProfile.findUnique({ where: { authorizaUserId: userId } });
    if (!profile) return { ok: false };
    await this.prisma.notification.updateMany({
      where: { profileId: profile.id, read: false },
      data: { read: true },
    });
    return { ok: true };
  }

  /** Vaciar (borrar) todas las notificaciones del usuario — no solo marcarlas leídas. */
  async clearAll(userId: string) {
    const profile = await this.prisma.userProfile.findUnique({ where: { authorizaUserId: userId } });
    if (!profile) return { ok: false };
    await this.prisma.notification.deleteMany({ where: { profileId: profile.id } });
    return { ok: true };
  }
}

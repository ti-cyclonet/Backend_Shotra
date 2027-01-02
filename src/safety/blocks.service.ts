import { BadRequestException, Injectable, Logger, NotFoundException } from '@nestjs/common';
import { PrismaService } from '../prisma/prisma.service';
import { NotificationsService } from '../notifications/notifications.service';
import { RequestDispatchService } from '../requests/request-dispatch.service';
import { SeriesService } from '../series/series.service';
import { ONGOING_CONTRACT } from './blocks';

const OPEN = ['PUBLISHED', 'IN_PROPOSALS'] as const;

/**
 * Bloquear a alguien: dejan de cruzarse en solicitudes, ofertas, preguntas,
 * avisos y rutas, en los dos sentidos. A la otra persona no se le informa.
 * Un servicio en curso no se corta: sigue, con su chat, hasta que termine.
 */
@Injectable()
export class BlocksService {
  private readonly logger = new Logger(BlocksService.name);

  constructor(
    private readonly prisma: PrismaService,
    private readonly notifications: NotificationsService,
    private readonly dispatch: RequestDispatchService,
    private readonly series: SeriesService,
  ) {}

  async list(userId: string) {
    const me = await this.me(userId);
    const rows = await this.prisma.userBlock.findMany({
      where: { blockerId: me.id },
      include: { blocked: { select: { id: true, displayName: true, avatarUrl: true } } },
      orderBy: { createdAt: 'desc' },
    });
    return rows.map((b) => ({ ...b.blocked, blockedAt: b.createdAt }));
  }

  async status(userId: string, profileId: string) {
    const me = await this.me(userId);
    const [blocked, ongoing] = await Promise.all([
      this.prisma.userBlock.count({ where: { blockerId: me.id, blockedId: profileId } }),
      this.ongoing(me.id, profileId),
    ]);
    return { blocked: blocked > 0, ongoingContract: ongoing > 0 };
  }

  async block(userId: string, profileId: string) {
    const me = await this.me(userId);
    if (profileId === me.id) throw new BadRequestException('No puedes bloquearte');
    const other = await this.prisma.userProfile.findUnique({ where: { id: profileId }, select: { id: true } });
    if (!other) throw new NotFoundException('Persona no encontrada');
    // Primero el bloqueo: lo que se reabra abajo ya no debe llegarle
    await this.prisma.userBlock.upsert({
      where: { blockerId_blockedId: { blockerId: me.id, blockedId: profileId } },
      create: { blockerId: me.id, blockedId: profileId },
      update: {},
    });
    await this.separate(userId, me.id, profileId);
    return { blocked: true, ongoingContract: (await this.ongoing(me.id, profileId)) > 0 };
  }

  /** No recupera ofertas, fechas ni favoritos: solo permite volver a cruzarse. */
  async unblock(userId: string, profileId: string) {
    const me = await this.me(userId);
    await this.prisma.userBlock.deleteMany({ where: { blockerId: me.id, blockedId: profileId } });
    return { blocked: false };
  }

  /** Cierra lo que los une y todavía no es un contrato. Un paso con error no frena a los demás. */
  private async separate(userId: string, me: string, other: string) {
    const pair = (a: string, b: string) => ({ requesterId: a, providerId: b });
    const steps: [string, () => Promise<unknown>][] = [
      ['series', async () => {
        const list = await this.prisma.serviceSeries.findMany({ where: { status: { not: 'ENDED' }, OR: [pair(me, other), pair(other, me)] }, select: { id: true } });
        for (const s of list) await this.series.end(userId, s.id);
      }],
      ['mis ofertas', () => this.prisma.proposal.updateMany({
        where: { providerId: me, status: 'PENDING', request: { requesterId: other } },
        data: { status: 'WITHDRAWN' },
      })],
      ['sus ofertas', async () => {
        const list = await this.prisma.proposal.findMany({
          where: { providerId: other, status: 'PENDING', request: { requesterId: me } },
          include: { request: { select: { title: true } } },
        });
        for (const p of list) {
          const { count } = await this.prisma.proposal.updateMany({ where: { id: p.id, status: 'PENDING' }, data: { status: 'REJECTED' } });
          // El mismo aviso de cualquier rechazo: no revela el bloqueo
          if (count) {
            await this.notifications.notify({
              profileId: other, type: 'PROPOSAL_REJECTED', title: 'Propuesta rechazada',
              body: `Tu propuesta para "${p.request.title}" fue rechazada.`, entityType: 'request', entityId: p.requestId,
            });
          }
        }
      }],
      ['solicitudes directas', async () => {
        const where = { status: { in: [...OPEN] }, invitedUntil: { not: null } };
        const [mine, theirs] = await Promise.all([
          this.prisma.serviceRequest.findMany({ where: { ...where, requesterId: me, invitedProviderId: other }, select: { id: true } }),
          this.prisma.serviceRequest.findMany({ where: { ...where, requesterId: other, invitedProviderId: me }, select: { id: true } }),
        ]);
        for (const r of mine) await this.dispatch.openByRequester(userId, r.id);
        for (const r of theirs) await this.dispatch.decline(userId, r.id);
      }],
      ['preguntas', () => this.prisma.requestQuestion.deleteMany({
        where: { answer: null, OR: [{ askerId: other, request: { requesterId: me } }, { askerId: me, request: { requesterId: other } }] },
      })],
      ['rutas', () => this.prisma.routeMatch.updateMany({
        where: {
          status: { in: ['SUGGESTED', 'PROPOSED'] },
          // Un pedido ya contratado sigue en la ruta
          request: { status: { in: [...OPEN] } },
          OR: [{ route: { providerId: me }, request: { requesterId: other } }, { route: { providerId: other }, request: { requesterId: me } }],
        },
        data: { status: 'DISMISSED' },
      })],
      ['favoritos', () => this.prisma.favoriteProvider.deleteMany({ where: { OR: [pair(me, other), pair(other, me)] } })],
    ];
    for (const [name, run] of steps) {
      try {
        await run();
      } catch (err) {
        this.logger.error(`Al bloquear no se pudo cerrar "${name}": ${(err as Error).message}`);
      }
    }
  }

  private ongoing(a: string, b: string) {
    return this.prisma.serviceContract.count({
      where: { status: { in: [...ONGOING_CONTRACT] }, OR: [{ requesterId: a, providerId: b }, { requesterId: b, providerId: a }] },
    });
  }

  private async me(userId: string) {
    const me = await this.prisma.userProfile.findUnique({ where: { authorizaUserId: userId }, select: { id: true } });
    if (!me) throw new NotFoundException('Perfil no encontrado');
    return me;
  }
}

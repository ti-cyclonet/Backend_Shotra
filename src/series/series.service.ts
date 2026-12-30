import { BadRequestException, Injectable, NotFoundException } from '@nestjs/common';
import { Prisma, ServiceSeries } from '@prisma/client';
import { PrismaService } from '../prisma/prisma.service';
import { NotificationsService } from '../notifications/notifications.service';
import { ContractsService } from '../contracts/contracts.service';
import { RequestDispatchService } from '../requests/request-dispatch.service';
import { computeExpiresAt, expiryReason } from '../requests/request-expiry';
import { directUntil } from '../requests/direct-request';
import { CreateSeriesDto } from './dto/create-series.dto';
import { FREQUENCY_LABEL, MAX_FAILED, MIN_NOTICE_MS, nextUsable, occurrenceAt, seriesLeadHours, serviceDateLabel } from './series-dates';

const HOUR = 60 * 60 * 1000;
const OPEN = ['PUBLISHED', 'IN_PROPOSALS'] as const;
const DONE = ['COMPLETED', 'EVALUATED'] as const;
const money = (v: number) => `$${Math.round(v).toLocaleString('es-CO')}`;

/**
 * Servicios repetidos: el solicitante repite un trabajo ya hecho con la misma
 * persona, a un precio fijo. Unos días antes de cada fecha se crea una
 * solicitud directa; el ofertante la confirma con un toque (el contrato queda
 * firmado) o, si no puede o no responde, se abre a los demás.
 */
@Injectable()
export class SeriesService {
  constructor(
    private readonly prisma: PrismaService,
    private readonly notifications: NotificationsService,
    private readonly contracts: ContractsService,
    private readonly dispatch: RequestDispatchService,
  ) {}

  async create(userId: string, dto: CreateSeriesDto, now = new Date()) {
    const me = await this.profile(userId);
    const source = await this.prisma.serviceContract.findFirst({
      where: { id: dto.contractId, requesterId: me.id },
      include: { request: { select: { title: true, categoryId: true } } },
    });
    if (!source) throw new NotFoundException('Contrato no encontrado');
    if (!(DONE as readonly string[]).includes(source.status)) throw new BadRequestException('Solo puedes repetir un trabajo que ya se completó.');
    await this.dispatch.assertInvitable(me.id, source.providerId, source.request.categoryId);

    const firstAt = new Date(dto.firstAt);
    if (firstAt.getTime() < now.getTime() + MIN_NOTICE_MS) throw new BadRequestException('Elige una primera fecha con al menos 2 horas de anticipación.');
    if (firstAt.getTime() > now.getTime() + 90 * 24 * HOUR) throw new BadRequestException('La primera fecha debe ser dentro de los próximos 3 meses.');

    let series: ServiceSeries;
    try {
      series = await this.prisma.serviceSeries.create({
        data: {
          requesterId: me.id,
          providerId: source.providerId,
          sourceContractId: source.id,
          frequency: dto.frequency,
          firstAt,
          nextAt: firstAt,
          price: Math.round(dto.price ?? source.agreedPrice),
          currency: source.currency,
        },
      });
    } catch (err) {
      if (err instanceof Prisma.PrismaClientKnownRequestError && err.code === 'P2002') {
        throw new BadRequestException('Este trabajo ya se está repitiendo. Lo encuentras en Servicios programados.');
      }
      throw err;
    }
    await this.notifications.notify({
      profileId: source.providerId,
      type: 'SERIES_CREATED',
      title: `${me.displayName} quiere repetir contigo`,
      body: `"${source.request.title}" ${FREQUENCY_LABEL[series.frequency]} desde el ${serviceDateLabel(firstAt)}, por ${money(series.price)}. Te pediremos confirmar cada fecha.`,
      entityType: 'series',
      entityId: series.id,
    });
    await this.generateIfDue(series, now);
    return this.one(me.id, series.id);
  }

  async list(userId: string) {
    const me = await this.profile(userId);
    return this.find(me.id);
  }

  /** El ofertante confirma una fecha: propuesta aceptada y contrato firmado, sin más pasos. */
  async confirm(userId: string, requestId: string, now = new Date()) {
    const me = await this.profile(userId);
    const request = await this.prisma.serviceRequest.findFirst({
      where: { id: requestId, invitedProviderId: me.id, invitedUntil: { not: null }, seriesId: { not: null } },
      include: { series: true },
    });
    if (!request?.series) throw new NotFoundException('Solicitud no encontrada');
    const closed = 'Esta fecha ya no está disponible para confirmar.';
    if (expiryReason({ ...request, pendingProposals: 0 }, now)) throw new BadRequestException(closed);

    const { price, currency } = request.series;
    const proposal = await this.prisma.$transaction(async (tx) => {
      // Condicional: pudo cancelarse o abrirse a los demás justo antes
      const { count } = await tx.serviceRequest.updateMany({
        where: { id: requestId, status: { in: [...OPEN] }, invitedUntil: { not: null } },
        data: { status: 'ACCEPTED' },
      });
      if (!count) throw new BadRequestException(closed);
      await tx.proposal.updateMany({ where: { requestId, status: 'PENDING' }, data: { status: 'WITHDRAWN' } });
      return tx.proposal.create({
        data: { requestId, providerId: me.id, price, currency, description: 'Confirmó la fecha del servicio repetido.', status: 'ACCEPTED' },
      });
    });
    const contract = await this.contracts.activateAgreed(proposal.id, now);
    await this.notifications.notify({
      profileId: request.requesterId,
      type: 'CONTRACT_SIGNED',
      title: `${me.displayName} confirmó el servicio`,
      body: `"${request.title}" queda para el ${serviceDateLabel(request.scheduledAt!)}, por ${money(price)}. Contrato ${contract.code}.`,
      entityType: 'contract',
      entityId: contract.id,
    });
    return { contractId: contract.id, contractCode: contract.code };
  }

  /** Salta la próxima fecha sin solicitud. `expected` evita saltar dos si se toca dos veces. */
  async skip(userId: string, id: string, expected?: string) {
    const { me, series } = await this.mine(userId, id, 'requester');
    if (series.status !== 'ACTIVE') throw new BadRequestException('Reanuda el servicio antes de saltar una fecha.');
    const changed = new BadRequestException('La próxima fecha cambió. Actualiza la pantalla y vuelve a intentarlo.');
    if (expected && new Date(expected).getTime() !== series.nextAt.getTime()) throw changed;
    const nextIndex = series.nextIndex + 1;
    const nextAt = occurrenceAt(series.firstAt, series.frequency, nextIndex);
    const { count } = await this.prisma.serviceSeries.updateMany({
      where: { id, status: 'ACTIVE', nextIndex: series.nextIndex },
      data: { nextIndex, nextAt },
    });
    if (!count) throw changed;
    await this.tell(series, series.providerId, 'No habrá servicio esa fecha', (t) => `${me.displayName} saltó el ${serviceDateLabel(series.nextAt)} de "${t}". El ${serviceDateLabel(nextAt)} es la siguiente fecha.`);
    return this.one(me.id, id);
  }

  async pause(userId: string, id: string) {
    const { me, series } = await this.mine(userId, id, 'requester');
    await this.changeStatus(series, 'ACTIVE', { status: 'PAUSED' }, 'Este servicio ya no está activo.');
    // La fecha que estaba por confirmar se retoma al reanudar, si aún da tiempo
    const from = await this.withdrawOpen(series.id, true);
    if (from !== null) {
      await this.prisma.serviceSeries.update({
        where: { id },
        data: { nextIndex: from, nextAt: occurrenceAt(series.firstAt, series.frequency, from) },
      });
    }
    await this.tell(series, series.providerId, 'Servicio repetido en pausa', (t) => `${me.displayName} pausó "${t}". Te avisamos si lo reanuda.`);
    return this.one(me.id, id);
  }

  async resume(userId: string, id: string, now = new Date()) {
    const { me, series } = await this.mine(userId, id, 'requester');
    const next = nextUsable(series.firstAt, series.frequency, series.nextIndex, now);
    await this.changeStatus(series, 'PAUSED', { status: 'ACTIVE', ...next, activeFromIndex: next.nextIndex }, 'Este servicio no está en pausa.');
    await this.tell(series, series.providerId, 'Servicio repetido reanudado', (t) => `${me.displayName} reanudó "${t}". El ${serviceDateLabel(next.nextAt)} es la próxima fecha.`);
    await this.generateIfDue({ ...series, ...next, status: 'ACTIVE', activeFromIndex: next.nextIndex }, now);
    return this.one(me.id, id);
  }

  /** La termina el solicitante, o el ofertante deja de atenderla. Lo ya confirmado sigue en pie. */
  async end(userId: string, id: string) {
    const { me, series } = await this.mine(userId, id);
    const { count } = await this.prisma.serviceSeries.updateMany({
      where: { id, status: { not: 'ENDED' } },
      data: { status: 'ENDED', endedAt: new Date(), endedById: me.id },
    });
    if (!count) throw new BadRequestException('Este servicio ya había terminado.');
    if (me.id === series.requesterId) {
      await this.withdrawOpen(id, false);
      await this.tell(series, series.providerId, 'Terminó un servicio repetido', (t) => `${me.displayName} no repetirá más "${t}". Lo que ya confirmaste sigue en pie.`);
    } else {
      // La fecha sin confirmar no se pierde: se ofrece a los demás
      const waiting = await this.prisma.serviceRequest.findMany({
        where: { seriesId: id, status: { in: [...OPEN] }, invitedUntil: { not: null }, invitedProviderId: me.id },
        select: { id: true },
      });
      for (const r of waiting) await this.dispatch.decline(userId, r.id).catch(() => undefined);
      await this.tell(series, series.requesterId, `${me.displayName} no puede seguir`, (t) => `Ya no repetirá "${t}". Lo que ya confirmó sigue en pie. Puedes contratar a otra persona.`);
    }
    return { message: 'Listo, no habrá más fechas.' };
  }

  /**
   * Crea la solicitud de la próxima fecha si ya entró en el plazo. Devuelve si
   * la creó. Tras varias fechas seguidas sin servicio, pausa la serie.
   */
  async generateIfDue(series: ServiceSeries, now = new Date()): Promise<boolean> {
    if (series.status !== 'ACTIVE') return false;
    // Con el servidor caído pudo pasar la fecha: sigue con la próxima que sirva
    const { nextIndex: index, nextAt: at } = nextUsable(series.firstAt, series.frequency, series.nextIndex, now);
    const guard = { id: series.id, status: 'ACTIVE' as const, nextIndex: series.nextIndex };
    if (at.getTime() - now.getTime() > seriesLeadHours() * HOUR) {
      if (index !== series.nextIndex) await this.prisma.serviceSeries.updateMany({ where: guard, data: { nextIndex: index, nextAt: at } });
      return false;
    }

    const last = await this.prisma.serviceRequest.findMany({
      where: { seriesId: series.id, seriesIndex: { gte: series.activeFromIndex } },
      orderBy: { seriesIndex: 'desc' },
      take: MAX_FAILED,
      select: { status: true },
    });
    if (last.length === MAX_FAILED && last.every((r) => r.status === 'EXPIRED' || r.status === 'CANCELLED')) {
      const { count } = await this.prisma.serviceSeries.updateMany({ where: guard, data: { status: 'PAUSED' } });
      if (count) {
        for (const who of [series.requesterId, series.providerId]) {
          await this.tell(series, who, 'Servicio repetido en pausa', (t) => `"${t}" se pausó porque las últimas ${MAX_FAILED} fechas quedaron sin servicio.`);
        }
      }
      return false;
    }

    const source = await this.prisma.serviceContract.findUniqueOrThrow({ where: { id: series.sourceContractId }, include: { request: true } });
    const s = source.request;
    // Si dejó de ofrecer el servicio, esa fecha va directo a los demás
    const available = await this.dispatch.assertInvitable(series.requesterId, series.providerId, s.categoryId).then(() => true, () => false);
    const created = await this.prisma.$transaction(async (tx) => {
      const { count } = await tx.serviceSeries.updateMany({
        where: guard,
        data: { nextIndex: index + 1, nextAt: occurrenceAt(series.firstAt, series.frequency, index + 1) },
      });
      if (!count) return null;
      return tx.serviceRequest.create({
        data: {
          requesterId: series.requesterId, categoryId: s.categoryId, title: s.title, description: s.description,
          budgetMin: series.price, budgetMax: series.price, currency: series.currency,
          latitude: s.latitude, longitude: s.longitude, address: s.address, isRemote: s.isRemote,
          originLatitude: s.originLatitude, originLongitude: s.originLongitude, originAddress: s.originAddress, packageSize: s.packageSize,
          equipmentTypeKey: s.equipmentTypeKey, equipmentTypeName: s.equipmentTypeName, equipmentBrand: s.equipmentBrand,
          equipmentModel: s.equipmentModel, equipmentLocation: s.equipmentLocation,
          scheduledAt: at, expiresAt: computeExpiresAt(now, false, at), createdAt: now, status: 'PUBLISHED',
          seriesId: series.id, seriesIndex: index,
          ...(available ? { invitedProviderId: series.providerId, invitedUntil: directUntil(now, false, at) } : {}),
        },
      });
    });
    if (!created) return false;
    if (!available) {
      await this.notifications.notify({
        profileId: series.requesterId,
        type: 'REQUEST_OPENED',
        title: 'Buscamos a otra persona para esta fecha',
        body: `Quien te hacía "${s.title}" ya no ofrece ese servicio. Abrimos la del ${serviceDateLabel(at)} a los demás ofertantes.`,
        entityType: 'request',
        entityId: created.id,
      });
    }
    await this.dispatch.announce(created.id);
    return true;
  }

  // ── Apoyo ──────────────────────────────────────────────────────────────────

  private async find(profileId: string, id?: string) {
    const list = await this.prisma.serviceSeries.findMany({
      where: { ...(id ? { id } : {}), status: { not: 'ENDED' }, OR: [{ requesterId: profileId }, { providerId: profileId }] },
      include: {
        requester: { select: { id: true, displayName: true, avatarUrl: true } },
        provider: { select: { id: true, displayName: true, avatarUrl: true } },
        sourceContract: { select: { request: { select: { title: true, address: true, category: { select: { name: true, icon: true } } } } } },
        requests: {
          where: { status: { in: [...OPEN, 'ACCEPTED', 'IN_PROGRESS'] } },
          select: {
            id: true, scheduledAt: true, status: true, invitedUntil: true,
            contract: { select: { id: true, status: true, providerId: true } },
          },
          orderBy: { scheduledAt: 'asc' },
        },
      },
      orderBy: { nextAt: 'asc' },
    });
    return list.map((s) => {
      const isRequester = s.requesterId === profileId;
      return {
        id: s.id,
        role: isRequester ? ('requester' as const) : ('provider' as const),
        other: isRequester ? s.provider : s.requester,
        title: s.sourceContract.request.title,
        address: s.sourceContract.request.address,
        category: s.sourceContract.request.category,
        frequency: s.frequency,
        price: s.price,
        currency: s.currency,
        status: s.status,
        nextAt: s.nextAt,
        /** Desde cuándo se le pide confirmar la próxima fecha */
        asksAt: new Date(s.nextAt.getTime() - seriesLeadHours() * HOUR),
        dates: s.requests
          // Al ofertante solo las suyas: otra persona pudo cubrir una fecha
          .filter((r) => isRequester || (r.contract ? r.contract.providerId === profileId : !!r.invitedUntil))
          .map((r) => ({
            requestId: r.id,
            contractId: r.contract?.id ?? null,
            scheduledAt: r.scheduledAt,
            state: r.contract ? 'CONFIRMED' : r.invitedUntil ? 'WAITING' : 'OPEN',
            answerBy: r.contract ? null : r.invitedUntil,
          })),
      };
    });
  }

  private async one(profileId: string, id: string) {
    const [s] = await this.find(profileId, id);
    return s;
  }

  /** Cancela las fechas sin confirmar. Devuelve la primera (para retomarla) o null. */
  private async withdrawOpen(seriesId: string, release: boolean): Promise<number | null> {
    const open = await this.prisma.serviceRequest.findMany({
      where: { seriesId, status: { in: [...OPEN] } },
      include: { proposals: { where: { status: 'PENDING' }, select: { providerId: true } } },
      orderBy: { seriesIndex: 'asc' },
    });
    let first: number | null = null;
    for (const r of open) {
      const { count } = await this.prisma.serviceRequest.updateMany({
        where: { id: r.id, status: { in: [...OPEN] } },
        data: { status: 'CANCELLED', ...(release ? { seriesIndex: null } : {}) },
      });
      if (!count) continue;
      first ??= r.seriesIndex;
      await this.prisma.proposal.updateMany({ where: { requestId: r.id, status: 'PENDING' }, data: { status: 'REJECTED' } });
      for (const p of r.proposals) {
        await this.notifications.notify({
          profileId: p.providerId, type: 'PROPOSAL_REJECTED', title: 'El solicitante canceló la solicitud',
          body: `Ya no necesita "${r.title}" en esa fecha.`, entityType: 'request', entityId: r.id,
        });
      }
    }
    return first;
  }

  private async changeStatus(series: ServiceSeries, from: 'ACTIVE' | 'PAUSED', data: Prisma.ServiceSeriesUpdateManyMutationInput, error: string) {
    const { count } = await this.prisma.serviceSeries.updateMany({ where: { id: series.id, status: from }, data });
    if (!count) throw new BadRequestException(error);
  }

  private async tell(series: ServiceSeries, profileId: string, title: string, body: (serviceTitle: string) => string) {
    const source = await this.prisma.serviceContract.findUnique({ where: { id: series.sourceContractId }, select: { request: { select: { title: true } } } });
    await this.notifications.notify({
      profileId, type: 'SERIES_UPDATED', title, body: body(source?.request.title ?? 'el servicio'), entityType: 'series', entityId: series.id,
    });
  }

  private async mine(userId: string, id: string, role?: 'requester') {
    const me = await this.profile(userId);
    const series = await this.prisma.serviceSeries.findUnique({ where: { id } });
    const allowed = series && (role ? [series.requesterId] : [series.requesterId, series.providerId]).includes(me.id);
    if (!series || !allowed) throw new NotFoundException('Servicio repetido no encontrado');
    return { me, series };
  }

  private async profile(userId: string) {
    const me = await this.prisma.userProfile.findUnique({ where: { authorizaUserId: userId }, select: { id: true, displayName: true } });
    if (!me) throw new NotFoundException('Perfil no encontrado');
    return me;
  }
}

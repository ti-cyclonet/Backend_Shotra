import { Injectable } from '@nestjs/common';
import { PrismaService } from '../prisma/prisma.service';

const DAY_MS = 24 * 60 * 60 * 1000;

/** Mediana (null si no hay datos): un caso extremo no la distorsiona. */
export function median(values: number[]): number | null {
  if (!values.length) return null;
  const s = [...values].sort((a, b) => a - b);
  const mid = Math.floor(s.length / 2);
  return s.length % 2 ? s[mid] : (s[mid - 1] + s[mid]) / 2;
}

@Injectable()
export class SupportService {
  constructor(private readonly prisma: PrismaService) {}

  /** Problemas sin resolver, del más antiguo al más reciente, con las dos partes. */
  async openDisputes() {
    const rows = await this.prisma.contractDispute.findMany({
      where: { resolvedAt: null },
      orderBy: { createdAt: 'asc' },
      take: 100,
      include: {
        contract: {
          select: {
            id: true, code: true, agreedPrice: true, requesterId: true, providerId: true, providerCompletedAt: true, deliveryReportUrl: true, deliveryNote: true,
            deliveryPhotos: { select: { id: true, url: true, createdAt: true }, orderBy: { createdAt: 'asc' } },
            request: { select: { title: true, description: true, category: { select: { name: true } } } },
            proposal: { select: { description: true } },
          },
        },
      },
    });
    const ids = [...new Set(rows.flatMap((d) => [d.contract.requesterId, d.contract.providerId]))];
    const people = await this.prisma.userProfile.findMany({ where: { id: { in: ids } }, select: { id: true, displayName: true, email: true, phone: true } });
    const byId = new Map(people.map((p) => [p.id, p]));
    return rows.map((d) => ({
      ...d,
      openedBy: d.openedById === d.contract.requesterId ? 'REQUESTER' : 'PROVIDER',
      requester: byId.get(d.contract.requesterId) ?? null,
      provider: byId.get(d.contract.providerId) ?? null,
    }));
  }

  /** Embudo de los últimos `days` días: dónde se pierden los trabajos. */
  async metrics(days: number, now = new Date()) {
    const since = new Date(now.getTime() - days * DAY_MS);
    const [requests, completed, autoClosed, cancelled, openDisputes, awaiting, stale, commission, seriesActive, withPhoto, reports, blocks, openReports, pendingIdentities, verified] = await Promise.all([
      this.prisma.serviceRequest.findMany({
        where: { createdAt: { gte: since }, status: { not: 'DRAFT' } },
        select: { createdAt: true, alertedProviders: true, invitedProviderId: true, seriesId: true, contract: { select: { providerId: true } }, proposals: { select: { createdAt: true } }, questions: { select: { answer: true } } },
      }),
      this.prisma.serviceContract.count({ where: { completedAt: { gte: since } } }),
      this.prisma.serviceContract.count({ where: { autoConfirmedAt: { gte: since } } }),
      this.prisma.serviceContract.count({ where: { cancelledAt: { gte: since } } }),
      this.prisma.contractDispute.count({ where: { resolvedAt: null } }),
      this.prisma.serviceContract.count({ where: { status: 'PENDING_CONFIRMATION' } }),
      // Firmados hace más de 7 días que nadie marcó como entregados
      this.prisma.serviceContract.count({ where: { status: { in: ['SIGNED', 'IN_PROGRESS'] }, startedAt: { lt: new Date(now.getTime() - 7 * DAY_MS) } } }),
      this.prisma.commissionCharge.aggregate({ where: { createdAt: { gte: since }, status: { not: 'WAIVED' } }, _sum: { commissionAmount: true } }),
      this.prisma.serviceSeries.count({ where: { status: 'ACTIVE' } }),
      this.prisma.serviceContract.count({ where: { completedAt: { gte: since }, deliveryPhotos: { some: {} } } }),
      this.prisma.userReport.count({ where: { createdAt: { gte: since } } }),
      this.prisma.userBlock.count({ where: { createdAt: { gte: since } } }),
      this.prisma.userReport.count({ where: { resolvedAt: null } }),
      this.prisma.identityVerification.count({ where: { status: 'PENDING' } }),
      this.prisma.userProfile.count({ where: { identityVerifiedAt: { not: null } } }),
    ]);

    // Al volver a publicar se renueva createdAt: solo cuentan las ofertas de esa publicación
    // Las fechas de una serie las confirma quien ya se conoce: van aparte para no
    // inflar la rapidez de las ofertas ni «Volver a contratar»
    const repeated = requests.filter((r) => r.seriesId);
    const waits = requests
      .filter((r) => !r.seriesId)
      .map((r) => r.proposals.map((p) => p.createdAt.getTime() - r.createdAt.getTime()).filter((ms) => ms >= 0))
      .filter((w) => w.length)
      .map((w) => Math.min(...w) / 60000);
    const wait = median(waits);
    const questions = requests.flatMap((r) => r.questions);
    return {
      days,
      requests: requests.length,
      requestsAlerted: requests.filter((r) => r.alertedProviders > 0).length,
      requestsWithOffer: waits.length,
      medianMinutesToFirstOffer: wait === null ? null : Math.round(wait),
      requestsHired: requests.filter((r) => r.contract).length,
      requestsDirect: requests.filter((r) => r.invitedProviderId && !r.seriesId).length,
      requestsRehired: requests.filter((r) => r.invitedProviderId && !r.seriesId && r.contract?.providerId === r.invitedProviderId).length,
      seriesActive,
      seriesDates: repeated.length,
      seriesConfirmed: repeated.filter((r) => r.contract && r.contract.providerId === r.invitedProviderId).length,
      questionsAsked: questions.length,
      questionsAnswered: questions.filter((q) => q.answer !== null).length,
      contractsCompleted: completed,
      contractsWithPhoto: withPhoto,
      contractsAutoClosed: autoClosed,
      contractsCancelled: cancelled,
      usersReported: reports,
      usersBlocked: blocks,
      commissionAccrued: commission._sum.commissionAmount ?? 0,
      now: { openDisputes, openReports, pendingIdentities, verifiedProviders: verified, awaitingConfirmation: awaiting, signedWithoutDelivery: stale },
    };
  }
}

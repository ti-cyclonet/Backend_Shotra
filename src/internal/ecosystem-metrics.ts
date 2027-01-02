import { PrismaService } from '../prisma/prisma.service';

const DAY_MS = 24 * 60 * 60 * 1000;

export interface ActivityRow { userId: string; lastAt: Date | string; events7: number; events30: number }

/**
 * Uso de Shotra para el inicio de Authoriza: quién ha publicado, ofertado o
 * contratado y cuándo fue la última vez, más las cifras del negocio.
 */
export async function ecosystemMetrics(prisma: PrismaService, now = new Date()) {
  const since7 = new Date(now.getTime() - 7 * DAY_MS);
  const since30 = new Date(now.getTime() - 30 * DAY_MS);
  const published = { createdAt: { gte: since30 }, status: { not: 'DRAFT' as const } };

  const [activity, requests30, requestsWithProposals30, completed30, openDisputes, accrued, accruedProviders] = await Promise.all([
    prisma.$queryRaw<ActivityRow[]>`
      SELECT p."authorizaUserId" AS "userId", MAX(e.at) AS "lastAt",
             (COUNT(*) FILTER (WHERE e.at >= ${since7}))::int AS "events7",
             (COUNT(*) FILTER (WHERE e.at >= ${since30}))::int AS "events30"
        FROM (
          SELECT "requesterId" AS uid, "createdAt" AS at FROM service_requests
          UNION ALL SELECT "providerId", "createdAt" FROM proposals
          UNION ALL SELECT "requesterId", "createdAt" FROM service_contracts
          UNION ALL SELECT "providerId", "completedAt" FROM service_contracts WHERE "completedAt" IS NOT NULL
        ) e
        JOIN user_profiles p ON p.id = e.uid
       GROUP BY p."authorizaUserId"`,
    prisma.serviceRequest.count({ where: published }),
    prisma.serviceRequest.count({ where: { ...published, proposals: { some: {} } } }),
    prisma.serviceContract.count({ where: { completedAt: { gte: since30 }, status: { in: ['COMPLETED', 'EVALUATED'] } } }),
    prisma.contractDispute.count({ where: { resolvedAt: null } }),
    prisma.commissionCharge.aggregate({ where: { status: 'ACCRUED' }, _sum: { commissionAmount: true }, _count: true }),
    prisma.commissionCharge.groupBy({ by: ['providerId'], where: { status: 'ACCRUED' } }),
  ]);

  return {
    application: 'Shotra',
    startedAt: new Date(now.getTime() - process.uptime() * 1000).toISOString(),
    activity,
    metrics: {
      requests30,
      requestsWithProposals30,
      completed30,
      openDisputes,
      commissionAccrued: Math.round(accrued._sum.commissionAmount ?? 0),
      commissionCharges: accrued._count,
      commissionUsers: accruedProviders.length,
    },
  };
}

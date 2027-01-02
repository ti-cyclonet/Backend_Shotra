import { PrismaService } from '../prisma/prisma.service';

/** Contratos que siguen su curso aunque una parte bloquee a la otra. */
export const ONGOING_CONTRACT = ['PENDING', 'SIGNED', 'IN_PROGRESS', 'PENDING_CONFIRMATION', 'DISPUTED'] as const;

/**
 * Perfiles con los que esta persona no debe cruzarse. El bloqueo vale en los
 * dos sentidos: no importa quién bloqueó a quién.
 */
export async function blockedWith(prisma: PrismaService, profileId?: string | null): Promise<string[]> {
  if (!profileId) return [];
  const rows = await prisma.userBlock.findMany({
    where: { OR: [{ blockerId: profileId }, { blockedId: profileId }] },
    select: { blockerId: true, blockedId: true },
  });
  return [...new Set(rows.map((b) => (b.blockerId === profileId ? b.blockedId : b.blockerId)))];
}

export async function isBlockedPair(prisma: PrismaService, a?: string | null, b?: string | null): Promise<boolean> {
  if (!a || !b || a === b) return false;
  return (await prisma.userBlock.count({ where: { OR: [{ blockerId: a, blockedId: b }, { blockerId: b, blockedId: a }] } })) > 0;
}

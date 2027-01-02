import { BadRequestException, Injectable } from '@nestjs/common';
import { PrismaService } from '../prisma/prisma.service';
import { blockedWith } from '../safety/blocks';
import { PROVIDER_REPUTATION_SELECT, providerReputation } from '../ratings/reputation';

const DONE = ['COMPLETED', 'EVALUATED'] as const;

/** Ofertantes que ya le completaron un trabajo al solicitante, y sus favoritos. */
@Injectable()
export class FavoritesService {
  constructor(private readonly prisma: PrismaService) {}

  /** Favoritos primero; luego, por trabajo más reciente. */
  async list(userId: string) {
    const me = await this.profile(userId);
    if (!me) return [];
    const [contracts, favorites] = await Promise.all([
      this.prisma.serviceContract.findMany({
        where: { requesterId: me.id, status: { in: [...DONE] } },
        select: {
          id: true, providerId: true, completedAt: true, agreedPrice: true,
          request: { select: { title: true, category: { select: { name: true } } } },
        },
        orderBy: [{ completedAt: { sort: 'desc', nulls: 'last' } }, { createdAt: 'desc' }],
      }),
      this.prisma.favoriteProvider.findMany({ where: { requesterId: me.id }, select: { providerId: true } }),
    ]);
    const jobs = new Map<string, typeof contracts>();
    for (const c of contracts) jobs.set(c.providerId, [...(jobs.get(c.providerId) ?? []), c]);
    const providers = await this.prisma.userProfile.findMany({
      where: { id: { in: [...jobs.keys()] } },
      select: { id: true, displayName: true, avatarUrl: true, isProvider: true, isAvailable: true, ...PROVIDER_REPUTATION_SELECT },
    });
    const blocked = await blockedWith(this.prisma, me.id);
    const byId = new Map(providers.filter((p) => !blocked.includes(p.id)).map((p) => [p.id, p]));
    const favs = new Set(favorites.map((f) => f.providerId));
    return [...jobs.entries()]
      .filter(([id]) => byId.has(id))
      .map(([id, done]) => {
        const p = byId.get(id)!;
        return {
          id,
          displayName: p.displayName,
          avatarUrl: p.avatarUrl,
          isProvider: p.isProvider,
          isAvailable: p.isAvailable,
          identityVerifiedAt: p.identityVerifiedAt,
          reputation: providerReputation(p),
          isFavorite: favs.has(id),
          jobsWithMe: done.length,
          lastJob: { contractId: done[0].id, title: done[0].request.title, category: done[0].request.category.name, price: done[0].agreedPrice, completedAt: done[0].completedAt },
        };
      })
      .sort((a, b) => Number(b.isFavorite) - Number(a.isFavorite));
  }

  async add(userId: string, providerId: string) {
    const me = await this.profile(userId);
    const done = me && (await this.prisma.serviceContract.count({ where: { requesterId: me.id, providerId, status: { in: [...DONE] } } }));
    if (!me || !done) throw new BadRequestException('Solo puedes guardar a alguien que ya te completó un trabajo.');
    await this.prisma.favoriteProvider.upsert({
      where: { requesterId_providerId: { requesterId: me.id, providerId } },
      create: { requesterId: me.id, providerId },
      update: {},
    });
    return { isFavorite: true };
  }

  async remove(userId: string, providerId: string) {
    const me = await this.profile(userId);
    if (me) await this.prisma.favoriteProvider.deleteMany({ where: { requesterId: me.id, providerId } });
    return { isFavorite: false };
  }

  private profile(userId: string) {
    return this.prisma.userProfile.findUnique({ where: { authorizaUserId: userId }, select: { id: true } });
  }
}

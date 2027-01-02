import { BadRequestException, ForbiddenException, Injectable, Logger, NotFoundException } from '@nestjs/common';
import { Cron } from '@nestjs/schedule';
import { Prisma } from '@prisma/client';
import { PrismaService } from '../prisma/prisma.service';
import { NotificationsService } from '../notifications/notifications.service';
import { supportUserIds } from '../contracts/disputes';
import {
  DRAFT_HOURS, IDENTITY_CONSENT_VERSION, MAX_PHOTO_BYTES, MAX_SUBMISSIONS, PENDING_DAYS, PHOTO_KINDS, PhotoKind,
  cleanFullName, identityEnabled, imageMime, openPhoto, sealPhoto,
} from './identity';

const ACTIVE = ['DRAFT', 'PENDING'];
const DAY_MS = 24 * 60 * 60 * 1000;

/**
 * Verificación de identidad del ofertante. Las fotos viven cifradas en la base
 * solo mientras hacen falta: se borran al resolver, al cancelar o al vencer.
 */
@Injectable()
export class IdentityService {
  private readonly logger = new Logger(IdentityService.name);

  constructor(
    private readonly prisma: PrismaService,
    private readonly notifications: NotificationsService,
  ) {}

  async mine(userId: string) {
    const me = await this.me(userId);
    const last = await this.prisma.identityVerification.findFirst({
      where: { profileId: me.id },
      orderBy: { createdAt: 'desc' },
      select: { status: true, fullName: true, submittedAt: true, resolutionNote: true, photos: { select: { kind: true } } },
    });
    return {
      enabled: identityEnabled(),
      isProvider: me.isProvider,
      verifiedAt: me.identityVerifiedAt,
      status: last?.status ?? null,
      fullName: last?.fullName ?? null,
      submittedAt: last?.submittedAt ?? null,
      // Solo lo que se le escribió a la persona
      reason: last?.status === 'REJECTED' || last?.status === 'REVOKED' ? last.resolutionNote : null,
      photos: last?.status === 'DRAFT' ? last.photos.map((p) => p.kind) : [],
    };
  }

  /** Acepta la autorización y abre el borrador. */
  async start(userId: string, origin: { ip?: string; userAgent?: string }) {
    this.assertEnabled();
    const me = await this.me(userId);
    if (!me.isProvider) throw new BadRequestException('La verificación es para quienes ofrecen servicios');
    if (me.identityVerifiedAt) throw new BadRequestException('Tu identidad ya está verificada');
    await this.prisma.$transaction(async (tx) => {
      await this.lock(tx, me.id);
      if (await tx.identityVerification.count({ where: { profileId: me.id, status: 'PENDING' } })) {
        throw new BadRequestException('Ya enviaste tus documentos. Los estamos revisando.');
      }
      const sent = await tx.identityVerification.count({
        where: { profileId: me.id, submittedAt: { gt: new Date(Date.now() - 30 * DAY_MS) } },
      });
      if (sent >= MAX_SUBMISSIONS) throw new BadRequestException('Llegaste al máximo de intentos este mes. Escríbenos a soporte.');
      // Empezar de nuevo descarta el borrador anterior y sus fotos
      await tx.identityVerification.deleteMany({ where: { profileId: me.id, status: 'DRAFT' } });
      await tx.identityVerification.create({
        data: {
          profileId: me.id,
          consentVersion: IDENTITY_CONSENT_VERSION,
          consentIp: origin.ip?.slice(0, 64) ?? null,
          consentUserAgent: origin.userAgent?.slice(0, 300) ?? null,
        },
      });
    });
    return this.mine(userId);
  }

  async addPhoto(userId: string, kind: string, file?: Express.Multer.File) {
    this.assertEnabled();
    if (!PHOTO_KINDS.includes(kind as PhotoKind)) throw new BadRequestException('Foto desconocida');
    if (!file?.buffer?.length) throw new BadRequestException('Adjunta una foto');
    if (file.buffer.length > MAX_PHOTO_BYTES) throw new BadRequestException('La foto pesa demasiado');
    const mime = imageMime(file.buffer);
    if (!mime) throw new BadRequestException('Usa una foto JPG o PNG');
    const me = await this.me(userId);
    await this.prisma.$transaction(async (tx) => {
      await this.lock(tx, me.id);
      const draft = await this.draft(tx, me.id);
      const data = sealPhoto(file.buffer, `${draft.id}:${kind}`);
      await tx.identityPhoto.upsert({
        where: { verificationId_kind: { verificationId: draft.id, kind } },
        create: { verificationId: draft.id, kind, mime, data },
        update: { mime, data },
      });
    });
    return this.mine(userId);
  }

  async submit(userId: string, rawName: string) {
    this.assertEnabled();
    const fullName = cleanFullName(rawName);
    if (!fullName) throw new BadRequestException('Escribe tu nombre y apellido como están en tu documento');
    const me = await this.me(userId);
    const id = await this.prisma.$transaction(async (tx) => {
      await this.lock(tx, me.id);
      const draft = await this.draft(tx, me.id);
      if ((await tx.identityPhoto.count({ where: { verificationId: draft.id } })) < PHOTO_KINDS.length) {
        throw new BadRequestException('Faltan fotos: el documento por los dos lados y la selfie');
      }
      await tx.identityVerification.update({ where: { id: draft.id }, data: { status: 'PENDING', fullName, submittedAt: new Date() } });
      return draft.id;
    });
    await this.tellSupport(id);
    return this.mine(userId);
  }

  /** Retira lo enviado o, si ya estaba verificada, la insignia. Siempre disponible, aun con la función apagada. */
  async withdraw(userId: string) {
    const me = await this.me(userId);
    await this.prisma.$transaction(async (tx) => {
      await this.lock(tx, me.id);
      await tx.identityPhoto.deleteMany({ where: { verification: { profileId: me.id } } });
      await tx.identityVerification.updateMany({ where: { profileId: me.id, status: { in: ACTIVE } }, data: { status: 'CANCELLED', resolvedAt: new Date() } });
      if (me.identityVerifiedAt) {
        await tx.identityVerification.updateMany({ where: { profileId: me.id, status: 'APPROVED' }, data: { status: 'CANCELLED' } });
        await tx.userProfile.update({ where: { id: me.id }, data: { identityVerifiedAt: null } });
      }
    });
    return this.mine(userId);
  }

  // ─── Soporte ──────────────────────────────────────────────────────────────

  pending() {
    return this.prisma.identityVerification.findMany({
      where: { status: 'PENDING' },
      orderBy: { submittedAt: 'asc' },
      take: 100,
      select: {
        id: true, fullName: true, submittedAt: true,
        profile: { select: { id: true, displayName: true, avatarUrl: true, email: true, phone: true, completedJobs: true } },
      },
    });
  }

  /** Una foto, descifrada. Queda registrado quién la vio (sin datos de la foto). */
  async photo(userId: string, id: string, kind: string) {
    const v = await this.prisma.identityVerification.findFirst({ where: { id, status: 'PENDING' }, select: { profile: { select: { authorizaUserId: true } } } });
    if (!v) throw new NotFoundException('Este caso ya se resolvió');
    this.assertNotOwn(userId, v.profile.authorizaUserId);
    const p = await this.prisma.identityPhoto.findUnique({ where: { verificationId_kind: { verificationId: id, kind } } });
    if (!p) throw new NotFoundException('Foto no encontrada');
    let data: Buffer;
    try {
      data = openPhoto(Buffer.from(p.data), `${id}:${kind}`);
    } catch {
      this.logger.error(`No se pudo descifrar ${kind} de ${id}: ¿cambió SHOTRA_IDENTITY_KEY?`);
      throw new BadRequestException('No se puede abrir esta foto. Rechaza el caso para que la persona la envíe de nuevo.');
    }
    this.logger.log(`Soporte ${userId} vio ${kind} de la verificación ${id}`);
    return { kind, dataUri: `data:${p.mime};base64,${data.toString('base64')}` };
  }

  async resolve(userId: string, id: string, outcome: 'APPROVE' | 'REJECT', note: string) {
    if (outcome === 'REJECT' && note.length < 10) throw new BadRequestException('Explica qué debe corregir (mínimo 10 caracteres)');
    const v = await this.prisma.identityVerification.findUnique({
      where: { id },
      select: { profileId: true, fullName: true, profile: { select: { authorizaUserId: true, isProvider: true } } },
    });
    if (!v) throw new NotFoundException('Verificación no encontrada');
    this.assertNotOwn(userId, v.profile.authorizaUserId);
    const agent = await this.prisma.userProfile.findUnique({ where: { authorizaUserId: userId }, select: { id: true } });
    const approved = outcome === 'APPROVE';
    await this.prisma.$transaction(async (tx) => {
      await this.lock(tx, v.profileId);
      const now = new Date();
      const { count } = await tx.identityVerification.updateMany({
        where: { id, status: 'PENDING' },
        data: { status: approved ? 'APPROVED' : 'REJECTED', resolvedAt: now, resolvedById: agent?.id ?? null, resolutionNote: approved ? null : note },
      });
      if (!count) throw new BadRequestException('Este caso ya se resolvió');
      await tx.identityPhoto.deleteMany({ where: { verificationId: id } });
      // El nombre visible pasa a ser el verificado: si no, la insignia no diría nada
      if (approved) await tx.userProfile.update({ where: { id: v.profileId }, data: { identityVerifiedAt: now, displayName: v.fullName! } });
    });
    await this.notifications.notify({
      profileId: v.profileId, type: 'IDENTITY_RESOLVED', entityType: 'identity', entityId: id,
      title: approved ? 'Tu identidad está verificada' : 'No pudimos verificar tu identidad',
      body: approved ? 'Ya se ve la insignia en tu perfil y en tus ofertas. Borramos las fotos de tu documento.' : `${note} Borramos las fotos. Puedes volver a enviarlas.`,
    });
    return { ok: true };
  }

  /** Soporte retira la insignia (p. ej. tras un reporte de suplantación). */
  async revoke(userId: string, profileId: string, note: string) {
    const p = await this.prisma.userProfile.findUnique({ where: { id: profileId }, select: { authorizaUserId: true } });
    if (!p) throw new NotFoundException('Persona no encontrada');
    this.assertNotOwn(userId, p.authorizaUserId);
    await this.prisma.$transaction(async (tx) => {
      await this.lock(tx, profileId);
      const { count } = await tx.userProfile.updateMany({ where: { id: profileId, identityVerifiedAt: { not: null } }, data: { identityVerifiedAt: null } });
      if (!count) throw new BadRequestException('Esta persona no está verificada');
      await tx.identityVerification.updateMany({ where: { profileId, status: 'APPROVED' }, data: { status: 'REVOKED', resolutionNote: note } });
    });
    await this.notifications.notify({
      profileId, type: 'IDENTITY_RESOLVED', title: 'Retiramos tu verificación', body: note, entityType: 'identity', entityId: profileId,
    });
    return { ok: true };
  }

  /** Borra fotos que ya no hacen falta: borradores abandonados y casos sin revisar. */
  @Cron('20 * * * *')
  async purge(now = new Date()): Promise<number> {
    try {
      const drafts = await this.prisma.identityVerification.deleteMany({
        where: { status: 'DRAFT', createdAt: { lt: new Date(now.getTime() - DRAFT_HOURS * 36e5) } },
      });
      const late = await this.prisma.identityVerification.findMany({
        where: { status: 'PENDING', submittedAt: { lt: new Date(now.getTime() - PENDING_DAYS * DAY_MS) } },
        select: { id: true, profileId: true },
      });
      for (const v of late) {
        const expired = await this.prisma.$transaction(async (tx) => {
          const { count } = await tx.identityVerification.updateMany({ where: { id: v.id, status: 'PENDING' }, data: { status: 'EXPIRED', resolvedAt: now } });
          if (count) await tx.identityPhoto.deleteMany({ where: { verificationId: v.id } });
          return count > 0;
        });
        if (!expired) continue;
        await this.notifications.notify({
          profileId: v.profileId, type: 'IDENTITY_RESOLVED', entityType: 'identity', entityId: v.id,
          title: 'Tu verificación venció', body: 'No alcanzamos a revisarla a tiempo y borramos las fotos. Puedes volver a enviarlas.',
        });
      }
      return drafts.count + late.length;
    } catch (err) {
      this.logger.error(`No se pudieron borrar fotos de identidad vencidas: ${(err as Error).message}`);
      return 0;
    }
  }

  private async tellSupport(id: string) {
    const agents = await this.prisma.userProfile.findMany({ where: { authorizaUserId: { in: supportUserIds() } }, select: { id: true } });
    for (const a of agents) {
      await this.notifications.notify({
        profileId: a.id, type: 'IDENTITY_SUBMITTED', title: 'Soporte: identidad por verificar',
        body: 'Un ofertante envió sus documentos.', entityType: 'support', entityId: id,
      });
    }
  }

  private async draft(tx: Prisma.TransactionClient, profileId: string) {
    const draft = await tx.identityVerification.findFirst({ where: { profileId, status: 'DRAFT' }, select: { id: true } });
    if (!draft) throw new BadRequestException('Primero lee y acepta la autorización');
    return draft;
  }

  /** Un cambio a la vez por persona: subir, enviar, retirar y resolver no se cruzan. */
  private lock(tx: Prisma.TransactionClient, profileId: string) {
    return tx.$executeRaw`SELECT pg_advisory_xact_lock(hashtext(${`identity:${profileId}`}))`;
  }

  private assertEnabled() {
    if (!identityEnabled()) throw new ForbiddenException('La verificación de identidad todavía no está disponible');
  }

  private assertNotOwn(userId: string, owner: string) {
    if (userId === owner) throw new ForbiddenException('Es tu propia verificación: debe revisarla otra persona de soporte');
  }

  private async me(userId: string) {
    const me = await this.prisma.userProfile.findUnique({ where: { authorizaUserId: userId }, select: { id: true, isProvider: true, identityVerifiedAt: true } });
    if (!me) throw new NotFoundException('Perfil no encontrado');
    return me;
  }
}

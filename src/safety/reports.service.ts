import { BadRequestException, ForbiddenException, Injectable, Logger, NotFoundException } from '@nestjs/common';
import { PrismaService } from '../prisma/prisma.service';
import { NotificationsService } from '../notifications/notifications.service';
import { supportUserIds } from '../contracts/disputes';
import { ReportUserDto } from './dto/report-user.dto';
import { MAX_REPORTS_PER_DAY, reportOrder } from './report-reasons';

const PERSON = { select: { id: true, displayName: true, email: true, phone: true, identityVerifiedAt: true } };

/** Reportes sobre una persona: los lee soporte. A la reportada nunca se le dice quién fue. */
@Injectable()
export class ReportsService {
  private readonly logger = new Logger(ReportsService.name);

  constructor(
    private readonly prisma: PrismaService,
    private readonly notifications: NotificationsService,
  ) {}

  async create(userId: string, dto: ReportUserDto, now = new Date()) {
    const me = await this.prisma.userProfile.findUnique({ where: { authorizaUserId: userId }, select: { id: true, displayName: true } });
    if (!me) throw new NotFoundException('Perfil no encontrado');
    if (dto.profileId === me.id) throw new BadRequestException('No puedes reportarte');
    const target = await this.prisma.userProfile.findUnique({ where: { id: dto.profileId }, select: { id: true, displayName: true } });
    if (!target) throw new NotFoundException('Persona no encontrada');

    // Solo se guarda el contexto si de verdad es de estas dos personas
    const contract = dto.contractId
      ? await this.prisma.serviceContract.findFirst({
          where: { id: dto.contractId, OR: [{ requesterId: me.id, providerId: target.id }, { requesterId: target.id, providerId: me.id }] },
          select: { id: true, requestId: true },
        })
      : null;
    const request = !contract && dto.requestId
      ? await this.prisma.serviceRequest.findFirst({ where: { id: dto.requestId, requesterId: { in: [me.id, target.id] } }, select: { id: true } })
      : null;

    const report = await this.prisma.$transaction(async (tx) => {
      await tx.$executeRaw`SELECT pg_advisory_xact_lock(hashtext(${`report:${me.id}`}))`;
      if (await tx.userReport.count({ where: { reporterId: me.id, targetId: target.id, resolvedAt: null } })) {
        throw new BadRequestException('Ya reportaste a esta persona. Soporte lo está revisando.');
      }
      if ((await tx.userReport.count({ where: { reporterId: me.id, createdAt: { gt: new Date(now.getTime() - 24 * 36e5) } } })) >= MAX_REPORTS_PER_DAY) {
        throw new BadRequestException('Llegaste al máximo de reportes por hoy. Si es urgente, escríbenos a soporte.');
      }
      return tx.userReport.create({
        data: {
          reporterId: me.id, targetId: target.id, reason: dto.reason, description: dto.description.trim(),
          contractId: contract?.id ?? null, requestId: contract?.requestId ?? request?.id ?? null,
        },
      });
    });
    await this.tellSupport(report.id, me.displayName, target.displayName, dto.reason === 'UNSAFE');
    return report;
  }

  /** Pendientes, con las dos personas y el historial de quien fue reportado. */
  async open() {
    const rows = await this.prisma.userReport.findMany({
      where: { resolvedAt: null },
      include: { reporter: PERSON, target: PERSON },
      orderBy: { createdAt: 'asc' },
      take: 200,
    });
    const targets = [...new Set(rows.map((r) => r.targetId))];
    const contractIds = rows.flatMap((r) => (r.contractId ? [r.contractId] : []));
    const requestIds = rows.flatMap((r) => (r.requestId ? [r.requestId] : []));
    const [history, blocks, contracts, requests] = await Promise.all([
      this.prisma.userReport.findMany({ where: { targetId: { in: targets } }, select: { targetId: true, reporterId: true, outcome: true } }),
      this.prisma.userBlock.groupBy({ by: ['blockedId'], where: { blockedId: { in: targets } }, _count: { _all: true } }),
      this.prisma.serviceContract.findMany({ where: { id: { in: contractIds } }, select: { id: true, code: true, status: true } }),
      this.prisma.serviceRequest.findMany({ where: { id: { in: requestIds } }, select: { id: true, title: true } }),
    ]);
    return rows.sort(reportOrder).map((r) => {
      const past = history.filter((h) => h.targetId === r.targetId);
      return {
        ...r,
        contract: contracts.find((c) => c.id === r.contractId) ?? null,
        request: requests.find((q) => q.id === r.requestId) ?? null,
        targetHistory: {
          reporters: new Set(past.map((h) => h.reporterId)).size,
          warnings: past.filter((h) => h.outcome === 'WARNED').length,
          blockedBy: blocks.find((b) => b.blockedId === r.targetId)?._count._all ?? 0,
        },
      };
    });
  }

  /** WARN avisa a la persona reportada con `note`; DISMISS solo archiva. */
  async resolve(userId: string, reportId: string, outcome: 'WARN' | 'DISMISS', note: string) {
    const report = await this.prisma.userReport.findUnique({ where: { id: reportId } });
    if (!report) throw new NotFoundException('Reporte no encontrado');
    const agent = await this.prisma.userProfile.findUnique({ where: { authorizaUserId: userId }, select: { id: true } });
    if (agent && [report.reporterId, report.targetId].includes(agent.id)) {
      throw new ForbiddenException('Eres parte de este reporte: debe revisarlo otra persona de soporte');
    }
    const text = note.trim().slice(0, 1000);
    const { count } = await this.prisma.userReport.updateMany({
      where: { id: reportId, resolvedAt: null },
      data: { resolvedAt: new Date(), resolvedById: agent?.id ?? null, outcome: outcome === 'WARN' ? 'WARNED' : 'DISMISSED', resolutionNote: text },
    });
    if (!count) throw new BadRequestException('Este reporte ya se resolvió');
    if (outcome === 'WARN') {
      await this.notifications.notify({
        profileId: report.targetId, type: 'REPORT_RESOLVED', title: 'Advertencia de Shotra', body: text,
      });
    }
    // Sin el texto: puede llevar datos de la otra persona
    await this.notifications.notify({
      profileId: report.reporterId, type: 'REPORT_RESOLVED', title: 'Revisamos tu reporte',
      body: 'Gracias por avisarnos. Revisamos el caso y tomamos la decisión que corresponde. Si vuelve a pasar, repórtalo de nuevo.',
    });
    return { ok: true };
  }

  private async tellSupport(reportId: string, who: string, target: string, urgent: boolean) {
    const ids = supportUserIds();
    if (!ids.length) {
      this.logger.warn(`Reporte ${reportId} y no hay soporte configurado (SHOTRA_SUPPORT_USER_IDS)`);
      return;
    }
    const agents = await this.prisma.userProfile.findMany({ where: { authorizaUserId: { in: ids } }, select: { id: true } });
    for (const a of agents) {
      await this.notifications.notify({
        profileId: a.id, type: 'USER_REPORTED', title: urgent ? 'Soporte: reporte de seguridad' : 'Soporte: persona reportada',
        body: `${who} reportó a ${target}.`, entityType: 'support', entityId: reportId,
      });
    }
  }
}

import { Injectable, Logger } from '@nestjs/common';
import { Cron } from '@nestjs/schedule';
import { PrismaService } from '../prisma/prisma.service';
import { NotificationsService } from '../notifications/notifications.service';
import { SeriesService } from './series.service';
import { reminderDue, seriesLeadHours, serviceDateLabel } from './series-dates';

const HOUR = 60 * 60 * 1000;

/** Crea a tiempo la solicitud de cada fecha y recuerda los servicios que se acercan. */
@Injectable()
export class SeriesSchedulerService {
  private readonly logger = new Logger(SeriesSchedulerService.name);
  private running = false;

  constructor(
    private readonly prisma: PrismaService,
    private readonly notifications: NotificationsService,
    private readonly series: SeriesService,
  ) {}

  @Cron('*/10 * * * *')
  async run(now = new Date()) {
    const result = { created: 0, reminded: 0 };
    if (this.running) return result;
    this.running = true;
    try {
      result.created = await this.generate(now);
      result.reminded = await this.remind(now);
      if (result.created) this.logger.log(`${result.created} fecha(s) de servicios repetidos por confirmar`);
    } catch (err) {
      this.logger.error(`Servicios repetidos: ${(err as Error).message}`);
    } finally {
      this.running = false;
    }
    return result;
  }

  private async generate(now: Date): Promise<number> {
    const due = await this.prisma.serviceSeries.findMany({
      where: { status: 'ACTIVE', nextAt: { lte: new Date(now.getTime() + seriesLeadHours() * HOUR) } },
    });
    let created = 0;
    for (const s of due) {
      try {
        if (await this.series.generateIfDue(s, now)) created++;
      } catch (err) {
        // Una serie con error no frena a las demás
        this.logger.error(`No se pudo crear la fecha de la serie ${s.id}: ${(err as Error).message}`);
      }
    }
    return created;
  }

  /** Aplica a todo contrato con fecha, no solo a los repetidos. */
  private async remind(now: Date): Promise<number> {
    const soon = await this.prisma.serviceContract.findMany({
      where: {
        status: { in: ['SIGNED', 'IN_PROGRESS'] },
        serviceRemindedAt: null,
        scheduledAt: { gt: now, lte: new Date(now.getTime() + 24 * HOUR) },
      },
      include: { request: { select: { title: true, address: true } } },
    });
    let reminded = 0;
    for (const c of soon) {
      if (!reminderDue(c.scheduledAt!, c.startedAt ?? c.createdAt, now)) continue;
      const { count } = await this.prisma.serviceContract.updateMany({
        where: { id: c.id, serviceRemindedAt: null, status: { in: ['SIGNED', 'IN_PROGRESS'] } },
        data: { serviceRemindedAt: now },
      });
      if (!count) continue;
      reminded++;
      const when = serviceDateLabel(c.scheduledAt!);
      const notice = { type: 'SERVICE_REMINDER' as const, title: `Tu servicio es el ${when}`, entityType: 'contract', entityId: c.id };
      await this.notifications.notify({ ...notice, profileId: c.requesterId, body: `"${c.request.title}". Si algo cambió, escríbele al ofertante por el chat.` });
      await this.notifications.notify({ ...notice, profileId: c.providerId, body: `"${c.request.title}"${c.request.address ? ` en ${c.request.address}` : ''}. Si algo cambió, avísale al cliente por el chat.` });
    }
    return reminded;
  }
}

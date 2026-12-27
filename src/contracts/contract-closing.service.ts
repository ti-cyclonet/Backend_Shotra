import { Injectable, Logger } from '@nestjs/common';
import { Cron } from '@nestjs/schedule';
import { PrismaService } from '../prisma/prisma.service';
import { NotificationsService } from '../notifications/notifications.service';
import { ContractsService } from './contracts.service';
import { confirmationDueAt, dueLabel, remindersDue } from './confirmation';

/**
 * Servicios entregados que el solicitante no confirma: le recuerda y, al
 * vencer el plazo, cierra el contrato (con su comisión). Un problema reportado
 * saca el contrato de aquí porque deja de estar PENDING_CONFIRMATION.
 */
@Injectable()
export class ContractClosingService {
  private readonly logger = new Logger(ContractClosingService.name);
  private running = false;

  constructor(
    private readonly prisma: PrismaService,
    private readonly notifications: NotificationsService,
    private readonly contracts: ContractsService,
  ) {}

  @Cron('*/10 * * * *')
  async run(now = new Date()) {
    const result = { started: 0, reminded: 0, closed: 0 };
    if (this.running) return result;
    this.running = true;
    try {
      const pending = await this.prisma.serviceContract.findMany({
        where: { status: 'PENDING_CONFIRMATION' },
        orderBy: { confirmationDueAt: 'asc' },
      });
      for (const c of pending) {
        try {
          if (!c.confirmationDueAt) {
            // Entregado antes de existir el plazo: empieza a contar ahora
            const dueAt = confirmationDueAt(now);
            const { count } = await this.prisma.serviceContract.updateMany({
              where: { id: c.id, status: 'PENDING_CONFIRMATION', confirmationDueAt: null },
              data: { confirmationDueAt: dueAt, confirmationReminders: 0 },
            });
            if (count) { result.started++; await this.remind(c, dueAt); }
          } else if (c.confirmationDueAt <= now) {
            if (await this.contracts.closeByDeadline(c, now)) result.closed++;
          } else {
            const due = remindersDue(c.confirmationDueAt, now);
            if (due <= c.confirmationReminders) continue;
            const { count } = await this.prisma.serviceContract.updateMany({
              where: { id: c.id, status: 'PENDING_CONFIRMATION', confirmationReminders: c.confirmationReminders },
              data: { confirmationReminders: due },
            });
            if (count) { result.reminded++; await this.remind(c, c.confirmationDueAt); }
          }
        } catch (err) {
          // Un contrato con error no frena a los demás
          this.logger.error(`No se pudo procesar el cierre de ${c.code}: ${(err as Error).message}`);
        }
      }
      if (result.closed) this.logger.log(`${result.closed} contrato(s) cerrados por plazo`);
      return result;
    } catch (err) {
      this.logger.error(`Cierre automático falló: ${(err as Error).message}`);
      return result;
    } finally {
      this.running = false;
    }
  }

  private remind(c: { id: string; code: string; requesterId: string }, dueAt: Date) {
    return this.notifications.notify({
      profileId: c.requesterId,
      type: 'CONFIRM_REMINDER',
      title: '¿Recibiste el servicio?',
      body: `Confirma "${c.code}" o reporta un problema antes del ${dueLabel(dueAt)}. Si no respondes, el contrato se cierra como recibido.`,
      entityType: 'contract',
      entityId: c.id,
    });
  }
}

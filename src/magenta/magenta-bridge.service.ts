import { BadRequestException, ConflictException, Injectable, Logger, NotFoundException } from '@nestjs/common';
import { Cron } from '@nestjs/schedule';
import { PrismaService } from '../prisma/prisma.service';
import { confirmationDueAt, dueLabel } from '../contracts/confirmation';
import { NotificationsService } from '../notifications/notifications.service';

const DAY_MS = 24 * 60 * 60 * 1000;

export interface EquipmentTypeOption {
  key: string;
  name: string;
  icon: string | null;
}

/**
 * Respaldo del catálogo de Magenta si no responde (mismos tipos de su seed).
 * Lo normal es leerlo de Magenta, así los dos muestran los mismos equipos.
 */
export const FALLBACK_EQUIPMENT_TYPES: EquipmentTypeOption[] = [
  { key: 'aire-acondicionado', name: 'Aire acondicionado', icon: 'snow' },
  { key: 'ascensor', name: 'Ascensor', icon: 'building-up' },
  { key: 'compresor-aire', name: 'Bomba / compresor de aire', icon: 'wind' },
  { key: 'bomba-agua', name: 'Bomba de agua', icon: 'droplet' },
  { key: 'cctv', name: 'CCTV', icon: 'camera-video' },
  { key: 'computador', name: 'Computador', icon: 'pc-display' },
  { key: 'puerta-electrica', name: 'Puerta eléctrica', icon: 'door-closed' },
  { key: 'vehiculo', name: 'Vehículo', icon: 'truck' },
  { key: 'otro', name: 'Otro', icon: 'tools' },
];
const CATALOG_TTL_MS = 10 * 60 * 1000;
/** Contratos firmados que todavía se avisan a Magenta si el primer aviso falló. */
const RETRY_WINDOW_DAYS = 30;

export interface DeliveredInput {
  providerAuthorizaUserId: string;
  completedAt?: string;
  reportUrl?: string | null;
  workOrderCode?: string;
}

/**
 * Puente con Magenta (app de mantenimiento del ofertante). Shotra es dueño del
 * contrato, su comisión y su calificación; Magenta, de la ejecución de la OT.
 * - Contrato firmado → se avisa a Magenta, que crea la OT si el ofertante la usa.
 * - Magenta avisa que la OT terminó → el contrato queda "por confirmar", como
 *   cuando el ofertante marca "entregado", con el enlace del informe.
 */
@Injectable()
export class MagentaBridgeService {
  private readonly logger = new Logger(MagentaBridgeService.name);

  constructor(
    private readonly prisma: PrismaService,
    private readonly notifications: NotificationsService,
  ) {}

  private catalog: { at: number; list: EquipmentTypeOption[] } | null = null;

  /** Tipos de equipo de Magenta (caché de 10 min; si no responde, el respaldo). */
  async equipmentTypes(): Promise<EquipmentTypeOption[]> {
    if (this.catalog && Date.now() - this.catalog.at < CATALOG_TTL_MS) return this.catalog.list;
    try {
      const res = await fetch(`${this.base}/api/internal/equipment-types`, {
        headers: { 'x-internal-key': process.env.INTERNAL_API_KEY || '' },
        signal: AbortSignal.timeout(4000),
      });
      if (!res.ok) throw new Error(`Magenta respondió ${res.status}`);
      const list = (await res.json()) as EquipmentTypeOption[];
      if (!Array.isArray(list) || !list.length) throw new Error('catálogo vacío');
      this.catalog = { at: Date.now(), list };
      return list;
    } catch (err) {
      this.logger.warn(`Catálogo de equipos de Magenta no disponible: ${err instanceof Error ? err.message : err}`);
      return this.catalog?.list ?? FALLBACK_EQUIPMENT_TYPES;
    }
  }

  private get base() {
    return (process.env.MAGENTA_API_URL || 'http://localhost:4300').replace(/\/+$/, '');
  }

  /** Avisa un contrato firmado. Best-effort: si falla, el reintento lo vuelve a intentar. */
  async notifyContract(contractId: string): Promise<boolean> {
    try {
      const contract = await this.prisma.serviceContract.findUnique({
        where: { id: contractId },
        include: { request: { include: { category: true, requester: true } } },
      });
      if (!contract || contract.magentaNotifiedAt || !['SIGNED', 'IN_PROGRESS'].includes(contract.status)) return false;
      const provider = await this.prisma.userProfile.findUnique({ where: { id: contract.providerId } });
      if (!provider) return false;
      const r = contract.request;
      const body = {
        contractId: contract.id,
        code: contract.code,
        agreedPrice: contract.agreedPrice,
        currency: contract.currency,
        provider: { authorizaUserId: provider.authorizaUserId, name: provider.displayName, email: provider.email },
        requester: {
          authorizaUserId: r.requester.authorizaUserId,
          name: r.requester.displayName,
          phone: r.requester.phone ?? undefined,
          email: r.requester.email,
        },
        request: {
          title: r.title,
          description: r.description,
          category: r.category?.name,
          // La fecha acordada (la que propuso el ofertante) o la de la solicitud.
          scheduledAt: (contract.scheduledAt ?? r.scheduledAt)?.toISOString(),
          address: r.address ?? undefined,
          latitude: r.latitude ?? undefined,
          longitude: r.longitude ?? undefined,
          ...(r.equipmentTypeKey
            ? {
                equipment: {
                  typeKey: r.equipmentTypeKey,
                  typeName: r.equipmentTypeName ?? undefined,
                  brand: r.equipmentBrand ?? undefined,
                  model: r.equipmentModel ?? undefined,
                  location: r.equipmentLocation ?? undefined,
                },
              }
            : {}),
        },
      };
      const res = await fetch(`${this.base}/api/internal/shotra/contracts`, {
        method: 'POST',
        headers: { 'Content-Type': 'application/json', 'x-internal-key': process.env.INTERNAL_API_KEY || '' },
        body: JSON.stringify(body),
        signal: AbortSignal.timeout(8000),
      });
      if (!res.ok) throw new Error(`Magenta respondió ${res.status}`);
      const data = (await res.json().catch(() => ({}))) as { workOrderCode?: string };
      // También si el ofertante no usa Magenta: no se reintenta para siempre.
      await this.prisma.serviceContract.update({
        where: { id: contract.id },
        data: { magentaNotifiedAt: new Date(), magentaWorkOrderCode: data.workOrderCode ?? null },
      });
      return true;
    } catch (err) {
      this.logger.warn(`No se pudo avisar a Magenta el contrato ${contractId}: ${err instanceof Error ? err.message : err}`);
      return false;
    }
  }

  /**
   * Avisa a Magenta que el contrato se canceló, para que cancele la OT del
   * ofertante. Solo si Magenta creó una OT; si falla, el reintento lo repite.
   */
  async notifyCancelled(contractId: string): Promise<boolean> {
    const contract = await this.prisma.serviceContract.findUnique({ where: { id: contractId } });
    if (!contract || contract.status !== 'CANCELLED' || !contract.magentaWorkOrderCode || contract.magentaCancelSyncedAt) return false;
    try {
      const provider = await this.prisma.userProfile.findUnique({ where: { id: contract.providerId } });
      const res = await fetch(`${this.base}/api/internal/shotra/contracts/${contract.id}/cancelled`, {
        method: 'POST',
        headers: { 'Content-Type': 'application/json', 'x-internal-key': process.env.INTERNAL_API_KEY || '' },
        body: JSON.stringify({
          providerAuthorizaUserId: provider?.authorizaUserId,
          reason: contract.cancelReason ?? undefined,
          byRequester: contract.cancelledById === contract.requesterId,
        }),
        signal: AbortSignal.timeout(8000),
      });
      if (!res.ok) throw new Error(`Magenta respondió ${res.status}`);
      await this.prisma.serviceContract.update({ where: { id: contract.id }, data: { magentaCancelSyncedAt: new Date() } });
      return true;
    } catch (err) {
      this.logger.warn(`No se pudo avisar a Magenta la cancelación de ${contractId}: ${err instanceof Error ? err.message : err}`);
      return false;
    }
  }

  @Cron('*/10 * * * *')
  async retryPending() {
    const cancelled = await this.prisma.serviceContract.findMany({
      where: {
        status: 'CANCELLED',
        magentaWorkOrderCode: { not: null },
        magentaCancelSyncedAt: null,
        cancelledAt: { gte: new Date(Date.now() - RETRY_WINDOW_DAYS * DAY_MS) },
      },
      select: { id: true },
      take: 50,
    });
    for (const { id } of cancelled) await this.notifyCancelled(id);

    const pending = await this.prisma.serviceContract.findMany({
      where: {
        status: { in: ['SIGNED', 'IN_PROGRESS'] },
        magentaNotifiedAt: null,
        createdAt: { gte: new Date(Date.now() - RETRY_WINDOW_DAYS * DAY_MS) },
      },
      select: { id: true },
      take: 50,
    });
    for (const { id } of pending) await this.notifyContract(id);
  }

  /**
   * Magenta avisa que el ofertante terminó la OT del contrato. Repetir el
   * aviso no falla; un contrato cancelado o en disputa no cambia.
   */
  async delivered(contractId: string, input: DeliveredInput) {
    const contract = await this.prisma.serviceContract.findUnique({ where: { id: contractId } });
    if (!contract) throw new NotFoundException('Contrato no encontrado');
    const provider = await this.prisma.userProfile.findUnique({ where: { id: contract.providerId } });
    if (!provider || provider.authorizaUserId !== input.providerAuthorizaUserId) {
      throw new BadRequestException('El técnico de Magenta no es el ofertante de este contrato');
    }
    const reportUrl = typeof input.reportUrl === 'string' && /^https?:\/\//.test(input.reportUrl) ? input.reportUrl.slice(0, 500) : null;

    if (['PENDING_CONFIRMATION', 'DISPUTED', 'COMPLETED', 'EVALUATED'].includes(contract.status)) {
      if (reportUrl && !contract.deliveryReportUrl) {
        await this.prisma.serviceContract.update({ where: { id: contract.id }, data: { deliveryReportUrl: reportUrl } });
      }
      return { status: contract.status, alreadyDelivered: true };
    }
    // Se canceló mientras el técnico terminaba: Magenta deja de reintentar.
    if (contract.status === 'CANCELLED') return { status: contract.status, cancelled: true };
    if (!['SIGNED', 'IN_PROGRESS'].includes(contract.status)) {
      throw new ConflictException(`El contrato está ${contract.status}: no se puede marcar como entregado`);
    }

    const completedAt = input.completedAt ? new Date(input.completedAt) : new Date();
    const deliveredAt = Number.isNaN(completedAt.getTime()) || completedAt > new Date() ? new Date() : completedAt;
    const dueAt = confirmationDueAt();
    const { count } = await this.prisma.serviceContract.updateMany({
      where: { id: contract.id, status: { in: ['SIGNED', 'IN_PROGRESS'] } },
      data: {
        status: 'PENDING_CONFIRMATION',
        providerCompletedAt: deliveredAt,
        // El plazo cuenta desde que se le avisa al solicitante, no desde la OT
        confirmationDueAt: dueAt,
        confirmationReminders: 0,
        deliveryReportUrl: reportUrl,
        ...(input.workOrderCode ? { magentaWorkOrderCode: input.workOrderCode.slice(0, 40) } : {}),
      },
    });
    if (count === 0) return { status: (await this.prisma.serviceContract.findUnique({ where: { id: contract.id } }))?.status, alreadyDelivered: true };

    await this.notifications.notify({
      profileId: contract.requesterId,
      type: 'CONTRACT_COMPLETED',
      title: 'Trabajo terminado',
      body: `${provider.displayName} terminó "${contract.code}"${reportUrl ? ' y te dejó el informe del trabajo' : ''}. Confirma que lo recibiste o reporta un problema antes del ${dueLabel(dueAt)}.`,
      entityType: 'contract',
      entityId: contract.id,
    });
    return { status: 'PENDING_CONFIRMATION', alreadyDelivered: false };
  }
}

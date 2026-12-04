import { Injectable, Logger } from '@nestjs/common';
import { Cron } from '@nestjs/schedule';
import { PrismaService } from '../prisma/prisma.service';
import { AuthorizaClient } from './authoriza.client';
import { CommissionSchemeSource } from './commission-scheme.source';
import { bogotaPeriod, cutoffDate, inBillingWindow, invoiceDates, periodStartDate } from './billing-calendar';

/**
 * Facturación de las comisiones acumuladas (misma lógica que Magenta).
 *
 * Las comisiones se acumulan (ACCRUED) y no se factura por servicio. Desde el
 * día de corte (5 días antes del día de pago, hora de Colombia) y hasta fin de
 * mes, a cada ofertante cuyo acumulado supere el mínimo del esquema se le
 * emite UNA factura en Authoriza, ligada a su contrato de uso (se paga en
 * FactoNet; el impago sigue el ciclo de Authoriza: suspende y cancela el
 * contrato, y con él el rol userShotra). Quien no llega al mínimo sigue
 * acumulando para el mes siguiente.
 *
 * Para no facturar dos veces, los cargos se "reservan" (invoicedPeriodKey)
 * antes de llamar a Authoriza y se liberan si la factura no se creó. Si la
 * factura se creó pero no se pudo marcar aquí, los cargos quedan reservados
 * sin factura: se avisa en el log para revisarlos a mano.
 */
@Injectable()
export class CommissionBillingService {
  private readonly logger = new Logger(CommissionBillingService.name);

  constructor(
    private readonly prisma: PrismaService,
    private readonly authoriza: AuthorizaClient,
    private readonly schemes: CommissionSchemeSource,
  ) {}

  /** 6:00 a. m. de Colombia, todos los días; solo factura en la ventana de corte. */
  @Cron('0 11 * * *')
  async monthlyCutoffCron() {
    if (!inBillingWindow(new Date())) return;
    await this.runCutoff();
  }

  async runCutoff(now: Date = new Date()) {
    const period = bogotaPeriod(now);
    const threshold = await this.schemes.billingThreshold(period, period);

    const stuck = await this.prisma.commissionCharge.count({
      where: { status: 'ACCRUED', invoicedPeriodKey: { not: null } },
    });
    if (stuck > 0) {
      this.logger.warn(`${stuck} cargo(s) de comisión reservados sin factura: revisar si la factura se creó en Authoriza`);
    }

    const accrued = await this.prisma.commissionCharge.findMany({
      where: { status: 'ACCRUED', invoicedPeriodKey: null },
      include: { provider: true },
      orderBy: { periodKey: 'asc' },
    });
    const byProvider = new Map<string, typeof accrued>();
    for (const c of accrued) {
      const list = byProvider.get(c.providerId) ?? [];
      list.push(c);
      byProvider.set(c.providerId, list);
    }

    let invoiced = 0;
    let deferred = 0;
    for (const [providerId, charges] of byProvider) {
      const total = Math.round(charges.reduce((sum, c) => sum + c.commissionAmount, 0));
      if (total < threshold) {
        deferred++;
        continue;
      }
      // Una factura por ofertante y mes.
      const already = await this.prisma.commissionCharge.count({
        where: { providerId, invoicedPeriodKey: period, status: { in: ['INVOICED', 'PAID'] } },
      });
      if (already > 0) {
        deferred++;
        continue;
      }
      if (await this.invoiceProvider(charges, total, period, now)) invoiced++;
    }

    this.logger.log(`Corte de comisiones ${period} (desde ${cutoffDate(now)}): ${invoiced} facturado(s), ${deferred} acumulando`);
    return { invoiced, deferred };
  }

  private async invoiceProvider(
    charges: { id: string; providerId: string; periodKey: string; provider: { id: string; authorizaUserId: string; authorizaCommissionContractId: string | null } }[],
    total: number,
    period: string,
    now: Date,
  ): Promise<boolean> {
    const ids = charges.map((c) => c.id);
    const provider = charges[0].provider;

    const claimed = await this.prisma.commissionCharge.updateMany({
      where: { id: { in: ids }, status: 'ACCRUED', invoicedPeriodKey: null },
      data: { invoicedPeriodKey: period },
    });
    if (claimed.count !== ids.length) {
      await this.release(ids, period);
      this.logger.warn(`Ofertante ${provider.id}: sus cargos cambiaron durante el corte; se reintenta mañana`);
      return false;
    }

    let invoice: any;
    try {
      const usage = await this.authoriza.usageContract(provider.authorizaUserId);
      const { issueDate, expirationDate } = invoiceDates(now);
      invoice = await this.authoriza.createInvoice({
        value: total,
        issueDate,
        expirationDate,
        userId: provider.authorizaUserId,
        contractId: usage.contractId,
        concept: `Comisiones de intermediación Shotra (${charges.length} servicio${charges.length === 1 ? '' : 's'})`,
        periodStart: periodStartDate(charges[0].periodKey),
        periodEnd: issueDate,
        status: 'Issued',
      });
      if (provider.authorizaCommissionContractId !== usage.contractId) {
        await this.prisma.userProfile.update({
          where: { id: provider.id },
          data: { authorizaCommissionContractId: usage.contractId },
        });
      }
    } catch (err: any) {
      if (!invoice) {
        await this.release(ids, period);
        this.logger.error(`Ofertante ${provider.id}: no se pudo facturar ${total}: ${err.message}`);
        return false;
      }
    }

    const invoiceId = String(invoice?.id ?? '');
    await this.prisma.commissionCharge.updateMany({
      where: { id: { in: ids } },
      data: { status: 'INVOICED', authorizaInvoiceId: invoiceId, invoicedAt: now },
    });
    this.logger.log(`Ofertante ${provider.id}: factura ${invoice?.code ?? invoiceId} por ${total} (${ids.length} cargos)`);
    return true;
  }

  private release(ids: string[], period: string) {
    return this.prisma.commissionCharge.updateMany({
      where: { id: { in: ids }, status: 'ACCRUED', invoicedPeriodKey: period },
      data: { invoicedPeriodKey: null },
    });
  }

  /**
   * Concilia el estado de pago: consulta las facturas de comisiones INVOICED en
   * Authoriza; si están 'Paid', marca los cargos como PAID.
   * (Reemplazable por webhook cuando FactoNet/Authoriza lo tenga.)
   */
  @Cron('0 */2 * * *') // cada 2 horas
  async reconcilePaymentsCron() {
    await this.reconcilePayments();
  }

  async reconcilePayments() {
    const invoiced = await this.prisma.commissionCharge.findMany({
      where: { status: 'INVOICED', authorizaInvoiceId: { not: null } },
    });

    // Agrupar por factura para consultar una sola vez cada una
    const byInvoice = new Map<string, string[]>();
    for (const c of invoiced) {
      const inv = c.authorizaInvoiceId!;
      if (!byInvoice.has(inv)) byInvoice.set(inv, []);
      byInvoice.get(inv)!.push(c.id);
    }

    let paid = 0;
    for (const [invoiceId, chargeIds] of byInvoice) {
      try {
        const invoice = await this.authoriza.getInvoice(invoiceId);
        const status = invoice?.status ?? invoice?.estado;
        if (status === 'Paid') {
          await this.prisma.commissionCharge.updateMany({
            where: { id: { in: chargeIds } },
            data: { status: 'PAID', paidAt: new Date() },
          });
          paid += chargeIds.length;
        }
      } catch (err: any) {
        this.logger.warn(`No se pudo conciliar factura ${invoiceId}: ${err.message}`);
      }
    }

    if (paid > 0) this.logger.log(`Conciliacion: ${paid} cargos marcados como PAID`);
    return { paid };
  }
}

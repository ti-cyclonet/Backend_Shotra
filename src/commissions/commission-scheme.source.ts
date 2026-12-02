import { Injectable, Logger } from '@nestjs/common';
import { PrismaService } from '../prisma/prisma.service';
import { AuthorizaClient } from './authoriza.client';

/** Tramo de comisión (misma forma en Authoriza y en la tabla local commission_rules). */
export interface SchemeTier {
  planKey: string;
  minAmount: number;
  maxAmount: number | null;
  ratePercent: number;
  minFee: number;
  maxFee: number | null;
  priority: number;
}

export interface ActiveScheme {
  id: string;
  validFrom: string;
  validTo: string | null;
  billingThreshold: number;
  tiers: SchemeTier[];
}

/** Umbral de facturación si Authoriza no responde y no hay nada leído antes. */
export const DEFAULT_BILLING_THRESHOLD = 12000;
const CACHE_MS = 10 * 60 * 1000;
const MISS_CACHE_MS = 60 * 1000;

/**
 * Comisión con los tramos de un plan: tasa × monto, con piso y tope, nunca
 * mayor que el monto. Sin tramo aplicable, la tasa de respaldo de siempre
 * (BASE 10 %, PRO 5 %).
 */
export function computeCommission(tiers: SchemeTier[], planKey: string, grossAmount: number) {
  const tier = tiers
    .filter((t) => t.planKey === planKey && grossAmount >= t.minAmount && (t.maxAmount == null || grossAmount <= t.maxAmount))
    .sort((a, b) => b.priority - a.priority || b.minAmount - a.minAmount)[0];

  const ratePercent = tier?.ratePercent ?? (planKey === 'PRO' ? 5 : 10);
  let commissionAmount = Math.round((grossAmount * ratePercent) / 100);
  if (tier && tier.minFee > 0 && commissionAmount < tier.minFee) commissionAmount = tier.minFee;
  if (tier?.maxFee != null && commissionAmount > tier.maxFee) commissionAmount = tier.maxFee;
  if (commissionAmount > grossAmount) commissionAmount = grossAmount;
  return { ratePercent, commissionAmount, netAmount: Math.max(0, grossAmount - commissionAmount) };
}

/**
 * Esquema de comisión de Shotra por periodo. La fuente de verdad es Authoriza
 * (Configuración → Comisiones); aquí se guarda en caché y, del mes en curso,
 * se copia a commission_rules como respaldo por si Authoriza no responde.
 */
@Injectable()
export class CommissionSchemeSource {
  private readonly logger = new Logger(CommissionSchemeSource.name);
  private readonly cache = new Map<string, { at: number; scheme: ActiveScheme | null }>();

  constructor(
    private readonly prisma: PrismaService,
    private readonly authoriza: AuthorizaClient,
  ) {}

  /** Esquema vigente en Authoriza para ese mes, o null si no se pudo leer. */
  async active(period: string, currentPeriod: string): Promise<ActiveScheme | null> {
    const hit = this.cache.get(period);
    if (hit && Date.now() - hit.at < (hit.scheme ? CACHE_MS : MISS_CACHE_MS)) return hit.scheme;

    let scheme: ActiveScheme | null = null;
    try {
      scheme = await this.authoriza.getActiveCommissionScheme('SHOTRA', period);
      if (period === currentPeriod && scheme?.tiers?.length) await this.saveBackup(scheme.tiers);
    } catch (err: any) {
      this.logger.warn(`No se pudo leer el esquema de comisión de ${period} en Authoriza; se usa el respaldo local. ${err.message}`);
    }
    this.cache.set(period, { at: Date.now(), scheme });
    return scheme;
  }

  /** Tramos del periodo: los de Authoriza o, si no responde, la copia local. */
  async tiers(period: string, currentPeriod: string): Promise<SchemeTier[]> {
    const scheme = await this.active(period, currentPeriod);
    if (scheme?.tiers?.length) return scheme.tiers;
    const rules = await this.prisma.commissionRule.findMany({ where: { active: true } });
    return rules.map((r) => ({
      planKey: r.planKey, minAmount: r.minAmount, maxAmount: r.maxAmount, ratePercent: r.ratePercent,
      minFee: r.minFee, maxFee: r.maxFee, priority: r.priority,
    }));
  }

  async billingThreshold(period: string, currentPeriod: string): Promise<number> {
    const scheme = await this.active(period, currentPeriod);
    return scheme ? scheme.billingThreshold : DEFAULT_BILLING_THRESHOLD;
  }

  /** Reemplaza commission_rules por los tramos vigentes (copia de respaldo). */
  private async saveBackup(tiers: SchemeTier[]) {
    await this.prisma.$transaction([
      this.prisma.commissionRule.deleteMany({}),
      this.prisma.commissionRule.createMany({
        data: tiers.map((t) => ({
          planKey: t.planKey, minAmount: t.minAmount, maxAmount: t.maxAmount, ratePercent: t.ratePercent,
          minFee: t.minFee, maxFee: t.maxFee, priority: t.priority, active: true,
        })),
      }),
    ]);
  }
}

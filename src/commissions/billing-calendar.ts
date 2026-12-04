/**
 * Calendario de la facturación de comisiones, en hora de Colombia (UTC-5).
 * Misma lógica que Backend_Magenta/src/billing/billing-calendar.ts (allí
 * tiene tests).
 *
 * - Corte: 5 días antes del día de pago (día 1 del mes siguiente), o sea el
 *   26, 27 o 28 según el mes. Desde ese día y hasta fin de mes se factura a
 *   quien supere el mínimo; una sola factura por usuario y mes.
 * - Vencimiento: día de pago + 7 (como el resto de Authoriza).
 */

const BOGOTA_OFFSET_MS = 5 * 60 * 60 * 1000;
export const PAYDAY = 1;
export const CUTOFF_DAYS_BEFORE_PAYDAY = 5;
export const DUE_DAYS_AFTER_PAYDAY = 7;

/** Fecha de Colombia como Date en UTC a medianoche (solo año, mes y día). */
function bogotaDay(now: Date): Date {
  const b = new Date(now.getTime() - BOGOTA_OFFSET_MS);
  return new Date(Date.UTC(b.getUTCFullYear(), b.getUTCMonth(), b.getUTCDate()));
}

const iso = (d: Date) => d.toISOString().slice(0, 10);

/** 'YYYY-MM' en Colombia. */
export function bogotaPeriod(now: Date = new Date()): string {
  return iso(bogotaDay(now)).slice(0, 7);
}

/** Día de pago siguiente (día 1 del mes que viene). */
function nextPayday(now: Date): Date {
  const d = bogotaDay(now);
  return new Date(Date.UTC(d.getUTCFullYear(), d.getUTCMonth() + 1, PAYDAY));
}

/** Día de corte del mes en curso: 'YYYY-MM-DD'. */
export function cutoffDate(now: Date = new Date()): string {
  const c = nextPayday(now);
  c.setUTCDate(c.getUTCDate() - CUTOFF_DAYS_BEFORE_PAYDAY);
  return iso(c);
}

/** true desde el día de corte hasta fin de mes. */
export function inBillingWindow(now: Date = new Date()): boolean {
  return iso(bogotaDay(now)) >= cutoffDate(now);
}

/** Fechas de la factura emitida hoy. */
export function invoiceDates(now: Date = new Date()) {
  const due = nextPayday(now);
  due.setUTCDate(due.getUTCDate() + DUE_DAYS_AFTER_PAYDAY);
  return { issueDate: iso(bogotaDay(now)), expirationDate: iso(due) };
}

/** Primer día del periodo 'YYYY-MM'. */
export function periodStartDate(period: string): string {
  return `${period}-01`;
}

import { SeriesFrequency } from '@prisma/client';

/**
 * Fechas de los servicios repetidos y de su recordatorio. Funciones puras.
 * Colombia no tiene horario de verano: siempre UTC-5.
 */
const HOUR = 60 * 60 * 1000;
const DAY = 24 * HOUR;
const CO_OFFSET = 5 * HOUR;

/** Con cuánta anticipación se le pide al ofertante confirmar cada fecha. */
export const seriesLeadHours = () => {
  const v = Number(process.env.SHOTRA_SERIES_LEAD_HOURS);
  return Number.isFinite(v) && v >= 24 ? v : 72;
};

/** Menos que esto ya no da tiempo de confirmar ni de buscar a otra persona. */
export const MIN_NOTICE_MS = 2 * HOUR;
/** Fechas seguidas sin servicio tras las que la serie se pausa sola. */
export const MAX_FAILED = 3;

/**
 * Fecha número `index` (0 = la primera). Mensual: el mismo día del mes o el
 * último si no existe (31 → 30 de abril), sin correr las siguientes.
 */
export function occurrenceAt(firstAt: Date, frequency: SeriesFrequency, index: number): Date {
  if (frequency !== 'MONTHLY') return new Date(firstAt.getTime() + index * (frequency === 'WEEKLY' ? 7 : 14) * DAY);
  const co = new Date(firstAt.getTime() - CO_OFFSET);
  const month = co.getUTCMonth() + index;
  const lastDay = new Date(Date.UTC(co.getUTCFullYear(), month + 1, 0)).getUTCDate();
  return new Date(
    Date.UTC(co.getUTCFullYear(), month, Math.min(co.getUTCDate(), lastDay), co.getUTCHours(), co.getUTCMinutes()) + CO_OFFSET,
  );
}

/** Primera fecha desde `fromIndex` que aún da tiempo de atender. */
export function nextUsable(firstAt: Date, frequency: SeriesFrequency, fromIndex: number, now = new Date()) {
  let index = fromIndex;
  while (occurrenceAt(firstAt, frequency, index).getTime() < now.getTime() + MIN_NOTICE_MS) index++;
  return { nextIndex: index, nextAt: occurrenceAt(firstAt, frequency, index) };
}

/**
 * ¿Toca recordar el servicio? Un día antes; si se acordó con menos de un día,
 * dos horas antes (y si se acordó con menos de cuatro, no hace falta).
 */
export function reminderDue(scheduledAt: Date, agreedAt: Date, now = new Date()): boolean {
  const left = scheduledAt.getTime() - now.getTime();
  const notice = scheduledAt.getTime() - agreedAt.getTime();
  if (left <= 0 || notice < 4 * HOUR) return false;
  return left <= (notice > DAY ? DAY : 2 * HOUR);
}

/** "vie, 8 ene, 9:00 a. m." en hora de Colombia. */
export const serviceDateLabel = (d: Date) =>
  d.toLocaleString('es-CO', { timeZone: 'America/Bogota', weekday: 'short', day: 'numeric', month: 'short', hour: 'numeric', minute: '2-digit' });

export const FREQUENCY_LABEL: Record<SeriesFrequency, string> = {
  WEEKLY: 'cada semana',
  BIWEEKLY: 'cada dos semanas',
  MONTHLY: 'cada mes',
};

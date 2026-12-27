/**
 * Plazo para confirmar un servicio entregado. Si el solicitante no confirma ni
 * reporta un problema, el contrato se cierra solo al vencer. Funciones puras.
 */
const HOUR = 60 * 60 * 1000;

export const confirmHours = () => {
  const v = Number(process.env.SHOTRA_CONFIRM_HOURS);
  return Number.isFinite(v) && v >= 24 ? v : 72;
};

export const confirmationDueAt = (from = new Date()) => new Date(from.getTime() + confirmHours() * HOUR);

/** Recordatorios: cuando faltan 48 h y cuando faltan 24 h. */
export const REMINDER_HOURS_LEFT = [48, 24];

/**
 * Cuántos recordatorios deberían haberse enviado ya. Si es mayor que los
 * enviados, toca uno (solo uno aunque se hayan saltado varios).
 */
export function remindersDue(dueAt: Date, now = new Date()): number {
  const left = dueAt.getTime() - now.getTime();
  return REMINDER_HOURS_LEFT.filter((h) => left <= h * HOUR).length;
}

/** "lunes, 28 de diciembre, 3:00 p. m." en hora de Colombia. */
export const dueLabel = (d: Date) =>
  d.toLocaleString('es-CO', { timeZone: 'America/Bogota', weekday: 'long', day: 'numeric', month: 'long', hour: 'numeric', minute: '2-digit' });

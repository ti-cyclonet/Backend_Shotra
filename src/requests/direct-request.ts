/**
 * Solicitud directa ("Volver a contratar"): va primero solo al ofertante que
 * el solicitante eligió. Mientras `invitedUntil` tenga valor es privada; al
 * abrirse a los demás queda en null. Funciones puras para poder probarlas.
 */
const HOUR = 60 * 60 * 1000;
const envNum = (name: string, def: number) => {
  const v = Number(process.env[name]);
  return Number.isFinite(v) && v > 0 ? v : def;
};

export const directConfig = () => ({
  hours: envNum('SHOTRA_DIRECT_HOURS', 24),
  urgentHours: envNum('SHOTRA_DIRECT_URGENT_HOURS', 2),
});

/**
 * Hasta cuándo espera al ofertante elegido. Si el servicio tiene fecha, como
 * máximo la mitad del tiempo que falta: el resto queda para buscar a otro.
 */
export function directUntil(from: Date, isUrgent: boolean, scheduledAt?: Date | null): Date {
  const cfg = directConfig();
  let ms = (isUrgent ? cfg.urgentHours : cfg.hours) * HOUR;
  if (scheduledAt) ms = Math.min(ms, Math.max(0, scheduledAt.getTime() - from.getTime()) / 2);
  return new Date(from.getTime() + Math.max(ms, HOUR / 2));
}

/** ¿Puede verla (y ofertar) este perfil? */
export function canSeeRequest(
  r: { requesterId: string; invitedProviderId: string | null; invitedUntil: Date | null },
  profileId?: string | null,
): boolean {
  return !r.invitedUntil || (!!profileId && [r.requesterId, r.invitedProviderId].includes(profileId));
}

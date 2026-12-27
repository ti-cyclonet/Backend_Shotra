/**
 * A quién se avisa de una solicitud nueva. Funciones puras (sin base de datos)
 * para poder probarlas.
 */
const envNum = (name: string, def: number) => {
  const v = Number(process.env[name]);
  return Number.isFinite(v) && v > 0 ? v : def;
};

export const alertConfig = () => ({
  /** Máximo de ofertantes avisados por solicitud (los más cercanos). */
  maxProviders: envNum('SHOTRA_ALERT_MAX_PROVIDERS', 30),
  /** Máximo de avisos de solicitudes nuevas por ofertante en 24 h. */
  maxPerDay: envNum('SHOTRA_ALERT_MAX_PER_DAY', 10),
});

export interface Point { lat: number; lng: number }

export function distanceKm(a: Point, b: Point): number {
  const rad = (d: number) => (d * Math.PI) / 180;
  const h =
    Math.sin(rad(b.lat - a.lat) / 2) ** 2 +
    Math.cos(rad(a.lat)) * Math.cos(rad(b.lat)) * Math.sin(rad(b.lng - a.lng) / 2) ** 2;
  return 2 * 6371 * Math.asin(Math.min(1, Math.sqrt(h)));
}

/** Donde empieza el trabajo: la recogida en domicilios; si no, la dirección del servicio. */
export function startPoint(r: {
  originLatitude: number | null; originLongitude: number | null; latitude: number | null; longitude: number | null;
}): Point | null {
  if (r.originLatitude != null && r.originLongitude != null) return { lat: r.originLatitude, lng: r.originLongitude };
  if (r.latitude != null && r.longitude != null) return { lat: r.latitude, lng: r.longitude };
  return null;
}

export interface AlertCandidate {
  id: string;
  latitude: number | null;
  longitude: number | null;
  serviceRadius: number;
  /** Avisos de solicitudes nuevas recibidos en las últimas 24 h. */
  recentAlerts: number;
}

/**
 * Ofertantes a avisar, del más cercano al más lejano. Cada quien según su
 * propio radio; un trabajo remoto no mira distancia. Sin ubicación (de la
 * solicitud o del ofertante) no se avisa: no hay cómo saber si queda cerca.
 */
export function selectProviders(
  candidates: AlertCandidate[],
  start: Point | null,
  isRemote: boolean,
  cfg = alertConfig(),
): { id: string; km: number | null }[] {
  return candidates
    .filter((c) => c.recentAlerts < cfg.maxPerDay)
    .map((c) => {
      if (isRemote) return { id: c.id, km: null };
      if (!start || c.latitude == null || c.longitude == null) return null;
      const km = distanceKm(start, { lat: c.latitude, lng: c.longitude });
      return km <= c.serviceRadius ? { id: c.id, km } : null;
    })
    .filter((x): x is { id: string; km: number | null } => !!x)
    .sort((a, b) => (a.km ?? 0) - (b.km ?? 0))
    .slice(0, cfg.maxProviders);
}

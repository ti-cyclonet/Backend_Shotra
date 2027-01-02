/** Motivos para reportar a una persona (la app y InOut muestran las etiquetas). */
export const REPORT_REASONS = ['UNSAFE', 'HARASSMENT', 'FRAUD', 'IMPERSONATION', 'INAPPROPRIATE', 'OTHER'] as const;
export type ReportReason = (typeof REPORT_REASONS)[number];

/** Reportes por persona al día: suficiente para un caso real, no para acosar a soporte. */
export const MAX_REPORTS_PER_DAY = 10;

/** Los de seguridad personal van primero; el resto, del más antiguo al más nuevo. */
export function reportOrder(a: { reason: string; createdAt: Date }, b: { reason: string; createdAt: Date }): number {
  const urgent = (r: { reason: string }) => (r.reason === 'UNSAFE' ? 0 : 1);
  return urgent(a) - urgent(b) || a.createdAt.getTime() - b.createdAt.getTime();
}

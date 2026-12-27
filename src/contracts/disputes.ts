/** Motivos que puede reportar cada parte (la app muestra las etiquetas). */
export const DISPUTE_REASONS = {
  REQUESTER: ['NOT_DONE', 'INCOMPLETE', 'BAD_QUALITY', 'DAMAGE', 'PRICE', 'OTHER'],
  PROVIDER: ['NOT_PAID', 'PARTIAL_PAYMENT', 'OTHER'],
} as const;

export const ALL_DISPUTE_REASONS = [...new Set([...DISPUTE_REASONS.REQUESTER, ...DISPUTE_REASONS.PROVIDER])];

export type DisputeResolution = 'WITHDRAWN' | 'CONFIRMED' | 'CANCELLED' | 'SUPPORT_COMPLETED' | 'SUPPORT_CANCELLED';

/** Usuarios de Authoriza que atienden soporte (SHOTRA_SUPPORT_USER_IDS, separados por coma). */
export const supportUserIds = () =>
  (process.env.SHOTRA_SUPPORT_USER_IDS || '').split(',').map((s) => s.trim()).filter(Boolean);

/**
 * adminShotra no sirve para esto: es un rol que tuvieron clientes del antiguo
 * plan PRO. Sin la variable, nadie es soporte.
 */
export const isSupportUser = (userId?: string) => !!userId && supportUserIds().includes(userId);

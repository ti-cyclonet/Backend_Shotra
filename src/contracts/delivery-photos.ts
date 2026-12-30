/** Fotos de la entrega: reglas puras. */
export const MAX_DELIVERY_PHOTOS = 4;
export const PHOTO_TYPES = ['image/jpeg', 'image/png', 'image/webp', 'image/heic', 'image/heif'];

/** Antes de entregar las prepara; después solo puede sumar pruebas mientras no se cierre. */
const BEFORE = ['SIGNED', 'IN_PROGRESS'];
const AFTER = ['PENDING_CONFIRMATION', 'DISPUTED'];

export const canAddPhoto = (status: string) => BEFORE.includes(status) || AFTER.includes(status);
/** Lo que el solicitante ya pudo ver no se borra. */
export const canRemovePhoto = (status: string) => BEFORE.includes(status);

/**
 * Qué fotos ve quien consulta: el ofertante las suyas; el solicitante, solo
 * cuando se marcó la entrega (o si se cerró/canceló después de ella).
 */
export function visiblePhotos<T>(photos: T[], c: { requesterId: string; providerId: string; providerCompletedAt: Date | null }, viewerId?: string | null): T[] {
  if (viewerId && viewerId === c.providerId) return photos;
  if (viewerId && viewerId === c.requesterId && c.providerCompletedAt) return photos;
  return [];
}

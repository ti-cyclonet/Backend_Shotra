import { createCipheriv, createDecipheriv, createHash, randomBytes } from 'crypto';

/** Verificación de identidad: reglas puras, interruptor y cifrado. */
export const PHOTO_KINDS = ['FRONT', 'BACK', 'SELFIE'] as const;
export type PhotoKind = (typeof PHOTO_KINDS)[number];

/** Debe coincidir con SHOTRA_IDENTITY_CONSENT.version de la app: si cambia el texto, cambia en los dos. */
export const IDENTITY_CONSENT_VERSION = 'shotra-identidad-borrador-2027-01-02';

export const MAX_PHOTO_BYTES = 8 * 1024 * 1024;
/** Envíos por persona cada 30 días. */
export const MAX_SUBMISSIONS = 5;
/** Borrador abandonado: sus fotos se borran a las 24 h. */
export const DRAFT_HOURS = 24;
/** Sin revisar: las fotos se borran a los 30 días y la persona puede volver a enviar. */
export const PENDING_DAYS = 30;

/**
 * Apagada por defecto. Solo se enciende con el texto de autorización aprobado
 * (ver README) y con una clave para cifrar las fotos.
 */
export function identityEnabled(env = process.env): boolean {
  return env.SHOTRA_IDENTITY_ENABLED === 'true' && (env.SHOTRA_IDENTITY_KEY ?? '').length >= 32;
}

/** Nombre y apellido, solo letras: será el nombre visible si se aprueba. */
export function cleanFullName(value: string): string | null {
  const name = value.normalize('NFC').trim().replace(/\s+/g, ' ');
  return name.length <= 80 && /^[\p{L}\p{M}'’.-]+( [\p{L}\p{M}'’.-]+)+$/u.test(name) ? name : null;
}

/** Tipo real según el contenido: el que declara el cliente no es confiable. */
export function imageMime(b: Buffer): string | null {
  if (b.length < 12) return null;
  if (b[0] === 0xff && b[1] === 0xd8 && b[2] === 0xff) return 'image/jpeg';
  if (b.subarray(0, 8).equals(Buffer.from([0x89, 0x50, 0x4e, 0x47, 0x0d, 0x0a, 0x1a, 0x0a]))) return 'image/png';
  if (b.toString('latin1', 0, 4) === 'RIFF' && b.toString('latin1', 8, 12) === 'WEBP') return 'image/webp';
  return null;
}

const keyOf = (secret: string) => createHash('sha256').update(secret).digest();

/** AES-256-GCM: [iv 12][etiqueta 16][cifrado]. `context` ata la foto a su caso. */
export function sealPhoto(data: Buffer, context: string, secret = process.env.SHOTRA_IDENTITY_KEY ?? ''): Buffer {
  const iv = randomBytes(12);
  const c = createCipheriv('aes-256-gcm', keyOf(secret), iv).setAAD(Buffer.from(context));
  const body = Buffer.concat([c.update(data), c.final()]);
  return Buffer.concat([iv, c.getAuthTag(), body]);
}

export function openPhoto(sealed: Buffer, context: string, secret = process.env.SHOTRA_IDENTITY_KEY ?? ''): Buffer {
  const d = createDecipheriv('aes-256-gcm', keyOf(secret), sealed.subarray(0, 12)).setAAD(Buffer.from(context));
  d.setAuthTag(sealed.subarray(12, 28));
  return Buffer.concat([d.update(sealed.subarray(28)), d.final()]);
}

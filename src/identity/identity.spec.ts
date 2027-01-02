import { cleanFullName, identityEnabled, imageMime, openPhoto, sealPhoto } from './identity';

const KEY = 'k'.repeat(32);

describe('verificación de identidad', () => {
  it('apagada si falta el interruptor o una clave suficiente', () => {
    const on = (env: object) => identityEnabled(env as NodeJS.ProcessEnv);
    expect(on({})).toBe(false);
    expect(on({ SHOTRA_IDENTITY_ENABLED: 'true' })).toBe(false);
    expect(on({ SHOTRA_IDENTITY_ENABLED: 'true', SHOTRA_IDENTITY_KEY: 'corta' })).toBe(false);
    expect(on({ SHOTRA_IDENTITY_KEY: KEY })).toBe(false);
    expect(on({ SHOTRA_IDENTITY_ENABLED: 'true', SHOTRA_IDENTITY_KEY: KEY })).toBe(true);
  });

  it('pide nombre y apellido, sin números ni símbolos', () => {
    expect(cleanFullName('  María   José Peña ')).toBe('María José Peña');
    expect(cleanFullName("Ana O'Brien-Díaz")).toBe("Ana O'Brien-Díaz");
    for (const bad of ['Carlos', 'carlos123 perez', 'Ana <b>', 'A '.repeat(60), '']) expect(cleanFullName(bad)).toBeNull();
  });

  it('reconoce la imagen por su contenido', () => {
    expect(imageMime(Buffer.from([0xff, 0xd8, 0xff, 0, 0, 0, 0, 0, 0, 0, 0, 0]))).toBe('image/jpeg');
    expect(imageMime(Buffer.from('RIFF0000WEBP'))).toBe('image/webp');
    expect(imageMime(Buffer.from('<html><body>hola'))).toBeNull();
  });

  it('cifra, y no abre con otra clave, otro caso ni si se alteró', () => {
    const photo = Buffer.from('foto de la cédula');
    const sealed = sealPhoto(photo, 'v1:FRONT', KEY);
    expect(sealed.includes(photo)).toBe(false);
    expect(openPhoto(sealed, 'v1:FRONT', KEY)).toEqual(photo);
    expect(() => openPhoto(sealed, 'v1:FRONT', 'x'.repeat(32))).toThrow();
    expect(() => openPhoto(sealed, 'v2:FRONT', KEY)).toThrow();
    sealed[sealed.length - 1] ^= 1;
    expect(() => openPhoto(sealed, 'v1:FRONT', KEY)).toThrow();
  });
});

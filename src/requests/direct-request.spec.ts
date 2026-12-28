import { canSeeRequest, directUntil } from './direct-request';
import { expiryReason } from './request-expiry';

const now = new Date('2026-12-28T12:00:00Z');
const H = 36e5;
const hours = (d: Date) => (d.getTime() - now.getTime()) / H;

describe('solicitud directa', () => {
  it('espera 24 h, o 2 h si es urgente', () => {
    expect(hours(directUntil(now, false))).toBe(24);
    expect(hours(directUntil(now, true))).toBe(2);
  });

  it('con fecha de servicio deja al menos la mitad del tiempo para buscar a otro', () => {
    expect(hours(directUntil(now, false, new Date(now.getTime() + 10 * H)))).toBe(5);
    expect(hours(directUntil(now, false, new Date(now.getTime() + 100 * H)))).toBe(24);
    expect(hours(directUntil(now, true, new Date(now.getTime() + 0.2 * H)))).toBe(0.5);
  });

  it('mientras es directa solo la ven las dos partes', () => {
    const r = { requesterId: 'a', invitedProviderId: 'b', invitedUntil: now };
    expect(['a', 'b', 'c', null].map((id) => canSeeRequest(r, id))).toEqual([true, true, false, false]);
    expect(canSeeRequest({ ...r, invitedUntil: null }, null)).toBe(true);
  });

  it('directa no vence por falta de ofertas, pero sí por fecha pasada', () => {
    const r = { status: 'PUBLISHED', createdAt: new Date(now.getTime() - 60 * H), expiresAt: new Date(now.getTime() - H), scheduledAt: null, pendingProposals: 0 };
    expect(expiryReason(r, now)).toBe('NO_OFFERS');
    expect(expiryReason({ ...r, invitedUntil: now }, now)).toBeNull();
    expect(expiryReason({ ...r, invitedUntil: now, scheduledAt: new Date(now.getTime() - 5 * H) }, now)).toBe('SCHEDULE_PASSED');
  });
});

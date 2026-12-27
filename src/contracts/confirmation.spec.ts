import { confirmHours, confirmationDueAt, remindersDue } from './confirmation';
import { isSupportUser } from './disputes';

const now = new Date('2026-12-28T15:00:00Z');
const inHours = (h: number) => new Date(now.getTime() + h * 3600e3);

describe('plazo de confirmación', () => {
  afterEach(() => { delete process.env.SHOTRA_CONFIRM_HOURS; delete process.env.SHOTRA_SUPPORT_USER_IDS; });

  it('son 72 h, y un valor inválido o muy corto no lo cambia', () => {
    expect(confirmationDueAt(now)).toEqual(inHours(72));
    process.env.SHOTRA_CONFIRM_HOURS = '1';
    expect(confirmHours()).toBe(72);
    process.env.SHOTRA_CONFIRM_HOURS = '96';
    expect(confirmHours()).toBe(96);
  });

  it('recuerda cuando faltan 48 h y 24 h', () => {
    expect([72, 49, 48, 25, 24, 1].map((h) => remindersDue(inHours(h), now))).toEqual([0, 0, 1, 1, 2, 2]);
  });

  it('sin configurar, nadie es soporte', () => {
    expect(isSupportUser('')).toBe(false);
    expect(isSupportUser('u1')).toBe(false);
    process.env.SHOTRA_SUPPORT_USER_IDS = 'u1, u2';
    expect(isSupportUser('u2')).toBe(true);
    expect(isSupportUser('u3')).toBe(false);
  });
});

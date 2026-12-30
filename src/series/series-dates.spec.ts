import { nextUsable, occurrenceAt, reminderDue } from './series-dates';

const H = 3600e3;
const iso = (d: Date) => d.toISOString();

describe('fechas de una serie', () => {
  it('semanal y quincenal conservan día y hora', () => {
    const first = new Date('2027-01-08T14:00:00Z');
    expect(iso(occurrenceAt(first, 'WEEKLY', 3))).toBe('2027-01-29T14:00:00.000Z');
    expect(iso(occurrenceAt(first, 'BIWEEKLY', 2))).toBe('2027-02-05T14:00:00.000Z');
  });

  it('mensual usa el último día si no existe y vuelve al 31', () => {
    const first = new Date('2027-01-31T14:00:00Z');
    expect([1, 2, 3, 12].map((i) => iso(occurrenceAt(first, 'MONTHLY', i)).slice(0, 10))).toEqual(['2027-02-28', '2027-03-31', '2027-04-30', '2028-01-31']);
  });

  it('mensual cuenta el día de Colombia aunque en UTC ya sea el siguiente', () => {
    // 31 de enero, 8 p. m. en Colombia = 1 de febrero en UTC
    const first = new Date('2027-02-01T01:00:00Z');
    expect(iso(occurrenceAt(first, 'MONTHLY', 1))).toBe('2027-03-01T01:00:00.000Z'); // 28 de febrero, 8 p. m.
    expect(iso(occurrenceAt(first, 'MONTHLY', 2))).toBe('2027-04-01T01:00:00.000Z'); // 31 de marzo, 8 p. m.
  });

  it('salta las fechas que ya pasaron o están muy cerca', () => {
    const first = new Date('2027-01-08T14:00:00Z');
    expect(nextUsable(first, 'WEEKLY', 0, new Date('2027-01-08T11:59:00Z')).nextIndex).toBe(0);
    expect(nextUsable(first, 'WEEKLY', 0, new Date('2027-01-08T13:00:00Z')).nextIndex).toBe(1);
    expect(nextUsable(first, 'WEEKLY', 1, new Date('2027-02-01T00:00:00Z')).nextIndex).toBe(4);
  });
});

describe('recordatorio del servicio', () => {
  const at = new Date('2027-01-08T14:00:00Z');
  const before = (h: number) => new Date(at.getTime() - h * H);
  it('un día antes si se acordó con tiempo', () => {
    expect(reminderDue(at, before(60), before(25))).toBe(false);
    expect(reminderDue(at, before(60), before(24))).toBe(true);
    expect(reminderDue(at, before(60), before(0))).toBe(false);
  });
  it('dos horas antes si se acordó el mismo día; nada si fue sobre la hora', () => {
    expect(reminderDue(at, before(10), before(9))).toBe(false);
    expect(reminderDue(at, before(10), before(2))).toBe(true);
    expect(reminderDue(at, before(3), before(1))).toBe(false);
  });
});

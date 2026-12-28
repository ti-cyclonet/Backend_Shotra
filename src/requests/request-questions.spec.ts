import { hasContactInfo, visibleQuestions } from './request-questions';

describe('hasContactInfo', () => {
  it.each([
    'Llámame al 3001234567', 'mi cel es 300 123 45 67', '+57 300-123-4567', '(301) 555 0000', 'fijo 601 234 5678',
    'escribe a ana@correo.co', 'escribe a a@b.co', 'soy @anaplomera en insta', '@ana_p', 'https://ejemplo.co/x', 'www.ejemplo.co', 'wa.me/57300', 'mira miweb.com',
  ])('bloquea: %s', (t) => expect(hasContactInfo(t)).toBe(true));

  it.each([
    '¿Hay ascensor?', 'Calle 100 # 15-20 apto 301', 'Cuesta $1.300.000', 'Entre 3.500.000 - 4.000.000', 'Pesa 30 kg y mide 120 x 60 x 200',
    'Es a las 3:30 el 30/12/2026', 'Modelo 3X-2000', 'Sí, el piso 3.También hay parqueadero', 'Serie 1234567890123', '3 cajas @ 5000 cada una',
  ])('permite: %s', (t) => expect(hasContactInfo(t)).toBe(false));
});

describe('visibleQuestions', () => {
  const at = new Date();
  const row = (id: string, askerId: string, answer: string | null) => ({
    id, askerId, question: '¿?', answer, answeredAt: answer ? at : null, createdAt: at, asker: { displayName: `Nombre ${askerId}` },
  });
  const rows = [row('1', 'ana', null), row('2', 'beto', null), row('3', 'beto', 'Sí')];

  it('el solicitante ve todas, con nombre', () => {
    const l = visibleQuestions(rows, 'cli', true);
    expect(l.map((q) => q.id)).toEqual(['1', '2', '3']);
    expect(l[0].askerName).toBe('Nombre ana');
  });
  it('un ofertante ve las suyas y las respondidas, sin nombres ajenos', () => {
    const l = visibleQuestions(rows, 'ana', false);
    expect(l.map((q) => [q.id, q.mine])).toEqual([['1', true], ['3', false]]);
    expect(JSON.stringify(l)).not.toContain('beto');
  });
  it('sin perfil solo se ven las respondidas', () => {
    expect(visibleQuestions(rows, null, false).map((q) => [q.id, q.mine])).toEqual([['3', false]]);
  });
});

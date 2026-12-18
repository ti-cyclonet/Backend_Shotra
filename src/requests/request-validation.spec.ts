import { BadRequestException } from '@nestjs/common';
import { assertRequestRules } from './request-validation';

describe('assertRequestRules', () => {
  it('un mantenimiento exige el equipo', () => {
    expect(() => assertRequestRules({ requiresEquipment: true }, {})).toThrow(BadRequestException);
    expect(() => assertRequestRules({ requiresEquipment: true }, { equipmentTypeKey: '  ' })).toThrow('Elige el equipo');
    expect(() => assertRequestRules({ requiresEquipment: true }, { equipmentTypeKey: 'ascensor' })).not.toThrow();
  });

  it('las demás categorías no piden equipo', () => {
    expect(() => assertRequestRules({ requiresEquipment: false }, {})).not.toThrow();
  });

  it('un domicilio sigue exigiendo la dirección de entrega', () => {
    expect(() => assertRequestRules({ requiresRoute: true }, { address: '' })).toThrow('dirección de entrega');
  });
});

import { parseProposedAt } from '../proposals/proposals.service';

describe('parseProposedAt (fecha propuesta en la oferta)', () => {
  const now = new Date('2026-12-19T15:00:00Z');
  it('sin fecha es null; una fecha futura vale', () => {
    expect(parseProposedAt(undefined, now)).toBeNull();
    expect(parseProposedAt('2026-12-22T14:00:00.000Z', now)?.toISOString()).toBe('2026-12-22T14:00:00.000Z');
  });
  it('rechaza una fecha pasada, una a más de un año y una inválida', () => {
    expect(() => parseProposedAt('2026-12-19T12:00:00Z', now)).toThrow('ya pasó');
    expect(() => parseProposedAt('2028-01-10T12:00:00Z', now)).toThrow('próximo año');
    expect(() => parseProposedAt('mañana', now)).toThrow('no es válida');
  });
});

describe('assertRequestRules con subcategoría de mantenimiento', () => {
  const aires = { requiresEquipment: true, equipmentTypeKeys: ['aire-acondicionado'] };
  it('acepta los equipos de la subcategoría y "otro"', () => {
    expect(() => assertRequestRules(aires, { equipmentTypeKey: 'aire-acondicionado' })).not.toThrow();
    expect(() => assertRequestRules(aires, { equipmentTypeKey: 'otro' })).not.toThrow();
  });
  it('rechaza un equipo de otra subcategoría; sin lista (general) acepta cualquiera', () => {
    expect(() => assertRequestRules(aires, { equipmentTypeKey: 'ascensor' })).toThrow('no corresponde');
    expect(() => assertRequestRules({ requiresEquipment: true, equipmentTypeKeys: [] }, { equipmentTypeKey: 'ascensor' })).not.toThrow();
  });
});

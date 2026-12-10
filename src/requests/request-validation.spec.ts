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

import { UnauthorizedException } from '@nestjs/common';
import { ecosystemMetrics } from './ecosystem-metrics';
import { InternalController } from './internal.controller';

const prismaMock = () => ({
  $queryRaw: jest.fn().mockResolvedValue([{ userId: 'u1', lastAt: '2026-12-30T10:00:00Z', events7: 2, events30: 5 }]),
  serviceRequest: { count: jest.fn().mockResolvedValueOnce(10).mockResolvedValueOnce(7) },
  serviceContract: { count: jest.fn().mockResolvedValue(3) },
  contractDispute: { count: jest.fn().mockResolvedValue(1) },
  commissionCharge: {
    aggregate: jest.fn().mockResolvedValue({ _sum: { commissionAmount: 15400.4 }, _count: 4 }),
    groupBy: jest.fn().mockResolvedValue([{ providerId: 'a' }, { providerId: 'b' }]),
  },
});

describe('Uso de Shotra para Authoriza', () => {
  it('entrega actividad por usuario y cifras del negocio', async () => {
    const r = await ecosystemMetrics(prismaMock() as any);
    expect(r.application).toBe('Shotra');
    expect(r.activity).toHaveLength(1);
    expect(r.metrics).toEqual({
      requests30: 10, requestsWithProposals30: 7, completed30: 3, openDisputes: 1,
      commissionAccrued: 15400, commissionCharges: 4, commissionUsers: 2,
    });
  });

  it('sin la clave interna no responde', async () => {
    const c = new InternalController(prismaMock() as any, {} as any, {} as any);
    await expect(c.metrics('otra')).rejects.toThrow(UnauthorizedException);
    await expect(c.metrics()).rejects.toThrow(UnauthorizedException);
  });
});

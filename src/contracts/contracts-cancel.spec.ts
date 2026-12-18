import { BadRequestException, ForbiddenException } from '@nestjs/common';
import { ContractsService } from './contracts.service';

function setup(status = 'SIGNED', who = 'req-auth') {
  const contract: any = { id: 'c-1', code: 'SHO-00042', status, requestId: 'r-1', requesterId: 'req-profile', providerId: 'prov-profile' };
  const calls: any = { updateMany: [], requestUpdate: [] };
  const profiles: Record<string, any> = {
    'req-auth': { id: 'req-profile', displayName: 'Marta' },
    'prov-auth': { id: 'prov-profile', displayName: 'Carlos' },
    'otro-auth': { id: 'otro-profile', displayName: 'Otro' },
  };
  const tx: any = {
    serviceContract: {
      updateMany: jest.fn(async (a) => { calls.updateMany.push(a); return { count: 1 }; }),
      findUnique: jest.fn(async () => ({ ...contract, status: 'CANCELLED' })),
    },
    serviceRequest: { update: jest.fn(async (a) => calls.requestUpdate.push(a)) },
  };
  const prisma: any = {
    userProfile: { findUnique: jest.fn(async () => profiles[who]) },
    serviceContract: { findUnique: jest.fn(async () => contract) },
    $transaction: jest.fn(async (fn) => fn(tx)),
  };
  const notifications: any = { notify: jest.fn(async () => undefined) };
  const magenta: any = { notifyCancelled: jest.fn(async () => true) };
  const service = new ContractsService(prisma, notifications, {} as any, magenta);
  return { service, calls, notifications, magenta };
}

describe('ContractsService.cancel', () => {
  it('el solicitante cancela un contrato firmado: queda cancelado, avisa al ofertante y a Magenta', async () => {
    const { service, calls, notifications, magenta } = setup('SIGNED', 'req-auth');
    await service.cancel('req-auth', 'c-1', '  Ya lo arreglé  ');
    expect(calls.updateMany[0].data).toMatchObject({ status: 'CANCELLED', cancelledById: 'req-profile', cancelReason: 'Ya lo arreglé' });
    expect(calls.updateMany[0].where.status.in).toEqual(['PENDING', 'SIGNED', 'IN_PROGRESS']);
    expect(calls.requestUpdate[0]).toEqual({ where: { id: 'r-1' }, data: { status: 'CANCELLED' } });
    expect(notifications.notify).toHaveBeenCalledWith(expect.objectContaining({ profileId: 'prov-profile', type: 'CONTRACT_CANCELLED' }));
    expect(magenta.notifyCancelled).toHaveBeenCalledWith('c-1');
  });

  it('el ofertante también puede cancelar; se avisa al solicitante', async () => {
    const { service, notifications } = setup('PENDING', 'prov-auth');
    await service.cancel('prov-auth', 'c-1', 'No alcanzo a ir');
    expect(notifications.notify).toHaveBeenCalledWith(expect.objectContaining({ profileId: 'req-profile' }));
  });

  it('no se cancela después de marcar entregado, ni lo cancela alguien ajeno', async () => {
    await expect(setup('PENDING_CONFIRMATION').service.cancel('req-auth', 'c-1', 'Cambié de idea')).rejects.toBeInstanceOf(BadRequestException);
    await expect(setup('COMPLETED').service.cancel('req-auth', 'c-1', 'Cambié de idea')).rejects.toBeInstanceOf(BadRequestException);
    await expect(setup('SIGNED', 'otro-auth').service.cancel('otro-auth', 'c-1', 'Cambié de idea')).rejects.toBeInstanceOf(ForbiddenException);
  });

  it('cancelar dos veces no falla ni avisa de nuevo', async () => {
    const { service, notifications } = setup('CANCELLED');
    await service.cancel('req-auth', 'c-1', 'Otra vez');
    expect(notifications.notify).not.toHaveBeenCalled();
  });
});

import { BadRequestException } from '@nestjs/common';
import { MagentaBridgeService } from './magenta-bridge.service';

const PROVIDER_AUTH = '11111111-1111-4111-8111-111111111111';

function setup(over: Record<string, unknown> = {}) {
  const contract: any = {
    id: 'c-1', code: 'SHO-00042', status: 'SIGNED', agreedPrice: 150000, currency: 'COP',
    requesterId: 'req-profile', providerId: 'prov-profile', magentaNotifiedAt: null, deliveryReportUrl: null,
    request: {
      title: 'Arreglar el aire', description: 'No enfría', scheduledAt: new Date('2026-12-10T14:00:00Z'),
      address: 'Cra 45', latitude: 4.6, longitude: -74.1, category: { name: 'Aires acondicionados' },
      requester: { authorizaUserId: 'req-auth', displayName: 'Marta Gómez', phone: '3001234567', email: 'marta@x.co' },
    },
    ...over,
  };
  const updates: any[] = [];
  const prisma: any = {
    serviceContract: {
      findUnique: jest.fn(async () => contract),
      update: jest.fn(async (args) => { updates.push(args.data); return {}; }),
      updateMany: jest.fn(async (args) => { updates.push(args.data); return { count: 1 }; }),
      findMany: jest.fn(async () => []),
    },
    userProfile: { findUnique: jest.fn(async () => ({ id: 'prov-profile', authorizaUserId: PROVIDER_AUTH, displayName: 'Carlos', email: 'c@x.co' })) },
  };
  const notifications: any = { notify: jest.fn(async () => undefined) };
  return { service: new MagentaBridgeService(prisma, notifications), prisma, notifications, updates, contract };
}

describe('MagentaBridgeService.notifyContract', () => {
  const realFetch = global.fetch;
  afterEach(() => { global.fetch = realFetch; });

  it('envía el contrato firmado a Magenta y guarda el código de la OT', async () => {
    const fetchMock = jest.fn(async () => ({ ok: true, json: async () => ({ created: true, workOrderCode: 'MGT-001-00007' }) }));
    global.fetch = fetchMock as any;
    const { service, updates } = setup();
    await expect(service.notifyContract('c-1')).resolves.toBe(true);
    const [url, init] = fetchMock.mock.calls[0] as any;
    expect(url).toMatch(/\/api\/internal\/shotra\/contracts$/);
    expect(JSON.parse(init.body)).toMatchObject({
      contractId: 'c-1', code: 'SHO-00042', agreedPrice: 150000,
      provider: { authorizaUserId: PROVIDER_AUTH },
      requester: { authorizaUserId: 'req-auth', name: 'Marta Gómez' },
      request: { title: 'Arreglar el aire', category: 'Aires acondicionados', scheduledAt: '2026-12-10T14:00:00.000Z' },
    });
    expect(updates[0]).toMatchObject({ magentaWorkOrderCode: 'MGT-001-00007' });
    expect(updates[0].magentaNotifiedAt).toBeInstanceOf(Date);
  });

  it('si Magenta no responde, queda para el reintento', async () => {
    global.fetch = jest.fn(async () => ({ ok: false, status: 502 })) as any;
    const { service, updates } = setup();
    await expect(service.notifyContract('c-1')).resolves.toBe(false);
    expect(updates).toHaveLength(0);
  });

  it('no avisa un contrato sin firmar ni uno ya avisado', async () => {
    const fetchMock = jest.fn();
    global.fetch = fetchMock as any;
    await setup({ status: 'PENDING' }).service.notifyContract('c-1');
    await setup({ magentaNotifiedAt: new Date() }).service.notifyContract('c-1');
    expect(fetchMock).not.toHaveBeenCalled();
  });
});

describe('MagentaBridgeService.delivered', () => {
  it('deja el contrato por confirmar con el informe y avisa al solicitante', async () => {
    const { service, updates, notifications } = setup();
    const res = await service.delivered('c-1', { providerAuthorizaUserId: PROVIDER_AUTH, reportUrl: 'https://magenta.cyclonet.com.co/informe/abc', workOrderCode: 'MGT-001-00007' });
    expect(res).toEqual({ status: 'PENDING_CONFIRMATION', alreadyDelivered: false });
    expect(updates[0]).toMatchObject({ status: 'PENDING_CONFIRMATION', deliveryReportUrl: 'https://magenta.cyclonet.com.co/informe/abc' });
    expect(notifications.notify.mock.calls[0][0]).toMatchObject({ profileId: 'req-profile', type: 'CONTRACT_COMPLETED' });
  });

  it('solo lo puede entregar el ofertante del contrato', async () => {
    const { service } = setup();
    await expect(service.delivered('c-1', { providerAuthorizaUserId: 'otro' })).rejects.toBeInstanceOf(BadRequestException);
  });

  it('repetir el aviso no falla y no vuelve a notificar', async () => {
    const { service, notifications } = setup({ status: 'PENDING_CONFIRMATION' });
    await expect(service.delivered('c-1', { providerAuthorizaUserId: PROVIDER_AUTH })).resolves.toMatchObject({ alreadyDelivered: true });
    expect(notifications.notify).not.toHaveBeenCalled();
  });

  it('un contrato en disputa no cambia', async () => {
    // En disputa ya se había entregado: Magenta deja de reintentar
    const { service, updates } = setup({ status: 'DISPUTED' });
    await expect(service.delivered('c-1', { providerAuthorizaUserId: PROVIDER_AUTH })).resolves.toEqual({ status: 'DISPUTED', alreadyDelivered: true });
    expect(updates).toHaveLength(0);
  });

  it('ignora un enlace que no es http(s)', async () => {
    const { service, updates } = setup();
    await service.delivered('c-1', { providerAuthorizaUserId: PROVIDER_AUTH, reportUrl: 'javascript:alert(1)' });
    expect(updates[0].deliveryReportUrl).toBeNull();
  });
});

describe('MagentaBridgeService equipos', () => {
  const realFetch = global.fetch;
  afterEach(() => { global.fetch = realFetch; });

  it('envía el equipo de la solicitud con el contrato', async () => {
    const fetchMock = jest.fn(async () => ({ ok: true, json: async () => ({ created: true }) }));
    global.fetch = fetchMock as any;
    const { service, contract } = setup();
    Object.assign(contract.request, { equipmentTypeKey: 'ascensor', equipmentTypeName: 'Ascensor', equipmentBrand: 'Schindler', equipmentModel: null, equipmentLocation: 'Torre A' });
    await service.notifyContract('c-1');
    const body = JSON.parse((fetchMock.mock.calls[0] as any)[1].body);
    expect(body.request.equipment).toEqual({ typeKey: 'ascensor', typeName: 'Ascensor', brand: 'Schindler', location: 'Torre A' });
  });

  it('lee el catálogo de Magenta y lo guarda 10 minutos', async () => {
    const list = [{ key: 'ascensor', name: 'Ascensor', icon: 'building-up' }];
    const fetchMock = jest.fn(async () => ({ ok: true, json: async () => list }));
    global.fetch = fetchMock as any;
    const { service } = setup();
    await expect(service.equipmentTypes()).resolves.toEqual(list);
    await service.equipmentTypes();
    expect(fetchMock).toHaveBeenCalledTimes(1);
  });

  it('si Magenta no responde, usa el respaldo con los mismos tipos', async () => {
    global.fetch = jest.fn(async () => { throw new Error('ECONNREFUSED'); }) as any;
    const { service } = setup();
    const keys = (await service.equipmentTypes()).map((t) => t.key);
    expect(keys).toEqual(expect.arrayContaining(['aire-acondicionado', 'ascensor', 'compresor-aire', 'otro']));
  });
});

describe('MagentaBridgeService.notifyCancelled', () => {
  const realFetch = global.fetch;
  afterEach(() => { global.fetch = realFetch; });
  const cancelled = { status: 'CANCELLED', magentaWorkOrderCode: 'MGT-001-00007', magentaCancelSyncedAt: null, cancelReason: 'Ya lo arreglé', cancelledById: 'req-profile' };

  it('avisa a Magenta la cancelación con el motivo y marca el aviso', async () => {
    const fetchMock = jest.fn(async () => ({ ok: true, json: async () => ({}) }));
    global.fetch = fetchMock as any;
    const { service, updates } = setup(cancelled);
    await expect(service.notifyCancelled('c-1')).resolves.toBe(true);
    const [url, init] = fetchMock.mock.calls[0] as any;
    expect(url).toMatch(/\/api\/internal\/shotra\/contracts\/c-1\/cancelled$/);
    expect(JSON.parse(init.body)).toEqual({ providerAuthorizaUserId: PROVIDER_AUTH, reason: 'Ya lo arreglé', byRequester: true });
    expect(updates[0].magentaCancelSyncedAt).toBeInstanceOf(Date);
  });

  it('no avisa si el ofertante no tenía OT en Magenta, ni dos veces', async () => {
    const fetchMock = jest.fn();
    global.fetch = fetchMock as any;
    await expect(setup({ ...cancelled, magentaWorkOrderCode: null }).service.notifyCancelled('c-1')).resolves.toBe(false);
    await expect(setup({ ...cancelled, magentaCancelSyncedAt: new Date() }).service.notifyCancelled('c-1')).resolves.toBe(false);
    expect(fetchMock).not.toHaveBeenCalled();
  });

  it('si Magenta no responde, queda para el reintento', async () => {
    global.fetch = jest.fn(async () => ({ ok: false, status: 503 })) as any;
    const { service, updates } = setup(cancelled);
    await expect(service.notifyCancelled('c-1')).resolves.toBe(false);
    expect(updates).toHaveLength(0);
  });

  it('una entrega que llega de Magenta para un contrato cancelado no falla (deja de reintentar)', async () => {
    const { service, updates } = setup({ status: 'CANCELLED' });
    await expect(service.delivered('c-1', { providerAuthorizaUserId: PROVIDER_AUTH })).resolves.toEqual({ status: 'CANCELLED', cancelled: true });
    expect(updates).toHaveLength(0);
  });
});

describe('MagentaBridgeService con fecha acordada', () => {
  const realFetch = global.fetch;
  afterEach(() => { global.fetch = realFetch; });
  it('envía a Magenta la fecha que propuso el ofertante en vez de la de la solicitud', async () => {
    const fetchMock = jest.fn(async () => ({ ok: true, json: async () => ({}) }));
    global.fetch = fetchMock as any;
    const { service } = setup({ scheduledAt: new Date('2026-12-12T20:00:00Z') });
    await service.notifyContract('c-1');
    expect(JSON.parse((fetchMock.mock.calls[0] as any)[1].body).request.scheduledAt).toBe('2026-12-12T20:00:00.000Z');
  });
});

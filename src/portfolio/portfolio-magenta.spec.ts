import { BadRequestException, ConflictException, NotFoundException } from '@nestjs/common';
import { PortfolioService } from './portfolio.service';

const URL = 'https://res.cloudinary.com/demo/image/upload/magenta/evidencias/t/wo/ev.jpg';

function setup(opts: { profile?: any; existing?: any; count?: number } = {}) {
  const prisma: any = {
    userProfile: { findUnique: jest.fn(async () => (opts.profile === undefined ? { id: 'p1' } : opts.profile)) },
    portfolioItem: {
      findFirst: jest.fn(async () => opts.existing ?? null),
      count: jest.fn(async () => opts.count ?? 0),
      create: jest.fn(async (args) => ({ id: 'item-1', ...args.data })),
    },
    serviceCategory: { findUnique: jest.fn(async () => ({ id: 'cat-mant' })) },
  };
  return { service: new PortfolioService(prisma, {} as any), prisma };
}

describe('PortfolioService.addFromMagenta', () => {
  const input = { providerAuthorizaUserId: 'u1', imageUrl: URL, title: ' Mantenimiento de aire ', description: 'Después · LG' };

  it('agrega la misma imagen (sin volver a subirla) en la categoría de mantenimiento', async () => {
    const { service, prisma } = setup();
    await expect(service.addFromMagenta(input)).resolves.toMatchObject({ created: true });
    expect(prisma.portfolioItem.create.mock.calls[0][0].data).toEqual({
      profileId: 'p1', title: 'Mantenimiento de aire', description: 'Después · LG', imageUrl: URL, categoryId: 'cat-mant',
    });
  });

  it('llevar la misma foto dos veces no la duplica', async () => {
    const { service, prisma } = setup({ existing: { id: 'item-0' } });
    await expect(service.addFromMagenta(input)).resolves.toEqual({ item: { id: 'item-0' }, created: false });
    expect(prisma.portfolioItem.create).not.toHaveBeenCalled();
  });

  it('con 10 fotos el portafolio está lleno', async () => {
    const { service } = setup({ count: 10 });
    await expect(service.addFromMagenta(input)).rejects.toBeInstanceOf(ConflictException);
  });

  it('sin perfil de Shotra, 404', async () => {
    const { service } = setup({ profile: null });
    await expect(service.addFromMagenta(input)).rejects.toBeInstanceOf(NotFoundException);
  });

  it('solo imágenes de Cloudinary', async () => {
    const { service } = setup();
    await expect(service.addFromMagenta({ ...input, imageUrl: 'https://otro.sitio/x.jpg' })).rejects.toBeInstanceOf(BadRequestException);
  });
});

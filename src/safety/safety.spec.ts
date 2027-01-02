import { blockedWith, isBlockedPair } from './blocks';
import { reportOrder } from './report-reasons';

describe('bloqueos', () => {
  const prisma: any = {
    userBlock: {
      findMany: async () => [{ blockerId: 'yo', blockedId: 'a' }, { blockerId: 'b', blockedId: 'yo' }, { blockerId: 'a', blockedId: 'yo' }],
      count: jest.fn(async () => 1),
    },
  };

  it('vale en los dos sentidos y no repite', async () => {
    expect((await blockedWith(prisma, 'yo')).sort()).toEqual(['a', 'b']);
  });

  it('sin sesión o consigo mismo no consulta', async () => {
    expect(await blockedWith(prisma, null)).toEqual([]);
    expect(await isBlockedPair(prisma, 'yo', 'yo')).toBe(false);
    expect(await isBlockedPair(prisma, undefined, 'a')).toBe(false);
    expect(prisma.userBlock.count).not.toHaveBeenCalled();
    expect(await isBlockedPair(prisma, 'yo', 'a')).toBe(true);
  });
});

it('en soporte, los reportes de seguridad van primero', () => {
  const r = (reason: string, day: number) => ({ reason, createdAt: new Date(2027, 0, day) });
  const list = [r('OTHER', 1), r('UNSAFE', 3), r('FRAUD', 2), r('UNSAFE', 2)].sort(reportOrder);
  expect(list.map((x) => `${x.reason}${x.createdAt.getDate()}`)).toEqual(['UNSAFE2', 'UNSAFE3', 'OTHER1', 'FRAUD2']);
});

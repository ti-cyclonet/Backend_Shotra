import { canAddPhoto, canRemovePhoto, visiblePhotos } from './delivery-photos';

describe('fotos de la entrega', () => {
  it('se agregan hasta el cierre y solo se quitan antes de entregar', () => {
    expect(['PENDING', 'SIGNED', 'IN_PROGRESS', 'PENDING_CONFIRMATION', 'DISPUTED', 'COMPLETED', 'CANCELLED'].filter(canAddPhoto)).toEqual(['SIGNED', 'IN_PROGRESS', 'PENDING_CONFIRMATION', 'DISPUTED']);
    expect(['SIGNED', 'IN_PROGRESS', 'PENDING_CONFIRMATION', 'DISPUTED'].filter(canRemovePhoto)).toEqual(['SIGNED', 'IN_PROGRESS']);
  });

  it('el solicitante las ve desde la entrega; un tercero nunca', () => {
    const c = { requesterId: 'r', providerId: 'p', providerCompletedAt: null as Date | null };
    expect(visiblePhotos([1], c, 'p')).toEqual([1]);
    expect(visiblePhotos([1], c, 'r')).toEqual([]);
    const done = { ...c, providerCompletedAt: new Date() };
    expect(visiblePhotos([1], done, 'r')).toEqual([1]);
    expect(visiblePhotos([1], done, 'x')).toEqual([]);
    expect(visiblePhotos([1], done, null)).toEqual([]);
  });
});

import { AlertCandidate, distanceKm, selectProviders, startPoint } from './request-alerts';

const cfg = { maxProviders: 2, maxPerDay: 3 };
const start = { lat: 4.65, lng: -74.06 };
const at = (id: string, dLat: number, over: Partial<AlertCandidate> = {}): AlertCandidate => ({
  id, latitude: start.lat + dLat, longitude: start.lng, serviceRadius: 10, recentAlerts: 0, ...over,
});

describe('avisos de solicitudes nuevas', () => {
  it('avisa a los más cercanos dentro de su propio radio, con tope', () => {
    const got = selectProviders([at('lejos', 0.5), at('b', 0.05), at('a', 0.01), at('c', 0.06)], start, false, cfg);
    expect(got.map((g) => g.id)).toEqual(['a', 'b']);
  });

  it('respeta el radio de cada ofertante', () => {
    expect(selectProviders([at('a', 0.05, { serviceRadius: 3 })], start, false, cfg)).toEqual([]);
    expect(selectProviders([at('a', 0.5, { serviceRadius: 100 })], start, false, cfg)).toHaveLength(1);
  });

  it('no avisa a quien ya recibió el máximo del día', () => {
    expect(selectProviders([at('a', 0, { recentAlerts: 3 })], start, false, cfg)).toEqual([]);
  });

  it('sin ubicación no avisa, salvo que el trabajo sea remoto', () => {
    const p = at('a', 0, { latitude: null, longitude: null });
    expect(selectProviders([p], start, false, cfg)).toEqual([]);
    expect(selectProviders([at('a', 0)], null, false, cfg)).toEqual([]);
    expect(selectProviders([p], null, true, cfg)).toEqual([{ id: 'a', km: null }]);
  });

  it('en domicilios mide desde la recogida', () => {
    expect(startPoint({ originLatitude: 1, originLongitude: 2, latitude: 3, longitude: 4 })).toEqual({ lat: 1, lng: 2 });
    expect(startPoint({ originLatitude: null, originLongitude: null, latitude: 3, longitude: 4 })).toEqual({ lat: 3, lng: 4 });
    expect(distanceKm({ lat: 0, lng: 0 }, { lat: 1, lng: 0 })).toBeCloseTo(111.2, 0);
  });
});

// @vitest-environment jsdom
import { describe, expect, it, vi } from 'vitest';

vi.mock('maplibre-gl', () => ({ Popup: class { constructor(_options?: unknown) {} } }));

import type { Map as MapLibreMap } from 'maplibre-gl';
import { syncOverlayLayers } from '../src/overlayLayers';
import type { OverlaySyncContext } from '../src/overlayLayers';
import { fallbackCapableLayerIds, parseDownLayerIds } from '../src/wmsHealth';
import type { LayerEntry } from '../src/layerTypes';

function wmsLayer(overrides: Partial<LayerEntry> = {}): LayerEntry {
  return {
    id: 'soil-liquefaction',
    title: '初級土壤液化潛勢',
    dataUrl: '/api/wms/gsmma?LAYERS=WMS/Geomap_Envi_Soil_liquefatcion_2021',
    scoringDataUrl: '/data/test/hazard-liquefaction.geojson',
    status: 'available',
    reason: null,
    usageNotice: '測試',
    coverage: { area: '測試', includedCategories: [], excludedCategories: [], notes: null },
    importedAt: null,
    serviceType: 'wms',
    sources: [],
    ...overrides,
  } as LayerEntry;
}

class FakeMap {
  sources = new Map<string, { type: string; data?: string }>();
  layers = new Map<string, { id: string; type: string }>();
  layout = new Map<string, Record<string, unknown>>();
  getSource(id: string) { return this.sources.get(id); }
  addSource(id: string, spec: { type: string; data?: string }) { this.sources.set(id, spec); }
  addLayer(spec: { id: string; type: string }) { this.layers.set(spec.id, spec); }
  getLayer(id: string) { return this.layers.get(id); }
  setLayoutProperty(id: string, key: string, value: unknown) { this.layout.set(id, { ...(this.layout.get(id) ?? {}), [key]: value }); }
  setPaintProperty() {}
  isSourceLoaded() { return true; }
  moveLayer() {}
  getCanvas() { return { style: {} }; }
  on() {}
  queryRenderedFeatures() { return []; }
}

function makeCtx(layers: LayerEntry[], fallback: ReadonlySet<string>) {
  const map = new FakeMap();
  const ctx: OverlaySyncContext = {
    manifestLayers: layers,
    enabledLayerIds: new Set(['soil-liquefaction']),
    showPriceFill: false,
    districtPriceTiers: null,
    opacities: {},
    selectedScenarios: {},
    priceLayerDataUrl: null,
    loadedBoundaryUrl: { current: null },
    loadedFloodUrl: { current: null },
    loadedPriceUrl: { current: null },
    loadedPoiUrls: { current: new Map() },
    poiEventsBound: { current: new Set() },
    poiPopup: { current: null },
    locationModeArmed: { current: false },
    markLayerLoading: () => {},
    clearLayerLoad: () => {},
    wmsFallbackLayerIds: fallback,
  };
  return { ctx, map };
}

const vis = (map: FakeMap, id: string) => map.layout.get(id)?.visibility;

describe('WMS 失效時的自有資料備援（疊圖同步）', () => {
  it('上游正常：只建立 WMS 光柵層，不載入備援 GeoJSON', () => {
    const { ctx, map } = makeCtx([wmsLayer()], new Set());
    syncOverlayLayers(map as unknown as MapLibreMap, ctx);
    expect(map.sources.get('src-soil-liquefaction')?.type).toBe('raster');
    expect(map.sources.has('src-soil-liquefaction-fallback')).toBe(false);
    expect(vis(map, 'overlay-soil-liquefaction')).toBe('visible');
  });

  it('上游失效：隱藏光柵層、改用 scoringDataUrl 的 GeoJSON 畫備援圖層', () => {
    const { ctx, map } = makeCtx([wmsLayer()], new Set(['soil-liquefaction']));
    syncOverlayLayers(map as unknown as MapLibreMap, ctx);
    const fallback = map.sources.get('src-soil-liquefaction-fallback');
    expect(fallback?.type).toBe('geojson');
    expect(fallback?.data).toContain('/data/test/hazard-liquefaction.geojson');
    expect(map.layers.get('overlay-soil-liquefaction-fallback-fill')?.type).toBe('fill');
    expect(vis(map, 'overlay-soil-liquefaction-fallback-fill')).toBe('visible');
    expect(map.getLayer('overlay-soil-liquefaction')).toBeUndefined();
  });

  it('先用 WMS、中途失效再恢復：光柵層與備援層互相切換，不重複建立 source', () => {
    const fallbackIds = new Set<string>();
    const { ctx, map } = makeCtx([wmsLayer()], fallbackIds);
    syncOverlayLayers(map as unknown as MapLibreMap, ctx);
    expect(vis(map, 'overlay-soil-liquefaction')).toBe('visible');

    fallbackIds.add('soil-liquefaction');
    syncOverlayLayers(map as unknown as MapLibreMap, ctx);
    expect(vis(map, 'overlay-soil-liquefaction')).toBe('none');
    expect(vis(map, 'overlay-soil-liquefaction-fallback-fill')).toBe('visible');

    fallbackIds.delete('soil-liquefaction');
    syncOverlayLayers(map as unknown as MapLibreMap, ctx);
    expect(vis(map, 'overlay-soil-liquefaction')).toBe('visible');
    expect(vis(map, 'overlay-soil-liquefaction-fallback-fill')).toBe('none');
  });

  it('沒有自有資料（scoringDataUrl 為 null）的 WMS 圖層：即使被判失效也維持 WMS，不報錯', () => {
    const layer = wmsLayer({ scoringDataUrl: null });
    const { ctx, map } = makeCtx([layer], new Set(['soil-liquefaction']));
    syncOverlayLayers(map as unknown as MapLibreMap, ctx);
    expect(vis(map, 'overlay-soil-liquefaction')).toBe('visible');
    expect(map.sources.has('src-soil-liquefaction-fallback')).toBe(false);
  });
});

describe('wmsHealth 解析', () => {
  it('只有明確 ok === false 才視為失效；格式異常一律視為未知（不降級）', () => {
    const candidates = ['soil-liquefaction'];
    expect([...parseDownLayerIds({ layers: { 'soil-liquefaction': { ok: false } } }, candidates)]).toEqual(['soil-liquefaction']);
    expect(parseDownLayerIds({ layers: { 'soil-liquefaction': { ok: true } } }, candidates).size).toBe(0);
    expect(parseDownLayerIds({ layers: [] }, candidates).size).toBe(0);
    expect(parseDownLayerIds(null, candidates).size).toBe(0);
    expect(parseDownLayerIds('oops', candidates).size).toBe(0);
  });

  it('只有 available 且有 scoringDataUrl 的 WMS 圖層可降級', () => {
    const layers = [
      wmsLayer(),
      wmsLayer({ id: 'active-fault', scoringDataUrl: null }),
      wmsLayer({ id: 'x', status: 'unavailable' }),
    ];
    expect(fallbackCapableLayerIds(layers)).toEqual(['soil-liquefaction']);
  });
});

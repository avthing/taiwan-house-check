// @vitest-environment jsdom
import { describe, expect, it, vi } from 'vitest';

// maplibre-gl 在 jsdom import 時即呼叫 window.URL.createObjectURL 而崩潰；
// 本測試只驗證圖層同步邏輯（不開 Popup），以假 Popup 模組取代。
vi.mock('maplibre-gl', () => ({ Popup: class { constructor(_options?: unknown) {} } }));

import type { Map as MapLibreMap } from 'maplibre-gl';
import { syncOverlayLayers } from '../src/overlayLayers';
import type { OverlaySyncContext } from '../src/overlayLayers';
import {
  PANEL_CATEGORIES,
  getLayerDisplayName,
  getLayerLegend,
  resolvePanelGroup,
} from '../src/layerTypes';
import type { LayerEntry } from '../src/layerTypes';

/**
 * 災害圖層顯示（2026-12-10 四災進評分）：
 * 土石流依 Risk 分級著色、地質敏感區單一填色，疊加順序在淹水之後、區界之前；
 * 圖例、顯示名稱、面板分類與 PANEL_CATEGORIES 同步。
 */

function layer(id: string, overrides: Partial<LayerEntry> = {}): LayerEntry {
  return {
    id,
    title: id,
    dataUrl: `/data/test/${id}.geojson`,
    status: 'available',
    reason: null,
    usageNotice: '測試用圖層說明。',
    coverage: { area: '測試範圍', includedCategories: [], excludedCategories: [], notes: null },
    importedAt: null,
    serviceType: 'static',
    sources: [{
      sourceName: '測試來源',
      sourceUrl: null,
      licenseId: 'OGDL-Taiwan-1.0',
      licenseUrl: 'https://data.gov.tw/license',
      sourceUpdatedAt: null,
      sourceVersion: null,
    }],
    ...overrides,
  };
}

type FakeLayerSpec = {
  id: string;
  type: string;
  source: string;
  paint?: Record<string, unknown>;
  layout?: Record<string, unknown>;
};

class FakeMap {
  sources = new Map<string, unknown>();
  layers = new Map<string, FakeLayerSpec>();
  layoutProps = new Map<string, Record<string, unknown>>();
  paintProps = new Map<string, Record<string, unknown>>();
  moveOrder: string[] = [];
  loadingMarked = new Set<string>();
  loadingCleared = new Set<string>();

  getSource(id: string): unknown {
    return this.sources.get(id);
  }
  addSource(id: string, spec: unknown): void {
    this.sources.set(id, spec);
  }
  addLayer(spec: FakeLayerSpec): void {
    this.layers.set(spec.id, spec);
    if (spec.paint) this.paintProps.set(spec.id, { ...spec.paint });
    if (spec.layout) this.layoutProps.set(spec.id, { ...spec.layout });
  }
  getLayer(id: string): FakeLayerSpec | undefined {
    return this.layers.get(id);
  }
  setLayoutProperty(id: string, key: string, value: unknown): void {
    const props = this.layoutProps.get(id) ?? {};
    props[key] = value;
    this.layoutProps.set(id, props);
  }
  setPaintProperty(id: string, key: string, value: unknown): void {
    const props = this.paintProps.get(id) ?? {};
    props[key] = value;
    this.paintProps.set(id, props);
  }
  isSourceLoaded(): boolean {
    return true;
  }
  moveLayer(id: string): void {
    this.moveOrder.push(id);
  }
  getCanvas(): { style: Record<string, string> } {
    return { style: {} };
  }
  on(): void {}
  queryRenderedFeatures(): unknown[] {
    return [];
  }
}

function makeCtx(manifestLayers: LayerEntry[], enabledLayerIds: Set<string>): { ctx: OverlaySyncContext; map: FakeMap } {
  const map = new FakeMap();
  const ctx: OverlaySyncContext = {
    manifestLayers,
    enabledLayerIds,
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
    markLayerLoading: (id: string) => { map.loadingMarked.add(id); },
    clearLayerLoad: (id: string) => { map.loadingCleared.add(id); },
  };
  return { ctx, map };
}

describe('土石流／地質敏感區圖層同步', () => {
  it('土石流啟用：依 Risk 三級著色（高 #c62828／中 #ef6c00／低 #fdd835），fill＋line 皆建立', () => {
    const layers = [layer('debris-flow')];
    const { ctx, map } = makeCtx(layers, new Set(['debris-flow']));
    syncOverlayLayers(map as unknown as MapLibreMap, ctx);
    expect(map.sources.has('src-debris-flow')).toBe(true);
    const fill = map.layers.get('overlay-debris-flow-fill');
    const line = map.layers.get('overlay-debris-flow-line');
    expect(fill?.type).toBe('fill');
    expect(line?.type).toBe('line');
    expect(fill?.paint?.['fill-color']).toEqual(
      ['match', ['get', 'risk'], 'high', '#c62828', 'medium', '#ef6c00', 'low', '#fdd835', '#9e9e9e'],
    );
    expect(map.layoutProps.get('overlay-debris-flow-fill')?.visibility).toBe('visible');
  });

  it('地質敏感區啟用：單一紫色填色，疊加順序在淹水之後、區界之前', () => {
    const layers = [layer('flood-potential', { scenarios: [{ id: '24h200', label: '24h200', unit: 'm', dataUrl: '/data/test/flood-24h200.geojson' }] }), layer('debris-flow'), layer('landslide-sensitive-zone'), layer('district-boundary')];
    const { ctx, map } = makeCtx(layers, new Set(['flood-potential', 'debris-flow', 'landslide-sensitive-zone', 'district-boundary']));
    syncOverlayLayers(map as unknown as MapLibreMap, ctx);
    const fill = map.layers.get('overlay-landslide-sensitive-zone-fill');
    expect(fill?.paint?.['fill-color']).toBe('#7b1fa2');
    const order = map.moveOrder;
    const floodIdx = order.indexOf('overlay-flood-potential-fill');
    const debrisIdx = order.indexOf('overlay-debris-flow-fill');
    const sensitiveIdx = order.indexOf('overlay-landslide-sensitive-zone-fill');
    const boundaryIdx = order.indexOf('overlay-district-boundary-line');
    expect(floodIdx).toBeGreaterThanOrEqual(0);
    expect(debrisIdx).toBeGreaterThan(floodIdx);
    expect(sensitiveIdx).toBeGreaterThan(debrisIdx);
    expect(boundaryIdx).toBeGreaterThan(sensitiveIdx);
  });

  it('取消勾選：圖層隱藏且清除載入指示', () => {
    const layers = [layer('debris-flow'), layer('landslide-sensitive-zone')];
    const enabled = new Set(['debris-flow', 'landslide-sensitive-zone']);
    const { ctx, map } = makeCtx(layers, enabled);
    syncOverlayLayers(map as unknown as MapLibreMap, ctx);
    expect(map.layoutProps.get('overlay-debris-flow-fill')?.visibility).toBe('visible');
    enabled.clear();
    syncOverlayLayers(map as unknown as MapLibreMap, ctx);
    expect(map.layoutProps.get('overlay-debris-flow-fill')?.visibility).toBe('none');
    expect(map.layoutProps.get('overlay-landslide-sensitive-zone-fill')?.visibility).toBe('none');
    expect(map.loadingCleared.has('debris-flow')).toBe(true);
    expect(map.loadingCleared.has('landslide-sensitive-zone')).toBe(true);
  });

  it('圖層 unavailable（無 dataUrl）：不建立 source', () => {
    const layers = [layer('debris-flow', { dataUrl: null, status: 'unavailable', reason: { code: 'x', message: '尚未取得。' }, serviceType: 'none' })];
    const { ctx, map } = makeCtx(layers, new Set(['debris-flow']));
    syncOverlayLayers(map as unknown as MapLibreMap, ctx);
    expect(map.sources.has('src-debris-flow')).toBe(false);
  });
});

describe('災害圖層圖例／名稱／分類', () => {
  it('圖例：土石流三級色、敏感區單色', () => {
    expect(getLayerLegend('debris-flow')?.items.map((i) => [i.label, i.color])).toEqual([
      ['Risk 高', '#c62828'],
      ['Risk 中', '#ef6c00'],
      ['Risk 低', '#fdd835'],
    ]);
    expect(getLayerLegend('landslide-sensitive-zone')?.items).toEqual([
      { label: '山崩與地滑地質敏感區', color: '#7b1fa2', border: '#4a148c' },
    ]);
  });

  it('顯示名稱：manifest 無 title 時有繁中備援', () => {
    expect(getLayerDisplayName(layer('debris-flow', { title: undefined }))).toBe('土石流潛勢溪流影響範圍');
    expect(getLayerDisplayName(layer('landslide-sensitive-zone', { title: undefined }))).toBe('山崩與地滑地質敏感區');
  });

  it('面板分類：geology 群組與 id 備援皆歸「自然現象」', () => {
    expect(resolvePanelGroup(layer('debris-flow', { group: 'geology' }))).toBe('hazard');
    expect(resolvePanelGroup(layer('landslide-sensitive-zone', { group: 'geology' }))).toBe('hazard');
    expect(resolvePanelGroup(layer('debris-flow', { group: undefined }))).toBe('hazard');
    expect(resolvePanelGroup(layer('landslide-sensitive-zone', { group: undefined }))).toBe('hazard');
  });

  it('PANEL_CATEGORIES 自然現象含土石流與敏感區', () => {
    const hazard = PANEL_CATEGORIES.find((c) => c.id === 'hazard');
    expect(hazard?.plannedItems).toContain('土石流潛勢溪流影響範圍');
    expect(hazard?.plannedItems).toContain('山崩與地滑地質敏感區');
  });
});

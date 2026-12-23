// @vitest-environment jsdom
// 學區圖層（TC-23 面板與互斥、TC-24 點區塊）。資料為手做的最小假資料。
import { act } from 'react';
import { createRoot } from 'react-dom/client';
import { describe, expect, it, vi } from 'vitest';

const popups = vi.hoisted(() => [] as { content?: HTMLElement; removed: boolean }[]);
vi.mock('maplibre-gl', () => ({
  Popup: class {
    content?: HTMLElement;
    removed = false;
    constructor() { popups.push(this); }
    setLngLat() { return this; }
    setDOMContent(el: HTMLElement) { this.content = el; return this; }
    addTo() { return this; }
    remove() { this.removed = true; return this; }
  },
}));

import type { Map as MapLibreMap } from 'maplibre-gl';
import { LayerPanel } from '../src/LayerPanel';
import { syncOverlayLayers } from '../src/overlayLayers';
import type { OverlaySyncContext } from '../src/overlayLayers';
import type { LayerEntry } from '../src/layerTypes';
import { createMapStore } from '../src/store/mapStore';

function layer(id: string, title: string, extra: Partial<LayerEntry> = {}): LayerEntry {
  return {
    id,
    title,
    dataUrl: `/data/test/school-zones/${id.slice('school-'.length)}.geojson`,
    status: 'available',
    reason: null,
    usageNotice: '分區由門牌推算，僅為示意。',
    coverage: { area: '臺北市', includedCategories: [], excludedCategories: [], notes: null },
    importedAt: null,
    serviceType: 'static',
    sources: [],
    ...extra,
  };
}

const schoolLayers = [layer('school-elementary', '國小學區'), layer('school-junior', '國中學區')];

class FakeMap {
  sources = new Map<string, unknown>();
  order: string[] = [];
  layout = new Map<string, unknown>();
  handlers = new Map<string, (ev: unknown) => void>();
  rendered: string[] = [];
  getSource(id: string) { return this.sources.get(id); }
  addSource(id: string, spec: unknown) { this.sources.set(id, spec); }
  addLayer(spec: { id: string }) { this.order.push(spec.id); }
  getLayer(id: string) { return this.order.includes(id) ? { id } : undefined; }
  moveLayer(id: string) { this.order = [...this.order.filter((x) => x !== id), id]; }
  setLayoutProperty(id: string, _key: string, value: unknown) { this.layout.set(id, value); }
  setPaintProperty() {}
  isSourceLoaded() { return true; }
  getCanvas() { return { style: {} }; }
  on(type: string, layerId: string, handler: (ev: unknown) => void) { if (type === 'click') this.handlers.set(layerId, handler); }
  queryRenderedFeatures(_point: unknown, options: { layers: string[] }) {
    return options.layers.filter((id) => this.rendered.includes(id));
  }
}

function setup(enabled: string[], layers: LayerEntry[] = schoolLayers) {
  popups.length = 0;
  const map = new FakeMap();
  const ctx: OverlaySyncContext = {
    manifestLayers: layers,
    enabledLayerIds: new Set(enabled),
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
  };
  const sync = () => syncOverlayLayers(map as unknown as MapLibreMap, ctx);
  return { map, ctx, sync };
}

const click = (map: FakeMap, properties: Record<string, unknown>, target: Element = document.body) =>
  map.handlers.get('overlay-school-elementary-fill')!({
    point: { x: 1, y: 1 },
    lngLat: { lng: 121.5, lat: 25 },
    originalEvent: { target },
    features: [{ properties }],
  });

describe('TC-23 圖層面板與互斥', () => {
  function renderPanel(layers: LayerEntry[], enabled: string[], onToggle = vi.fn()) {
    vi.stubGlobal('IS_REACT_ACT_ENVIRONMENT', true);
    localStorage.clear();
    const host = document.createElement('div');
    const root = createRoot(host);
    act(() => root.render(
      <LayerPanel
        layers={layers}
        loading={false}
        manifestError={false}
        enabledLayerIds={new Set(enabled)}
        showPriceFill={false}
        opacities={{}}
        selectedScenarios={{}}
        onToggleLayer={onToggle}
        onTogglePriceFill={() => {}}
        onOpacityChange={() => {}}
        onScenarioChange={() => {}}
      />,
    ));
    const button = (label: string) => [...host.querySelectorAll('button')]
      .find((b) => b.getAttribute('aria-label') === label || b.textContent === label)!;
    act(() => button('行政區群組展開').click());
    return { host, button, onToggle };
  }

  it('有圖層的城市列在行政區分類；沒有的城市不顯示', () => {
    expect(renderPanel(schoolLayers, []).host.textContent).toContain('國小學區');
    const other = renderPanel([layer('district-price', '各行政區住宅均價', { group: 'price' })], []);
    expect(other.host.textContent).not.toContain('學區');
  });

  it('開啟後有圖例，說明分區是推算的', () => {
    const { host } = renderPanel(schoolLayers, ['school-elementary']);
    expect(host.textContent).toContain('學區交界（推算）');
    expect(host.textContent).toContain('分區由門牌推算，僅為示意（115 學年度）');
  });

  it('全選不開學區圖層，全不選會關掉', () => {
    const price = layer('district-price', '各行政區住宅均價', { group: 'price' });
    const select = renderPanel([price, ...schoolLayers], []);
    act(() => select.button('全選').click());
    expect(select.onToggle.mock.calls).toEqual([['district-price']]);

    const clear = renderPanel([price, ...schoolLayers], ['district-price', 'school-junior']);
    act(() => clear.button('全不選').click());
    expect(clear.onToggle.mock.calls).toEqual([['district-price'], ['school-junior']]);
  });

  it('開一個會關掉另一個；分享網址同時帶兩個只留一個', () => {
    const store = createMapStore('');
    store.getState().toggleLayer('school-elementary');
    store.getState().toggleLayer('school-junior');
    expect([...store.getState().enabledLayerIds]).toContain('school-junior');
    expect([...store.getState().enabledLayerIds]).not.toContain('school-elementary');

    const shared = createMapStore('?v=1&layers=school-elementary,school-junior').getState().enabledLayerIds;
    expect([...shared]).toEqual(['school-elementary']);
  });
});

describe('地圖圖層', () => {
  it('色塊、交界、校名疊在實價點與 POI 之下', () => {
    const { map, sync } = setup(['school-elementary']);
    for (const id of ['overlay-price-points-icons', 'overlay-poi-schools-icons']) map.order.push(id);
    sync();
    const at = (id: string) => map.order.indexOf(id);
    for (const id of ['overlay-school-elementary-fill', 'overlay-school-elementary-line', 'overlay-school-elementary']) {
      expect(at(id)).toBeGreaterThanOrEqual(0);
      expect(at(id)).toBeLessThan(at('overlay-price-points-icons'));
      expect(map.layout.get(id)).toBe('visible');
    }
    expect(map.order.some((id) => id.includes('school-junior'))).toBe(false);
  });

  it('切到沒有學區圖層的城市時，隱藏圖面並關掉彈窗', () => {
    const { map, ctx, sync } = setup(['school-elementary']);
    sync();
    click(map, { label: '測試國小' });
    ctx.manifestLayers = [];
    sync();
    expect(map.layout.get('overlay-school-elementary-fill')).toBe('none');
    expect(map.layout.get('overlay-school-elementary')).toBe('none');
    expect(popups[0].removed).toBe(true);
  });
});

describe('TC-24 點區塊', () => {
  it('顯示校名、自由學區、需確認、示意與學年度', () => {
    const { map, sync } = setup(['school-elementary']);
    sync();
    click(map, { label: '甲國小／乙國小', freeLabel: '丙國小', needsConfirm: true });
    const text = popups[0].content!.textContent;
    for (const part of ['甲國小／乙國小', '自由學區丙國小', '需確認', '分區由門牌推算，僅為示意', '學年度115']) {
      expect(text).toContain(part);
    }
  });

  it('沒有自由學區、不需確認時不顯示那兩項', () => {
    const { map, sync } = setup(['school-elementary']);
    sync();
    click(map, { label: '甲國小', freeLabel: '', needsConfirm: false });
    expect(popups[0].content!.textContent).not.toContain('自由學區');
    expect(popups[0].content!.textContent).not.toContain('需確認');
  });

  it('點到建物／POI、HTML 標記，或位置評分模式時不開彈窗', () => {
    const { map, ctx, sync } = setup(['school-elementary'], [...schoolLayers, layer('poi-schools', '學校')]);
    sync();
    for (const id of ['overlay-price-points-icons', 'overlay-poi-schools-icons']) {
      map.order.push(id);
      map.rendered = [id];
      click(map, { label: '甲國小' });
    }
    map.rendered = [];
    const marker = document.createElement('div');
    marker.className = 'maplibregl-marker';
    click(map, { label: '甲國小' }, marker);
    ctx.locationModeArmed.current = true;
    click(map, { label: '甲國小' });
    expect(popups).toHaveLength(0);
  });
});

// @vitest-environment jsdom

import { act } from 'react';
import { createRoot } from 'react-dom/client';
import type { Root } from 'react-dom/client';
import { afterEach, beforeEach, expect, it, vi } from 'vitest';
import { TaipeiMap } from '../src/TaipeiMap';
import { LAYER_GROUP_COLLAPSED_STORAGE_KEY } from '../src/layerGroupCollapsed';
import { resetMapStore } from '../src/store/mapStore';
import { MODE_STORAGE_KEY } from '../src/modePreference';

const map = vi.hoisted(() => ({
  addControl: vi.fn(),
  addSource: vi.fn(),
  addLayer: vi.fn(),
  getLayer: vi.fn(),
  getSource: vi.fn(),
  getCenter: vi.fn(),
  getZoom: vi.fn(),
  isSourceLoaded: vi.fn(() => false),
  jumpTo: vi.fn(),
  flyTo: vi.fn(),
  on: vi.fn(),
  moveLayer: vi.fn(),
  queryRenderedFeatures: vi.fn(),
  remove: vi.fn(),
  removeLayer: vi.fn(),
  removeSource: vi.fn(),
  setLayoutProperty: vi.fn(),
  setPaintProperty: vi.fn(),
  setFilter: vi.fn(),
}));

const popup = vi.hoisted(() => ({
  setLngLat: vi.fn().mockReturnThis(),
  setDOMContent: vi.fn().mockReturnThis(),
  addTo: vi.fn().mockReturnThis(),
  remove: vi.fn(),
}));

vi.mock('maplibre-gl', () => ({
  Map: vi.fn(function () { return map; }),
  Marker: undefined,
  NavigationControl: vi.fn(function () {}),
  Popup: vi.fn(function () { return popup; }),
  addProtocol: vi.fn(),
  removeProtocol: vi.fn(),
}));

let host: HTMLDivElement;
let root: Root;

beforeEach(() => {
  vi.stubGlobal('IS_REACT_ACT_ENVIRONMENT', true);
  window.history.replaceState(null, '', '/');
  // 本檔測專家模式既有行為：先把模式設為專家（預設新手版型也有分頁，這裡固定用專家模式）。
  localStorage.setItem(MODE_STORAGE_KEY, 'expert');
  resetMapStore('');
  // 圖層群組預設為摺疊；本檔測試的是其他行為，先把群組全部展開。
  localStorage.setItem(
    LAYER_GROUP_COLLAPSED_STORAGE_KEY,
    JSON.stringify({ district: false, hazard: false, transit: false, living: false, nimby: false }),
  );
  host = document.createElement('div');
  document.body.append(host);
  root = createRoot(host);
});

afterEach(async () => {
  await act(() => root.unmount());
  host.remove();
  vi.clearAllMocks();
  map.getLayer.mockReset();
  map.getSource.mockReset();
  map.isSourceLoaded.mockReset();
  map.isSourceLoaded.mockReturnValue(false);
  vi.unstubAllGlobals();
  localStorage.removeItem(LAYER_GROUP_COLLAPSED_STORAGE_KEY);
  localStorage.removeItem(MODE_STORAGE_KEY);
});

function handlerFor(type: string) {
  const call = [...map.on.mock.calls].reverse().find(([t]) => t === type);
  if (!call) throw new Error(`找不到 ${type} handler`);
  return call[1] as (e: unknown) => void;
}

async function fireMapLoad() {
  const onLoad = handlerFor('load');
  await act(async () => { onLoad(undefined); });
}

async function changeCity(value: string) {
  const citySelect = host.querySelector<HTMLSelectElement>('select[aria-label="切換城市"]')!;
  await act(async () => {
    const setter = Object.getOwnPropertyDescriptor(window.HTMLSelectElement.prototype, 'value')!.set!;
    setter.call(citySelect, value);
    citySelect.dispatchEvent(new Event('change', { bubbles: true }));
  });
}

const liquefactionManifest = {
  schemaVersion: 1,
  releaseId: 'taipei-20261206',
  layers: [{
    id: 'soil-liquefaction',
    title: '初級土壤液化潛勢',
    group: 'geology',
    dataUrl: '/api/wms/gsmma?LAYERS=WMS/Geomap_Envi_Soil_liquefatcion_2021',
    status: 'available',
    reason: null,
    usageNotice: '初級土壤液化潛勢資料不可用於個案設計。',
    coverage: { area: '臺北市', includedCategories: ['高潛勢'], excludedCategories: [], notes: null },
    importedAt: '2026-12-07T00:00:00+08:00',
    serviceType: 'wms',
    sources: [],
  }],
};

it('勾選土壤液化後出現載入指示，sourcedata isSourceLoaded=true 後自動消失', async () => {
  vi.stubGlobal('fetch', vi.fn().mockResolvedValue(Response.json(liquefactionManifest)));

  await act(async () => { root.render(<TaipeiMap />); });
  await fireMapLoad();

  // Phase 4：圖層在工作區「全部圖層」分頁，先切換分頁再勾自然現象區段第一個圖層
  const layersTab = [...host.querySelectorAll<HTMLButtonElement>('button[role="tab"]')].find((b) => b.textContent === '全部圖層')!;
  await act(async () => { layersTab.click(); });

  const checkbox = host.querySelector<HTMLInputElement>('section[aria-label="自然現象"] input[type="checkbox"]')!;
  await act(async () => { checkbox.click(); });

  // source 已加入、指示出現（面板列 spinner + 地圖全域 pill）
  expect(map.addSource).toHaveBeenCalledWith('src-soil-liquefaction', expect.objectContaining({ type: 'raster' }));
  expect(host.querySelector('.map-layer-loading')?.textContent).toContain('圖層載入中');
  expect(host.querySelector('.map-layer-loading')?.textContent).toContain('初級土壤液化潛勢');
  expect(host.querySelector('#layer-drawer [role="status"]')?.textContent).toContain('載入中'); // Phase 4：改 CSS Module，以 role 查詢

  // 圖磚尚未全部載完：isSourceLoaded=false → 指示維持
  const onSourceData = handlerFor('sourcedata');
  await act(async () => { onSourceData({ sourceId: 'src-soil-liquefaction', isSourceLoaded: false }); });
  expect(host.querySelector('.map-layer-loading')).toBeTruthy();

  // 全部載完：isSourceLoaded=true → 指示自動消失
  await act(async () => { onSourceData({ sourceId: 'src-soil-liquefaction', isSourceLoaded: true }); });
  expect(host.querySelector('.map-layer-loading')).toBeNull();
  expect(host.querySelector('#layer-drawer [role="status"]')).toBeNull();
});

it('城市切換時出現全畫面載入 overlay，新城市 manifest 與地圖 load 完成後自動消失', async () => {
  const fetchSpy = vi.fn(async (url: string) => {
    if (String(url).includes('city=newtaipei')) {
      return Response.json({ schemaVersion: 1, releaseId: 'newtaipei-20261206', layers: [] });
    }
    return Response.json({ schemaVersion: 1, releaseId: 'taipei-20261206', layers: [] });
  });
  vi.stubGlobal('fetch', fetchSpy);

  await act(async () => { root.render(<TaipeiMap />); });
  expect(host.querySelector('[data-testid="city-loading-overlay"]')).toBeNull(); // Phase 4：改 CSS Module，以 role 查詢

  await changeCity('newtaipei');
  const overlay = host.querySelector('[data-testid="city-loading-overlay"]'); // Phase 4：改 CSS Module，以 role 查詢
  expect(overlay).toBeTruthy();
  expect(overlay?.textContent).toContain('正在切換到新北市');

  // manifest 已回來但地圖尚未 load → 指示維持（不提早消失）
  expect(host.querySelector('[data-testid="city-loading-overlay"]')).toBeTruthy();

  await fireMapLoad();
  expect(host.querySelector('[data-testid="city-loading-overlay"]')).toBeNull(); // Phase 4：改 CSS Module，以 role 查詢
});

it('城市切換時 manifest 載入失敗，overlay 改顯示失敗卡，按重新載入成功後消失', async () => {
  let newTaipeiAttempts = 0;
  const fetchSpy = vi.fn(async (url: string) => {
    if (String(url).includes('city=newtaipei')) {
      newTaipeiAttempts += 1;
      if (newTaipeiAttempts === 1) return new Response(null, { status: 503 });
      return Response.json({ schemaVersion: 1, releaseId: 'newtaipei-20261206', layers: [] });
    }
    return Response.json({ schemaVersion: 1, releaseId: 'taipei-20261206', layers: [] });
  });
  vi.stubGlobal('fetch', fetchSpy);

  await act(async () => { root.render(<TaipeiMap />); });
  await changeCity('newtaipei');

  const overlay = host.querySelector('[data-testid="city-loading-overlay"][data-error="true"]'); // Phase 4：改 CSS Module，失敗卡以 role 查詢
  expect(overlay).toBeTruthy();
  expect(overlay?.textContent).toContain('切換到新北市失敗');

  await fireMapLoad();
  // 失敗狀態不因地圖 load 就消失，必須重試成功
  expect(host.querySelector('[data-testid="city-loading-overlay"][data-error="true"]')).toBeTruthy();

  const retryBtn = [...host.querySelectorAll<HTMLButtonElement>('button')].find((b) => b.textContent === '重新載入')!; // Phase 4：改 CSS Module，以文字查詢
  await act(async () => { retryBtn.click(); });
  expect(newTaipeiAttempts).toBe(2);
  expect(host.querySelector('[data-testid="city-loading-overlay"]')).toBeNull(); // Phase 4：改 CSS Module，以 role 查詢
});

it('地圖已載好後斷線切換城市：停止轉圈、不露內部代號、保留失敗卡，恢復連線可重試', async () => {
  let offline = false;
  vi.stubGlobal('fetch', vi.fn(async (url: string) => {
    if (offline) throw new TypeError('Failed to fetch');
    return Response.json(String(url).startsWith('/api/layers') ? liquefactionManifest : {});
  }));
  map.getLayer.mockReturnValue(undefined);

  await act(async () => { root.render(<TaipeiMap />); });
  await fireMapLoad();
  const layersTab = [...host.querySelectorAll<HTMLButtonElement>('button[role="tab"]')].find((b) => b.textContent === '全部圖層')!;
  await act(async () => { layersTab.click(); });
  await act(async () => {
    host.querySelector<HTMLInputElement>('section[aria-label="自然現象"] input[type="checkbox"]')!.click();
  });
  expect(host.querySelector('.map-layer-loading')).toBeTruthy();

  offline = true;
  await changeCity('taichung');

  expect(host.querySelector('.map-layer-loading')).toBeNull();
  const overlay = host.querySelector('[data-testid="city-loading-overlay"][data-error="true"]');
  expect(overlay?.textContent).toContain('切換到臺中市失敗');
  const alert = host.querySelector('#layer-drawer [role="alert"]')!;
  expect(alert.textContent).toContain('圖層清單載入失敗');
  expect(alert.textContent).not.toContain('Worker');

  offline = false;
  await act(async () => { alert.querySelector('button')!.click(); });
  await fireMapLoad();
  expect(host.querySelector('#layer-drawer [role="alert"]')).toBeNull();
  expect(host.querySelector('[data-testid="city-loading-overlay"]')).toBeNull();
});

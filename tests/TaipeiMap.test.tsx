// @vitest-environment jsdom

import { act } from 'react';
import { createRoot } from 'react-dom/client';
import type { Root } from 'react-dom/client';
import { afterEach, beforeEach, expect, it, vi } from 'vitest';
import { Map, NavigationControl, Popup, addProtocol, removeProtocol } from 'maplibre-gl';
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
  jumpTo: vi.fn(),
  flyTo: vi.fn(),
  on: vi.fn(),
  moveLayer: vi.fn(),
  queryRenderedFeatures: vi.fn(),
  remove: vi.fn(),
  setLayoutProperty: vi.fn(),
  setPaintProperty: vi.fn(),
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

const basemapPath = '/data/cache/scaffold-and-cicd-1.2/taipei-20261206-z15.pmtiles';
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
  vi.stubGlobal('fetch', vi.fn().mockResolvedValue(new Response(null, { status: 503 })));
  vi.stubEnv('VITE_DEV_BASEMAP_URL', undefined);
  host = document.createElement('div');
  document.body.append(host);
  root = createRoot(host);
});

afterEach(async () => {
  await act(() => root.unmount());
  host.remove();
  vi.clearAllMocks();
  map.getLayer.mockReset();
  vi.unstubAllEnvs();
  vi.unstubAllGlobals();
  localStorage.removeItem(LAYER_GROUP_COLLAPSED_STORAGE_KEY);
  localStorage.removeItem(MODE_STORAGE_KEY);
});

it('POI 與畫在上方的成交圖示重疊時，點擊不開啟 POI Popup', async () => {
  const layer = {
    id: 'poi-medical',
    group: 'living',
    status: 'available',
    serviceType: 'static',
    dataUrl: '/data/taipei-20261206/poi/medical.geojson',
  };
  vi.stubGlobal('fetch', vi.fn().mockResolvedValue(Response.json({ layers: [layer] })));
  map.getZoom.mockReturnValue(15);
  map.getLayer.mockReturnValue({ id: 'overlay-price-points-icons' });
  const point = { x: 700, y: 400 };
  const event = {
    point,
    features: [{
      geometry: { type: 'Point', coordinates: [121.545, 25.032] },
      properties: { name: '測試診所', subcategory: '診所' },
    }],
  };

  await act(async () => { root.render(<TaipeiMap />); });
  const [, onLoad] = map.on.mock.calls.find(([type]) => type === 'load')!;
  await act(async () => { onLoad(); });
  // Phase 4：圖層在工作區「全部圖層」分頁，先切換分頁再勾醫療與生活區段第一個圖層
  const layersTab = [...host.querySelectorAll<HTMLButtonElement>('button[role="tab"]')].find((b) => b.textContent === '全部圖層')!;
  await act(async () => { layersTab.click(); });
  const checkbox = host.querySelector<HTMLInputElement>('section[aria-label="醫療與生活"] input[type="checkbox"]')!;
  await act(async () => { checkbox.click(); });
  const [, , onPoiClick] = map.on.mock.calls.find(([type, id]) => type === 'click' && id === 'overlay-poi-medical-icons')!;

  map.queryRenderedFeatures.mockReturnValueOnce([{ layer: { id: 'overlay-price-points-icons' } }]);
  onPoiClick(event);
  expect(map.queryRenderedFeatures).toHaveBeenCalledWith(point, { layers: ['overlay-price-points-icons'] });
  expect(Popup).not.toHaveBeenCalled();

  map.queryRenderedFeatures.mockReturnValueOnce([]);
  onPoiClick(event);
  expect(Popup).toHaveBeenCalledOnce();
  expect(popup.setDOMContent.mock.calls[0][0].textContent).toContain('測試診所');
});

it('底圖缺席時仍初始化台北視角、啟用操作並反映平移縮放', async () => {
  await act(async () => { root.render(<TaipeiMap />); });
  expect(host.querySelector('[role="status"]')?.textContent).toContain('目前未提供底圖');
  expect(host.querySelector('[role="status"]')?.textContent).toContain('目前也未提供可用圖層');
  expect(host.textContent).toContain('25.0420° N，121.5450° E');
  expect(Map).toHaveBeenCalledWith(expect.objectContaining({
    center: [121.545, 25.042],
    zoom: 12.5,
    style: { version: 8, sources: {}, layers: [] },
    interactive: true,
    dragPan: true,
    scrollZoom: true,
    keyboard: true,
    touchZoomRotate: true,
  }));
  expect(addProtocol).not.toHaveBeenCalled();
  expect(NavigationControl).toHaveBeenCalledWith({ showCompass: false });
  expect(map.addControl).toHaveBeenCalledWith(expect.anything(), 'top-right');

  map.getCenter.mockReturnValue({ lng: 121.52, lat: 25.05 });
  map.getZoom.mockReturnValue(13);
  const [, moveEnd] = map.on.mock.calls.find(([event]) => event === 'moveend')!;
  await act(() => moveEnd());
  expect(host.textContent).toContain('25.0500° N，121.5200° E　縮放 13.0');

  host.querySelector<HTMLButtonElement>('.reset-view-btn')?.click();
  expect(map.jumpTo).toHaveBeenCalledWith({ center: [121.545, 25.042], zoom: 12.5 });
  await act(() => root.render(null));
  expect(map.remove).toHaveBeenCalledOnce();
});

it('開發環境啟用本機底圖時註冊 PMTiles，套用淺色樣式、繁中標籤與 OSM 標示', async () => {
  vi.stubEnv('DEV', true);
  vi.stubEnv('VITE_DEV_BASEMAP_URL', basemapPath);
  await act(async () => { root.render(<TaipeiMap />); });

  expect(addProtocol).toHaveBeenCalledExactlyOnceWith('pmtiles', expect.any(Function));
  expect(vi.mocked(addProtocol).mock.invocationCallOrder[0]).toBeLessThan(vi.mocked(Map).mock.invocationCallOrder.at(-1)!);
  expect(Map).toHaveBeenLastCalledWith(expect.objectContaining({
    style: expect.objectContaining({
      version: 8,
      glyphs: 'https://protomaps.github.io/basemaps-assets/fonts/{fontstack}/{range}.pbf',
      sprite: 'https://protomaps.github.io/basemaps-assets/sprites/v4/light',
      sources: {
        basemap: {
          type: 'vector',
          url: `pmtiles://${window.location.origin}${basemapPath}`,
          attribution: expect.stringContaining('<a href="https://www.openstreetmap.org/copyright">© OpenStreetMap contributors</a>'),
        },
      },
      layers: expect.arrayContaining([
        expect.objectContaining({ id: 'background', type: 'background' }),
        expect.objectContaining({ id: 'roads_labels_major', type: 'symbol', source: 'basemap' }),
      ]),
    }),
  }));
  const style = vi.mocked(Map).mock.lastCall?.[0].style;
  expect(JSON.stringify(style)).toContain('name:zh-Hant');
  expect(host.querySelector('[role="status"]')?.textContent).toContain('本機底圖預覽');

  await act(() => root.render(null));
  expect(removeProtocol).toHaveBeenCalledExactlyOnceWith('pmtiles');
  expect(map.remove).toHaveBeenCalledBefore(vi.mocked(removeProtocol));
});

it.each([
  ['正式環境', false, basemapPath],
  ['開發環境的跨來源網址', true, 'https://example.com/taipei.pmtiles'],
] as const)('%s停用底圖預覽', async (_, development, url) => {
  vi.stubEnv('DEV', development);
  vi.stubEnv('VITE_DEV_BASEMAP_URL', url);
  await act(async () => { root.render(<TaipeiMap />); });

  expect(Map).toHaveBeenCalledWith(expect.objectContaining({
    style: { version: 8, sources: {}, layers: [] },
  }));
  expect(addProtocol).not.toHaveBeenCalled();
});

it('GET /api/layers 提供可用底圖時自動以同源邏輯 PMTiles 路徑載入台北市底圖', async () => {
  vi.stubEnv('DEV', true);
  vi.stubEnv('VITE_DEV_BASEMAP_URL', basemapPath);

  const manifest = {
    schemaVersion: 1,
    releaseId: 'taipei-20261206',
    layers: [{
      id: 'basemap',
      dataUrl: '/data/taipei-20261206/taipei.pmtiles',
      status: 'available',
      serviceType: 'pmtiles',
    }],
  };
  vi.stubGlobal('fetch', vi.fn().mockResolvedValue(new Response(JSON.stringify(manifest), { status: 200 })));

  await act(async () => { root.render(<TaipeiMap />); });

  expect(addProtocol).toHaveBeenCalledExactlyOnceWith('pmtiles', expect.any(Function));
  expect(Map).toHaveBeenLastCalledWith(expect.objectContaining({
    style: expect.objectContaining({
      sources: {
        basemap: expect.objectContaining({
          type: 'vector',
          url: `pmtiles://${window.location.origin}/data/taipei-20261206/taipei.pmtiles`,
        }),
      },
    }),
  }));
  expect(host.querySelector('[role="status"]')?.textContent).toContain('已載入台北市底圖');
});

it('點擊活動斷層地質敏感區「看有資料的地方」時自動勾選該圖層並飛往台中車籠埔一帶，且不影響活動斷層線獨立開關', async () => {
  const manifest = {
    schemaVersion: 1,
    releaseId: 'taipei-20261206',
    layers: [
      {
        id: 'active-fault',
        title: '1/25,000 臺灣活動斷層分布圖',
        group: 'geology',
        dataUrl: '/api/wms/gsmma?LAYERS=WMS/25K_Geomap_fault_2021',
        status: 'available',
        reason: null,
        usageNotice: '僅供參考。',
        coverage: { area: '全臺', includedCategories: ['活動斷層'], excludedCategories: [], notes: null },
        importedAt: '2026-12-07T00:00:00+08:00',
        serviceType: 'wms',
        sources: [],
      },
      {
        id: 'fault-sensitive-zone',
        title: '活動斷層地質敏感區',
        group: 'geology',
        dataUrl: '/api/wms/gsmma?LAYERS=WMS/Sensitive_area_fault',
        status: 'degraded',
        reason: { code: 'taipei-not-designated', message: '尚未公告山腳斷層敏感區。' },
        usageNotice: '僅供參考。',
        coverage: { area: '全臺', includedCategories: ['敏感區'], excludedCategories: [], notes: null },
        importedAt: '2026-12-07T00:00:00+08:00',
        serviceType: 'wms',
        sources: [],
      },
    ],
  };
  vi.stubGlobal('fetch', vi.fn().mockResolvedValue(new Response(JSON.stringify(manifest), { status: 200 })));

  await act(async () => { root.render(<TaipeiMap />); });

  // Phase 4：圖層在工作區「全部圖層」分頁，先切換分頁再找斷層與敏感區圖層
  const layersTab = [...host.querySelectorAll<HTMLButtonElement>('button[role="tab"]')].find((b) => b.textContent === '全部圖層')!;
  await act(async () => { layersTab.click(); });

  const notice = host.querySelector('[aria-label="活動斷層地質敏感區臺北市說明"]');
  expect(notice?.textContent).toContain('臺北市與新北市目前沒有公告的活動斷層地質敏感區');

  const checkboxes = host.querySelectorAll<HTMLInputElement>('#layer-drawer input[type="checkbox"]');
  expect(checkboxes[0].checked).toBe(false); // active-fault
  expect(checkboxes[1].checked).toBe(false); // fault-sensitive-zone

  // 先獨立勾選活動斷層線
  await act(async () => { checkboxes[0].click(); });
  expect(checkboxes[0].checked).toBe(true);

  // 再點「看有資料的地方」：應飛往台中車籠埔 (120.75, 24.15, z11)、自動勾選敏感區，且活動斷層線維持勾選不受影響
  const jumpBtn = [...host.querySelectorAll<HTMLButtonElement>('button')].find((b) => b.textContent === '看有資料的地方')!; // Phase 4：改 CSS Module，以文字查詢
  await act(async () => { jumpBtn.click(); });

  expect(map.flyTo).toHaveBeenCalledWith(expect.objectContaining({
    center: [120.75, 24.15],
    zoom: 11,
  }));
  expect(checkboxes[1].checked).toBe(true);
  expect(checkboxes[0].checked).toBe(true);
});

it('頂欄提供城市切換下拉選單，選擇新北市後改向 /api/layers?city=newtaipei 載入圖層', async () => {
  const fetchSpy = vi.fn().mockResolvedValue(new Response(JSON.stringify({ schemaVersion: 1, releaseId: 'taipei-20261206', layers: [] }), { status: 200 }));
  vi.stubGlobal('fetch', fetchSpy);

  await act(async () => { root.render(<TaipeiMap />); });

  const citySelect = host.querySelector<HTMLSelectElement>('select[aria-label="切換城市"]');
  expect(citySelect).toBeTruthy();
  expect(citySelect!.value).toBe('taipei');
  expect([...citySelect!.options].map((o) => [o.value, o.textContent])).toEqual([
    ['taipei', '臺北市'],
    ['newtaipei', '新北市'],
    ['taoyuan', '桃園市'],
    ['taichung', '臺中市'],
    ['tainan', '臺南市'],
    ['kaohsiung', '高雄市'],
    ['hsinchucity', '新竹市'],
    ['hsinchucounty', '新竹縣'],
    ['keelung', '基隆市'],
  ]);

  await act(async () => {
    const setter = Object.getOwnPropertyDescriptor(window.HTMLSelectElement.prototype, 'value')!.set!;
    setter.call(citySelect, 'newtaipei');
    citySelect!.dispatchEvent(new Event('change', { bubbles: true }));
  });

  expect(fetchSpy).toHaveBeenCalledWith('/api/layers?city=newtaipei', expect.any(Object));
  expect(host.querySelector('h1')?.textContent).toBe('台灣買房環境查詢地圖'); // Phase 4：品牌改放頂部指令列，以 h1 查詢
});

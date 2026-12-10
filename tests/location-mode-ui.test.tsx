// @vitest-environment jsdom

import { act } from 'react';
import { createRoot } from 'react-dom/client';
import type { Root } from 'react-dom/client';
import { afterEach, beforeEach, expect, it, vi } from 'vitest';
import { TaipeiMap } from '../src/TaipeiMap';
import { resetMapStore } from '../src/store/mapStore';
import { MODE_STORAGE_KEY } from '../src/modePreference';

type FakeSource = { data: unknown; setData: ReturnType<typeof vi.fn> };

const sources = new Map<string, FakeSource>();
const layerIds = new Set<string>();

const map = vi.hoisted(() => ({
  addControl: vi.fn(),
  addSource: vi.fn(),
  addLayer: vi.fn(),
  getLayer: vi.fn(),
  getSource: vi.fn(),
  getCenter: vi.fn(),
  getZoom: vi.fn(),
  getBounds: vi.fn(),
  jumpTo: vi.fn(),
  flyTo: vi.fn(),
  easeTo: vi.fn(),
  on: vi.fn(),
  moveLayer: vi.fn(),
  queryRenderedFeatures: vi.fn(),
  remove: vi.fn(),
  setLayoutProperty: vi.fn(),
  setPaintProperty: vi.fn(),
  setFilter: vi.fn(),
  setFeatureState: vi.fn(),
  getCanvas: vi.fn(() => ({ style: {} })),
  project: vi.fn((coords: [number, number]) => ({ x: coords[0] * 10000, y: coords[1] * 10000 })),
}));

vi.mock('maplibre-gl', () => ({
  Map: vi.fn(function () { return map; }),
  Marker: undefined,
  NavigationControl: vi.fn(function () {}),
  Popup: vi.fn(function () {
    return {
      setLngLat: vi.fn().mockReturnThis(),
      setDOMContent: vi.fn().mockReturnThis(),
      addTo: vi.fn().mockReturnThis(),
      remove: vi.fn(),
    };
  }),
  addProtocol: vi.fn(),
  removeProtocol: vi.fn(),
}));

const CENTER: [number, number] = [121.545, 25.042];

function buildingProps(id: string, address: string) {
  return {
    id,
    address,
    district: '大安區',
    count: 2,
    nonSpecialCount: 2,
    avgUnitPriceWan: 100,
    buildingType: '住宅大樓(11層含以上有電梯)',
    buildingCategory: 'highrise',
    totalFloors: 12,
    hasElevator: true,
    builtYearMonth: '09407',
    ageYears: 20.5,
    ageTier: '20to30',
    latest: { date: '2026-05-15', unitPriceWan: 110, totalPriceWan: 3300 },
    transactions: [],
  };
}

const districtGeoJson = {
  type: 'FeatureCollection',
  metadata: { district: '大安區', slug: 'daan', period: '2025 Q4～2026 Q3', buildingCount: 2, transactionCount: 4, bbox: [121.5, 25.0, 121.6, 25.1] },
  features: [
    { type: 'Feature', properties: buildingProps('b1', '臺北市大安區測試路1號'), geometry: { type: 'Point', coordinates: CENTER } },
    { type: 'Feature', properties: buildingProps('b2', '臺北市大安區測試路2號'), geometry: { type: 'Point', coordinates: [121.546, 25.043] } },
  ],
};

const pricePointsIndex = {
  version: '1',
  period: '2025 Q4～2026 Q3',
  totalBuildings: 2,
  totalTransactions: 4,
  maxTransactionsPerBuilding: 2,
  specialKeywords: [],
  districts: [{
    district: '大安區',
    slug: 'daan',
    dataUrl: '/data/test/price-points/daan.json',
    buildingCount: 2,
    transactionCount: 4,
    bbox: [121.5, 25.0, 121.6, 25.1],
  }],
};

const boundaryGeoJson = {
  type: 'FeatureCollection',
  features: [{
    type: 'Feature',
    properties: { district: '大安區', labelLng: 121.55, labelLat: 25.05, bbox: [121.5, 25.0, 121.6, 25.1] },
    geometry: {
      type: 'Polygon',
      coordinates: [[[121.5, 25.0], [121.6, 25.0], [121.6, 25.1], [121.5, 25.1], [121.5, 25.0]]],
    },
  }],
};

function poiGeoJson(points: { name: string; subcategory: string; coords: [number, number] }[]) {
  return {
    type: 'FeatureCollection',
    metadata: { updatedAt: '2026-12-06' },
    features: points.map((p) => ({
      type: 'Feature',
      properties: { name: p.name, subcategory: p.subcategory },
      geometry: { type: 'Point', coordinates: p.coords },
    })),
  };
}

const mrtGeoJson = poiGeoJson([{ name: '測試站1號出口', subcategory: '捷運出口', coords: [CENTER[0] + 0.002, CENTER[1]] }]);
const storesGeoJson = poiGeoJson([{ name: '測試超商', subcategory: '便利商店', coords: [CENTER[0] + 0.001, CENTER[1]] }]);
const medicalGeoJson = poiGeoJson([{ name: '測試醫院', subcategory: '醫院', coords: [CENTER[0] + 0.01, CENTER[1]] }]);
const parksGeoJson = poiGeoJson([{ name: '測試公園', subcategory: '公園', coords: [CENTER[0] + 0.0015, CENTER[1]] }]);
const emptyPoi = poiGeoJson([]);

const manifest = {
  schemaVersion: 1,
  releaseId: 'taipei-20261206',
  layers: [
    { id: 'district-boundary', title: '行政區界', group: 'boundary', status: 'available', serviceType: 'static', dataUrl: '/data/test/boundary.json' },
    { id: 'price-points', title: '逐棟成交', group: 'price', status: 'available', serviceType: 'static', dataUrl: '/data/test/price-points/index.json' },
    { id: 'poi-mrt-exits', title: '臺北捷運出入口', group: 'transit', status: 'available', serviceType: 'static', dataUrl: '/data/test/poi/mrt.geojson' },
    { id: 'poi-bus-stops', title: '公車站牌', group: 'transit', status: 'available', serviceType: 'static', dataUrl: '/data/test/poi/bus.geojson' },
    { id: 'poi-stores', title: '超商、超市與市場', group: 'living', status: 'available', serviceType: 'static', dataUrl: '/data/test/poi/stores.geojson' },
    { id: 'poi-medical', title: '醫院與診所', group: 'living', status: 'available', serviceType: 'static', dataUrl: '/data/test/poi/medical.geojson' },
    { id: 'poi-parks', title: '公園綠地', group: 'living', status: 'available', serviceType: 'static', dataUrl: '/data/test/poi/parks.geojson' },
    { id: 'poi-fuel', title: '加油站與加氣站', group: 'nimby', status: 'available', serviceType: 'static', dataUrl: '/data/test/poi/fuel.geojson' },
    { id: 'poi-nimby-facilities', title: '嫌惡設施', group: 'nimby', status: 'available', serviceType: 'static', dataUrl: '/data/test/poi/nimby.geojson' },
    { id: 'address-search', title: '門牌搜尋', group: 'search', status: 'available', serviceType: 'static', dataUrl: '/data/test/search/roads.json' },
  ],
};

const roadsIndex = {
  version: '1',
  source: 'test',
  totalRoads: 1,
  totalAddresses: 1,
  roads: [{ id: 'r1', d: '大安區', r: '測試路', k: '測試路', s: 's00', lng: CENTER[0], lat: CENTER[1], n: 1 }],
};

const addressShard = { r1: [['99號', 121.548, 25.044]] };

function stubFetch() {
  return vi.fn(async (input: unknown) => {
    const url = typeof input === 'string' ? input : (input as { url?: string })?.url ?? String(input);
    if (url.includes('/api/layers')) return Response.json(manifest);
    if (url.endsWith('/data/test/boundary.json')) return Response.json(boundaryGeoJson);
    if (url.endsWith('/data/test/price-points/index.json')) return Response.json(pricePointsIndex);
    if (url.endsWith('/data/test/price-points/daan.json')) return Response.json(districtGeoJson);
    if (url.endsWith('/data/test/poi/mrt.geojson')) return Response.json(mrtGeoJson);
    if (url.endsWith('/data/test/poi/stores.geojson')) return Response.json(storesGeoJson);
    if (url.endsWith('/data/test/poi/medical.geojson')) return Response.json(medicalGeoJson);
    if (url.endsWith('/data/test/poi/parks.geojson')) return Response.json(parksGeoJson);
    if (url.endsWith('/data/test/poi/bus.geojson')) return Response.json(emptyPoi);
    if (url.endsWith('/data/test/poi/fuel.geojson')) return Response.json(emptyPoi);
    if (url.endsWith('/data/test/poi/nimby.geojson')) return Response.json(emptyPoi);
    if (url.endsWith('/data/test/search/roads.json')) return Response.json(roadsIndex);
    if (url.endsWith('/data/test/search/shards/s00.json')) return Response.json(addressShard);
    return new Response(null, { status: 404 });
  });
}

let host: HTMLDivElement;
let root: Root;

beforeEach(() => {
  vi.stubGlobal('IS_REACT_ACT_ENVIRONMENT', true);
  window.history.replaceState(null, '', '/');
  // 本檔測專家模式既有行為：先把模式設為專家（預設新手會把分頁收進「進階」）。
  localStorage.setItem(MODE_STORAGE_KEY, 'expert');
  resetMapStore('');
  sources.clear();
  layerIds.clear();
  map.addSource.mockImplementation((id: string, def?: { data?: unknown }) => {
    const src: FakeSource = {
      data: def?.data,
      setData: vi.fn((next: unknown) => { src.data = next; }),
    };
    sources.set(id, src);
  });
  map.addLayer.mockImplementation((def: { id: string }) => {
    layerIds.add(def.id);
  });
  map.getSource.mockImplementation((id: string) => sources.get(id));
  map.getLayer.mockImplementation((id: string) => (layerIds.has(id) ? { id } : undefined));
  map.getZoom.mockReturnValue(16.5);
  map.getCenter.mockReturnValue({ lng: CENTER[0], lat: CENTER[1] });
  map.getBounds.mockReturnValue({
    getWest: () => 121.4,
    getSouth: () => 24.9,
    getEast: () => 121.7,
    getNorth: () => 25.2,
  });
  map.queryRenderedFeatures.mockReturnValue([]);
  vi.stubGlobal('fetch', stubFetch());
  host = document.createElement('div');
  document.body.append(host);
  root = createRoot(host);
});

afterEach(async () => {
  await act(() => root.unmount());
  host.remove();
  vi.clearAllMocks();
  vi.unstubAllGlobals();
  localStorage.removeItem(MODE_STORAGE_KEY);
});

async function settle(rounds = 6) {
  for (let i = 0; i < rounds; i += 1) {
    await act(async () => { await new Promise((r) => setTimeout(r, 0)); });
  }
}

async function renderAndLoad() {
  await act(async () => { root.render(<TaipeiMap />); });
  const [, onLoad] = map.on.mock.calls.find(([type]) => type === 'load')!;
  await act(async () => { onLoad(); });
  await settle();
}

function mapClickHandler() {
  const call = map.on.mock.calls.find((c) => c[0] === 'click' && c.length === 2);
  expect(call, '地圖全域 click handler 應已註冊').toBeTruthy();
  return call![1] as (ev: unknown) => void;
}

function findButtonByText(text: string): HTMLButtonElement {
  const btn = [...host.querySelectorAll('button')].find((b) => b.textContent?.trim() === text);
  expect(btn, `應找到「${text}」按鈕`).toBeTruthy();
  return btn as HTMLButtonElement;
}

async function clickElement(el: Element) {
  await act(async () => {
    el.dispatchEvent(new MouseEvent('click', { bubbles: true }));
  });
  await settle();
}

it('未啟用位置評分時點按地圖：不開啟任何面板（建物仍走原圖層點擊）', async () => {
  await renderAndLoad();
  const onMapClick = mapClickHandler();
  await act(async () => {
    onMapClick({ lngLat: { lng: CENTER[0], lat: CENTER[1] }, point: { x: 0, y: 0 } });
  });
  await settle();
  expect(host.querySelector('[data-location-score-panel="true"]')).toBeNull();
  expect(host.querySelector('[data-building-id]')).toBeNull();
});

it('啟用位置評分後點在建物座標上：開位置評分面板（不開建物明細），含無成交標示與分數；Esc 退出還原', async () => {
  await renderAndLoad();

  await clickElement(findButtonByText('位置評分'));
  expect(host.querySelector('.location-mode-hint')).toBeTruthy();

  const onMapClick = mapClickHandler();
  await act(async () => {
    onMapClick({ lngLat: { lng: CENTER[0], lat: CENTER[1] }, point: { x: 0, y: 0 } });
  });
  await settle(10);

  const panel = host.querySelector('[data-location-score-panel="true"]');
  expect(panel).toBeTruthy();
  expect(panel!.textContent).toContain('此位置無成交紀錄，僅環境評分');
  expect(panel!.textContent).toContain('大安區');
  // 無淹水圖層 → 自然災害列為未計入
  expect(panel!.textContent).toContain('自然災害：資料未提供，未計入總分');
  expect(host.querySelector('[data-testid="livability-total"]')).toBeTruthy();
  // 分流：沒有開建物明細
  expect(host.querySelector('[data-building-id]')).toBeNull();

  // 距離圈已畫（3 環＋3 標籤）
  const circles = sources.get('src-focus-circles')?.data as { features: unknown[] } | undefined;
  expect(circles?.features).toHaveLength(6);

  // Esc 退出：面板、提示條都消失
  await act(async () => {
    window.dispatchEvent(new KeyboardEvent('keydown', { key: 'Escape', bubbles: true }));
  });
  await settle();
  expect(host.querySelector('[data-location-score-panel="true"]')).toBeNull();
  expect(host.querySelector('.location-mode-hint')).toBeNull();
});

it('點在城市範圍外：顯示不在涵蓋範圍訊息且不出分數', async () => {
  await renderAndLoad();
  await clickElement(findButtonByText('位置評分'));
  const onMapClick = mapClickHandler();
  await act(async () => {
    onMapClick({ lngLat: { lng: 120.5, lat: 24.5 }, point: { x: 0, y: 0 } });
  });
  await settle(10);
  const panel = host.querySelector('[data-location-score-panel="true"]');
  expect(panel).toBeTruthy();
  expect(panel!.textContent).toContain('不在目前城市的資料涵蓋範圍內');
  expect(host.querySelector('[data-testid="livability-total"]')).toBeNull();
});

it('門牌搜尋選到無成交建物的地址：直接進入該門牌的位置評分', async () => {
  await renderAndLoad();

  const input = host.querySelector<HTMLInputElement>('input[aria-label^="搜尋"]') // Phase 4：AddressSearch 改 CSS Module，以 aria-label 查詢;
  expect(input).toBeTruthy();
  const setter = Object.getOwnPropertyDescriptor(window.HTMLInputElement.prototype, 'value')!.set!;
  await act(async () => {
    setter.call(input!, '測試路99號');
    input!.dispatchEvent(new Event('input', { bubbles: true }));
  });
  // 等待防抖（150ms）與分片載入
  await act(async () => { await new Promise((r) => setTimeout(r, 300)); });
  await settle();

  // Phase 4：AddressSearch 改 CSS Module，以 role 查詢
  const candidate = [...host.querySelectorAll('[role="option"] button')]
    .find((b) => b.textContent?.includes('99號'));
  expect(candidate, '應出現 99 號門牌候選').toBeTruthy();
  await clickElement(candidate!);
  await settle(10);

  const panel = host.querySelector('[data-location-score-panel="true"]');
  expect(panel).toBeTruthy();
  expect(panel!.textContent).toContain('測試路99號');
  expect(panel!.textContent).toContain('此位置無成交紀錄，僅環境評分');
  expect(host.querySelector('[data-building-id]')).toBeNull();
});

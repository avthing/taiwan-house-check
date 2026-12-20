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
  metadata: {
    district: '大安區',
    slug: 'daan',
    period: '2025 Q4～2026 Q3',
    buildingCount: 2,
    transactionCount: 4,
    bbox: [121.5, 25.0, 121.6, 25.1],
  },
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

const mrtGeoJson = {
  type: 'FeatureCollection',
  features: [
    // 距 b1 約 302m（500m 內）與約 1209m（1500m 內、1000m 外）
    { type: 'Feature', properties: { name: '測試站1號出口', iconKey: 'mrt' }, geometry: { type: 'Point', coordinates: [CENTER[0] + 0.003, CENTER[1]] } },
    { type: 'Feature', properties: { name: '測試站2號出口', iconKey: 'mrt' }, geometry: { type: 'Point', coordinates: [CENTER[0] + 0.012, CENTER[1]] } },
  ],
};

const manifest = {
  schemaVersion: 1,
  releaseId: 'taipei-20261206',
  layers: [
    {
      id: 'price-points',
      title: '逐棟成交',
      group: 'price',
      status: 'available',
      serviceType: 'static',
      dataUrl: '/data/test/price-points/index.json',
    },
    {
      id: 'poi-mrt-exits',
      title: '臺北捷運出入口',
      group: 'transit',
      status: 'available',
      serviceType: 'static',
      dataUrl: '/data/test/poi/mrt.geojson',
    },
  ],
};

function stubFetch() {
  return vi.fn(async (input: unknown) => {
    const url = typeof input === 'string' ? input : (input as { url?: string })?.url ?? String(input);
    if (url.includes('/api/layers')) return Response.json(manifest);
    if (url.endsWith('/data/test/price-points/index.json')) return Response.json(pricePointsIndex);
    if (url.endsWith('/data/test/price-points/daan.json')) return Response.json(districtGeoJson);
    if (url.endsWith('/data/test/poi/mrt.geojson')) return Response.json(mrtGeoJson);
    return new Response(null, { status: 404 });
  });
}

let host: HTMLDivElement;
let root: Root;

beforeEach(() => {
  vi.stubGlobal('IS_REACT_ACT_ENVIRONMENT', true);
  window.history.replaceState(null, '', '/');
  // 本檔測專家模式既有行為：先把模式設為專家（預設新手版型也有分頁，這裡固定用專家模式）。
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

async function renderAndLoad() {
  await act(async () => { root.render(<TaipeiMap />); });
  const [, onLoad] = map.on.mock.calls.find(([type]) => type === 'load')!;
  await act(async () => { onLoad(); });
  // 讓 manifest、索引與分檔的非同步載入全部落定
  await act(async () => { await new Promise((r) => setTimeout(r, 0)); });
  await act(async () => { await new Promise((r) => setTimeout(r, 0)); });
}

function lastSetData(sourceId: string) {
  const src = sources.get(sourceId);
  expect(src, `source ${sourceId} 應存在`).toBeTruthy();
  expect(src!.data, `source ${sourceId} 應已有資料`).toBeTruthy();
  return src!.data as { features: Array<{ properties: Record<string, unknown>; geometry: { type: string; coordinates: unknown } }> };
}

it('點選建物進入專注模式：只剩該棟、畫三個距離圈、面板列出圈內設施；Esc 退出後全部還原', async () => {
  await renderAndLoad();

  // 初始同步：建物圖示來源包含兩棟
  const initialIcons = lastSetData('src-price-points-icons');
  expect(initialIcons.features.map((f) => f.properties.buildingId).sort()).toEqual(['b1', 'b2']);

  // 模擬點選 b1 的 WebGL 圖示
  const clickCall = map.on.mock.calls.find(([type, id]) => type === 'click' && id === 'overlay-price-points-icons');
  expect(clickCall).toBeTruthy();
  const onIconClick = clickCall![2] as (ev: unknown) => void;
  await act(async () => {
    onIconClick({ features: [{ properties: { buildingId: 'b1' } }] });
  });
  await act(async () => { await new Promise((r) => setTimeout(r, 0)); });

  // 明細面板開啟
  const panel = host.querySelector('[data-building-id="b1"]');
  expect(panel).toBeTruthy();
  expect(panel!.textContent).toContain('臺北市大安區測試路1號');

  // 專注模式：建物圖示來源只剩 b1，且高亮圖層 filter 指向 b1
  const focusedIcons = lastSetData('src-price-points-icons');
  expect(focusedIcons.features).toHaveLength(1);
  expect(focusedIcons.features[0].properties.buildingId).toBe('b1');
  expect(map.setFilter).toHaveBeenCalledWith(
    'overlay-price-points-icon-hover',
    ['==', ['get', 'buildingId'], 'b1'],
  );

  // 距離圈：3 個環＋3 個標籤，環為封閉多邊形（129 點）
  const circles = lastSetData('src-focus-circles');
  expect(circles.features).toHaveLength(6);
  const rings = circles.features.filter((f) => f.properties.kind === 'ring');
  expect(rings.map((f) => f.properties.radiusM)).toEqual([1500, 1000, 500]);
  for (const ring of rings) {
    const coords = ring.geometry.coordinates as [number, number][][];
    expect(coords[0]).toHaveLength(129);
  }
  const labels = circles.features.filter((f) => f.properties.kind === 'label');
  expect(labels.map((f) => f.properties.label)).toEqual(['500m', '1000m', '1500m']);

  // 圈內設施清單：捷運出口 500m 內 1、1000m 內 1、1500m 內 2
  const poiSection = host.querySelector('[aria-label="周邊設施距離統計"]') // Phase 4：改 CSS Module，以 aria-label 查詢;
  expect(poiSection).toBeTruthy();
  expect(poiSection!.textContent).toContain('臺北捷運出入口');
  expect(poiSection!.textContent).toContain('500m 內 1');
  expect(poiSection!.textContent).toContain('1000m 內 1');
  expect(poiSection!.textContent).toContain('1500m 內 2');

  // 按 Esc 退出：面板關閉、圈圈清空、建物全部還原
  await act(async () => {
    window.dispatchEvent(new KeyboardEvent('keydown', { key: 'Escape' }));
  });
  await act(async () => { await new Promise((r) => setTimeout(r, 0)); });

  expect(host.querySelector('[data-building-id="b1"]')).toBeNull();
  const clearedCircles = lastSetData('src-focus-circles');
  expect(clearedCircles.features).toHaveLength(0);
  const restoredIcons = lastSetData('src-price-points-icons');
  expect(restoredIcons.features.map((f) => f.properties.buildingId).sort()).toEqual(['b1', 'b2']);
});

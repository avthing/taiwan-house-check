// @vitest-environment jsdom

import { act } from 'react';
import { createRoot } from 'react-dom/client';
import type { Root } from 'react-dom/client';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { Map, NavigationControl, Popup, addProtocol, removeProtocol } from 'maplibre-gl';
import { TaipeiMap } from '../src/TaipeiMap';
import { LAYER_GROUP_COLLAPSED_STORAGE_KEY } from '../src/layerGroupCollapsed';
import { FINDER_STATE_STORAGE_KEY, clearFinderCaches, readSavedFinderState } from '../src/conditionFinderData';
import { resetMapStore } from '../src/store/mapStore';
import { MODE_STORAGE_KEY } from '../src/modePreference';
import type { LivabilityMeasurements } from '../src/livabilityScore';

/**
 * 條件找房跨縣市點擊回歸測試（2026-12-10 實測 bug）：
 * 在新竹市點第 1 名臺北市建物、或在臺北市點第 4 名新北市建物，
 * 跨縣市切換時整頁變空白（可互動元素 0 個）；同縣市點擊正常。
 *
 * 根因：條件找房編號打點 effect 的 cleanup 閉包抓住舊地圖實例，
 * 切換城市銷毀地圖後（style 已為 null），新地圖 load 觸發 effect 重跑，
 * cleanup 對已銷毀實例呼叫 getLayer → TypeError；App 無 error boundary，
 * React 整棵樹卸載 → 空白頁。
 *
 * 本檔 mock 地圖刻意模擬真實 maplibre 行為：remove() 後
 * getLayer／removeLayer／removeSource／getSource 皆拋 TypeError。
 */

type MockMapInstance = Record<string, any> & {
  _removed: boolean;
  _handlers: Record<string, ((...args: any[]) => void)[]>;
};

const instances = vi.hoisted(() => [] as MockMapInstance[]);

const mockMapModule = vi.hoisted(() => ({
  createInstance(): MockMapInstance {
    const inst = {
      _removed: false,
      // 注意：此處不可用 new Map()，模組內的 Map 已被 mock，會無限遞迴。
      _handlers: {},
    } as MockMapInstance;
    const throwIfRemoved = () => {
      if (inst._removed) throw new TypeError("Cannot read properties of null (reading 'getLayer')");
    };
    inst.addControl = vi.fn();
    inst.addSource = vi.fn(() => { throwIfRemoved(); });
    inst.addLayer = vi.fn(() => { throwIfRemoved(); });
    inst.getLayer = vi.fn(() => { throwIfRemoved(); return undefined; });
    inst.getSource = vi.fn(() => { throwIfRemoved(); return undefined; });
    inst.removeLayer = vi.fn(() => { throwIfRemoved(); });
    inst.removeSource = vi.fn(() => { throwIfRemoved(); });
    inst.getCenter = vi.fn(() => ({ lng: 121.545, lat: 25.042 }));
    inst.getZoom = vi.fn(() => 12.5);
    inst.jumpTo = vi.fn();
    inst.flyTo = vi.fn();
    inst.fitBounds = vi.fn();
    inst.on = vi.fn((type: string, ...rest: unknown[]) => {
      const cb = rest[rest.length - 1];
      if (typeof cb === 'function') {
        const list = inst._handlers[type] ?? [];
        list.push(cb as (...args: any[]) => void);
        inst._handlers[type] = list;
      }
    });
    inst.off = vi.fn();
    inst.moveLayer = vi.fn();
    inst.setFilter = vi.fn();
    inst.setLayoutProperty = vi.fn();
    inst.setPaintProperty = vi.fn();
    inst.queryRenderedFeatures = vi.fn(() => []);
    inst.isStyleLoaded = vi.fn(() => true);
    inst.remove = vi.fn(() => { inst._removed = true; });
    return inst;
  },
}));

const popup = vi.hoisted(() => ({
  setLngLat: vi.fn().mockReturnThis(),
  setDOMContent: vi.fn().mockReturnThis(),
  addTo: vi.fn().mockReturnThis(),
  remove: vi.fn(),
}));

vi.mock('maplibre-gl', () => ({
  Map: vi.fn(function () {
    const inst = mockMapModule.createInstance();
    instances.push(inst);
    return inst;
  }),
  Marker: undefined,
  NavigationControl: vi.fn(function () {}),
  Popup: vi.fn(function () { return popup; }),
  addProtocol: vi.fn(),
  removeProtocol: vi.fn(),
}));

function makeMeasurements(overrides: Partial<LivabilityMeasurements> = {}): LivabilityMeasurements {
  return {
    transit: {
      mrtNearestName: '捷運站',
      mrtDistanceM: 400,
      busNearestName: '公車站',
      busDistanceM: 150,
      busBonus: 5,
    },
    living: { storeCount500: 20, nearestName: '全家', nearestDistanceM: 120 },
    medical: {
      nearestName: '醫院',
      nearestKind: 'hospital',
      nearestDistanceM: 800,
      hospitalDistanceM: 800,
      clinicDistanceM: 300,
    },
    park: { nearestName: '公園', nearestDistanceM: 250, count800: 12 },
    hazard: { worstScenario: null, depthLevel: null, minDepthCm: null, deduction: 0, liquefactionScored: false },
    nimby: {
      nearestName: null,
      nearestKind: null,
      distanceM: null,
      standardDistanceM: null,
      towerDistanceM: null,
      templeDistanceM: null,
      deduction: 0,
    },
    ...overrides,
  };
}

function makeFeature(
  id: string,
  cityName: string,
  district: string,
  address: string,
  lng: number,
  lat: number,
  unitPrice: number,
  score: number,
  mrtDistanceM: number | null = (score >= 90 ? 50 : score >= 80 ? 200 : score >= 75 ? 500 : 1200),
) {
  const transaction = {
    floor: '5樓', totalFloors: 12, buildingType: '住宅大樓', buildingCategory: 'highrise',
    hasElevator: true, builtYearMonth: '11001', ageYears: 5, hasParking: false, parkingType: null,
    special: false, unitPriceWan: unitPrice, totalPriceWan: unitPrice * 30,
  };
  return {
    type: 'Feature',
    properties: {
      id,
      address,
      district,
      count: 2,
      nonSpecialCount: 2,
      avgUnitPriceWan: unitPrice,
      buildingType: '住宅大樓',
      buildingCategory: 'highrise',
      totalFloors: 12,
      hasElevator: true,
      builtYearMonth: '11001',
      ageYears: 5,
      ageTier: 'under10',
      latest: { date: '2026-01-19', unitPriceWan: unitPrice, totalPriceWan: unitPrice * 30 },
      livability: {
        score,
        scoreWithTemple: score,
        items: [{ key: 'transit', points: 90 }],
        measurements: makeMeasurements({
          transit: {
            mrtNearestName: '捷運站', mrtDistanceM, busNearestName: '公車站', busDistanceM: 150, busBonus: 5,
          },
        }),
        weights: { transit: 30, living: 25, medical: 15, park: 10 },
      },
      transactions: [
        { ...transaction, date: '2026-01-19', areaPing: id === 't3' ? 25 : 35 },
        { ...transaction, date: '2025-12-01', areaPing: 24 },
      ],
    },
    geometry: { type: 'Point', coordinates: [lng, lat] },
  };
}

function manifestFor(cityId: string, withPricePoints: boolean) {
  const layers: Record<string, unknown>[] = [
    { id: 'basemap', status: 'available', serviceType: 'pmtiles', dataUrl: `/data/${cityId}-x/basemap.pmtiles` },
  ];
  if (withPricePoints) {
    layers.push({ id: 'price-points', status: 'available', serviceType: 'static', dataUrl: `/data/${cityId}-x/price-points/index.json` });
  }
  layers.push({ id: 'poi-schools', status: 'available', serviceType: 'static', dataUrl: `/data/${cityId}-x/poi/schools.geojson` });
  layers.push({ id: 'poi-stores', status: 'available', serviceType: 'static', dataUrl: `/data/${cityId}-x/poi/stores.geojson` });
  layers.push({ id: 'poi-pharmacy', status: 'available', serviceType: 'static', dataUrl: `/data/${cityId}-x/poi/pharmacy.geojson` });
  return { schemaVersion: 1, releaseId: `${cityId}-x`, layers };
}

function indexFor(cityId: string, districts: { district: string; slug: string; buildingCount: number }[]) {
  return {
    version: '1',
    period: '2025 Q4～2026 Q3',
    totalBuildings: districts.reduce((a, d) => a + d.buildingCount, 0),
    totalTransactions: 0,
    maxTransactionsPerBuilding: 1,
    specialKeywords: [],
    districts: districts.map((d) => ({
      ...d,
      dataUrl: `/data/${cityId}-x/price-points/${d.slug}.geojson`,
      transactionCount: d.buildingCount,
      bbox: null,
    })),
  };
}

function shardFor(features: ReturnType<typeof makeFeature>[]) {
  return {
    type: 'FeatureCollection',
    metadata: { district: 'x', slug: 'x', period: 'p', buildingCount: features.length, transactionCount: 0, bbox: null },
    features,
  };
}

function poiGeoJson(points: { lng: number; lat: number; subcategory: string }[]) {
  return {
    type: 'FeatureCollection',
    features: points.map((p, i) => ({
      type: 'Feature',
      properties: { id: `p${i}`, name: '點', subcategory: p.subcategory },
      geometry: { type: 'Point', coordinates: [p.lng, p.lat] },
    })),
  };
}

function installFetchMock() {
  vi.stubGlobal('fetch', vi.fn(async (input: string) => {
    const url = String(input);
    const ok = (data: unknown) => ({
      ok: true,
      status: 200,
      text: async () => JSON.stringify(data),
      json: async () => data,
    });
    if (url.includes('/api/layers?city=newtaipei')) return ok(manifestFor('newtaipei', true));
    if (url.includes('/api/layers?city=hsinchucity')) return ok(manifestFor('hsinchucity', true));
    if (url.includes('/api/layers?city=')) return ok(manifestFor('other', false));
    if (url.includes('/api/layers')) return ok(manifestFor('taipei', true));
    if (url.includes('newtaipei-x/price-points/index.json')) {
      return ok(indexFor('newtaipei', [{ district: '板橋區', slug: 'banqiao', buildingCount: 1 }]));
    }
    if (url.includes('hsinchucity-x/price-points/index.json')) {
      return ok(indexFor('hsinchucity', [{ district: '東區', slug: 'dongqu', buildingCount: 2 }]));
    }
    if (url.includes('price-points/index.json')) {
      return ok(indexFor('taipei', [
        { district: '大安區', slug: 'daan', buildingCount: 2 },
        { district: '中山區', slug: 'zhongshan', buildingCount: 1 },
      ]));
    }
    if (url.includes('taipei-x/price-points/daan.geojson')) {
      return ok(shardFor([
        makeFeature('t1', '臺北市', '大安區', '臺北市大安區測試路1號', 121.5435, 25.042, 80, 82),
        makeFeature('t2', '臺北市', '大安區', '臺北市大安區測試路2號', 121.55, 25.045, 55, 70),
      ]));
    }
    if (url.includes('taipei-x/price-points/zhongshan.geojson')) {
      return ok(shardFor([makeFeature('t3', '臺北市', '中山區', '臺北市中山區測試路3號', 121.52, 25.06, 65, 78)]));
    }
    if (url.includes('newtaipei-x/price-points/banqiao.geojson')) {
      return ok(shardFor([makeFeature('n1', '新北市', '板橋區', '新北市板橋區測試路1號', 121.46, 25.01, 45, 99, 50)]));
    }
    if (url.includes('hsinchucity-x/price-points/dongqu.geojson')) {
      return ok(shardFor([
        makeFeature('h1', '新竹市', '東區', '新竹市東區測試路1號', 120.97, 24.8, 38, 60),
        makeFeature('h2', '新竹市', '東區', '新竹市東區測試路2號', 120.98, 24.79, 30, 55),
      ]));
    }
    if (url.includes('poi/schools.geojson')) {
      return ok(poiGeoJson([{ lng: 121.544, lat: 25.0425, subcategory: '學校' }]));
    }
    if (url.includes('poi/stores.geojson')) {
      return ok(poiGeoJson([
        { lng: 121.544, lat: 25.0425, subcategory: '傳統市場' },
        { lng: 121.5435, lat: 25.042, subcategory: '便利商店' },
      ]));
    }
    if (url.includes('poi/pharmacy.geojson')) {
      return ok(poiGeoJson([{ lng: 121.5435, lat: 25.042, subcategory: '藥局' }]));
    }
    return { ok: false, status: 404, text: async () => '', json: async () => null };
  }));
}

let host: HTMLDivElement;
let root: Root;

async function tick(times = 1) {
  for (let i = 0; i < times; i++) {
    await act(async () => { await new Promise((r) => setTimeout(r, 0)); });
  }
}

async function waitForText(text: string, timeoutMs = 10000) {
  const start = Date.now();
  while (Date.now() - start < timeoutMs) {
    if (host.textContent?.includes(text)) return;
    await tick(2);
  }
  throw new Error(`逾時等待文字：${text}；目前內容前 500 字：${host.textContent?.slice(0, 500)}`);
}

// 搜尋中會先串流部分結果（Top N 標題先出現），須等「推薦前 10 名」按鈕恢復才算搜尋完成；
// 否則 localStorage 寫入（完成時才寫）等完成態斷言會搶跑。
async function waitForSearchButton(timeoutMs = 10000) {
  const start = Date.now();
  while (Date.now() - start < timeoutMs) {
    const btn = [...host.querySelectorAll<HTMLButtonElement>('button')]
      .find((b) => b.textContent === '推薦前 10 名（依最近一筆成交）');
    if (btn) return btn;
    await tick(2);
  }
  throw new Error('逾時等待推薦前 10 名按鈕恢復');
}

function latestInstance(): MockMapInstance {
  return instances[instances.length - 1];
}

async function fireLoadLatest(): Promise<unknown> {
  const inst = latestInstance();
  const handlers = [...(inst._handlers.load ?? [])];
  try {
    for (const h of handlers) await act(async () => { (h as () => void)(); });
    return null;
  } catch (error) {
    return error;
  }
}

function clickEl(el: Element | null | undefined) {
  expect(el, '找不到要點擊的元素').not.toBeNull();
  return act(async () => { (el as HTMLElement).click(); });
}

// 專家預設就在「篩選條件」分頁，不需切換；保留 helper 只是讓各測試的步驟維持原樣。
async function openFinderTab() {
  await tick(2);
}

/** 搜尋範圍（複選下拉）：先勾要保留的、再取消其餘的（至少要留一個縣市）。 */
async function limitFinderCities(keepNames: string[]) {
  const trigger = () => [...host.querySelectorAll<HTMLButtonElement>('button[aria-haspopup="true"]')]
    .find((b) => b.getAttribute('aria-label')?.startsWith('搜尋範圍：'));
  await clickEl(trigger());
  const labels = () => [...host.querySelectorAll('[role="group"][aria-label="搜尋範圍"] label')];
  const wanted = (label: Element) => keepNames.some((n) => (label.textContent ?? '').includes(n));
  for (const wantChecked of [true, false]) {
    for (const label of labels()) {
      const input = label.querySelector<HTMLInputElement>('input[type="checkbox"]');
      if (input && wanted(label) === wantChecked && input.checked !== wantChecked) await clickEl(input);
    }
  }
  await clickEl(trigger());
  await tick(2);
}

async function searchFinder() {
  const btn = [...host.querySelectorAll<HTMLButtonElement>('button')]
    .find((b) => b.textContent === '推薦前 10 名（依最近一筆成交）');
  await clickEl(btn);
}

async function mountApp() {
  await act(async () => { root.render(<TaipeiMap />); });
  await tick(5);
  await fireLoadLatest();
  await tick(3);
}

beforeEach(() => {
  vi.stubGlobal('IS_REACT_ACT_ENVIRONMENT', true);
  window.history.replaceState(null, '', '/');
  // 本檔測專家模式既有行為：先把模式設為專家（預設新手版型也有分頁，這裡固定用專家模式）。
  localStorage.setItem(MODE_STORAGE_KEY, 'expert');
  resetMapStore('');
  clearFinderCaches();
  instances.length = 0;
  localStorage.setItem(
    LAYER_GROUP_COLLAPSED_STORAGE_KEY,
    JSON.stringify({ district: false, hazard: false, transit: false, living: false, nimby: false }),
  );
  installFetchMock();
  host = document.createElement('div');
  document.body.append(host);
  root = createRoot(host);
});

afterEach(async () => {
  await act(() => root.unmount());
  host.remove();
  vi.clearAllMocks();
  vi.unstubAllEnvs();
  vi.unstubAllGlobals();
  localStorage.clear();
});

describe('條件找房跨縣市點擊', () => {
  it('臺北市→新北市：點第 1 名不空白、飛往目標並開檢視面板', async () => {
    await mountApp();
    await openFinderTab();
    await limitFinderCities(['臺北市', '新北市']);
    await searchFinder();
    await waitForText('Top 4 推薦地點');

    const rank1 = host.querySelector('button[aria-label^="第 1 名"]');
    expect(rank1?.getAttribute('aria-label')).toContain('新北市板橋區');
    const instancesBefore = instances.length;
    await clickEl(rank1);
    await tick(5);
    // 切換城市後應重建地圖實例
    expect(instances.length).toBeGreaterThan(instancesBefore);
    const loadError = await fireLoadLatest();
    expect(loadError, '新地圖 load 不應拋錯').toBeNull();
    await tick(6);

    // 整頁不可空白：App 仍在、結果清單保留、檢視面板開啟
    expect(host.textContent).toContain('台灣買房環境查詢地圖');
    expect(host.textContent).toContain('Top 4 推薦地點');
    const inspector = host.querySelector('aside[aria-label="檢視面板"]');
    expect(inspector, '檢視面板應開啟').not.toBeNull();
    expect(inspector?.textContent).toContain('新北市板橋區測試路1號');
    expect(latestInstance().flyTo).toHaveBeenCalledWith(
      expect.objectContaining({ center: [121.46, 25.01] }),
    );
  });

  it('新竹市→臺北市：點第 1 名不空白、飛往目標並開檢視面板', async () => {
    await mountApp();
    // 先切到新竹市（TopBar 城市選單）
    const select = host.querySelector<HTMLSelectElement>('select[aria-label="切換城市"]');
    expect(select).not.toBeNull();
    await act(async () => {
      select!.value = 'hsinchucity';
      select!.dispatchEvent(new Event('change', { bubbles: true }));
    });
    await tick(5);
    await fireLoadLatest();
    await tick(3);

    await openFinderTab();
    await limitFinderCities(['新竹市', '臺北市']);
    await searchFinder();
    await waitForText('Top 5 推薦地點');

    const rank1 = host.querySelector('button[aria-label^="第 1 名"]');
    expect(rank1?.getAttribute('aria-label')).toContain('臺北市大安區');
    await clickEl(rank1);
    await tick(5);
    const loadError = await fireLoadLatest();
    expect(loadError, '新地圖 load 不應拋錯').toBeNull();
    await tick(6);

    expect(host.textContent).toContain('台灣買房環境查詢地圖');
    expect(host.textContent).toContain('Top 5 推薦地點');
    const inspector = host.querySelector('aside[aria-label="檢視面板"]');
    expect(inspector, '檢視面板應開啟').not.toBeNull();
    expect(inspector?.textContent).toContain('臺北市大安區測試路1號');
    expect(latestInstance().flyTo).toHaveBeenCalledWith(
      expect.objectContaining({ center: [121.5435, 25.042] }),
    );
  });

  it('同縣市對照：臺北市點第 2 名（同市）不重建地圖、正常開檢視面板', async () => {
    await mountApp();
    await openFinderTab();
    await limitFinderCities(['臺北市', '新北市']);
    await searchFinder();
    await waitForText('Top 4 推薦地點');

    const rank2 = host.querySelector('button[aria-label^="第 2 名"]');
    expect(rank2?.getAttribute('aria-label')).toContain('臺北市大安區');
    const instancesBefore = instances.length;
    await clickEl(rank2);
    await tick(6);

    expect(instances.length).toBe(instancesBefore);
    expect(host.textContent).toContain('台灣買房環境查詢地圖');
    const inspector = host.querySelector('aside[aria-label="檢視面板"]');
    expect(inspector, '檢視面板應開啟').not.toBeNull();
    expect(inspector?.textContent).toContain('臺北市大安區測試路1號');
  });
});

describe('條件找房結果持久化（重新整理後恢復）', () => {
  // 本地建一筆形狀完整的 FinderResultItem（須通過 readSavedFinderState 的驗證）。
  function makeSeedItem(
    id: string,
    rank: number,
    address: string,
    district: string,
    score: number,
    lng: number,
    lat: number,
    cityId = 'taipei',
    cityName = '臺北市',
  ) {
    return {
      building: {
        id,
        cityId,
        cityName,
        district,
        districtSlug: district,
        lng,
        lat,
        address: `${cityName}${district}${address}`,
        unitPrice: 70,
        totalPrice: 2500,
        priceIsSpecial: false,
        score,
        transitPoints: 20,
        mrtDistanceM: 300,
        mrtNearestName: '測試站',
        busDistanceM: 100,
        busNearestName: '測試站牌',
        parkDistanceM: 200,
        hospitalDistanceM: 800,
        clinicDistanceM: 300,
        storeDistanceM: 150,
        nimbyDeduction: 0,
        hasLivability: true,
      },
      rank,
      reason: '測試理由',
      matchedFacilities: [],
      sale591Url: 'https://sale.591.com.tw/?region=1',
      sale591DistrictLevel: true,
      coordinates: `${lng}, ${lat}`,
    };
  }

  function seedSavedState(): void {
    const saved = {
      criteria: {
        cities: ['taipei', 'newtaipei'],
        unitPriceMax: null,
        // 存檔的條件要與目前篩選一致（預設＝不限），否則依新規則會被視為過期而清掉。
        totalPriceMax: null,
        mrtMaxM: null,
        busMaxM: null,
        facilityDistanceM: 500,
        facilities: [],
        excludeNimby: false,
        includeTempleNimby: false,
      },
      outcome: {
        results: [
          makeSeedItem('t1', 1, '錦西街 46 號', '大同區', 82, 121.519, 25.0602),
          makeSeedItem('n1', 2, '信義路 8 巷 9 號', '永和區', 99, 121.515, 25.008, 'newtaipei', '新北市'),
        ],
        stage: 0,
        relaxedDescription: '',
        searchedBuildings: 3,
        searchedCities: 2,
        keelungNotice: null,
        poiWarnings: [],
      },
    };
    window.localStorage.setItem(FINDER_STATE_STORAGE_KEY, JSON.stringify(saved));
  }

  async function remountApp() {
    host = document.createElement('div');
    document.body.append(host);
    root = createRoot(host);
    await mountApp();
  }

  it('舊推薦快取可缺少坪數，但不接受非數字的坪數', () => {
    seedSavedState();
    const saved = readSavedFinderState();
    expect(saved?.outcome.results).toHaveLength(2);
    expect(saved?.outcome.results[0].building.areaPing).toBeUndefined();
    Object.assign(saved!.outcome.results[0].building, { areaPing: '25' });
    window.localStorage.setItem(FINDER_STATE_STORAGE_KEY, JSON.stringify(saved));
    expect(readSavedFinderState()).toBeNull();
  });

  it('重新整理後：預先存好的結果直接顯示，不用重新搜尋', async () => {
    seedSavedState();
    await mountApp();
    await openFinderTab();
    await waitForText('錦西街 46 號');
    expect(host.textContent).toContain('信義路 8 巷 9 號');
    expect(host.textContent).toContain('Top 2 推薦地點');
    expect(host.querySelector('button[aria-label^="第 1 名"]')).not.toBeNull();
  });

  it('搜尋完成寫入 localStorage，重新掛載後結果仍在', async () => {
    await mountApp();
    await openFinderTab();
    await limitFinderCities(['臺北市', '新北市']);
    await searchFinder();
    await waitForText('Top 4 推薦地點');
    await waitForSearchButton();

    const savedRaw = window.localStorage.getItem(FINDER_STATE_STORAGE_KEY);
    expect(savedRaw).not.toBeNull();
    expect(savedRaw).toContain('測試路1號');

    // 模擬重新整理：卸載後重新掛載（localStorage 保留）。
    await act(() => root.unmount());
    host.remove();
    await remountApp();
    await openFinderTab();
    await waitForText('Top 4 推薦地點');
    expect(host.textContent).toContain('臺北市大安區測試路1號');
  });

  it('清除結果後 localStorage 也清除，重新掛載不再出現舊結果', async () => {
    await mountApp();
    await openFinderTab();
    await limitFinderCities(['臺北市', '新北市']);
    await searchFinder();
    await waitForText('Top 4 推薦地點');
    await waitForSearchButton();
    expect(window.localStorage.getItem(FINDER_STATE_STORAGE_KEY)).not.toBeNull();

    const clearBtn = [...host.querySelectorAll<HTMLButtonElement>('button')]
      .find((b) => b.textContent === '清除結果');
    await clickEl(clearBtn);
    await tick(2);
    expect(window.localStorage.getItem(FINDER_STATE_STORAGE_KEY)).toBeNull();

    await act(() => root.unmount());
    host.remove();
    await remountApp();
    await openFinderTab();
    await tick(2);
    expect(host.textContent).not.toContain('測試路1號');
  });

  it('損毀的存檔不讓頁面掛掉，直接視為無存檔', async () => {
    window.localStorage.setItem(FINDER_STATE_STORAGE_KEY, '{不是 json');
    await mountApp();
    await openFinderTab();
    await tick(2);
    expect(host.querySelector('.map-frame')).not.toBeNull();
    expect(host.textContent).not.toContain('錦西街 46 號');
  });
});

describe('條件找房二次搜尋回饋', () => {
  // 2026-12-10 Barry 實測回報：點結果後改條件再按搜尋，感覺沒有重新爬取資料。
  // 瀏覽器重現證實資料有重跑，真正的問題是回饋：快取命中時篩選瞬間完成，
  // 畫面完全沒有載入狀態，且地圖與檢視面板停在舊結果上，看起來像沒反應。
  function setInputValue(input: HTMLInputElement, value: string) {
    const setter = Object.getOwnPropertyDescriptor(window.HTMLInputElement.prototype, 'value')?.set;
    if (setter) setter.call(input, value);
    else input.value = value;
    input.dispatchEvent(new Event('input', { bubbles: true }));
    input.dispatchEvent(new KeyboardEvent('keydown', { key: 'Enter', bubbles: true }));
  }

  async function setTotalPriceMax(value: string) {
    const input = host.querySelector<HTMLInputElement>('input[aria-label="總價上限"]');
    expect(input, '找不到總價上限欄位').not.toBeNull();
    await act(async () => { setInputValue(input!, value); });
    await tick(2);
  }

  // 檢視面板 aside 常駐 DOM；等它的內容出現才算真的開啟（結果清單也有同一地址，不能用全頁文字判斷）。
  async function waitForInspectorText(text: string, timeoutMs = 10000) {
    const start = Date.now();
    while (Date.now() - start < timeoutMs) {
      const inspector = host.querySelector('aside[aria-label="檢視面板"]');
      if (inspector?.textContent?.includes(text)) return;
      await tick(2);
    }
    throw new Error(`逾時等待檢視面板文字：${text}`);
  }

  it('只推薦最近成交符合坪數的棟，改坪數後立刻清除結果和快取', async () => {
    await mountApp();
    await openFinderTab();
    await limitFinderCities(['臺北市']);
    const max = host.querySelector<HTMLInputElement>('input[aria-label="權狀坪數上限"]')!;
    await act(async () => { setInputValue(max, '30'); });
    await searchFinder();
    await waitForText('Top 1 推薦地點');
    await waitForSearchButton();
    expect(readSavedFinderState()?.outcome.results.map((r) => r.building.id)).toEqual(['t3']);
    expect(host.querySelector('button[aria-label^="第 1 名"]')?.getAttribute('aria-label')).toContain('中山區');
    await act(async () => { setInputValue(max, '40'); });
    expect(host.textContent).not.toContain('推薦地點');
    expect(host.querySelector('button[aria-label^="第 1 名"]')).toBeNull();
    expect(window.localStorage.getItem(FINDER_STATE_STORAGE_KEY)).toBeNull();
  });

  it('改條件後上一輪推薦立刻清掉（含地圖編號點），再按一次才出現；快取命中也看得到搜尋中狀態', async () => {
    await mountApp();
    await openFinderTab();
    await limitFinderCities(['臺北市']);
    await searchFinder();
    await waitForText('Top 3 推薦地點');
    await waitForSearchButton();
    expect(host.querySelector('button[aria-label^="第 1 名"]')).not.toBeNull();
    // 第一次搜尋不自動飛往。
    expect(latestInstance().flyTo).not.toHaveBeenCalled();
    expect(host.querySelector('aside[aria-label="檢視面板"]')?.textContent ?? '').not.toContain('測試路');

    // 改條件（總價上限 2000 萬）：舊結果立刻消失，不會自己重算。
    await setTotalPriceMax('2000');
    expect(host.textContent).not.toContain('推薦地點');
    expect(host.querySelector('button[aria-label^="第 1 名"]')).toBeNull();
    expect(window.localStorage.getItem(FINDER_STATE_STORAGE_KEY)).toBeNull();
    await tick(5);
    expect(host.textContent).not.toContain('推薦地點');

    // 自己再按一次：快取命中也看得到搜尋中狀態，結果排除總價 2400 萬的 t1。
    await searchFinder();
    await waitForText('取消搜尋', 5000);
    await waitForText('Top 2 推薦地點');
    const rank1 = host.querySelector('button[aria-label^="第 1 名"]');
    expect(rank1?.getAttribute('aria-label')).toContain('中山區');
    await waitForSearchButton();
    // 重新推薦視同第一次搜尋，不自動飛往也不開檢視面板。
    expect(latestInstance().flyTo).not.toHaveBeenCalled();
    expect(host.querySelector('aside[aria-label="檢視面板"]')?.textContent ?? '').not.toContain('測試路');
  });

  it('搜尋範圍改變也會清掉上一輪推薦；清除全部篩選同樣清掉', async () => {
    await mountApp();
    await openFinderTab();
    await limitFinderCities(['臺北市']);
    await searchFinder();
    await waitForText('Top 3 推薦地點');
    await waitForSearchButton();

    await limitFinderCities(['臺北市', '新北市']);
    await tick(3);
    expect(host.textContent).not.toContain('推薦地點');

    await searchFinder();
    await waitForText('Top 4 推薦地點');
    await waitForSearchButton();
    await setTotalPriceMax('2000');
    await searchFinder();
    await waitForText('推薦地點');
    await waitForSearchButton();
    const clearAll = [...host.querySelectorAll('button')].find((b) => b.textContent === '清除全部篩選');
    expect(clearAll, '找不到清除全部篩選').toBeDefined();
    await clickEl(clearAll);
    await tick(3);
    expect(host.textContent).not.toContain('推薦地點');
  });

  it('二次搜尋空結果不亂飛、不開檢視面板', async () => {
    await mountApp();
    await openFinderTab();
    await limitFinderCities(['臺北市']);
    await searchFinder();
    await waitForText('Top 3 推薦地點');
    await waitForSearchButton();

    await setTotalPriceMax('100');
    await searchFinder();
    await waitForText('條件放寬後仍找不到符合的地點');

    expect(latestInstance().flyTo).not.toHaveBeenCalled();
    expect(host.querySelector('aside[aria-label="檢視面板"]')?.textContent ?? '').not.toContain('測試路');
  });
});

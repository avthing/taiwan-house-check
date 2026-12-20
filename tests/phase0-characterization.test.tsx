// @vitest-environment jsdom
/**
 * Phase 0 行為基線（characterization tests）。
 *
 * 鎖住重構前的非同步行為。任務書第 5 節的歸屬缺陷（Codex 靜態推論）：
 * 換城會清空逐棟快取，但分檔 fetch 完成後仍可直接寫回快取——
 * `ensureDistrictPointsLoaded` 的 `.then` 寫入 `districtPointsCacheRef` 時
 * 沒有城市／release 歸屬檢查；視窗流程的序號檢查只擋住地圖渲染，
 * 擋不住快取寫入；退出位置評分不會遞增 `locationSeqRef`。
 *
 * 預期結果（Phase 0 未修正前）：A 應 FAIL（重現缺陷），其餘應 PASS。
 * Phase 2 修復後：A 改為一般 it 且通過——PricePointsStore 以世代檢查
 * 界定分檔歸屬；B2 的孤兒狀態寫入亦由 closeLocationScore 遞增
 * locationSeqRef 修復（面板行為不變）。
 * - C 圖層載入錯誤後重試：應 PASS（鎖住現有行為）。
 * - D 區均價卡 aria-label 城市前綴：Phase 0 順手修復（DistrictPriceCard.tsx:46
 *   寫死「臺北市」），應 PASS。
 */
import { act } from 'react';
import { createRoot } from 'react-dom/client';
import type { Root } from 'react-dom/client';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { AddressSearch } from '../src/AddressSearch';
import { buildDistrictAriaLabel } from '../src/DistrictPriceCard';
import type { DistrictCardData } from '../src/districtCardConfig';
import { LAYER_GROUP_COLLAPSED_STORAGE_KEY } from '../src/layerGroupCollapsed';
import { TaipeiMap } from '../src/TaipeiMap';
import { resetMapStore } from '../src/store/mapStore';
import { MODE_STORAGE_KEY } from '../src/modePreference';

const map = vi.hoisted(() => ({
  addControl: vi.fn(),
  addSource: vi.fn(),
  addLayer: vi.fn(),
  getLayer: vi.fn(),
  getSource: vi.fn(),
  getCenter: vi.fn(() => ({ lng: 121.53, lat: 25.05 })),
  getZoom: vi.fn(() => 15),
  getBounds: vi.fn(() => ({
    getWest: () => 121.5,
    getSouth: () => 25.03,
    getEast: () => 121.56,
    getNorth: () => 25.07,
  })),
  isSourceLoaded: vi.fn(() => false),
  jumpTo: vi.fn(),
  flyTo: vi.fn(),
  on: vi.fn(),
  moveLayer: vi.fn(),
  queryRenderedFeatures: vi.fn(() => []),
  remove: vi.fn(),
  removeLayer: vi.fn(),
  removeSource: vi.fn(),
  setLayoutProperty: vi.fn(),
  setPaintProperty: vi.fn(),
  setFilter: vi.fn(),
  getCanvas: vi.fn(() => ({ style: {} })),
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

function deferred<T>() {
  let resolve!: (v: T) => void;
  let reject!: (e: unknown) => void;
  const promise = new Promise<T>((res, rej) => {
    resolve = res;
    reject = rej;
  });
  return { promise, resolve, reject };
}

function handlerFor(type: string) {
  const call = [...map.on.mock.calls].reverse().find(([t]) => t === type);
  if (!call) throw new Error(`找不到 ${type} handler`);
  return call[1] as (...args: any[]) => void;
}

async function fireMapLoad() {
  const onLoad = handlerFor('load');
  await act(async () => { onLoad(undefined); });
}

async function fireMoveEnd() {
  const onMoveEnd = handlerFor('moveend');
  await act(async () => { onMoveEnd(); });
}

async function changeCity(host: HTMLDivElement, value: string) {
  const citySelect = host.querySelector<HTMLSelectElement>('select[aria-label="切換城市"]')!;
  await act(async () => {
    const setter = Object.getOwnPropertyDescriptor(window.HTMLSelectElement.prototype, 'value')!.set!;
    setter.call(citySelect, value);
    citySelect.dispatchEvent(new Event('change', { bubbles: true }));
  });
}

function readPricePointsStats(host: HTMLDivElement) {
  const section = host.querySelector<HTMLElement>('[data-price-points-stats]')!;
  return JSON.parse(section.dataset.pricePointsStats!) as {
    loadedShards: number;
    loadedBytes: number;
    matchedBuildings: number;
  };
}

function makeShardFeature(id: string, district: string, lng: number, lat: number, city = '臺北市') {
  return {
    type: 'Feature',
    geometry: { type: 'Point', coordinates: [lng, lat] },
    properties: {
      id,
      address: `${city}${district}測試路${id}號`,
      district,
      count: 1,
      nonSpecialCount: 1,
      avgUnitPriceWan: 80,
      buildingType: '住宅大樓(11層含以上有電梯)',
      buildingCategory: 'highrise',
      totalFloors: 12,
      hasElevator: true,
      builtYearMonth: '09506',
      ageYears: 20,
      ageTier: '20to30',
      latest: { date: '2026-05-01', unitPriceWan: 80, totalPriceWan: 2400 },
      latestAny: { date: '2026-05-01', unitPriceWan: 80, totalPriceWan: 2400, special: false },
      transactions: [{
        date: '2026-05-01', floor: '5', totalFloors: 12,
        buildingType: '住宅大樓(11層含以上有電梯)', buildingCategory: 'highrise',
        hasElevator: true, builtYearMonth: '09506', totalPriceWan: 2400,
        unitPriceWan: 80, areaPing: 30, ageYears: 20, hasParking: false,
        parkingType: null, special: false, tags: [],
      }],
    },
  };
}

function taipeiShardGeoJson() {
  return {
    type: 'FeatureCollection',
    features: [
      makeShardFeature('tp-1', '中山區', 121.52, 25.05),
      makeShardFeature('tp-2', '中山區', 121.53, 25.05),
      makeShardFeature('tp-3', '中山區', 121.54, 25.05),
    ],
  };
}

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

describe('A. 換城後舊城市逐棟分檔晚到', () => {
  // Phase 2 已修復：PricePointsStore 以世代（generation）界定分檔歸屬，
  // 舊城市晚到結果不得寫入。原 it.fails 改回一般 it。
  it('舊分檔晚到不得寫回新視圖的快取（loadedShards 應維持 0）', async () => {
    const taipeiShard = deferred<Response>();
    const fetchMock = vi.fn((input: RequestInfo | URL) => {
      const url = String(input);
      if (url === '/api/layers') {
        return Promise.resolve(Response.json({
          schemaVersion: 1,
          releaseId: 'taipei-20261206',
          layers: [{
            id: 'price-points', title: '逐棟成交', group: 'price',
            status: 'available', reason: null, usageNotice: null,
            coverage: { area: '臺北市', includedCategories: [], excludedCategories: [], notes: null },
            importedAt: '2026-12-09T00:00:00+08:00',
            serviceType: 'static', dataUrl: '/data/taipei-20261206/price-points/index.json', sources: [],
          }],
        }));
      }
      if (url === '/data/taipei-20261206/price-points/index.json') {
        return Promise.resolve(Response.json({
          version: '1', period: '2025Q4-2026Q3', totalBuildings: 3, totalTransactions: 3,
          maxTransactionsPerBuilding: 1, specialKeywords: [],
          districts: [{
            district: '中山區', slug: 'zhongshan',
            dataUrl: '/data/taipei-20261206/price-points/zhongshan.geojson',
            buildingCount: 3, transactionCount: 3, bbox: [121.5, 25.03, 121.56, 25.07],
          }],
        }));
      }
      if (url === '/data/taipei-20261206/price-points/zhongshan.geojson') {
        return taipeiShard.promise;
      }
      if (url === '/api/layers?city=taichung') {
        return Promise.resolve(Response.json({
          schemaVersion: 1,
          releaseId: 'taichung-20261206',
          layers: [{
            id: 'price-points', title: '逐棟成交', group: 'price',
            status: 'available', reason: null, usageNotice: null,
            coverage: { area: '臺中市', includedCategories: [], excludedCategories: [], notes: null },
            importedAt: '2026-12-09T00:00:00+08:00',
            serviceType: 'static', dataUrl: '/data/taichung-20261206/price-points/index.json', sources: [],
          }],
        }));
      }
      if (url === '/data/taichung-20261206/price-points/index.json') {
        return Promise.resolve(Response.json({
          version: '1', period: '2025Q4-2026Q3', totalBuildings: 0, totalTransactions: 0,
          maxTransactionsPerBuilding: 0, specialKeywords: [],
          districts: [{
            district: '西區', slug: 'xiqu',
            dataUrl: '/data/taichung-20261206/price-points/xiqu.geojson',
            buildingCount: 0, transactionCount: 0, bbox: [120.65, 24.12, 120.7, 24.17],
          }],
        }));
      }
      return Promise.resolve(new Response(null, { status: 404 }));
    });
    vi.stubGlobal('fetch', fetchMock);

    await act(async () => { root.render(<TaipeiMap />); });
    await fireMapLoad();
    // 等臺北 index 載入、視窗同步啟動臺北分檔抓取（deferred，尚未回應）。
    await vi.waitFor(() => {
      expect(fetchMock).toHaveBeenCalledWith('/data/taipei-20261206/price-points/zhongshan.geojson');
    });
    await act(async () => {});

    // 切到臺中：manifest effect 會清空逐棟快取。注意：抽屜預設開啟在行政區
    // 分頁時，index 載入後會觸發 ensureAllDistrictsLoaded，臺中西區分檔
    // 會被抓取（本測試的 router 對它回 404，故不寫入快取）。
    await changeCity(host, 'taichung');
    await vi.waitFor(() => {
      expect(fetchMock).toHaveBeenCalledWith(
        '/data/taichung-20261206/price-points/index.json',
        expect.anything(),
      );
    });
    await act(async () => {});
    expect(readPricePointsStats(host).loadedShards).toBe(0);

    // 舊城市（臺北）的分檔此時才晚到。
    await act(async () => {
      taipeiShard.resolve(Response.json(taipeiShardGeoJson()));
    });
    await act(async () => {});
    // 再觸發一次臺中視窗同步：統計應仍以臺中快取為準。
    await fireMoveEnd();

    expect(readPricePointsStats(host).loadedShards).toBe(0);
  });

  // Phase 2 已修復：同上，世代檢查＋pending 只刪自己的那一筆。
  it('同名 slug 的舊分檔晚到不得蓋掉新市同名區的分檔', async () => {
    const taichungShard = deferred<Response>();
    const fetchMock = vi.fn((input: RequestInfo | URL) => {
      const url = String(input);
      if (url === '/api/layers') {
        return Promise.resolve(Response.json({
          schemaVersion: 1,
          releaseId: 'taipei-20261206',
          layers: [{
            id: 'price-points', title: '逐棟成交', group: 'price',
            status: 'available', reason: null, usageNotice: null,
            coverage: { area: '臺北市', includedCategories: [], excludedCategories: [], notes: null },
            importedAt: '2026-12-09T00:00:00+08:00',
            serviceType: 'static', dataUrl: '/data/taipei-20261206/price-points/index.json', sources: [],
          }],
        }));
      }
      if (url === '/data/taipei-20261206/price-points/index.json') {
        return Promise.resolve(Response.json({
          version: '1', period: '2025Q4-2026Q3', totalBuildings: 0, totalTransactions: 0,
          maxTransactionsPerBuilding: 0, specialKeywords: [],
          districts: [{
            district: '中山區', slug: 'zhongshan',
            dataUrl: '/data/taipei-20261206/price-points/zhongshan.geojson',
            buildingCount: 0, transactionCount: 0, bbox: [121.5, 25.03, 121.56, 25.07],
          }],
        }));
      }
      if (url === '/api/layers?city=taichung') {
        return Promise.resolve(Response.json({
          schemaVersion: 1,
          releaseId: 'taichung-20261206',
          layers: [{
            id: 'price-points', title: '逐棟成交', group: 'price',
            status: 'available', reason: null, usageNotice: null,
            coverage: { area: '臺中市', includedCategories: [], excludedCategories: [], notes: null },
            importedAt: '2026-12-09T00:00:00+08:00',
            serviceType: 'static', dataUrl: '/data/taichung-20261206/price-points/index.json', sources: [],
          }],
        }));
      }
      if (url === '/data/taichung-20261206/price-points/index.json') {
        return Promise.resolve(Response.json({
          version: '1', period: '2025Q4-2026Q3', totalBuildings: 2, totalTransactions: 2,
          maxTransactionsPerBuilding: 1, specialKeywords: [],
          districts: [{
            district: '東區', slug: 'dongqu',
            dataUrl: '/data/taichung-20261206/price-points/dongqu.geojson',
            buildingCount: 2, transactionCount: 2, bbox: [120.68, 24.13, 120.72, 24.16],
          }],
        }));
      }
      if (url === '/data/taichung-20261206/price-points/dongqu.geojson') {
        return taichungShard.promise;
      }
      if (url === '/api/layers?city=tainan') {
        return Promise.resolve(Response.json({
          schemaVersion: 1,
          releaseId: 'tainan-20261206',
          layers: [{
            id: 'price-points', title: '逐棟成交', group: 'price',
            status: 'available', reason: null, usageNotice: null,
            coverage: { area: '臺南市', includedCategories: [], excludedCategories: [], notes: null },
            importedAt: '2026-12-09T00:00:00+08:00',
            serviceType: 'static', dataUrl: '/data/tainan-20261206/price-points/index.json', sources: [],
          }],
        }));
      }
      if (url === '/data/tainan-20261206/price-points/index.json') {
        return Promise.resolve(Response.json({
          version: '1', period: '2025Q4-2026Q3', totalBuildings: 0, totalTransactions: 0,
          maxTransactionsPerBuilding: 0, specialKeywords: [],
          districts: [{
            district: '東區', slug: 'dongqu',
            dataUrl: '/data/tainan-20261206/price-points/dongqu.geojson',
            buildingCount: 0, transactionCount: 0, bbox: [120.21, 22.98, 120.25, 23.01],
          }],
        }));
      }
      return Promise.resolve(new Response(null, { status: 404 }));
    });
    vi.stubGlobal('fetch', fetchMock);

    await act(async () => { root.render(<TaipeiMap />); });
    await fireMapLoad();
    // 先切到臺中，讓臺中東區分檔開始抓取（deferred）。
    await changeCity(host, 'taichung');
    await vi.waitFor(() => {
      expect(fetchMock).toHaveBeenCalledWith('/data/taichung-20261206/price-points/dongqu.geojson');
    });
    await act(async () => {});

    // 再切到臺南（同名 dongqu 區），此時臺南東區分檔為 404、快取應為空。
    await changeCity(host, 'tainan');
    await vi.waitFor(() => {
      expect(fetchMock).toHaveBeenCalledWith(
        '/data/tainan-20261206/price-points/index.json',
        expect.anything(),
      );
    });
    await act(async () => {});
    expect(readPricePointsStats(host).loadedShards).toBe(0);

    // 臺中東區分檔此時才晚到：不得寫回臺南視圖的快取。
    await act(async () => {
      taichungShard.resolve(Response.json({
        type: 'FeatureCollection',
        features: [
          makeShardFeature('tc-1', '東區', 120.7, 24.14, '臺中市'),
          makeShardFeature('tc-2', '東區', 120.71, 24.15, '臺中市'),
        ],
      }));
    });
    await act(async () => {});
    await fireMoveEnd();

    expect(readPricePointsStats(host).loadedShards).toBe(0);
  });
});

describe('D. 區均價卡 aria-label 城市前綴（Phase 0 順手修復）', () => {
  function sampleCard(cityName?: string): DistrictCardData {
    return {
      district: '中區',
      ...(cityName ? { cityName } : {}),
      avgPricePerPing: 500000,
      avgPriceWanPerPing: 50,
      sampleCount: 120,
      lowSample: false,
      priorAvgPricePerPing: 480000,
      priorAvgPriceWanPerPing: 48,
      priorSampleCount: 110,
      yoyChangePct: 4.2,
      period: '2025Q4-2026Q3',
      priorPeriod: '2024Q4-2025Q3',
      unit: '萬元／坪',
      labelLng: 120.68,
      labelLat: 24.14,
      bbox: [120.66, 24.12, 120.7, 24.16],
    };
  }

  it('有 cityName 時用該城市，不再寫死臺北市', () => {
    const aria = buildDistrictAriaLabel(sampleCard('臺中市'));
    expect(aria).toContain('臺中市中區');
    expect(aria).not.toContain('臺北市');
  });

  it('未提供 cityName 時只顯示區名（2026-12-11 移除臺北限定回退前綴）', () => {
    const aria = buildDistrictAriaLabel(sampleCard());
    expect(aria.startsWith('中區，')).toBe(true);
    expect(aria).not.toContain('臺北市');
  });
});

describe('B1. 地址搜尋連續查詢', () => {
  it('前一查詢的分檔晚到時，候選清單只顯示最新查詢的結果', async () => {
    vi.useFakeTimers();
    const firstShard = deferred<Response>();
    const roads = {
      roads: [
        { id: 'r1', k: '五權路', r: '五權路', d: '北區', s: 's1', lng: 120.67, lat: 24.14 },
        { id: 'r2', k: '中山路', r: '中山路', d: '中區', s: 's2', lng: 120.68, lat: 24.13 },
      ],
    };
    const fetchMock = vi.fn((input: RequestInfo | URL) => {
      const url = String(input);
      if (url.endsWith('/roads.json')) return Promise.resolve(Response.json(roads));
      if (url.endsWith('/shards/s1.json')) return firstShard.promise;
      if (url.endsWith('/shards/s2.json')) {
        return Promise.resolve(Response.json({
          r2: [['2號', 120.68, 24.13]],
        }));
      }
      return Promise.resolve(new Response(null, { status: 404 }));
    });
    vi.stubGlobal('fetch', fetchMock);

    let selected: unknown = null;
    await act(async () => {
      root.render(
        <AddressSearch
          roadsIndexUrl="/data/taichung-20261206/search/roads.json"
          cityName="臺中市"
          onSelectCandidate={(c) => { selected = c; }}
        />,
      );
    });
    await act(async () => {});

    const input = host.querySelector<HTMLInputElement>('input[aria-label^="搜尋"]')! // Phase 4：AddressSearch 改 CSS Module，以 aria-label 查詢;
    // 第一查詢：五權路 1 號（觸發 s1 分檔載入，deferred）。
    await act(async () => {
      const setter = Object.getOwnPropertyDescriptor(window.HTMLInputElement.prototype, 'value')!.set!;
      setter.call(input, '五權路1號');
      input.dispatchEvent(new Event('input', { bubbles: true }));
    });
    await act(async () => { vi.advanceTimersByTime(200); });
    expect(fetchMock).toHaveBeenCalledWith('/data/taichung-20261206/search/shards/s1.json');

    // 還沒等 s1 回來就改查中山路 2 號。
    await act(async () => {
      const setter = Object.getOwnPropertyDescriptor(window.HTMLInputElement.prototype, 'value')!.set!;
      setter.call(input, '中山路2號');
      input.dispatchEvent(new Event('input', { bubbles: true }));
    });
    await act(async () => { vi.advanceTimersByTime(200); });
    expect(fetchMock).toHaveBeenCalledWith('/data/taichung-20261206/search/shards/s2.json');

    // s1 此時才晚到：候選清單不得被五權路污染。
    await act(async () => {
      firstShard.resolve(Response.json({ r1: [['1號', 120.67, 24.14]] }));
    });
    await act(async () => {});

    // Phase 4：AddressSearch 改 CSS Module，以 role="option" 查詢候選文字
    const labels = [...host.querySelectorAll('[role="option"]')].map((el) => el.textContent);
    expect(labels.length).toBeGreaterThan(0);
    expect(labels.join(' ')).toContain('中山路');
    expect(labels.join(' ')).not.toContain('五權路');
    expect(selected).toBeNull();
    vi.useRealTimers();
  });
});

describe('B2. 退出位置評分後舊結果返回', () => {
  it('退出後即使舊的評分計算晚到完成，位置評分面板也不再出現', async () => {
    const boundary = deferred<Response>();
    const fetchMock = vi.fn((input: RequestInfo | URL) => {
      const url = String(input);
      if (url === '/api/layers') {
        return Promise.resolve(Response.json({
          schemaVersion: 1,
          releaseId: 'taipei-20261206',
          layers: [{
            id: 'district-boundary', title: '行政區界', group: 'boundary',
            status: 'available', reason: null, usageNotice: null,
            coverage: { area: '臺北市', includedCategories: [], excludedCategories: [], notes: null },
            importedAt: '2026-12-09T00:00:00+08:00',
            serviceType: 'static', dataUrl: '/data/taipei-20261206/district-boundary.geojson', sources: [],
          }],
        }));
      }
      if (url === '/data/taipei-20261206/district-boundary.geojson') {
        return boundary.promise;
      }
      return Promise.resolve(new Response(null, { status: 404 }));
    });
    vi.stubGlobal('fetch', fetchMock);

    await act(async () => { root.render(<TaipeiMap />); });
    await fireMapLoad();
    await act(async () => {});

    // 啟用位置評分模式並點地圖（deferred 的行政區界尚未回應）。
    const locBtn = host.querySelector<HTMLButtonElement>('.location-score-btn')!;
    await act(async () => { locBtn.click(); });
    const onClick = handlerFor('click');
    await act(async () => { onClick({ lngLat: { lng: 121.53, lat: 25.05 } }); });
    await act(async () => {});
    expect(host.querySelector('[data-location-score-panel]')).toBeTruthy();

    // 退出位置評分。
    const closeBtn = host.querySelector<HTMLButtonElement>('[aria-label="關閉位置評分"]')!;
    await act(async () => { closeBtn.click(); });
    expect(host.querySelector('[data-location-score-panel]')).toBeNull();

    // 舊的評分計算此時才晚到完成。
    await act(async () => {
      boundary.resolve(Response.json({
        type: 'FeatureCollection',
        features: [{
          type: 'Feature',
          geometry: { type: 'Polygon', coordinates: [[[121.4, 24.9], [121.6, 24.9], [121.6, 25.1], [121.4, 25.1], [121.4, 24.9]]] },
          properties: { district: '大安區' },
        }],
      }));
    });
    await act(async () => {});

    // 面板不得重新出現。Phase 2 已修復底層孤兒寫入：closeLocationScore
    // 會遞增 locationSeqRef，晚到的計算回來時被判定過期、不得再寫入
    // locationScore／locationStatus。
    expect(host.querySelector('[data-location-score-panel]')).toBeNull();
  });
});

describe('C. 圖層載入錯誤後重試', () => {
  it('POI 圖層 error 後按重試會重新加入 source、錯誤狀態清除', async () => {
    const fetchMock = vi.fn((input: RequestInfo | URL) => {
      const url = String(input);
      if (url === '/api/layers') {
        return Promise.resolve(Response.json({
          schemaVersion: 1,
          releaseId: 'taipei-20261206',
          layers: [{
            id: 'poi-medical', title: '醫療', group: 'living',
            status: 'available', reason: null, usageNotice: null,
            coverage: { area: '臺北市', includedCategories: [], excludedCategories: [], notes: null },
            importedAt: '2026-12-09T00:00:00+08:00',
            serviceType: 'static', dataUrl: '/data/taipei-20261206/poi/medical.geojson', sources: [],
          }],
        }));
      }
      return Promise.resolve(new Response(null, { status: 404 }));
    });
    vi.stubGlobal('fetch', fetchMock);

    await act(async () => { root.render(<TaipeiMap />); });
    await fireMapLoad();
    await act(async () => {});

    // Phase 4：圖層在工作區「全部圖層」分頁，先切換分頁再勾醫療與生活區段第一個圖層
    const layersTab = [...host.querySelectorAll<HTMLButtonElement>('button[role="tab"]')].find((b) => b.textContent === '全部圖層')!;
    await act(async () => { layersTab.click(); });
    const checkbox = host.querySelector<HTMLInputElement>('section[aria-label="醫療與生活"] input[type="checkbox"]')!;
    await act(async () => { checkbox.click(); });

    expect(map.addSource).toHaveBeenCalledWith(
      'src-poi-medical',
      expect.objectContaining({ type: 'geojson' }),
    );

    // MapLibre 回報該 source 載入失敗。
    const onError = handlerFor('error');
    await act(async () => { onError({ sourceId: 'src-poi-medical' }); });
    expect(host.querySelector('#layer-drawer [role="alert"]')?.textContent).toContain('載入失敗'); // Phase 4：改 CSS Module，以 role 查詢
    const retryBtn = [...host.querySelectorAll<HTMLButtonElement>('button')].find((b) => b.textContent === '重試'); // Phase 4：改 CSS Module，以文字查詢
    expect(retryBtn).toBeTruthy();

    // 按重試：source 應重新加入、錯誤狀態清除。
    const addSourceCallsBefore = map.addSource.mock.calls.filter(
      ([id]) => id === 'src-poi-medical',
    ).length;
    await act(async () => { retryBtn!.click(); });
    const addSourceCallsAfter = map.addSource.mock.calls.filter(
      ([id]) => id === 'src-poi-medical',
    ).length;
    expect(addSourceCallsAfter).toBeGreaterThan(addSourceCallsBefore);
    expect(host.querySelector('#layer-drawer [role="alert"]')).toBeNull();
  });
});

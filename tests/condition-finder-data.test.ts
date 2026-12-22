import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import {
  clearFinderCaches,
  loadFinderCityBuildings,
  loadFinderPoiIndex,
  runFinderSearch,
} from '../src/conditionFinderData';
import { createDefaultFinderCriteria } from '../src/conditionFinder';
import type { FinderCriteria } from '../src/conditionFinder';
import type { LivabilityMeasurements } from '../src/livabilityScore';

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

function makeFeature(id: string, district: string, lng: number, lat: number, unitPrice: number, score: number, mrtDistanceM: number | null = (score >= 80 ? 100 : score >= 75 ? 500 : 900)) {
  return {
    type: 'Feature',
    properties: {
      id,
      address: `臺北市${district}測試路1號`,
      district,
      count: 2,
      nonSpecialCount: 2,
      avgUnitPriceWan: unitPrice,
      buildingType: '住宅大樓',
      buildingCategory: 'highrise',
      totalFloors: 12,
      hasElevator: true,
      builtYearMonth: '11001' as string | null,
      ageYears: 5 as number | null,
      ageTier: 'under10',
      latest: { date: '2026-01-19', unitPriceWan: unitPrice, totalPriceWan: unitPrice * 30 },
      livability: {
        score,
        scoreWithTemple: score,
        items: [{ key: 'transit', points: 90 }],
        measurements: makeMeasurements({ transit: {
          mrtNearestName: '捷運站', mrtDistanceM, busNearestName: '公車站', busDistanceM: 150, busBonus: 5,
        } }),
        weights: { transit: 30, living: 25, medical: 15, park: 10 },
      },
      transactions: [],
    },
    geometry: { type: 'Point', coordinates: [lng, lat] },
  };
}

function manifestFor(cityId: string, withPricePoints: boolean) {
  const layers: Record<string, unknown>[] = [];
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

let fetchCalls: string[] = [];

function installFetchMock(transform = (feature: ReturnType<typeof makeFeature>) => feature) {
  fetchCalls = [];
  vi.stubGlobal('fetch', vi.fn(async (input: string) => {
    const url = String(input);
    fetchCalls.push(url);
    const ok = (data: unknown) => ({
      ok: true,
      status: 200,
      text: async () => JSON.stringify(data),
      json: async () => data,
    });
    if (url.includes('/api/layers?city=keelung') || url.endsWith('/api/layers?city=keelung')) {
      return ok(manifestFor('keelung', false));
    }
    if (url.includes('/api/layers?city=newtaipei')) return ok(manifestFor('newtaipei', true));
    if (url.includes('/api/layers')) return ok(manifestFor('taipei', true));
    if (url.includes('newtaipei-x/price-points/index.json')) {
      return ok(indexFor('newtaipei', [{ district: '板橋區', slug: 'banqiao', buildingCount: 1 }]));
    }
    if (url.includes('price-points/index.json')) {
      return ok(indexFor('taipei', [
        { district: '大安區', slug: 'daan', buildingCount: 2 },
        { district: '中山區', slug: 'zhongshan', buildingCount: 1 },
      ]));
    }
    if (url.includes('taipei-x/price-points/daan.geojson')) {
      return ok(shardFor([
        makeFeature('t1', '大安區', 121.5435, 25.042, 80, 82),
        makeFeature('t2', '大安區', 121.55, 25.045, 55, 70),
      ].map(transform)));
    }
    if (url.includes('taipei-x/price-points/zhongshan.geojson')) {
      return ok(shardFor([transform(makeFeature('t3', '中山區', 121.52, 25.06, 65, 78))]));
    }
    if (url.includes('newtaipei-x/price-points/banqiao.geojson')) {
      return ok(shardFor([makeFeature('n1', '板橋區', 121.46, 25.01, 45, 68, null)]));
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

beforeEach(() => {
  clearFinderCaches();
  installFetchMock();
});

afterEach(() => {
  vi.unstubAllGlobals();
});

describe('loadFinderCityBuildings', () => {
  it('坪數依日期、總價、單價對回 latest，缺 latest 才取 latestAny，對不到回傳 null', async () => {
    installFetchMock((feature) => {
      const { id, latest } = feature.properties;
      const latestAny = { ...latest, date: '2026-02-01', special: true };
      Object.assign(feature.properties, {
        latest: id === 't2' ? null : latest,
        latestAny,
        transactions: [
          { ...latestAny, areaPing: 42 },
          { ...latest, totalPriceWan: 1, areaPing: 5 },
          { ...latest, unitPriceWan: 1, areaPing: 8 },
          ...(id === 't1' ? [{ ...latest, areaPing: 23.5 }] : []),
        ],
      });
      return feature;
    });
    const { buildings } = await loadFinderCityBuildings('taipei', false, new AbortController().signal);
    expect(Object.fromEntries(buildings.map((b) => [b.id, b.areaPing]))).toEqual({ t1: 23.5, t2: 42, t3: null });
    const criteria = { ...createDefaultFinderCriteria(), cities: ['taipei'], areaMin: 43, totalPriceMax: 3000 };
    const empty = await runFinderSearch(criteria, { onProgress: () => {} }, new AbortController().signal);
    expect(empty.results).toEqual([]);
  });

  it('載入全部分檔並投影為輕量紀錄', async () => {
    const { status, buildings } = await loadFinderCityBuildings('taipei', false, new AbortController().signal);
    expect(status).toBe('ok');
    expect(buildings).toHaveLength(3);
    expect(buildings.map((b) => b.id).sort()).toEqual(['t1', 't2', 't3']);
    expect(buildings.find((b) => b.id === 't1')?.score).toBeGreaterThan(buildings.find((b) => b.id === 't2')?.score ?? 0);
    expect(buildings.find((b) => b.id === 't1')?.districtSlug).toBe('daan');
  });

  it('無逐棟圖層的城市回傳 no-data', async () => {
    const { status, buildings } = await loadFinderCityBuildings('keelung', false, new AbortController().signal);
    expect(status).toBe('no-data');
    expect(buildings).toHaveLength(0);
  });

  it('第二次搜尋走快取，不再發 fetch', async () => {
    await loadFinderCityBuildings('taipei', false, new AbortController().signal);
    const callsAfterFirst = fetchCalls.length;
    await loadFinderCityBuildings('taipei', false, new AbortController().signal);
    expect(fetchCalls.length).toBe(callsAfterFirst);
  });

  it('分檔進度回報逐區累計', async () => {
    const seen: { d: number; total: number; b: number }[] = [];
    await loadFinderCityBuildings('taipei', false, new AbortController().signal, (d, total, b) => {
      seen.push({ d, total, b });
    });
    expect(seen.length).toBe(2);
    expect(seen[seen.length - 1]).toEqual({ d: 2, total: 2, b: 3 });
  });
});

describe('loadFinderPoiIndex', () => {
  it('同一圖層依 subcategory 過濾：市場與超商分開建索引', async () => {
    const market = await loadFinderPoiIndex('taipei', 'market', new AbortController().signal);
    const store = await loadFinderPoiIndex('taipei', 'store', new AbortController().signal);
    expect(market?.nearestDistanceM([121.5435, 25.042], 500)).not.toBeNull();
    expect(store?.nearestDistanceM([121.5435, 25.042], 500)).not.toBeNull();
    // 市場點在 121.544（約 60m），超商點在建物正下方（0m）；反向驗證：離市場點 2km 處，市場索引應無結果
    expect(market?.nearestDistanceM([121.52, 25.06], 500)).toBeNull();
    expect(store?.nearestDistanceM([121.52, 25.06], 500)).toBeNull();
  });

  it('學校索引以「學校」子類別為準', async () => {
    const school = await loadFinderPoiIndex('taipei', 'school', new AbortController().signal);
    expect(school?.nearestDistanceM([121.5435, 25.042], 500)).not.toBeNull();
  });
});

describe('runFinderSearch', () => {
  it('讀取逐棟屋齡與完工年月，排除且計入缺資料建物，放寬時仍保留屋齡條件', async () => {
    installFetchMock((feature) => {
      if (feature.properties.id === 't2') feature.properties.builtYearMonth = null;
      if (feature.properties.id === 't3') feature.properties.ageYears = null;
      return feature;
    });
    const criteria = { ...createDefaultFinderCriteria(), cities: ['taipei'], ageMax: 5, post921: true, newSeismic: true };
    const callbacks = { onProgress: () => {} };
    const signal = new AbortController().signal;
    const outcome = await runFinderSearch(criteria, callbacks, signal);
    expect(outcome.results.map(({ building }) => [building.id, building.ageYears])).toEqual([['t1', 5], ['t3', 5]]);
    expect(outcome.excludedUnknownAgeCount).toBe(1);
    const empty = await runFinderSearch({ ...criteria, ageMax: 0, totalPriceMax: 2000 }, callbacks, signal);
    expect(empty.results).toEqual([]);
    expect(empty.stage).toBe(-1);
    expect(empty.excludedUnknownAgeCount).toBe(1);
  });

  it('跨市搜尋：台北＋新北合併排序，Top 10 依總分', async () => {
    const criteria = { ...createDefaultFinderCriteria(), cities: ['taipei', 'newtaipei'] };
    const progressCalls: number[] = [];
    const outcome = await runFinderSearch(criteria, {
      onProgress: () => {
        progressCalls.push(1);
      },
    }, new AbortController().signal);
    expect(outcome.stage).toBe(0);
    expect(outcome.searchedBuildings).toBe(4);
    expect(outcome.searchedCities).toBe(2);
    expect(outcome.results.map((r) => r.building.id)).toEqual(['t1', 't3', 't2', 'n1']);
    expect(outcome.results[0].reason).toContain('全國'); // 跨市排序全國分數
    expect(outcome.results[0].sale591Url).toBe('https://sale.591.com.tw/?region=1&section=5');
    expect(outcome.results[3].sale591Url).toBe('https://sale.591.com.tw/?region=3');
    expect(progressCalls.length).toBeGreaterThan(0);
  });

  it('勾選基隆時跳過並提示，不假裝有結果', async () => {
    const criteria = { ...createDefaultFinderCriteria(), cities: ['taipei', 'keelung'] };
    const outcome = await runFinderSearch(criteria, { onProgress: () => {} }, new AbortController().signal);
    expect(outcome.keelungNotice).toContain('基隆市目前無逐棟成交資料');
    expect(outcome.searchedCities).toBe(1);
    expect(outcome.results.every((r) => r.building.cityId !== 'keelung')).toBe(true);
  });

  it('條件太嚴時放寬：捷運 50m 無結果，放寬後有結果', async () => {
    const criteria = {
      ...createDefaultFinderCriteria(),
      cities: ['taipei'],
      mrtMaxM: 50,
    };
    const outcome = await runFinderSearch(criteria, { onProgress: () => {} }, new AbortController().signal);
    // 無設施條件時設施放寬階不適用，交通放寬為第 1 階
    expect(outcome.stage).toBe(1);
    expect(outcome.relaxedDescription).toContain('捷運距離放寬');
    expect(outcome.results.length).toBeGreaterThan(0);
  });

  it('POI 設施條件：學校在 500m 內才命中', async () => {
    const criteria: FinderCriteria = {
      ...createDefaultFinderCriteria(),
      cities: ['taipei'],
      facilities: ['school'],
    };
    const outcome = await runFinderSearch(criteria, { onProgress: () => {} }, new AbortController().signal);
    // 學校點在 (121.544, 25.0425)：t1 約 60m 命中；t2 (121.55, 25.045) 約 670m、
    // t3 (121.52, 25.06) 約 2.5km，皆不命中
    expect(outcome.results.map((r) => r.building.id).sort()).toEqual(['t1']);
  });
});

describe('暫時性失敗與不完整結果（#78）', () => {
  const signal = () => new AbortController().signal;
  const search = () => runFinderSearch(
    { ...createDefaultFinderCriteria(), cities: ['taipei'] },
    { onProgress: () => {} },
    signal(),
  );

  /** 第一次請求到符合 pattern 的網址時回 503，之後恢復正常。 */
  function failOnce(pattern: string) {
    const real = fetch;
    let failed = false;
    vi.stubGlobal('fetch', vi.fn(async (input: string, init?: RequestInit): Promise<unknown> => {
      if (!failed && String(input).includes(pattern)) {
        failed = true;
        return { ok: false, status: 503, text: async () => '', json: async () => null };
      }
      return real(input, init);
    }));
  }

  it('圖層清單 503 視為載入失敗而非無資料，重試會重新請求', async () => {
    failOnce('/api/layers');
    expect((await loadFinderCityBuildings('taipei', false, signal())).status).toBe('error');
    expect((await loadFinderCityBuildings('taipei', false, signal())).status).toBe('ok');
  });

  it('設施資料 503 後重試會重新請求', async () => {
    failOnce('poi/schools.geojson');
    expect(await loadFinderPoiIndex('taipei', 'school', signal())).toBeNull();
    expect(await loadFinderPoiIndex('taipei', 'school', signal())).not.toBeNull();
  });

  it('單一行政區 503 時提示不完整，重試後納入該區', async () => {
    failOnce('price-points/zhongshan.geojson');
    const first = await search();
    expect(first.searchedBuildings).toBe(2);
    expect(first.incompleteWarnings).toEqual(['臺北市中山區資料載入失敗，結果不完整，請再搜尋一次。']);
    const second = await search();
    expect(second.searchedBuildings).toBe(3);
    expect(second.incompleteWarnings).toEqual([]);
  });

  it('整市載入失敗時在結果中提示', async () => {
    failOnce('price-points/index.json');
    expect((await search()).incompleteWarnings).toEqual(['臺北市資料載入失敗，本次搜尋未納入，請再搜尋一次。']);
  });
});

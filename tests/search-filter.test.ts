import { describe, expect, it } from 'vitest';
import type { BuildingPointFeature } from '../src/buildingPointsTypes';
import {
  applyBuildingSearchFilter,
  createDefaultSearchFilter,
  displayedBuildingScore,
  isPost921Built,
  isSearchFilterActive,
  loadSearchFilterFromStorage,
  mergeLegacyPriceFilter,
  saveSearchFilterToStorage,
  validateSearchFilter,
} from '../src/searchFilter';
import { ALL_BUILDING_CATEGORIES, PRICE_FILTER_STORAGE_KEY } from '../src/priceFilter';
import type { BuildingSearchFilterState } from '../src/searchFilter';

function makeFeature(overrides: {
  id: string;
  unitPrice?: number;
  totalPrice?: number;
  score?: number;
  scoreWithTemple?: number;
  builtYearMonth?: string | null;
  hasManagementOrg?: boolean | null;
  txs?: Array<{ unit: number; total: number }>;
}): BuildingPointFeature {
  const txs = overrides.txs ?? [{ unit: overrides.unitPrice ?? 50, total: overrides.totalPrice ?? 1500 }];
  return {
    type: 'Feature',
    geometry: { type: 'Point', coordinates: [121.5, 25.05] },
    properties: {
      id: overrides.id,
      address: '測試路1號',
      district: '測試區',
      count: txs.length,
      nonSpecialCount: txs.length,
      avgUnitPriceWan: txs[0].unit,
      buildingType: '住宅大樓',
      buildingCategory: 'highrise',
      totalFloors: 12,
      hasElevator: true,
      hasManagementOrg: overrides.hasManagementOrg === undefined ? null : overrides.hasManagementOrg,
      builtYearMonth: overrides.builtYearMonth === undefined ? '10503' : overrides.builtYearMonth,
      ageYears: 10,
      ageTier: '10to20',
      latest: { date: '2026-01-01', unitPriceWan: txs[0].unit, totalPriceWan: txs[0].total },
      livability: overrides.score === undefined
        ? undefined
        : {
          score: overrides.score,
          ...(overrides.scoreWithTemple !== undefined ? { scoreWithTemple: overrides.scoreWithTemple } : {}),
          items: [],
          measurements: {} as never,
          weights: { transit: 30, living: 25, medical: 15, park: 10 },
        },
      transactions: txs.map((t, i) => ({
        date: `2026-0${i + 1}-01`,
        floor: '5樓',
        totalFloors: 12,
        buildingType: '住宅大樓',
        buildingCategory: 'highrise' as const,
        hasElevator: true,
        builtYearMonth: '10503',
        totalPriceWan: t.total,
        unitPriceWan: t.unit,
        areaPing: 30,
        ageYears: 10,
        hasParking: false,
        parkingType: null,
        special: false,
      })),
    },
  };
}

const NO_TEMPLE = { includeTempleNimby: false };

describe('搜尋與篩選面板篩選邏輯', () => {
  it('預設狀態未啟用，套用後全數通過且筆數不變', () => {
    const features = [makeFeature({ id: 'a' }), makeFeature({ id: 'b' })];
    const filter = createDefaultSearchFilter();
    expect(isSearchFilterActive(filter)).toBe(false);
    const res = applyBuildingSearchFilter(features, filter, NO_TEMPLE);
    expect(res.matchedBuildingCount).toBe(2);
    expect(res.matchedTransactionCount).toBe(2);
  });

  it('單價與總價上下限同時生效（AND，交易層級）', () => {
    const features = [
      makeFeature({ id: 'both-ok', txs: [{ unit: 60, total: 1800 }] }),
      makeFeature({ id: 'unit-too-high', txs: [{ unit: 90, total: 1800 }] }),
      makeFeature({ id: 'total-too-high', txs: [{ unit: 60, total: 3200 }] }),
      makeFeature({ id: 'second-tx-ok', txs: [{ unit: 95, total: 4000 }, { unit: 55, total: 1600 }] }),
    ];
    const filter: BuildingSearchFilterState = {
      ...createDefaultSearchFilter(),
      unitMax: 70,
      totalMax: 2000,
    };
    const res = applyBuildingSearchFilter(features, filter, NO_TEMPLE);
    expect(res.filteredFeatures.map((f) => f.properties.id)).toEqual(['both-ok', 'second-tx-ok']);
    expect(res.matchedBuildingCount).toBe(2);
    expect(res.matchedTransactionCount).toBe(2);
    // 符合棟的顯示 count 依符合交易重算
    const second = res.filteredFeatures.find((f) => f.properties.id === 'second-tx-ok');
    expect(second?.properties.count).toBe(1);
    expect(second?.properties.latest?.unitPriceWan).toBe(55);
  });

  it('評分下限跟隨寺廟開關：用目前顯示中的分數版本', () => {
    const feature = makeFeature({ id: 'x', score: 72, scoreWithTemple: 55 });
    expect(displayedBuildingScore(feature.properties, false)).toBe(72);
    expect(displayedBuildingScore(feature.properties, true)).toBe(55);

    const filter: BuildingSearchFilterState = { ...createDefaultSearchFilter(), minScore: 60 };
    // 未計寺廟版 72 ≥ 60 通過
    expect(applyBuildingSearchFilter([feature], filter, { includeTempleNimby: false }).matchedBuildingCount).toBe(1);
    // 計入寺廟版 55 < 60 排除（不得寫死未計版）
    expect(applyBuildingSearchFilter([feature], filter, { includeTempleNimby: true }).matchedBuildingCount).toBe(0);
    // 無評分資料者在評分下限啟用時排除
    const noScore = makeFeature({ id: 'y' });
    expect(applyBuildingSearchFilter([noScore], filter, NO_TEMPLE).matchedBuildingCount).toBe(0);
  });

  it('921 後建築判定：民國 88 年 10 月以後才算，年月缺失不算', () => {
    expect(isPost921Built('08810')).toBe(true);
    expect(isPost921Built('10503')).toBe(true);
    expect(isPost921Built('08809')).toBe(false); // 88 年 9 月含 9/21 前，保守不計
    expect(isPost921Built('08005')).toBe(false);
    expect(isPost921Built(null)).toBe(false);
    expect(isPost921Built('')).toBe(false);

    const features = [
      makeFeature({ id: 'new', builtYearMonth: '09506' }),
      makeFeature({ id: 'old', builtYearMonth: '08506' }),
      makeFeature({ id: 'unknown', builtYearMonth: null }),
    ];
    const filter: BuildingSearchFilterState = { ...createDefaultSearchFilter(), post921Only: true };
    const res = applyBuildingSearchFilter(features, filter, NO_TEMPLE);
    expect(res.filteredFeatures.map((f) => f.properties.id)).toEqual(['new']);
  });

  it('有管理組織：僅 hasManagementOrg === true 通過', () => {
    const features = [
      makeFeature({ id: 'yes', hasManagementOrg: true }),
      makeFeature({ id: 'no', hasManagementOrg: false }),
      makeFeature({ id: 'unknown', hasManagementOrg: null }),
    ];
    const filter: BuildingSearchFilterState = { ...createDefaultSearchFilter(), hasManagementOnly: true };
    const res = applyBuildingSearchFilter(features, filter, NO_TEMPLE);
    expect(res.filteredFeatures.map((f) => f.properties.id)).toEqual(['yes']);
  });

  it('清除篩選（回到預設）後全數顯示；驗證與持久化', () => {
    const features = [makeFeature({ id: 'a', unitPrice: 300 })];
    const filter: BuildingSearchFilterState = { ...createDefaultSearchFilter(), unitMax: 100 };
    expect(applyBuildingSearchFilter(features, filter, NO_TEMPLE).matchedBuildingCount).toBe(0);
    const cleared = createDefaultSearchFilter();
    expect(applyBuildingSearchFilter(features, cleared, NO_TEMPLE).matchedBuildingCount).toBe(1);

    expect(validateSearchFilter({ ...cleared, unitMin: 80, unitMax: 50 })).toContain('單價');
    expect(validateSearchFilter({ ...cleared, totalMin: -1 })).toContain('總價');
    expect(validateSearchFilter({ ...cleared, minScore: 120 })).toContain('評分');
    expect(validateSearchFilter(cleared)).toBeNull();

    const store = new Map<string, string>();
    const storage = {
      getItem: (k: string) => store.get(k) ?? null,
      setItem: (k: string, v: string) => { store.set(k, v); },
    };
    saveSearchFilterToStorage({ ...cleared, minScore: 60, post921Only: true }, storage);
    const loaded = loadSearchFilterFromStorage(storage);
    expect(loaded.minScore).toBe(60);
    expect(loaded.post921Only).toBe(true);
    expect(isSearchFilterActive(loaded)).toBe(true);
  });

  it('探索舊存檔保留 921 條件，補上屋齡與耐震預設，並可儲存新條件', () => {
    let raw = JSON.stringify({ post921Only: true, minScore: 60 });
    const storage = { getItem: () => raw, setItem: (_key: string, value: string) => { raw = value; } };
    const restored = loadSearchFilterFromStorage(storage);
    expect(restored).toEqual({ ...createDefaultSearchFilter(), minScore: 60, post921Only: true });
    const updated = { ...restored, ageMax: 5, ageRangeCustom: true, newSeismic: true };
    saveSearchFilterToStorage(updated, storage);
    expect(loadSearchFilterFromStorage(storage)).toEqual(updated);
  });
});

describe('房屋類型（併入搜尋篩選）', () => {
  const features = [
    makeFeature({ id: 'a' }),
    makeFeature({ id: 'b' }),
  ];
  // makeFeature 沒帶類型時為 undefined，視同 other；這裡直接指定類型。
  features[0].properties.buildingCategory = 'highrise';
  features[1].properties.buildingCategory = 'apartment';

  it('預設全部類型＝未啟用；少一個類型或空陣列＝啟用', () => {
    expect(isSearchFilterActive(createDefaultSearchFilter())).toBe(false);
    expect(createDefaultSearchFilter().categories).toEqual([...ALL_BUILDING_CATEGORIES]);
    expect(isSearchFilterActive({ ...createDefaultSearchFilter(), categories: ['highrise'] })).toBe(true);
    expect(isSearchFilterActive({ ...createDefaultSearchFilter(), categories: [] })).toBe(true);
  });

  it('只留選中類型，與其他條件取交集；空陣列沒有符合的棟', () => {
    const only = applyBuildingSearchFilter(features, { ...createDefaultSearchFilter(), categories: ['apartment'] }, NO_TEMPLE);
    expect(only.filteredFeatures.map((f) => f.properties.id)).toEqual(['b']);
    const none = applyBuildingSearchFilter(features, { ...createDefaultSearchFilter(), categories: [] }, NO_TEMPLE);
    expect(none.matchedBuildingCount).toBe(0);
    const both = applyBuildingSearchFilter(features, { ...createDefaultSearchFilter(), categories: ['apartment'], totalMax: 1 }, NO_TEMPLE);
    expect(both.matchedBuildingCount).toBe(0);
  });
});

describe('mergeLegacyPriceFilter：舊的獨立金額與類型篩選併入搜尋篩選', () => {
  const base = createDefaultSearchFilter();
  const legacy = (o: Partial<{ basis: 'total' | 'unit'; minPrice: number | null; maxPrice: number | null; categories: typeof ALL_BUILDING_CATEGORIES[number][] }>) =>
    ({ basis: 'total' as const, minPrice: null, maxPrice: null, categories: [...ALL_BUILDING_CATEGORIES], ...o });

  it('總價／單價範圍轉進對應欄位', () => {
    expect(mergeLegacyPriceFilter(base, legacy({ minPrice: 2000, maxPrice: 3000 }))).toMatchObject({ totalMin: 2000, totalMax: 3000, unitMin: null });
    expect(mergeLegacyPriceFilter(base, legacy({ basis: 'unit', maxPrice: 90 }))).toMatchObject({ unitMax: 90, totalMax: null });
  });

  it('與既有上下限取交集', () => {
    const search = { ...base, totalMin: 2500, totalMax: 4000 };
    expect(mergeLegacyPriceFilter(search, legacy({ minPrice: 2000, maxPrice: 3000 }))).toMatchObject({ totalMin: 2500, totalMax: 3000 });
  });

  it('交集後最小值大於最大值：捨棄舊金額範圍，保留類型與其他條件', () => {
    const search = { ...base, totalMin: 3000, totalMax: 4000, minScore: 60 };
    const merged = mergeLegacyPriceFilter(search, legacy({ minPrice: 1000, maxPrice: 2000, categories: ['highrise'] }));
    expect(merged).toMatchObject({ totalMin: 3000, totalMax: 4000, minScore: 60, categories: ['highrise'] });
  });

  it('沒有金額範圍時只併類型；不修改傳入的物件', () => {
    const search = { ...base };
    const merged = mergeLegacyPriceFilter(search, legacy({ categories: ['midrise'] }));
    expect(merged.categories).toEqual(['midrise']);
    expect(search.categories).toEqual([...ALL_BUILDING_CATEGORIES]);
  });
});

describe('searchFilter localStorage：一次性併入舊的 priceFilter 鍵', () => {
  const fake = (entries: Record<string, string>) => ({ getItem: (k: string) => entries[k] ?? null });
  const OLD = JSON.stringify({ basis: 'total', minPrice: 1000, maxPrice: 2000, categories: ['highrise'] });

  it('只有舊鍵：轉成搜尋篩選', () => {
    const loaded = loadSearchFilterFromStorage(fake({ [PRICE_FILTER_STORAGE_KEY]: OLD }));
    expect(loaded).toEqual({ ...createDefaultSearchFilter(), totalMin: 1000, totalMax: 2000, categories: ['highrise'] });
  });

  it('新鍵缺 categories（合併前存的）＋舊鍵：兩者併用，金額取交集', () => {
    const loaded = loadSearchFilterFromStorage(fake({
      'taiwan-house-check.searchFilter': JSON.stringify({ totalMin: 1500, minScore: 60 }),
      [PRICE_FILTER_STORAGE_KEY]: OLD,
    }));
    expect(loaded).toMatchObject({ totalMin: 1500, totalMax: 2000, minScore: 60, categories: ['highrise'] });
  });

  it('新鍵已有 categories：不再讀舊鍵', () => {
    const loaded = loadSearchFilterFromStorage(fake({
      'taiwan-house-check.searchFilter': JSON.stringify({ unitMax: 80, categories: ['apartment'] }),
      [PRICE_FILTER_STORAGE_KEY]: OLD,
    }));
    expect(loaded).toMatchObject({ unitMax: 80, totalMin: null, categories: ['apartment'] });
  });

  it('新鍵 categories 含未知值時只留已知類別；舊鍵損毀時退回預設', () => {
    expect(loadSearchFilterFromStorage(fake({ 'taiwan-house-check.searchFilter': JSON.stringify({ categories: ['highrise', 'castle'] }) })).categories).toEqual(['highrise']);
    expect(loadSearchFilterFromStorage(fake({ [PRICE_FILTER_STORAGE_KEY]: '{bad' }))).toEqual(createDefaultSearchFilter());
    expect(loadSearchFilterFromStorage(fake({}))).toEqual(createDefaultSearchFilter());
  });
});

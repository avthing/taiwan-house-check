import { describe, expect, it } from 'vitest';
import type { BuildingPointFeature } from '../src/buildingPointsTypes';
import {
  applyBuildingSearchFilter,
  createDefaultSearchFilter,
  displayedBuildingScore,
  isPost921Built,
  isSearchFilterActive,
  loadSearchFilterFromStorage,
  saveSearchFilterToStorage,
  validateSearchFilter,
} from '../src/searchFilter';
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

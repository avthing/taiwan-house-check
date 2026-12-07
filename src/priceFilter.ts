import {
  BUILDING_CATEGORY_LIST,
} from './buildingPointsTypes';
import type {
  BuildingCategory,
  BuildingPointFeature,
  BuildingTransaction,
} from './buildingPointsTypes';
import { DISTRICT_CARD_MIN_SAMPLES } from './districtCardConfig';
import type { DistrictCardData } from './districtCardConfig';

export type PriceFilterBasis = 'total' | 'unit';

export type PriceFilterState = {
  basis: PriceFilterBasis;
  minPrice: number | null;
  maxPrice: number | null;
  categories: BuildingCategory[];
};

export const PRICE_FILTER_STORAGE_KEY = 'taiwan-house-check.priceFilter';

export const ALL_BUILDING_CATEGORIES: readonly BuildingCategory[] = BUILDING_CATEGORY_LIST.map((c) => c.id);

export const PRICE_SLIDER_BOUNDS: Readonly<Record<PriceFilterBasis, { min: number; max: number; step: number; unit: string }>> = {
  total: { min: 0, max: 10000, step: 100, unit: '萬' },
  unit: { min: 0, max: 200, step: 5, unit: '萬／坪' },
};

export type PriceQuickPreset = {
  id: string;
  label: string;
  minPrice: number | null;
  maxPrice: number | null;
};

export const TOTAL_PRICE_PRESETS: readonly PriceQuickPreset[] = [
  { id: 't-le-1000', label: '≤1,000 萬', minPrice: null, maxPrice: 1000 },
  { id: 't-1000-2000', label: '1,000–2,000 萬', minPrice: 1000, maxPrice: 2000 },
  { id: 't-2000-3000', label: '2,000–3,000 萬', minPrice: 2000, maxPrice: 3000 },
  { id: 't-3000-5000', label: '3,000–5,000 萬', minPrice: 3000, maxPrice: 5000 },
  { id: 't-ge-5000', label: '≥5,000 萬', minPrice: 5000, maxPrice: null },
] as const;

export const UNIT_PRICE_PRESETS: readonly PriceQuickPreset[] = [
  { id: 'u-le-55', label: '≤55 萬', minPrice: null, maxPrice: 55 },
  { id: 'u-55-65', label: '55–65 萬', minPrice: 55, maxPrice: 65 },
  { id: 'u-65-75', label: '65–75 萬', minPrice: 65, maxPrice: 75 },
  { id: 'u-75-90', label: '75–90 萬', minPrice: 75, maxPrice: 90 },
  { id: 'u-90-105', label: '90–105 萬', minPrice: 90, maxPrice: 105 },
  { id: 'u-ge-105', label: '≥105 萬', minPrice: 105, maxPrice: null },
] as const;

export function createDefaultPriceFilter(): PriceFilterState {
  return {
    basis: 'total',
    minPrice: null,
    maxPrice: null,
    categories: [...ALL_BUILDING_CATEGORIES],
  };
}

export function isPriceRangeActive(filter: PriceFilterState): boolean {
  return filter.minPrice !== null || filter.maxPrice !== null;
}

export function isCategoryFilterActive(filter: PriceFilterState): boolean {
  if (filter.categories.length !== ALL_BUILDING_CATEGORIES.length) return true;
  const set = new Set(filter.categories);
  return ALL_BUILDING_CATEGORIES.some((cat) => !set.has(cat));
}

export function isPriceFilterActive(filter: PriceFilterState): boolean {
  return isPriceRangeActive(filter) || isCategoryFilterActive(filter);
}

/** 檢驗金額範圍輸入是否合法（最小值不可大於最大值、不可為負數）。 */
export function validatePriceRange(minPrice: number | null, maxPrice: number | null): string | null {
  if (minPrice !== null && (!Number.isFinite(minPrice) || minPrice < 0)) {
    return '最低金額不可為負數。';
  }
  if (maxPrice !== null && (!Number.isFinite(maxPrice) || maxPrice < 0)) {
    return '最高金額不可為負數。';
  }
  if (minPrice !== null && maxPrice !== null && minPrice > maxPrice) {
    return '最低金額不可大於最高金額。';
  }
  return null;
}

/** 交易層級金額篩選（含端點；null 代表該端點不限）。 */
export function matchesPriceRange(tx: BuildingTransaction, filter: PriceFilterState): boolean {
  const value = filter.basis === 'total' ? tx.totalPriceWan : tx.unitPriceWan;
  if (!Number.isFinite(value)) return false;
  if (filter.minPrice !== null && value < filter.minPrice) return false;
  if (filter.maxPrice !== null && value > filter.maxPrice) return false;
  return true;
}

export type FilterBuildingsResult = {
  filteredFeatures: BuildingPointFeature[];
  matchedBuildingCount: number;
  matchedTransactionCount: number;
  categoryBuildingCounts: Record<BuildingCategory, number>;
};

/**
 * 依金額（交易層級）與房屋類型（棟層級）過濾建物：
 * - 一棟只保留落在金額範圍內的交易；重算 count、latest（非特殊優先）、latestAny、avgUnitPriceWan。
 * - 符合筆數為 0 的棟整個隱藏；房屋類型不符的棟隱藏。
 * - categoryBuildingCounts 回報在目前資料中各房屋類型的總棟數（供抽屜選項顯示）。
 */
export function filterBuildingFeatures(
  features: readonly BuildingPointFeature[],
  filter: PriceFilterState,
): FilterBuildingsResult {
  const categoryBuildingCounts: Record<BuildingCategory, number> = {
    highrise: 0,
    midrise: 0,
    apartment: 0,
    townhouse: 0,
    other: 0,
  };

  for (const f of features) {
    const cat = f.properties.buildingCategory ?? 'other';
    categoryBuildingCounts[cat] = (categoryBuildingCounts[cat] ?? 0) + 1;
  }

  const rangeActive = isPriceRangeActive(filter);
  const catActive = isCategoryFilterActive(filter);
  if (!rangeActive && !catActive) {
    let txTotal = 0;
    for (const f of features) txTotal += f.properties.count;
    return {
      filteredFeatures: [...features],
      matchedBuildingCount: features.length,
      matchedTransactionCount: txTotal,
      categoryBuildingCounts,
    };
  }

  const selectedCats = new Set(filter.categories);
  const filteredFeatures: BuildingPointFeature[] = [];
  let matchedTransactionCount = 0;

  for (const f of features) {
    const cat = f.properties.buildingCategory ?? 'other';
    if (!selectedCats.has(cat)) continue;

    if (!rangeActive) {
      filteredFeatures.push(f);
      matchedTransactionCount += f.properties.count;
      continue;
    }

    const matchingTxs = f.properties.transactions.filter((tx) => matchesPriceRange(tx, filter));
    if (matchingTxs.length === 0) continue;

    const nonSpecial = matchingTxs.filter((t) => !t.special);
    const latestNonSpecial = nonSpecial[0] ?? null;
    const newestMatching = matchingTxs[0];
    const avgUnitPriceWan = nonSpecial.length > 0
      ? Math.round((nonSpecial.reduce((sum, t) => sum + t.unitPriceWan, 0) / nonSpecial.length) * 100) / 100
      : null;

    matchedTransactionCount += matchingTxs.length;
    filteredFeatures.push({
      type: 'Feature',
      geometry: f.geometry,
      properties: {
        ...f.properties,
        count: matchingTxs.length,
        nonSpecialCount: nonSpecial.length,
        avgUnitPriceWan,
        latest: latestNonSpecial
          ? {
            date: latestNonSpecial.date,
            unitPriceWan: latestNonSpecial.unitPriceWan,
            totalPriceWan: latestNonSpecial.totalPriceWan,
          }
          : null,
        latestAny: {
          date: newestMatching.date,
          unitPriceWan: newestMatching.unitPriceWan,
          totalPriceWan: newestMatching.totalPriceWan,
          special: newestMatching.special,
        },
        // 保留原始全部交易陣列（供明細面板呈現全部列並淡化不在範圍者）
        transactions: f.properties.transactions,
      },
    });
  }

  return {
    filteredFeatures,
    matchedBuildingCount: filteredFeatures.length,
    matchedTransactionCount,
    categoryBuildingCounts,
  };
}

/** 篩選啟用時，改以符合篩選的交易於前端重算 12 行政區均價與樣本數（隱藏 YoY）。 */
export function recomputeFilteredDistrictCards(
  baseCards: readonly DistrictCardData[],
  allFeatures: readonly BuildingPointFeature[],
  filter: PriceFilterState,
): DistrictCardData[] {
  if (!isPriceFilterActive(filter)) {
    return [...baseCards];
  }

  const selectedCats = new Set(filter.categories);
  const rangeActive = isPriceRangeActive(filter);
  const byDistrict = new Map<string, { sumUnitWan: number; count: number }>();

  for (const f of allFeatures) {
    const cat = f.properties.buildingCategory ?? 'other';
    if (!selectedCats.has(cat)) continue;
    const d = f.properties.district;
    let bucket = byDistrict.get(d);
    if (!bucket) {
      bucket = { sumUnitWan: 0, count: 0 };
      byDistrict.set(d, bucket);
    }
    for (const tx of f.properties.transactions) {
      if (rangeActive && !matchesPriceRange(tx, filter)) continue;
      bucket.sumUnitWan += tx.unitPriceWan;
      bucket.count += 1;
    }
  }

  return baseCards.map((card) => {
    const bucket = byDistrict.get(card.district);
    const count = bucket?.count ?? 0;
    const avgWan = count > 0 ? Math.round((bucket!.sumUnitWan / count) * 100) / 100 : null;
    return {
      ...card,
      avgPriceWanPerPing: avgWan,
      avgPricePerPing: avgWan !== null ? Math.round(avgWan * 10_000) : null,
      sampleCount: count,
      lowSample: count > 0 && count < DISTRICT_CARD_MIN_SAMPLES,
      yoyChangePct: null,
      isFiltered: true,
    };
  });
}

/** 格式化金額篩選條件標籤文字（供浮動篩選列顯示）。 */
export function formatPriceRangeLabel(filter: PriceFilterState): string | null {
  if (!isPriceRangeActive(filter)) return null;
  const prefix = filter.basis === 'total' ? '總價' : '單價';
  const unit = filter.basis === 'total' ? '萬' : '萬／坪';
  const fmt = (v: number) => v.toLocaleString('zh-TW');
  if (filter.minPrice !== null && filter.maxPrice !== null) {
    return `${prefix} ${fmt(filter.minPrice)}–${fmt(filter.maxPrice)} ${unit}`;
  }
  if (filter.minPrice !== null) {
    return `${prefix} ≥${fmt(filter.minPrice)} ${unit}`;
  }
  return `${prefix} ≤${fmt(filter.maxPrice!)} ${unit}`;
}

/** 自 localStorage 還原篩選狀態（格式無效時安全退回預設值）。 */
export function loadPriceFilterFromStorage(storage: Pick<Storage, 'getItem'> | undefined = typeof window !== 'undefined' ? window.localStorage : undefined): PriceFilterState {
  const fallback = createDefaultPriceFilter();
  if (!storage) return fallback;
  try {
    const raw = storage.getItem(PRICE_FILTER_STORAGE_KEY);
    if (!raw) return fallback;
    const parsed = JSON.parse(raw) as Partial<PriceFilterState>;
    const basis: PriceFilterBasis = parsed.basis === 'unit' ? 'unit' : 'total';
    const minPrice = typeof parsed.minPrice === 'number' && Number.isFinite(parsed.minPrice) && parsed.minPrice >= 0 ? parsed.minPrice : null;
    const maxPrice = typeof parsed.maxPrice === 'number' && Number.isFinite(parsed.maxPrice) && parsed.maxPrice >= 0 ? parsed.maxPrice : null;
    const validCatSet = new Set<string>(ALL_BUILDING_CATEGORIES);
    const categories = Array.isArray(parsed.categories)
      ? parsed.categories.filter((c): c is BuildingCategory => typeof c === 'string' && validCatSet.has(c))
      : [...ALL_BUILDING_CATEGORIES];
    if (validatePriceRange(minPrice, maxPrice) !== null) return { basis, minPrice: null, maxPrice: null, categories };
    return { basis, minPrice, maxPrice, categories };
  } catch {
    return fallback;
  }
}

export function savePriceFilterToStorage(
  filter: PriceFilterState,
  storage: Pick<Storage, 'setItem'> | undefined = typeof window !== 'undefined' ? window.localStorage : undefined,
): void {
  if (!storage) return;
  try {
    storage.setItem(PRICE_FILTER_STORAGE_KEY, JSON.stringify(filter));
  } catch {
    // 忽略 storage 寫入失敗
  }
}

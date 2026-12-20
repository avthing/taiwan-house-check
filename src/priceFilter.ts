import { BUILDING_CATEGORY_LIST } from './buildingPointsTypes';
import type { BuildingCategory } from './buildingPointsTypes';

export type PriceFilterBasis = 'total' | 'unit';

/**
 * 圖層面板「金額範圍＋房屋類型」元件看到的檢視（單一金額基準）。
 * 篩選本身只有一份狀態 `BuildingSearchFilterState`，這個型別經 `priceFilterView.ts` 與它互轉；
 * 2b 換成新面板後這份檢視會一併移除。
 */
export type PriceFilterState = {
  basis: PriceFilterBasis;
  minPrice: number | null;
  maxPrice: number | null;
  categories: BuildingCategory[];
};

/** 舊版獨立的金額篩選 localStorage 鍵；只讀不寫，供 `searchFilter` 一次性併入。 */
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

export const AREA_PRESETS: readonly PriceQuickPreset[] = [
  { id: 'a-le-20', label: '≤20 坪', minPrice: null, maxPrice: 20 },
  { id: 'a-20-30', label: '20–30 坪', minPrice: 20, maxPrice: 30 },
  { id: 'a-30-40', label: '30–40 坪', minPrice: 30, maxPrice: 40 },
  { id: 'a-40-60', label: '40–60 坪', minPrice: 40, maxPrice: 60 },
  { id: 'a-ge-60', label: '≥60 坪', minPrice: 60, maxPrice: null },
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

export function isCategoryFilterActive(filter: { categories: readonly BuildingCategory[] }): boolean {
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

/** 格式化金額篩選條件標籤文字（供浮動篩選列顯示）。 */
export function formatPriceRangeLabel(filter: PriceFilterState): string | null {
  const prefix = filter.basis === 'total' ? '總價' : '單價';
  const unit = filter.basis === 'total' ? '萬' : '萬／坪';
  return formatRangeLabel(prefix, unit, filter.minPrice, filter.maxPrice);
}

export function formatRangeLabel(prefix: string, unit: string, min: number | null, max: number | null): string | null {
  if (min === null && max === null) return null;
  const fmt = (v: number) => v.toLocaleString('zh-TW');
  if (min !== null && max !== null) {
    return `${prefix} ${fmt(min)}–${fmt(max)} ${unit}`;
  }
  if (min !== null) {
    return `${prefix} ≥${fmt(min)} ${unit}`;
  }
  return `${prefix} ≤${fmt(max!)} ${unit}`;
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

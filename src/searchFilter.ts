/**
 * 左側「搜尋與篩選」面板的建物篩選（2026-12-09 Barry 拍板，純前端）：
 * - 房價：單價（萬／坪）與總價（萬）上下限同時生效（AND，交易層級比對，比照 priceFilter 慣例）。
 * - 環境評分：總分下限；以縣市分數為主（2026-12-11 雙分數拍板），
 *   跟隨設定頁寺廟開關；基隆或舊資料包 fallback 全國分數。
 * - 建物條件：921 後建築（建築完成年月在 1999-09-21 之後）、有管理組織。
 * 篩選只影響逐棟成交點的顯示與筆數，不改任何評分計算；狀態存 localStorage。
 */
import type { BuildingPointFeature, BuildingPointProperties } from './buildingPointsTypes';
import { primaryScoreTotal } from './livabilityScore';

export type BuildingSearchFilterState = {
  unitMin: number | null;
  unitMax: number | null;
  totalMin: number | null;
  totalMax: number | null;
  /** 環境評分總分下限（0–100）；null 為不限。 */
  minScore: number | null;
  post921Only: boolean;
  hasManagementOnly: boolean;
};

export const SEARCH_FILTER_STORAGE_KEY = 'taiwan-house-check.searchFilter';

export function createDefaultSearchFilter(): BuildingSearchFilterState {
  return {
    unitMin: null,
    unitMax: null,
    totalMin: null,
    totalMax: null,
    minScore: null,
    post921Only: false,
    hasManagementOnly: false,
  };
}

export function isSearchFilterActive(filter: BuildingSearchFilterState): boolean {
  return filter.unitMin !== null || filter.unitMax !== null
    || filter.totalMin !== null || filter.totalMax !== null
    || filter.minScore !== null || filter.post921Only || filter.hasManagementOnly;
}

export function hasPriceCondition(filter: BuildingSearchFilterState): boolean {
  return filter.unitMin !== null || filter.unitMax !== null
    || filter.totalMin !== null || filter.totalMax !== null;
}

/** 檢驗面板輸入合法性（任一範圍最小值不可大於最大值、不可為負；評分下限 0–100）。 */
export function validateSearchFilter(filter: BuildingSearchFilterState): string | null {
  const checkRange = (min: number | null, max: number | null, label: string): string | null => {
    if (min !== null && (!Number.isFinite(min) || min < 0)) return `${label}最低值不可為負數。`;
    if (max !== null && (!Number.isFinite(max) || max < 0)) return `${label}最高值不可為負數。`;
    if (min !== null && max !== null && min > max) return `${label}最低值不可大於最高值。`;
    return null;
  };
  return checkRange(filter.unitMin, filter.unitMax, '單價')
    ?? checkRange(filter.totalMin, filter.totalMax, '總價')
    ?? (filter.minScore !== null && (!Number.isFinite(filter.minScore) || filter.minScore < 0 || filter.minScore > 100)
      ? '評分下限須介於 0–100。'
      : null);
}

/**
 * 是否為 921 後建築：建築完成年月（民國 YYYMM，如 '08809'）晚於 1999-09-21。
 * 年月僅有月份粒度：民國 88 年 9 月（'08809'）內含 9/21 前後兩種可能，
 * 保守認定須 88 年 10 月（'08810'）以後才算 921 後；年月缺失回傳 false。
 */
export function isPost921Built(builtYearMonth: string | null | undefined): boolean {
  if (!builtYearMonth) return false;
  const digits = builtYearMonth.replace(/\D/g, '');
  if (digits.length < 4) return false;
  const rocYear = Number(digits.slice(0, digits.length - 2));
  const month = Number(digits.slice(-2));
  if (!Number.isInteger(rocYear) || !Number.isInteger(month)) return false;
  return rocYear * 100 + month > 8809;
}

/**
 * 篩選用總分：縣市分數為主（跟隨寺廟計分開關；基隆／舊包 fallback 全國分數）。
 * 無評分資料回傳 null。
 */
export function displayedBuildingScore(
  props: BuildingPointProperties,
  includeTempleNimby: boolean,
  cityId?: string | null,
): number | null {
  const livability = props.livability;
  if (!livability) return null;
  return primaryScoreTotal(livability, { cityId, includeTemple: includeTempleNimby });
}

export type SearchFilterResult = {
  filteredFeatures: BuildingPointFeature[];
  matchedBuildingCount: number;
  matchedTransactionCount: number;
};

/**
 * 套用面板篩選：
 * - 價格條件（單價＋總價 AND）在交易層級比對；棟內無符合交易者隱藏，
 *   顯示用 count／latest／avgUnitPriceWan 依符合交易重算（原始 transactions 陣列保留供明細）。
 * - 評分下限、921 後、有管理組織在棟層級比對；無評分資料者在評分下限啟用時排除。
 */
export function applyBuildingSearchFilter(
  features: readonly BuildingPointFeature[],
  filter: BuildingSearchFilterState,
  options: { includeTempleNimby: boolean; cityId?: string | null },
): SearchFilterResult {
  if (!isSearchFilterActive(filter)) {
    let txTotal = 0;
    for (const f of features) txTotal += f.properties.count;
    return { filteredFeatures: [...features], matchedBuildingCount: features.length, matchedTransactionCount: txTotal };
  }

  const priceActive = hasPriceCondition(filter);
  const out: BuildingPointFeature[] = [];
  let matchedTransactionCount = 0;

  for (const f of features) {
    const props = f.properties;

    if (filter.minScore !== null) {
      const score = displayedBuildingScore(props, options.includeTempleNimby, options.cityId);
      if (score === null || score < filter.minScore) continue;
    }
    if (filter.post921Only && !isPost921Built(props.builtYearMonth)) continue;
    if (filter.hasManagementOnly && props.hasManagementOrg !== true) continue;

    if (!priceActive) {
      out.push(f);
      matchedTransactionCount += props.count;
      continue;
    }

    const matchingTxs = props.transactions.filter((tx) => {
      if (filter.unitMin !== null && tx.unitPriceWan < filter.unitMin) return false;
      if (filter.unitMax !== null && tx.unitPriceWan > filter.unitMax) return false;
      if (filter.totalMin !== null && tx.totalPriceWan < filter.totalMin) return false;
      if (filter.totalMax !== null && tx.totalPriceWan > filter.totalMax) return false;
      return true;
    });
    if (matchingTxs.length === 0) continue;

    const nonSpecial = matchingTxs.filter((t) => !t.special);
    const latestNonSpecial = nonSpecial[0] ?? null;
    const newestMatching = matchingTxs[0];
    const avgUnitPriceWan = nonSpecial.length > 0
      ? Math.round((nonSpecial.reduce((sum, t) => sum + t.unitPriceWan, 0) / nonSpecial.length) * 100) / 100
      : null;

    matchedTransactionCount += matchingTxs.length;
    out.push({
      type: 'Feature',
      geometry: f.geometry,
      properties: {
        ...props,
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
        transactions: props.transactions,
      },
    });
  }

  return { filteredFeatures: out, matchedBuildingCount: out.length, matchedTransactionCount };
}

/** 自 localStorage 還原篩選狀態（格式無效或範圍不合法時安全退回預設值）。 */
export function loadSearchFilterFromStorage(
  storage: Pick<Storage, 'getItem'> | undefined = typeof window !== 'undefined' ? window.localStorage : undefined,
): BuildingSearchFilterState {
  const fallback = createDefaultSearchFilter();
  if (!storage) return fallback;
  try {
    const raw = storage.getItem(SEARCH_FILTER_STORAGE_KEY);
    if (!raw) return fallback;
    const parsed = JSON.parse(raw) as Partial<BuildingSearchFilterState>;
    const num = (v: unknown): number | null => (
      typeof v === 'number' && Number.isFinite(v) && v >= 0 ? v : null
    );
    const next: BuildingSearchFilterState = {
      unitMin: num(parsed.unitMin),
      unitMax: num(parsed.unitMax),
      totalMin: num(parsed.totalMin),
      totalMax: num(parsed.totalMax),
      minScore: typeof parsed.minScore === 'number' && Number.isFinite(parsed.minScore) && parsed.minScore >= 0 && parsed.minScore <= 100
        ? parsed.minScore
        : null,
      post921Only: parsed.post921Only === true,
      hasManagementOnly: parsed.hasManagementOnly === true,
    };
    if (validateSearchFilter(next) !== null) return fallback;
    return next;
  } catch {
    return fallback;
  }
}

export function saveSearchFilterToStorage(
  filter: BuildingSearchFilterState,
  storage: Pick<Storage, 'setItem'> | undefined = typeof window !== 'undefined' ? window.localStorage : undefined,
): void {
  if (!storage) return;
  try {
    storage.setItem(SEARCH_FILTER_STORAGE_KEY, JSON.stringify(filter));
  } catch {
    // 忽略 storage 寫入失敗
  }
}

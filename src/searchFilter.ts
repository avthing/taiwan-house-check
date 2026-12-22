/**
 * 左側「搜尋與篩選」面板的建物篩選（2026-12-09 Barry 拍板，純前端）：
 * - 交易範圍：單價（萬／坪）、總價（萬）與權狀坪數上下限同時生效（AND，交易層級比對，比照 priceFilter 慣例）。
 * - 環境評分：總分下限；以縣市分數為主（2026-12-11 雙分數拍板），
 *   跟隨設定頁寺廟開關；基隆或舊資料包 fallback 全國分數。
 * - 建物條件：屋齡、921 後完工、新耐震規範世代（推估）、有管理組織。
 * - 環境條件（2b-1 併入條件找房）：捷運／公車距離、附近要有（公園、醫院、診所）、
 *   避開嫌惡設施、避開災害高風險區；取自逐棟內嵌量測，與條件找房共用同一份判斷。
 * 篩選只影響逐棟成交點的顯示與筆數，不改任何評分計算；狀態存 localStorage。
 */
import type { BuildingCategory, BuildingPointFeature, BuildingPointProperties, BuildingTransaction } from './buildingPointsTypes';
import { primaryScoreTotal } from './livabilityScore';
import {
  isEmbeddedFacilityId,
  DEFAULT_FACILITY_DISTANCE_M,
  FACILITY_IDS,
  embeddedFacilityDistanceM,
  hasLivabilityConditions,
  livabilityFactsFromMeasurements,
  matchesLivabilityConditions,
} from './livabilityConditions';
import type { FacilityIndexes, FinderFacilityId } from './livabilityConditions';
import { DEFAULT_AGE_RANGE, hasBuildingAgeCondition, matchBuildingAge, readAgeSelection, validateAgeRange } from './buildingAgeFilter';
import type { AgeSelection, BuildingAgeCriteria } from './buildingAgeFilter';
import {
  ALL_BUILDING_CATEGORIES,
  isCategoryFilterActive,
  isPriceRangeActive,
  loadPriceFilterFromStorage,
} from './priceFilter';
import type { PriceFilterState } from './priceFilter';

export { isPost921Built } from './buildingAgeFilter';

/** 幾房選項；4 代表「4 房以上」。房數 0（未填或開放式）不屬於任何選項。 */
export const ROOM_OPTIONS = [1, 2, 3, 4] as const;
export const roomLabel = (n: number): string => (n >= 4 ? '4 房以上' : `${n} 房`);
export const normalizeRooms = (values: readonly unknown[]): number[] => ROOM_OPTIONS.filter((n) => values.includes(n));

export function matchesRooms(rooms: number | null | undefined, selected: readonly number[]): boolean {
  if (selected.length === 0) return true;
  return rooms != null && rooms > 0 && selected.includes(Math.min(rooms, 4));
}

/** 資料包是否帶格局欄位（舊資料包沒有，需在介面說明）。 */
export function hasLayoutData(features: readonly BuildingPointFeature[]): boolean {
  return features.some((f) => f.properties.transactions.some((tx) => tx.layout !== undefined));
}

export type BuildingSearchFilterState = AgeSelection & {
  /** 要保留的房數（複選為「或」）；空陣列＝不限。 */
  rooms: number[];
  unitMin: number | null;
  unitMax: number | null;
  areaMin: number | null;
  areaMax: number | null;
  totalMin: number | null;
  totalMax: number | null;
  /** 環境評分總分下限（0–100）；null 為不限。 */
  minScore: number | null;
  post921Only: boolean;
  newSeismic: boolean;
  hasManagementOnly: boolean;
  /** 要保留的房屋類型；全部類型＝不限，空陣列＝啟用但沒有符合的棟。 */
  categories: BuildingCategory[];
  /** 捷運出入口距離上限（公尺），null＝不限。 */
  mrtMaxM: number | null;
  /** 公車站距離上限（公尺），null＝不限。 */
  busMaxM: number | null;
  /** 附近要有的設施（每一項都須在 facilityDistanceM 內）。 */
  facilities: FinderFacilityId[];
  facilityDistanceM: number;
  excludeNimby: boolean;
  excludeHazard: boolean;
};

export const SEARCH_FILTER_STORAGE_KEY = 'taiwan-house-check.searchFilter';

export function createDefaultSearchFilter(): BuildingSearchFilterState {
  return {
    unitMin: null,
    unitMax: null,
    areaMin: null,
    areaMax: null,
    totalMin: null,
    totalMax: null,
    minScore: null,
    rooms: [],
    ...DEFAULT_AGE_RANGE,
    post921Only: false,
    newSeismic: false,
    hasManagementOnly: false,
    categories: [...ALL_BUILDING_CATEGORIES],
    mrtMaxM: null,
    busMaxM: null,
    facilities: [],
    facilityDistanceM: DEFAULT_FACILITY_DISTANCE_M,
    excludeNimby: false,
    excludeHazard: false,
  };
}

export function isSearchFilterActive(filter: BuildingSearchFilterState): boolean {
  return hasPriceCondition(filter)
    || filter.minScore !== null || hasBuildingAgeCondition(searchFilterAgeCriteria(filter)) || filter.hasManagementOnly
    || isCategoryFilterActive(filter) || hasLivabilityConditions(filter);
}

const intersectMin = (a: number | null, b: number | null): number | null => (a === null ? b : b === null ? a : Math.max(a, b));
const intersectMax = (a: number | null, b: number | null): number | null => (a === null ? b : b === null ? a : Math.min(a, b));

/**
 * 把舊版獨立的「金額範圍＋房屋類型」併入搜尋篩選（舊網址 `pf*`、舊 localStorage 用）。
 * 金額範圍轉成同一基準的單價或總價上下限，與既有上下限取交集（兩份原本就是 AND，語意不變）；
 * 交集後最小值大於最大值時捨棄舊金額範圍、保留其他條件，不丟錯。房屋類型一律取舊值。
 */
export function mergeLegacyPriceFilter(search: BuildingSearchFilterState, price: PriceFilterState): BuildingSearchFilterState {
  const withCategories = { ...search, categories: [...price.categories] };
  if (!isPriceRangeActive(price)) return withCategories;
  const merged = price.basis === 'total'
    ? { ...withCategories, totalMin: intersectMin(search.totalMin, price.minPrice), totalMax: intersectMax(search.totalMax, price.maxPrice) }
    : { ...withCategories, unitMin: intersectMin(search.unitMin, price.minPrice), unitMax: intersectMax(search.unitMax, price.maxPrice) };
  return validateSearchFilter(merged) === null ? merged : withCategories;
}

export function searchFilterAgeCriteria(filter: BuildingSearchFilterState): BuildingAgeCriteria {
  return { ageMin: filter.ageMin, ageMax: filter.ageMax, post921: filter.post921Only, newSeismic: filter.newSeismic };
}

/** 交易層級的條件，包含單價、總價、權狀坪數與幾房。 */
export function hasPriceCondition(filter: BuildingSearchFilterState): boolean {
  return filter.unitMin !== null || filter.unitMax !== null
    || filter.totalMin !== null || filter.totalMax !== null
    || filter.areaMin !== null || filter.areaMax !== null
    || filter.rooms.length > 0;
}

/** 交易層級的單價、總價、坪數上下限與幾房（含端點，null 為不限，同一筆須全部符合）。 */
export function matchesSearchPrice(tx: BuildingTransaction, filter: BuildingSearchFilterState): boolean {
  if (filter.unitMin !== null && tx.unitPriceWan < filter.unitMin) return false;
  if (filter.unitMax !== null && tx.unitPriceWan > filter.unitMax) return false;
  if (filter.totalMin !== null && tx.totalPriceWan < filter.totalMin) return false;
  if (filter.totalMax !== null && tx.totalPriceWan > filter.totalMax) return false;
  if (filter.areaMin !== null && (tx.areaPing == null || tx.areaPing < filter.areaMin)) return false;
  if (filter.areaMax !== null && (tx.areaPing == null || tx.areaPing > filter.areaMax)) return false;
  if (!matchesRooms(tx.layout?.rooms, filter.rooms)) return false;
  return true;
}

function validateLivabilityConditions(filter: BuildingSearchFilterState): string | null {
  const positive = (value: number | null) => value === null || (Number.isFinite(value) && value > 0);
  if (!positive(filter.mrtMaxM)) return '捷運距離請輸入大於 0 的公尺數。';
  if (!positive(filter.busMaxM)) return '公車距離請輸入大於 0 的公尺數。';
  if (!Number.isFinite(filter.facilityDistanceM) || !(filter.facilityDistanceM > 0)) return '設施距離請輸入大於 0 的公尺數。';
  return null;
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
    ?? checkRange(filter.areaMin, filter.areaMax, '權狀坪數')
    ?? validateAgeRange(filter)
    ?? validateLivabilityConditions(filter)
    ?? (filter.minScore !== null && (!Number.isFinite(filter.minScore) || filter.minScore < 0 || filter.minScore > 100)
      ? '評分下限須介於 0–100。'
      : null);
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
  excludedUnknownAgeCount: number;
};

/**
 * 套用面板篩選：
 * - 範圍條件（單價＋總價＋坪數 AND）在交易層級比對；棟內無符合交易者隱藏，
 *   顯示用 count／latest／avgUnitPriceWan 依符合交易重算（原始 transactions 陣列保留供明細）。
 * - 評分下限、屋齡、完工年月、有管理組織在棟層級比對。
 */
export function applyBuildingSearchFilter(
  features: readonly BuildingPointFeature[],
  filter: BuildingSearchFilterState,
  options: { includeTempleNimby: boolean; cityId?: string | null; facilityIndexes?: FacilityIndexes },
): SearchFilterResult {
  if (!isSearchFilterActive(filter)) {
    let txTotal = 0;
    for (const f of features) txTotal += f.properties.count;
    return { filteredFeatures: [...features], matchedBuildingCount: features.length, matchedTransactionCount: txTotal, excludedUnknownAgeCount: 0 };
  }

  const priceActive = hasPriceCondition(filter);
  const ageCriteria = searchFilterAgeCriteria(filter);
  const categoryActive = isCategoryFilterActive(filter);
  // 周邊資料還沒到（或載入失敗）的設施先不套用，由面板提示使用者。
  const conditions = {
    ...filter,
    facilities: filter.facilities.filter((id) => isEmbeddedFacilityId(id) || options.facilityIndexes?.has(id)),
  };
  const livabilityActive = hasLivabilityConditions(conditions);
  const selectedCategories = new Set<BuildingCategory>(filter.categories);
  const out: BuildingPointFeature[] = [];
  let matchedTransactionCount = 0;
  let excludedUnknownAgeCount = 0;

  for (const f of features) {
    const props = f.properties;

    if (categoryActive && !selectedCategories.has(props.buildingCategory ?? 'other')) continue;

    if (filter.minScore !== null) {
      const score = displayedBuildingScore(props, options.includeTempleNimby, options.cityId);
      if (score === null || score < filter.minScore) continue;
    }
    if (filter.hasManagementOnly && props.hasManagementOrg !== true) continue;
    if (livabilityActive) {
      // 沒有逐棟量測的棟無法驗證環境條件，視為不符合（與評分下限同口徑）。
      const measurements = props.livability?.measurements;
      if (!measurements) continue;
      const facts = livabilityFactsFromMeasurements(measurements, options.includeTempleNimby);
      const distanceM = (facility: FinderFacilityId) => (isEmbeddedFacilityId(facility)
        ? embeddedFacilityDistanceM(facts, facility)
        : options.facilityIndexes!.get(facility)!.nearestDistanceM(f.geometry.coordinates, filter.facilityDistanceM));
      if (!matchesLivabilityConditions(facts, conditions, distanceM)) continue;
    }

    const matchingTxs = priceActive ? props.transactions.filter((tx) => matchesSearchPrice(tx, filter)) : null;
    if (matchingTxs?.length === 0) continue;

    const ageMatch = matchBuildingAge(props, ageCriteria);
    if (ageMatch === 'unknown') excludedUnknownAgeCount += 1;
    if (ageMatch !== 'match') continue;

    if (matchingTxs === null) {
      out.push(f);
      matchedTransactionCount += props.count;
      continue;
    }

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

  return { filteredFeatures: out, matchedBuildingCount: out.length, matchedTransactionCount, excludedUnknownAgeCount };
}

/**
 * 自 localStorage 還原篩選狀態（格式無效或範圍不合法時安全退回預設值）。
 * 新版狀態帶 `categories`；沒有時代表是合併前存的，一次性併入舊的獨立金額篩選
 * （`taiwan-house-check.priceFilter`，只讀不寫、不刪）。
 */
export function loadSearchFilterFromStorage(
  storage: Pick<Storage, 'getItem'> | undefined = typeof window !== 'undefined' ? window.localStorage : undefined,
): BuildingSearchFilterState {
  const fallback = createDefaultSearchFilter();
  if (!storage) return fallback;
  try {
    const raw = storage.getItem(SEARCH_FILTER_STORAGE_KEY);
    const parsed = (raw ? JSON.parse(raw) : {}) as Partial<BuildingSearchFilterState>;
    const num = (v: unknown): number | null => (
      typeof v === 'number' && Number.isFinite(v) && v >= 0 ? v : null
    );
    const positiveNum = (v: unknown): number | null => (
      typeof v === 'number' && Number.isFinite(v) && v > 0 ? v : null
    );
    const next: BuildingSearchFilterState = {
      unitMin: num(parsed.unitMin),
      unitMax: num(parsed.unitMax),
      areaMin: num(parsed.areaMin),
      areaMax: num(parsed.areaMax),
      totalMin: num(parsed.totalMin),
      totalMax: num(parsed.totalMax),
      minScore: typeof parsed.minScore === 'number' && Number.isFinite(parsed.minScore) && parsed.minScore >= 0 && parsed.minScore <= 100
        ? parsed.minScore
        : null,
      ...readAgeSelection(parsed),
      rooms: Array.isArray(parsed.rooms) ? normalizeRooms(parsed.rooms) : [],
      post921Only: parsed.post921Only === true,
      newSeismic: parsed.newSeismic === true,
      hasManagementOnly: parsed.hasManagementOnly === true,
      categories: [...ALL_BUILDING_CATEGORIES],
      mrtMaxM: positiveNum(parsed.mrtMaxM),
      busMaxM: positiveNum(parsed.busMaxM),
      facilities: Array.isArray(parsed.facilities)
        ? FACILITY_IDS.filter((id) => (parsed.facilities as unknown[]).includes(id))
        : [],
      facilityDistanceM: positiveNum(parsed.facilityDistanceM) ?? DEFAULT_FACILITY_DISTANCE_M,
      excludeNimby: parsed.excludeNimby === true,
      excludeHazard: parsed.excludeHazard === true,
    };
    if (validateSearchFilter(next) !== null) return fallback;
    if (Array.isArray(parsed.categories)) {
      const valid = new Set<string>(ALL_BUILDING_CATEGORIES);
      next.categories = ALL_BUILDING_CATEGORIES.filter((c) => valid.has(c) && (parsed.categories as unknown[]).includes(c));
      return next;
    }
    return mergeLegacyPriceFilter(next, loadPriceFilterFromStorage(storage));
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

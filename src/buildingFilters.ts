/**
 * 棟層級篩選的單一入口（2026-12-19 篩選重新設計 PR 1）。
 *
 * 地圖視窗、頂部統計、行政區卡片過去各自組合「金額／房屋類型」與「搜尋面板條件」，
 * 組合方式不一致（行政區卡片只跟金額連動；頂部統計沒傳 cityId，評分口徑與地圖不同）。
 * 這裡收斂成一條管線：先金額／房屋類型，再搜尋面板條件（AND，語意與先前完全相同）。
 * 狀態（priceFilter／searchFilter）的合併留給後續 PR，此檔不改任何狀態形狀。
 */
import type { BuildingPointFeature, BuildingTransaction } from './buildingPointsTypes';
import { DISTRICT_CARD_MIN_SAMPLES } from './districtCardConfig';
import type { DistrictCardData } from './districtCardConfig';
import { filterBuildingFeatures, isPriceFilterActive, isPriceRangeActive } from './priceFilter';
import type { FilterBuildingsResult, PriceFilterState } from './priceFilter';
import { applyBuildingSearchFilter, isSearchFilterActive, matchesSearchPrice } from './searchFilter';
import type { BuildingSearchFilterState } from './searchFilter';

export type BuildingFilters = {
  /** 金額（單一基準）與房屋類型。 */
  price: PriceFilterState;
  /** 搜尋面板：單價／總價、評分、屋齡與完工時間、有管理組織。 */
  search: BuildingSearchFilterState;
};

export type BuildingFilterOptions = {
  includeTempleNimby: boolean;
  /** 評分下限以縣市分數為主；缺 cityId 會退回全國門檻，呼叫端務必一致傳入。 */
  cityId?: string | null;
};

export type BuildingFilterResult = FilterBuildingsResult & {
  excludedUnknownAgeCount: number;
};

export function isAnyBuildingFilterActive({ price, search }: BuildingFilters): boolean {
  return isPriceFilterActive(price) || isSearchFilterActive(search);
}

const intersectMin = (a: number | null, b: number | null): number | null => (a === null ? b : b === null ? a : Math.max(a, b));
const intersectMax = (a: number | null, b: number | null): number | null => (a === null ? b : b === null ? a : Math.min(a, b));

/**
 * 把金額範圍（單一基準）與搜尋面板的單價／總價合成同一組上下限（同一基準取交集）。
 * 兩處金額因此在交易層級只比對一次；先前兩階段各比一次，第二階段會用保留的
 * 完整交易陣列重算，把只符合其中一處條件的交易也算進 count／latest。
 */
export function mergePriceIntoSearch({ price, search }: BuildingFilters): BuildingSearchFilterState {
  if (!isPriceRangeActive(price)) return search;
  return price.basis === 'total'
    ? { ...search, totalMin: intersectMin(search.totalMin, price.minPrice), totalMax: intersectMax(search.totalMax, price.maxPrice) }
    : { ...search, unitMin: intersectMin(search.unitMin, price.minPrice), unitMax: intersectMax(search.unitMax, price.maxPrice) };
}

/**
 * 套用全部棟層級篩選：房屋類型先過濾（並計母體各類型棟數），
 * 其餘條件（含兩處金額）交給搜尋篩選於同一階段完成。
 * `categoryBuildingCounts` 維持以「篩選前母體」計，供房屋類型選項顯示各類型總棟數。
 */
export function applyBuildingFilters(
  features: readonly BuildingPointFeature[],
  filters: BuildingFilters,
  options: BuildingFilterOptions,
): BuildingFilterResult {
  const categoryStage = filterBuildingFeatures(features, { ...filters.price, minPrice: null, maxPrice: null });
  const searched = applyBuildingSearchFilter(categoryStage.filteredFeatures, mergePriceIntoSearch(filters), options);
  return {
    filteredFeatures: searched.filteredFeatures,
    matchedBuildingCount: searched.matchedBuildingCount,
    matchedTransactionCount: searched.matchedTransactionCount,
    categoryBuildingCounts: categoryStage.categoryBuildingCounts,
    excludedUnknownAgeCount: searched.excludedUnknownAgeCount,
  };
}

/** 交易層級金額條件：金額範圍（單一基準）與搜尋面板單價／總價同時符合。 */
export function matchesTransactionFilters(tx: BuildingTransaction, filters: BuildingFilters): boolean {
  return matchesSearchPrice(tx, mergePriceIntoSearch(filters));
}

/**
 * 有任何條件啟用時，以「通過全部條件的棟」與其「符合金額條件的交易」
 * 重算行政區均價與樣本數（隱藏 YoY）；沒有條件時回傳原卡片。
 * `filteredFeatures` 為 `applyBuildingFilters` 的結果（已含棟層級條件）。
 */
export function recomputeFilteredDistrictCards(
  baseCards: readonly DistrictCardData[],
  filteredFeatures: readonly BuildingPointFeature[],
  filters: BuildingFilters,
): DistrictCardData[] {
  if (!isAnyBuildingFilterActive(filters)) return [...baseCards];

  const byDistrict = new Map<string, { sumUnitWan: number; count: number }>();
  for (const f of filteredFeatures) {
    const district = f.properties.district;
    let bucket = byDistrict.get(district);
    if (!bucket) {
      bucket = { sumUnitWan: 0, count: 0 };
      byDistrict.set(district, bucket);
    }
    for (const tx of f.properties.transactions) {
      if (!matchesTransactionFilters(tx, filters)) continue;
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

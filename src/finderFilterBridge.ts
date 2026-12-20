/**
 * 條件找房表單與統一篩選狀態（searchFilter）之間的轉換（2026-12-19 篩選重新設計 PR 2b-1）。
 *
 * 條件只有一份：地圖即時篩選用 searchFilter，推薦前 10 名用由它導出的 FinderCriteria，
 * 外加「搜尋範圍」（縣市清單，只影響推薦、不影響地圖）。舊表單仍以 FinderCriteria 讀寫，
 * 經由這裡轉成 searchFilter，畫面不必同時改。
 */
import type { FinderCriteria } from './conditionFinder';
import { createDefaultFinderCriteria } from './conditionFinder';
import { isEmbeddedFacilityId } from './livabilityConditions';
import type { BuildingSearchFilterState } from './searchFilter';

/** 統一篩選 → 條件找房條件。寺廟計分偏好由設定頁決定，不屬於篩選條件。 */
export function finderCriteriaFromSearchFilter(
  filter: BuildingSearchFilterState,
  cities: readonly string[],
  includeTempleNimby: boolean,
): FinderCriteria {
  return {
    ...createDefaultFinderCriteria(),
    cities: [...cities],
    unitPriceMin: filter.unitMin,
    unitPriceMax: filter.unitMax,
    totalPriceMin: filter.totalMin,
    totalPriceMax: filter.totalMax,
    minScore: filter.minScore,
    categories: [...filter.categories],
    hasManagementOnly: filter.hasManagementOnly,
    mrtMaxM: filter.mrtMaxM,
    busMaxM: filter.busMaxM,
    facilities: [...filter.facilities],
    facilityDistanceM: filter.facilityDistanceM,
    ageMin: filter.ageMin,
    ageMax: filter.ageMax,
    ageRangeCustom: filter.ageRangeCustom,
    post921: filter.post921Only,
    newSeismic: filter.newSeismic,
    excludeNimby: filter.excludeNimby,
    excludeHazard: filter.excludeHazard,
    includeTempleNimby,
  };
}

/**
 * 條件找房表單的修改 → 統一篩選。只覆寫表單有的欄位；
 * 表單沒有的條件（價格下限、評分、房屋類型、有管理組織）維持原值。
 * 周邊資料型設施（學校、市場、藥局、超商）尚未支援即時篩選，這裡一律略過。
 */
export function applyFinderCriteriaToSearchFilter(
  filter: BuildingSearchFilterState,
  criteria: FinderCriteria,
): BuildingSearchFilterState {
  return {
    ...filter,
    unitMax: criteria.unitPriceMax,
    totalMax: criteria.totalPriceMax,
    mrtMaxM: criteria.mrtMaxM,
    busMaxM: criteria.busMaxM,
    facilities: criteria.facilities.filter(isEmbeddedFacilityId),
    facilityDistanceM: criteria.facilityDistanceM,
    ageMin: criteria.ageMin,
    ageMax: criteria.ageMax,
    ageRangeCustom: criteria.ageRangeCustom,
    post921Only: criteria.post921,
    newSeismic: criteria.newSeismic,
    excludeNimby: criteria.excludeNimby,
    excludeHazard: criteria.excludeHazard,
  };
}

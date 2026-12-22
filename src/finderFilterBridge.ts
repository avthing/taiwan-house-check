/**
 * 統一篩選狀態（searchFilter）導出條件找房條件（2026-12-19 篩選重新設計 PR 2b-1／2b-2）。
 *
 * 條件只有一份：地圖即時篩選用 searchFilter，推薦前 10 名用由它導出的 FinderCriteria，
 * 外加「搜尋範圍」（縣市清單，只影響推薦、不影響地圖）。面板直接改 searchFilter，這裡只做單向導出。
 */
import type { FinderCriteria } from './conditionFinder';
import { createDefaultFinderCriteria } from './conditionFinder';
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
    areaMin: filter.areaMin,
    areaMax: filter.areaMax,
    rooms: [...filter.rooms],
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

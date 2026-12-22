/**
 * 棟層級篩選的單一入口（2026-12-19 篩選重新設計 PR 1，2a 起只剩一份篩選狀態）。
 *
 * 地圖視窗、頂部統計、行政區卡片都走這裡，評分口徑與金額比對只有一種做法。
 */
import type { BuildingCategory, BuildingPointFeature } from './buildingPointsTypes';
import { DISTRICT_CARD_MIN_SAMPLES } from './districtCardConfig';
import type { DistrictCardData } from './districtCardConfig';
import { applyBuildingSearchFilter, hasPriceCondition, isSearchFilterActive, matchesSearchPrice } from './searchFilter';
import type { BuildingSearchFilterState } from './searchFilter';
import type { FacilityIndexes } from './livabilityConditions';

export type BuildingFilterOptions = {
  /** 學校、市場、超商、藥局的周邊索引；缺的項目不套用。 */
  facilityIndexes?: FacilityIndexes;
  includeTempleNimby: boolean;
  /** 評分下限以縣市分數為主；缺 cityId 會退回全國門檻，呼叫端務必一致傳入。 */
  cityId?: string | null;
};

export type BuildingFilterResult = {
  filteredFeatures: BuildingPointFeature[];
  matchedBuildingCount: number;
  matchedTransactionCount: number;
  /** 篩選前母體中各房屋類型的總棟數（供房屋類型選項顯示）。 */
  categoryBuildingCounts: Record<BuildingCategory, number>;
  excludedUnknownAgeCount: number;
};

/** 套用全部棟層級篩選；類型棟數維持以「篩選前母體」計。 */
export function applyBuildingFilters(
  features: readonly BuildingPointFeature[],
  filter: BuildingSearchFilterState,
  options: BuildingFilterOptions,
): BuildingFilterResult {
  const categoryBuildingCounts: Record<BuildingCategory, number> = {
    highrise: 0, midrise: 0, apartment: 0, townhouse: 0, other: 0,
  };
  for (const f of features) {
    const cat = f.properties.buildingCategory ?? 'other';
    categoryBuildingCounts[cat] = (categoryBuildingCounts[cat] ?? 0) + 1;
  }
  return { ...applyBuildingSearchFilter(features, filter, options), categoryBuildingCounts };
}

/**
 * 有任何條件啟用時，以「通過全部條件的棟」與其「符合金額與坪數條件的交易」
 * 重算行政區均價與樣本數（隱藏 YoY）；沒有條件時回傳原卡片。
 * `filteredFeatures` 為 `applyBuildingFilters` 的結果（已含棟層級條件）。
 */
export function recomputeFilteredDistrictCards(
  baseCards: readonly DistrictCardData[],
  filteredFeatures: readonly BuildingPointFeature[],
  filter: BuildingSearchFilterState,
): DistrictCardData[] {
  if (!isSearchFilterActive(filter)) return [...baseCards];

  const priceActive = hasPriceCondition(filter);
  const byDistrict = new Map<string, { sumUnitWan: number; count: number }>();
  for (const f of filteredFeatures) {
    const district = f.properties.district;
    let bucket = byDistrict.get(district);
    if (!bucket) {
      bucket = { sumUnitWan: 0, count: 0 };
      byDistrict.set(district, bucket);
    }
    for (const tx of f.properties.transactions) {
      if (priceActive && !matchesSearchPrice(tx, filter)) continue;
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

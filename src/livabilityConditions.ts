/**
 * 環境條件（交通、附近設施、嫌惡、災害）的共用判斷（2026-12-19 篩選重新設計 PR 2b-1）。
 *
 * 地圖即時篩選（searchFilter）與條件找房（推薦前 10 名）共用同一份判斷，
 * 兩邊的口徑只有一種；距離與扣分都取自逐棟內嵌量測，不改任何評分公式。
 */
import {
  nimbyGroupDistances,
  nimbyGroupedDeduction,
  nimbyGroupedDeductionWithTemple,
  totalHazardDeduction,
} from './livabilityScore';
import type { LivabilityMeasurements } from './livabilityScore';

/** 可勾選的附近設施（地圖即時篩選與推薦前 10 名共用）（逐項勾，勾了表示該設施須在設施距離內）。 */
export type FinderFacilityId =
  | 'school'
  | 'park'
  | 'market'
  | 'hospital'
  | 'clinic'
  | 'pharmacy'
  | 'store';

export const FINDER_FACILITY_LIST: readonly {
  id: FinderFacilityId;
  label: string;
  /** 距離來源：'embedded' 取逐棟量測；'poi' 取各市 POI GeoJSON 現算。 */
  source: 'embedded' | 'poi';
  /** POI 來源的圖層 id（source 為 'poi' 時）。 */
  poiLayerId?: string;
  /** POI GeoJSON 內 subcategory 須等於此值才算該設施（未指定則全取）。 */
  poiSubcategory?: string;
}[] = [
  { id: 'school', label: '學校', source: 'poi', poiLayerId: 'poi-schools', poiSubcategory: '學校' },
  { id: 'park', label: '公園', source: 'embedded' },
  { id: 'market', label: '市場', source: 'poi', poiLayerId: 'poi-stores', poiSubcategory: '傳統市場' },
  { id: 'hospital', label: '醫院', source: 'embedded' },
  { id: 'clinic', label: '診所', source: 'embedded' },
  { id: 'pharmacy', label: '藥局', source: 'poi', poiLayerId: 'poi-pharmacy' },
  { id: 'store', label: '超商', source: 'poi', poiLayerId: 'poi-stores', poiSubcategory: '便利商店' },
] as const;

export const FINDER_FACILITY_MAP: Readonly<Record<FinderFacilityId, (typeof FINDER_FACILITY_LIST)[number]>> =
  Object.fromEntries(FINDER_FACILITY_LIST.map((f) => [f.id, f])) as Readonly<
    Record<FinderFacilityId, (typeof FINDER_FACILITY_LIST)[number]>
  >;

/** 距離已內嵌在逐棟量測的設施；其餘要載入周邊地點資料現算。 */
export type EmbeddedFacilityId = 'park' | 'hospital' | 'clinic';

export const FACILITY_IDS: readonly FinderFacilityId[] = FINDER_FACILITY_LIST.map((f) => f.id);

/** 周邊地點索引：回傳 maxDistanceM 內最近距離，沒有則 null（PoiGridIndex 即符合）。 */
export type FacilityIndexes = ReadonlyMap<
  FinderFacilityId,
  { nearestDistanceM(center: [number, number], maxDistanceM: number): number | null }
>;

/** 附近設施距離的預設值（公尺）。 */
export const DEFAULT_FACILITY_DISTANCE_M = 500;

/** 天災合計扣分達此值以上視為災害高風險區（淹水＋四種災害共用上限 −20；−4／−1 保留）。 */
export const HAZARD_EXCLUDE_THRESHOLD = 8;

export function isEmbeddedFacilityId(value: unknown): value is EmbeddedFacilityId {
  return value === 'park' || value === 'hospital' || value === 'clinic';
}

/** 由逐棟量測取出的環境事實（距離單位公尺；缺資料為 null）。 */
export type LivabilityFacts = {
  mrtDistanceM: number | null;
  busDistanceM: number | null;
  parkDistanceM: number | null;
  hospitalDistanceM: number | null;
  clinicDistanceM: number | null;
  /** 計分嫌惡扣分（0–15；寺廟計分開啟時為列入寺廟後的版本）。 */
  nimbyDeduction: number;
  /** 天災合計扣分（0–20）。 */
  hazardDeduction: number;
};

export function livabilityFactsFromMeasurements(
  m: LivabilityMeasurements,
  includeTempleNimby: boolean,
): LivabilityFacts {
  const groups = nimbyGroupDistances(m.nimby);
  return {
    mrtDistanceM: m.transit.mrtDistanceM ?? null,
    busDistanceM: m.transit.busDistanceM ?? null,
    parkDistanceM: m.park.nearestDistanceM ?? null,
    hospitalDistanceM: m.medical.hospitalDistanceM ?? null,
    clinicDistanceM: m.medical.clinicDistanceM ?? null,
    nimbyDeduction: includeTempleNimby
      ? nimbyGroupedDeductionWithTemple(groups.standardDistanceM, groups.towerDistanceM, groups.templeDistanceM)
      : nimbyGroupedDeduction(groups.standardDistanceM, groups.towerDistanceM),
    hazardDeduction: totalHazardDeduction(m.hazard),
  };
}

export function embeddedFacilityDistanceM(facts: LivabilityFacts, facility: EmbeddedFacilityId): number | null {
  if (facility === 'park') return facts.parkDistanceM;
  if (facility === 'hospital') return facts.hospitalDistanceM;
  return facts.clinicDistanceM;
}

export type LivabilityConditions<FacilityId extends string = EmbeddedFacilityId> = {
  /** 捷運出入口距離上限（公尺），null＝不限。 */
  mrtMaxM: number | null;
  /** 公車站距離上限（公尺），null＝不限。 */
  busMaxM: number | null;
  /** 附近要有的設施（AND：每一項都須在設施距離內）。 */
  facilities: readonly FacilityId[];
  facilityDistanceM: number;
  /** 排除 500m 內有計分嫌惡設施的地點。 */
  excludeNimby: boolean;
  /** 排除天災合計扣分達 {@link HAZARD_EXCLUDE_THRESHOLD} 以上的地點。 */
  excludeHazard: boolean;
};

export function hasLivabilityConditions(c: LivabilityConditions<string>): boolean {
  return c.mrtMaxM !== null || c.busMaxM !== null || c.facilities.length > 0 || c.excludeNimby || c.excludeHazard;
}

/**
 * 單一建物是否符合環境條件（全數 AND；交通的捷運／公車兩項皆填時為 OR——
 * 「交通便利」是單一維度的兩種達成方式，任一達標即算便利）。
 * 設施距離由呼叫端提供（內嵌量測或周邊資料現算），缺資料一律視為不符合。
 */
export function matchesLivabilityConditions<FacilityId extends string>(
  facts: Pick<LivabilityFacts, 'mrtDistanceM' | 'busDistanceM' | 'nimbyDeduction'> & { hazardDeduction?: number },
  conditions: LivabilityConditions<FacilityId>,
  facilityDistanceM: (facility: FacilityId) => number | null,
): boolean {
  const { mrtMaxM, busMaxM } = conditions;
  if (mrtMaxM !== null || busMaxM !== null) {
    const mrtOk = mrtMaxM !== null && facts.mrtDistanceM !== null && facts.mrtDistanceM <= mrtMaxM;
    const busOk = busMaxM !== null && facts.busDistanceM !== null && facts.busDistanceM <= busMaxM;
    if (!mrtOk && !busOk) return false;
  }
  for (const facility of conditions.facilities) {
    const distance = facilityDistanceM(facility);
    if (distance === null || distance > conditions.facilityDistanceM) return false;
  }
  if (conditions.excludeNimby && facts.nimbyDeduction > 0) return false;
  if (conditions.excludeHazard && (facts.hazardDeduction ?? 0) >= HAZARD_EXCLUDE_THRESHOLD) return false;
  return true;
}

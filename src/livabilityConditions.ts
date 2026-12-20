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

/** 即時篩選目前支援的附近設施（逐棟量測已內嵌；學校、市場、藥局、超商要查周邊資料，另案處理）。 */
export type EmbeddedFacilityId = 'park' | 'hospital' | 'clinic';

export const EMBEDDED_FACILITY_IDS: readonly EmbeddedFacilityId[] = ['park', 'hospital', 'clinic'];

export const EMBEDDED_FACILITY_LABELS: Readonly<Record<EmbeddedFacilityId, string>> = {
  park: '公園',
  hospital: '醫院',
  clinic: '診所',
};

/** 附近設施距離的預設值（公尺）。 */
export const DEFAULT_FACILITY_DISTANCE_M = 500;

/** 天災合計扣分達此值以上視為災害高風險區（淹水＋四種災害共用上限 −20；−4／−1 保留）。 */
export const HAZARD_EXCLUDE_THRESHOLD = 8;

export function isEmbeddedFacilityId(value: unknown): value is EmbeddedFacilityId {
  return typeof value === 'string' && (EMBEDDED_FACILITY_IDS as readonly string[]).includes(value);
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

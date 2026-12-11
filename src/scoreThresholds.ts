/**
 * 雙分數門檻表（2026-12-11 Barry 拍板：全國分數＋縣市分數）。
 *
 * - 全國分數：現有公式與門檻不動（NATIONAL_SCORE_THRESHOLDS 即原寫死常數）。
 * - 縣市分數：等百分位錨定——每市級距切點落在與臺北切點相同的百分位上，
 *   分數階梯與加權公式不動；四個加分面向（交通／生活／醫療／公園）全校正、全量校正；
 *   災害／嫌惡扣分不校正。臺北門檻表＝全國門檻，臺北雙分數恆等。
 * - 門檻表獨立版控（cityScoreThresholds.generated.ts，由
 *   scripts/calibrate-score-thresholds.ts 產出）：日常資料更新沿用凍結門檻，
 *   重校正僅在資料源／公式重大變更時手動跑腳本、走 PR 附差異報告。
 * - 基隆無逐棟資料，縣市分數無資料（null），不補零、不用鄰市門檻冒充。
 */
import {
  CITY_SCORE_THRESHOLDS,
  SCORE_THRESHOLD_CALIBRATED_AT,
  SCORE_THRESHOLD_SOURCE_RELEASE,
  SCORE_THRESHOLD_VERSION,
} from './cityScoreThresholds.generated';

export {
  CITY_SCORE_THRESHOLDS,
  SCORE_THRESHOLD_CALIBRATED_AT,
  SCORE_THRESHOLD_SOURCE_RELEASE,
  SCORE_THRESHOLD_VERSION,
};

/** 距離衰減門檻：distanceM ≤ fullAtM 得滿分，≥ zeroAtM 得 0，中間線性。 */
export type DecayThreshold = {
  fullAtM: number;
  zeroAtM: number;
};

/** 家數級距：count ≤ maxCount 得 points（級距由小到大，末級 maxCount 為 Infinity）。 */
export type CountBand = {
  maxCount: number;
  points: number;
};

/** 單一口徑（全國或某縣市）的四面向門檻。加分級距（台鐵／高鐵／轉運／單車／公車）不校正，不在此表。 */
export type ScoreThresholds = {
  /** 捷運主分衰減（有捷運城市）。 */
  transitMrt: DecayThreshold;
  /** 公車主分衰減（無捷運城市 bus-primary）。 */
  transitBus: DecayThreshold;
  /** 生活機能：500m 內商店家數級距。 */
  livingBands: readonly CountBand[];
  /** 醫療衰減與診所折算率。 */
  medical: DecayThreshold & { clinicFactor: number };
  /** 公園最近距離衰減。 */
  parkDistance: DecayThreshold;
  /** 公園 800m 內處數級距。 */
  parkCountBands: readonly CountBand[];
};

/** 全國門檻＝現有公式門檻（2026-12-08 臺北實測校正版），全國分數永遠用此表。 */
export const NATIONAL_SCORE_THRESHOLDS: ScoreThresholds = {
  transitMrt: { fullAtM: 300, zeroAtM: 2000 },
  transitBus: { fullAtM: 100, zeroAtM: 1000 },
  livingBands: [
    { maxCount: 0, points: 0 },
    { maxCount: 4, points: 20 },
    { maxCount: 8, points: 40 },
    { maxCount: 13, points: 60 },
    { maxCount: 20, points: 78 },
    { maxCount: 30, points: 92 },
    { maxCount: Number.POSITIVE_INFINITY, points: 100 },
  ],
  medical: { fullAtM: 500, zeroAtM: 3000, clinicFactor: 0.85 },
  parkDistance: { fullAtM: 150, zeroAtM: 1000 },
  parkCountBands: [
    { maxCount: 0, points: 0 },
    { maxCount: 3, points: 25 },
    { maxCount: 6, points: 45 },
    { maxCount: 10, points: 65 },
    { maxCount: 15, points: 82 },
    { maxCount: 20, points: 92 },
    { maxCount: Number.POSITIVE_INFINITY, points: 100 },
  ],
};

export type CityScoreThresholdEntry = {
  thresholds: ScoreThresholds;
  /** 校正樣本棟數。 */
  sampleCount: number;
};

/**
 * 取縣市分數門檻；基隆（無逐棟資料）與未知城市回傳 null（縣市分數無資料）。
 * 臺北回傳全國門檻（雙分數恆等）。
 */
export function getCityScoreThresholds(cityId: string | null | undefined): ScoreThresholds | null {
  if (!cityId) return null;
  if (cityId === 'taipei') return NATIONAL_SCORE_THRESHOLDS;
  return CITY_SCORE_THRESHOLDS[cityId]?.thresholds ?? null;
}

/** 該城市是否有縣市分數（基隆與未知城市為 false）。 */
export function hasCityScore(cityId: string | null | undefined): boolean {
  return getCityScoreThresholds(cityId) !== null;
}

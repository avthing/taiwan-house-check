/**
 * 縣市分數門檻表（等百分位錨定校正產物，勿手改）。
 * 由 scripts/calibrate-score-thresholds.ts 產出；重校正須走 PR 附差異報告。
 * 臺北門檻＝全國門檻（scoreThresholds.ts 直接回傳），基隆無逐棟資料不列入。
 */
import type { CityScoreThresholdEntry } from './scoreThresholds';

/** 門檻表版本（建置端內嵌於逐棟與區平均，前端據此判斷資料包是否已更新）。 */
export const SCORE_THRESHOLD_VERSION = 'dual-score-v1-20261211';
/** 校正日期。 */
export const SCORE_THRESHOLD_CALIBRATED_AT = '2026-12-11';
/** 校正來源 release（逐棟量測分布）。 */
export const SCORE_THRESHOLD_SOURCE_RELEASE = '20261206';

export const CITY_SCORE_THRESHOLDS: Readonly<Record<string, CityScoreThresholdEntry>> = {
  newtaipei: {
    sampleCount: 13980,
    thresholds: {
      transitMrt: { fullAtM: 569, zeroAtM: 3793.33 },
      transitBus: { fullAtM: 100, zeroAtM: 1000 },
      livingBands: [
        { maxCount: 0, points: 0 },
        { maxCount: 2, points: 20 },
        { maxCount: 5, points: 40 },
        { maxCount: 10, points: 60 },
        { maxCount: 16, points: 78 },
        { maxCount: 26, points: 92 },
        { maxCount: Number.POSITIVE_INFINITY, points: 100 },
      ],
      medical: { fullAtM: 805.76, zeroAtM: 4834.56, clinicFactor: 0.85 },
      parkDistance: { fullAtM: 407, zeroAtM: 2713.33 },
      parkCountBands: [
        { maxCount: 0, points: 0 },
        { maxCount: 0.01, points: 25 },
        { maxCount: 0.02, points: 45 },
        { maxCount: 1, points: 65 },
        { maxCount: 4, points: 82 },
        { maxCount: 8, points: 92 },
        { maxCount: Number.POSITIVE_INFINITY, points: 100 },
      ],
    },
  },
  taoyuan: {
    sampleCount: 8434,
    thresholds: {
      transitMrt: { fullAtM: 1200, zeroAtM: 8000 },
      transitBus: { fullAtM: 100, zeroAtM: 1000 },
      livingBands: [
        { maxCount: 0, points: 0 },
        { maxCount: 0.01, points: 20 },
        { maxCount: 2, points: 40 },
        { maxCount: 6, points: 60 },
        { maxCount: 11, points: 78 },
        { maxCount: 18, points: 92 },
        { maxCount: Number.POSITIVE_INFINITY, points: 100 },
      ],
      medical: { fullAtM: 1735.06, zeroAtM: 10410.36, clinicFactor: 0.85 },
      parkDistance: { fullAtM: 217, zeroAtM: 1446.67 },
      parkCountBands: [
        { maxCount: 0, points: 0 },
        { maxCount: 0.01, points: 25 },
        { maxCount: 1, points: 45 },
        { maxCount: 3, points: 65 },
        { maxCount: 8, points: 82 },
        { maxCount: 13, points: 92 },
        { maxCount: Number.POSITIVE_INFINITY, points: 100 },
      ],
    },
  },
  taichung: {
    sampleCount: 5763,
    thresholds: {
      transitMrt: { fullAtM: 1090, zeroAtM: 7266.67 },
      transitBus: { fullAtM: 100, zeroAtM: 1000 },
      livingBands: [
        { maxCount: 0, points: 0 },
        { maxCount: 2, points: 20 },
        { maxCount: 4, points: 40 },
        { maxCount: 6, points: 60 },
        { maxCount: 10, points: 78 },
        { maxCount: 16, points: 92 },
        { maxCount: Number.POSITIVE_INFINITY, points: 100 },
      ],
      medical: { fullAtM: 727.16, zeroAtM: 4362.96, clinicFactor: 0.85 },
      parkDistance: { fullAtM: 219, zeroAtM: 1460 },
      parkCountBands: [
        { maxCount: 0, points: 0 },
        { maxCount: 0.01, points: 25 },
        { maxCount: 2, points: 45 },
        { maxCount: 5, points: 65 },
        { maxCount: 9, points: 82 },
        { maxCount: 13, points: 92 },
        { maxCount: Number.POSITIVE_INFINITY, points: 100 },
      ],
    },
  },
  tainan: {
    sampleCount: 4027,
    thresholds: {
      transitMrt: { fullAtM: 300, zeroAtM: 2000 },
      transitBus: { fullAtM: 114, zeroAtM: 1140 },
      livingBands: [
        { maxCount: 0, points: 0 },
        { maxCount: 0.01, points: 20 },
        { maxCount: 1, points: 40 },
        { maxCount: 3, points: 60 },
        { maxCount: 6, points: 78 },
        { maxCount: 11, points: 92 },
        { maxCount: Number.POSITIVE_INFINITY, points: 100 },
      ],
      medical: { fullAtM: 1755, zeroAtM: 10530, clinicFactor: 0.85 },
      parkDistance: { fullAtM: 273, zeroAtM: 1820 },
      parkCountBands: [
        { maxCount: 0, points: 0 },
        { maxCount: 0.01, points: 25 },
        { maxCount: 0.02, points: 45 },
        { maxCount: 2, points: 65 },
        { maxCount: 8, points: 82 },
        { maxCount: 14, points: 92 },
        { maxCount: Number.POSITIVE_INFINITY, points: 100 },
      ],
    },
  },
  kaohsiung: {
    sampleCount: 7209,
    thresholds: {
      transitMrt: { fullAtM: 731.28, zeroAtM: 4875.2 },
      transitBus: { fullAtM: 100, zeroAtM: 1000 },
      livingBands: [
        { maxCount: 0, points: 0 },
        { maxCount: 1, points: 20 },
        { maxCount: 2, points: 40 },
        { maxCount: 4, points: 60 },
        { maxCount: 7, points: 78 },
        { maxCount: 11, points: 92 },
        { maxCount: Number.POSITIVE_INFINITY, points: 100 },
      ],
      medical: { fullAtM: 1241.78, zeroAtM: 7450.68, clinicFactor: 0.85 },
      parkDistance: { fullAtM: 253, zeroAtM: 1686.67 },
      parkCountBands: [
        { maxCount: 0, points: 0 },
        { maxCount: 0.01, points: 25 },
        { maxCount: 1, points: 45 },
        { maxCount: 3, points: 65 },
        { maxCount: 7, points: 82 },
        { maxCount: 11, points: 92 },
        { maxCount: Number.POSITIVE_INFINITY, points: 100 },
      ],
    },
  },
  hsinchucity: {
    sampleCount: 1178,
    thresholds: {
      transitMrt: { fullAtM: 300, zeroAtM: 2000 },
      transitBus: { fullAtM: 89, zeroAtM: 890 },
      livingBands: [
        { maxCount: 0, points: 0 },
        { maxCount: 1, points: 20 },
        { maxCount: 4, points: 40 },
        { maxCount: 8, points: 60 },
        { maxCount: 12, points: 78 },
        { maxCount: 19, points: 92 },
        { maxCount: Number.POSITIVE_INFINITY, points: 100 },
      ],
      medical: { fullAtM: 1485.97, zeroAtM: 8915.82, clinicFactor: 0.85 },
      parkDistance: { fullAtM: 218, zeroAtM: 1453.33 },
      parkCountBands: [
        { maxCount: 0, points: 0 },
        { maxCount: 0.01, points: 25 },
        { maxCount: 1, points: 45 },
        { maxCount: 5, points: 65 },
        { maxCount: 11, points: 82 },
        { maxCount: 18, points: 92 },
        { maxCount: Number.POSITIVE_INFINITY, points: 100 },
      ],
    },
  },
  hsinchucounty: {
    sampleCount: 1578,
    thresholds: {
      transitMrt: { fullAtM: 300, zeroAtM: 2000 },
      transitBus: { fullAtM: 113, zeroAtM: 1130 },
      livingBands: [
        { maxCount: 0, points: 0 },
        { maxCount: 0.01, points: 20 },
        { maxCount: 2, points: 40 },
        { maxCount: 4, points: 60 },
        { maxCount: 9, points: 78 },
        { maxCount: 16, points: 92 },
        { maxCount: Number.POSITIVE_INFINITY, points: 100 },
      ],
      medical: { fullAtM: 1640.68, zeroAtM: 9844.08, clinicFactor: 0.85 },
      parkDistance: { fullAtM: 222, zeroAtM: 1480 },
      parkCountBands: [
        { maxCount: 0, points: 0 },
        { maxCount: 0.01, points: 25 },
        { maxCount: 0.02, points: 45 },
        { maxCount: 2, points: 65 },
        { maxCount: 10, points: 82 },
        { maxCount: 16, points: 92 },
        { maxCount: Number.POSITIVE_INFINITY, points: 100 },
      ],
    },
  },
};

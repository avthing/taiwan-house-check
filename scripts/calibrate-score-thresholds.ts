/**
 * 縣市分數門檻校正（等百分位錨定，2026-12-11 Barry 拍板）。
 *
 * 方法：每市級距切點落在與臺北切點相同的百分位上，分數階梯與加權公式不動；
 * 四個加分面向（交通／生活／醫療／公園）全校正、全量校正；災害／嫌惡扣分不校正。
 * - 家數級距（生活／公園處數）：切點＝該市家數分布在「臺北切點 CDF」處的分位數，
 *   0 家＝0 分固定不校正，切點強制嚴格遞增（最小間隔 0.01，家數為整數不影響判定）。
 * - 距離衰減（交通主分／醫療／公園距離）：滿分點＝該市距離分布在「臺北滿分點 CDF」處
 *   的分位數，夾限於全國滿分點的 0.4–4 倍（避免尾端錨定爆走：如臺北醫療 500m
 *   已達 78.7 百分位）；歸零點維持全國歸零／滿分比例。
 * - 交通主分距離：有捷運城市取捷運出入口距離，無捷運城市取公車站距離，
 *   錨點皆為臺北捷運距離 CDF（300m 處 28.57 百分位）。
 * - 臺北門檻＝全國門檻（雙分數恆等），不產出臺北條目；基隆無逐棟資料，不產出。
 *
 * 門檻表凍結版控：日常資料更新沿用；重校正僅在資料源／公式重大變更時手動執行本腳本、
 * 走 PR 附差異報告（新舊門檻與各市中位數變化）。
 *
 * 用法：node scripts/calibrate-score-thresholds.ts <bundlesDir>
 *   bundlesDir 下每市一個子目錄（taipei/、newtaipei/…），內含 price-points/*.geojson
 *   （逐棟 livability.measurements）。產出覆寫 src/cityScoreThresholds.generated.ts，
 *   並印出各市樣本數與門檻摘要。
 */
import { readdir, readFile, writeFile } from 'node:fs/promises';
import path from 'node:path';
import { pathToFileURL } from 'node:url';
import { NATIONAL_SCORE_THRESHOLDS } from '../src/scoreThresholds.ts';
import type { CountBand, DecayThreshold, ScoreThresholds } from '../src/scoreThresholds.ts';
import type { LivabilityMeasurements } from '../src/livabilityScore.ts';

/** 滿分點夾限倍率（相對全國滿分點）。 */
export const FULL_AT_CLAMP_MIN_RATIO = 0.4;
export const FULL_AT_CLAMP_MAX_RATIO = 4;
/** 家數切點嚴格遞增最小間隔。 */
export const BAND_MIN_GAP = 0.01;

const CITY_IDS = [
  'taipei', 'newtaipei', 'taoyuan', 'taichung', 'tainan',
  'kaohsiung', 'hsinchucity', 'hsinchucounty', 'keelung',
] as const;

/** 經驗 CDF：values 中 ≤ x 的比例。 */
export function cdfAt(values: readonly number[], x: number): number {
  if (values.length === 0) return 0;
  let count = 0;
  for (const v of values) if (v <= x) count += 1;
  return count / values.length;
}

/** 線性內插分位數（p 介於 0–1）。 */
export function quantileAt(values: readonly number[], p: number): number {
  if (values.length === 0) return 0;
  const sorted = [...values].sort((a, b) => a - b);
  const idx = (sorted.length - 1) * Math.min(1, Math.max(0, p));
  const lo = Math.floor(idx);
  const hi = Math.min(lo + 1, sorted.length - 1);
  return sorted[lo] + (sorted[hi] - sorted[lo]) * (idx - lo);
}

const round2 = (v: number): number => Math.round(v * 100) / 100;

/**
 * 距離衰減門檻錨定：滿分點取同百分位距離並夾限，歸零點維持全國比例。
 * anchorCdf 為臺北滿分點在臺北距離分布的 CDF。
 */
export function anchorDecayThreshold(
  cityDistances: readonly number[],
  anchorCdf: number,
  national: DecayThreshold,
): DecayThreshold {
  const rawFull = quantileAt(cityDistances, anchorCdf);
  const fullAtM = round2(Math.min(
    national.fullAtM * FULL_AT_CLAMP_MAX_RATIO,
    Math.max(national.fullAtM * FULL_AT_CLAMP_MIN_RATIO, rawFull),
  ));
  const zeroAtM = round2(fullAtM * (national.zeroAtM / national.fullAtM));
  return { fullAtM, zeroAtM };
}

/**
 * 家數級距錨定：除首級（0 家＝0 分固定）與末級（Infinity）外，
 * 切點取該市家數分布在臺北切點 CDF 處的分位數，強制嚴格遞增。
 */
export function anchorCountBands(
  cityCounts: readonly number[],
  taipeiCounts: readonly number[],
  nationalBands: readonly CountBand[],
): CountBand[] {
  const bands: CountBand[] = [];
  let prev = Number.NEGATIVE_INFINITY;
  for (let i = 0; i < nationalBands.length; i += 1) {
    const band = nationalBands[i];
    let maxCount: number;
    if (i === 0) {
      maxCount = 0; // 0 家＝0 分固定不校正
    } else if (!Number.isFinite(band.maxCount)) {
      maxCount = Number.POSITIVE_INFINITY;
    } else {
      const cdf = cdfAt(taipeiCounts, band.maxCount);
      maxCount = round2(quantileAt(cityCounts, cdf));
      if (maxCount <= prev) maxCount = round2(prev + BAND_MIN_GAP);
    }
    bands.push({ maxCount, points: band.points });
    if (Number.isFinite(maxCount)) prev = maxCount;
  }
  return bands;
}

type MeasurementSeries = {
  /** 交通主分距離（有捷運取捷運、無捷運取公車）。 */
  transitMainDistance: number[];
  livingCount: number[];
  medicalNearestDistance: number[];
  parkDistance: number[];
  parkCount: number[];
};

function seriesOf(measurements: readonly LivabilityMeasurements[]): MeasurementSeries {
  const notNull = (values: (number | null | undefined)[]): number[] =>
    values.filter((v): v is number => typeof v === 'number' && Number.isFinite(v));
  return {
    transitMainDistance: notNull(measurements.map((m) => (
      m.transit.busPrimary ? m.transit.busDistanceM : m.transit.mrtDistanceM
    ))),
    livingCount: measurements.map((m) => m.living.storeCount500),
    medicalNearestDistance: notNull(measurements.map((m) => m.medical.nearestDistanceM)),
    parkDistance: notNull(measurements.map((m) => m.park.nearestDistanceM)),
    parkCount: measurements.map((m) => m.park.count800),
  };
}

/** 由臺北與目標城市量測產出該市門檻（純函式，供測試與 CLI 共用）。 */
export function calibrateCityThresholds(
  taipeiMeasurements: readonly LivabilityMeasurements[],
  cityMeasurements: readonly LivabilityMeasurements[],
  cityBusPrimary: boolean,
): ScoreThresholds {
  const tp = seriesOf(taipeiMeasurements);
  const city = seriesOf(cityMeasurements);
  const national = NATIONAL_SCORE_THRESHOLDS;
  const transitNational = cityBusPrimary ? national.transitBus : national.transitMrt;
  // 交通錨點：臺北捷運滿分點（300m）在臺北捷運距離分布的 CDF，兩種主分模式共用。
  const transitAnchorCdf = cdfAt(tp.transitMainDistance, national.transitMrt.fullAtM);
  const transit = anchorDecayThreshold(city.transitMainDistance, transitAnchorCdf, transitNational);
  const medicalDecay = anchorDecayThreshold(
    city.medicalNearestDistance,
    cdfAt(tp.medicalNearestDistance, national.medical.fullAtM),
    national.medical,
  );
  return {
    transitMrt: cityBusPrimary ? { ...national.transitMrt } : transit,
    transitBus: cityBusPrimary ? transit : { ...national.transitBus },
    livingBands: anchorCountBands(city.livingCount, tp.livingCount, national.livingBands),
    medical: { ...medicalDecay, clinicFactor: national.medical.clinicFactor },
    parkDistance: anchorDecayThreshold(
      city.parkDistance,
      cdfAt(tp.parkDistance, national.parkDistance.fullAtM),
      national.parkDistance,
    ),
    parkCountBands: anchorCountBands(city.parkCount, tp.parkCount, national.parkCountBands),
  };
}

async function loadCityMeasurements(bundlesDir: string, cityId: string): Promise<LivabilityMeasurements[]> {
  const dir = path.join(bundlesDir, cityId, 'price-points');
  const files = (await readdir(dir)).filter((f) => f.endsWith('.geojson'));
  const measurements: LivabilityMeasurements[] = [];
  for (const file of files) {
    const geojson = JSON.parse(await readFile(path.join(dir, file), 'utf8')) as {
      features: { properties: { livability?: { measurements: LivabilityMeasurements } } }[];
    };
    for (const feature of geojson.features) {
      const m = feature.properties.livability?.measurements;
      if (m) measurements.push(m);
    }
  }
  return measurements;
}

function formatBands(bands: readonly CountBand[]): string {
  const parts = bands.map((b) => (
    `{ maxCount: ${Number.isFinite(b.maxCount) ? b.maxCount : 'Number.POSITIVE_INFINITY'}, points: ${b.points} }`
  ));
  return `[\n${parts.map((p) => `        ${p},`).join('\n')}\n      ]`;
}

function formatThresholds(t: ScoreThresholds): string {
  return `{
      transitMrt: { fullAtM: ${t.transitMrt.fullAtM}, zeroAtM: ${t.transitMrt.zeroAtM} },
      transitBus: { fullAtM: ${t.transitBus.fullAtM}, zeroAtM: ${t.transitBus.zeroAtM} },
      livingBands: ${formatBands(t.livingBands)},
      medical: { fullAtM: ${t.medical.fullAtM}, zeroAtM: ${t.medical.zeroAtM}, clinicFactor: ${t.medical.clinicFactor} },
      parkDistance: { fullAtM: ${t.parkDistance.fullAtM}, zeroAtM: ${t.parkDistance.zeroAtM} },
      parkCountBands: ${formatBands(t.parkCountBands)},
    }`;
}

async function main(): Promise<void> {
  const bundlesDir = process.argv[2];
  if (!bundlesDir) {
    console.error('用法：node scripts/calibrate-score-thresholds.ts <bundlesDir>');
    process.exitCode = 1;
    return;
  }
  const taipei = await loadCityMeasurements(bundlesDir, 'taipei');
  if (taipei.length === 0) throw new Error('臺北量測為空，無法校正');
  const entries: { cityId: string; sampleCount: number; thresholds: ScoreThresholds }[] = [];
  for (const cityId of CITY_IDS) {
    if (cityId === 'taipei' || cityId === 'keelung') continue;
    const measurements = await loadCityMeasurements(bundlesDir, cityId);
    if (measurements.length === 0) {
      console.warn(`[校正] ${cityId} 無逐棟量測，略過（縣市分數無資料）`);
      continue;
    }
    const busPrimary = measurements[0].transit.busPrimary === true;
    entries.push({
      cityId,
      sampleCount: measurements.length,
      thresholds: calibrateCityThresholds(taipei, measurements, busPrimary),
    });
    console.log(`[校正] ${cityId} 樣本 ${measurements.length} 棟（busPrimary=${busPrimary}）`);
  }
  const today = new Date().toISOString().slice(0, 10);
  const body = `/**
 * 縣市分數門檻表（等百分位錨定校正產物，勿手改）。
 * 由 scripts/calibrate-score-thresholds.ts 產出；重校正須走 PR 附差異報告。
 * 臺北門檻＝全國門檻（scoreThresholds.ts 直接回傳），基隆無逐棟資料不列入。
 */
import type { CityScoreThresholdEntry } from './scoreThresholds';

/** 門檻表版本（建置端內嵌於逐棟與區平均，前端據此判斷資料包是否已更新）。 */
export const SCORE_THRESHOLD_VERSION = 'dual-score-v1-${today.replaceAll('-', '')}';
/** 校正日期。 */
export const SCORE_THRESHOLD_CALIBRATED_AT = '${today}';
/** 校正來源 release（逐棟量測分布）。 */
export const SCORE_THRESHOLD_SOURCE_RELEASE = '20261206';

export const CITY_SCORE_THRESHOLDS: Readonly<Record<string, CityScoreThresholdEntry>> = {
${entries.map((e) => `  ${e.cityId}: {\n    sampleCount: ${e.sampleCount},\n    thresholds: ${formatThresholds(e.thresholds)},\n  },`).join('\n')}
};
`;
  const outPath = path.resolve('src/cityScoreThresholds.generated.ts');
  await writeFile(outPath, body, 'utf8');
  console.log(`已寫入 ${outPath}（${entries.length} 市，臺北樣本 ${taipei.length} 棟）`);
}

if (process.argv[1] && import.meta.url === pathToFileURL(path.resolve(process.argv[1])).href) {
  await main();
}

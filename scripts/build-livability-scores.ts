import { readFile, writeFile } from 'node:fs/promises';
import path from 'node:path';
import { pathToFileURL } from 'node:url';
import {
  buildLivabilityScore,
  nimbyGroupDistances,
  nimbyGroupedDeductionWithTemple,
} from '../src/livabilityScore.ts';
import {
  SCORE_THRESHOLD_VERSION,
  getCityScoreThresholds,
} from '../src/scoreThresholds.ts';
import type {
  BuildingLivabilityScore,
  LivabilityMeasurements,
} from '../src/livabilityScore.ts';
import {
  NIMBY_DISPLAY_ONLY_SUBCATEGORIES,
  createLocationMeasurer,
  haversineMeters,
} from '../src/locationMeasure.ts';
import type {
  DebrisFlowGeoJson,
  FaultLineGeoJson,
  FloodScenarioGeoJson,
  LiquefactionGeoJson,
  LocationMeasurer,
  PoiLayerData,
  SensitiveGeoJson,
  TransitMeasureMode,
} from '../src/locationMeasure.ts';
import { TAIPEI_FLOOD_SCENARIOS } from './convert-flood-kml.ts';

export { NIMBY_DISPLAY_ONLY_SUBCATEGORIES };

/**
 * 建物生活機能評分建置（livability-categories-score 任務 3.2）。
 *
 * 讀取 local-only 逐棟成交、公開 poi 圖層與淹水 GeoJSON，以格網索引計算每棟建物的
 * 各面向原始量測，委由 src/livabilityScore.ts 的共用公式組出評分物件，嵌入逐棟
 * GeoJSON 的 properties.livability；同時彙總 12 行政區平均分，輸出公開安全的
 * district-score.geojson 並把區平均分欄位併入 district-price.geojson。
 * 逐棟分數只存在 local-only 檔案內，絕不寫入公開檔案。
 */

/** 距離函式已收斂至 src/locationMeasure.ts，此處保留舊名轉出供既有引用使用。 */
export const haversineM = haversineMeters;

async function loadPoiLayer(
  poiDir: string,
  filename: string,
  tolerateMissing = false,
): Promise<PoiLayerData> {
  let raw: {
    metadata?: { updatedAt?: string };
    features: { properties: { name: string; subcategory: string }; geometry: { coordinates: [number, number] } }[];
  };
  try {
    raw = JSON.parse(await readFile(path.join(poiDir, filename), 'utf8')) as typeof raw;
  } catch (err) {
    if (tolerateMissing && (err as NodeJS.ErrnoException).code === 'ENOENT') {
      return { points: [], updatedAt: null };
    }
    throw err;
  }
  return {
    points: raw.features.map((f) => ({
      name: f.properties.name,
      subcategory: f.properties.subcategory,
      lng: f.geometry.coordinates[0],
      lat: f.geometry.coordinates[1],
    })),
    updatedAt: raw.metadata?.updatedAt ?? null,
  };
}

export type LivabilityBuildContext = {
  /** 共用量測器（src/locationMeasure.ts；與前端即時評分同一套實作）。 */
  measurer: LocationMeasurer;
  updatedAt: LocationMeasurer['updatedAt'];
};

/** 讀取災害分級 GeoJSON；缺檔視為該災害未提供（量測器以未提供處理，不假裝取得）。 */
async function loadHazardGeoJson<T>(releaseDataDir: string, filename: string): Promise<T | undefined> {
  try {
    return JSON.parse(await readFile(path.join(releaseDataDir, filename), 'utf8')) as T;
  } catch (err) {
    if ((err as NodeJS.ErrnoException).code === 'ENOENT') return undefined;
    throw err;
  }
}

export async function loadLivabilityContext(
  releaseDataDir: string,
  options: {
    includeFlood?: boolean;
    hazardUpdatedAt?: string | null;
    tolerateMissingPoiLayers?: boolean;
    /** 淹水情境檔清單（僅需 outputFilename）；未指定時用臺北 KML 情境組，第三代城市傳 WRA_GEN3_FLOOD_SCENARIOS。 */
    floodScenarios?: readonly { outputFilename: string }[];
    /** 交通量測模式（臺中／高雄 mrt-tdx-exit TDX 出入口級；無捷運城市 bus-primary 公車備援；未指定為出口級）。 */
    transitMode?: TransitMeasureMode;
  } = {},
): Promise<LivabilityBuildContext> {
  const poiDir = path.join(releaseDataDir, 'poi');
  const tolerateMissing = options.tolerateMissingPoiLayers ?? false;
  const [mrt, bus, stores, medical, parks, fuel, nimbyFacilities] = await Promise.all([
    loadPoiLayer(poiDir, 'mrt-exits.geojson', tolerateMissing),
    loadPoiLayer(poiDir, 'bus-stops.geojson', tolerateMissing),
    loadPoiLayer(poiDir, 'stores.geojson', tolerateMissing),
    loadPoiLayer(poiDir, 'medical.geojson', tolerateMissing),
    loadPoiLayer(poiDir, 'parks.geojson', tolerateMissing),
    loadPoiLayer(poiDir, 'fuel.geojson', tolerateMissing),
    loadPoiLayer(poiDir, 'nimby-facilities.geojson', tolerateMissing),
  ]);
  // 六運具全計入（2026-12-11）：台鐵／高鐵、轉運站、YouBike 全模式量測加分；
  // 缺檔視為空集合（加分歸零，不影響主分），與前端即時評分容忍缺圖層的作法一致。
  const [railStations, transferStations, youbikeStations] = await Promise.all([
    loadPoiLayer(poiDir, 'rail-stations.geojson', true),
    loadPoiLayer(poiDir, 'transfer-stations.geojson', true),
    loadPoiLayer(poiDir, 'youbike.geojson', true),
  ]);

  const includeFlood = options.includeFlood ?? true;
  const floodScenarios: { scenarioKey: string; geojson: FloodScenarioGeoJson }[] = [];
  if (includeFlood) {
    for (const spec of options.floodScenarios ?? TAIPEI_FLOOD_SCENARIOS) {
      const scenarioKey = spec.outputFilename.replace(/^flood-/, '').replace(/\.geojson$/, '');
      const geojson = JSON.parse(await readFile(path.join(releaseDataDir, spec.outputFilename), 'utf8')) as FloodScenarioGeoJson;
      floodScenarios.push({ scenarioKey, geojson });
    }
  }

  // 四種自然災害分級檔（由 assemble-release-assets 的 stageHazardLayers 寫入 releaseDataDir 根目錄；
  // 缺檔＝該災害未提供，量測器以未提供處理，明細標「無資料」，不補零假裝量過）
  const [faultLines, liquefaction, debrisFlow, sensitive] = await Promise.all([
    loadHazardGeoJson<FaultLineGeoJson>(releaseDataDir, 'hazard-fault.geojson'),
    loadHazardGeoJson<LiquefactionGeoJson>(releaseDataDir, 'hazard-liquefaction.geojson'),
    loadHazardGeoJson<DebrisFlowGeoJson>(releaseDataDir, 'hazard-debrisflow.geojson'),
    loadHazardGeoJson<SensitiveGeoJson>(releaseDataDir, 'hazard-sensitive.geojson'),
  ]);

  const measurer = createLocationMeasurer({
    mrt,
    bus,
    stores,
    medical,
    parks,
    fuel,
    nimbyFacilities,
    railStations,
    transferStations,
    youbikeStations,
    transitMode: options.transitMode,
    floodScenarios,
    includeFlood,
    faultLines,
    liquefaction,
    debrisFlow,
    sensitive,
    hazardUpdatedAt: options.hazardUpdatedAt === undefined ? '2023-12-31' : options.hazardUpdatedAt,
  });
  return { measurer, updatedAt: measurer.updatedAt };
}

/** 計算單棟建物的各面向原始量測（委由共用量測器，與前端即時評分同一套邏輯）。 */
export function measureBuilding(ctx: LivabilityBuildContext, lng: number, lat: number): LivabilityMeasurements {
  return ctx.measurer.measure(lng, lat);
}

export type DistrictScoreAggregate = {
  district: string;
  buildingCount: number;
  /** 無評分建物時為 null（不以 0 分冒充）。 */
  scoreTotal: number | null;
  /** 列入寺廟／宮廟扣分時的區平均總分（預算雙分數，前端依使用者設定切換；無評分建物時為 null）。 */
  scoreTotalWithTemple: number | null;
  scoreTransit: number | null;
  scoreLiving: number | null;
  scoreMedical: number | null;
  scorePark: number | null;
  /** 縣市分數區平均（建置端預算；基隆或無門檻時為 null，不補零冒充）。 */
  scoreLocalTotal: number | null;
  /** 列入寺廟／宮廟扣分時的縣市分數區平均。 */
  scoreLocalTotalWithTemple: number | null;
  /** 縣市分數各面向區平均。 */
  scoreLocalTransit: number | null;
  scoreLocalLiving: number | null;
  scoreLocalMedical: number | null;
  scoreLocalPark: number | null;
  /** 縣市分數門檻表版本（前端據此判斷資料包是否已更新）。 */
  scoreThresholdVersion: string | null;
  hazardDeduction: number;
  nimbyDeduction: number;
  /** 列入寺廟／宮廟扣分時的區平均嫌惡扣分。 */
  nimbyDeductionWithTemple: number;
};

export type LivabilityGenerationSummary = {
  buildingCount: number;
  districtScores: DistrictScoreAggregate[];
  districtScorePath: string;
  stats: Record<string, { p10: number; p25: number; p50: number; p75: number; p90: number } | { sharePct: number }>;
};

function percentile(sorted: number[], q: number): number {
  if (sorted.length === 0) return 0;
  const idx = Math.min(sorted.length - 1, Math.max(0, Math.ceil(q * sorted.length) - 1));
  return Math.round(sorted[idx] * 10) / 10;
}

function distribution(values: number[]): { p10: number; p25: number; p50: number; p75: number; p90: number } {
  const sorted = [...values].sort((a, b) => a - b);
  return {
    p10: percentile(sorted, 0.1),
    p25: percentile(sorted, 0.25),
    p50: percentile(sorted, 0.5),
    p75: percentile(sorted, 0.75),
    p90: percentile(sorted, 0.9),
  };
}

const round1 = (v: number): number => Math.round(v * 10) / 10;

type BuildingFeature = {
  type: 'Feature';
  properties: {
    id: string;
    district: string;
    livability?: BuildingLivabilityScore;
    [key: string]: unknown;
  };
  geometry: { type: 'Point'; coordinates: [number, number] };
};

/**
 * 為全部逐棟建物評分：嵌入 properties.livability、寫回各區 GeoJSON，
 * 並輸出行政區平均分（district-score.geojson＋併入 district-price.geojson）。
 */
export async function generateLivabilityScores(options: {
  releaseDataDir: string;
  pricePointsDir: string;
  /** 行政區界 GeoJSON 檔名（預設臺北 taipei-districts.geojson）。 */
  boundariesFilename?: string;
  /** 是否納入淹水情境扣分（淹水原始檔未取得時為 false，扣分恆為 0）。 */
  includeFlood?: boolean;
  /** 是否容忍個別 POI 圖層缺檔（無捷運城市缺 mrt-exits.geojson 時以空集合計分，該面向自動重新正規化）。 */
  tolerateMissingPoiLayers?: boolean;
  /** 淹水情境檔清單；未指定時用臺北 KML 情境組。 */
  floodScenarios?: readonly { outputFilename: string }[];
  /** 淹水面向的資料更新日期標示（第三代縣市原始檔無日期，傳 null）。 */
  hazardUpdatedAt?: string | null;
  /**
   * 行政區界為全市合併多邊形（新竹市）時，額外以全部建物計算全市彙總平均分並以此標籤註冊，
   * 使 district-score.geojson 的合併 feature 能帶分數（各區分數仍保留於 districtScores）。
   */
  mergedDistrictLabel?: string;
  /** 交通量測模式（臺中／高雄 mrt-tdx-exit；無捷運城市 bus-primary；未指定為出口級）。 */
  transitMode?: TransitMeasureMode;
  /** 城市 id（縣市分數區平均預算用；未指定或基隆時縣市分數欄位為 null）。 */
  cityId?: string;
}): Promise<LivabilityGenerationSummary> {
  const ctx = await loadLivabilityContext(options.releaseDataDir, {
    includeFlood: options.includeFlood,
    tolerateMissingPoiLayers: options.tolerateMissingPoiLayers,
    floodScenarios: options.floodScenarios,
    hazardUpdatedAt: options.hazardUpdatedAt,
    transitMode: options.transitMode,
  });

  const indexRaw = JSON.parse(await readFile(path.join(options.pricePointsDir, 'index.json'), 'utf8')) as {
    districts: { district: string; slug: string }[];
  };

  const districtScores: DistrictScoreAggregate[] = [];
  const allMeasurements: LivabilityMeasurements[] = [];
  const allTotals: number[] = [];
  const allTotalsWithTemple: number[] = [];
  const allFactorPoints: Record<string, number[]> = { transit: [], living: [], medical: [], park: [] };
  // 縣市分數（雙分數）：區平均建置端預算，逐棟縣市分數由前端即時算，不入包。
  const localThresholds = getCityScoreThresholds(options.cityId);
  const allLocalTotals: number[] = [];
  const allLocalTotalsWithTemple: number[] = [];
  const allLocalFactorPoints: Record<string, number[]> = { transit: [], living: [], medical: [], park: [] };
  const allHazardDeductions: number[] = [];
  const allNimbyDeductions: number[] = [];
  const allNimbyDeductionsWithTemple: number[] = [];
  let buildingCount = 0;

  for (const districtMeta of indexRaw.districts) {
    const filePath = path.join(options.pricePointsDir, `${districtMeta.slug}.geojson`);
    const geojson = JSON.parse(await readFile(filePath, 'utf8')) as {
      type: 'FeatureCollection';
      metadata: Record<string, unknown>;
      features: BuildingFeature[];
    };

    const totals: number[] = [];
    const totalsWithTemple: number[] = [];
    const factorPoints: Record<string, number[]> = { transit: [], living: [], medical: [], park: [] };
    const localTotals: number[] = [];
    const localTotalsWithTemple: number[] = [];
    const localFactorPoints: Record<string, number[]> = { transit: [], living: [], medical: [], park: [] };
    const hazardDeductions: number[] = [];
    const nimbyDeductions: number[] = [];
    const nimbyDeductionsWithTemple: number[] = [];

    for (const feature of geojson.features) {
      const [lng, lat] = feature.geometry.coordinates;
      const measurements = measureBuilding(ctx, lng, lat);
      // 全國分數入包（score／scoreWithTemple）；交通加分與嫌惡扣分由公式回填量測。
      // thresholdVersion 內嵌供前端判斷資料包是否已含雙分數量測。
      const score = buildLivabilityScore(measurements, ctx.updatedAt, undefined, {
        thresholdVersion: SCORE_THRESHOLD_VERSION,
      });
      feature.properties.livability = score;
      if (localThresholds) {
        const localScore = buildLivabilityScore(measurements, ctx.updatedAt, undefined, {
          thresholds: localThresholds,
          thresholdVersion: SCORE_THRESHOLD_VERSION,
        });
        localTotals.push(localScore.score);
        allLocalTotals.push(localScore.score);
        const localWithTemple = localScore.scoreWithTemple ?? localScore.score;
        localTotalsWithTemple.push(localWithTemple);
        allLocalTotalsWithTemple.push(localWithTemple);
        for (const key of ['transit', 'living', 'medical', 'park'] as const) {
          const item = localScore.items.find((i) => i.key === key);
          if (item?.scored && item.points !== null) {
            localFactorPoints[key].push(item.points);
            allLocalFactorPoints[key].push(item.points);
          }
        }
      }

      totals.push(score.score);
      allTotals.push(score.score);
      // 雙分數：列入寺廟／宮廟的總分由 buildLivabilityScore 一併預算（scoreWithTemple），
      // 嫌惡扣分則以三組級距由量測直接換算，供行政區平均切換顯示。
      const totalWithTemple = score.scoreWithTemple ?? score.score;
      totalsWithTemple.push(totalWithTemple);
      allTotalsWithTemple.push(totalWithTemple);
      const groups = nimbyGroupDistances(measurements.nimby);
      const dedWithTemple = nimbyGroupedDeductionWithTemple(
        groups.standardDistanceM,
        groups.towerDistanceM,
        groups.templeDistanceM,
      );
      nimbyDeductionsWithTemple.push(dedWithTemple);
      allNimbyDeductionsWithTemple.push(dedWithTemple);
      for (const key of ['transit', 'living', 'medical', 'park'] as const) {
        const item = score.items.find((i) => i.key === key);
        if (item?.scored && item.points !== null) {
          factorPoints[key].push(item.points);
          allFactorPoints[key].push(item.points);
        }
      }
      const hazardItem = score.items.find((i) => i.key === 'hazard');
      hazardDeductions.push(hazardItem?.points ? -hazardItem.points : 0);
      allHazardDeductions.push(hazardItem?.points ? -hazardItem.points : 0);
      nimbyDeductions.push(measurements.nimby.deduction);
      allNimbyDeductions.push(measurements.nimby.deduction);
      allMeasurements.push(measurements);
      buildingCount += 1;
    }

    await writeFile(filePath, JSON.stringify(geojson), 'utf8');

    const avg = (values: number[]): number | null => (values.length === 0 ? null : round1(values.reduce((a, b) => a + b, 0) / values.length));
    districtScores.push({
      district: districtMeta.district,
      buildingCount: totals.length,
      scoreTotal: avg(totals),
      scoreTotalWithTemple: avg(totalsWithTemple),
      scoreTransit: avg(factorPoints.transit),
      scoreLiving: avg(factorPoints.living),
      scoreMedical: avg(factorPoints.medical),
      scorePark: avg(factorPoints.park),
      scoreLocalTotal: localThresholds ? avg(localTotals) : null,
      scoreLocalTotalWithTemple: localThresholds ? avg(localTotalsWithTemple) : null,
      scoreLocalTransit: localThresholds ? avg(localFactorPoints.transit) : null,
      scoreLocalLiving: localThresholds ? avg(localFactorPoints.living) : null,
      scoreLocalMedical: localThresholds ? avg(localFactorPoints.medical) : null,
      scoreLocalPark: localThresholds ? avg(localFactorPoints.park) : null,
      scoreThresholdVersion: localThresholds ? SCORE_THRESHOLD_VERSION : null,
      hazardDeduction: avg(hazardDeductions) ?? 0,
      nimbyDeduction: avg(nimbyDeductions) ?? 0,
      nimbyDeductionWithTemple: avg(nimbyDeductionsWithTemple) ?? 0,
    });
  }

  if (options.mergedDistrictLabel) {
    const avgAll = (values: number[]): number | null => (values.length === 0 ? null : round1(values.reduce((a, b) => a + b, 0) / values.length));
    districtScores.push({
      district: options.mergedDistrictLabel,
      buildingCount: allTotals.length,
      scoreTotal: avgAll(allTotals),
      scoreTotalWithTemple: avgAll(allTotalsWithTemple),
      scoreTransit: avgAll(allFactorPoints.transit),
      scoreLiving: avgAll(allFactorPoints.living),
      scoreMedical: avgAll(allFactorPoints.medical),
      scorePark: avgAll(allFactorPoints.park),
      scoreLocalTotal: localThresholds ? avgAll(allLocalTotals) : null,
      scoreLocalTotalWithTemple: localThresholds ? avgAll(allLocalTotalsWithTemple) : null,
      scoreLocalTransit: localThresholds ? avgAll(allLocalFactorPoints.transit) : null,
      scoreLocalLiving: localThresholds ? avgAll(allLocalFactorPoints.living) : null,
      scoreLocalMedical: localThresholds ? avgAll(allLocalFactorPoints.medical) : null,
      scoreLocalPark: localThresholds ? avgAll(allLocalFactorPoints.park) : null,
      scoreThresholdVersion: localThresholds ? SCORE_THRESHOLD_VERSION : null,
      hazardDeduction: avgAll(allHazardDeductions) ?? 0,
      nimbyDeduction: avgAll(allNimbyDeductions) ?? 0,
      nimbyDeductionWithTemple: avgAll(allNimbyDeductionsWithTemple) ?? 0,
    });
  }

  // 行政區平均分公開檔（僅區級彙總；幾何與標籤點沿用行政區界與區均價檔）
  const boundaries = JSON.parse(await readFile(path.join(options.releaseDataDir, options.boundariesFilename ?? 'taipei-districts.geojson'), 'utf8')) as {
    features: { properties: { district: string; labelLng: number; labelLat: number; bbox: [number, number, number, number] }; geometry: unknown }[];
  };
  const priceGeojson = JSON.parse(await readFile(path.join(options.releaseDataDir, 'district-price.geojson'), 'utf8')) as {
    metadata?: { period?: string };
    features: { properties: Record<string, unknown> }[];
  };
  const period = priceGeojson.metadata?.period ?? '未知期間';
  const scoreByDistrict = new Map(districtScores.map((d) => [d.district, d]));

  const districtScoreGeojson = {
    type: 'FeatureCollection' as const,
    metadata: {
      period,
      unit: '分（0–100）',
      totalBuildings: buildingCount,
      detail: '各行政區逐棟環境參考分數之平均（scoreTotal 全國分數、scoreLocalTotal 縣市分數），僅供環境概覽參考，非房價預測或適居結論。',
      scoreThresholdVersion: localThresholds ? SCORE_THRESHOLD_VERSION : null,
    },
    features: boundaries.features.map((feature) => {
      const agg = scoreByDistrict.get(feature.properties.district);
      return {
        type: 'Feature' as const,
        properties: {
          district: feature.properties.district,
          scoreTotal: agg?.scoreTotal ?? null,
          scoreTotalWithTemple: agg?.scoreTotalWithTemple ?? null,
          scoreTransit: agg?.scoreTransit ?? null,
          scoreLiving: agg?.scoreLiving ?? null,
          scoreMedical: agg?.scoreMedical ?? null,
          scorePark: agg?.scorePark ?? null,
          scoreLocalTotal: agg?.scoreLocalTotal ?? null,
          scoreLocalTotalWithTemple: agg?.scoreLocalTotalWithTemple ?? null,
          scoreLocalTransit: agg?.scoreLocalTransit ?? null,
          scoreLocalLiving: agg?.scoreLocalLiving ?? null,
          scoreLocalMedical: agg?.scoreLocalMedical ?? null,
          scoreLocalPark: agg?.scoreLocalPark ?? null,
          scoreThresholdVersion: agg?.scoreThresholdVersion ?? null,
          hazardDeduction: agg?.hazardDeduction ?? null,
          nimbyDeduction: agg?.nimbyDeduction ?? null,
          nimbyDeductionWithTemple: agg?.nimbyDeductionWithTemple ?? null,
          scoredBuildingCount: agg?.buildingCount ?? 0,
          period,
          labelLng: feature.properties.labelLng,
          labelLat: feature.properties.labelLat,
          bbox: feature.properties.bbox,
        },
        geometry: feature.geometry,
      };
    }),
  };
  const districtScorePath = path.join(options.releaseDataDir, 'district-score.geojson');
  await writeFile(districtScorePath, `${JSON.stringify(districtScoreGeojson, null, 2)}\n`, 'utf8');

  // 區平均分併入 district-price.geojson（前端行政區卡片直接取用）
  for (const feature of priceGeojson.features) {
    const district = feature.properties.district as string;
    const agg = scoreByDistrict.get(district);
    if (!agg) continue;
    feature.properties.scoreTotal = agg.scoreTotal;
    feature.properties.scoreTotalWithTemple = agg.scoreTotalWithTemple;
    feature.properties.scoreTransit = agg.scoreTransit;
    feature.properties.scoreLiving = agg.scoreLiving;
    feature.properties.scoreMedical = agg.scoreMedical;
    feature.properties.scorePark = agg.scorePark;
    feature.properties.scoreLocalTotal = agg.scoreLocalTotal;
    feature.properties.scoreLocalTotalWithTemple = agg.scoreLocalTotalWithTemple;
    feature.properties.scoreLocalTransit = agg.scoreLocalTransit;
    feature.properties.scoreLocalLiving = agg.scoreLocalLiving;
    feature.properties.scoreLocalMedical = agg.scoreLocalMedical;
    feature.properties.scoreLocalPark = agg.scoreLocalPark;
    feature.properties.scoreThresholdVersion = agg.scoreThresholdVersion;
    feature.properties.hazardDeduction = agg.hazardDeduction;
    feature.properties.nimbyDeduction = agg.nimbyDeduction;
    feature.properties.nimbyDeductionWithTemple = agg.nimbyDeductionWithTemple;
    feature.properties.scoredBuildingCount = agg.buildingCount;
  }
  await writeFile(path.join(options.releaseDataDir, 'district-price.geojson'), `${JSON.stringify(priceGeojson, null, 2)}\n`, 'utf8');

  // 校正用分布統計（原始量測分位數）
  const stats: LivabilityGenerationSummary['stats'] = {
    mrtDistanceM: distribution(allMeasurements.map((m) => m.transit.mrtDistanceM).filter((v): v is number => v !== null)),
    busDistanceM: distribution(allMeasurements.map((m) => m.transit.busDistanceM).filter((v): v is number => v !== null)),
    storeCount500: distribution(allMeasurements.map((m) => m.living.storeCount500)),
    medicalNearestDistanceM: distribution(allMeasurements.map((m) => m.medical.nearestDistanceM).filter((v): v is number => v !== null)),
    hospitalDistanceM: distribution(allMeasurements.map((m) => m.medical.hospitalDistanceM).filter((v): v is number => v !== null)),
    parkNearestDistanceM: distribution(allMeasurements.map((m) => m.park.nearestDistanceM).filter((v): v is number => v !== null)),
    parkCount800: distribution(allMeasurements.map((m) => m.park.count800)),
    nimbyDistanceM: distribution(allMeasurements.map((m) => m.nimby.distanceM).filter((v): v is number => v !== null)),
    floodHitShare: { sharePct: round1((allMeasurements.filter((m) => m.hazard.worstScenario !== null).length / Math.max(1, allMeasurements.length)) * 100) },
    scoreTotal: distribution(allTotals),
    ...(localThresholds ? { scoreLocalTotal: distribution(allLocalTotals) } : {}),
  };

  return { buildingCount, districtScores, districtScorePath, stats };
}

/** 校正模式：只計算原始量測分布，不寫入任何檔案。 */
export async function calibrateLivabilityThresholds(options: {
  releaseDataDir: string;
  pricePointsDir: string;
}): Promise<{ buildingCount: number; stats: LivabilityGenerationSummary['stats'] }> {
  const ctx = await loadLivabilityContext(options.releaseDataDir);
  const indexRaw = JSON.parse(await readFile(path.join(options.pricePointsDir, 'index.json'), 'utf8')) as {
    districts: { district: string; slug: string }[];
  };
  const allMeasurements: LivabilityMeasurements[] = [];
  for (const districtMeta of indexRaw.districts) {
    const geojson = JSON.parse(await readFile(path.join(options.pricePointsDir, `${districtMeta.slug}.geojson`), 'utf8')) as {
      features: BuildingFeature[];
    };
    for (const feature of geojson.features) {
      const [lng, lat] = feature.geometry.coordinates;
      allMeasurements.push(measureBuilding(ctx, lng, lat));
    }
  }
  const notNull = (values: (number | null)[]): number[] => values.filter((v): v is number => v !== null);
  const stats: LivabilityGenerationSummary['stats'] = {
    mrtDistanceM: distribution(notNull(allMeasurements.map((m) => m.transit.mrtDistanceM))),
    busDistanceM: distribution(notNull(allMeasurements.map((m) => m.transit.busDistanceM))),
    storeCount500: distribution(allMeasurements.map((m) => m.living.storeCount500)),
    medicalNearestDistanceM: distribution(notNull(allMeasurements.map((m) => m.medical.nearestDistanceM))),
    hospitalDistanceM: distribution(notNull(allMeasurements.map((m) => m.medical.hospitalDistanceM))),
    parkNearestDistanceM: distribution(notNull(allMeasurements.map((m) => m.park.nearestDistanceM))),
    parkCount800: distribution(allMeasurements.map((m) => m.park.count800)),
    nimbyDistanceM: distribution(notNull(allMeasurements.map((m) => m.nimby.distanceM))),
    floodHitShare: { sharePct: round1((allMeasurements.filter((m) => m.hazard.worstScenario !== null).length / Math.max(1, allMeasurements.length)) * 100) },
    scoreTotal: distribution(allMeasurements.map((m) => buildLivabilityScore(m, ctx.updatedAt).score)),
    transitPoints: distribution(allMeasurements.map((m) => buildLivabilityScore(m, ctx.updatedAt).items.find((i) => i.key === 'transit')?.points ?? 0)),
    livingPoints: distribution(allMeasurements.map((m) => buildLivabilityScore(m, ctx.updatedAt).items.find((i) => i.key === 'living')?.points ?? 0)),
    medicalPoints: distribution(allMeasurements.map((m) => buildLivabilityScore(m, ctx.updatedAt).items.find((i) => i.key === 'medical')?.points ?? 0)),
    parkPoints: distribution(allMeasurements.map((m) => buildLivabilityScore(m, ctx.updatedAt).items.find((i) => i.key === 'park')?.points ?? 0)),
  };
  return { buildingCount: allMeasurements.length, stats };
}

async function main() {
  const [command, releaseDataDirArg] = process.argv.slice(2);
  const releaseId = (JSON.parse(await readFile(path.resolve('release.json'), 'utf8')) as { releaseId?: string }).releaseId ?? 'taipei-20261206';
  const releaseDataDir = releaseDataDirArg ?? path.resolve('dist', 'data', releaseId);
  const pricePointsDir = path.join(releaseDataDir, 'local-only', 'price-points');
  if (command === 'calibrate') {
    const result = await calibrateLivabilityThresholds({ releaseDataDir, pricePointsDir });
    console.log(JSON.stringify(result, null, 2));
    return;
  }
  if (command === 'score') {
    const summary = await generateLivabilityScores({ releaseDataDir, pricePointsDir });
    console.log(JSON.stringify({ buildingCount: summary.buildingCount, districtScores: summary.districtScores }, null, 2));
    return;
  }
  console.error('用法：node scripts/build-livability-scores.ts <calibrate|score> [releaseDataDir]');
  process.exitCode = 1;
}

if (process.argv[1] && import.meta.url === pathToFileURL(path.resolve(process.argv[1])).href) {
  await main();
}

import { readFile, writeFile } from 'node:fs/promises';
import path from 'node:path';
import { pathToFileURL } from 'node:url';
import {
  NIMBY_TOWER_SUBCATEGORY,
  buildLivabilityScore,
  floodDeduction,
} from '../src/livabilityScore.ts';
import type {
  BuildingLivabilityScore,
  LivabilityMeasurements,
} from '../src/livabilityScore.ts';
import { pointInRing } from './read-taipei-districts.ts';
import { TAIPEI_FLOOD_SCENARIOS } from './convert-flood-kml.ts';

/**
 * 建物生活機能評分建置（livability-categories-score 任務 3.2）。
 *
 * 讀取 local-only 逐棟成交、公開 poi 圖層與淹水 GeoJSON，以格網索引計算每棟建物的
 * 各面向原始量測，委由 src/livabilityScore.ts 的共用公式組出評分物件，嵌入逐棟
 * GeoJSON 的 properties.livability；同時彙總 12 行政區平均分，輸出公開安全的
 * district-score.geojson 並把區平均分欄位併入 district-price.geojson。
 * 逐棟分數只存在 local-only 檔案內，絕不寫入公開檔案。
 */

type PoiPoint = {
  name: string;
  subcategory: string;
  lng: number;
  lat: number;
};

type PoiLayerData = {
  points: PoiPoint[];
  updatedAt: string | null;
};

const EARTH_RADIUS_M = 6_371_000;

export function haversineM(lng1: number, lat1: number, lng2: number, lat2: number): number {
  const toRad = (deg: number) => (deg * Math.PI) / 180;
  const dLat = toRad(lat2 - lat1);
  const dLng = toRad(lng2 - lng1);
  const a = Math.sin(dLat / 2) ** 2
    + Math.cos(toRad(lat1)) * Math.cos(toRad(lat2)) * Math.sin(dLng / 2) ** 2;
  return 2 * EARTH_RADIUS_M * Math.asin(Math.min(1, Math.sqrt(a)));
}

/** 格網索引（0.005° ≈ 500m 級），供最近點與半徑計數查詢。 */
const GRID_CELL_DEG = 0.005;
const GRID_MIN_CELL_M = 480; // 保守下限：緯度 25° 附近 0.005° 經度寬 ≈ 504m、緯度高 ≈ 556m

class PoiGrid {
  private cells = new Map<string, PoiPoint[]>();

  constructor(points: readonly PoiPoint[]) {
    for (const p of points) {
      const key = `${Math.floor(p.lng / GRID_CELL_DEG)},${Math.floor(p.lat / GRID_CELL_DEG)}`;
      const bucket = this.cells.get(key);
      if (bucket) bucket.push(p);
      else this.cells.set(key, [p]);
    }
  }

  private cellPoints(cx: number, cy: number): readonly PoiPoint[] {
    return this.cells.get(`${cx},${cy}`) ?? [];
  }

  /** 最近點查詢：由近而遠逐圈擴張，直到下一個未搜圈的理論最近距離已大於目前最佳。 */
  nearest(lng: number, lat: number): { point: PoiPoint; distanceM: number } | null {
    const cx = Math.floor(lng / GRID_CELL_DEG);
    const cy = Math.floor(lat / GRID_CELL_DEG);
    let best: PoiPoint | null = null;
    let bestD = Number.POSITIVE_INFINITY;
    const MAX_RING = 60;
    for (let ring = 0; ring <= MAX_RING; ring += 1) {
      for (let dx = -ring; dx <= ring; dx += 1) {
        for (let dy = -ring; dy <= ring; dy += 1) {
          if (Math.max(Math.abs(dx), Math.abs(dy)) !== ring) continue;
          for (const p of this.cellPoints(cx + dx, cy + dy)) {
            const d = haversineM(lng, lat, p.lng, p.lat);
            if (d < bestD) {
              bestD = d;
              best = p;
            }
          }
        }
      }
      if (best && bestD <= ring * GRID_MIN_CELL_M) break;
      if (ring === MAX_RING) break;
    }
    return best ? { point: best, distanceM: bestD } : null;
  }

  /** 半徑內計數（以包圍盒圈格再逐點驗距離）。 */
  countWithin(lng: number, lat: number, radiusM: number): number {
    const dLat = radiusM / 111_320;
    const dLng = radiusM / (111_320 * Math.cos((lat * Math.PI) / 180));
    const minCx = Math.floor((lng - dLng) / GRID_CELL_DEG);
    const maxCx = Math.floor((lng + dLng) / GRID_CELL_DEG);
    const minCy = Math.floor((lat - dLat) / GRID_CELL_DEG);
    const maxCy = Math.floor((lat + dLat) / GRID_CELL_DEG);
    let count = 0;
    for (let cx = minCx; cx <= maxCx; cx += 1) {
      for (let cy = minCy; cy <= maxCy; cy += 1) {
        for (const p of this.cellPoints(cx, cy)) {
          if (haversineM(lng, lat, p.lng, p.lat) <= radiusM) count += 1;
        }
      }
    }
    return count;
  }
}

type FloodPolygonIndex = {
  scenarioKey: string;
  depthLevel: string;
  minDepthCm: number;
  polygons: { bbox: [number, number, number, number]; rings: [number, number][][] }[];
};

function buildFloodIndex(
  scenarioKey: string,
  geojson: { features: { properties: { depthLevel: string; minDepthCm: number }; geometry: { type: string; coordinates: [number, number][][][] } }[] },
): FloodPolygonIndex[] {
  return geojson.features.map((feature) => {
    const polygons = feature.geometry.coordinates.map((polygon) => {
      let minLng = Infinity;
      let minLat = Infinity;
      let maxLng = -Infinity;
      let maxLat = -Infinity;
      for (const ring of polygon) {
        for (const [x, y] of ring) {
          if (x < minLng) minLng = x;
          if (x > maxLng) maxLng = x;
          if (y < minLat) minLat = y;
          if (y > maxLat) maxLat = y;
        }
      }
      return { bbox: [minLng, minLat, maxLng, maxLat] as [number, number, number, number], rings: polygon };
    });
    return {
      scenarioKey,
      depthLevel: feature.properties.depthLevel,
      minDepthCm: feature.properties.minDepthCm,
      polygons,
    };
  });
}

function pointInIndexedPolygon(lng: number, lat: number, index: FloodPolygonIndex): boolean {
  for (const poly of index.polygons) {
    const [minLng, minLat, maxLng, maxLat] = poly.bbox;
    if (lng < minLng || lng > maxLng || lat < minLat || lat > maxLat) continue;
    const rings = poly.rings;
    if (rings.length === 0 || !pointInRing([lng, lat], rings[0])) continue;
    let inHole = false;
    for (let h = 1; h < rings.length; h += 1) {
      if (pointInRing([lng, lat], rings[h])) {
        inHole = true;
        break;
      }
    }
    if (!inHole) return true;
  }
  return false;
}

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

/** 僅圖層呈現、不計入嫌惡扣分的子類別（nimby-facilities-expansion spec 決策 1 方案 A）。 */
export const NIMBY_DISPLAY_ONLY_SUBCATEGORIES = new Set(['機場', '矯正機關']);

export type LivabilityBuildContext = {
  mrtGrid: PoiGrid;
  busGrid: PoiGrid;
  storeGrid: PoiGrid;
  hospitalGrid: PoiGrid;
  clinicGrid: PoiGrid;
  parkGrid: PoiGrid;
  /** 嫌惡計分標準組（高壓電塔以外）格網。 */
  nimbyGrid: PoiGrid;
  /** 嫌惡計分高壓電塔組格網（輕級距，2026-12-09 Barry 拍板分組計算）。 */
  nimbyTowerGrid: PoiGrid;
  floodIndexes: FloodPolygonIndex[];
  updatedAt: {
    transit: string | null;
    living: string | null;
    medical: string | null;
    park: string | null;
    hazard: string | null;
    nimby: string | null;
  };
};

export async function loadLivabilityContext(
  releaseDataDir: string,
  options: { includeFlood?: boolean; hazardUpdatedAt?: string | null; tolerateMissingPoiLayers?: boolean } = {},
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

  const includeFlood = options.includeFlood ?? true;
  const floodIndexes: FloodPolygonIndex[] = [];
  if (includeFlood) {
    for (const spec of TAIPEI_FLOOD_SCENARIOS) {
      const scenarioKey = spec.outputFilename.replace(/^flood-/, '').replace(/\.geojson$/, '');
      const geojson = JSON.parse(await readFile(path.join(releaseDataDir, spec.outputFilename), 'utf8'));
      floodIndexes.push(...buildFloodIndex(scenarioKey, geojson));
    }
  }

  return {
    mrtGrid: new PoiGrid(mrt.points),
    busGrid: new PoiGrid(bus.points),
    storeGrid: new PoiGrid(stores.points),
    hospitalGrid: new PoiGrid(medical.points.filter((p) => p.subcategory === '醫院')),
    clinicGrid: new PoiGrid(medical.points.filter((p) => p.subcategory !== '醫院')),
    parkGrid: new PoiGrid(parks.points),
    // 計分範圍依 nimby-facilities-expansion spec 決策 1 方案 A：高共識污染／安全／殯葬類計入扣分；
    // 機場與矯正機關僅圖層呈現、不計入嫌惡扣分（2026-12-09 補齊時一併排除，避免分數無聲變動）。
    // 2026-12-09 Barry 拍板分組計算：高壓電塔拆為輕級距組，其餘計分設施為標準組，
    // 兩組各查級距後相加、合計上限 −15（公式在 src/livabilityScore.ts 的 nimbyGroupedDeduction）。
    nimbyGrid: new PoiGrid(
      [
        ...fuel.points,
        ...nimbyFacilities.points.filter((p) => !NIMBY_DISPLAY_ONLY_SUBCATEGORIES.has(p.subcategory)),
      ].filter((p) => p.subcategory !== NIMBY_TOWER_SUBCATEGORY),
    ),
    nimbyTowerGrid: new PoiGrid(
      nimbyFacilities.points.filter(
        (p) => p.subcategory === NIMBY_TOWER_SUBCATEGORY && !NIMBY_DISPLAY_ONLY_SUBCATEGORIES.has(p.subcategory),
      ),
    ),
    floodIndexes,
    updatedAt: {
      transit: mrt.updatedAt,
      living: stores.updatedAt,
      medical: medical.updatedAt,
      park: parks.updatedAt,
      hazard: includeFlood ? (options.hazardUpdatedAt === undefined ? '2023-12-31' : options.hazardUpdatedAt) : null,
      nimby: nimbyFacilities.updatedAt,
    },
  };
}

/** 計算單棟建物的各面向原始量測。 */
export function measureBuilding(ctx: LivabilityBuildContext, lng: number, lat: number): LivabilityMeasurements {
  const mrt = ctx.mrtGrid.nearest(lng, lat);
  const bus = ctx.busGrid.nearest(lng, lat);
  const storeNearest = ctx.storeGrid.nearest(lng, lat);
  const storeCount500 = ctx.storeGrid.countWithin(lng, lat, 500);
  const hospital = ctx.hospitalGrid.nearest(lng, lat);
  const clinic = ctx.clinicGrid.nearest(lng, lat);
  const park = ctx.parkGrid.nearest(lng, lat);
  const parkCount800 = ctx.parkGrid.countWithin(lng, lat, 800);
  const nimbyStd = ctx.nimbyGrid.nearest(lng, lat);
  const nimbyTower = ctx.nimbyTowerGrid.nearest(lng, lat);
  // 整體最近設施（顯示用）取兩組中較近者；分組距離另存供分組級距計算。
  const nimby = nimbyStd && nimbyTower
    ? (nimbyStd.distanceM <= nimbyTower.distanceM ? nimbyStd : nimbyTower)
    : (nimbyStd ?? nimbyTower);

  // 淹水：逐情境取命中之最深級別，換算扣分後取最嚴重一筆（不累加）
  let worst: { scenario: string; depthLevel: string; minDepthCm: number; deduction: number } | null = null;
  const byScenario = new Map<string, { depthLevel: string; minDepthCm: number }>();
  for (const index of ctx.floodIndexes) {
    if (!pointInIndexedPolygon(lng, lat, index)) continue;
    const prev = byScenario.get(index.scenarioKey);
    if (!prev || index.minDepthCm > prev.minDepthCm) {
      byScenario.set(index.scenarioKey, { depthLevel: index.depthLevel, minDepthCm: index.minDepthCm });
    }
  }
  for (const [scenario, hit] of byScenario) {
    const deduction = floodDeduction(scenario, hit.minDepthCm);
    if (!worst || deduction > worst.deduction) {
      worst = { scenario, depthLevel: hit.depthLevel, minDepthCm: hit.minDepthCm, deduction };
    }
  }

  const medicalNearest = (() => {
    if (hospital && clinic) {
      return hospital.distanceM <= clinic.distanceM
        ? { name: hospital.point.name, kind: 'hospital' as const, distanceM: hospital.distanceM }
        : { name: clinic.point.name, kind: 'clinic' as const, distanceM: clinic.distanceM };
    }
    if (hospital) return { name: hospital.point.name, kind: 'hospital' as const, distanceM: hospital.distanceM };
    if (clinic) return { name: clinic.point.name, kind: 'clinic' as const, distanceM: clinic.distanceM };
    return { name: null, kind: null, distanceM: null };
  })();

  return {
    transit: {
      mrtNearestName: mrt?.point.name ?? null,
      mrtDistanceM: mrt ? Math.round(mrt.distanceM) : null,
      busNearestName: bus?.point.name ?? null,
      busDistanceM: bus ? Math.round(bus.distanceM) : null,
      busBonus: 0, // 由 buildLivabilityScore 依距離重算，此處僅占位
    },
    living: {
      storeCount500,
      nearestName: storeNearest?.point.name ?? null,
      nearestDistanceM: storeNearest ? Math.round(storeNearest.distanceM) : null,
    },
    medical: {
      nearestName: medicalNearest.name,
      nearestKind: medicalNearest.kind,
      nearestDistanceM: medicalNearest.distanceM !== null ? Math.round(medicalNearest.distanceM) : null,
      hospitalDistanceM: hospital ? Math.round(hospital.distanceM) : null,
      clinicDistanceM: clinic ? Math.round(clinic.distanceM) : null,
    },
    park: {
      nearestName: park?.point.name ?? null,
      nearestDistanceM: park ? Math.round(park.distanceM) : null,
      count800: parkCount800,
    },
    hazard: {
      worstScenario: worst?.scenario ?? null,
      depthLevel: worst?.depthLevel ?? null,
      minDepthCm: worst?.minDepthCm ?? null,
      deduction: worst?.deduction ?? 0,
      liquefactionScored: false,
    },
    nimby: {
      nearestName: nimby?.point.name ?? null,
      nearestKind: nimby?.point.subcategory ?? null,
      distanceM: nimby ? Math.round(nimby.distanceM) : null,
      standardDistanceM: nimbyStd ? Math.round(nimbyStd.distanceM) : null,
      towerDistanceM: nimbyTower ? Math.round(nimbyTower.distanceM) : null,
      deduction: 0, // 由 buildLivabilityScore 依分組距離重算
    },
  };
}

export type DistrictScoreAggregate = {
  district: string;
  buildingCount: number;
  /** 無評分建物時為 null（不以 0 分冒充）。 */
  scoreTotal: number | null;
  scoreTransit: number | null;
  scoreLiving: number | null;
  scoreMedical: number | null;
  scorePark: number | null;
  hazardDeduction: number;
  nimbyDeduction: number;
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
  /** 是否納入淹水情境扣分（新北淹水原始檔未取得時為 false，扣分恆為 0）。 */
  includeFlood?: boolean;
  /** 是否容忍個別 POI 圖層缺檔（無捷運城市缺 mrt-exits.geojson 時以空集合計分，該面向自動重新正規化）。 */
  tolerateMissingPoiLayers?: boolean;
}): Promise<LivabilityGenerationSummary> {
  const ctx = await loadLivabilityContext(options.releaseDataDir, {
    includeFlood: options.includeFlood,
    tolerateMissingPoiLayers: options.tolerateMissingPoiLayers,
  });

  const indexRaw = JSON.parse(await readFile(path.join(options.pricePointsDir, 'index.json'), 'utf8')) as {
    districts: { district: string; slug: string }[];
  };

  const districtScores: DistrictScoreAggregate[] = [];
  const allMeasurements: LivabilityMeasurements[] = [];
  const allTotals: number[] = [];
  let buildingCount = 0;

  for (const districtMeta of indexRaw.districts) {
    const filePath = path.join(options.pricePointsDir, `${districtMeta.slug}.geojson`);
    const geojson = JSON.parse(await readFile(filePath, 'utf8')) as {
      type: 'FeatureCollection';
      metadata: Record<string, unknown>;
      features: BuildingFeature[];
    };

    const totals: number[] = [];
    const factorPoints: Record<string, number[]> = { transit: [], living: [], medical: [], park: [] };
    const hazardDeductions: number[] = [];
    const nimbyDeductions: number[] = [];

    for (const feature of geojson.features) {
      const [lng, lat] = feature.geometry.coordinates;
      const measurements = measureBuilding(ctx, lng, lat);
      const score = buildLivabilityScore(measurements, ctx.updatedAt);
      // busBonus／nimby deduction 以公式重算值回填量測紀錄，保持輸出自洽
      const transitItem = score.items.find((i) => i.key === 'transit');
      measurements.transit.busBonus = transitItem && measurements.transit.busDistanceM !== null
        ? (measurements.transit.busDistanceM <= 100 ? 10 : measurements.transit.busDistanceM <= 300 ? 5 : 0)
        : 0;
      const nimbyItem = score.items.find((i) => i.key === 'nimby');
      measurements.nimby.deduction = nimbyItem?.points !== null && nimbyItem?.points !== undefined ? -nimbyItem.points : 0;
      feature.properties.livability = score;

      totals.push(score.score);
      allTotals.push(score.score);
      for (const key of ['transit', 'living', 'medical', 'park'] as const) {
        const item = score.items.find((i) => i.key === key);
        if (item?.scored && item.points !== null) factorPoints[key].push(item.points);
      }
      const hazardItem = score.items.find((i) => i.key === 'hazard');
      hazardDeductions.push(hazardItem?.points ? -hazardItem.points : 0);
      nimbyDeductions.push(measurements.nimby.deduction);
      allMeasurements.push(measurements);
      buildingCount += 1;
    }

    await writeFile(filePath, JSON.stringify(geojson), 'utf8');

    const avg = (values: number[]): number | null => (values.length === 0 ? null : round1(values.reduce((a, b) => a + b, 0) / values.length));
    districtScores.push({
      district: districtMeta.district,
      buildingCount: totals.length,
      scoreTotal: avg(totals),
      scoreTransit: avg(factorPoints.transit),
      scoreLiving: avg(factorPoints.living),
      scoreMedical: avg(factorPoints.medical),
      scorePark: avg(factorPoints.park),
      hazardDeduction: avg(hazardDeductions) ?? 0,
      nimbyDeduction: avg(nimbyDeductions) ?? 0,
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
      detail: '各行政區逐棟環境參考分數之平均，僅供環境概覽參考，非房價預測或適居結論。',
    },
    features: boundaries.features.map((feature) => {
      const agg = scoreByDistrict.get(feature.properties.district);
      return {
        type: 'Feature' as const,
        properties: {
          district: feature.properties.district,
          scoreTotal: agg?.scoreTotal ?? null,
          scoreTransit: agg?.scoreTransit ?? null,
          scoreLiving: agg?.scoreLiving ?? null,
          scoreMedical: agg?.scoreMedical ?? null,
          scorePark: agg?.scorePark ?? null,
          hazardDeduction: agg?.hazardDeduction ?? null,
          nimbyDeduction: agg?.nimbyDeduction ?? null,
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
    feature.properties.scoreTransit = agg.scoreTransit;
    feature.properties.scoreLiving = agg.scoreLiving;
    feature.properties.scoreMedical = agg.scoreMedical;
    feature.properties.scorePark = agg.scorePark;
    feature.properties.hazardDeduction = agg.hazardDeduction;
    feature.properties.nimbyDeduction = agg.nimbyDeduction;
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

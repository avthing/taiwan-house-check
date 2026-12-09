/**
 * 任意位置量測（地址環境評分與建置端逐棟評分共用同一套量測實作）。
 *
 * 背景：逐棟評分的每個因子都是「位置量測」（最近設施距離、半徑計數、淹水點落多邊形、
 * 嫌惡分組距離），成交紀錄只提供座標。2026-12-09 起量測邏輯收斂到本模組：
 * 建置腳本 scripts/build-livability-scores.ts 與前端即時評分（src/locationScore.ts）
 * 都呼叫 createLocationMeasurer，保證同一座標在兩條路徑得到逐欄位相同的量測，
 * 再由 src/livabilityScore.ts 的 buildLivabilityScore 組成同一個分數。
 *
 * 本模組全部為純函式／純資料結構，不相依 DOM、fetch 或檔案系統，可獨立測試。
 */
import {
  NIMBY_TEMPLE_SUBCATEGORY,
  NIMBY_TOWER_SUBCATEGORY,
  floodDeduction,
} from './livabilityScore';
import type { LivabilityMeasurements } from './livabilityScore';

export type PoiPoint = {
  name: string;
  subcategory: string;
  lng: number;
  lat: number;
};

export type PoiLayerData = {
  points: PoiPoint[];
  updatedAt: string | null;
};

export const EMPTY_POI_LAYER: PoiLayerData = { points: [], updatedAt: null };

const EARTH_RADIUS_M = 6_371_000;

/** 兩點間 haversine 直線距離（公尺）。常數與原建置端 haversineM 相同，確保量測一致。 */
export function haversineMeters(lng1: number, lat1: number, lng2: number, lat2: number): number {
  const toRad = (deg: number) => (deg * Math.PI) / 180;
  const dLat = toRad(lat2 - lat1);
  const dLng = toRad(lng2 - lng1);
  const a = Math.sin(dLat / 2) ** 2
    + Math.cos(toRad(lat1)) * Math.cos(toRad(lat2)) * Math.sin(dLng / 2) ** 2;
  return 2 * EARTH_RADIUS_M * Math.asin(Math.min(1, Math.sqrt(a)));
}

/** 格網索引（0.005° ≈ 500m 細），供最近點與半徑計數查詢。演算法與原建置端 PoiGrid 相同。 */
const GRID_CELL_DEG = 0.005;
const GRID_MIN_CELL_M = 480; // 保守下限：緯度 25° 附近 0.005° 經度寬 ≈ 504m、緯度高 ≈ 556m

export class PoiGrid {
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
            const d = haversineMeters(lng, lat, p.lng, p.lat);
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
          if (haversineMeters(lng, lat, p.lng, p.lat) <= radiusM) count += 1;
        }
      }
    }
    return count;
  }
}

/** 射線法點在環內判斷（與 scripts/read-taipei-districts.ts 的 pointInRing 相同演算法）。 */
export function pointInRing(pt: readonly [number, number], ring: readonly (readonly [number, number])[]): boolean {
  const [x, y] = pt;
  let inside = false;
  for (let i = 0, j = ring.length - 1; i < ring.length; j = i, i += 1) {
    const [xi, yi] = ring[i];
    const [xj, yj] = ring[j];
    const intersects = ((yi > y) !== (yj > y)) && (x < ((xj - xi) * (y - yi)) / (yj - yi) + xi);
    if (intersects) inside = !inside;
  }
  return inside;
}

/** 判斷點是否落在單一 Polygon（在外環內且不在任何洞環內）。polygon 為環的陣列。 */
export function pointInPolygonCoords(
  pt: readonly [number, number],
  polygon: readonly (readonly (readonly [number, number])[])[],
): boolean {
  if (polygon.length === 0 || !pointInRing(pt, polygon[0])) return false;
  for (let i = 1; i < polygon.length; i += 1) {
    if (pointInRing(pt, polygon[i])) return false;
  }
  return true;
}

export type FloodScenarioFeature = {
  properties: { depthLevel: string; minDepthCm: number };
  geometry: { type: string; coordinates: unknown };
};

export type FloodScenarioGeoJson = {
  features: FloodScenarioFeature[];
};

export type FloodPolygonIndex = {
  scenarioKey: string;
  depthLevel: string;
  minDepthCm: number;
  polygons: { bbox: [number, number, number, number]; rings: [number, number][][] }[];
};

/** 將 GeoJSON 幾何正規化為「多邊形陣列」（Polygon 補一層、MultiPolygon 直接使用）。 */
function normalizePolygons(geometry: { type: string; coordinates: unknown }): [number, number][][][] {
  if (geometry.type === 'Polygon') {
    return [geometry.coordinates as [number, number][][]];
  }
  return geometry.coordinates as [number, number][][][];
}

export function buildFloodScenarioIndex(scenarioKey: string, geojson: FloodScenarioGeoJson): FloodPolygonIndex[] {
  return geojson.features.map((feature) => {
    const polygons = normalizePolygons(feature.geometry).map((polygon) => {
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

export function pointInFloodIndex(lng: number, lat: number, index: FloodPolygonIndex): boolean {
  for (const poly of index.polygons) {
    const [minLng, minLat, maxLng, maxLat] = poly.bbox;
    if (lng < minLng || lng > maxLng || lat < minLat || lat > maxLat) continue;
    if (pointInPolygonCoords([lng, lat], poly.rings)) return true;
  }
  return false;
}

/** 僅圖層呈現、不計入嫌惡扣分的子類別（nimby-facilities-expansion spec 決策 1 方案 A）。 */
export const NIMBY_DISPLAY_ONLY_SUBCATEGORIES = new Set(['機場', '矯正機關']);

/** 交通量測模式：mrt-exit 出口級（預設）；mrt-tdx-exit TDX 出入口級（臺中／高雄）；bus-primary 公車備援（無捷運城市）。 */
export type TransitMeasureMode = 'mrt-exit' | 'mrt-tdx-exit' | 'bus-primary';

/** 量測器輸入：各圖層點位（含更新日期）、淹水情境與是否納入淹水。 */
export type LocationMeasureInput = {
  mrt: PoiLayerData;
  bus: PoiLayerData;
  stores: PoiLayerData;
  medical: PoiLayerData;
  parks: PoiLayerData;
  fuel: PoiLayerData;
  nimbyFacilities: PoiLayerData;
  /** 台鐵站點位（僅 bus-primary 模式量測加分用；未提供時視為空集合）。 */
  railStations?: PoiLayerData;
  /** 交通量測模式（未提供時為 'mrt-exit'，與原行為完全相同）。 */
  transitMode?: TransitMeasureMode;
  floodScenarios: { scenarioKey: string; geojson: FloodScenarioGeoJson }[];
  includeFlood: boolean;
  /** 淹水資料更新日期（建置端臺北預設 '2023-12-31'；不納入淹水時為 null）。 */
  hazardUpdatedAt: string | null;
};

export type LocationMeasurer = {
  updatedAt: {
    transit: string | null;
    living: string | null;
    medical: string | null;
    park: string | null;
    hazard: string | null;
    nimby: string | null;
  };
  measure: (lng: number, lat: number) => LivabilityMeasurements;
};

/**
 * 建立量測器：與原建置端 loadLivabilityContext＋measureBuilding 完全相同的格網組成與量測規則。
 * 計分範圍依 nimby-facilities-expansion spec 決策 1 方案 A：機場與矯正機關僅呈現不計分；
 * 高壓電塔拆為輕級距組，寺廟／宮廟另拆一組（同輕級距、預設不列入扣分，由使用者設定決定），
 * 其餘計分設施為標準組（分組公式在 livabilityScore.ts）。
 */
export function createLocationMeasurer(input: LocationMeasureInput): LocationMeasurer {
  const mrtGrid = new PoiGrid(input.mrt.points);
  const busGrid = new PoiGrid(input.bus.points);
  const transitMode: TransitMeasureMode = input.transitMode ?? 'mrt-exit';
  const railGrid = transitMode === 'bus-primary'
    ? new PoiGrid((input.railStations ?? EMPTY_POI_LAYER).points)
    : null;
  const storeGrid = new PoiGrid(input.stores.points);
  const hospitalGrid = new PoiGrid(input.medical.points.filter((p) => p.subcategory === '醫院'));
  const clinicGrid = new PoiGrid(input.medical.points.filter((p) => p.subcategory !== '醫院'));
  const parkGrid = new PoiGrid(input.parks.points);
  const nimbyGrid = new PoiGrid(
    [
      ...input.fuel.points,
      ...input.nimbyFacilities.points.filter((p) => !NIMBY_DISPLAY_ONLY_SUBCATEGORIES.has(p.subcategory)),
    ].filter((p) => p.subcategory !== NIMBY_TOWER_SUBCATEGORY && p.subcategory !== NIMBY_TEMPLE_SUBCATEGORY),
  );
  const nimbyTowerGrid = new PoiGrid(
    input.nimbyFacilities.points.filter(
      (p) => p.subcategory === NIMBY_TOWER_SUBCATEGORY && !NIMBY_DISPLAY_ONLY_SUBCATEGORIES.has(p.subcategory),
    ),
  );
  // 寺廟／宮廟獨立成組：永遠量測最近距離，但是否列入扣分由使用者設定決定（預設不列入）。
  const nimbyTempleGrid = new PoiGrid(
    input.nimbyFacilities.points.filter(
      (p) => p.subcategory === NIMBY_TEMPLE_SUBCATEGORY && !NIMBY_DISPLAY_ONLY_SUBCATEGORIES.has(p.subcategory),
    ),
  );
  const floodIndexes: FloodPolygonIndex[] = [];
  if (input.includeFlood) {
    for (const scenario of input.floodScenarios) {
      floodIndexes.push(...buildFloodScenarioIndex(scenario.scenarioKey, scenario.geojson));
    }
  }

  const updatedAt = {
    transit: transitMode === 'bus-primary' ? (input.bus.updatedAt ?? input.mrt.updatedAt) : input.mrt.updatedAt,
    living: input.stores.updatedAt,
    medical: input.medical.updatedAt,
    park: input.parks.updatedAt,
    hazard: input.includeFlood ? input.hazardUpdatedAt : null,
    nimby: input.nimbyFacilities.updatedAt,
  };

  function measure(lng: number, lat: number): LivabilityMeasurements {
    const mrt = mrtGrid.nearest(lng, lat);
    const bus = busGrid.nearest(lng, lat);
    const storeNearest = storeGrid.nearest(lng, lat);
    const storeCount500 = storeGrid.countWithin(lng, lat, 500);
    const hospital = hospitalGrid.nearest(lng, lat);
    const clinic = clinicGrid.nearest(lng, lat);
    const park = parkGrid.nearest(lng, lat);
    const parkCount800 = parkGrid.countWithin(lng, lat, 800);
    const nimbyStd = nimbyGrid.nearest(lng, lat);
    const nimbyTower = nimbyTowerGrid.nearest(lng, lat);
    const nimbyTemple = nimbyTempleGrid.nearest(lng, lat);
    // 整體最近設施（顯示用）取三組中最近者；分組距離另存供分組級距計算。
    const nimbyCandidates = [nimbyStd, nimbyTower, nimbyTemple].filter(
      (c): c is NonNullable<typeof c> => c !== null,
    );
    const nimby = nimbyCandidates.length > 0
      ? nimbyCandidates.reduce((a, b) => (a.distanceM <= b.distanceM ? a : b))
      : null;

    // 淹水：逐情境取命中之最深級別，換算扣分後取最嚴重一筆（不累加）
    let worst: { scenario: string; depthLevel: string; minDepthCm: number; deduction: number } | null = null;
    const byScenario = new Map<string, { depthLevel: string; minDepthCm: number }>();
    for (const index of floodIndexes) {
      if (!pointInFloodIndex(lng, lat, index)) continue;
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

    const rail = railGrid ? railGrid.nearest(lng, lat) : null;

    return {
      transit: {
        mrtNearestName: mrt?.point.name ?? null,
        mrtDistanceM: mrt ? Math.round(mrt.distanceM) : null,
        busNearestName: bus?.point.name ?? null,
        busDistanceM: bus ? Math.round(bus.distanceM) : null,
        busBonus: 0, // 由 buildLivabilityScore 依距離重算，此處僅占位
        // 交通模式欄位僅在非預設模式時寫入，確保出口級城市（臺北／新北／桃園）量測輸出與原版逐欄位相同
        ...(transitMode === 'mrt-tdx-exit' ? { mrtMeasureKind: 'tdx-exit' as const } : {}),
        ...(transitMode === 'bus-primary'
          ? {
            busPrimary: true as const,
            railNearestName: rail?.point.name ?? null,
            railDistanceM: rail ? Math.round(rail.distanceM) : null,
            railBonus: 0, // 由 buildLivabilityScore 依距離重算，此處僅占位
          }
          : {}),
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
        templeDistanceM: nimbyTemple ? Math.round(nimbyTemple.distanceM) : null,
        deduction: 0, // 由 buildLivabilityScore 依分組距離重算
      },
    };
  }

  return { updatedAt, measure };
}

export type BoundaryFeatureCollection = {
  features: {
    properties: { district?: unknown };
    geometry: { type: string; coordinates: unknown } | null;
  }[];
};

/** 在行政區界 GeoJSON 中找包含該點的行政區名（找不到回傳 null，供涵蓋範圍檢查）。 */
export function findDistrictAtPoint(boundary: BoundaryFeatureCollection, lng: number, lat: number): string | null {
  for (const feature of boundary.features) {
    const district = feature.properties?.district;
    if (typeof district !== 'string' || !feature.geometry) continue;
    const polygons = normalizePolygons(feature.geometry);
    for (const polygon of polygons) {
      if (pointInPolygonCoords([lng, lat], polygon)) return district;
    }
  }
  return null;
}

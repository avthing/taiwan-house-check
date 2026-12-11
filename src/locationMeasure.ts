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
  HAZARD_MAX_DEDUCTION,
  debrisFlowDeduction,
  faultDeduction,
  floodDeduction,
  liquefactionDeduction,
  sensitiveLandslideDeduction,
} from './livabilityScore';
import type { HazardLevel, LivabilityMeasurements } from './livabilityScore';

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

/** 活動斷層線段（經緯度端點；由 GeoJSON LineString／MultiLineString 拆解）。 */
export type FaultSegment = {
  x1: number;
  y1: number;
  x2: number;
  y2: number;
};

/** 點到線段的最短距離（公尺）：先在經緯度平面（經度以 cos 緯度縮放）求垂足，再以 haversine 換算。 */
export function pointSegmentDistanceM(lng: number, lat: number, seg: FaultSegment): number {
  const cosLat = Math.cos((lat * Math.PI) / 180);
  const x1 = (seg.x1 - lng) * cosLat;
  const y1 = seg.y1 - lat;
  const x2 = (seg.x2 - lng) * cosLat;
  const y2 = seg.y2 - lat;
  const dx = x2 - x1;
  const dy = y2 - y1;
  const len2 = dx * dx + dy * dy;
  let t = len2 === 0 ? 0 : -((x1 * dx + y1 * dy) / len2);
  t = Math.max(0, Math.min(1, t));
  const closestLng = lng + (x1 + t * dx) / cosLat;
  const closestLat = lat + (y1 + t * dy);
  return haversineMeters(lng, lat, closestLng, closestLat);
}

const SEGMENT_GRID_CELL_DEG = 0.05; // 約 5km 格：斷層線稀疏，粗格才能以少量環數覆蓋全臺
const SEGMENT_GRID_MIN_CELL_M = 4800;

/** 斷層線段格網索引（環狀擴張查詢，與 PoiGrid 相同的終止條件）。 */
export class SegmentGrid {
  private cells = new Map<string, FaultSegment[]>();

  constructor(segments: readonly FaultSegment[]) {
    for (const seg of segments) {
      const minCx = Math.floor(Math.min(seg.x1, seg.x2) / SEGMENT_GRID_CELL_DEG);
      const maxCx = Math.floor(Math.max(seg.x1, seg.x2) / SEGMENT_GRID_CELL_DEG);
      const minCy = Math.floor(Math.min(seg.y1, seg.y2) / SEGMENT_GRID_CELL_DEG);
      const maxCy = Math.floor(Math.max(seg.y1, seg.y2) / SEGMENT_GRID_CELL_DEG);
      for (let cx = minCx; cx <= maxCx; cx += 1) {
        for (let cy = minCy; cy <= maxCy; cy += 1) {
          const key = `${cx},${cy}`;
          const bucket = this.cells.get(key);
          if (bucket) bucket.push(seg);
          else this.cells.set(key, [seg]);
        }
      }
    }
  }

  /** 最近線段距離（公尺）；無任何線段時回傳 null。 */
  nearest(lng: number, lat: number): number | null {
    if (this.cells.size === 0) return null;
    const cx = Math.floor(lng / SEGMENT_GRID_CELL_DEG);
    const cy = Math.floor(lat / SEGMENT_GRID_CELL_DEG);
    let bestD = Number.POSITIVE_INFINITY;
    const MAX_RING = 60; // 60 環 × 5km ≈ 300km，覆蓋全臺任一點到最近斷層線
    for (let ring = 0; ring <= MAX_RING; ring += 1) {
      for (let dx = -ring; dx <= ring; dx += 1) {
        for (let dy = -ring; dy <= ring; dy += 1) {
          if (Math.max(Math.abs(dx), Math.abs(dy)) !== ring) continue;
          const bucket = this.cells.get(`${cx + dx},${cy + dy}`);
          if (!bucket) continue;
          for (const seg of bucket) {
            const d = pointSegmentDistanceM(lng, lat, seg);
            if (d < bestD) bestD = d;
          }
        }
      }
      if (Number.isFinite(bestD) && bestD <= ring * SEGMENT_GRID_MIN_CELL_M) break;
      if (ring === MAX_RING) break;
    }
    return Number.isFinite(bestD) ? bestD : null;
  }
}

/** 由 GeoJSON 幾何拆解斷層線段（LineString／MultiLineString；其餘幾何忽略）。 */
export function segmentsFromLineGeometry(geometry: { type: string; coordinates: unknown }): FaultSegment[] {
  const lines: [number, number][][] = [];
  if (geometry.type === 'LineString') lines.push(geometry.coordinates as [number, number][]);
  else if (geometry.type === 'MultiLineString') lines.push(...(geometry.coordinates as [number, number][][]));
  else return [];
  const segments: FaultSegment[] = [];
  for (const line of lines) {
    for (let i = 0; i + 1 < line.length; i += 1) {
      const [x1, y1] = line[i];
      const [x2, y2] = line[i + 1];
      if (Number.isFinite(x1) && Number.isFinite(y1) && Number.isFinite(x2) && Number.isFinite(y2)) {
        segments.push({ x1, y1, x2, y2 });
      }
    }
  }
  return segments;
}

/** 帶分級值的面圖層多邊形（bbox 預檢＋射線法點在面內判斷）。 */
export type IndexedHazardPolygon<T> = {
  bbox: [number, number, number, number];
  rings: [number, number][][];
  value: T;
};

const POLYGON_GRID_CELL_DEG = 0.05;

/** 面圖層格網索引：以 bbox 粗格過濾候選，再逐一做點在面內判斷；回傳所有命中圖元的值。 */
export class PolygonValueIndex<T> {
  private cells = new Map<string, number[]>();
  private polygons: IndexedHazardPolygon<T>[] = [];

  constructor(polygons: readonly IndexedHazardPolygon<T>[]) {
    this.polygons = [...polygons];
    polygons.forEach((poly, idx) => {
      const [minLng, minLat, maxLng, maxLat] = poly.bbox;
      const minCx = Math.floor(minLng / POLYGON_GRID_CELL_DEG);
      const maxCx = Math.floor(maxLng / POLYGON_GRID_CELL_DEG);
      const minCy = Math.floor(minLat / POLYGON_GRID_CELL_DEG);
      const maxCy = Math.floor(maxLat / POLYGON_GRID_CELL_DEG);
      for (let cx = minCx; cx <= maxCx; cx += 1) {
        for (let cy = minCy; cy <= maxCy; cy += 1) {
          const key = `${cx},${cy}`;
          const bucket = this.cells.get(key);
          if (bucket) bucket.push(idx);
          else this.cells.set(key, [idx]);
        }
      }
    });
  }

  /** 回傳包含該點的所有圖元值（無命中為空陣列；重疊圖元由呼叫端取最嚴重者）。 */
  query(lng: number, lat: number): T[] {
    const cx = Math.floor(lng / POLYGON_GRID_CELL_DEG);
    const cy = Math.floor(lat / POLYGON_GRID_CELL_DEG);
    const candidates = this.cells.get(`${cx},${cy}`);
    if (!candidates) return [];
    const hits: T[] = [];
    const seen = new Set<number>();
    for (const idx of candidates) {
      if (seen.has(idx)) continue;
      seen.add(idx);
      const poly = this.polygons[idx];
      const [minLng, minLat, maxLng, maxLat] = poly.bbox;
      if (lng < minLng || lng > maxLng || lat < minLat || lat > maxLat) continue;
      if (pointInPolygonCoords([lng, lat], poly.rings)) hits.push(poly.value);
    }
    return hits;
  }
}

/** 由 GeoJSON 幾何建立帶分級值的索引多邊形（Polygon／MultiPolygon）。 */
export function indexedPolygonsFromGeometry<T>(
  geometry: { type: string; coordinates: unknown },
  value: T,
): IndexedHazardPolygon<T>[] {
  return normalizePolygons(geometry).map((polygon) => {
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
    return { bbox: [minLng, minLat, maxLng, maxLat] as [number, number, number, number], rings: polygon, value };
  });
}

/** 分級嚴重程度排序（重疊圖元取最嚴重者；'none' 為已分析無潛勢，低於 low）。 */
const HAZARD_LEVEL_RANK: Record<string, number> = { high: 3, medium: 2, low: 1, none: 0 };

export function worstHazardLevel(values: readonly (string | null | undefined)[]): HazardLevel | 'none' | null {
  let best: HazardLevel | 'none' | null = null;
  let bestRank = -1;
  for (const v of values) {
    if (v !== 'high' && v !== 'medium' && v !== 'low' && v !== 'none') continue;
    const rank = HAZARD_LEVEL_RANK[v];
    if (rank > bestRank) {
      bestRank = rank;
      best = v;
    }
  }
  return best;
}

/** 僅圖層呈現、不計入嫌惡扣分的子類別（nimby-facilities-expansion spec 決策 1 方案 A）。 */
export const NIMBY_DISPLAY_ONLY_SUBCATEGORIES = new Set(['機場', '矯正機關']);

/** 交通量測模式：mrt-exit 出口級（預設）；mrt-tdx-exit TDX 出入口級（臺中／高雄）；bus-primary 公車備援（無捷運城市）。 */
export type TransitMeasureMode = 'mrt-exit' | 'mrt-tdx-exit' | 'bus-primary';

/** 斷層線 GeoJSON（建置端 hazard-fault.geojson；LineString／MultiLineString）。 */
export type FaultLineGeoJson = {
  features: { geometry: { type: string; coordinates: unknown } }[];
};

/** 土壤液化面 GeoJSON（建置端 hazard-liquefaction.geojson；properties.level 為 high／medium／low／none）。 */
export type LiquefactionGeoJson = {
  features: { properties: { level: string }; geometry: { type: string; coordinates: unknown } }[];
};

/** 土石流影響範圍面 GeoJSON（建置端 hazard-debrisflow.geojson；properties.risk 為 high／medium／low）。 */
export type DebrisFlowGeoJson = {
  features: { properties: { risk: string }; geometry: { type: string; coordinates: unknown } }[];
};

/** 山崩與地滑地質敏感區面 GeoJSON（建置端 hazard-sensitive.geojson；屬性不影響計分）。 */
export type SensitiveGeoJson = {
  features: { geometry: { type: string; coordinates: unknown } }[];
};

/** 量測器輸入：各圖層點位（含更新日期）、淹水情境與是否納入淹水。 */
export type LocationMeasureInput = {
  mrt: PoiLayerData;
  bus: PoiLayerData;
  stores: PoiLayerData;
  medical: PoiLayerData;
  parks: PoiLayerData;
  fuel: PoiLayerData;
  nimbyFacilities: PoiLayerData;
  /** 台鐵／高鐵站點位（subcategory 區分；全模式量測加分用，未提供時視為空集合）。 */
  railStations?: PoiLayerData;
  /** 轉運站點位（OSM amenity=bus_station；全模式量測加分用，未提供時視為空集合）。 */
  transferStations?: PoiLayerData;
  /** YouBike 站點位（全模式量測加分用，未提供時視為空集合）。 */
  youbikeStations?: PoiLayerData;
  /** 交通量測模式（未提供時為 'mrt-exit'，與原行為完全相同）。 */
  transitMode?: TransitMeasureMode;
  floodScenarios: { scenarioKey: string; geojson: FloodScenarioGeoJson }[];
  includeFlood: boolean;
  /** 淹水資料更新日期（建置端臺北預設 '2023-12-31'；不納入淹水時為 null）。 */
  hazardUpdatedAt: string | null;
  /** 活動斷層線（未提供時斷層不計分，明細標示無資料）。 */
  faultLines?: FaultLineGeoJson;
  /** 土壤液化面（未提供時液化不計分，明細標示無資料）。 */
  liquefaction?: LiquefactionGeoJson;
  /** 土石流影響範圍面（未提供時土石流不計分，明細標示無資料）。 */
  debrisFlow?: DebrisFlowGeoJson;
  /** 山崩與地滑地質敏感區面（未提供時敏感區不計分，明細標示無資料）。 */
  sensitive?: SensitiveGeoJson;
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
  // 六運具全計入（2026-12-11）：台鐵／高鐵依 subcategory 拆格網全模式啟用
  //（舊版僅 bus-primary 量測台鐵且未拆高鐵，臺南／新竹縣高鐵站曾被當台鐵給分）；
  // 轉運站與 YouBike 同樣全模式量測。點位僅計所屬縣市境內（圖層依城市裁切），
  // 跨縣市邊界鄰近站點未計入，介面口徑標示見評分方式。
  const railPoints = (input.railStations ?? EMPTY_POI_LAYER).points;
  const railGrid = new PoiGrid(railPoints.filter((p) => p.subcategory !== '高鐵站')); // 無 subcategory 的舊資料視為台鐵
  const hsrGrid = new PoiGrid(railPoints.filter((p) => p.subcategory === '高鐵站'));
  const transferGrid = new PoiGrid((input.transferStations ?? EMPTY_POI_LAYER).points);
  const youbikeGrid = new PoiGrid((input.youbikeStations ?? EMPTY_POI_LAYER).points);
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
  // 自然災害（2026-12-10 四災進評分）：斷層以線段格網量最近距離，
  // 液化／土石流／敏感區以面格網索引做點在面內判斷（重疊圖元取最嚴重等級）。
  const faultGrid = input.faultLines
    ? new SegmentGrid(input.faultLines.features.flatMap((f) => segmentsFromLineGeometry(f.geometry)))
    : null;
  const liquefactionIndex = input.liquefaction
    ? new PolygonValueIndex(
      input.liquefaction.features.flatMap((f) => indexedPolygonsFromGeometry(f.geometry, f.properties.level)),
    )
    : null;
  const debrisFlowIndex = input.debrisFlow
    ? new PolygonValueIndex(
      input.debrisFlow.features.flatMap((f) => indexedPolygonsFromGeometry(f.geometry, f.properties.risk)),
    )
    : null;
  const sensitiveIndex = input.sensitive
    ? new PolygonValueIndex(
      input.sensitive.features.flatMap((f) => indexedPolygonsFromGeometry(f.geometry, true)),
    )
    : null;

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

    // 四種災害：斷層最近距離、液化／土石流最嚴重等級、敏感區是否在內。
    // 液化未落入任何圖元＝不在分析範圍內（無資料），與落入 NOT 圖元（無潛勢）區分；
    // 土石流與敏感區面外＝無此風險（有圖資時為已量測的 0 分）。
    const faultDistance = faultGrid ? faultGrid.nearest(lng, lat) : null;
    const liquefactionLevel = liquefactionIndex ? worstHazardLevel(liquefactionIndex.query(lng, lat)) : null;
    const debrisFlowLevel = debrisFlowIndex ? worstHazardLevel(debrisFlowIndex.query(lng, lat)) : null;
    // 土石流圖元只有 high／medium／low 三級，不會有 'none'；防禦性轉為 null。
    const debrisFlowRisk = debrisFlowLevel === 'none' ? null : debrisFlowLevel;
    const sensitiveInside = sensitiveIndex ? sensitiveIndex.query(lng, lat).length > 0 : false;
    const floodDed = worst?.deduction ?? 0;
    const faultDed = faultDeduction(faultDistance);
    const liquefactionDed = liquefactionDeduction(liquefactionLevel);
    const debrisFlowDed = debrisFlowDeduction(debrisFlowRisk);
    const sensitiveDed = sensitiveLandslideDeduction(sensitiveInside);
    const hazardDeduction = Math.min(
      HAZARD_MAX_DEDUCTION,
      floodDed + faultDed + liquefactionDed + debrisFlowDed + sensitiveDed,
    );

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

    const rail = railGrid.nearest(lng, lat);
    const hsr = hsrGrid.nearest(lng, lat);
    const transfer = transferGrid.nearest(lng, lat);
    const youbike = youbikeGrid.nearest(lng, lat);

    return {
      transit: {
        mrtNearestName: mrt?.point.name ?? null,
        mrtDistanceM: mrt ? Math.round(mrt.distanceM) : null,
        busNearestName: bus?.point.name ?? null,
        busDistanceM: bus ? Math.round(bus.distanceM) : null,
        busBonus: 0, // 由 buildLivabilityScore 依距離重算，此處僅占位
        // 交通模式欄位僅在非預設模式時寫入；六運具量測欄位全模式寫入（2026-12-11 擴大）
        ...(transitMode === 'mrt-tdx-exit' ? { mrtMeasureKind: 'tdx-exit' as const } : {}),
        ...(transitMode === 'bus-primary' ? { busPrimary: true as const } : {}),
        railNearestName: rail?.point.name ?? null,
        railDistanceM: rail ? Math.round(rail.distanceM) : null,
        railBonus: 0, // 由 buildLivabilityScore 依距離重算，此處僅占位
        hsrNearestName: hsr?.point.name ?? null,
        hsrDistanceM: hsr ? Math.round(hsr.distanceM) : null,
        hsrBonus: 0,
        transferNearestName: transfer?.point.name ?? null,
        transferDistanceM: transfer ? Math.round(transfer.distanceM) : null,
        transferBonus: 0,
        youbikeNearestName: youbike?.point.name ?? null,
        youbikeDistanceM: youbike ? Math.round(youbike.distanceM) : null,
        youbikeBonus: 0,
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
        deduction: hazardDeduction,
        floodScored: input.includeFlood,
        faultDistanceM: faultDistance === null ? null : Math.round(faultDistance),
        liquefactionLevel,
        liquefactionScored: liquefactionLevel !== null,
        debrisFlowRisk,
        debrisFlowScored: debrisFlowIndex !== null,
        sensitiveLandslide: sensitiveInside,
        sensitiveScored: sensitiveIndex !== null,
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

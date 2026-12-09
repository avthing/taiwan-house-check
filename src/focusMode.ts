/**
 * 建物專注模式共用計算：距離圈（geodesic 圓）、直線距離與圈內設施數量統計。
 * 全部為純函式，不相依地圖或 DOM，供 TaipeiMap 與明細面板共用並可獨立測試。
 */

export type LngLat = [number, number];

/** 專注模式距離圈半徑（公尺），由小到大。 */
export const FOCUS_RADII_M = [500, 1000, 1500] as const;

const EARTH_RADIUS_M = 6_371_008.8;
const DEG = Math.PI / 180;

/** 兩點間的大圓直線距離（公尺），使用 haversine 公式。 */
export function haversineMeters(a: LngLat, b: LngLat): number {
  const dLat = (b[1] - a[1]) * DEG;
  const dLng = (b[0] - a[0]) * DEG;
  const lat1 = a[1] * DEG;
  const lat2 = b[1] * DEG;
  const h = Math.sin(dLat / 2) ** 2 + Math.cos(lat1) * Math.cos(lat2) * Math.sin(dLng / 2) ** 2;
  return 2 * EARTH_RADIUS_M * Math.asin(Math.min(1, Math.sqrt(h)));
}

/**
 * 由中心點沿方位角與距離推算目的地座標（球面公式），
 * 產生 geodesic 圓的封閉環座標（含首尾重複點，共 steps + 1 點）。
 */
export function geodesicCircleCoordinates(center: LngLat, radiusM: number, steps = 128): LngLat[] {
  const [lngDeg, latDeg] = center;
  const lng = lngDeg * DEG;
  const lat = latDeg * DEG;
  const angular = radiusM / EARTH_RADIUS_M;
  const sinLat = Math.sin(lat);
  const cosLat = Math.cos(lat);
  const sinD = Math.sin(angular);
  const cosD = Math.cos(angular);
  const ring: LngLat[] = [];
  for (let i = 0; i <= steps; i += 1) {
    const bearing = (i / steps) * Math.PI * 2;
    const destLat = Math.asin(sinLat * cosD + cosLat * sinD * Math.cos(bearing));
    const destLng = lng + Math.atan2(
      Math.sin(bearing) * sinD * cosLat,
      cosD - sinLat * Math.sin(destLat),
    );
    ring.push([destLng / DEG, destLat / DEG]);
  }
  return ring;
}

/** 圓的正北點座標（供距離標籤定位）。 */
function circleNorthPoint(center: LngLat, radiusM: number): LngLat {
  const ring = geodesicCircleCoordinates(center, radiusM, 4);
  // steps=4 時第 0 點方位角為 0（正北）
  return ring[0];
}

export type FocusCircleFeature = {
  type: 'Feature';
  properties: { kind: 'ring' | 'label'; radiusM: number; label: string };
  geometry:
    | { type: 'Polygon'; coordinates: LngLat[][] }
    | { type: 'Point'; coordinates: LngLat };
};

export type FocusCirclesGeoJson = {
  type: 'FeatureCollection';
  features: FocusCircleFeature[];
};

/**
 * 產生距離圈 GeoJSON：每個半徑一個多邊形（大圈在前，讓小圈填色疊在上方）
 * 加上一個位於圓正北邊的標籤點（label 如「500m」）。
 */
export function buildFocusCirclesGeoJson(center: LngLat): FocusCirclesGeoJson {
  const features: FocusCircleFeature[] = [];
  const sorted = [...FOCUS_RADII_M].sort((a, b) => b - a);
  for (const radiusM of sorted) {
    features.push({
      type: 'Feature',
      properties: { kind: 'ring', radiusM, label: `${radiusM}m` },
      geometry: { type: 'Polygon', coordinates: [geodesicCircleCoordinates(center, radiusM)] },
    });
  }
  for (const radiusM of FOCUS_RADII_M) {
    features.push({
      type: 'Feature',
      properties: { kind: 'label', radiusM, label: `${radiusM}m` },
      geometry: { type: 'Point', coordinates: circleNorthPoint(center, radiusM) },
    });
  }
  return { type: 'FeatureCollection', features };
}

export const EMPTY_FOCUS_CIRCLES: FocusCirclesGeoJson = { type: 'FeatureCollection', features: [] };

/**
 * 統計各半徑內的設施數量（累計制：回傳陣列與 FOCUS_RADII_M 對應，
 * 每格為「該半徑（含）以內」的點數）。
 */
export function countFacilitiesWithinRadii(center: LngLat, points: readonly LngLat[]): number[] {
  const counts = FOCUS_RADII_M.map(() => 0);
  for (const point of points) {
    const distance = haversineMeters(center, point);
    for (let i = 0; i < FOCUS_RADII_M.length; i += 1) {
      if (distance <= FOCUS_RADII_M[i]) counts[i] += 1;
    }
  }
  return counts;
}

/** 明細面板「圈內設施清單」單一類別的統計結果。 */
export type PoiRadiusSummary = {
  layerId: string;
  /** 圖層既有中文標題。 */
  title: string;
  /** 與 FOCUS_RADII_M 對應的累計數量。 */
  counts: number[];
};

/** 從 GeoJSON FeatureCollection 擷取所有 Point 座標（忽略非點位幾何）。 */
export function extractPointCoordinates(data: unknown): LngLat[] {
  if (!data || typeof data !== 'object') return [];
  const features = (data as { features?: unknown }).features;
  if (!Array.isArray(features)) return [];
  const points: LngLat[] = [];
  for (const feature of features) {
    const geometry = (feature as { geometry?: { type?: string; coordinates?: unknown } } | null)?.geometry;
    if (!geometry || geometry.type !== 'Point' || !Array.isArray(geometry.coordinates)) continue;
    const [lng, lat] = geometry.coordinates as [unknown, unknown];
    if (typeof lng === 'number' && typeof lat === 'number' && Number.isFinite(lng) && Number.isFinite(lat)) {
      points.push([lng, lat]);
    }
  }
  return points;
}

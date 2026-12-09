import { readFile } from 'node:fs/promises';

export type Position = [number, number];
export type LinearRing = Position[];
export type PolygonCoords = LinearRing[];

export type DistrictBoundary = {
  district: string;
  labelPoint: Position;
  bbox: [number, number, number, number];
  geometry: {
    type: 'MultiPolygon';
    coordinates: PolygonCoords[];
  };
};

type DbfField = {
  name: string;
  length: number;
};

function round5(value: number): number {
  return Math.round(value * 100_000) / 100_000;
}

/** 計算有向面積（ESRI Shapefile 規範：順時針為外環負值，逆時針為洞環正值）。 */
function signedRingArea(ring: LinearRing): number {
  let area = 0;
  for (let i = 0; i < ring.length - 1; i += 1) {
    const [x1, y1] = ring[i];
    const [x2, y2] = ring[i + 1];
    area += x1 * y2 - x2 * y1;
  }
  return area / 2;
}

/** 射線法判斷點是否落在單一閉合環內。 */
export function pointInRing(pt: Position, ring: LinearRing): boolean {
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

/** 判斷點是否落在單一 Polygon（在外環內且不在任何洞環內）。 */
export function pointInPolygon(pt: Position, polygon: PolygonCoords): boolean {
  if (polygon.length === 0 || !pointInRing(pt, polygon[0])) return false;
  for (let i = 1; i < polygon.length; i += 1) {
    if (pointInRing(pt, polygon[i])) return false;
  }
  return true;
}

/** 判斷點是否落在 MultiPolygon 內部。 */
export function pointInMultiPolygon(pt: Position, polygons: readonly PolygonCoords[]): boolean {
  return polygons.some((poly) => pointInPolygon(pt, poly));
}

function pointToSegmentDistSq(px: number, py: number, ax: number, ay: number, bx: number, by: number): number {
  let dx = bx - ax;
  let dy = by - ay;
  if (dx === 0 && dy === 0) return (px - ax) ** 2 + (py - ay) ** 2;
  let t = ((px - ax) * dx + (py - ay) * dy) / (dx * dx + dy * dy);
  t = Math.max(0, Math.min(1, t));
  const cx = ax + t * dx;
  const cy = ay + t * dy;
  return (px - cx) ** 2 + (py - cy) ** 2;
}

function distToPolygonBoundary(pt: Position, polygon: PolygonCoords): number {
  let minSq = Infinity;
  for (const ring of polygon) {
    for (let i = 0; i < ring.length - 1; i += 1) {
      const d = pointToSegmentDistSq(pt[0], pt[1], ring[i][0], ring[i][1], ring[i + 1][0], ring[i + 1][1]);
      if (d < minSq) minSq = d;
    }
  }
  return Math.sqrt(minSq);
}

export function computeMultiPolygonBbox(polygons: readonly PolygonCoords[]): [number, number, number, number] {
  let minLng = Infinity;
  let minLat = Infinity;
  let maxLng = -Infinity;
  let maxLat = -Infinity;
  for (const poly of polygons) {
    for (const ring of poly) {
      for (const [lng, lat] of ring) {
        if (lng < minLng) minLng = lng;
        if (lat < minLat) minLat = lat;
        if (lng > maxLng) maxLng = lng;
        if (lat > maxLat) maxLat = lat;
      }
    }
  }
  return [round5(minLng), round5(minLat), round5(maxLng), round5(maxLat)];
}

/** 計算保證位於最大主多邊形內部且視覺置中的極點（簡化 Pole of Inaccessibility）。 */
export function computeInteriorPoint(polygons: readonly PolygonCoords[]): Position {
  let mainPoly = polygons[0];
  let bestArea = -1;
  for (const poly of polygons) {
    const area = Math.abs(signedRingArea(poly[0]));
    if (area > bestArea) {
      bestArea = area;
      mainPoly = poly;
    }
  }

  const [minLng, minLat, maxLng, maxLat] = computeMultiPolygonBbox([mainPoly]);
  // 兩階精細網格搜尋：先粗搜 16x16，再圍繞最佳候選細搜 10x10，找出離邊界最遠的嚴格內部點
  let bestPt: Position = [(minLng + maxLng) / 2, (minLat + maxLat) / 2];
  let bestDist = pointInPolygon(bestPt, mainPoly) ? distToPolygonBoundary(bestPt, mainPoly) : -1;

  const steps = 16;
  const dx = (maxLng - minLng) / steps;
  const dy = (maxLat - minLat) / steps;
  for (let ix = 0; ix <= steps; ix += 1) {
    for (let iy = 0; iy <= steps; iy += 1) {
      const candidate: Position = [minLng + (ix + 0.5) * dx, minLat + (iy + 0.5) * dy];
      if (!pointInPolygon(candidate, mainPoly)) continue;
      const dist = distToPolygonBoundary(candidate, mainPoly);
      if (dist > bestDist) {
        bestDist = dist;
        bestPt = candidate;
      }
    }
  }

  // 第二階局部微調
  const fineSteps = 8;
  const rLng = dx;
  const rLat = dy;
  const baseLng = bestPt[0];
  const baseLat = bestPt[1];
  for (let ix = -fineSteps; ix <= fineSteps; ix += 1) {
    for (let iy = -fineSteps; iy <= fineSteps; iy += 1) {
      const candidate: Position = [baseLng + (ix / fineSteps) * rLng, baseLat + (iy / fineSteps) * rLat];
      if (!pointInPolygon(candidate, mainPoly)) continue;
      const dist = distToPolygonBoundary(candidate, mainPoly);
      if (dist > bestDist) {
        bestDist = dist;
        bestPt = candidate;
      }
    }
  }

  return [round5(bestPt[0]), round5(bestPt[1])];
}

/** 解析 UTF-8 DBF 屬性表。 */
function parseDbf(buf: Buffer): Record<string, string>[] {
  const numRecords = buf.readUInt32LE(4);
  const headerLength = buf.readUInt16LE(8);
  const recordLength = buf.readUInt16LE(10);

  const fields: DbfField[] = [];
  let offset = 32;
  while (offset < headerLength && buf[offset] !== 0x0d) {
    const rawName = buf.subarray(offset, offset + 11);
    const zeroIdx = rawName.indexOf(0);
    const name = rawName.subarray(0, zeroIdx === -1 ? 11 : zeroIdx).toString('ascii').trim();
    const length = buf[offset + 16];
    fields.push({ name, length });
    offset += 32;
  }

  const records: Record<string, string>[] = [];
  let recOffset = headerLength;
  for (let i = 0; i < numRecords; i += 1) {
    const deleted = buf[recOffset] === 0x2a;
    let pos = recOffset + 1;
    const row: Record<string, string> = {};
    for (const field of fields) {
      const value = buf.subarray(pos, pos + field.length).toString('utf8').replace(/\0/g, '').trim();
      row[field.name] = value;
      pos += field.length;
    }
    if (!deleted) records.push(row);
    recOffset += recordLength;
  }
  return records;
}

/** 解析 ESRI Polygon Shapefile（ShapeType = 5）全部記錄。 */
function parseShpPolygons(buf: Buffer): PolygonCoords[][] {
  const results: PolygonCoords[][] = [];
  let offset = 100; // 跳過 100 bytes 檔頭

  while (offset + 8 <= buf.byteLength) {
    const contentLengthBytes = buf.readInt32BE(offset + 4) * 2;
    offset += 8;
    const recordEnd = offset + contentLengthBytes;
    const shapeType = buf.readInt32LE(offset);

    if (shapeType !== 5) {
      results.push([]);
      offset = recordEnd;
      continue;
    }

    const numParts = buf.readInt32LE(offset + 36);
    const numPoints = buf.readInt32LE(offset + 40);
    const partsOffset = offset + 44;
    const pointsOffset = partsOffset + numParts * 4;

    const partStarts: number[] = [];
    for (let p = 0; p < numParts; p += 1) {
      partStarts.push(buf.readInt32LE(partsOffset + p * 4));
    }

    const polygons: PolygonCoords[] = [];
    for (let p = 0; p < numParts; p += 1) {
      const startIdx = partStarts[p];
      const endIdx = p + 1 < numParts ? partStarts[p + 1] : numPoints;
      const ring: LinearRing = [];
      for (let idx = startIdx; idx < endIdx; idx += 1) {
        const ptOff = pointsOffset + idx * 16;
        const lon = round5(buf.readDoubleLE(ptOff));
        const lat = round5(buf.readDoubleLE(ptOff + 8));
        ring.push([lon, lat]);
      }
      if (ring.length < 4) continue;
      const first = ring[0];
      const last = ring[ring.length - 1];
      if (first[0] !== last[0] || first[1] !== last[1]) {
        ring.push([first[0], first[1]]);
      }

      const area = signedRingArea(ring);
      if (area <= 0 || polygons.length === 0) {
        polygons.push([[...ring].reverse()]);
      } else {
        polygons[polygons.length - 1].push([...ring].reverse());
      }
    }

    results.push(polygons);
    offset = recordEnd;
  }

  return results;
}

/** 臺北市 COUNTYNAME 寫法（含全半形異體）。 */
export const TAIPEI_COUNTY_NAMES: readonly string[] = ['臺北市', '台北市'];
/** 新北市 COUNTYNAME 寫法。 */
export const NEWTAIPEI_COUNTY_NAMES: readonly string[] = ['新北市'];
/** 桃園市 COUNTYNAME 寫法。 */
export const TAOYUAN_COUNTY_NAMES: readonly string[] = ['桃園市'];
/** 臺中市 COUNTYNAME 寫法。 */
export const TAICHUNG_COUNTY_NAMES: readonly string[] = ['臺中市'];
/** 臺南市 COUNTYNAME 寫法。 */
export const TAINAN_COUNTY_NAMES: readonly string[] = ['臺南市'];
/** 高雄市 COUNTYNAME 寫法。 */
export const KAOHSIUNG_COUNTY_NAMES: readonly string[] = ['高雄市'];
/** 新竹市 COUNTYNAME 寫法。 */
export const HSINCHU_CITY_COUNTY_NAMES: readonly string[] = ['新竹市'];
/** 新竹縣 COUNTYNAME 寫法。 */
export const HSINCHU_COUNTY_COUNTY_NAMES: readonly string[] = ['新竹縣'];
/** 基隆市 COUNTYNAME 寫法。 */
export const KEELUNG_COUNTY_NAMES: readonly string[] = ['基隆市'];

/** 從國土測繪中心鄉鎮市區界線 SHP+DBF 讀出指定縣市行政區 MultiPolygon、區內部點與 bbox（預設臺北市）。 */
export async function readTaipeiDistrictBoundaries(
  shpPath: string,
  dbfPath: string,
  countyNames: readonly string[] = TAIPEI_COUNTY_NAMES,
): Promise<DistrictBoundary[]> {
  const [shpBuf, dbfBuf] = await Promise.all([readFile(shpPath), readFile(dbfPath)]);
  const records = parseDbf(dbfBuf);
  const shapes = parseShpPolygons(shpBuf);

  const countySet = new Set(countyNames);
  const boundaries: DistrictBoundary[] = [];
  const count = Math.min(records.length, shapes.length);
  for (let i = 0; i < count; i += 1) {
    const county = records[i].COUNTYNAME ?? '';
    const town = records[i].TOWNNAME ?? '';
    if (!countySet.has(county)) continue;
    const polygons = shapes[i];
    if (!town || polygons.length === 0) continue;
    boundaries.push({
      district: town,
      labelPoint: computeInteriorPoint(polygons),
      bbox: computeMultiPolygonBbox(polygons),
      geometry: {
        type: 'MultiPolygon',
        coordinates: polygons,
      },
    });
  }

  boundaries.sort((a, b) => a.district.localeCompare(b.district, 'zh-Hant'));
  return boundaries;
}

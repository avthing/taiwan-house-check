import { mkdir, readFile, writeFile } from 'node:fs/promises';
import path from 'node:path';
import { pathToFileURL } from 'node:url';
import { twd97Tm2ToWgs84 } from './build-address-index.ts';
import { assemblePolygons, parseShpRecordRings } from './convert-flood-shp.ts';
import type { RawRing } from './convert-flood-shp.ts';

/**
 * 自然災害圖層轉換（2026-12-10 四災進評分）：
 * - 山崩與地滑地質敏感區 SHP（data.gov.tw 27744，TWD97）→ 單一 MultiPolygon GeoJSON。
 * - 土石流潛勢溪流影響範圍 SHP（data.moa.gov.tw J25／J73，TWD97）→ 依 Risk 高／中／低分組。
 * - 活動斷層 GeoJSON（地質雲 API，2021 年版）→ 正規化線圖層。
 * - 土壤液化 GeoJSON（地礦中心 Soil_cgs_2026 ArcGIS 服務，TYPE＋Yr 欄位）→ level＋year 正規化。
 * - clip：全臺檔依縣市 bbox 過濾（斷層、液化為全臺單檔，分市組裝時裁切）。
 *
 * 來源檔放置慣例（與淹水管線相同：原始檔放 data-incoming/，本機組裝時轉換）：
 * - data-incoming/hazards/fault-2021.geojson
 * - data-incoming/hazards/liquefaction-2026.geojson
 * - data-incoming/hazards/sensitive/<city>/（.shp＋.dbf＋.prj；RAR／ZIP 需先解壓）
 * - data-incoming/hazards/debris-flow/（J25 或 J73 SHP 組：.shp＋.dbf＋.prj）
 *
 * 簡化：SHP 多邊形以 Douglas-Peucker 在 TWD97 平面簡化（預設容差 10 公尺）。
 * 來源為 1:25,000 圖資（圖上 0.5mm 約當地面 12.5 公尺），10 公尺容差在來源精度內；
 * 僅影響邊界 10 公尺內的建物判定，大幅縮小公開包體積（高雄敏感區 SHP 原始 78MB）。
 */

export type HazardFeatureCollection = {
  type: 'FeatureCollection';
  metadata: Record<string, unknown>;
  features: {
    type: 'Feature';
    properties: Record<string, unknown>;
    geometry: { type: string; coordinates: unknown };
  }[];
};

type Pt = [number, number];

const BIG5_DECODER = new TextDecoder('big5');

/**
 * DBF 欄位值解碼：先試 UTF-8，出現替代字元（U+FFFD）時改以 Big5 解碼。
 * 土石流 SHP 的 Risk 欄位為中文（高／中／低），MOA 匯出常為 Big5 編碼；
 * 純 ASCII 值兩種編碼結果相同，不影響判定。
 */
function decodeDbfValue(bytes: Buffer): string {
  const asUtf8 = bytes.toString('utf8');
  if (!asUtf8.includes('\uFFFD')) return asUtf8.replace(/\0/g, '').trim();
  return BIG5_DECODER.decode(bytes).replace(/\0/g, '').trim();
}

/** 解析 DBF 屬性表（欄位名 ASCII、欄位值 UTF-8／Big5 自動判斷；結構同 convert-flood-shp 的 parseDbf）。 */
export function parseDbfHazard(buf: Buffer): Record<string, string>[] {
  const numRecords = buf.readUInt32LE(4);
  const headerLength = buf.readUInt16LE(8);
  const recordLength = buf.readUInt16LE(10);

  const fields: { name: string; length: number }[] = [];
  let offset = 32;
  while (offset < headerLength && buf[offset] !== 0x0d) {
    const rawName = buf.subarray(offset, offset + 11);
    const zeroIdx = rawName.indexOf(0);
    const name = rawName.subarray(0, zeroIdx === -1 ? 11 : zeroIdx).toString('ascii').replace(/\0/g, '').trim();
    fields.push({ name, length: buf[offset + 16] });
    offset += 32;
  }

  const records: Record<string, string>[] = [];
  let recOffset = headerLength;
  for (let i = 0; i < numRecords; i += 1) {
    const deleted = buf[recOffset] === 0x2a;
    let pos = recOffset + 1;
    const row: Record<string, string> = {};
    for (const field of fields) {
      row[field.name] = decodeDbfValue(buf.subarray(pos, pos + field.length));
      pos += field.length;
    }
    if (!deleted) records.push(row);
    recOffset += recordLength;
  }
  return records;
}

/**
 * 座標量級驗證（取代 .prj 檢查）：實測高雄敏感區 SHP 的 .prj 誤標為 GCS_WGS_1984
 *（MapInfo 匯出殘留 "_MI_0"），但 SHP 表頭 bbox X 172,935–254,701、Y 2,503,625–2,596,524
 * 明確為 TWD97 公尺值，.prj 不可信。改以座標量級判定：TWD97 公尺值 X 約 10–40 萬、
 * Y 約 230–295 萬；經緯度（118–123、21–26.5）或 3857 公尺值皆不在此範圍，直接拒絕。
 * TWD67 與 TWD97 量級相同，無法以此區分，須以資料集文件為準（27744、J25／J73 皆為 TWD97）。
 */
export function assertTwd97MeterCoordinates(recordRings: RawRing[][]): void {
  let checked = 0;
  for (const rings of recordRings) {
    for (const ring of rings) {
      for (const [x, y] of ring.points) {
        if (x < 100_000 || x > 400_000 || y < 2_300_000 || y > 2_950_000) {
          throw new Error(`SHP 座標非 TWD97 公尺值（樣本點 ${x}, ${y}），可能為經緯度或其他座標系，拒絕轉換。`);
        }
        checked += 1;
        if (checked >= 100) return;
      }
    }
  }
}

function perpendicularDistanceM(p: Pt, a: Pt, b: Pt): number {
  const dx = b[0] - a[0];
  const dy = b[1] - a[1];
  const len2 = dx * dx + dy * dy;
  if (len2 === 0) return Math.hypot(p[0] - a[0], p[1] - a[1]);
  let t = ((p[0] - a[0]) * dx + (p[1] - a[1]) * dy) / len2;
  t = Math.max(0, Math.min(1, t));
  return Math.hypot(p[0] - (a[0] + t * dx), p[1] - (a[1] + t * dy));
}

/** Douglas-Peucker 環簡化（TWD97 平面公尺；迭代版，避免長環遞迴過深）。 */
export function simplifyRingDouglasPeucker(ring: Pt[], toleranceM: number): Pt[] {
  if (ring.length <= 4 || toleranceM <= 0) return ring;
  const closed = ring[0][0] === ring[ring.length - 1][0] && ring[0][1] === ring[ring.length - 1][1];
  const open = closed ? ring.slice(0, -1) : [...ring];
  if (open.length <= 3) return ring;
  const keep = new Set<number>([0, open.length - 1]);
  const stack: [number, number][] = [[0, open.length - 1]];
  while (stack.length > 0) {
    const [s, e] = stack.pop()!;
    if (e - s < 2) continue;
    let maxD = 0;
    let maxI = -1;
    for (let i = s + 1; i < e; i += 1) {
      const d = perpendicularDistanceM(open[i], open[s], open[e]);
      if (d > maxD) {
        maxD = d;
        maxI = i;
      }
    }
    if (maxD > toleranceM && maxI >= 0) {
      keep.add(maxI);
      stack.push([s, maxI], [maxI, e]);
    }
  }
  const out = [...keep].sort((a, b) => a - b).map((i) => open[i]);
  out.push(out[0]);
  return out.length >= 4 ? out : ring;
}

function signedRingArea(ring: readonly Pt[]): number {
  let area = 0;
  for (let i = 0; i < ring.length - 1; i += 1) {
    area += ring[i][0] * ring[i + 1][1] - ring[i + 1][0] * ring[i][1];
  }
  return area / 2;
}

function roundCoord(value: number): number {
  return Math.round(value * 1_000_000) / 1_000_000;
}

/**
 * TWD97 環 → WGS84 環：先簡化、再依 GeoJSON 右手定則調整方向
 * （外環正面積、洞環負面積；TWD97 與 WGS84 同為東／北向，方向不翻轉）。
 */
function transformRingTwd97(ring: Pt[], wantPositiveArea: boolean, toleranceM: number): Pt[] {
  const simplified = simplifyRingDouglasPeucker(ring, toleranceM);
  const area = signedRingArea(simplified);
  const ordered = (area > 0) === wantPositiveArea ? simplified : [...simplified].reverse();
  const out: Pt[] = ordered.map(([x, y]) => {
    const { lng, lat } = twd97Tm2ToWgs84(x, y);
    return [roundCoord(lng), roundCoord(lat)] as Pt;
  });
  const first = out[0];
  const last = out[out.length - 1];
  if (first[0] !== last[0] || first[1] !== last[1]) out.push([first[0], first[1]]);
  return out;
}

function assertShpDbfMatch(recordCount: number, attrCount: number, kind: string): void {
  if (recordCount !== attrCount) {
    throw new Error(`${kind}：SHP 記錄數（${recordCount}）與 DBF 記錄數（${attrCount}）不一致。`);
  }
}

export type ShpConversionSummary = {
  recordCount: number;
  polygonCount: number;
  /** TWD97 平面淨面積合計（km²，小數 3 位）。 */
  areaKm2: number;
  outputBytes: number;
  /** clipBbox 過濾掉的筆數（未指定 clipBbox 時為 0）。 */
  clippedOutCount?: number;
};

/**
 * 山崩與地滑地質敏感區 SHP → 單一 MultiPolygon GeoJSON。
 * 檔案內全部記錄皆屬「山崩與地滑」類（每區一檔），不需讀 DBF 屬性，僅以 DBF 核對記錄數。
 */
export function convertSensitiveShpToGeoJson(
  shpBuf: Buffer,
  dbfBuf: Buffer,
  options: { toleranceM?: number } = {},
): { geojson: HazardFeatureCollection; summary: ShpConversionSummary } {
  const toleranceM = options.toleranceM ?? 10;
  const recordRings = parseShpRecordRings(shpBuf);
  const attrs = parseDbfHazard(dbfBuf);
  assertShpDbfMatch(recordRings.length, attrs.length, '地質敏感區');
  assertTwd97MeterCoordinates(recordRings);
  const allPolygons: Pt[][][] = [];
  let polygonCount = 0;
  let areaM2 = 0;
  for (const rings of recordRings) {
    const { polygons, areaM2: a } = assemblePolygons(rings);
    areaM2 += a;
    for (const polygon of polygons) {
      allPolygons.push(polygon.map((ring, ringIdx) => transformRingTwd97(ring, ringIdx === 0, toleranceM)));
      polygonCount += 1;
    }
  }
  if (recordRings.length > 0 && polygonCount === 0) {
    throw new Error('地質敏感區 SHP 有記錄卻轉出 0 個多邊形，來源檔格式可能不支援，拒絕產出空圖層。');
  }
  const geojson: HazardFeatureCollection = {
    type: 'FeatureCollection',
    metadata: {
      kind: 'landslide-sensitive',
      source: '經濟部地質調查及礦業管理中心 地質敏感區（山崩與地滑類）',
      sourceYear: '110.7 修正公告',
      simplifiedToleranceM: toleranceM,
      recordCount: recordRings.length,
      polygonCount,
    },
    features: [
      {
        type: 'Feature',
        properties: { kind: 'landslide-sensitive' },
        geometry: { type: 'MultiPolygon', coordinates: allPolygons },
      },
    ],
  };
  const serialized = JSON.stringify(geojson);
  return {
    geojson,
    summary: {
      recordCount: recordRings.length,
      polygonCount,
      areaKm2: Math.round((areaM2 / 1_000_000) * 1000) / 1000,
      outputBytes: Buffer.byteLength(serialized, 'utf8'),
    },
  };
}

/**
 * 土石流 Risk 等級正規化：欄位名為 Risk（114／115 年度）或 Potential（109 年度以前）；
 * 值含「高／中／低」或 HIGH／MEDIUM／LOW 即對應。未識別的值直接拋錯，
 * 由第一次實際轉檔揭露欄位實際值，不得靜默歸類（避免錯扣分）。
 * 例外（實測第四值）：「持續觀察」為農業部第四級（J25 236 筆、J73 246 筆），
 * 指風險未達高／中／低分級門檻、需持續監測之溪流；其影響範圍面仍存在，
 * 故歸入最低級距 low（−1），而非 0 分或剔除。Barry 已於 2026-12-10 追認
 * 「持續觀察」歸入 low，跟低風險同級。
 * 持續觀察面在圖層上以「低」（黃）呈現、明細顯示為「低」，與計分一致。
 */
export function normalizeDebrisFlowRisk(row: Record<string, string>): 'high' | 'medium' | 'low' {
  const key = Object.keys(row).find((k) => /^(risk|potential)$/i.test(k.trim()));
  const value = (key ? row[key] : '').trim();
  if (/高/.test(value) || /high/i.test(value)) return 'high';
  if (/中/.test(value) || /\bmed(ium)?\b/i.test(value)) return 'medium';
  if (/低/.test(value) || /low/i.test(value)) return 'low';
  if (/持續觀察/.test(value)) return 'low';
  throw new Error(
    `無法判定土石流 Risk 等級（Risk／Potential 欄位值為「${value}」，預期為高／中／低）：${JSON.stringify(row)}`,
  );
}

/** 多邊形（已轉 WGS84）在 lng/lat 的 bbox 是否與 clipBbox 相交。 */
function transformedPolygonsIntersectBbox(
  polygons: Pt[][][],
  bbox: [number, number, number, number],
): boolean {
  const [minLng, minLat, maxLng, maxLat] = bbox;
  for (const polygon of polygons) {
    for (const ring of polygon) {
      for (const [lng, lat] of ring) {
        if (lng >= minLng && lng <= maxLng && lat >= minLat && lat <= maxLat) return true;
      }
    }
  }
  return false;
}

/**
 * 土石流潛勢溪流影響範圍 SHP → 依 Risk 高／中／低分組的 MultiPolygon 圖元（最多三個）。
 * 面外不計分：未落入任一圖元的建物為無此風險，正常 0 分。
 * clipBbox：全臺檔分市組裝時逐筆過濾（僅保留任一頂點落入縣市 bbox 的溪流影響範圍；
 * 圖元為全國分組檔時 bbox 過濾無效，故須在分組前、逐筆過濾）。
 */
export function convertDebrisFlowShpToGeoJson(
  shpBuf: Buffer,
  dbfBuf: Buffer,
  options: { toleranceM?: number; sourceYear?: string; clipBbox?: [number, number, number, number] } = {},
): { geojson: HazardFeatureCollection; summary: ShpConversionSummary } {
  const toleranceM = options.toleranceM ?? 10;
  const sourceYear = options.sourceYear ?? '114 年度';
  const recordRings = parseShpRecordRings(shpBuf);
  const attrs = parseDbfHazard(dbfBuf);
  assertShpDbfMatch(recordRings.length, attrs.length, '土石流影響範圍');
  assertTwd97MeterCoordinates(recordRings);
  const byRisk = new Map<'high' | 'medium' | 'low', Pt[][][]>();
  let polygonCount = 0;
  let areaM2 = 0;
  let clippedOutCount = 0;
  for (let i = 0; i < recordRings.length; i += 1) {
    const risk = normalizeDebrisFlowRisk(attrs[i]);
    const { polygons, areaM2: a } = assemblePolygons(recordRings[i]);
    const transformed = polygons.map((polygon) => polygon.map((ring, ringIdx) => transformRingTwd97(ring, ringIdx === 0, toleranceM)));
    if (options.clipBbox && !transformedPolygonsIntersectBbox(transformed, options.clipBbox)) {
      clippedOutCount += 1;
      continue;
    }
    areaM2 += a;
    let bucket = byRisk.get(risk);
    if (!bucket) {
      bucket = [];
      byRisk.set(risk, bucket);
    }
    for (const polygon of transformed) {
      bucket.push(polygon);
      polygonCount += 1;
    }
  }
  if (recordRings.length > 0 && polygonCount === 0) {
    throw new Error('土石流 SHP 有記錄卻轉出 0 個多邊形，來源檔格式可能不支援，拒絕產出空圖層。');
  }
  const order: ('high' | 'medium' | 'low')[] = ['high', 'medium', 'low'];
  const features = order
    .filter((risk) => byRisk.has(risk))
    .map((risk) => ({
      type: 'Feature' as const,
      properties: { risk },
      geometry: { type: 'MultiPolygon' as const, coordinates: byRisk.get(risk)! },
    }));
  const geojson: HazardFeatureCollection = {
    type: 'FeatureCollection',
    metadata: {
      kind: 'debris-flow',
      source: '農業部農村發展及水土保持署 土石流潛勢溪流影響範圍圖',
      sourceYear,
      simplifiedToleranceM: toleranceM,
      recordCount: recordRings.length,
      polygonCount,
    },
    features,
  };
  const serialized = JSON.stringify(geojson);
  return {
    geojson,
    summary: {
      recordCount: recordRings.length,
      polygonCount,
      areaKm2: Math.round((areaM2 / 1_000_000) * 1000) / 1000,
      outputBytes: Buffer.byteLength(serialized, 'utf8'),
      clippedOutCount,
    },
  };
}

function roundNestedCoords(coords: unknown): unknown {
  if (Array.isArray(coords)) {
    if (coords.length === 2 && typeof coords[0] === 'number' && typeof coords[1] === 'number') {
      return [roundCoord(coords[0]), roundCoord(coords[1])];
    }
    return coords.map((c) => roundNestedCoords(c));
  }
  return coords;
}

function assertWgs84Coords(coords: unknown, kind: string): void {
  const visit = (node: unknown): void => {
    if (Array.isArray(node)) {
      if (node.length === 2 && typeof node[0] === 'number' && typeof node[1] === 'number') {
        const [lng, lat] = node;
        if (lng < 118 || lng > 123 || lat < 21 || lat > 26.5) {
          throw new Error(`${kind}：座標超出臺灣經緯度範圍（${lng}, ${lat}），可能非 WGS84，拒絕轉換。`);
        }
        return;
      }
      for (const child of node) visit(child);
    }
  };
  visit(coords);
}

/**
 * 活動斷層 GeoJSON（地質雲 ActiveFault API，2021 年版）→ 正規化線圖層。
 * 僅保留 LineString／MultiLineString；屬性留 Name（斷層名）與 Type（第一類／第二類等）。
 */
export function convertFaultGeoJson(input: unknown): { geojson: HazardFeatureCollection; featureCount: number; skippedCount: number } {
  const raw = (input ?? {}) as {
    features?: { properties?: Record<string, unknown>; geometry?: { type: string; coordinates: unknown } }[];
  };
  const features: HazardFeatureCollection['features'] = [];
  let skippedCount = 0;
  for (const f of raw.features ?? []) {
    const g = f.geometry;
    if (!g || (g.type !== 'LineString' && g.type !== 'MultiLineString')) {
      skippedCount += 1;
      continue;
    }
    assertWgs84Coords(g.coordinates, '活動斷層');
    features.push({
      type: 'Feature',
      properties: {
        name: typeof f.properties?.Name === 'string' ? f.properties.Name : null,
        type: typeof f.properties?.Type === 'string' ? f.properties.Type : null,
      },
      geometry: { type: g.type, coordinates: roundNestedCoords(g.coordinates) },
    });
  }
  return {
    geojson: {
      type: 'FeatureCollection',
      metadata: {
        kind: 'fault',
        source: '經濟部地質調查及礦業管理中心 地質雲 活動斷層分布圖',
        sourceYear: '2021 年版',
        featureCount: features.length,
        skippedCount,
      },
      features,
    },
    featureCount: features.length,
    skippedCount,
  };
}

const LIQUEFACTION_TYPE_TO_LEVEL: Readonly<Record<string, 'high' | 'medium' | 'low' | 'none'>> = {
  HIGH: 'high',
  MED: 'medium',
  LOW: 'low',
  NOT: 'none',
};

/**
 * 土壤液化 GeoJSON（地礦中心 Soil_cgs_2026 ArcGIS 服務）→ level＋year 正規化。
 * TYPE：HIGH／MED／LOW／NOT（NOT＝已分析、無潛勢）；Yr：'2021'（第 2 版沿用）／'2026'（第 3 版）。
 * 座標已為 WGS84（ArcGIS geojson 輸出），仍做範圍驗證防呆。
 */
export function convertLiquefactionGeoJson(input: unknown): { geojson: HazardFeatureCollection; featureCount: number } {
  const raw = (input ?? {}) as {
    features?: { properties?: Record<string, unknown>; geometry?: { type: string; coordinates: unknown } }[];
  };
  const features: HazardFeatureCollection['features'] = [];
  for (const f of raw.features ?? []) {
    const g = f.geometry;
    const type = typeof f.properties?.TYPE === 'string' ? f.properties.TYPE : '';
    const level = LIQUEFACTION_TYPE_TO_LEVEL[type];
    if (!g || (g.type !== 'Polygon' && g.type !== 'MultiPolygon') || !level) {
      throw new Error(`土壤液化圖元格式未預期（TYPE＝「${type}」，幾何＝${g?.type ?? '無'}），拒絕轉換。`);
    }
    assertWgs84Coords(g.coordinates, '土壤液化');
    const year = f.properties?.Yr === '2021' || f.properties?.Yr === '2026' ? f.properties.Yr : null;
    features.push({
      type: 'Feature',
      properties: { level, year },
      geometry: { type: g.type, coordinates: roundNestedCoords(g.coordinates) },
    });
  }
  return {
    geojson: {
      type: 'FeatureCollection',
      metadata: {
        kind: 'liquefaction',
        source: '經濟部地質調查及礦業管理中心 土壤液化潛勢圖（第 3 版，2026-09-24；未更新縣市沿用第 2 版）',
        sourceYear: '2026／2021',
        featureCount: features.length,
      },
      features,
    },
    featureCount: features.length,
  };
}

/** 幾何 bbox（遞迴走訪座標陣列）。 */
export function geometryBbox(geometry: { type: string; coordinates: unknown }): [number, number, number, number] | null {
  let minLng = Infinity;
  let minLat = Infinity;
  let maxLng = -Infinity;
  let maxLat = -Infinity;
  const visit = (node: unknown): void => {
    if (Array.isArray(node)) {
      if (node.length === 2 && typeof node[0] === 'number' && typeof node[1] === 'number') {
        const [lng, lat] = node;
        if (lng < minLng) minLng = lng;
        if (lng > maxLng) maxLng = lng;
        if (lat < minLat) minLat = lat;
        if (lat > maxLat) maxLat = lat;
        return;
      }
      for (const child of node) visit(child);
    }
  };
  visit(geometry.coordinates);
  if (!Number.isFinite(minLng)) return null;
  return [minLng, minLat, maxLng, maxLat];
}

/** 全臺檔依縣市 bbox 過濾（圖元 bbox 與縣市 bbox 相交即保留，邊界圖元不裁切）。 */
export function filterGeoJsonByBbox(
  geojson: HazardFeatureCollection,
  bbox: [number, number, number, number],
): HazardFeatureCollection {
  const [minLng, minLat, maxLng, maxLat] = bbox;
  const features = geojson.features.filter((f) => {
    const b = geometryBbox(f.geometry);
    if (!b) return false;
    return !(b[2] < minLng || b[0] > maxLng || b[3] < minLat || b[1] > maxLat);
  });
  return {
    ...geojson,
    metadata: { ...geojson.metadata, clippedBbox: bbox, clippedFeatureCount: features.length },
    features,
  };
}

async function writeGeoJson(outPath: string, geojson: HazardFeatureCollection): Promise<number> {
  const serialized = JSON.stringify(geojson);
  await mkdir(path.dirname(outPath), { recursive: true });
  await writeFile(outPath, serialized, 'utf8');
  return Buffer.byteLength(serialized, 'utf8');
}

function parseTolerance(argv: string[]): number {
  const idx = argv.indexOf('--tolerance-m');
  if (idx === -1) return 10;
  const v = Number(argv[idx + 1]);
  if (!Number.isFinite(v) || v < 0) throw new Error('--tolerance-m 須為 ≥0 的數字。');
  return v;
}

function parseClipBbox(argv: string[]): [number, number, number, number] | undefined {
  const idx = argv.indexOf('--clip-bbox');
  if (idx === -1) return undefined;
  const parts = (argv[idx + 1] ?? '').split(',').map(Number);
  if (parts.length !== 4 || parts.some((v) => !Number.isFinite(v))) throw new Error('--clip-bbox 須為 minLng,minLat,maxLng,maxLat 四個數字。');
  return parts as [number, number, number, number];
}

async function main(): Promise<void> {
  const [kind, ...rest] = process.argv.slice(2);
  if (kind === 'sensitive') {
    const [shpPath, dbfPath, outPath] = rest;
    if (!shpPath || !dbfPath || !outPath) throw new Error('用法：node scripts/convert-hazard-layers.ts sensitive <shp> <dbf> <out.geojson> [--tolerance-m 10]');
    const [shpBuf, dbfBuf] = await Promise.all([readFile(shpPath), readFile(dbfPath)]);
    const { geojson, summary } = convertSensitiveShpToGeoJson(shpBuf, dbfBuf, { toleranceM: parseTolerance(rest) });
    const bytes = await writeGeoJson(path.resolve(outPath), geojson);
    console.log(JSON.stringify({ ok: true, kind, ...summary, outputBytes: bytes }, null, 2));
    return;
  }
  if (kind === 'debrisflow') {
    const [shpPath, dbfPath, outPath] = rest;
    if (!shpPath || !dbfPath || !outPath) throw new Error('用法：node scripts/convert-hazard-layers.ts debrisflow <shp> <dbf> <out.geojson> [--tolerance-m 10] [--clip-bbox minLng,minLat,maxLng,maxLat]');
    const [shpBuf, dbfBuf] = await Promise.all([readFile(shpPath), readFile(dbfPath)]);
    const { geojson, summary } = convertDebrisFlowShpToGeoJson(shpBuf, dbfBuf, { toleranceM: parseTolerance(rest), clipBbox: parseClipBbox(rest) });
    const bytes = await writeGeoJson(path.resolve(outPath), geojson);
    console.log(JSON.stringify({ ok: true, kind, ...summary, outputBytes: bytes }, null, 2));
    return;
  }
  if (kind === 'fault') {
    const [inPath, outPath] = rest;
    if (!inPath || !outPath) throw new Error('用法：node scripts/convert-hazard-layers.ts fault <in.geojson> <out.geojson>');
    const input = JSON.parse(await readFile(path.resolve(inPath), 'utf8')) as unknown;
    const { geojson, featureCount, skippedCount } = convertFaultGeoJson(input);
    const bytes = await writeGeoJson(path.resolve(outPath), geojson);
    console.log(JSON.stringify({ ok: true, kind, featureCount, skippedCount, outputBytes: bytes }, null, 2));
    return;
  }
  if (kind === 'liquefaction') {
    const [inPath, outPath] = rest;
    if (!inPath || !outPath) throw new Error('用法：node scripts/convert-hazard-layers.ts liquefaction <in.geojson> <out.geojson>');
    const input = JSON.parse(await readFile(path.resolve(inPath), 'utf8')) as unknown;
    const { geojson, featureCount } = convertLiquefactionGeoJson(input);
    const bytes = await writeGeoJson(path.resolve(outPath), geojson);
    console.log(JSON.stringify({ ok: true, kind, featureCount, outputBytes: bytes }, null, 2));
    return;
  }
  if (kind === 'clip') {
    const [inPath, outPath, bboxText] = rest;
    if (!inPath || !outPath || !bboxText) throw new Error('用法：node scripts/convert-hazard-layers.ts clip <in.geojson> <out.geojson> <minLng,minLat,maxLng,maxLat>');
    const parts = bboxText.split(',').map(Number);
    if (parts.length !== 4 || parts.some((v) => !Number.isFinite(v))) throw new Error('bbox 須為 minLng,minLat,maxLng,maxLat 四個數字。');
    const input = JSON.parse(await readFile(path.resolve(inPath), 'utf8')) as HazardFeatureCollection;
    const clipped = filterGeoJsonByBbox(input, parts as [number, number, number, number]);
    const bytes = await writeGeoJson(path.resolve(outPath), clipped);
    console.log(JSON.stringify({ ok: true, kind, featureCount: clipped.features.length, outputBytes: bytes }, null, 2));
    return;
  }
  console.error('用法：node scripts/convert-hazard-layers.ts <sensitive|debrisflow|fault|liquefaction|clip> ...');
  process.exitCode = 1;
}

if (process.argv[1] && import.meta.url === pathToFileURL(path.resolve(process.argv[1])).href) {
  await main().catch((err) => {
    console.error(err instanceof Error ? err.message : String(err));
    process.exitCode = 1;
  });
}

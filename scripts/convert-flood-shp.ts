import { execFileSync } from 'node:child_process';
import { mkdir, readFile, readdir, writeFile } from 'node:fs/promises';
import path from 'node:path';
import { pathToFileURL } from 'node:url';
import { twd97Tm2ToWgs84 } from './build-address-index.ts';

export type WraGen3FloodScenarioSpec = {
  id: string;
  /** 圖層選單顯示標籤（不含單位）。 */
  label: string;
  unit: 'mm';
  durationHours: 24;
  rainfallMm: number;
  outputFilename: string;
};

/**
 * 水利署第三代淹水潛勢（資料集 25766）呈現與計分採用的情境組：僅 24 小時累積雨量系列。
 *
 * 決策（2026-12-09，待 Barry 追認，理由詳 dev-log）：
 * - 規格文件（新北 PARITY-REPORT）建議比照臺北三情境版式、以 24h 為主軸，但其假設的
 *   350／450／600mm 在實際 SHP 檔並不存在；實檔 24h 系列為 200／350／500／650mm。
 * - 四個 24h 情境全數收錄：同為官方發行情境，任意刪減會製造人為缺口；
 *   6h／12h 系列不收錄，避免不同時距情境被誤讀為可互比（risk-layers spec：
 *   不同雨量尺度不可互代），原始檔保留於 data-incoming。
 * - 深度級距自 0.3 m 起：官方淹水潛勢圖圖例即自 0.3 m 起標示，0–0.3 m 級距在
 *   SHP 中為涵蓋整個模式流域的淺淹殘餘面（基隆 24h200 達 130 km²、高雄各情境
 *   560–700 km²），不具建物層級鑑別力，呈現與計分皆不採用（面積另於組裝統計揭露）。
 */
export const WRA_GEN3_FLOOD_SCENARIOS: readonly WraGen3FloodScenarioSpec[] = [
  { id: '24h200', label: '24 小時累積雨量 200', unit: 'mm', durationHours: 24, rainfallMm: 200, outputFilename: 'flood-24h200.geojson' },
  { id: '24h350', label: '24 小時累積雨量 350', unit: 'mm', durationHours: 24, rainfallMm: 350, outputFilename: 'flood-24h350.geojson' },
  { id: '24h500', label: '24 小時累積雨量 500', unit: 'mm', durationHours: 24, rainfallMm: 500, outputFilename: 'flood-24h500.geojson' },
  { id: '24h650', label: '24 小時累積雨量 650', unit: 'mm', durationHours: 24, rainfallMm: 650, outputFilename: 'flood-24h650.geojson' },
] as const;

/** 第三代深度級距標準字串（公尺）→ 最小深度（公分）。 */
export const GEN3_DEPTH_CLASS_MIN_CM: Readonly<Record<string, number>> = {
  '0-0.3': 0,
  '0.3-0.5': 30,
  '0.5-1': 50,
  '1-2': 100,
  '2-3': 200,
  '>3': 300,
};

/** 本版不收錄的淺淹級距（理由見上方決策註解）。 */
export const GEN3_EXCLUDED_DEPTH_CLASS = '0-0.3';

type Position = [number, number];
type LinearRing = Position[];
type PolygonCoords = LinearRing[];

export type Gen3FloodFeature = {
  type: 'Feature';
  properties: {
    scenario: string;
    rainfallUnit: 'mm';
    depthLevel: string;
    depthUnit: 'm';
    minDepthCm: number;
    sourceYear: string;
    polygonCount: number;
  };
  geometry: {
    type: 'MultiPolygon';
    coordinates: PolygonCoords[];
  };
};

export type Gen3FloodGeoJson = {
  type: 'FeatureCollection';
  features: Gen3FloodFeature[];
};

export type FloodShpConversionSummary = {
  scenarioId: string;
  outputFilename: string;
  recordCount: number;
  featureCount: number;
  polygonCount: number;
  /** 本版收錄的深度級距（不含 0–0.3 m）。 */
  depthLevels: string[];
  /** 收錄級距於 TWD97 平面上的淹水面積合計（km²，小數 3 位）。 */
  floodedAreaKm2: number;
  /** 未收錄之 0–0.3 m 級距面積（km²，小數 3 位）；無此級距時為 0。 */
  excludedShallowAreaKm2: number;
  outputBytes: number;
};

function roundCoord(value: number): number {
  return Math.round(value * 1_000_000) / 1_000_000;
}

/**
 * 將各縣市 DBF 的深度級距字串正規化為標準字串。
 * 來源格式不一：'0.3-0.5'、'0.3m~0.5m'、'>3m'、'>3' 等；僅做字面整理
 * （去 m 後綴、~ 換 -、去空白），數值界限完全依原始分級，不更動精度。
 */
export function normalizeGen3DepthClass(raw: string): string | null {
  const normalized = raw.trim().toLowerCase().replace(/m/g, '').replace(/~/g, '-').replace(/\s+/g, '');
  if (Object.hasOwn(GEN3_DEPTH_CLASS_MIN_CM, normalized)) return normalized;
  // 臺中 24h650 檔的淺淹級距寫作 '<0.3'，與其他縣市的 '0-0.3' 同義。
  if (normalized === '<0.3') return '0-0.3';
  return null;
}

/** GRIDCODE（1–6）→ 標準深度級距；桃園檔無 type 欄位時以此對照（其 note 欄位文字可佐證順序）。 */
const GRIDCODE_DEPTH_CLASS: Readonly<Record<string, string>> = {
  1: '0-0.3',
  2: '0.3-0.5',
  3: '0.5-1',
  4: '1-2',
  5: '2-3',
  6: '>3',
};

/** 解析 DBF 屬性表（欄位值以 UTF-8 讀取；深度級距與 GRIDCODE 皆為 ASCII 內容）。 */
function parseDbf(buf: Buffer): Record<string, string>[] {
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
      row[field.name] = buf.subarray(pos, pos + field.length).toString('utf8').replace(/\0/g, '').trim();
      pos += field.length;
    }
    if (!deleted) records.push(row);
    recOffset += recordLength;
  }
  return records;
}

/**
 * 判定單筆 DBF 記錄的深度級距：優先 `type` 欄位，其次任一符合級距格式的欄位值，
 * 最後以 GRIDCODE 對照。新竹兩市的欄位名為 Big5 中文（以 ASCII 讀取為亂碼），
 * 故欄位名不可靠，值格式判定為必要路徑。
 */
export function resolveGen3DepthClass(row: Record<string, string>): string {
  const typeKey = Object.keys(row).find((k) => k.toLowerCase() === 'type');
  if (typeKey) {
    const fromType = normalizeGen3DepthClass(row[typeKey]);
    if (fromType) return fromType;
  }
  for (const value of Object.values(row)) {
    const hit = normalizeGen3DepthClass(value);
    if (hit) return hit;
  }
  const gridKey = Object.keys(row).find((k) => k.toLowerCase() === 'gridcode');
  if (gridKey && GRIDCODE_DEPTH_CLASS[row[gridKey]]) {
    return GRIDCODE_DEPTH_CLASS[row[gridKey]];
  }
  throw new Error(`無法判定 DBF 記錄的淹水深度級距：${JSON.stringify(row)}`);
}

function signedRingArea(ring: readonly Position[]): number {
  let area = 0;
  for (let i = 0; i < ring.length - 1; i += 1) {
    const [x1, y1] = ring[i];
    const [x2, y2] = ring[i + 1];
    area += x1 * y2 - x2 * y1;
  }
  return area / 2;
}

function ringBbox(ring: readonly Position[]): { minX: number; minY: number; maxX: number; maxY: number } {
  let minX = Infinity;
  let minY = Infinity;
  let maxX = -Infinity;
  let maxY = -Infinity;
  for (const [x, y] of ring) {
    if (x < minX) minX = x;
    if (y < minY) minY = y;
    if (x > maxX) maxX = x;
    if (y > maxY) maxY = y;
  }
  return { minX, minY, maxX, maxY };
}

function pointInRing(point: Position, ring: readonly Position[]): boolean {
  const [x, y] = point;
  let inside = false;
  for (let i = 0, j = ring.length - 1; i < ring.length; j = i, i += 1) {
    const [xi, yi] = ring[i];
    const [xj, yj] = ring[j];
    if ((yi > y) !== (yj > y) && x < ((xj - xi) * (y - yi)) / (yj - yi) + xi) {
      inside = !inside;
    }
  }
  return inside;
}

type RawRing = {
  points: LinearRing;
  bbox: { minX: number; minY: number; maxX: number; maxY: number };
  absArea: number;
};

export type { RawRing };

/**
 * 以「涵蓋深度」組裝多邊形：被偶數個其他環涵蓋者為外環、奇數者為洞環，
 * 洞環歸入涵蓋它的最小外環。此法不依賴來源檔的環方向慣例——第三代 SHP 各市
 * 匯出工具不一（同記錄內 CW／CCW 混雜），以方向判內外會誤組（實測基隆檔）。
 * 回傳 TWD97 座標的多邊形與平面淨面積（m²，外環扣洞環）。
 */
export function assemblePolygons(rings: RawRing[]): { polygons: PolygonCoords[]; areaM2: number } {
  const contains = (outer: RawRing, inner: RawRing): boolean =>
    inner.bbox.minX >= outer.bbox.minX && inner.bbox.maxX <= outer.bbox.maxX
    && inner.bbox.minY >= outer.bbox.minY && inner.bbox.maxY <= outer.bbox.maxY
    && pointInRing(inner.points[0], outer.points);

  const depths = rings.map((ring) => {
    let depth = 0;
    for (const other of rings) {
      if (other !== ring && contains(other, ring)) depth += 1;
    }
    return depth;
  });

  const polygons: PolygonCoords[] = [];
  const polygonAreas: number[] = [];
  const outerIndexByRing = new Map<number, number>();
  rings.forEach((ring, idx) => {
    if (depths[idx] % 2 === 0) {
      outerIndexByRing.set(idx, polygons.length);
      polygons.push([ring.points]);
      polygonAreas.push(ring.absArea);
    }
  });
  rings.forEach((ring, idx) => {
    if (depths[idx] % 2 === 1) {
      // 洞環：歸入涵蓋它且面積最小的外環
      let best: number | null = null;
      rings.forEach((candidate, candIdx) => {
        if (depths[candIdx] % 2 === 0 && contains(candidate, ring)) {
          if (best === null || candidate.absArea < rings[best].absArea) best = candIdx;
        }
      });
      if (best !== null) {
        const polyIdx = outerIndexByRing.get(best)!;
        polygons[polyIdx].push(ring.points);
        polygonAreas[polyIdx] -= ring.absArea;
      }
    }
  });

  return { polygons, areaM2: polygonAreas.reduce((sum, v) => sum + v, 0) };
}

/**
 * 解析單一 ESRI Polygon Shapefile 記錄，回傳每筆記錄的環集合。
 * 支援 ShapeType 5（Polygon）與 15（PolygonZ，臺中部分情境檔）：兩者 XY 段版式相同，
 * PolygonZ 的 Z／M 陣列位於點位之後，本轉換僅取平面座標、依記錄長度略過其餘區段。
 */
export function parseShpRecordRings(buf: Buffer): RawRing[][] {
  const records: RawRing[][] = [];
  let offset = 100;

  while (offset + 8 <= buf.byteLength) {
    const contentLengthBytes = buf.readInt32BE(offset + 4) * 2;
    offset += 8;
    const recordEnd = offset + contentLengthBytes;
    const shapeType = buf.readInt32LE(offset);

    if (shapeType !== 5 && shapeType !== 15) {
      records.push([]);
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

    const rings: RawRing[] = [];
    for (let p = 0; p < numParts; p += 1) {
      const startIdx = partStarts[p];
      const endIdx = p + 1 < numParts ? partStarts[p + 1] : numPoints;
      const ring: LinearRing = [];
      for (let idx = startIdx; idx < endIdx; idx += 1) {
        const ptOff = pointsOffset + idx * 16;
        ring.push([buf.readDoubleLE(ptOff), buf.readDoubleLE(ptOff + 8)]);
      }
      if (ring.length < 4) continue;
      const first = ring[0];
      const last = ring[ring.length - 1];
      if (first[0] !== last[0] || first[1] !== last[1]) {
        ring.push([first[0], first[1]]);
      }
      rings.push({ points: ring, bbox: ringBbox(ring), absArea: Math.abs(signedRingArea(ring)) });
    }

    records.push(rings);
    offset = recordEnd;
  }

  return records;
}

function transformRing(ring: LinearRing, wantPositiveArea: boolean): LinearRing {
  const area = signedRingArea(ring);
  const ordered = (area > 0) === wantPositiveArea ? ring : [...ring].reverse();
  const out: LinearRing = ordered.map(([x, y]) => {
    const { lng, lat } = twd97Tm2ToWgs84(x, y);
    return [roundCoord(lng), roundCoord(lat)] as Position;
  });
  const first = out[0];
  const last = out[out.length - 1];
  if (first[0] !== last[0] || first[1] !== last[1]) {
    out.push([first[0], first[1]]);
  }
  return out;
}

/**
 * 將單一第三代情境 SHP 轉為 WGS84 GeoJSON：依深度級距分組，同級距全部記錄
 * 合併為一個 Feature（MultiPolygon）；環方向正規化為 GeoJSON 右手定則
 * （外環正面積、洞環負面積）。0–0.3 m 級距不收錄，僅統計其面積。
 */
export function convertFloodShpToGeoJson(
  shpBuf: Buffer,
  dbfBuf: Buffer,
  scenarioId: string,
): { geojson: Gen3FloodGeoJson; recordCount: number; polygonCount: number; floodedAreaKm2: number; excludedShallowAreaKm2: number; depthLevels: string[] } {
  const recordRings = parseShpRecordRings(shpBuf);
  const attrs = parseDbf(dbfBuf);
  if (recordRings.length !== attrs.length) {
    throw new Error(`SHP 記錄數（${recordRings.length}）與 DBF 記錄數（${attrs.length}）不一致。`);
  }

  const byDepth = new Map<string, { polygons: PolygonCoords[]; areaM2: number }>();
  let excludedShallowAreaM2 = 0;
  let polygonCount = 0;
  for (let i = 0; i < recordRings.length; i += 1) {
    const depthLevel = resolveGen3DepthClass(attrs[i]);
    const { polygons, areaM2 } = assemblePolygons(recordRings[i]);
    if (depthLevel === GEN3_EXCLUDED_DEPTH_CLASS) {
      excludedShallowAreaM2 += areaM2;
      continue;
    }
    let bucket = byDepth.get(depthLevel);
    if (!bucket) {
      bucket = { polygons: [], areaM2: 0 };
      byDepth.set(depthLevel, bucket);
    }
    for (const polygon of polygons) {
      bucket.polygons.push(polygon.map((ring, ringIdx) => transformRing(ring, ringIdx === 0)));
      polygonCount += 1;
    }
    bucket.areaM2 += areaM2;
  }

  const features: Gen3FloodFeature[] = [...byDepth.entries()]
    .sort((a, b) => GEN3_DEPTH_CLASS_MIN_CM[a[0]] - GEN3_DEPTH_CLASS_MIN_CM[b[0]])
    .map(([depthLevel, bucket]) => ({
      type: 'Feature' as const,
      properties: {
        scenario: scenarioId,
        rainfallUnit: 'mm' as const,
        depthLevel,
        depthUnit: 'm' as const,
        minDepthCm: GEN3_DEPTH_CLASS_MIN_CM[depthLevel],
        sourceYear: '第三代',
        polygonCount: bucket.polygons.length,
      },
      geometry: { type: 'MultiPolygon' as const, coordinates: bucket.polygons },
    }));

  const round3 = (v: number) => Math.round(v * 1000) / 1000;
  return {
    geojson: { type: 'FeatureCollection', features },
    recordCount: recordRings.length,
    polygonCount,
    floodedAreaKm2: round3([...byDepth.values()].reduce((sum, b) => sum + b.areaM2, 0) / 1_000_000),
    excludedShallowAreaKm2: round3(excludedShallowAreaM2 / 1_000_000),
    depthLevels: features.map((f) => f.properties.depthLevel),
  };
}

/**
 * 各縣市 zip 內 SHP 檔名慣例不一（24h200r、24Hr200r、24h200、24hr200mm、ty_24h_200mm），
 * 以正規化鍵（時距+雨量）比對，不分大小寫與前綴。
 */
export function scenarioKeyOf(basename: string): string | null {
  const normalized = basename.toLowerCase().replace(/^ty_/, '').replace(/_/g, '').replace(/mm$/, '').replace(/r$/, '');
  const match = /^(\d+)hr?(\d+)$/.exec(normalized);
  return match ? `${Number(match[1])}h${Number(match[2])}` : null;
}

async function findScenarioFile(dir: string, spec: WraGen3FloodScenarioSpec, extension: string): Promise<string> {
  const entries = await readdir(dir);
  const wantedKey = `${spec.durationHours}h${spec.rainfallMm}`;
  const hit = entries.find((e) => e.toLowerCase().endsWith(extension) && scenarioKeyOf(e.slice(0, -extension.length)) === wantedKey);
  if (!hit) throw new Error(`解壓目錄 ${dir} 找不到情境 ${wantedKey} 的 ${extension} 檔案。`);
  return path.join(dir, hit);
}

/**
 * 解壓單一縣市的第三代淹水潛勢 SHP zip，將 24h 系列四情境轉為 GeoJSON 寫入 outputDir。
 * extractDir 為解壓工作目錄（可重複使用，內容會被覆蓋）。
 */
export async function convertWraGen3FloodZip(options: {
  zipPath: string;
  outputDir: string;
  extractDir: string;
  scenarios?: readonly WraGen3FloodScenarioSpec[];
}): Promise<FloodShpConversionSummary[]> {
  const scenarios = options.scenarios ?? WRA_GEN3_FLOOD_SCENARIOS;
  await mkdir(options.outputDir, { recursive: true });
  await mkdir(options.extractDir, { recursive: true });
  execFileSync('unzip', ['-o', '-q', options.zipPath, '-d', options.extractDir], { stdio: 'inherit' });

  const summaries: FloodShpConversionSummary[] = [];
  for (const spec of scenarios) {
    const shpPath = await findScenarioFile(options.extractDir, spec, '.shp');
    const dbfPath = await findScenarioFile(options.extractDir, spec, '.dbf');
    const [shpBuf, dbfBuf] = await Promise.all([readFile(shpPath), readFile(dbfPath)]);
    const converted = convertFloodShpToGeoJson(shpBuf, dbfBuf, spec.id);
    if (converted.recordCount > 0 && converted.polygonCount === 0) {
      throw new Error(`情境 ${spec.id} 有 ${converted.recordCount} 筆記錄卻轉出 0 個多邊形，來源檔格式可能不支援，拒絕產出空圖層。`);
    }
    const serialized = JSON.stringify(converted.geojson);
    await writeFile(path.join(options.outputDir, spec.outputFilename), serialized, 'utf8');
    summaries.push({
      scenarioId: spec.id,
      outputFilename: spec.outputFilename,
      recordCount: converted.recordCount,
      featureCount: converted.geojson.features.length,
      polygonCount: converted.polygonCount,
      depthLevels: converted.depthLevels,
      floodedAreaKm2: converted.floodedAreaKm2,
      excludedShallowAreaKm2: converted.excludedShallowAreaKm2,
      outputBytes: Buffer.byteLength(serialized, 'utf8'),
    });
  }
  return summaries;
}

async function main() {
  const [zipPath, outputDir, extractDir] = process.argv.slice(2);
  if (!zipPath || !outputDir) {
    console.error('用法：node scripts/convert-flood-shp.ts <SHP zip 路徑> <輸出目錄> [解壓目錄]');
    process.exitCode = 1;
    return;
  }
  const summaries = await convertWraGen3FloodZip({
    zipPath: path.resolve(zipPath),
    outputDir: path.resolve(outputDir),
    extractDir: path.resolve(extractDir ?? 'data/cache/flood-gen3/extract'),
  });
  console.log(JSON.stringify({ ok: true, scenarios: summaries }, null, 2));
}

if (process.argv[1] && import.meta.url === pathToFileURL(path.resolve(process.argv[1])).href) {
  await main();
}

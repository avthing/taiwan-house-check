import { createReadStream } from 'node:fs';
import { mkdir, writeFile } from 'node:fs/promises';
import path from 'node:path';
import readline from 'node:readline';
import { pathToFileURL } from 'node:url';
import {
  formatDisplayRoad,
  normalizeHouseNumber,
  normalizeSectionDigits,
  toHalfWidth,
} from '../src/addressNormalize.ts';
import type { AddressShardFile, RoadIndexEntry, RoadsIndexFile } from '../src/addressNormalize.ts';

/** 臺北市 12 行政區代碼對照表（內政部／臺北市民政局標準代碼）。 */
export const TAIPEI_DISTRICT_CODE_MAP: Readonly<Record<string, string>> = {
  '63000010': '松山區',
  '63000020': '信義區',
  '63000030': '大安區',
  '63000040': '中山區',
  '63000050': '中正區',
  '63000060': '大同區',
  '63000070': '萬華區',
  '63000080': '文山區',
  '63000090': '南港區',
  '63000100': '內湖區',
  '63000110': '士林區',
  '63000120': '北投區',
};

/** 臺北市合理經緯度外框（用於檢核座標轉換結果並排除異常點）。 */
export const TAIPEI_BBOX = {
  minLat: 24.95,
  maxLat: 25.22,
  minLng: 121.45,
  maxLng: 121.67,
} as const;

export const ADDRESS_SHARD_COUNT = 64;

/**
 * TWD97 TM2 121° 分帶（EPSG:3826，GRS80 橢球）轉 WGS84 經緯度（度）。
 * 精度優於 0.1 公尺，不需外部投影依賴。
 */
export function twd97Tm2ToWgs84(x: number, y: number): { lng: number; lat: number } {
  const a = 6378137.0;
  const b = 6356752.314245;
  const lon0 = (121 * Math.PI) / 180;
  const k0 = 0.9999;
  const dx = 250000;
  const dy = 0;

  const e = Math.sqrt(1 - (b * b) / (a * a));
  const e2 = (e * e) / (1 - e * e);

  const adjX = x - dx;
  const adjY = y - dy;
  const M = adjY / k0;

  const mu = M / (a * (1 - (e ** 2) / 4 - (3 * (e ** 4)) / 64 - (5 * (e ** 6)) / 256));
  const e1 = (1 - Math.sqrt(1 - e * e)) / (1 + Math.sqrt(1 - e * e));

  const J1 = (3 * e1) / 2 - (27 * (e1 ** 3)) / 32;
  const J2 = (21 * (e1 ** 2)) / 16 - (55 * (e1 ** 4)) / 32;
  const J3 = (151 * (e1 ** 3)) / 96;
  const J4 = (1097 * (e1 ** 4)) / 512;

  const fp = mu + J1 * Math.sin(2 * mu) + J2 * Math.sin(4 * mu) + J3 * Math.sin(6 * mu) + J4 * Math.sin(8 * mu);

  const C1 = e2 * (Math.cos(fp) ** 2);
  const T1 = Math.tan(fp) ** 2;
  const R1 = (a * (1 - e * e)) / ((1 - e * e * (Math.sin(fp) ** 2)) ** 1.5);
  const N1 = a / Math.sqrt(1 - e * e * (Math.sin(fp) ** 2));
  const D = adjX / (N1 * k0);

  const Q1 = (N1 * Math.tan(fp)) / R1;
  const Q2 = (D * D) / 2;
  const Q3 = ((5 + 3 * T1 + 10 * C1 - 4 * C1 * C1 - 9 * e2) * (D ** 4)) / 24;
  const Q4 = ((61 + 90 * T1 + 298 * C1 + 45 * T1 * T1 - 3 * C1 * C1 - 252 * e2) * (D ** 6)) / 720;
  const latRad = fp - Q1 * (Q2 - Q3 + Q4);

  const Q5 = D;
  const Q6 = ((1 + 2 * T1 + C1) * (D ** 3)) / 6;
  const Q7 = ((5 - 2 * C1 + 28 * T1 - 3 * C1 * C1 + 8 * e2 + 24 * T1 * T1) * (D ** 5)) / 120;
  const lngRad = lon0 + (Q5 - Q6 + Q7) / Math.cos(fp);

  return {
    lng: Math.round(((lngRad * 180) / Math.PI) * 1_000_000) / 1_000_000,
    lat: Math.round(((latRad * 180) / Math.PI) * 1_000_000) / 1_000_000,
  };
}

function isInsideTaipeiBbox(lng: number, lat: number): boolean {
  return (
    lat >= TAIPEI_BBOX.minLat &&
    lat <= TAIPEI_BBOX.maxLat &&
    lng >= TAIPEI_BBOX.minLng &&
    lng <= TAIPEI_BBOX.maxLng
  );
}

function hashToShard(key: string): string {
  let h = 2166136261;
  for (let i = 0; i < key.length; i += 1) {
    h ^= key.charCodeAt(i);
    h = Math.imul(h, 16777619);
  }
  const idx = (h >>> 0) % ADDRESS_SHARD_COUNT;
  return `s${String(idx).padStart(2, '0')}`;
}

function parseSimpleCsvLine(line: string): string[] {
  const cols: string[] = [];
  let cur = '';
  let inQuotes = false;
  for (let i = 0; i < line.length; i += 1) {
    const ch = line[i];
    if (inQuotes) {
      if (ch === '"' && line[i + 1] === '"') {
        cur += '"';
        i += 1;
      } else if (ch === '"') {
        inQuotes = false;
      } else {
        cur += ch;
      }
    } else if (ch === '"') {
      inQuotes = true;
    } else if (ch === ',') {
      cols.push(cur.trim());
      cur = '';
    } else {
      cur += ch;
    }
  }
  cols.push(cur.trim());
  return cols;
}

export type AddressIndexBuildStats = {
  totalRawRows: number;
  uniqueAddresses: number;
  totalRoads: number;
  shardCount: number;
  excludedInvalidCoord: number;
  excludedOutsideTaipeiBbox: number;
  excludedMissingRoadOrNumber: number;
  roadsFileBytes: number;
  maxShardBytes: number;
  cityHallCheck: { label: string; lng: number; lat: number } | null;
};

/** 串流讀取 155472 臺北市門牌位置 CSV，轉 WGS84、去重到門牌號並切分為 roads.json + 64 個分檔。 */
export async function buildTaipeiAddressIndex(
  csvPath: string,
  outputSearchDir: string,
  version = '20261202',
): Promise<AddressIndexBuildStats> {
  const rl = readline.createInterface({
    input: createReadStream(csvPath, { encoding: 'utf8' }),
    crlfDelay: Infinity,
  });

  // roadKey ("信義區|市府路") -> { district, displayRoad, normRoad, entries: Map<suffix, [lng, lat]> }
  const roadMap = new Map<string, {
    district: string;
    displayRoad: string;
    normRoad: string;
    entries: Map<string, [number, number]>;
  }>();

  let isHeader = true;
  let idxDist = 1;
  let idxRoad = 4;
  let idxArea = 5;
  let idxLane = 6;
  let idxAlley = 7;
  let idxNum = 8;
  let idxX = 9;
  let idxY = 10;

  let totalRawRows = 0;
  let excludedInvalidCoord = 0;
  let excludedOutsideTaipeiBbox = 0;
  let excludedMissingRoadOrNumber = 0;

  for await (const rawLine of rl) {
    const line = isHeader ? rawLine.replace(/^\uFEFF/, '') : rawLine;
    if (!line.trim()) continue;
    const cols = parseSimpleCsvLine(line);
    if (isHeader) {
      isHeader = false;
      idxDist = cols.indexOf('鄉鎮市區代碼');
      idxRoad = cols.indexOf('街路段');
      idxArea = cols.indexOf('地區');
      idxLane = cols.indexOf('巷');
      idxAlley = cols.indexOf('弄');
      idxNum = cols.indexOf('號');
      idxX = cols.indexOf('橫座標');
      idxY = cols.indexOf('縱座標');
      continue;
    }

    totalRawRows += 1;
    const district = TAIPEI_DISTRICT_CODE_MAP[cols[idxDist] ?? ''];
    const rawRoad = (cols[idxRoad] || cols[idxArea] || '').trim();
    const normNum = normalizeHouseNumber(cols[idxNum] ?? '');
    if (!district || !rawRoad || !normNum) {
      excludedMissingRoadOrNumber += 1;
      continue;
    }

    const x = Number(cols[idxX]);
    const y = Number(cols[idxY]);
    if (!Number.isFinite(x) || !Number.isFinite(y) || x <= 0 || y <= 0) {
      excludedInvalidCoord += 1;
      continue;
    }

    const { lng, lat } = twd97Tm2ToWgs84(x, y);
    if (!isInsideTaipeiBbox(lng, lat)) {
      excludedOutsideTaipeiBbox += 1;
      continue;
    }

    const displayRoad = formatDisplayRoad(rawRoad).replace(/台/g, '臺');
    const normRoad = normalizeSectionDigits(toHalfWidth(displayRoad).replace(/\s+/g, '')).replace(/台/g, '臺');
    const lane = toHalfWidth(cols[idxLane] ?? '').replace(/\s+/g, '');
    const alley = toHalfWidth(cols[idxAlley] ?? '').replace(/\s+/g, '');
    const suffix = `${lane}${alley}${normNum}`;

    const roadKey = `${district}|${normRoad}`;
    let bucket = roadMap.get(roadKey);
    if (!bucket) {
      bucket = { district, displayRoad, normRoad, entries: new Map() };
      roadMap.set(roadKey, bucket);
    }
    // 同一棟建築門牌去重，只留第一筆有效點
    if (!bucket.entries.has(suffix)) {
      bucket.entries.set(suffix, [lng, lat]);
    }
  }

  const shardsDir = path.join(outputSearchDir, 'shards');
  await mkdir(shardsDir, { recursive: true });

  const sortedRoadKeys = [...roadMap.keys()].sort((a, b) => a.localeCompare(b, 'zh-Hant'));
  const roads: RoadIndexEntry[] = [];
  const shardFiles = new Map<string, AddressShardFile>();
  let uniqueAddresses = 0;
  let cityHallCheck: { label: string; lng: number; lat: number } | null = null;

  for (let i = 0; i < sortedRoadKeys.length; i += 1) {
    const key = sortedRoadKeys[i];
    const bucket = roadMap.get(key)!;
    const roadId = `r${String(i + 1).padStart(4, '0')}`;
    const shardId = hashToShard(key);

    let sumLng = 0;
    let sumLat = 0;
    const sortedSuffixes = [...bucket.entries.keys()].sort((a, b) => a.localeCompare(b, 'zh-Hant', { numeric: true }));
    const shardList: [string, number, number][] = [];

    for (const suffix of sortedSuffixes) {
      const [lng, lat] = bucket.entries.get(suffix)!;
      sumLng += lng;
      sumLat += lat;
      shardList.push([suffix, lng, lat]);
      uniqueAddresses += 1;

      if (bucket.district === '信義區' && bucket.displayRoad === '市府路' && suffix === '1號') {
        cityHallCheck = { label: `臺北市${bucket.district}${bucket.displayRoad}${suffix}`, lng, lat };
      }
    }

    const count = shardList.length;
    roads.push({
      id: roadId,
      d: bucket.district,
      r: bucket.displayRoad,
      k: bucket.normRoad,
      s: shardId,
      lng: Math.round((sumLng / count) * 1_000_000) / 1_000_000,
      lat: Math.round((sumLat / count) * 1_000_000) / 1_000_000,
      n: count,
    });

    let shardObj = shardFiles.get(shardId);
    if (!shardObj) {
      shardObj = {};
      shardFiles.set(shardId, shardObj);
    }
    shardObj[roadId] = shardList;
  }

  const roadsIndex: RoadsIndexFile = {
    version,
    source: '臺北市民政局 臺北市門牌位置數值資料（資料集 155472）',
    totalRoads: roads.length,
    totalAddresses: uniqueAddresses,
    roads,
  };
  const roadsSerialized = JSON.stringify(roadsIndex);
  await writeFile(path.join(outputSearchDir, 'roads.json'), roadsSerialized, 'utf8');

  let maxShardBytes = 0;
  for (const [shardId, content] of shardFiles.entries()) {
    const text = JSON.stringify(content);
    const bytes = Buffer.byteLength(text, 'utf8');
    if (bytes > maxShardBytes) maxShardBytes = bytes;
    await writeFile(path.join(shardsDir, `${shardId}.json`), text, 'utf8');
  }

  return {
    totalRawRows,
    uniqueAddresses,
    totalRoads: roads.length,
    shardCount: shardFiles.size,
    excludedInvalidCoord,
    excludedOutsideTaipeiBbox,
    excludedMissingRoadOrNumber,
    roadsFileBytes: Buffer.byteLength(roadsSerialized, 'utf8'),
    maxShardBytes,
    cityHallCheck,
  };
}

async function main() {
  const csvPath = path.resolve(process.argv[2] ?? 'data/raw/address/155472/address-155472.csv');
  const outDir = path.resolve(process.argv[3] ?? 'data/cache/address-index-preview');
  const stats = await buildTaipeiAddressIndex(csvPath, outDir);
  console.log(JSON.stringify({ ok: true, ...stats }, null, 2));
}

if (process.argv[1] && import.meta.url === pathToFileURL(path.resolve(process.argv[1])).href) {
  await main();
}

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

/** 新北市 29 行政區代碼對照表（內政部門牌資料 TOWNCODE）。 */
export const NEWTAIPEI_DISTRICT_CODE_MAP: Readonly<Record<string, string>> = {
  '65000010': '板橋區',
  '65000020': '三重區',
  '65000030': '中和區',
  '65000040': '永和區',
  '65000050': '新莊區',
  '65000060': '新店區',
  '65000070': '樹林區',
  '65000080': '鶯歌區',
  '65000090': '三峽區',
  '65000100': '淡水區',
  '65000110': '汐止區',
  '65000120': '瑞芳區',
  '65000130': '土城區',
  '65000140': '蘆洲區',
  '65000150': '五股區',
  '65000160': '泰山區',
  '65000170': '林口區',
  '65000180': '深坑區',
  '65000190': '石碇區',
  '65000200': '坪林區',
  '65000210': '三芝區',
  '65000220': '石門區',
  '65000230': '八里區',
  '65000240': '平溪區',
  '65000250': '雙溪區',
  '65000260': '貢寮區',
  '65000270': '金山區',
  '65000280': '萬里區',
  '65000290': '烏來區',
};

/** 臺北市合理經緯度外框（用於檢核座標轉換結果並排除異常點）。 */
export const TAIPEI_BBOX = {
  minLat: 24.95,
  maxLat: 25.22,
  minLng: 121.45,
  maxLng: 121.67,
} as const;

/** 新北市合理經緯度外框（與底圖裁切框一致）。 */
export const NEWTAIPEI_BBOX = {
  minLat: 24.64,
  maxLat: 25.33,
  minLng: 121.25,
  maxLng: 122.04,
} as const;

export type AddressBbox = { minLat: number; maxLat: number; minLng: number; maxLng: number };

export type AddressIndexOptions = {
  districtCodeMap?: Readonly<Record<string, string>>;
  bbox?: AddressBbox;
  sourceLabel?: string;
  /** 抽查點（以正規化路名比對）；傳 null 表示不抽查。預設為臺北市政府（信義區市府路 1 號）。 */
  spotCheck?: { district: string; normRoad: string; suffix: string; cityName: string } | null;
  /** CSV 欄位標頭別名（新北門牌 CSV 使用英文標頭）。 */
  headerNames?: {
    district: readonly string[];
    road: readonly string[];
    area: readonly string[];
    lane: readonly string[];
    alley: readonly string[];
    number: readonly string[];
    x: readonly string[];
    y: readonly string[];
  };
};

/** 新北門牌 CSV（data.ntpc.gov.tw）英文標頭別名。 */
export const NEWTAIPEI_ADDRESS_HEADER_NAMES: NonNullable<AddressIndexOptions['headerNames']> = {
  district: ['areacode'],
  road: ['street、road、section'],
  area: ['area'],
  lane: ['lane'],
  alley: ['alley'],
  number: ['number'],
  x: ['x_3826'],
  y: ['y_3826'],
};

/**
 * 臺南市門牌代碼（地址-行政區域代碼，7 碼）→ 行政區對照。
 * 臺南門牌 CSV 不含區名欄位，本表以抽樣座標落點 7441 區界多邊形實測推導（2026-12-09）。
 */
export const TAINAN_DISTRICT_CODE_MAP: Readonly<Record<string, string>> = {
  '6700100': '新營區',
  '6700200': '鹽水區',
  '6700300': '白河區',
  '6700400': '柳營區',
  '6700500': '後壁區',
  '6700600': '東山區',
  '6700700': '麻豆區',
  '6700800': '下營區',
  '6700900': '六甲區',
  '6701000': '官田區',
  '6701100': '大內區',
  '6701200': '佳里區',
  '6701300': '學甲區',
  '6701400': '西港區',
  '6701500': '七股區',
  '6701600': '將軍區',
  '6701700': '北門區',
  '6701800': '新化區',
  '6701900': '善化區',
  '6702000': '新市區',
  '6702100': '安定區',
  '6702200': '山上區',
  '6702300': '玉井區',
  '6702400': '楠西區',
  '6702500': '南化區',
  '6702600': '左鎮區',
  '6702700': '仁德區',
  '6702800': '歸仁區',
  '6702900': '關廟區',
  '6703000': '龍崎區',
  '6703100': '永康區',
  '6703200': '東區',
  '6703300': '南區',
  '6703400': '北區',
  '6703500': '安南區',
  '6703600': '安平區',
  '6703700': '中西區',
};

/** 臺南市合理經緯度外框（與底圖裁切框一致）。 */
export const TAINAN_BBOX = {
  minLat: 22.86,
  maxLat: 23.44,
  minLng: 120.0,
  maxLng: 120.68,
} as const;

/** 臺南門牌 CSV（臺南市政府民政局）欄位標頭別名：行政區代碼欄名與座標欄名與臺北格式不同。 */
export const TAINAN_ADDRESS_HEADER_NAMES: NonNullable<AddressIndexOptions['headerNames']> = {
  district: ['地址-行政區域代碼'],
  road: ['街路段'],
  area: ['地區'],
  lane: ['巷'],
  alley: ['弄'],
  number: ['號'],
  x: ['橫座標[E 坐標]'],
  y: ['縱座標[N 坐標]'],
};

/**
 * 桃園市門牌代碼（鄉鎮市區代碼，7 碼）→ 行政區對照。
 * 桃園門牌 CSV 不含區名欄位，本表以抽樣座標落點 7441 區界多邊形實測推導（2026-12-09）。
 */
export const TAOYUAN_DISTRICT_CODE_MAP: Readonly<Record<string, string>> = {
  '6800100': '桃園區',
  '6800200': '中壢區',
  '6800300': '大溪區',
  '6800400': '楊梅區',
  '6800500': '蘆竹區',
  '6800600': '大園區',
  '6800700': '龜山區',
  '6800800': '八德區',
  '6800900': '龍潭區',
  '6801000': '平鎮區',
  '6801100': '新屋區',
  '6801200': '觀音區',
  '6801300': '復興區',
};

/** 桃園市合理經緯度外框（與底圖裁切框一致）。 */
export const TAOYUAN_BBOX = {
  minLat: 24.56,
  maxLat: 25.16,
  minLng: 120.95,
  maxLng: 121.51,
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

function isInsideBbox(lng: number, lat: number, bbox: AddressBbox): boolean {
  return (
    lat >= bbox.minLat &&
    lat <= bbox.maxLat &&
    lng >= bbox.minLng &&
    lng <= bbox.maxLng
  );
}

function isInsideTaipeiBbox(lng: number, lat: number): boolean {
  return isInsideBbox(lng, lat, TAIPEI_BBOX);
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

/** 串流讀取門牌位置 CSV，轉 WGS84、去重到門牌號並切分為 roads.json + 64 個分檔（預設臺北市 155472）。 */
export async function buildTaipeiAddressIndex(
  csvPath: string,
  outputSearchDir: string,
  version = '20261202',
  options: AddressIndexOptions = {},
): Promise<AddressIndexBuildStats> {
  const districtCodeMap = options.districtCodeMap ?? TAIPEI_DISTRICT_CODE_MAP;
  const bbox = options.bbox ?? TAIPEI_BBOX;
  const sourceLabel = options.sourceLabel ?? '臺北市民政局 臺北市門牌位置數值資料（資料集 155472）';
  const spotCheck = options.spotCheck === undefined
    ? { district: '信義區', normRoad: '市府路', suffix: '1號', cityName: '臺北市' }
    : options.spotCheck;
  const headerNames = options.headerNames;
  const findColumn = (cols: string[], zhName: string, aliases?: readonly string[]): number => {
    const byZh = cols.indexOf(zhName);
    if (byZh !== -1) return byZh;
    for (const alias of aliases ?? []) {
      const idx = cols.indexOf(alias);
      if (idx !== -1) return idx;
    }
    return -1;
  };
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
      idxDist = findColumn(cols, '鄉鎮市區代碼', headerNames?.district);
      idxRoad = findColumn(cols, '街路段', headerNames?.road);
      idxArea = findColumn(cols, '地區', headerNames?.area);
      idxLane = findColumn(cols, '巷', headerNames?.lane);
      idxAlley = findColumn(cols, '弄', headerNames?.alley);
      idxNum = findColumn(cols, '號', headerNames?.number);
      idxX = findColumn(cols, '橫座標', headerNames?.x);
      idxY = findColumn(cols, '縱座標', headerNames?.y);
      continue;
    }

    totalRawRows += 1;
    const district = districtCodeMap[cols[idxDist] ?? ''];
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
    if (!isInsideBbox(lng, lat, bbox)) {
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

      if (spotCheck && bucket.district === spotCheck.district && bucket.normRoad === spotCheck.normRoad && suffix === spotCheck.suffix) {
        cityHallCheck = { label: `${spotCheck.cityName}${bucket.district}${bucket.displayRoad}${suffix}`, lng, lat };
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
    source: sourceLabel,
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

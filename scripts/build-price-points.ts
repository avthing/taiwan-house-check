import { createHash } from 'node:crypto';
import { mkdir, readFile, writeFile } from 'node:fs/promises';
import path from 'node:path';
import { pathToFileURL } from 'node:url';
import {
  formatDisplayRoad,
  normalizeHouseNumber,
  normalizeSectionDigits,
  toHalfWidth,
} from '../src/addressNormalize.ts';
import {
  DEFAULT_CURRENT_WINDOW,
  MAX_VALID_PRICE_PER_PING,
  MIN_VALID_PRICE_PER_PING,
  SQM_PER_PING,
  TAIPEI_DISTRICTS,
  parseCsvRecords,
  parseRocIsoDate,
} from './aggregate-district-prices.ts';
import {
  TAIPEI_BBOX,
  TAIPEI_DISTRICT_CODE_MAP,
  iterateDecodedCsvLines,
  normalizeAlleyForMarkerEncoding,
  normalizeHouseNumberForFormat,
  normalizeLaneForMarkerEncoding,
  parseDoorplateFullAddress,
  twd97Tm2ToWgs84,
} from './build-address-index.ts';
import { matchSchools } from './school-districts.ts';
import { buildingKey } from './committee-names.ts';
import type { BuildingSchools, SchoolMatch, SchoolRule } from '../src/schoolDistrictTypes.ts';

/** 特殊交易備註判定關鍵字清單（僅保留會顯著偏離市價者；增建／陽台外推改列固定資訊標籤 tags）。 */
export const SPECIAL_TRANSACTION_KEYWORDS = [
  '親友',
  '員工',
  '關係企業',
  '特殊關係',
  '共有人',
  '急買急賣',
  '債權債務',
  '法拍',
  '毛胚',
  '瑕疵',
  '預售',
  '合建',
  '二親等',
  '三親等',
  '母子',
  '父子',
  '夫妻',
  '兄弟',
  '姊妹',
] as const;

/** 固定列舉的建物現況資訊標籤（僅輸出白名單列舉值，不輸出備註原文，不影響最近成交價與均價）。 */
export const BUILDING_TX_INFO_TAGS = ['增建', '陽台外推'] as const;
export type BuildingTxInfoTag = (typeof BUILDING_TX_INFO_TAGS)[number];

/** 臺北市 12 區英文檔名對照（用於 local-only/price-points/<slug>.geojson）。 */
export const DISTRICT_SLUG_MAP: Readonly<Record<string, string>> = {
  '中山區': 'zhongshan',
  '中正區': 'zhongzheng',
  '信義區': 'xinyi',
  '內湖區': 'neihu',
  '北投區': 'beitou',
  '南港區': 'nangang',
  '士林區': 'shilin',
  '大同區': 'datong',
  '大安區': 'daan',
  '文山區': 'wenshan',
  '松山區': 'songshan',
  '萬華區': 'wanhua',
};

/** 臺南市 37 區英文檔名對照。 */
export const TAINAN_DISTRICT_SLUG_MAP: Readonly<Record<string, string>> = {
  '中西區': 'zhongxi',
  '東區': 'dongqu',
  '南區': 'nanqu',
  '北區': 'beiqu',
  '安平區': 'anping',
  '安南區': 'annan',
  '永康區': 'yongkang',
  '仁德區': 'rende',
  '歸仁區': 'guiren',
  '關廟區': 'guanmiao',
  '龍崎區': 'longqi',
  '新化區': 'xinhua',
  '左鎮區': 'zuozhen',
  '玉井區': 'yujing',
  '楠西區': 'nanxi',
  '南化區': 'nanhua',
  '善化區': 'shanhua',
  '新市區': 'xinshi',
  '安定區': 'anding',
  '山上區': 'shanshang',
  '大內區': 'danei',
  '官田區': 'guantian',
  '麻豆區': 'madou',
  '佳里區': 'jiali',
  '北門區': 'beimen',
  '學甲區': 'xuejia',
  '西港區': 'xigang',
  '七股區': 'qigu',
  '將軍區': 'jiangjun',
  '鹽水區': 'yanshui',
  '新營區': 'xinying',
  '柳營區': 'liuying',
  '後壁區': 'houbi',
  '東山區': 'dongshan',
  '白河區': 'baihe',
  '六甲區': 'liujia',
  '下營區': 'xiaying',
};

/** 桃園市 13 區英文檔名對照。 */
export const TAOYUAN_DISTRICT_SLUG_MAP: Readonly<Record<string, string>> = {
  '桃園區': 'taoyuan',
  '中壢區': 'zhongli',
  '八德區': 'bade',
  '平鎮區': 'pingzhen',
  '楊梅區': 'yangmei',
  '蘆竹區': 'luzhu',
  '龜山區': 'guishan',
  '大園區': 'dayuan',
  '大溪區': 'daxi',
  '龍潭區': 'longtan',
  '新屋區': 'xinwu',
  '觀音區': 'guanyin',
  '復興區': 'fuxing',
};

/** 臺中市 29 區英文檔名對照。 */
export const TAICHUNG_DISTRICT_SLUG_MAP: Readonly<Record<string, string>> = {
  '中區': 'zhongqu',
  '東區': 'dongqu',
  '南區': 'nanqu',
  '西區': 'xiqu',
  '北區': 'beiqu',
  '北屯區': 'beitun',
  '西屯區': 'xitun',
  '南屯區': 'nantun',
  '太平區': 'taiping',
  '大里區': 'dali',
  '霧峰區': 'wufeng',
  '烏日區': 'wuri',
  '豐原區': 'fengyuan',
  '后里區': 'houli',
  '石岡區': 'shigang',
  '東勢區': 'dongshi',
  '新社區': 'xinshe',
  '和平區': 'heping',
  '神岡區': 'shengang',
  '大雅區': 'daya',
  '潭子區': 'tanzi',
  '大肚區': 'dadu',
  '沙鹿區': 'shalu',
  '龍井區': 'longjing',
  '梧棲區': 'wuqi',
  '清水區': 'qingshui',
  '大甲區': 'dajia',
  '外埔區': 'waipu',
  '大安區': 'daan',
};

/** 高雄市 38 區英文檔名對照。 */
export const KAOHSIUNG_DISTRICT_SLUG_MAP: Readonly<Record<string, string>> = {
  '新興區': 'xinxing',
  '前金區': 'qianjin',
  '苓雅區': 'lingya',
  '鹽埕區': 'yancheng',
  '鼓山區': 'gushan',
  '旗津區': 'qijin',
  '前鎮區': 'qianzhen',
  '三民區': 'sanmin',
  '左營區': 'zuoying',
  '楠梓區': 'nanzi',
  '小港區': 'xiaogang',
  '鳳山區': 'fengshan',
  '林園區': 'linyuan',
  '大寮區': 'daliao',
  '大樹區': 'dashu',
  '大社區': 'dashe',
  '仁武區': 'renwu',
  '鳥松區': 'niaosong',
  '岡山區': 'gangshan',
  '橋頭區': 'qiaotou',
  '燕巢區': 'yanchao',
  '田寮區': 'tianliao',
  '阿蓮區': 'alian',
  '路竹區': 'luzhu',
  '湖內區': 'hunei',
  '茄萣區': 'qieding',
  '永安區': 'yongan',
  '彌陀區': 'mituo',
  '梓官區': 'ziguan',
  '旗山區': 'qishan',
  '美濃區': 'meinong',
  '六龜區': 'liugui',
  '甲仙區': 'jiaxian',
  '杉林區': 'shanlin',
  '內門區': 'neimen',
  '茂林區': 'maolin',
  '桃源區': 'taoyuan',
  '那瑪夏區': 'namaxia',
};

/** 新竹市 3 區英文檔名對照。 */
export const HSINCHU_CITY_DISTRICT_SLUG_MAP: Readonly<Record<string, string>> = {
  '東區': 'dongqu',
  '北區': 'beiqu',
  '香山區': 'xiangshan',
};

/** 新竹縣 13 鄉鎮市英文檔名對照。 */
export const HSINCHU_COUNTY_DISTRICT_SLUG_MAP: Readonly<Record<string, string>> = {
  '竹北市': 'zhubei',
  '湖口鄉': 'hukou',
  '新豐鄉': 'xinfeng',
  '新埔鎮': 'xinpu',
  '關西鎮': 'guanxi',
  '竹東鎮': 'zhudong',
  '寶山鄉': 'baoshan',
  '芎林鄉': 'qionglin',
  '橫山鄉': 'hengshan',
  '北埔鄉': 'beipu',
  '峨眉鄉': 'emei',
  '尖石鄉': 'jianshi',
  '五峰鄉': 'wufeng',
};

/** 新北市 29 區英文檔名對照。 */
export const NEWTAIPEI_DISTRICT_SLUG_MAP: Readonly<Record<string, string>> = {
  '板橋區': 'banqiao',
  '三重區': 'sanchong',
  '中和區': 'zhonghe',
  '永和區': 'yonghe',
  '新莊區': 'xinzhuang',
  '新店區': 'xindian',
  '樹林區': 'shulin',
  '鶯歌區': 'yingge',
  '三峽區': 'sanxia',
  '淡水區': 'tamsui',
  '汐止區': 'xizhi',
  '瑞芳區': 'ruifang',
  '土城區': 'tucheng',
  '蘆洲區': 'luzhou',
  '五股區': 'wugu',
  '泰山區': 'taishan',
  '林口區': 'linkou',
  '深坑區': 'shenkeng',
  '石碇區': 'shiding',
  '坪林區': 'pinglin',
  '三芝區': 'sanzhi',
  '石門區': 'shimen',
  '八里區': 'bali',
  '平溪區': 'pingxi',
  '雙溪區': 'shuangxi',
  '貢寮區': 'gongliao',
  '金山區': 'jinshan',
  '萬里區': 'wanli',
  '烏來區': 'wulai',
};

export type BuildingCategory = 'highrise' | 'midrise' | 'apartment' | 'townhouse' | 'other';
export type AgeTier = 'under10' | '10to20' | '20to30' | 'over30' | 'unknown';

/** 建物現況格局（房、廳、衛的數量）。 */
export type BuildingLayout = { rooms: number; halls: number; baths: number };

export type BuildingTransaction = {
  date: string;                     // YYYY-MM-DD
  floor: string;                    // 移轉層次（簡化可讀）
  totalFloors: number | null;       // 總樓層數
  buildingType: string;             // 建物型態
  buildingCategory: BuildingCategory;
  hasElevator: boolean | null;      // 電梯有無
  builtYearMonth: string | null;    // 建築完成年月（民國 YYYMM）
  totalPriceWan: number;            // 總價（萬元）
  unitPriceWan: number;             // 單價（萬元／坪）
  areaPing: number | null;          // 建物移轉面積（坪）
  layout: BuildingLayout | null;    // 建物現況格局；未填、缺欄或異常值為 null
  ageYears: number | null;          // 屋齡（年）
  hasParking: boolean;
  parkingType: string | null;
  special: boolean;
  tags: BuildingTxInfoTag[];        // 固定列舉資訊標籤（增建／陽台外推），不含備註原文
};

export type BuildingPointFeature = {
  type: 'Feature';
  properties: {
    id: string;                     // 門牌鍵 SHA-256 前 16 碼（不含內政部編號）
    address: string;                // 正規化到「號」之門牌
    district: string;
    count: number;
    nonSpecialCount: number;
    avgUnitPriceWan: number | null;
    buildingType: string;           // 同一門牌取最近一筆之建物型態
    buildingCategory: BuildingCategory;
    totalFloors: number | null;
    hasElevator: boolean | null;
    /** 實價登錄「有無管理組織」彙總（任一筆為「有」即 true；全為「無」為 false；欄位缺失為 null）。 */
    hasManagementOrg?: boolean | null;
    builtYearMonth: string | null;  // 建築完成年月（民國 YYYMM）
    ageYears: number | null;        // 由建築完成年月與最近交易日推算之屋齡
    ageTier: AgeTier;
    latest: {
      date: string;
      unitPriceWan: number;
      totalPriceWan: number;
    } | null;
    latestAny: {                    // 最近一筆成交（含特殊交易，供全為特殊交易時標示 ※ 價格）
      date: string;
      unitPriceWan: number;
      totalPriceWan: number;
      special: boolean;
    };
    transactions: BuildingTransaction[];
    schools?: BuildingSchools;      // 學區（#64）：僅雙北；不含里、鄰
    committeeName?: string;         // 管理委員會名稱（#73）：僅雙北與新竹市，地址完全相符才有
  };
  geometry: {
    type: 'Point';
    coordinates: [number, number];
  };
};

export type BuildingPointsDistrictGeoJson = {
  type: 'FeatureCollection';
  metadata: {
    district: string;
    slug: string;
    period: string;
    buildingCount: number;
    transactionCount: number;
    bbox: [number, number, number, number] | null;
  };
  features: BuildingPointFeature[];
};

export type BuildingPointsIndexFile = {
  version: string;
  period: string;
  totalBuildings: number;
  totalTransactions: number;
  maxTransactionsPerBuilding: number;
  specialKeywords: readonly string[];
  districts: Array<{
    district: string;
    slug: string;
    dataUrl: string;
    buildingCount: number;
    transactionCount: number;
    bbox: [number, number, number, number] | null;
  }>;
};

export type ParsedAddressKey = {
  district: string;
  roadNorm: string;
  roadDisplay: string;
  lane: string;
  alley: string;
  houseNumber: string;
  matchKey: string;
  canonicalAddress: string;
};

export type AddressCoordEntry = {
  lng: number;
  lat: number;
  canonicalAddress: string;
  /** 里 → 該比對鍵出現過的所有鄰號。僅供建置時比對學區，不得寫入公開輸出。 */
  places?: Map<string, Set<number>>;
};

/** 依門牌的里鄰比對學區。同一門牌跨里時取聯集，非每個里都有的學校標「需確認」。 */
export function resolveBuildingSchools(
  rules: readonly SchoolRule[],
  district: string,
  places: AddressCoordEntry['places'],
  year: number,
): BuildingSchools {
  const results = [...(places ?? [])].map(([village, lins]) =>
    matchSchools(rules, district, village, [...lins].sort((a, b) => a - b), year));
  const merge = (level: 'elementary' | 'junior'): SchoolMatch[] => {
    const all = results.flatMap((r) => r[level]);
    return [...new Set(all.map((m) => m.name))].map((name) => {
      const same = all.filter((m) => m.name === name);
      return { ...same[0], needsConfirm: same.length < results.length || same.some((m) => m.needsConfirm) };
    });
  };
  return { year, elementary: merge('elementary'), junior: merge('junior') };
}

const ZH_NUM_FLOOR: Record<string, number> = {
  '一': 1, '二': 2, '三': 3, '四': 4, '五': 5,
  '六': 6, '七': 7, '八': 8, '九': 9, '十': 10,
};

/** 將中文樓層（如「十二層」「二十三層」）轉為整數；無法轉換回 null。 */
export function parseChineseFloorNumber(raw: string): number | null {
  const s = toHalfWidth(raw).replace(/層|樓|\s+/g, '');
  if (!s) return null;
  if (/^\d+$/.test(s)) return Number(s);
  if (s.length === 1 && s in ZH_NUM_FLOOR) return ZH_NUM_FLOOR[s];
  const tensMatch = /^([一二三四五六七八九])?十([一二三四五六七八九])?$/.exec(s);
  if (tensMatch) {
    const tens = tensMatch[1] ? ZH_NUM_FLOOR[tensMatch[1]] : 1;
    const ones = tensMatch[2] ? ZH_NUM_FLOOR[tensMatch[2]] : 0;
    return tens * 10 + ones;
  }
  return null;
}

/** 格式化移轉層次（單一樓層轉阿拉伯數字，多層或複合文字保留原簡稱）。 */
export function formatFloorLabel(rawFloor: string): string {
  const trimmed = rawFloor.trim();
  if (!trimmed) return '未知';
  const single = parseChineseFloorNumber(trimmed);
  if (single !== null) return String(single);
  return trimmed.replace(/([一二三四五六七八九十]+)層/g, (m, zh: string) => {
    const num = parseChineseFloorNumber(zh);
    return num !== null ? `${num}層` : m;
  });
}

/** 依內政部建物型態文字歸類為 5 種圖示分類。 */
export function classifyBuildingCategory(buildingType: string): BuildingCategory {
  const s = buildingType.trim();
  if (s.includes('住宅大樓')) return 'highrise';
  if (s.includes('華廈')) return 'midrise';
  if (s.includes('公寓')) return 'apartment';
  if (s.includes('透天')) return 'townhouse';
  return 'other';
}

/** 依屋齡（年）歸類為 5 種屋齡色階。 */
export function classifyAgeTier(ageYears: number | null): AgeTier {
  if (ageYears === null || !Number.isFinite(ageYears)) return 'unknown';
  if (ageYears < 10) return 'under10';
  if (ageYears < 20) return '10to20';
  if (ageYears < 30) return '20to30';
  return 'over30';
}

/** 解析實價登錄「電梯」欄位（有／無）。 */
export function parseElevatorFlag(raw: string): boolean | null {
  const s = raw.trim();
  if (s === '有') return true;
  if (s === '無') return false;
  return null;
}

/** 房、廳、衛任一項超過此值視為登錄異常（實測新北曾出現 65 房），整筆格局不採用。 */
export const MAX_PLAUSIBLE_LAYOUT_COUNT = 20;

/**
 * 解析實價登錄「建物現況格局-房／廳／衛」。回 null 的情況：任一欄缺失或空白、不是非負整數、
 * 任一項超過 MAX_PLAUSIBLE_LAYOUT_COUNT、或三項全為 0（原始資料中代表未填，不是 0 房 0 廳 0 衛）。
 * 房為 0 但廳或衛不為 0 的筆數（例如開放式）照原值保留，由使用端決定如何歸類。
 */
export function parseBuildingLayout(room: string, hall: string, bath: string): BuildingLayout | null {
  const counts: number[] = [];
  for (const raw of [room, hall, bath]) {
    const s = raw.trim();
    if (!/^\d{1,3}$/.test(s)) return null;
    const n = Number(s);
    if (n > MAX_PLAUSIBLE_LAYOUT_COUNT) return null;
    counts.push(n);
  }
  const [rooms, halls, baths] = counts;
  if (rooms === 0 && halls === 0 && baths === 0) return null;
  return { rooms, halls, baths };
}

/** 將建築完成年月正規化為民國 YYYMM（若僅有年則為 YYY，無效或空白回 null）。 */
export function normalizeBuiltYearMonth(raw: string): string | null {
  const digits = raw.replace(/\D/g, '');
  if (digits.length < 3 || digits.length > 7) return null;
  let rocYear: number;
  let builtMonth: number | null = null;
  if (digits.length >= 6) {
    rocYear = Number(digits.slice(0, digits.length - 4));
    builtMonth = Number(digits.slice(digits.length - 4, digits.length - 2));
  } else if (digits.length >= 4) {
    rocYear = Number(digits.slice(0, digits.length - 2));
    builtMonth = Number(digits.slice(digits.length - 2));
  } else {
    rocYear = Number(digits);
  }
  if (!Number.isInteger(rocYear) || rocYear < 10 || rocYear > 130) return null;
  const yearStr = String(rocYear).padStart(3, '0');
  if (builtMonth !== null && Number.isInteger(builtMonth) && builtMonth >= 1 && builtMonth <= 12) {
    return `${yearStr}${String(builtMonth).padStart(2, '0')}`;
  }
  return yearStr;
}

/** 由建築完成年月（民國 YYYMMDD / YYYMM / YYY）與交易日推算屋齡（年）。 */
export function computeAgeYears(builtRaw: string, txIsoDate: string): number | null {
  const digits = builtRaw.replace(/\D/g, '');
  if (digits.length < 3 || digits.length > 7) return null;

  let rocYear: number;
  let builtMonth = 6;
  if (digits.length >= 6) {
    rocYear = Number(digits.slice(0, digits.length - 4));
    builtMonth = Number(digits.slice(digits.length - 4, digits.length - 2));
  } else if (digits.length >= 4) {
    rocYear = Number(digits.slice(0, digits.length - 2));
    builtMonth = Number(digits.slice(digits.length - 2));
  } else {
    rocYear = Number(digits);
  }
  if (!Number.isInteger(rocYear) || rocYear < 10 || rocYear > 130) return null;
  if (!Number.isInteger(builtMonth) || builtMonth < 1 || builtMonth > 12) builtMonth = 6;

  const [txY, txM] = txIsoDate.split('-').map(Number);
  if (!Number.isFinite(txY) || !Number.isFinite(txM)) return null;
  const builtYear = rocYear + 1911;
  const age = (txY - builtYear) + (txM - builtMonth) / 12;
  if (!Number.isFinite(age) || age > 150) return null;
  return Math.max(0, Math.round(age * 10) / 10);
}

/** 判斷備註欄是否命中特殊交易關鍵字。 */
export function isSpecialTransaction(noteRaw: string): boolean {
  if (!noteRaw) return false;
  return SPECIAL_TRANSACTION_KEYWORDS.some((kw) => noteRaw.includes(kw));
}

/** 由備註欄擷取固定列舉的現況資訊標籤（僅回傳白名單常數，絕不回傳備註原文）。 */
export function extractTransactionInfoTags(noteRaw: string): BuildingTxInfoTag[] {
  if (!noteRaw) return [];
  const tags: BuildingTxInfoTag[] = [];
  for (const tag of BUILDING_TX_INFO_TAGS) {
    if (noteRaw.includes(tag)) tags.push(tag);
  }
  return tags;
}

/** 建構正規化門牌比對鍵（區|正規化路街段|巷|弄|號）。 */
export function buildAddressMatchKey(
  district: string,
  roadNorm: string,
  lane: string,
  alley: string,
  houseNumber: string,
): string {
  return `${district}|${roadNorm}|${lane}|${alley}|${houseNumber}`;
}

/** 內政部實價登錄 CSV 常見 Big5 造字區（PUA）字元正規化表。 */
const PUA_CHAR_MAP: Readonly<Record<string, string>> = {
  '\uE16D': '舘', // 北投「公舘路」於 MOI CSV 常見 U+E16D
};

function normalizePuaChars(input: string): string {
  let out = input;
  for (const [from, to] of Object.entries(PUA_CHAR_MAP)) {
    if (out.includes(from)) out = out.replaceAll(from, to);
  }
  return out;
}

const ZH_SINGLE_DIGITS: Readonly<Record<string, string>> = {
  '一': '1', '二': '2', '三': '3', '四': '4', '五': '5',
  '六': '6', '七': '7', '八': '8', '九': '9',
};

/** 正規化「巷」欄位：處理命名巷內的中文數字（如「光華一巷」→「光華1巷」）。 */
function normalizeLaneName(rawLane: string): string {
  const half = normalizePuaChars(toHalfWidth(rawLane)).replace(/\s+/g, '');
  if (!half) return '';
  return half.replace(/([一二三四五六七八九])巷$/, (_, d: string) => `${ZH_SINGLE_DIGITS[d] ?? d}巷`);
}

/**
 * 將實價登錄成屋地址正規化到「號」，保留巷、弄、號與「之」子號，去除樓層與戶別。
 * 明確拒絕模糊區段門牌（如「1~30號」遮罩區段），不猜測座標。
 */
export function parseTransactionAddressToHouseNumber(
  district: string,
  rawAddress: string,
  cityName = '臺北市',
): { ok: true; parsed: ParsedAddressKey } | { ok: false; reason: string; cleanedSample: string } {
  if (!rawAddress || !district) {
    return { ok: false, reason: 'empty-address', cleanedSample: '' };
  }

  let s = normalizePuaChars(toHalfWidth(rawAddress))
    .replace(/\s+/g, '')
    .replace(/台/g, '臺')
    // 去掉括號備註（如 (含公設)）
    .replace(/\([^)]*\)/g, '')
    // 去掉尾端多餘標點
    .replace(/[、,，。.;；]+$/g, '');

  // 移除開頭郵遞區號、縣市名與行政區名
  s = s.replace(/^\d{3,6}/, '');
  if (s.startsWith(cityName)) s = s.slice(cityName.length);
  if (s.startsWith(district)) {
    s = s.slice(district.length);
  }
  // 偶見資料夾帶村里（如「信義區西村里市府路1號」），若緊接路街大道前有「xx里」則先剝除
  s = s.replace(/^[\p{Script=Han}]{1,4}里(?=[\p{Script=Han}]+[路街道巷])/u, '');

  // 拒絕遮罩號段（如「1~30號」「31~60號」「1至30號」或「地號」無門牌）
  if (/\d+\s*[~～至]\s*\d+\s*號/.test(s)) {
    return { ok: false, reason: 'masked-range', cleanedSample: s.slice(0, 24) };
  }
  if (/地號/.test(s) && !/\d+號/.test(s)) {
    return { ok: false, reason: 'land-parcel-only', cleanedSample: s.slice(0, 24) };
  }

  // 多門牌並列（如「忠孝東路四段12號、14號」或「12號及14號」或「12、14號」）：取第一個明確門牌
  s = s.replace(/^(.+?號(?:之\d+)?)[、,，及與].*$/, '$1');
  s = s.replace(/^(.+?)(\d+)[、,，]\d+號/, '$1$2號');
  // 去掉「30之7、」這種缺「號」字但在尾端接標點或樓層的情況
  s = s.replace(/(\d+之\d+)(?:$|(?=[一二三四五六七八九十\d]+[樓層]|地下))/, '$1號');

  // 統一中文數字段 → 阿拉伯數字段
  s = normalizeSectionDigits(s);

  // 處理「巷」「弄」「號」拆解：支援 路/街/段/大道/公路/村/里/特區名，並支援命名巷（如「大屯路光華1巷」「中和街錫安巷」「溫泉路銀光巷」）
  const namedLaneMatch = /^(?<road>.+?(?:[1-9]\d*段|大道|公路|路|街))(?<lane>[^\d路街道段]{1,6}(?:\d+|[一二三四五六七八九])?巷)(?<alley>\d+弄)?(?<num>\d+(?:[之-]\d+)?號(?:之\d+)?)/.exec(s);
  const match = namedLaneMatch ?? /^(?<road>[^\d]+?(?:[1-9]\d*段[^\d]*?)?)(?<lane>\d+巷)?(?<alley>\d+弄)?(?<num>\d+(?:[之-]\d+)?號(?:之\d+)?)/.exec(s);
  if (!match?.groups) {
    return { ok: false, reason: 'unparseable-pattern', cleanedSample: s.slice(0, 28) };
  }

  let roadRaw = match.groups.road.trim();
  const lane = normalizeLaneName(match.groups.lane ?? '');
  const alley = match.groups.alley ?? '';
  const houseNumber = normalizeHouseNumber(match.groups.num);
  if (!houseNumber) {
    return { ok: false, reason: 'invalid-house-number', cleanedSample: s.slice(0, 28) };
  }

  roadRaw = roadRaw.replace(/[、,，]+$/g, '');
  const roadNorm = normalizeSectionDigits(roadRaw);
  const roadDisplay = formatDisplayRoad(roadNorm);
  const matchKey = buildAddressMatchKey(district, roadNorm, lane, alley, houseNumber);
  const canonicalAddress = `${cityName}${district}${roadDisplay}${lane}${alley}${houseNumber}`;

  return {
    ok: true,
    parsed: {
      district,
      roadNorm,
      roadDisplay,
      lane,
      alley,
      houseNumber,
      matchKey,
      canonicalAddress,
    },
  };
}

export type AddressLookupOptions = {
  districtCodeMap?: Readonly<Record<string, string>>;
  bbox?: { minLat: number; maxLat: number; minLng: number; maxLng: number };
  cityName?: string;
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
  /** CSV 檔案編碼（新竹縣門牌 CSV 為 Big5，其餘預設 utf-8）。 */
  encoding?: string;
  /** 額外合併讀取的同格式 CSV（新竹市門牌分三檔）。 */
  extraCsvPaths?: readonly string[];
  /** 門牌為單一「地址」欄（新竹市格式）：由完整地址拆解路名、巷、弄、號。 */
  fullAddressColumn?: boolean;
  /** 欄位標記編碼（新竹縣 I／G／H 代號）。 */
  markerEncoding?: 'hsinchu-county';
};

/** 讀取門牌位置 CSV 建立 `matchKey -> { lng, lat, canonicalAddress }` 查詢表（純離線；預設臺北市 155472）。 */
export async function loadTaipeiAddressLookup(csvPath: string, options: AddressLookupOptions = {}): Promise<{
  exactMap: Map<string, AddressCoordEntry>;
  roadNamesByDistrict: Map<string, Set<string>>;
  totalUniqueKeys: number;
}> {
  const districtCodeMap = options.districtCodeMap ?? TAIPEI_DISTRICT_CODE_MAP;
  const bbox = options.bbox ?? TAIPEI_BBOX;
  const cityName = options.cityName ?? '臺北市';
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

  const exactMap = new Map<string, AddressCoordEntry>();
  const roadNamesByDistrict = new Map<string, Set<string>>();

  const encoding = options.encoding ?? 'utf-8';
  const fullAddressColumn = options.fullAddressColumn ?? false;
  const csvPaths = [csvPath, ...(options.extraCsvPaths ?? [])];

  for (const filePath of csvPaths) {
    let isHeader = true;
    let idxDist = 1;
    let idxRoad = 4;
    let idxArea = 5;
    let idxLane = 6;
    let idxAlley = 7;
    let idxNum = 8;
    let idxX = 9;
    let idxY = 10;
    let idxAddr = -1;
    let idxVillage = -1;
    let idxLin = -1;

    for await (const rawLine of iterateDecodedCsvLines(filePath, encoding)) {
      const line = isHeader ? rawLine.replace(/^\uFEFF/, '') : rawLine;
      if (!line.trim()) continue;
      const cols = line.includes('"') ? (parseCsvRecords(line)[0] ?? []) : line.split(',');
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
        idxAddr = cols.indexOf('地址');
        idxVillage = findColumn(cols, '村里', ['village']);
        idxLin = findColumn(cols, '鄰', ['neighbor']);
        continue;
      }

      const district = districtCodeMap[cols[idxDist] ?? ''];
      let rawRoad = '';
      let rawArea = '';
      let lane = '';
      let alley = '';
      let houseNumber: string | null = null;
      if (fullAddressColumn) {
        const parsed = idxAddr >= 0 ? parseDoorplateFullAddress(cols[idxAddr] ?? '') : null;
        if (parsed) {
          rawRoad = parsed.roadRaw;
          lane = parsed.lane;
          alley = parsed.alley;
          houseNumber = parsed.houseNumber;
        }
      } else {
        rawRoad = (cols[idxRoad] ?? '').trim();
        rawArea = (cols[idxArea] ?? '').trim();
        lane = normalizeLaneName(normalizeLaneForMarkerEncoding(cols[idxLane] ?? '', options.markerEncoding));
        alley = normalizeAlleyForMarkerEncoding(cols[idxAlley] ?? '', options.markerEncoding);
        houseNumber = normalizeHouseNumberForFormat(cols[idxNum] ?? '', options.markerEncoding);
      }
      if (!district || (!rawRoad && !rawArea) || !houseNumber) continue;

      const x = Number(cols[idxX]);
      const y = Number(cols[idxY]);
      if (!Number.isFinite(x) || !Number.isFinite(y) || x <= 0 || y <= 0) continue;

      const { lng, lat } = twd97Tm2ToWgs84(x, y);
      if (lat < bbox.minLat || lat > bbox.maxLat || lng < bbox.minLng || lng > bbox.maxLng) {
        continue;
      }

      const roadCandidates: string[] = [];
      if (rawRoad) roadCandidates.push(rawRoad);
      if (rawArea && rawArea !== rawRoad) roadCandidates.push(rawArea);
      if (rawRoad && rawArea && rawRoad !== rawArea) roadCandidates.push(`${rawRoad}${rawArea}`);

      for (const candidateRoad of roadCandidates) {
        const displayRoad = formatDisplayRoad(candidateRoad).replace(/台/g, '臺');
        const roadNorm = normalizeSectionDigits(toHalfWidth(displayRoad).replace(/\s+/g, '')).replace(/台/g, '臺');
        const key = buildAddressMatchKey(district, roadNorm, lane, alley, houseNumber);
        let entry = exactMap.get(key);
        if (!entry) {
          entry = {
            lng,
            lat,
            canonicalAddress: `${cityName}${district}${displayRoad}${lane}${alley}${houseNumber}`,
          };
          exactMap.set(key, entry);
        }
        const village = (cols[idxVillage] ?? '').trim();
        if (village) {
          const places = (entry.places ??= new Map());
          const lins = places.get(village) ?? new Set<number>();
          const lin = Number(cols[idxLin]);
          if (Number.isInteger(lin) && lin > 0) lins.add(lin);
          places.set(village, lins);
        }
        let set = roadNamesByDistrict.get(district);
        if (!set) {
          set = new Set();
          roadNamesByDistrict.set(district, set);
        }
        set.add(roadNorm);
      }
    }
  }

  return {
    exactMap,
    roadNamesByDistrict,
    totalUniqueKeys: exactMap.size,
  };
}

/** 精準比對門牌座標：嚴格比對到同門牌號，僅處理路名附帶冗餘詞（如「xx路光華」→「xx路」）而不改掛鄰近號。 */
export function lookupExactAddressCoord(
  parsed: ParsedAddressKey,
  exactMap: ReadonlyMap<string, AddressCoordEntry>,
): { coord: AddressCoordEntry; matchKey: string } | null {
  const direct = exactMap.get(parsed.matchKey);
  if (direct) return { coord: direct, matchKey: parsed.matchKey };

  // 僅針對「路／街／大道／段」後附帶多餘社區／地名後綴（例如「八德路一段光華」→「八德路1段」），
  // 嚴格保留相同 lane、alley、houseNumber，絕不猜測鄰近號！
  const strippedRoadMatch = /^(.+(?:[1-9]\d*段|大道|公路|路|街))[^\d]+$/.exec(parsed.roadNorm);
  if (strippedRoadMatch) {
    const trimmedRoad = strippedRoadMatch[1];
    const altKey = buildAddressMatchKey(parsed.district, trimmedRoad, parsed.lane, parsed.alley, parsed.houseNumber);
    const alt = exactMap.get(altKey);
    if (alt) return { coord: alt, matchKey: altKey };
  }

  // 若原始寫法將「xx巷」併寫或含子號「12號之1」與主號「12號」——絕不把 12號之1 降為 12號，保持子號獨立！
  return null;
}

function isResidentialTargetAndUse(target: string, mainUse: string): boolean {
  const validTarget = target === '房地(土地+建物)' || target === '房地(土地+建物)+車位';
  if (!validTarget) return false;
  const u = mainUse.trim();
  return u === '住家用' || u === '國民住宅' || u === '集合住宅';
}

function computePointsBbox(features: readonly BuildingPointFeature[]): [number, number, number, number] | null {
  if (features.length === 0) return null;
  let minLng = Infinity;
  let minLat = Infinity;
  let maxLng = -Infinity;
  let maxLat = -Infinity;
  for (const f of features) {
    const [lng, lat] = f.geometry.coordinates;
    if (lng < minLng) minLng = lng;
    if (lat < minLat) minLat = lat;
    if (lng > maxLng) maxLng = lng;
    if (lat > maxLat) maxLat = lat;
  }
  return [minLng, minLat, maxLng, maxLat];
}

export type BuildPricePointsStats = {
  period: string;
  totalRows: number;
  residentialRows: number;
  parseableRows: number;
  matchedRows: number;
  unmatchedParseableRows: number;
  unparseableRows: number;
  overallHitRateOverResidentialPct: number;
  overallHitRateOverParseablePct: number;
  totalBuildings: number;
  maxTransactionsPerBuilding: number;
  byDistrict: Record<string, {
    residential: number;
    parseable: number;
    matched: number;
    hitRatePct: number;
    buildings: number;
  }>;
  topUnmatchedPatterns: Array<{ pattern: string; reason: string; count: number }>;
};

/** 核心純函式：將多個季別成屋 CSV 與門牌座標表做精準 Join 並分組為各行政區逐棟 GeoJSON（預設臺北市）。 */
export function buildDistrictBuildingPoints(options: {
  csvList: readonly string[];
  exactMap: ReadonlyMap<string, AddressCoordEntry>;
  startDate: string;
  endDate: string;
  periodLabel: string;
  releaseId: string;
  urlSubdir?: string;
  districts?: readonly string[];
  slugMap?: Readonly<Record<string, string>>;
  cityName?: string;
  /**
   * 實價 CSV 鄉鎮市區欄為全市合併標籤（新竹市 18703 不分區，值為「新竹市」）時：
   * 以 label 接受該列，逐一以 candidates 行政區查門牌表，命中後以門牌所屬行政區歸類建物。
   * 統計上 residential／parseable／matched 計入 label 列（byDistrict[label]），候選區僅計 matched 與 buildings。
   */
  mergedDistrict?: { label: string; candidates: readonly string[] };
  /** 學區規則（#64）；有給才在點位附加 `schools`。 */
  schools?: { rules: readonly SchoolRule[]; year: number };
  /** 管理委員會名稱（#73）：門牌鍵 → 名稱；對得上的點位才附加 `committeeName`。 */
  committees?: ReadonlyMap<string, string>;
}): {
  districtFiles: Map<string, BuildingPointsDistrictGeoJson>;
  indexFile: BuildingPointsIndexFile;
  stats: BuildPricePointsStats;
} {
  const { csvList, exactMap, startDate, endDate, periodLabel, releaseId, urlSubdir = 'local-only/price-points' } = options;
  const districtList = options.districts ?? TAIPEI_DISTRICTS;
  const slugMap = options.slugMap ?? DISTRICT_SLUG_MAP;
  const cityName = options.cityName ?? '臺北市';
  const validDistricts = new Set<string>(districtList);
  const seenSerials = new Set<string>();

  const buildingsByKey = new Map<string, {
    matchKey: string;
    address: string;
    district: string;
    lng: number;
    lat: number;
    transactions: BuildingTransaction[];
    hasManagementOrg: boolean | null;
    places: AddressCoordEntry['places'];
  }>();

  const byDistrict: BuildPricePointsStats['byDistrict'] = {};
  for (const d of districtList) {
    byDistrict[d] = { residential: 0, parseable: 0, matched: 0, hitRatePct: 0, buildings: 0 };
  }
  if (options.mergedDistrict && !byDistrict[options.mergedDistrict.label]) {
    byDistrict[options.mergedDistrict.label] = { residential: 0, parseable: 0, matched: 0, hitRatePct: 0, buildings: 0 };
  }

  let totalRows = 0;
  let residentialRows = 0;
  let parseableRows = 0;
  let matchedRows = 0;
  let unparseableRows = 0;
  const unmatchedCounter = new Map<string, { reason: string; count: number }>();

  for (const csvText of csvList) {
    const rows = parseCsvRecords(csvText);
    if (rows.length < 2) continue;

    const header = rows[0];
    const idxDist = header.indexOf('鄉鎮市區');
    const idxTarget = header.indexOf('交易標的');
    const idxAddr = header.indexOf('土地位置建物門牌');
    const idxDate = header.indexOf('交易年月日');
    const idxFloor = header.indexOf('移轉層次');
    const idxTotalFloors = header.indexOf('總樓層數');
    const idxBldgType = header.indexOf('建物型態');
    const idxMainUse = header.indexOf('主要用途');
    const idxBuiltDate = header.indexOf('建築完成年月');
    const idxBldgArea = header.indexOf('建物移轉總面積平方公尺');
    const idxTotalPrice = header.indexOf('總價元');
    const idxUnitSqm = header.indexOf('單價元平方公尺');
    const idxParkType = header.indexOf('車位類別');
    const idxParkArea = header.indexOf('車位移轉總面積平方公尺');
    const idxNote = header.indexOf('備註');
    const idxSerial = header.indexOf('編號');
    const idxElevator = header.indexOf('電梯');
    const idxMgmtOrg = header.indexOf('有無管理組織');
    const idxRoom = header.indexOf('建物現況格局-房');
    const idxHall = header.indexOf('建物現況格局-廳');
    const idxBath = header.indexOf('建物現況格局-衛');

    if (idxDist === -1 || idxTarget === -1 || idxAddr === -1 || idxMainUse === -1 || idxUnitSqm === -1) {
      throw new Error('實價登錄 CSV 缺少逐棟建置必要欄位。');
    }

    const startRow = rows[1]?.[idxDist]?.toLowerCase().includes('district') ? 2 : 1;

    for (let i = startRow; i < rows.length; i += 1) {
      const row = rows[i];
      totalRows += 1;

      if (idxSerial !== -1 && row[idxSerial]) {
        const serial = row[idxSerial];
        if (seenSerials.has(serial)) continue;
        seenSerials.add(serial);
      }

      const district = row[idxDist] ?? '';
      const isMergedRow = Boolean(options.mergedDistrict && district === options.mergedDistrict.label);
      if (!validDistricts.has(district) && !isMergedRow) continue;

      const target = row[idxTarget] ?? '';
      const mainUse = row[idxMainUse] ?? '';
      if (!isResidentialTargetAndUse(target, mainUse)) continue;

      const isoDate = idxDate !== -1 && row[idxDate] ? parseRocIsoDate(row[idxDate]) : null;
      if (!isoDate || isoDate < startDate || isoDate > endDate) continue;

      const rawUnitSqm = (row[idxUnitSqm] ?? '').replace(/,/g, '');
      const unitSqm = Number(rawUnitSqm);
      if (!rawUnitSqm || !Number.isFinite(unitSqm) || unitSqm <= 0) continue;

      const pricePerPing = unitSqm * SQM_PER_PING;
      if (pricePerPing < MIN_VALID_PRICE_PER_PING || pricePerPing > MAX_VALID_PRICE_PER_PING) continue;

      const rawTotal = (row[idxTotalPrice] ?? '').replace(/,/g, '');
      const totalNtd = Number(rawTotal);
      if (!Number.isFinite(totalNtd) || totalNtd <= 0) continue;

      // 通過所有近 4 季有效住宅口徑
      residentialRows += 1;
      byDistrict[district].residential += 1;

      const rawAddr = row[idxAddr] ?? '';
      const parsedAddr = parseTransactionAddressToHouseNumber(district, rawAddr, cityName);
      if (!parsedAddr.ok) {
        unparseableRows += 1;
        const pKey = `${district}:${parsedAddr.reason}:${parsedAddr.cleanedSample.replace(/\d+/g, 'N')}`;
        const prev = unmatchedCounter.get(pKey) ?? { reason: parsedAddr.reason, count: 0 };
        prev.count += 1;
        unmatchedCounter.set(pKey, prev);
        continue;
      }

      parseableRows += 1;
      byDistrict[district].parseable += 1;

      let hit = lookupExactAddressCoord(parsedAddr.parsed, exactMap);
      let effectiveDistrict = district;
      if (!hit && isMergedRow && options.mergedDistrict) {
        // 全市合併標籤列：逐一以候選行政區重建比對鍵查表，命中後以門牌所屬行政區歸類
        for (const candidate of options.mergedDistrict.candidates) {
          const candidateParsed = {
            ...parsedAddr.parsed,
            district: candidate,
            matchKey: buildAddressMatchKey(candidate, parsedAddr.parsed.roadNorm, parsedAddr.parsed.lane, parsedAddr.parsed.alley, parsedAddr.parsed.houseNumber),
          };
          const candidateHit = lookupExactAddressCoord(candidateParsed, exactMap);
          if (candidateHit) {
            hit = candidateHit;
            effectiveDistrict = candidate;
            break;
          }
        }
      }
      if (!hit) {
        const pKey = `${district}:not-in-155472:${parsedAddr.parsed.roadNorm}${parsedAddr.parsed.lane ? 'N巷' : ''}${parsedAddr.parsed.alley ? 'N弄' : ''}N號`;
        const prev = unmatchedCounter.get(pKey) ?? { reason: 'not-in-155472', count: 0 };
        prev.count += 1;
        unmatchedCounter.set(pKey, prev);
        continue;
      }

      matchedRows += 1;
      byDistrict[district].matched += 1;
      if (effectiveDistrict !== district) byDistrict[effectiveDistrict].matched += 1;

      const bldgAreaSqm = Number((row[idxBldgArea] ?? '').replace(/,/g, ''));
      const areaPing = Number.isFinite(bldgAreaSqm) && bldgAreaSqm > 0
        ? Math.round((bldgAreaSqm / SQM_PER_PING) * 100) / 100
        : null;
      const parkArea = Number((row[idxParkArea] ?? '').replace(/,/g, ''));
      const parkType = (row[idxParkType] ?? '').trim() || null;
      const hasParking = target.includes('車位') || Boolean(parkType) || (Number.isFinite(parkArea) && parkArea > 0);
      const note = idxNote !== -1 ? (row[idxNote] ?? '') : '';
      const buildingType = (idxBldgType !== -1 ? (row[idxBldgType] ?? '') : '').trim() || '其他';
      const builtYearMonth = idxBuiltDate !== -1 ? normalizeBuiltYearMonth(row[idxBuiltDate] ?? '') : null;
      const hasElevator = idxElevator !== -1 ? parseElevatorFlag(row[idxElevator] ?? '') : null;
      const mgmtOrgRaw = idxMgmtOrg !== -1 ? (row[idxMgmtOrg] ?? '').trim() : '';
      const txHasMgmtOrg: boolean | null = mgmtOrgRaw === '有' ? true : mgmtOrgRaw === '無' ? false : null;

      // 嚴格白名單欄位（不含編號、移轉編號、備註原文）
      const tx: BuildingTransaction = {
        date: isoDate,
        floor: formatFloorLabel(idxFloor !== -1 ? (row[idxFloor] ?? '') : ''),
        totalFloors: idxTotalFloors !== -1 ? parseChineseFloorNumber(row[idxTotalFloors] ?? '') : null,
        buildingType,
        buildingCategory: classifyBuildingCategory(buildingType),
        hasElevator,
        builtYearMonth,
        totalPriceWan: Math.round((totalNtd / 10_000) * 100) / 100,
        unitPriceWan: Math.round((pricePerPing / 10_000) * 100) / 100,
        areaPing,
        layout: idxRoom !== -1 && idxHall !== -1 && idxBath !== -1
          ? parseBuildingLayout(row[idxRoom] ?? '', row[idxHall] ?? '', row[idxBath] ?? '')
          : null,
        ageYears: builtYearMonth ? computeAgeYears(builtYearMonth, isoDate) : null,
        hasParking,
        parkingType: parkType,
        special: isSpecialTransaction(note),
        tags: extractTransactionInfoTags(note),
      };

      let group = buildingsByKey.get(hit.matchKey);
      if (!group) {
        group = {
          matchKey: hit.matchKey,
          address: hit.coord.canonicalAddress,
          district: effectiveDistrict,
          lng: hit.coord.lng,
          lat: hit.coord.lat,
          transactions: [],
          hasManagementOrg: null as boolean | null,
          places: hit.coord.places,
        };
        buildingsByKey.set(hit.matchKey, group);
      }
      // 管理組織彙總：任一筆「有」即 true；未見「有」但見「無」為 false；皆缺為 null
      if (txHasMgmtOrg === true) group.hasManagementOrg = true;
      else if (txHasMgmtOrg === false && group.hasManagementOrg !== true) group.hasManagementOrg = false;
      group.transactions.push(tx);
    }
  }

  // 分組輸出至各行政區 GeoJSON
  const featuresByDistrict = new Map<string, BuildingPointFeature[]>();
  for (const d of districtList) featuresByDistrict.set(d, []);

  let maxTransactionsPerBuilding = 0;
  for (const group of buildingsByKey.values()) {
    // 依交易日由新到舊排序（同日依單價與總價穩定排序，不用交易編號）
    group.transactions.sort((a, b) =>
      b.date.localeCompare(a.date) ||
      b.unitPriceWan - a.unitPriceWan ||
      b.totalPriceWan - a.totalPriceWan ||
      a.floor.localeCompare(b.floor, 'zh-Hant'),
    );

    const nonSpecial = group.transactions.filter((t) => !t.special);
    const latestNonSpecial = nonSpecial[0] ?? null;
    const avgUnitPriceWan = nonSpecial.length > 0
      ? Math.round((nonSpecial.reduce((s, t) => s + t.unitPriceWan, 0) / nonSpecial.length) * 100) / 100
      : null;

    if (group.transactions.length > maxTransactionsPerBuilding) {
      maxTransactionsPerBuilding = group.transactions.length;
    }

    const newestTx = group.transactions[0];
    const bldgType = newestTx.buildingType;
    const bldgCategory = newestTx.buildingCategory;
    const bldgTotalFloors = group.transactions.find((t) => t.totalFloors !== null)?.totalFloors ?? null;
    const bldgHasElevator = group.transactions.find((t) => t.hasElevator !== null)?.hasElevator ?? null;
    const bldgBuiltYM = group.transactions.find((t) => t.builtYearMonth !== null)?.builtYearMonth ?? null;
    const bldgAgeYears = bldgBuiltYM ? computeAgeYears(bldgBuiltYM, newestTx.date) : null;
    const bldgAgeTier = classifyAgeTier(bldgAgeYears);

    const id = createHash('sha256').update(group.matchKey).digest('hex').slice(0, 16);
    const committeeName = options.committees?.get(buildingKey(group.address));
    const feature: BuildingPointFeature = {
      type: 'Feature',
      properties: {
        id,
        address: group.address,
        district: group.district,
        count: group.transactions.length,
        nonSpecialCount: nonSpecial.length,
        avgUnitPriceWan,
        buildingType: bldgType,
        buildingCategory: bldgCategory,
        totalFloors: bldgTotalFloors,
        hasElevator: bldgHasElevator,
        hasManagementOrg: group.hasManagementOrg,
        builtYearMonth: bldgBuiltYM,
        ageYears: bldgAgeYears,
        ageTier: bldgAgeTier,
        latest: latestNonSpecial
          ? {
            date: latestNonSpecial.date,
            unitPriceWan: latestNonSpecial.unitPriceWan,
            totalPriceWan: latestNonSpecial.totalPriceWan,
          }
          : null,
        latestAny: {
          date: newestTx.date,
          unitPriceWan: newestTx.unitPriceWan,
          totalPriceWan: newestTx.totalPriceWan,
          special: newestTx.special,
        },
        transactions: group.transactions,
        ...(options.schools && {
          schools: resolveBuildingSchools(options.schools.rules, group.district, group.places, options.schools.year),
        }),
        ...(committeeName && { committeeName }),
      },
      geometry: {
        type: 'Point',
        coordinates: [group.lng, group.lat],
      },
    };
    featuresByDistrict.get(group.district)!.push(feature);
  }

  const districtFiles = new Map<string, BuildingPointsDistrictGeoJson>();
  const indexDistricts: BuildingPointsIndexFile['districts'] = [];

  for (const district of districtList) {
    const slug = slugMap[district];
    const features = featuresByDistrict.get(district)!;
    features.sort((a, b) => b.properties.count - a.properties.count || a.properties.address.localeCompare(b.properties.address, 'zh-Hant'));

    const txCount = features.reduce((sum, f) => sum + f.properties.count, 0);
    const bbox = computePointsBbox(features);
    byDistrict[district].buildings = features.length;
    byDistrict[district].hitRatePct = byDistrict[district].parseable > 0
      ? Math.round((byDistrict[district].matched / byDistrict[district].parseable) * 10_000) / 100
      : 0;

    districtFiles.set(slug, {
      type: 'FeatureCollection',
      metadata: {
        district,
        slug,
        period: periodLabel,
        buildingCount: features.length,
        transactionCount: txCount,
        bbox,
      },
      features,
    });

    indexDistricts.push({
      district,
      slug,
      dataUrl: `/data/${releaseId}/${urlSubdir}/${slug}.geojson`,
      buildingCount: features.length,
      transactionCount: txCount,
      bbox,
    });
  }

  if (options.mergedDistrict) {
    const labelStats = byDistrict[options.mergedDistrict.label];
    if (labelStats && labelStats.parseable > 0) {
      labelStats.hitRatePct = Math.round((labelStats.matched / labelStats.parseable) * 10_000) / 100;
    }
  }

  const indexFile: BuildingPointsIndexFile = {
    version: '1',
    period: periodLabel,
    totalBuildings: buildingsByKey.size,
    totalTransactions: matchedRows,
    maxTransactionsPerBuilding,
    specialKeywords: SPECIAL_TRANSACTION_KEYWORDS,
    districts: indexDistricts,
  };

  const topUnmatchedPatterns = [...unmatchedCounter.entries()]
    .map(([pattern, info]) => ({ pattern, reason: info.reason, count: info.count }))
    .sort((a, b) => b.count - a.count)
    .slice(0, 20);

  const stats: BuildPricePointsStats = {
    period: periodLabel,
    totalRows,
    residentialRows,
    parseableRows,
    matchedRows,
    unmatchedParseableRows: parseableRows - matchedRows,
    unparseableRows,
    overallHitRateOverResidentialPct: residentialRows > 0 ? Math.round((matchedRows / residentialRows) * 10_000) / 100 : 0,
    overallHitRateOverParseablePct: parseableRows > 0 ? Math.round((matchedRows / parseableRows) * 10_000) / 100 : 0,
    totalBuildings: buildingsByKey.size,
    maxTransactionsPerBuilding,
    byDistrict,
    topUnmatchedPatterns,
  };

  return { districtFiles, indexFile, stats };
}

/** 讀取本機近 4 季實價與門牌檔，輸出各區分檔與 index.json 至 local-only/price-points/（預設臺北市）。 */
export async function generateLocalPricePoints(options: {
  moiBaseDir: string;
  addressCsvPath: string;
  outputDir: string;
  releaseId: string;
  urlSubdir?: string;
  csvFilename?: string;
  lookupOptions?: AddressLookupOptions;
  districts?: readonly string[];
  slugMap?: Readonly<Record<string, string>>;
  cityName?: string;
  /** 18703 資料集目錄結構為 <season>/extracted/<file>，與臺北 raw 的 <season>/<file> 不同。 */
  seasonSubdir?: string;
  /** 實價不分區城市（新竹市）的合併標籤查表設定，見 buildDistrictBuildingPoints。 */
  mergedDistrict?: { label: string; candidates: readonly string[] };
  schools?: { rules: readonly SchoolRule[]; year: number };
  committees?: ReadonlyMap<string, string>;
}) {
  const { exactMap } = await loadTaipeiAddressLookup(options.addressCsvPath, options.lookupOptions);
  const csvFilename = options.csvFilename ?? 'a_lvr_land_a.csv';
  const seasonSubdir = options.seasonSubdir ?? '';
  const csvList = await Promise.all(
    DEFAULT_CURRENT_WINDOW.seasons.map((s) => readFile(path.join(options.moiBaseDir, s, seasonSubdir, csvFilename), 'utf8')),
  );
  const built = buildDistrictBuildingPoints({
    csvList,
    exactMap,
    startDate: DEFAULT_CURRENT_WINDOW.startDate,
    endDate: DEFAULT_CURRENT_WINDOW.endDate,
    periodLabel: DEFAULT_CURRENT_WINDOW.label,
    releaseId: options.releaseId,
    urlSubdir: options.urlSubdir,
    districts: options.districts,
    slugMap: options.slugMap,
    cityName: options.cityName,
    mergedDistrict: options.mergedDistrict,
    schools: options.schools,
    committees: options.committees,
  });

  await mkdir(options.outputDir, { recursive: true });
  let totalBytes = 0;
  for (const [slug, geojson] of built.districtFiles.entries()) {
    const serialized = JSON.stringify(geojson);
    totalBytes += Buffer.byteLength(serialized, 'utf8');
    await writeFile(path.join(options.outputDir, `${slug}.geojson`), serialized, 'utf8');
  }
  const indexSerialized = JSON.stringify(built.indexFile, null, 2);
  totalBytes += Buffer.byteLength(indexSerialized, 'utf8');
  await writeFile(path.join(options.outputDir, 'index.json'), `${indexSerialized}\n`, 'utf8');

  return {
    outputDir: options.outputDir,
    totalBytes,
    indexFile: built.indexFile,
    stats: built.stats,
  };
}

async function main() {
  const releaseRaw = JSON.parse(await readFile(path.resolve('release.json'), 'utf8')) as { releaseId?: string | null };
  const releaseId = releaseRaw.releaseId ?? 'taipei-20261206';
  const moiBaseDir = path.resolve(process.argv[2] ?? 'data/raw/price/moi');
  const addressCsvPath = path.resolve(process.argv[3] ?? 'data/raw/address/155472/address-155472.csv');
  const outputDir = path.resolve(process.argv[4] ?? `data/cache/price-points-preview`);

  const result = await generateLocalPricePoints({ moiBaseDir, addressCsvPath, outputDir, releaseId });
  console.log(JSON.stringify({ ok: true, totalBytes: result.totalBytes, stats: result.stats }, null, 2));
}

if (process.argv[1] && import.meta.url === pathToFileURL(path.resolve(process.argv[1])).href) {
  await main();
}

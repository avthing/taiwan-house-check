// 管理委員會名稱（#73）：讀三市的公寓大廈管理組織報備清冊，以門牌完全相符對到逐棟點位。
// 只做寫法統一（全半形、台／臺、段、里鄰、樓層）與展開清冊明列的門牌；
// 不忽略弄、不找鄰近門牌、不展開「至／~」區間、不模糊比對。清冊地址只在記憶體中使用。
import { existsSync } from 'node:fs';
import { readFile } from 'node:fs/promises';
import path from 'node:path';
import { normalizeSectionDigits, stripLiLinPrefix, toHalfWidth } from '../src/addressNormalize.ts';
import { parseCsvRecords } from './aggregate-district-prices.ts';
import type { ManifestSource } from './city-manifest-layers.ts';

export type RegistryRow = { district: string; name: string; address: string };

type CityRegistry = {
  files: readonly string[];
  /** 欄位標題：行政區（新竹市是代碼，不使用）、名稱、地址。 */
  columns: { district?: string; name: string; address: string };
  source: ManifestSource;
};

const RAW_DIR = 'data/raw/committee';

function source(sourceName: string, datasetId: number, sourceUpdatedAt: string): ManifestSource {
  return {
    sourceName: `${sourceName}（資料集 ${datasetId}）`,
    sourceUrl: `https://data.gov.tw/dataset/${datasetId}`,
    licenseId: 'OGDL-Taiwan-1.0',
    licenseUrl: 'https://data.gov.tw/license',
    sourceUpdatedAt,
    sourceVersion: '20261223',
  };
}

export const COMMITTEE_REGISTRIES: Readonly<Record<string, CityRegistry>> = {
  taipei: {
    files: ['taipei.csv'],
    columns: { district: '行政區', name: '管委會名稱', address: '管委會設置地址' },
    source: source('臺北市政府 臺北市公寓大廈組織報備查詢', 132391, '2026-10-05'),
  },
  newtaipei: {
    files: ['newtaipei.csv'],
    columns: { district: 'town', name: 'organization', address: 'address' },
    source: source('新北市政府 公寓大廈管理組織報備清冊', 139727, '2026-12-07'),
  },
  hsinchucity: {
    files: ['hsinchucity-east.csv', 'hsinchucity-north.csv', 'hsinchucity-xiangshan.csv'],
    columns: { name: '公寓大廈名稱', address: '建築地址' },
    source: source('新竹市政府 新竹市公寓大廈管理組織報備清冊', 87886, '2026-04-01'),
  },
};

const NEWTAIPEI_BASES = '板橋|三重|中和|永和|新莊|新店|樹林|鶯歌|三峽|淡水|汐止|瑞芳|土城|蘆洲|五股|泰山|林口|深坑|石碇|坪林|三芝|石門|八里|平溪|雙溪|貢寮|金山|萬里|烏來';
/** 開頭的行政區。新北升格前的「板橋市／八里鄉」視為同名的區；臺北、新竹市只有「區」。 */
const DISTRICT_PREFIX = new RegExp(
  `^(?:(${NEWTAIPEI_BASES})[區市鄉鎮]|(中山|中正|信義|內湖|北投|南港|士林|大同|大安|文山|松山|萬華|東|北|香山)區)`,
);

function districtKey(district: string): string {
  const match = DISTRICT_PREFIX.exec(district);
  return match ? `${match[1] ?? match[2]}區` : '';
}

/** 看不見的控制字元（清冊實例：名稱前的 0x7F）。 */
const INVISIBLE = /[\u0000-\u001F\u007F-\u009F\u200B-\u200F\u2028-\u202E\uFEFF]/g;

const NUM = '[\\d一二三四五六七八九十]+';
const FLOOR_PATTERNS = [
  // 開頭不可接在「之」後：「12號之1,地下一層」的 1 是門牌子號，不是樓層清單
  new RegExp(`(?<![之\\d一二三四五六七八九十])(?:地下|B)?${NUM}(?:[、,.~〜至-](?:地下|B)?${NUM})*(?:樓|層|F)(?:之${NUM})*`, 'g'),
  new RegExp(`地下室?(?:${NUM}(?:樓|層)?)?`, 'g'),
  /B\d+號?/g,
];

/** 兩邊（清冊、逐棟點位）共用的寫法統一。 */
function unify(raw: string): string {
  let s = toHalfWidth(raw).replace(INVISIBLE, '').replace(/\s+/g, '').replace(/台/g, '臺');
  // 括號內是備註、管理室或郵寄地址，一律不取
  while (/\([^()]*\)/.test(s)) s = s.replace(/\([^()]*\)/g, '');
  for (const pattern of FLOOR_PATTERNS) s = s.replace(pattern, '');
  return normalizeSectionDigits(s)
    .replace(/([一二三四五六七八九])巷/g, (_, d: string) => `${'一二三四五六七八九'.indexOf(d) + 1}巷`)
    // 臺北清冊匯出的空欄位殘字：「三段巷弄88號」「3號號」
    .replace(/(?<=[路街道段])巷/g, '')
    .replace(/(?<=[路街道段巷])弄/g, '')
    .replace(/號{2,}/g, '號');
}

/** 路名（可含段與命名巷）、巷、弄、號；號可省略（清單中由後面的「號」補上）。 */
const SEGMENT = /^(?<road>(?:\D|\d+段)*?)(?<lane>\d+巷)?(?<alley>\d+弄)?(?:(?<main>\d+)(?:(?<joiner>[之-])(?<sub>\d+))?(?<hao>號)?(?:之(?<tail>\d+))?號?)?$/;

type Context = { district: string; road: string; lane: string; alley: string };

/** 把一段清冊地址展開成明列的門牌鍵（區|路|巷|弄|號）；看不懂的部分略過，不猜。 */
export function addressKeys(rawAddress: string, rowDistrict = ''): string[] {
  // 整編過的門牌新舊並列，舊號可能已配給別棟
  if (rawAddress.includes('整編')) return [];
  const segments = unify(rawAddress)
    .split(/[、,.;/&]|(?<=[\d號等])(?:及|與|和|暨)/)
    .filter(Boolean);
  const keys = new Set<string>();
  let context: Context | null = null;
  // 沒寫「號」的門牌（「6、8、10號」的 6、8），等到清單以號結尾才採用
  let pending: string[] = [];
  // 同一組清單裡出現過之號的主號，以及寫成獨立主號的數字
  let subOf: number | null = null;
  const plain = new Set<number>();

  for (let segment of segments) {
    // 「平等街」的「等」是路名，只有接在門牌後面的「等」才截掉
    segment = segment.replace(/(?<=[\d號弄巷])等.*$/, '').replace(/^\d{3,6}(?=臺|新)/, '')
      .replace(/^(?:新北市|臺北縣|臺北市|新竹市)/, '');
    const prefix = DISTRICT_PREFIX.exec(segment);
    let district: string = context?.district ?? districtKey(rowDistrict);
    if (prefix) {
      district = districtKey(prefix[0]);
      segment = segment.slice(prefix[0].length);
    }
    segment = stripLiLinPrefix(segment.replace(/^\p{Script=Han}{1,4}里[\d一二三四五六七八九十]+鄰/u, ''));
    if (!segment) continue;

    // 區間不展開，只留下前面的路巷弄給後續門牌沿用
    const range = /\d+(?:[之-]\d+)?號?[~〜至].*$/.exec(segment);
    if (range) segment = segment.slice(0, range.index);
    const groups = SEGMENT.exec(segment)?.groups;
    // 「2、4至6弄8、10號」：區間跨了巷弄，前後的號屬於哪一條分不出來
    if (!groups || (range && /[巷弄]/.test(range[0]))) {
      context = null;
      pending = [];
      continue;
    }
    const { road, lane = '', alley = '', main, joiner, sub, hao, tail } = groups;
    if (road) context = { district, road, lane, alley };
    else if (context && (lane || alley)) context = { district, road: context.road, lane: lane || context.lane, alley };
    if (road || lane || alley) {
      pending = [];
      subOf = null;
      plain.clear();
    }
    const hasSub = Boolean(sub ?? tail);
    // 「332-1.2號」的 2 多半是 332 之 2。之號後面的數字，只有比主號大、
    // 且主號本身也單獨列過（「96,96之1,98號」）才當成獨立門牌；否則整列不採用
    if (main && !hasSub && subOf !== null && !(Number(main) > subOf && plain.has(subOf))) return [];
    if (main && hasSub) subOf = Number(main);
    else if (main) plain.add(Number(main));
    if (range) {
      if (/[之-]\d/.test(range[0])) subOf = Number(/\d+/.exec(range[0])![0]);
      continue;
    }
    if (!context?.district || !main) {
      pending = [];
      continue;
    }
    // 「185-197號」是區間、「12-1號」是 12 之 1：後數較大時分不出來，不採用
    if (joiner === '-' && Number(sub) > Number(main)) continue;
    const suffix = sub ?? tail;
    const number = `${Number(main)}${suffix ? `之${Number(suffix)}` : ''}`;
    pending.push(`${context.district}|${context.road}|${context.lane}|${context.alley}|${number}`);
    if (hao) {
      for (const key of pending) keys.add(key);
      pending = [];
    }
  }
  return [...keys];
}

/** 逐棟點位的地址（臺北市大安區…號）轉成同一種門牌鍵。 */
export function buildingKey(address: string): string {
  return addressKeys(address)[0] ?? '';
}

/**
 * 可公開顯示的管委會名稱；不合格回空字串。只收「…管理委員會／管委會」結尾者：
 * 「管理負責人」的名稱常是個人姓名。名稱內含門牌的也不收。
 */
export function committeeDisplayName(raw: string): string {
  const name = raw.replace(INVISIBLE, '')
    .replace(/[(（][^()（）]*(?:補|報備|原|更名)[^()（）]*[)）]/g, '').replace(/\s+/g, '');
  return isPublicCommitteeName(name) ? name : '';
}

export function isPublicCommitteeName(name: unknown): boolean {
  return typeof name === 'string'
    && name.length <= 60
    && /(管理委員會|管委會)$/.test(name)
    && !new RegExp(INVISIBLE.source).test(name)
    && !/\p{Co}/u.test(name)
    && !/[\d０-９一二三四五六七八九十]+(?:之[\d０-９一二三四五六七八九十]+)?[號巷弄]|[\d０-９]{6,}|負責人|主任委員|先生|小姐|[?？\uFFFD]/.test(name);
}

/** 門牌鍵 → 名稱。同一門牌出現兩個以上不同組織時一律不收。 */
export function committeeLookup(rows: readonly RegistryRow[]): Map<string, string> {
  const byKey = new Map<string, Map<string, string>>();
  for (const { district, name, address } of rows) {
    const identity = toHalfWidth(committeeDisplayName(name) || name).replace(/\s+/g, '').replace(/台/g, '臺');
    if (!identity) continue;
    for (const key of addressKeys(address, district)) {
      const names = byKey.get(key) ?? new Map<string, string>();
      byKey.set(key, names.set(identity, committeeDisplayName(name)));
    }
  }
  const result = new Map<string, string>();
  for (const [key, names] of byKey) {
    const [name] = names.values();
    if (names.size === 1 && name) result.set(key, name);
  }
  return result;
}

/** 讀某市的清冊。沒有清冊的城市、或原始檔全缺回 undefined；只缺一部分會丟錯。 */
export async function loadCommittees(cityId: string, rawDir = RAW_DIR): Promise<Map<string, string> | undefined> {
  const registry = COMMITTEE_REGISTRIES[cityId];
  if (!registry) return undefined;
  const files = registry.files.map((file) => path.resolve(rawDir, file));
  if (!files.some((file) => existsSync(file))) return undefined;

  const rows: RegistryRow[] = [];
  for (const file of files) {
    const [header, ...records] = parseCsvRecords((await readFile(file, 'utf8')).replace(/^\uFEFF/, ''));
    const column = (title: string) => {
      const index = header.indexOf(title);
      if (index === -1) throw new Error(`${file} 缺少欄位 ${title}`);
      return index;
    };
    const { district, name, address } = registry.columns;
    const districtAt = district ? column(district) : -1;
    const nameAt = column(name);
    const addressAt = column(address);
    for (const record of records) {
      if (!record[addressAt]) continue;
      rows.push({ district: record[districtAt] ?? '', name: record[nameAt] ?? '', address: record[addressAt] });
    }
  }
  return committeeLookup(rows);
}

/** price-points 圖層要多掛的來源；沒有清冊就不加。 */
export function committeeSources(cityId: string, committees: unknown): ManifestSource[] {
  return committees ? [COMMITTEE_REGISTRIES[cityId].source] : [];
}

// 新竹縣學區（#65）：115 學年度公告 PDF，先用 hsinchucounty-extract.py 轉成 CSV。
import { existsSync } from 'node:fs';
import { readFile } from 'node:fs/promises';
import path from 'node:path';
import { parseCsvRecords } from '../aggregate-district-prices.ts';
import {
  HSINCHU_COUNTY_ADDRESS_HEADER_NAMES,
  HSINCHU_COUNTY_BBOX,
  HSINCHU_COUNTY_DISTRICT_CODE_MAP,
} from '../build-address-index.ts';
import { WHOLE_DISTRICT } from '../school-districts.ts';
import type { SchoolKind, SchoolLevel, SchoolRule } from '../../src/schoolDistrictTypes.ts';
import type { SchoolCounty } from './types.ts';

type Ranges = Array<[number, number]>;

/** 公告的分部、分校只寫簡稱，補上本校名稱。 */
const BRANCHES: Record<string, string> = {
  莒光分部: '寶山國中莒光分部',
  山湖分校: '寶山國小山湖分校',
  竹林分校: '花園國小竹林分校',
  義興分校: '嘉興國小義興分校',
  田埔分校: '秀巒國小田埔分校',
};

/** 列在他鄉鎮學校底下、公告卻沒寫鄉鎮的村。換年度時要重新檢查。 */
const OTHER_TOWN: Record<string, string> = { 南昌村: '橫山鄉' };

/**
 * 門牌檔（Big5）的缺字寫法一律明列：舘另有以造字區 U+E397 存的、磜有一筆是全形問號。
 * 半形問號也要列，否則「上?里」同時像上舘里與上坪里，「?林里」又會撞到別名本身。
 */
const DOORPLATE_ALIASES: Record<string, string[]> = {
  '竹東鎮|鷄林里': ['?林里'],
  '竹東鎮|上舘里': ['上?里', '上\uE397里'],
  '北埔鄉|水磜村': ['水?村', '水？村'],
};

/** 「1-14、16鄰」這類純鄰號清單；看不懂回 undefined。 */
function parseLins(text: string): Ranges | undefined {
  const parts = text.replace(/鄰/g, '').split('、');
  const ranges = parts.map((p) => /^(\d+)(?:-(\d+))?$/.exec(p));
  if (ranges.some((m) => !m)) return undefined;
  return ranges.map((m) => [Number(m![1]), Number(m![2] ?? m![1])]);
}

function complement(excluded: Ranges): Ranges {
  const out: Ranges = [];
  let next = 1;
  for (const [from, to] of [...excluded].sort((a, b) => a[0] - b[0])) {
    if (from > next) out.push([next, from - 1]);
    next = Math.max(next, to + 1);
  }
  out.push([next, 999]);
  return out;
}

type Spec = { lins: Ranges | null; kind: SchoolKind; needsConfirm: boolean };

/**
 * 「村里」後面的文字 → 規則。看不懂就丟錯，不默默略過。
 * 門牌號、道路、單雙號分界一律需確認。
 */
function parseSpec(raw: string): Spec[] | undefined {
  const rest = raw.replace(/。/g, '');
  const sure = (lins: Ranges | null, kind: SchoolKind = 'basic'): Spec => ({ lins, kind, needsConfirm: false });
  const unsure = (lins: Ranges | null, kind: SchoolKind = 'basic'): Spec => ({ lins, kind, needsConfirm: true });
  if (rest === '' || rest === '(全里)') return [sure(null)];

  // 道路分界：「仁勢村（民權街…民族街雙號以東）」
  if (/^\([^()]*(?:街|路)[^()]*\)$/.test(rest) && /[單雙]號/.test(rest)) return [unsure(null)];
  // 「1鄰部份區域【…部分門牌為共同學區】」
  const partial = /^(\d+)鄰部份區域【.*共同學區】$/.exec(rest);
  if (partial) return [unsure([[Number(partial[1]), Number(partial[1])]], 'shared')];
  // 「【其中6-8鄰為…共同學區】」：前面是本校範圍，其中幾鄰另為共同學區。
  const among = /^(.*?)【其中(?:第)?([\d\-、鄰]+?)[為，]?(?:調整)?為?[^【】\d]*共同學區】$/.exec(rest);
  if (among) {
    const base = parseSpec(among[1]!);
    const lins = parseLins(among[2]!);
    return base && lins && [...base, sure(lins, 'shared')];
  }
  const shared = /^(.*?)【(?:調整為)?[^【】\d]*共同學區】$/.exec(rest);
  if (shared) return parseSpec(shared[1]!)?.map((s) => ({ ...s, kind: 'shared' as const }));

  // 「(2鄰屬某某國中)」：全村扣掉列出的鄰；只扣部分門牌的鄰需確認。
  const except = /^\((.+?)屬[^()\d]+\)$/.exec(rest);
  const list = except ? except[1]! : rest;
  const whole: string[] = [];
  const byHouse: Ranges = [];
  for (const item of list.replace(/(\d+)鄰-(\d+)鄰/g, '$1-$2鄰').split('、')) {
    const house = /^(\d+)鄰新[庄莊]子[\d\-]+號$/.exec(item);
    if (house) byHouse.push([Number(house[1]), Number(house[1])]);
    else whole.push(item);
  }
  const lins = parseLins(whole.join('、'));
  if (!lins) return undefined;
  return [
    sure(except ? complement([...lins, ...byHouse]) : lins),
    ...(byHouse.length ? [unsure(byHouse)] : []),
  ];
}

/** hsinchucounty-115.csv（extract.py 的輸出）→ 學區規則。 */
export function parseHsinchuCountySchools(csv: string): SchoolRule[] {
  const [, ...rows] = parseCsvRecords(csv);
  const rules: SchoolRule[] = [];
  for (const [level = '', town = '', rawSchool = '', rawArea = ''] of rows) {
    // 學校名稱後的括號是總量管制、停招、校部等附註。
    const bare = rawSchool.normalize('NFKC').replace(/\([^()]*\)/g, '');
    const school = BRANCHES[bare] ?? bare;
    const area = rawArea
      .normalize('NFKC')
      .replace(/★.*$/, '') // 大學區（全縣可申請）說明：不改變原劃定的村里
      .replace(/桃園市楊梅區上湖里[^。]*。/g, ''); // 他縣市的里，不在本站新竹縣資料內
    const add = (district: string, village: string, spec: Spec) => {
      for (const name of [village, ...(DOORPLATE_ALIASES[`${district}|${village}`] ?? [])]) {
        rules.push({ level: level as SchoolLevel, school, district, village: name, ...spec });
      }
    };

    if (/^[一-龥]{2}[鄉鎮市]各村。?$/.test(area)) {
      add(town, WHOLE_DISTRICT, { lins: null, kind: 'basic', needsConfirm: false });
      continue;
    }
    // 括號外出現的「（某某鄉鎮）某某村里」是一段的開頭。
    const starts: Array<{ at: number; end: number; town: string; village: string }> = [];
    let depth = 0;
    for (let i = 0; i < area.length; i += 1) {
      if ('(【'.includes(area[i]!)) depth += 1;
      else if (')】'.includes(area[i]!)) depth -= 1;
      else if (depth === 0) {
        const m = /^([一-龥]{2}[鄉鎮市](?=[一-龥]{2}[村里]))?([一-龥]{2}[村里])/.exec(area.slice(i));
        if (!m) continue;
        starts.push({ at: i, end: i + m[0].length, town: m[1] ?? OTHER_TOWN[m[2]!] ?? town, village: m[2]! });
        i += m[0].length - 1;
      }
    }
    if (area && starts[0]?.at !== 0) throw new Error(`新竹縣學區表無法解析：${school}「${area}」`);
    starts.forEach(({ end, town: district, village }, i) => {
      const rest = area.slice(end, starts[i + 1]?.at);
      const specs = parseSpec(rest);
      if (!specs) throw new Error(`新竹縣學區表無法解析：${school} ${village}「${rest}」`);
      for (const spec of specs) add(district, village, spec);
    });
  }
  return rules;
}

export const county: SchoolCounty = {
  cityId: 'hsinchucounty',
  name: '新竹縣',
  group: 'hsinchucounty',
  doorplate: 'data-incoming/hsinchu-county/address/hsinchu-county-doorplate.csv',
  lookup: {
    districtCodeMap: HSINCHU_COUNTY_DISTRICT_CODE_MAP,
    bbox: HSINCHU_COUNTY_BBOX,
    cityName: '新竹縣',
    headerNames: HSINCHU_COUNTY_ADDRESS_HEADER_NAMES,
    encoding: 'big5',
    markerEncoding: 'hsinchu-county',
  },
  sources: [{
    sourceName: '新竹縣政府 115 學年度各鄉鎮（市）國民中小學學區劃分表（府授教國字第 1150651170C 號，學校網站轉載）',
    sourceUrl: 'https://serc.hcc.edu.tw/var/file/145/1145/img/796686478.pdf',
    // 政府公告不是開放授權資料集：依著作權法第 9 條不得為著作權標的。
    licenseId: '政府公告（著作權法第 9 條）',
    licenseUrl: 'https://law.moj.gov.tw/LawClass/LawSingle.aspx?pcode=J0070017&flno=9',
    sourceUpdatedAt: null,
    sourceVersion: '115 學年度',
  }],
  loadRules: async () => {
    const csv = path.resolve('data/raw/school/hsinchucounty/hsinchucounty-115.csv');
    if (!existsSync(csv)) return undefined;
    return parseHsinchuCountySchools(await readFile(csv, 'utf8'));
  },
};

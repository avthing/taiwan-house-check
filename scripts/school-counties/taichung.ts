// 臺中市學區（#65）：115 學年度公告 PDF → scripts/school-counties/taichung-extract.py → CSV → 本檔解析。
// 原則同 school-districts.ts：不猜。道路、門牌號、看不懂的文字一律 needsConfirm。
import { existsSync } from 'node:fs';
import { readFile } from 'node:fs/promises';
import path from 'node:path';
import { parseCsvRecords } from '../aggregate-district-prices.ts';
import {
  TAICHUNG_ADDRESS_HEADER_NAMES,
  TAICHUNG_BBOX,
  TAICHUNG_DISTRICT_CODE_MAP,
} from '../build-address-index.ts';
import { WHOLE_DISTRICT } from '../school-districts.ts';
import type { SchoolKind, SchoolLevel, SchoolRule } from '../../src/schoolDistrictTypes.ts';
import type { SchoolCounty } from './types.ts';

const DISTRICTS = Object.values(TAICHUNG_DISTRICT_CODE_MAP);
const DISTRICT_RE = new RegExp(`(${DISTRICTS.join('|')})-?`, 'g');

/** 公告用字 → 門牌資料用字（共用的異體字對照沒有收這幾個）。 */
const VILLAGE_ALIAS: Record<string, string> = {
  '西區|雙龍里': '双龍里',
  '烏日區|溪壩里': '溪埧里',
  '大安區|龜殼里': '龜(壳)里',
  '大安區|龜壳里': '龜(壳)里',
  '霧峰區|萬豊里': '萬豐里',
  '梧棲區|褔德里': '福德里',
  '東勢區|中科里': '中嵙里',
};

/** 列在他區欄位卻沒標行政區的里（「校名|里」），新學年度換檔時要重新檢查。 */
const MISSING_DISTRICT: Record<string, string> = {
  '四張犁國中|港尾里': '西屯區',
  '神圳國中|溪洲里': '神岡區',
};

/** 門牌資料把少數門牌的里名寫壞（多黏了鄰號），同一里要一起比對。 */
const DOORPLATE_TYPOS: Record<string, string> = { '后里區|廣福里': '廣福里010' };

type Entry = { district: string; village: string; groups: string[]; bare: string; kind: SchoolKind };
type Lins = SchoolRule['lins'];
type Piece = { lins: Lins; needsConfirm: boolean; kind?: SchoolKind };

function ranges(set: Set<number>): Array<[number, number]> {
  const out: Array<[number, number]> = [];
  for (const n of [...set].sort((a, b) => a - b)) {
    const last = out.at(-1);
    if (last && n === last[1] + 1) last[1] = n;
    else out.push([n, n]);
  }
  return out;
}

function complement(set: Set<number>): Set<number> {
  return new Set(Array.from({ length: 999 }, (_, i) => i + 1).filter((n) => !set.has(n)));
}

const SEPARATORS = /[※、,.。;:第及與和\-]/g;

/**
 * 讀「1-3、5鄰(道路)、第7鄰○○街以南」這類鄰號清單。
 * 鄰號後面還接著文字或 ※（原本的括號條件）者，只有部分門牌適用 → fuzzy。
 */
function parseLins(text: string): { sure: Set<number>; fuzzy: Set<number> } {
  const sure = new Set<number>();
  const fuzzy = new Set<number>();
  // 清單末尾沒寫「鄰」：「(1、25、26)」「(9-19鄰、27、28)」。
  // ※＝原本的括號條件；「5鄰(…)」移到數字後面，才標得到是哪一鄰。
  const body = text.replace(/(\d※?);?$/, '$1鄰').replace(/鄰※/g, '※鄰');
  const lists = [...body.matchAll(/(?:\d+(?:-\d+)?※?鄰?[、,.及與第]+)*\d+(?:-\d+)?※?鄰/g)];
  lists.forEach((list, index) => {
    const tail = body.slice(list.index + list[0].length, lists[index + 1]?.index ?? body.length);
    const conditioned = tail.replace(SEPARATORS, '') !== '';
    // 「19鄰及第20鄰建德街以北」：條件只套用到最後一個「鄰」之前的那一組。
    const segments = list[0].slice(0, -1).split('鄰');
    segments.forEach((segment, s) => {
      const items = [...segment.matchAll(/(\d+)(?:-(\d+))?(※?)/g)];
      for (const [, from, to, mark] of items) {
        const target = mark || (conditioned && s === segments.length - 1) ? fuzzy : sure;
        for (let n = Number(from); n <= Number(to ?? from); n += 1) target.add(n);
      }
    });
  });
  for (const n of fuzzy) sure.delete(n);
  return { sure, fuzzy };
}

/** 一個里的括號與裸鄰號 → 若干條（鄰號、是否需確認、學區類別）。 */
function pieces(entry: Entry): { district: string; kind: SchoolKind; list: Piece[] } {
  let { district, kind } = entry;
  const list: Piece[] = [];
  const sure = new Set<number>();
  const fuzzy = new Set<number>();
  let all = false;
  let allFuzzy = false;
  let unclear = false; // 有無法界定鄰號的條件：整筆需確認
  let noted = false; // 只出現在「某些鄰為共同學區」的註記裡

  const bare = entry.bare.replace(/鄰{2,}|林厝$/g, '');
  const groups = [...entry.groups];
  if (/\d/.test(bare)) groups.unshift(bare);
  else if (bare.replace(SEPARATORS, '').replace(/鄰/g, '')) unclear = true;

  for (const raw of groups) {
    // 「4鄰(自由學區)」：清單中個別鄰號的類別。
    let group = raw.replace(/(\d+)鄰\((共同|自由)學區\)/g, (_, lin: string, k: string) => {
      list.push({ lins: [[Number(lin), Number(lin)]], needsConfirm: false, kind: k === '共同' ? 'shared' : 'free' });
      return `${lin}鄰`;
    });
    while (/\([^()]*\)/.test(group)) group = group.replace(/\([^()]*\)/g, '※');
    group = group.replace(/^其中/, '');

    if (DISTRICTS.includes(group)) {
      district = group; // 「南勢里1-3鄰(和平區)」
    } else if (/^全[里部]?$/.test(group)) {
      all = true;
    } else if (/(共同|自由)之?學區|^為.*學區/.test(raw) || /(共同|自由)之?學區/.test(group)) {
      const noteKind: SchoolKind = /自由/.test(group) ? 'free' : 'shared';
      // 「12、13鄰為甲、乙國中共同學區」：為…之後是校名說明。
      const scope = group.replace(/[為與].*$|[^鄰※]*(共同|自由)之?學區.*$/, '');
      if (/\d/.test(scope)) {
        noted = true;
        const found = parseLins(scope);
        if (found.sure.size) list.push({ lins: ranges(found.sure), needsConfirm: false, kind: noteKind });
        if (found.fuzzy.size) list.push({ lins: ranges(found.fuzzy), needsConfirm: true, kind: noteKind });
      } else {
        kind = noteKind;
      }
    } else if (/此\d+鄰/.test(group)) {
      unclear = true;
    } else {
      const excluded = /除外$|^除/.test(group);
      const found = parseLins(group.replace(/除外$/, ''));
      if (excluded) {
        if (found.sure.size || found.fuzzy.size) {
          for (const n of complement(new Set([...found.sure, ...found.fuzzy]))) sure.add(n);
          for (const n of found.fuzzy) fuzzy.add(n);
          all = false;
        } else unclear = true;
      } else if (found.sure.size || found.fuzzy.size) {
        for (const n of found.sure) sure.add(n);
        for (const n of found.fuzzy) fuzzy.add(n);
      } else if (all || sure.size || fuzzy.size) {
        unclear = true; // 「(國光路以西)」修飾整筆
      } else {
        allFuzzy = true; // 「(中山路以東)」
      }
    }
  }

  for (const n of fuzzy) sure.delete(n);
  if (allFuzzy) list.push({ lins: null, needsConfirm: true });
  if (all) list.push({ lins: null, needsConfirm: unclear });
  if (sure.size) list.push({ lins: ranges(sure), needsConfirm: unclear });
  if (fuzzy.size) list.push({ lins: ranges(fuzzy), needsConfirm: true });
  if (!all && !allFuzzy && !sure.size && !fuzzy.size && !noted) list.push({ lins: null, needsConfirm: unclear });
  return { district, kind, list };
}

/** 在最外層把文字切成括號內外。漏寫右括號時，在下一個「某某里(」之前補上。 */
function splitGroups(text: string): Array<{ group: boolean; text: string }> {
  let source = text;
  for (;;) {
    const open: number[] = [];
    for (let i = 0; i < source.length; i += 1) {
      if (source[i] === '(') open.push(i);
      else if (source[i] === ')') open.pop();
    }
    if (!open.length) break;
    const rest = source.slice(open[0]! + 1);
    const next = rest.search(/[一-龥]{2}里\((?:全|\d|第)/);
    const at = next < 0 ? source.length : open[0]! + 1 + next;
    source = `${source.slice(0, at)})${source.slice(at)}`;
  }
  const out = [{ group: false, text: '' }];
  let depth = 0;
  for (const ch of source) {
    if (ch === '(' && depth++ === 0) out.push({ group: true, text: '' });
    else if (ch === ')' && depth > 0 && --depth === 0) out.push({ group: false, text: '' });
    else if (ch !== ')' || depth > 0) out.at(-1)!.text += ch;
  }
  return out.filter((p) => p.text);
}

/** 解析一個儲存格（某校在某行政區的里鄰清單）。 */
function parseCell(cell: string, rowDistrict: string): Entry[] {
  const text = cell
    .normalize('NFKC')
    .replace(/\s+/g, '')
    .replace(/【/g, '(')
    .replace(/】/g, ')')
    .replace(/[─—–~〜]/g, '-')
    .replace(/(\d)至(?=\d)/g, '$1-')
    .replace(/(\d)鄰-(\d)/g, '$1-$2')
    .replace(/※\([^()]*\)|\(學區[^()]*\)|\(頭汴11、12鄰可選[^()]*\)/g, '')
    .replace(/備註:/g, '。')
    .replace(/\d、(?=[一-龥]{2}里)/g, '')
    .replace(/南投縣.*$/, '')
    .replace(/包括:?|其中(?=[一-龥]{2}里)|12個里|[及與](?=[一-龥]{2}里)/g, '、');

  const entries: Entry[] = [];
  let district = rowDistrict;
  let current: Entry | undefined;
  let previous: Entry | undefined;
  for (const part of splitGroups(text)) {
    if (part.group) {
      // 沒括號的清單中「10鄰(鎮南路以西)、11鄰」：道路條件只屬於前一個鄰。
      if (current && /鄰$/.test(current.bare) && /^\D*以[東西南北]$/.test(part.text)) {
        current.bare += '※';
        continue;
      }
      current?.groups.push(part.text);
      // 「林厝里(第2鄰)、福林里第19鄰…【與某校共同學區】」：裸鄰號的里與前一里同一個註記。
      if (previous && current && /^第?\d/.test(current.bare) && /^[^\d]*共同學區$/.test(part.text)) {
        previous.groups.push(part.text);
      }
      continue;
    }
    const tokens = part.text
      .replace(DISTRICT_RE, '\u0001$1\u0001')
      .replace(/(?:列?為[^里\u0001]*?)?(共同|自由)之?學區/g, (_, k: string) => `\u0002${k}\u0002`)
      .split(/(\u0001[^\u0001]+\u0001|\u0002[^\u0002]+\u0002|頭家東里|[一-龥]{2}里)/);
    for (const [index, token] of tokens.entries()) {
      if (index % 2 === 0) {
        if (current) current.bare += token;
      } else if (token.startsWith('\u0001')) {
        district = token.slice(1, -1);
        current = previous = undefined;
      } else if (token.startsWith('\u0002')) {
        const kind: SchoolKind = token.includes('自由') ? 'free' : 'shared';
        if (!current) continue;
        current.kind = kind;
      } else {
        previous = current;
        current = { district, village: token, groups: [], bare: '', kind: 'basic' };
        entries.push(current);
      }
    }
  }
  return entries;
}

export function parseTaichungSchoolCsv(csv: string, level: SchoolLevel): SchoolRule[] {
  const [header = [], ...rows] = parseCsvRecords(csv);
  const rules: SchoolRule[] = [];
  const add = (school: string, district: string, village: string, lins: Lins, kind: SchoolKind, needsConfirm = false) => {
    const name = VILLAGE_ALIAS[`${district}|${village}`] ?? village;
    const typo = DOORPLATE_TYPOS[`${district}|${name}`];
    for (const v of typo ? [name, typo] : [name]) {
      rules.push({ level, school, district, village: v, lins, kind, needsConfirm });
    }
  };

  for (const values of rows) {
    const row = Object.fromEntries(header.map((key, i) => [key, values[i] ?? '']));
    const school = (row.school ?? '').normalize('NFKC').replace(/\s+/g, '');
    const home = (row.district ?? '').normalize('NFKC').replace(/\s+/g, '');
    let text = (row.text ?? '').normalize('NFKC').replace(/\s+/g, '');
    if (!school || !home || !text) continue;
    // 備註欄：道路分界已反映在兩校重疊的鄰號上，只取「為某兩校共同學區」的句子。
    if (row.note) text = text.split(/[;。]/).filter((s) => s.includes('共同學區')).join('。');

    // ── 整句寫法，逐一對應（115 學年度；換年度要重新檢查）────────
    if (/大雅區及西屯區皆為共同學區/.test(text)) {
      for (const d of ['大雅區', '西屯區']) add(school, d, WHOLE_DISTRICT, null, 'shared');
      continue;
    }
    if (/除福興里及中和里龍安地區外/.test(text)) {
      add(school, '新社區', WHOLE_DISTRICT, null, 'basic');
      add(school, '新社區', '福興里', [], 'basic');
      add(school, '新社區', '中和里', null, 'basic', true);
      continue;
    }
    if (text === '【自由學區】') {
      add(school, home, WHOLE_DISTRICT, null, 'free', true);
      continue;
    }
    if (text.includes('頭汴11、12鄰可選頭汴、坪林國小就讀')) add(school, home, '頭汴里', [[11, 12]], 'free');

    for (const entry of parseCell(text, home)) {
      const { district, kind, list } = pieces(entry);
      for (const piece of list) {
        const real = MISSING_DISTRICT[`${school}|${entry.village}`] ?? district;
        add(school, real, entry.village, piece.lins, piece.kind ?? kind, piece.needsConfirm);
      }
    }
  }
  return rules;
}

const RAW = 'data/raw/school/taichung';

const announcement = (title: string, sourceUrl: string) => ({
  sourceName: `臺中市政府教育局公告 115 學年度${title}（政府公告，依著作權法第 9 條不得為著作權之標的）`,
  sourceUrl,
  licenseId: '政府公告（著作權法第 9 條）',
  licenseUrl: 'https://law.moj.gov.tw/LawClass/LawSingle.aspx?pcode=J0070017&flno=9',
  sourceUpdatedAt: null,
  sourceVersion: '115 學年度',
});

export const county: SchoolCounty | null = {
  cityId: 'taichung',
  name: '臺中市',
  group: 'taichung',
  doorplate: 'data-incoming/taichung/address/taichung-address-110-02.csv',
  lookup: {
    districtCodeMap: TAICHUNG_DISTRICT_CODE_MAP,
    bbox: TAICHUNG_BBOX,
    cityName: '臺中市',
    headerNames: TAICHUNG_ADDRESS_HEADER_NAMES,
  },
  sources: [
    announcement('國民小學學區表', 'https://tc.edu.tw/cms-file/699bb9e2bfbb033281097f8f.pdf'),
    announcement(
      '國民中學學區表',
      'https://www.east.taichung.gov.tw/media/1312171/%E6%9C%AC%E5%B8%82115%E5%AD%B8%E5%B9%B4%E5%BA%A6%E5%9C%8B%E6%B0%91%E4%B8%AD%E5%AD%B8%E5%AD%B8%E5%8D%80%E8%A1%A8.pdf',
    ),
  ],
  loadRules: async () => {
    const files = (['elementary', 'junior'] as const).map((level) => ({
      level, file: path.resolve(RAW, `${level}.csv`),
    }));
    if (!files.some(({ file }) => existsSync(file))) return undefined;
    const rules = await Promise.all(
      files.map(async ({ level, file }) => parseTaichungSchoolCsv(await readFile(file, 'utf8'), level)),
    );
    return rules.flat();
  },
};

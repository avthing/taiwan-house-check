/**
 * 高雄市（#65）：115 學年度國小、國中學區公告 PDF。開放資料沒有里鄰，不能用。
 * PDF 表格先由 kaohsiung-extract.py 抽成 CSV（school,district,text），判讀在這裡。
 * 原則：不猜。看不懂的文字直接丟錯，里鄰分不出來的條件標 needsConfirm。
 */
import { existsSync } from 'node:fs';
import { readFile } from 'node:fs/promises';
import path from 'node:path';
import { parseCsvRecords } from '../aggregate-district-prices.ts';
import { KAOHSIUNG_BBOX, KAOHSIUNG_DISTRICT_CODE_MAP } from '../build-address-index.ts';
import { WHOLE_DISTRICT } from '../school-districts.ts';
import type { SchoolKind, SchoolLevel, SchoolRule } from '../../src/schoolDistrictTypes.ts';
import type { SchoolCounty } from './types.ts';

type Lins = Array<[number, number]> | null;
/** gloss：以道路說明鄰的範圍；是否要確認，看同一鄰有沒有別的學校也認領。 */
type Rule = SchoolRule & { gloss?: boolean };

const LIN = String.raw`\d+鄰?(?:[-~至]\d+鄰?)?`;
const LINS = `${LIN}(?:[、及與和]${LIN})*`;
const OWN_LINS = new RegExp(`^(除|其中|另)?(${LINS})(除外)?(.*)$`);
const REST = /^其[餘他](?:各鄰)?(.+)$/;
/** 不是學區的附帶說明（員工子女、僑生）。 */
const NOT_A_PLACE = /子女|韓僑學生/;

function linRanges(text: string): Array<[number, number]> {
  return [...text.matchAll(/(\d+)鄰?(?:[-~至](\d+))?/g)].map((m) => [Number(m[1]), Number(m[2] ?? m[1])]);
}

function complement(excluded: ReadonlyArray<[number, number]>): Array<[number, number]> {
  const out: Array<[number, number]> = [];
  let next = 1;
  for (const [from, to] of [...excluded].sort((a, b) => a[0] - b[0])) {
    if (from > next) out.push([next, from - 1]);
    next = Math.max(next, to + 1);
  }
  out.push([next, 999]);
  return out;
}

/** 全形轉半形、接回換行。里名前的換行常是原表省略了頓號，補上。 */
function normalize(text: string): string {
  return text
    .normalize('NFKC')
    .replace(/([里鄰)】])[ \t]*\r?\n\s*(?=[一-龥]{1,5}?里)/g, '$1、')
    .replace(/\s+/g, '')
    .replace(/。+$/, '');
}

function schoolName(raw: string, level: SchoolLevel): string {
  let name = raw
    .normalize('NFKC')
    .replace(/\s+/g, '')
    .replace(/^國立/, '')
    .replace(/^.{2,4}區/, '')
    .replace(/國民中學/, '國中')
    .replace(/\(?國小部\)?$/, '')
    .replace(/為$/, '');
  if (level === 'elementary') {
    if (!/(國小|分校|中小)$/.test(name)) name += '國小'; // 「小港、港和國小」
    if (name === '翠屏國小') name = '翠屏國中小';
  } else if (name === '翠屏國中小') {
    name = '翠屏國中';
  }
  return name;
}

/** 依最外層的標點切開；括號內不切。 */
function split(text: string, separators: string): Array<{ sep: string; body: string }> {
  const out = [{ sep: '', body: '' }];
  let depth = 0;
  for (const ch of text) {
    if ('(【'.includes(ch)) depth += 1;
    if (')】'.includes(ch)) depth -= 1;
    if (depth === 0 && separators.includes(ch)) out.push({ sep: ch, body: '' });
    else out[out.length - 1]!.body += ch;
  }
  return out.filter((p) => p.body);
}

/**
 * 公告表的行政區欄和里不符（該里跟著同一所學校列在鄰區格子裡），鍵為「表上行政區|里」。
 * 逐筆對照門牌資料確認該里全市只有一個；新學年度換檔時要重新檢查。
 */
const MOVED: Record<string, string> = {
  '鳳山區|瑞平里': '前鎮區',
  '鳳山區|瑞南里': '前鎮區',
  '鳳山區|瑞祥里': '前鎮區',
  '鳳山區|瑞隆里': '前鎮區',
  '路竹區|湖內里': '湖內區',
  '永安區|本洲里': '岡山區',
  '梓官區|頂鹽里': '橋頭區',
  '小港區|明義里': '前鎮區',
};
/** 門牌資料漏掉「里」字的里名。 */
const DOORPLATE_ALIAS: Record<string, string> = { 達卡努瓦里: '達卡努瓦' };

type Row = { level: SchoolLevel; school: string; district: string; rules: Rule[] };

/** 解析一個里後面的條件（鄰號、自由學區、除外…）。 */
function addVillage(row: Row, village: string, condition: string, roadInName: boolean) {
  const { level, district } = row;
  let text = condition.replace(/\(原有[^()]*\)/g, '');
  // 社區、門牌路段這類條件里鄰分不出來；單純用道路說明鄰的範圍則之後再比對。
  const hard = /社區|路段/.test(text);
  let gloss = roadInName || /以[東西南北]|東側|正義[一二]路/.test(text);
  text = text
    .replace(/【位於[^】]*】/g, '')
    .replace(/\([^()]*(?:以[東西南北]|東側)[^()鄰]*\)/g, '')
    .replace(/正義[一二]路/g, '')
    .replace(/不包含公園南街及公園東街路段|公園南街及公園東街路段/g, '')
    .replace(/[一-龥]{2}社區/g, '')
    .replace(/\(路段\)/g, '')
    .replace(/\)(?=與)/g, ',')
    .replace(/[()【】]/g, ';')
    .replace(/[、,]*;[、,]*/g, ';');

  const add = (lins: Lins, school = row.school, kind: SchoolKind = 'basic') => {
    for (const name of [village, DOORPLATE_ALIAS[village]]) {
      if (!name) continue;
      row.rules.push({
        level, school, district: MOVED[`${district}|${village}`] ?? district, village: name, lins, kind,
        needsConfirm: hard,
        ...(gloss && { gloss }),
      });
    }
  };
  const addSchools = (lins: Lins, clause: string) => {
    const m = /^(?:鄰)?(?:為)?(與)?(.+?)(自由學區|學區)(外)?$/.exec(clause);
    if (!m) throw new Error(`${row.school}${village}：看不懂「${clause}」`);
    const [, withOwn, list, type] = m;
    const schools = list!.split(/[與、及]|(?<=國中部)和/).map((s) => schoolName(s, level));
    if (type === '學區') {
      if (schools.length !== 1) throw new Error(`${row.school}${village}：看不懂「${clause}」`);
      add(lins, schools[0]);
      return;
    }
    if (withOwn || schools.length === 1) schools.push(row.school);
    for (const school of new Set(schools)) add(lins, school, 'free');
  };

  let pending: Array<[number, number]> = [];
  let mentioned: Array<[number, number]> = [];
  let excludePending = false;
  let whole: string | undefined; // 「全里為X學區」的 X
  let used = false;
  const flush = () => {
    if (pending.length && !excludePending) add(pending);
    if (pending.length) used = true;
    pending = [];
  };
  for (const group of split(text, ';。')) {
    for (const { body } of split(group.body, ',')) {
      const all = /^全里(?:為(.+?)學區)?$/.exec(body);
      const own = OWN_LINS.exec(body);
      const rest = REST.exec(body);
      if (all) {
        whole = all[1] ? schoolName(all[1], level) : row.school;
        add(null, whole);
        used = true;
      } else if (own) {
        const [, lead, list, except, tail] = own;
        if (lead !== '其中') flush();
        const lins = linRanges(list!);
        mentioned.push(...lins);
        if (!tail || tail === '鄰') {
          pending = lins;
          excludePending = Boolean(except) || lead === '除';
          continue;
        }
        pending = [];
        addSchools(lins, tail);
        used = true;
        // 「全里為X學區,除18鄰為Y學區外」：18 鄰不屬於 X。
        if (lead === '除' && whole && /(?<!自由)學區外$/.test(tail)) {
          row.rules.find((r) => r.village === village && r.school === whole && r.lins === null)!.lins = complement(lins);
        }
      } else if (rest) {
        flush();
        addSchools(complement(mentioned), rest[1]!);
        used = true;
      } else if (/自由學區$/.test(body)) {
        // 「1-3鄰除外,與X自由學區」是其餘各鄰；「8、9鄰,與X自由學區」是那幾鄰；沒有鄰號＝全里。
        const lins = excludePending ? complement(pending) : pending.length ? pending : null;
        pending = [];
        excludePending = false;
        addSchools(lins, body);
        used = true;
      } else {
        throw new Error(`${row.school}${village}：看不懂「${body}」（原文 ${condition}）`);
      }
    }
    flush();
    excludePending = false;
  }
  if (!used) add(null);
}

/** 解析「里清單」；沒有里名開頭的片段併回前一個里。 */
function villageItems(row: Row, text: string): Array<{ village: string; condition: string; road: boolean }> {
  const items: Array<{ village: string; condition: string; road: boolean }> = [];
  for (const { sep, body } of split(text.replace(/崎漏區\(崎漏里\)/g, '崎漏里'), '、,。;')) {
    const last = items.at(-1);
    if (/^([\d(【與及]|其[餘他]|另|除)/.test(body) && last) {
      last.condition += sep + body;
      continue;
    }
    if (NOT_A_PLACE.test(body)) continue;
    // 「內厝路以北、水源路以南」：不知道在限定什麼，前一個里標需確認。
    if (/^[一-龥]{1,4}路以[東西南北]$/.test(body) && last) {
      if (!last.condition.endsWith('(路段)')) last.condition += '(路段)';
      continue;
    }
    const m = /^([一-龥]{1,6}?里)(?!里)(公園路以[南北])?(.*)$/.exec(body);
    if (!m) throw new Error(`${row.school}：看不懂「${body}」`);
    items.push({ village: m[1]!, condition: m[3]!, road: Boolean(m[2]) });
  }
  return items;
}

function parseCell(row: Row, raw: string) {
  const text = normalize(raw);
  if (text.startsWith('入學順序')) return; // 附中等不分里鄰的學校
  if (text.startsWith('全區各里')) {
    const note = text.slice('全區各里'.length);
    row.rules.push({
      level: row.level, school: row.school, district: row.district, village: WHOLE_DISTRICT,
      lins: null, kind: 'basic',
      // 橋頭「亞熱帶花園社區除外」：不知道社區在哪些里鄰。
      needsConfirm: note.includes('社區除外'),
    });
    if (note && !note.includes('社區除外')) parseCell(row, note.replace(/^[(【](?:其中)?|[)】]$/g, ''));
    return;
  }
  // 湖內「湖內里為湖內國中與路竹高中國中部自由學區」沒有冒號。
  const [list, clause, extra] = text.replace(/^([一-龥]{2}里)(?=為)/, '$1:').split(':');
  if (extra !== undefined) throw new Error(`${row.school}：看不懂「${text}」`);
  const shared = clause?.replace(/^以上\d+里/, '');
  for (const { village, condition, road } of villageItems(row, list!)) {
    // 「龍子里：全里為…」的條件整段在冒號後；其他是「鄰號：為A與B自由學區」。
    addVillage(row, village, shared === undefined ? condition : condition ? `${condition},${shared}` : shared, road);
  }
}

export function parseKaohsiungSchools(csv: string, level: SchoolLevel): SchoolRule[] {
  const [, ...records] = parseCsvRecords(csv);
  const rules: Rule[] = [];
  const known = new Set<string>();
  for (const [name, district, text] of records) {
    if (!name || !district || !text) continue;
    const row: Row = { level, school: schoolName(name, level), district, rules };
    known.add(row.school);
    parseCell(row, text);
  }
  for (const rule of rules) {
    if (!known.has(rule.school)) throw new Error(`學區表裡沒有「${rule.school}」這所學校（${rule.village}）`);
  }

  // 用道路說明的鄰，若還有別的學校認領，里鄰分不出在路的哪一側：自由學區的部分需確認。
  const overlaps = (a: Lins, b: Lins) =>
    a === null || b === null || a.some(([x, y]) => b.some(([m, n]) => x <= n && m <= y));
  for (const rule of rules.filter((r) => r.gloss)) {
    const others = rules.filter((o) => o.school !== rule.school && o.district === rule.district
      && o.village === rule.village && overlaps(o.lins, rule.lins));
    if (!others.length) continue;
    for (const r of [rule, ...others]) if (r.kind === 'free') r.needsConfirm = true;
  }
  return rules.map(({ gloss: _gloss, ...rule }) => rule);
}

const announcement = (sourceName: string, sourceUrl: string): SchoolCounty['sources'][number] => ({
  sourceName,
  sourceUrl,
  licenseId: '政府公告（著作權法第 9 條）',
  licenseUrl: 'https://law.moj.gov.tw/LawClass/LawSingle.aspx?pcode=J0070017&flno=9',
  sourceUpdatedAt: null,
  sourceVersion: '115 學年度',
});

export const county: SchoolCounty = {
  cityId: 'kaohsiung',
  name: '高雄市',
  group: 'kaohsiung',
  doorplate: 'data-incoming/kaohsiung/address/kaohsiung-address-115-06.csv',
  lookup: {
    districtCodeMap: KAOHSIUNG_DISTRICT_CODE_MAP,
    bbox: KAOHSIUNG_BBOX,
    cityName: '高雄市',
  },
  sources: [
    announcement(
      '高雄市政府教育局 高雄市 115 學年度國民小學學區劃分一覽表',
      'https://orgws.kcg.gov.tw/001/KcgOrgUploadFiles/223/RelFile/0/70200/0d39cbaa-62e4-4385-b4a3-e3d8e720280c.pdf',
    ),
    announcement(
      '高雄市政府教育局 高雄市 115 學年度國民中學學區劃分一覽表（115 年 1 月 9 日高市教中字第 11530239800 號）',
      'https://orgws.kcg.gov.tw/001/KcgOrgUploadFiles/223/RelFile/0/63995/aecc9642-2a42-45c8-a01c-22868c56adc8.pdf',
    ),
  ],
  loadRules: async () => {
    const files = (['elementary', 'junior'] as const).map((level) => ({
      level, file: path.resolve('data/raw/school/kaohsiung', `${level}.csv`),
    }));
    if (!files.some(({ file }) => existsSync(file))) return undefined;
    const rules = await Promise.all(files.map(async ({ level, file }) =>
      parseKaohsiungSchools(await readFile(file, 'utf8'), level)));
    return rules.flat();
  },
};

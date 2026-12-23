// 桃園市學區（#65）：115 學年度各行政區學區公告（PDF 經 taoyuan-extract.py 轉成 CSV）。
// 原則：不猜。道路、門牌號等僅憑里、鄰無法判定的條件一律 needsConfirm；看不懂的寫法直接丟錯。
import { existsSync } from 'node:fs';
import { readFile } from 'node:fs/promises';
import path from 'node:path';
import { TAOYUAN_BBOX, TAOYUAN_DISTRICT_CODE_MAP } from '../build-address-index.ts';
import { parseCsvRecords } from '../aggregate-district-prices.ts';
import type { SchoolLevel, SchoolRule } from '../../src/schoolDistrictTypes.ts';
import type { SchoolCounty } from './types.ts';

const CSV_PATH = 'data/raw/school/taoyuan/taoyuan-115.csv';

/**
 * 公告本身的筆誤與缺括號寫法：[行政區, 原文, 改寫]（皆為 NFKC、去空白後的字串）。
 * 換學年度時原文對不上會丟錯，需重新對照 PDF。
 */
const CORRECTIONS: ReadonlyArray<readonly [string, string, string]> = [
  // 大智里只有 24 鄰的部分門牌例外，其餘整里；「除外」要寫在括號外才讀得出來。
  ['八德區', '大智(24【桃德路8巷26弄1~3號、5~8號、10號,桃德路8巷32號除外】)', '大智(24【桃德路8巷部分門牌】除外)'],
  ['八德區', '大智(24鄰桃德路8巷26弄1~3號、5~8號、10號,桃德路8巷32號除外)', '大智(24【桃德路8巷部分門牌】除外)'],
  // 同上：仁和里、仁美里沒有其他鄰號的列法，是整里扣掉部分門牌（仁和的例外門牌由員樹林國小列出）。
  ['大溪區', '仁和(14【永昌路383號、393號除外】)', '仁和(14【永昌路部分門牌】除外)'],
  ['大溪區', '仁美(4【仁美街172巷180號及仁美街172巷180之1號除外】)', '仁美(4【仁美街部分門牌】除外)'],
  // 仁武里 2 鄰依太武新村分屬不同學區：公告寫「17【太武新村…】、2」與「◎1-4、2【太武新村除外】」，
  // 區間 1-4 又含 2 鄰，無法只憑鄰號判定，2 鄰一律需確認。
  ['大溪區', '太武新村1~100號】、2)', '太武新村1~100號】、2【太武新村】)'],
  ['大溪區', '1-4、2【太武新村除外】', '1、3-4、2【太武新村以外】'],
  // 25 鄰的【 沒有收尾。
  ['八德區', '25【廣興路1156巷、27-32)', '25【廣興路1156巷】、27-32)'],
  // 1 鄰的門牌條件沒加括號，且多了一個右括號。
  ['八德區', '廣德(1仁德路95巷155、210號、新興路三和巷39號、聯華街66、66-1號)、', '廣德(1【仁德路95巷等部分門牌】、'],
  ['八德區', '廣德(1長興路360巷31弄225-1至296號)', '廣德(1【長興路360巷31弄部分門牌】)'],
  ['八德區', '白鷺(1崁頂路1160-1、1180、1360、1360-1、1362、1376號、廣福路1357巷80號、崁頂路1386巷、廣福路1357巷206弄、永豐南路31巷】', '白鷺(1【崁頂路等部分門牌】'],
  // 分界條件寫在括號外；與大竹國中同一批鄰（「14-16、19等4鄰【…右側】」）。
  ['大園區', '五權(14-16、19鄰,以中正東路為分界,中正東路左側)', '五權(14-16、19等4鄰【以中正東路為分界,左側】)'],
  // 生效日（115.3.1）早於 115 學年度，視為整里。
  ['大園區', '竹圍(115.3.1生效)', '竹圍'],
  // 龍潭區公告 PDF 的文字層抽不出「【」（高原、三和等格另黏成「710號」「421」），依頁面影像補回。
  ['龍潭區', '龍星(8、中正路高架橋至龍星國小部分單號門牌除外】', '龍星(8【中正路部分單號門牌除外】'],
  ['龍潭區', '8、中正路高架橋至龍星國小部分單號門牌】', '8【中正路部分單號門牌】'],
  // 中正路 196～364 號的自由學區公告沒寫鄰號：各校只套在自己基本學區以外的鄰，免得整里的基本學區被標成自由。
  ['龍潭區', '凌雲(5-39),◎龍星(中正路196至364號不含巷弄】)', '凌雲(5-39),◎龍星(1-7【中正路部分門牌】、37【中正路部分門牌】)'],
  ['龍潭區', '5-9),◎龍星(中正路196至364號不含巷弄】)', '5-9),◎龍星(9-36【中正路部分門牌】)'],
  ['龍潭區', '黃唐(11、龍安二街1號至47號(含單雙號)除外】', '黃唐(11【龍安二街部分門牌除外】'],
  ['龍潭區', '11龍安二街1號至47號(含單雙號)】', '11【龍安二街部分門牌】'],
  ['龍潭區', '九龍(421、22、22-1、22-2號】', '九龍(4【部分門牌】'],
  ['龍潭區', '4、21、22、22-1、22-2號除外】', '4【部分門牌除外】'],
  ['龍潭區', '三和(3、23號除外】', '三和(3【23號除外】'],
  ['龍潭區', '、710號】)', '、7【10號】)'],
  ['龍潭區', '3、23號】', '3【23號】'],
  ['龍潭區', '7、10號除外】', '7【10號除外】'],
  ['龍潭區', '9番子窩12-17之2號除外】', '9【番子窩部分門牌除外】'],
  ['龍潭區', '9番子窩12-17之2號】', '9【番子窩部分門牌】'],
];

/** 公告之外的補充：新竹縣 115 國中公告把這些鄰列給湖口國中，桃園公告沒有，兩者不一致所以標需確認。 */
const HUKOU_SUPPLEMENT: SchoolRule = {
  level: 'junior', school: '湖口國中', district: '楊梅區', village: '上湖里',
  lins: [[11, 11], [16, 18]], kind: 'free', needsConfirm: true,
};

type Range = [number, number];
/** sure／unsure：null＝整里；空陣列＝沒有這部分。 */
type Spec = { sure: Range[] | null; unsure: Range[] | null };

const OPEN = '([【〔{<〈';
const CLOSE = ')]】〕}>〉';

/** 在任何括號之外依逗號、頓號切開。 */
function splitTop(text: string): string[] {
  const out = [''];
  let depth = 0;
  for (const ch of text) {
    if (OPEN.includes(ch)) depth += 1;
    else if (CLOSE.includes(ch)) depth -= 1;
    if (depth === 0 && ',、'.includes(ch)) out.push('');
    else out[out.length - 1] += ch;
  }
  return out;
}

/** 開頭的整組括號（含巢狀）；括號沒收尾就丟錯。 */
function leadingGroup(text: string): string {
  let depth = 0;
  for (let i = 0; i < text.length; i += 1) {
    if (OPEN.includes(text[i]!)) depth += 1;
    else if (CLOSE.includes(text[i]!)) depth -= 1;
    if (depth === 0) return text.slice(0, i + 1);
  }
  throw new Error(`括號不成對：${text.slice(0, 40)}`);
}

function complement(excluded: Range[]): Range[] {
  const out: Range[] = [];
  let next = 1;
  for (const [from, to] of [...excluded].sort((a, b) => a[0] - b[0])) {
    if (from > next) out.push([next, from - 1]);
    next = Math.max(next, to + 1);
  }
  out.push([next, 999]);
  return out;
}

const COUNT: Record<string, number> = { 三: 3, 4: 4 };

/** 解析里名後面一組括號內的鄰號。 */
function parseGroup(body: string): Spec {
  const parts = splitTop(body);
  // 「慈湖路雙號」「慈湖路雙號除外」：整組沒有鄰號，全里需確認。
  if (parts.every((p) => /^[^\d]+$/.test(p))) return { sure: [], unsure: null };
  const listed: Array<{ range: Range; unsure: boolean }> = [];
  let excluded = 0;
  for (const part of parts) {
    const m = /^(\d+)(?:-(\d+))?鄰?(.*)$/.exec(part);
    if (!m) throw new Error(`看不懂的鄰號：${part}（${body.slice(0, 40)}）`);
    const [, from, to, rest = ''] = m;
    const range: Range = [Number(from), Number(to ?? from)];
    if (!(range[0] >= 1 && range[1] >= range[0])) throw new Error(`鄰號區間錯誤：${part}`);
    const group = /^等(三|4)鄰(?=[【〔])/.exec(rest);
    const condition = group ? rest.slice(group[0].length) : rest;
    if (condition && !(OPEN.includes(condition[0]!) && /[】〕](?:除外)?$/.test(condition))) {
      throw new Error(`看不懂的條件：${part}`);
    }
    if (condition.endsWith('除外')) excluded += 1;
    listed.push({ range, unsure: condition !== '' });
    if (group) {
      // 「1、3、8 等三鄰【…】」：條件套用到前面這 N 個鄰。
      let left = COUNT[group[1]!]!;
      for (let i = listed.length - 1; left > 0 && i >= 0; i -= 1) {
        left -= listed[i]!.range[1] - listed[i]!.range[0] + 1;
        listed[i]!.unsure = true;
      }
      if (left !== 0) throw new Error(`「等N鄰」的鄰數對不上：${body.slice(0, 40)}`);
    }
  }
  if (excluded) {
    // 「9【某門牌】除外」＝整里扣掉這些門牌：其他鄰確定，列出的鄰需確認。
    if (excluded !== listed.length) throw new Error(`「除外」與一般鄰號混寫：${body.slice(0, 40)}`);
    const ranges = listed.map((l) => l.range);
    return { sure: complement(ranges), unsure: ranges };
  }
  return {
    sure: listed.filter((l) => !l.unsure).map((l) => l.range),
    unsure: listed.filter((l) => l.unsure).map((l) => l.range),
  };
}

function normalizeArea(area: string): string {
  // 龍潭區公告的 PDF 文字層帶有多餘頓號（「34、、36」「龍祥(、21」）。
  return area.normalize('NFKC').replace(/\s+/g, '').replace(/、+/g, '、').replace(/([(,])、/g, '$1');
}

/** 解析一格學區文字；homeDistrict 是公告所屬行政區（里所在的區，不是學校所在的區）。 */
export function parseTaoyuanArea(area: string, homeDistrict: string, school: string, level: SchoolLevel): SchoolRule[] {
  let text = normalizeArea(area);
  for (const [district, from, to] of CORRECTIONS) {
    if (district === homeDistrict) text = text.replace(from, to);
  }
  const rules: SchoolRule[] = [];
  let district = homeDistrict;
  while ((text = text.replace(/^[,、。]+/, ''))) {
    const other = /^([一-龥]{2}區):/.exec(text);
    if (other) {
      district = other[1]!;
      text = text.slice(other[0].length);
      continue;
    }
    const head = /^(◎?)([一-龥]+)/.exec(text);
    if (!head) throw new Error(`${school}：看不懂的學區文字「${text.slice(0, 40)}」`);
    const [matched, mark, name = ''] = head;
    text = text.slice(matched.length);
    const specs: Spec[] = [];
    for (;;) {
      const bare = /^、?(\d+)(?:-(\d+))?/.exec(text);
      const group = /^、?(?=[(〈])/.exec(text);
      if (bare) {
        specs.push({ sure: [[Number(bare[1]), Number(bare[2] ?? bare[1])]], unsure: [] });
        text = text.slice(bare[0].length);
      } else if (group) {
        const body = leadingGroup(text.slice(group[0].length));
        specs.push(parseGroup(body.slice(1, -1)));
        text = text.slice(group[0].length + body.length);
      } else break;
    }
    const village = name.length > 2 && name.endsWith('里') ? name : `${name}里`;
    if (village.length > 4) throw new Error(`${school}：里名異常「${village}」`);
    const base = { level, school, district, village, kind: mark ? ('free' as const) : ('basic' as const) };
    if (!specs.length) specs.push({ sure: null, unsure: [] });
    for (const needsConfirm of [false, true]) {
      const lists = specs.map((s) => (needsConfirm ? s.unsure : s.sure));
      const lins = lists.includes(null) ? null : lists.flatMap((l) => l!);
      if (lins === null || lins.length) rules.push({ ...base, lins, needsConfirm });
    }
  }
  return rules;
}

export function parseTaoyuanCsv(csv: string): SchoolRule[] {
  const [header = [], ...rows] = parseCsvRecords(csv);
  if (header.join() !== 'level,district,school,area') throw new Error(`桃園學區 CSV 欄位不符：${header.join()}`);
  const stale = CORRECTIONS.filter(([district, from]) =>
    !rows.some((r) => r[1] === district && normalizeArea(r[3] ?? '').includes(from)));
  if (stale.length) throw new Error(`公告原文已變動，需重新對照 PDF：${stale.map(([, from]) => from).join('；')}`);
  const parsed = rows.filter((r) => r.length === 4).flatMap(([level, district, school, area]) =>
    parseTaoyuanArea(
      area!,
      district!,
      school!.normalize('NFKC'),
      level as SchoolLevel,
    ));
  return [...parsed, HUKOU_SUPPLEMENT];
}

const announcement = {
  licenseId: '政府公告（著作權法第 9 條）',
  licenseUrl: 'https://law.moj.gov.tw/LawClass/LawSingle.aspx?pcode=J0070017&flno=9',
  sourceUpdatedAt: null,
  sourceVersion: '115 學年度',
};

export const county: SchoolCounty = {
  cityId: 'taoyuan',
  name: '桃園市',
  group: 'taoyuan',
  doorplate: 'data-incoming/taoyuan/address/taoyuan-address-11510.csv',
  lookup: { districtCodeMap: TAOYUAN_DISTRICT_CODE_MAP, bbox: TAOYUAN_BBOX, cityName: '桃園市' },
  sources: [
    {
      sourceName: '桃園市政府教育局 各行政區 115 學年度國民中小學學區一覽表',
      sourceUrl: 'https://www.tyc.edu.tw/News.aspx?n=5208&sms=11286',
      ...announcement,
    },
    {
      sourceName: '新竹縣 115 學年度國民中學學區劃分表（楊梅區上湖里跨縣學區）',
      sourceUrl: 'https://serc.hcc.edu.tw/var/file/145/1145/img/796686478.pdf',
      ...announcement,
    },
  ],
  loadRules: async () => {
    const file = path.resolve(CSV_PATH);
    if (!existsSync(file)) return undefined;
    const rules = parseTaoyuanCsv(await readFile(file, 'utf8'));
    for (const district of Object.values(TAOYUAN_DISTRICT_CODE_MAP)) {
      for (const level of ['elementary', 'junior']) {
        if (!rules.some((r) => r.district === district && r.level === level)) {
          throw new Error(`桃園學區原始檔缺 ${district} ${level}`);
        }
      }
    }
    return rules;
  },
};

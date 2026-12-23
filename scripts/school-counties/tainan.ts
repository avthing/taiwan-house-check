// 臺南市（#65）：教育局公告的 115 學年度學區一覽表 PDF，先用 tainan-extract.py 轉成 CSV。
// 表格是「X區：里 鄰號」清單；共同學區欄括號內的夥伴學校不影響本列學校，直接略過。
import { existsSync } from 'node:fs';
import { readFile } from 'node:fs/promises';
import path from 'node:path';
import { parseCsvRecords } from '../aggregate-district-prices.ts';
import { TAINAN_ADDRESS_HEADER_NAMES, TAINAN_BBOX, TAINAN_DISTRICT_CODE_MAP } from '../build-address-index.ts';
import type { SchoolKind, SchoolLevel, SchoolRule } from '../../src/schoolDistrictTypes.ts';
import type { SchoolCounty } from './types.ts';

const DISTRICTS = Object.values(TAINAN_DISTRICT_CODE_MAP)
  .map((d) => d.replace(/區$/, ''))
  .sort((a, b) => b.length - a.length)
  .join('|');
/** 區名標記；國中表常省略「區」字。白河國中另收嘉義縣的村，不屬本市。 */
const MARKER = `(嘉義縣中埔鄉|(?:${DISTRICTS})區?)[:：]`;
const RANGE = String.raw`\d+(?:[-~至]\d+)?鄰?`;

/** 學區表用字 → 門牌資料用字，鍵為「行政區|里」。換學年度或門牌檔時重新比對。 */
const VILLAGE_ALIASES: Record<string, string> = {
  '安南區|塭南里': '(塭)南里',
  '安南區|公塭里': '公(塭)里',
  '西港區|檨林里': '(檨)林里',
  '新化區|那拔里': '(那)拔里',
  '龍崎區|石曹里': '石[石曹]里',
  '麻豆區|晉江里': '晋江里',
};

type Entry = { district: string; village: string; lins: Array<[number, number]> | null };

/** 解析一個儲存格。任何看不懂的片段都丟錯，不默默略過。 */
export function parseTainanCell(cell: string, level: SchoolLevel): Entry[] {
  let text = cell
    .normalize('NFKC')
    // 換行多半是詞中折行，只有「下一行是區名」時才是分隔。
    .replace(new RegExp(String.raw`\n\s*(?=${MARKER})`, 'g'), ',')
    .replace(/\s+/g, '')
    .replace(/實驗教育學校,可招收設籍本市學生。/g, '')
    .replace(/\(國[中小]部\)/g, '');
  // 括號：國中表把鄰號寫在括號裡（「大同(1至4鄰與…;10鄰與…)」）；其餘是夥伴學校或備註。
  text = text.replace(/\(([^()]*)\)/g, (_, note: string) => {
    if (!/\d鄰/.test(note)) return ',';
    if (note.includes('餘')) return ','; // 「4鄰與甲、乙，餘與乙」＝全里都在本校範圍
    return note.split(/[;。]/).map((clause) => {
      // 鄰號後面只能接「與某校共同學區」，其他文字代表另有條件。
      const lins = new RegExp(`^(${RANGE}(?:、${RANGE})*)(?:$|與)`).exec(clause);
      if (!lins) throw new Error(`臺南學區：看不懂的括號「${note}」`);
      return lins[1];
    }).join('、') + ',';
  });
  if (/[()]/.test(text)) throw new Error(`臺南學區：括號不成對「${cell}」`);

  const [head = '', ...parts] = text.split(new RegExp(MARKER));
  if (head.replace(/[、,。]/g, '')) throw new Error(`臺南學區：區名之前有文字「${head}」`);
  const entries: Entry[] = [];
  for (let i = 0; i < parts.length; i += 2) {
    const marker = parts[i]!;
    if (marker.startsWith('嘉義縣')) continue;
    const district = `${marker.replace(/區$/, '')}區`;
    let current: Entry | undefined;
    for (const piece of parts[i + 1]!.split(/[、,。;]/).filter(Boolean)) {
      const m = /^(\D*?)(\d+(?:[-~至]\d+)?鄰?)?$/.exec(piece);
      if (!m) throw new Error(`臺南學區：看不懂的片段「${piece}」`);
      const [, name = '', range] = m;
      if (name) {
        // 國小表一律寫「某某里」；國中表多半省略「里」（「仁里」是仁里里）。
        const full = name.endsWith('里') && name.length > 2;
        if (!/^\p{Script=Han}{2,5}$/u.test(name) || (level === 'elementary' && !full)) {
          throw new Error(`臺南學區：看不懂的里名「${piece}」`);
        }
        const village = full ? name : `${name}里`;
        current = { district, village: VILLAGE_ALIASES[`${district}|${village}`] ?? village, lins: null };
        entries.push(current);
      }
      if (range) {
        if (!current) throw new Error(`臺南學區：鄰號前面沒有里名「${piece}」`);
        const [from, to = from] = range.replace('鄰', '').split(/[-~至]/).map(Number);
        (current.lins ??= []).push([from!, to!]);
      }
    }
  }
  return entries;
}

function schoolName(raw: string): string {
  return raw
    .normalize('NFKC')
    .replace(/\s+/g, '')
    .replace(/巿/g, '市') // 原表「新巿國小」用了形近字
    .replace(/\(代用國中\)$/, '')
    .replace(/(?:高中)?國中部$/, (m, at: number, all: string) => (all[at - 1] === '(' ? m : '高中(國中部)'));
}

export function parseTainanSchoolCsv(csv: string, level: SchoolLevel): SchoolRule[] {
  const [header = [], ...rows] = parseCsvRecords(csv);
  const records = rows.map((row) => Object.fromEntries(header.map((key, i) => [key, row[i] ?? ''])));
  const rules: Array<SchoolRule & { home: string }> = [];
  const add = (school: string, home: string, kind: SchoolKind, cell: string, needsConfirm = false) => {
    for (const entry of parseTainanCell(cell, level)) {
      rules.push({ level, school, home, kind, needsConfirm, ...entry });
    }
  };
  for (const row of records) {
    if (row.seq === '備註') {
      // 南科實中的範圍只寫在備註，招生另有條件，一律需確認。
      const note = /南科實中學區範圍:([^。]+)。/.exec(row.basic!.normalize('NFKC').replace(/\s+/g, ''));
      // 備註寫成「新市區三舍、大洲…;善化區文昌…」，沒有冒號。
      const cell = note?.[1]!.replace(new RegExp(`(^|;)((?:${DISTRICTS})區)`, 'g'), ',$2:');
      if (cell) add('南科實中(國中部)', '新市區', 'free', cell, true);
      continue;
    }
    const school = schoolName(row.school!);
    const home = `${row.district!.replace(/\s+/g, '').replace(/區$/, '')}區`;
    add(school, home, 'basic', row.basic!);
    add(school, home, 'shared', row.shared!);
  }

  // 不同行政區的同名學校（東區勝利國小／永康區勝利國小）加區名，避免被併成同一所。
  const homes = new Map<string, Set<string>>();
  for (const { school, home } of rules) homes.set(school, (homes.get(school) ?? new Set()).add(home));
  return rules.map(({ home, ...rule }) =>
    homes.get(rule.school)!.size > 1 ? { ...rule, school: `${home}${rule.school}` } : rule);
}

const sources: SchoolCounty['sources'] = [
  ['臺南市政府教育局 臺南市115學年度國民小學學區一覽表', 'https://www.tn.edu.tw/wp-content/plugins/download-attachments/includes/download.php?id=17755'],
  // 國中表取自中西區公所轉發教育局公告的附件。
  ['臺南市政府教育局 臺南市115學年度國民中學學區一覽表', 'https://web.tainan.gov.tw/tnwcdo/News_Content.aspx?n=19944&sms=18797&s=8788064'],
].map(([sourceName, sourceUrl]) => ({
  sourceName: sourceName!,
  sourceUrl: sourceUrl!,
  // 政府公告依著作權法第 9 條不得為著作權之標的；不是開放授權條款。
  licenseId: '政府公告（著作權法第 9 條）',
  licenseUrl: 'https://law.moj.gov.tw/LawClass/LawSingle.aspx?pcode=J0070017&flno=9',
  sourceUpdatedAt: null,
  sourceVersion: '115 學年度',
}));

export const county: SchoolCounty = {
  cityId: 'tainan',
  name: '臺南市',
  group: 'tainan',
  doorplate: 'data-incoming/tainan/address/tainan-address-114.csv',
  lookup: {
    districtCodeMap: TAINAN_DISTRICT_CODE_MAP,
    bbox: TAINAN_BBOX,
    cityName: '臺南市',
    headerNames: TAINAN_ADDRESS_HEADER_NAMES,
  },
  sources,
  loadRules: async () => {
    const files = (['elementary', 'junior'] as const).map((level) => ({
      level, file: path.resolve('data/raw/school/tainan', `${level}.csv`),
    }));
    if (!files.some(({ file }) => existsSync(file))) return undefined;
    const rules = await Promise.all(files.map(async ({ level, file }) => parseTainanSchoolCsv(await readFile(file, 'utf8'), level)));
    return rules.flat();
  },
};

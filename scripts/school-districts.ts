/**
 * 學區表解析與比對（#64）。
 * 原則：不猜。僅憑里、鄰無法判定的條件（道路、門牌號、單雙號、身分證尾數、「部分」等）一律 needsConfirm。
 */
import { parseCsvRecords } from './aggregate-district-prices.ts';
import type {
  BuildingSchools,
  SchoolKind,
  SchoolLevel,
  SchoolMatch,
  SchoolRule,
} from '../src/schoolDistrictTypes.ts';

/** 代表「該行政區任一里」的里名（「全區轄區」「中和區各里」）。 */
export const WHOLE_DISTRICT = '*里';

type Ranges = Array<[number, number]>;
/** certain／uncertain：undefined＝沒有這部分；null＝全里。 */
type LinSpec = { certain?: Ranges | null; uncertain?: Ranges | null };
type VillageEntry = LinSpec & { district: string; village: string };

function records(csv: string): Array<Record<string, string>> {
  const [header = [], ...rows] = parseCsvRecords(csv);
  return rows.map((row) => Object.fromEntries(header.map((key, i) => [key, row[i] ?? ''])));
}

/** 全形轉半形並移除所有空白（原始檔常在里名、校名中間插入空格或換行）。 */
function compact(text: string): string {
  return text.normalize('NFKC').replace(/\s+/g, '');
}

// ── 臺北市 ────────────────────────────────────────────────

/** 原始檔的缺字。「?公國中」為信義區的瑠公國中（瑠字在來源檔遺失）。 */
function taipeiSchool(name: string): string {
  return compact(name).replace('?公國中', '瑠公國中');
}

export function parseTaipeiSchoolCsv(csv: string, level: SchoolLevel): SchoolRule[] {
  const rules: SchoolRule[] = [];
  for (const row of records(csv)) {
    const district = compact(row['鄉鎮市區'] ?? '');
    const village = compact(row['村里'] ?? '');
    const start = Number(row['（起始）鄰']);
    const end = Number(row['（結束）鄰']);
    if (!district || !village || !row['學校名稱']) continue;
    const bad = !(start >= 1 && end >= start);
    const shared = compact(row['共同學區學校'] ?? '').split(/[,、]/).filter(Boolean);
    for (const school of [row['學校名稱'], ...shared]) {
      rules.push({
        level,
        school: taipeiSchool(school),
        district,
        village,
        lins: bad || (start === 1 && end >= 99) ? null : [[start, end]],
        kind: shared.length ? 'shared' : 'basic',
        needsConfirm: bad,
      });
    }
  }
  return rules;
}

// ── 新北市 ────────────────────────────────────────────────

/** 除掉 excluded 之後剩下的鄰號區間。 */
function complement(excluded: Ranges): Ranges {
  const out: Ranges = [];
  let next = 1;
  for (const [from, to] of [...excluded].sort((a, b) => a[0] - b[0])) {
    if (from > next) out.push([next, from - 1]);
    next = Math.max(next, to + 1);
  }
  if (next <= 999) out.push([next, 999]);
  return out;
}

/** 解析里名後面括號內的鄰號條件。 */
function parseLinSpec(groups: string[]): LinSpec {
  if (!groups.length) return { certain: null };
  const parts = groups.flatMap((group) => group.split(/[、,]/)).filter(Boolean);
  const pure = /^第?\d+(?:[-~至]\d+)?鄰?(?:除外|外)?$/;
  const exclusion =
    parts[0]!.startsWith('除') || (/(?:除外|鄰外)$/.test(parts.at(-1)!) && parts.every((p) => pure.test(p)));
  const sure: Ranges = [];
  const fuzzy: Ranges = [];
  let unknownText = false; // 有看不懂的文字條件
  let allFuzzy = false; // 條件（道路等）套用到整組鄰號
  let openEnded = false; // 鄰號以外另有道路範圍，或條件無法界定鄰號
  for (let part of parts) {
    part = part.replace(/^除/, '');
    if (exclusion) part = part.replace(/(?:除外|外)$/, '');
    const m = /^(.*部分)?第?(\d+)(?:[-~至](\d+))?(鄰?)(.*)$/.exec(part);
    const [, lead, from, to, lin, rest] = m ?? [];
    if (!m || (rest && !lin && !/^[【及]/.test(rest))) {
      unknownText = true;
      if (/\d[-~至]\d+鄰/.test(part)) openEnded = true;
      continue;
    }
    if (rest?.startsWith('及')) openEnded = true;
    if (lead && lead !== '部分') allFuzzy = true;
    const range: [number, number] = [Number(from), Number(to ?? from)];
    const partial = lead || (rest && !rest.startsWith('及'));
    (partial ? fuzzy : sure).push(range);
  }
  const listed = [...sure, ...fuzzy];
  if (unknownText || allFuzzy) {
    return { uncertain: exclusion || openEnded || !listed.length ? null : listed };
  }
  if (exclusion) return { certain: complement(listed), ...(fuzzy.length && { uncertain: fuzzy }) };
  return {
    ...(sure.length && { certain: sure }),
    ...(openEnded ? { uncertain: null } : fuzzy.length && { uncertain: fuzzy }),
  };
}

function toUncertain(entry: VillageEntry): VillageEntry {
  const { certain, uncertain, ...rest } = entry;
  const lins = certain === null || uncertain === null ? null : [...(certain ?? []), ...(uncertain ?? [])];
  return { ...rest, uncertain: lins };
}

/** 在括號外依頓號、逗號、句號切開。 */
function splitTopLevel(text: string): string[] {
  const out = [''];
  let depth = 0;
  for (const ch of text) {
    if (ch === '(') depth += 1;
    if (ch === ')') depth = Math.max(0, depth - 1);
    if (depth === 0 && '、,。;:'.includes(ch)) out.push('');
    else out[out.length - 1] += ch;
  }
  return out.filter(Boolean);
}

/** 解析一段里清單，例如「中和區瑞穗里(1-6鄰)、員山里11-22鄰」。 */
function parseVillageList(section: string, rowDistrict: string): VillageEntry[] {
  const lin = String.raw`(?:部分|第)?\d+(?:[-~至]\d+)?`;
  const text = section
    // 括號漏收：「中港里(11-14、21-25鄰、中誠里5鄰)」
    .replace(/(\([^()]*?)、([一-龥]{2}里)(\d+鄰)\)/g, '$1)、$2($3)')
    // 沒加括號的鄰號補上括號：「北投里1-3、16-19鄰」→「北投里(1-3、16-19鄰)」
    .replace(new RegExp(`里((?:${lin}鄰?[、,])*${lin}鄰(?:除外)?)`, 'g'), '里($1)')
    // 換行政區但沒有標點：「宜安里永和區永安里」
    .replace(/(里|\))(?=(?:臺北市|桃園市)?[^、,()里]{2}區)/g, '$1、');
  const entries: VillageEntry[] = [];
  let district = rowDistrict;
  let segmentUncertain = false;
  for (let token of splitTopLevel(text)) {
    const tribe = token.startsWith('三峽文化部落');
    if (tribe) {
      district = '三峽區';
      token = token.slice('三峽文化部落'.length);
    }
    const m = /^((?:臺北市|桃園市)?[一-龥]{2}區)?([^()\d]*)((?:\([^()]*\))*)(.*)$/.exec(token);
    if (!m) continue;
    const [, prefix, rawName = '', parens = '', rawRest = ''] = m;
    if (prefix) district = prefix.replace(/^(?:臺北市|桃園市)/, '');
    let name = rawName.replace(/(?:等里|等)$/, '');
    let extra = rawRest.replace(/\)/g, '').replace(/^(?:等里|等)?(?:之?自由學區)?/, '') !== '';
    const road = /^(.{1,3}里)(.+(?:所屬|[路街巷].*))$/.exec(name);
    if (road) {
      name = road[1]!;
      extra = true;
    }
    if (!/^[一-龥]{2,4}$/.test(name)) continue; // 不是里名（例如「全市自由學區」之類的說明文字）
    // 「萬里」是萬里里的簡寫；三個字以上且以「里」結尾者已是完整里名。
    const village = name.endsWith('里') && name.length > 2 ? name : `${name}里`;
    const groups = [...parens.matchAll(/\(([^()]*)\)/g)].map((g) => g[1]!);
    const isAreaNote = groups.some((g) => g.startsWith('即')); // 「(即中興北街臨近…)」修飾整段
    segmentUncertain ||= isAreaNote;
    const spec = parseLinSpec(groups.filter((g) => !g.startsWith('即')));
    const entry = { district, village, ...spec };
    entries.push(extra || tribe ? toUncertain(entry) : entry);
  }
  return segmentUncertain ? entries.map(toUncertain) : entries;
}

/** 把儲存格切成各段；學校清單括號與「一、二、」序號都是分段點。 */
function sections(cell: string): string[] {
  return compact(cell)
    .replace(/【[^】]*(?:學區|國中|國小)[^】]*】/g, '|')
    .replace(/\([^()]*自由學區\)?/g, '|')
    .split(/[一二三四五六七八九十]、|\|/)
    // 「有兄姊就讀者可選擇」是附帶條件，不是學區。
    .map((s) => s.replace(/[^。]*?有兄[姊姐][^。]*(?:。|$)/g, '').replace(/^[,。]+|[,。]+$/g, ''))
    .filter(Boolean);
}

function schoolName(raw: string): string {
  return compact(raw)
    .replace(/^[一-龥]{2}區/, '')
    .replace(/\(.{2}校區\)$/, '') // 分校區與本校同一所，只列一次
    .replace(/高中國中部$/, '高中(國中部)');
}

export function parseNewTaipeiSchoolCsv(csv: string, level: SchoolLevel): SchoolRule[] {
  const rules: SchoolRule[] = [];
  const references: Array<{ school: string; targets: string[] }> = [];
  const add = (school: string, kind: SchoolKind, entries: VillageEntry[], forceConfirm = false) => {
    for (const { district, village, certain, uncertain } of entries) {
      const real = MISSING_DISTRICT[`${school}|${village}`] ?? district;
      const base = { level, school, district: real, village, kind };
      if (certain !== undefined) rules.push({ ...base, lins: certain, needsConfirm: forceConfirm });
      if (uncertain !== undefined) rules.push({ ...base, lins: uncertain, needsConfirm: true });
      for (const [from, v, lin, partner] of MISSING_PARTNERS) {
        if (kind === 'free' && from === school && v === village && certain?.[0]?.[0] === lin) {
          rules.push({ ...base, school: partner, lins: certain, needsConfirm: forceConfirm });
        }
      }
    }
  };

  for (const row of records(csv)) {
    const school = schoolName(row.sname ?? '');
    const home = compact(row.district ?? '');
    if (!school || !home) continue;
    const mark = compact(row.mark ?? '');
    // 身分證尾數分校：里鄰無法判定。
    const byId = /身分證|尾數/.test(mark);

    for (const [cell, kind] of [[row.pzoon ?? '', 'basic'], [row.fzoon ?? '', 'free']] as const) {
      for (const section of sections(cell)) {
        const whole = /^全區(?:轄區)?(?:\(除(.+)\))?$/.exec(section);
        if (whole) {
          add(school, kind, [{ district: home, village: WHOLE_DISTRICT, certain: null }], byId);
          // 「除和美里13-20鄰」：另列該里扣除後的鄰號，比對時優先於全區規則。
          if (whole[1]) {
            const excluded = parseVillageList(whole[1].replace(/里([^(]+)$/, '里($1)'), home);
            add(school, kind, excluded.map(({ certain, uncertain, ...e }) => ({
              ...e,
              certain: certain ? complement(certain) : [],
              ...(uncertain !== undefined && { uncertain }),
            })), byId);
          }
          continue;
        }
        const all = /^([一-龥]{2}區)各里$/.exec(section);
        if (all) {
          add(school, kind, [{ district: all[1]!, village: WHOLE_DISTRICT, certain: null }], byId);
          continue;
        }
        const ref = /^(.+?)基本學區各里$/.exec(section);
        if (ref) {
          references.push({ school, targets: ref[1]!.split(/[、與及]/).map(schoolName) });
          continue;
        }
        add(school, kind, parseVillageList(section, home), byId && kind === 'basic');
      }
    }

    // 備註欄：只新增「需確認」規則，不覆蓋學區欄。
    const adjusted = /基本學區(?:調)?整為(.+?)(?:,自由學區調整為(.+?))?(?:。|$)/.exec(mark);
    if (adjusted) {
      for (const [list, kind] of [[adjusted[1], 'basic'], [adjusted[2], 'free']] as const) {
        if (list) add(school, kind, parseVillageList(list, home).map(toUncertain));
      }
    }
    const shortName = school.replace(/(?:國中|國小|高中).*$/, '');
    for (const sentence of mark.split(/。|◎|[一二三四五]、|\([一二三四五]\)/)) {
      if (!sentence.includes(shortName)) continue;
      // 里鄰編組調整的過渡期：「原崁頂里7鄰,調整為新崁里15鄰後…可就讀淡海」
      for (const m of sentence.matchAll(/調整為([一-龥]{2}里)(\d+(?:[-~]\d+)?鄰?(?:、\d+(?:[-~]\d+)?鄰)*)/g)) {
        add(school, 'basic', [toUncertain({ district: home, village: m[1]!, ...parseLinSpec([m[2]!]) })]);
      }
      // 「沙崙里(8鄰)為…出生者…自由學區」
      const free = /([一-龥]{2}里)\((\d+)鄰\)[^。]*自由學區/.exec(sentence);
      if (free && !sentence.includes('全市')) {
        const lin = Number(free[2]);
        add(school, 'free', [{ district: home, village: free[1]!, uncertain: [[lin, lin]] }]);
      }
    }
  }

  // 「某某國中基本學區各里」：複製該校的基本學區為自由學區。
  const basics = rules.filter((r) => r.kind === 'basic');
  for (const { school, targets } of references) {
    for (const rule of basics) {
      if (targets.includes(rule.school)) rules.push({ ...rule, school, kind: 'free' });
    }
  }
  return rules;
}

/**
 * 來源檔漏寫行政區的里（列在他區學校的自由學區卻沒加「某某區」），鍵為「校名|里」。
 * 逐筆對照門牌資料與共學學校自己的列確認過；新學年度換檔時要重新檢查。
 */
const MISSING_DISTRICT: Record<string, string> = {
  '金山高中(國中部)|大鵬里': '萬里區',
  '金山高中(國中部)|磺潭里': '萬里區',
  '金山高中(國中部)|雙興里': '萬里區',
  '正德國中|興華里': '三芝區',
  '正德國中|店子里': '三芝區',
  '自強國中|平和里': '土城區',
  '自強國中|延壽里': '土城區',
  '自強國中|延祿里': '土城區',
  '自強國中|延吉里': '土城區',
  '自強國中|安和里': '土城區',
  '德音國小|黎明里': '泰山區',
  '裕民國小|三龍里': '樹林區',
};

/**
 * 自由學區只寫在其中一校、另一校自己的列漏掉：[寫出的學校, 里, 起始鄰, 漏掉的學校]。
 * 新學年度換檔時要重新檢查。
 */
const MISSING_PARTNERS: ReadonlyArray<[string, string, number, string]> = [
  ['安坑國小', '德安里', 18, '達觀國中小國小部'],
  ['永定國小', '豐田里', 6, '石碇國小'],
  ['新市國小', '崁頂里', 3, '新興國小'],
  ['貢寮實中', '和美里', 13, '欽賢國中'],
];

// ── 比對 ──────────────────────────────────────────────────

const KIND_RANK: Record<SchoolKind, number> = { basic: 0, shared: 1, free: 2 };

function covers(rule: SchoolRule, lin: number): boolean {
  return rule.lins === null || rule.lins.some(([from, to]) => lin >= from && lin <= to);
}

function matchLevel(rules: readonly SchoolRule[], village: string, lins: readonly number[]): SchoolMatch[] {
  const bySchool = new Map<string, SchoolRule[]>();
  for (const rule of rules) {
    const list = bySchool.get(rule.school);
    if (list) list.push(rule);
    else bySchool.set(rule.school, [rule]);
  }

  const found: Array<SchoolMatch & { covered: number[] }> = [];
  for (const [name, all] of bySchool) {
    // 同校有指定到里的基本學區時，不套用它的全區基本學區（全區轄區的排除里）。
    const specific = all.some((r) => r.village === village && r.kind === 'basic');
    const own = specific ? all.filter((r) => r.village === village || r.kind !== 'basic') : all;
    const hit = lins.length ? own.filter((r) => lins.some((lin) => covers(r, lin))) : own;
    if (!hit.length) continue;
    const sure = hit.filter((r) => !r.needsConfirm);
    const confirmed = lins.length
      ? lins.every((lin) => sure.some((r) => covers(r, lin)))
      : sure.some((r) => r.lins === null);
    const kind = hit.reduce<SchoolKind>((k, r) => (KIND_RANK[r.kind] > KIND_RANK[k] ? r.kind : k), 'basic');
    found.push({ name, kind, needsConfirm: !confirmed, covered: lins.filter((l) => hit.some((r) => covers(r, l))) });
  }

  // 同一鄰出現兩所以上基本學區＝資料本身分不開（分校、尾數或道路分界），一律需確認。
  const basic = found.filter((s) => s.kind === 'basic');
  return found
    .sort((a, b) => KIND_RANK[a.kind] - KIND_RANK[b.kind])
    .map(({ name, kind, needsConfirm, covered }) => ({
      name,
      kind,
      needsConfirm:
        needsConfirm ||
        (kind === 'basic' && basic.some((o) => o.name !== name && o.covered.some((l) => covered.includes(l)))),
    }));
}

/** 門牌資料與學區表的異體字（峯/峰、舘/館…）。 */
function villageKey(village: string): string {
  return village.replace(/峯/g, '峰').replace(/濓/g, '濂').replace(/舘/g, '館').replace(/尞/g, '寮').replace(/脚/g, '腳');
}

/**
 * 找出學區表裡對應的里名。兩邊的原始檔都有缺字（`?`、`■`，如「糖?里」「瓦■里」），
 * 缺字只在該區恰有一個里能對上時採用，否則視為查無。
 */
function findVillage(rules: readonly SchoolRule[], village: string): string {
  const key = villageKey(village);
  const known = [...new Set(rules.map((r) => villageKey(r.village)))];
  if (known.includes(key)) return key;
  const chars = [...key];
  const fits = known.filter((other) => {
    const theirs = [...other];
    return (
      theirs.length === chars.length && chars.every((c, i) => c === theirs[i] || '?■'.includes(c) || '?■'.includes(theirs[i]!))
    );
  });
  return fits.length === 1 ? fits[0]! : key;
}

export function matchSchools(
  rules: readonly SchoolRule[],
  district: string,
  village: string,
  lins: readonly number[],
  year: number,
): BuildingSchools {
  const local = rules.filter((r) => r.district === district);
  // 兩學制各自找里名：某一張表的缺字不能被另一張表的完整里名蓋掉。
  const level = (l: SchoolLevel) => {
    const own = local.filter((r) => r.level === l);
    const key = findVillage(own, village);
    const here = own
      .map((r) => ({ ...r, village: villageKey(r.village) }))
      .filter((r) => r.village === key || r.village === WHOLE_DISTRICT);
    return matchLevel(here, key, [...new Set(lins)]);
  };
  return { year, elementary: level('elementary'), junior: level('junior') };
}

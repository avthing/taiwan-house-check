// 新竹市（#65）：市政府公告的 115 學年度學區劃分表（PDF），先用 hsinchucity-extract.py 轉成 CSV 再解析。
import { existsSync } from 'node:fs';
import { readFile } from 'node:fs/promises';
import path from 'node:path';
import { parseCsvRecords } from '../aggregate-district-prices.ts';
import { HSINCHU_CITY_BBOX, HSINCHU_CITY_DISTRICT_CODE_MAP } from '../build-address-index.ts';
import type { SchoolLevel, SchoolRule } from '../../src/schoolDistrictTypes.ts';
import type { SchoolCounty } from './types.ts';

/** 里名在全市不重複，學區表也不分行政區，每條規則三區各放一份。 */
const DISTRICTS = Object.values(HSINCHU_CITY_DISTRICT_CODE_MAP);

/** 門牌檔（資料集 157547 香山區）把「香村里」寫成「香C-」；該值底下的門牌即香村路一帶。換檔時要重新檢查。 */
const DOORPLATE_VILLAGE_ALIASES: Record<string, string> = { 香村里: '香C-' };

const NTHU = '國立清華大學附設實驗國民小學';
const LINS = String.raw`(\d+(?:-\d+)?(?:、\d+(?:-\d+)?)*)`;

function ranges(text: string): Array<[number, number]> {
  return text.split('、').map((part) => {
    const [from, to] = part.split('-').map(Number);
    return [from!, to ?? from!];
  });
}

/** 「部分里鄰」的一句條件。看不懂就丟錯，代表公告換了寫法。 */
function parseSpec(spec: string, school: string): Pick<SchoolRule, 'lins' | 'kind' | 'needsConfirm'> {
  // 清大附小學區：未能入學者分發西門國小，兩邊都僅憑里鄰無法確定。
  const lottery = new RegExp(`^${LINS}鄰(?:為${NTHU}未能入學者|（未能入學者分發西門國小）|\\(未能入學者分發西門國小\\))$`).exec(spec);
  if (lottery) return { lins: ranges(lottery[1]!), kind: 'basic', needsConfirm: true };

  const only = new RegExp(`^${LINS}鄰?$`).exec(spec);
  if (only) return { lins: ranges(only[1]!), kind: 'basic', needsConfirm: false };

  const shared = new RegExp(`^(?:${LINS}鄰?(?:調整)?為)?([^\\d鄰為]+?)之?共同學區$`).exec(spec);
  // 公告用簡稱列出共同學區的學校，本校一定在其中；不在代表欄位對錯列了。
  const short = school === NTHU ? '清大附小' : school.replace(/(?:國小|國中|高中\(國中部\))$/, '');
  if (shared?.[2]!.split('、').includes(short)) {
    return { lins: shared[1] ? ranges(shared[1]) : null, kind: 'shared', needsConfirm: false };
  }
  throw new Error(`新竹市學區表無法解析：${school}「${spec}」`);
}

export function parseHsinchuCitySchoolCsv(csv: string): SchoolRule[] {
  const [, ...rows] = parseCsvRecords(csv);
  const rules: SchoolRule[] = [];
  const seenFull = new Set<string>();
  const add = (rule: Omit<SchoolRule, 'district' | 'village'>, village: string) => {
    for (const name of [village, DOORPLATE_VILLAGE_ALIASES[village]]) {
      if (name) for (const district of DISTRICTS) rules.push({ ...rule, district, village: name });
    }
  };
  for (const [level, rawSchool, full = '', village = '', spec = ''] of rows) {
    if (!rawSchool) continue;
    const school = rawSchool.replace(/高中國中部$/, '高中(國中部)');
    const base = { level: level as SchoolLevel, school };
    // 「全部里鄰」在同一所學校的每一列都重複，只收一次。
    if (!seenFull.has(`${level}|${school}`)) {
      seenFull.add(`${level}|${school}`);
      for (const name of full.split('、').filter(Boolean)) {
        add({ ...base, lins: null, kind: 'basic', needsConfirm: false }, `${name}里`);
      }
    }
    if (village) add({ ...base, ...parseSpec(spec, school) }, `${village}里`);
  }
  return rules;
}

const announcement = (title: string, file: string): SchoolCounty['sources'][number] => ({
  sourceName: `新竹市政府教育處 新竹市各${title} 115 學年度學區劃分表（114 年 12 月公告）`,
  sourceUrl: `https://www.hc.edu.tw/edub/basic/schoolarea/${file}`,
  // 政府公告不是開放授權資料集：依著作權法第 9 條不得為著作權標的。
  licenseId: '政府公告（著作權法第 9 條）',
  licenseUrl: 'https://law.moj.gov.tw/LawClass/LawSingle.aspx?pcode=J0070017&flno=9',
  sourceUpdatedAt: null,
  sourceVersion: '115 學年度',
});

export const county: SchoolCounty = {
  cityId: 'hsinchucity',
  name: '新竹市',
  group: 'hsinchucity',
  doorplate: 'data-incoming/hsinchu-city/address/hsinchu-city-east.csv',
  lookup: {
    extraCsvPaths: [
      'data-incoming/hsinchu-city/address/hsinchu-city-north.csv',
      'data-incoming/hsinchu-city/address/hsinchu-city-xiangshan.csv',
    ],
    fullAddressColumn: true,
    districtCodeMap: HSINCHU_CITY_DISTRICT_CODE_MAP,
    bbox: HSINCHU_CITY_BBOX,
    cityName: '新竹市',
  },
  sources: [announcement('國民小學', '115ps.pdf'), announcement('國民中學', '115jh.pdf')],
  loadRules: async () => {
    const file = path.resolve('data/raw/school/hsinchucity/districts.csv');
    return existsSync(file) ? parseHsinchuCitySchoolCsv(await readFile(file, 'utf8')) : undefined;
  },
};

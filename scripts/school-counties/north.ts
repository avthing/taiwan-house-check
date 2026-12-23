// 臺北市、新北市（#64）：開放資料 CSV。
import { existsSync } from 'node:fs';
import { readFile } from 'node:fs/promises';
import path from 'node:path';
import {
  NEWTAIPEI_ADDRESS_HEADER_NAMES,
  NEWTAIPEI_BBOX,
  NEWTAIPEI_DISTRICT_CODE_MAP,
} from '../build-address-index.ts';
import { parseNewTaipeiSchoolCsv, parseTaipeiSchoolCsv } from '../school-districts.ts';
import type { SchoolCounty } from './types.ts';

const sources: SchoolCounty['sources'] = [
  ['臺北市政府教育局 臺北市國民中小學學區（資料集 121151）', '121151'],
  ['新北市政府教育局 新北市國民小學學區（資料集 124829）', '124829'],
  ['新北市政府教育局 新北市國民中學學區（資料集 172893）', '172893'],
].map(([sourceName, dataset]) => ({
  sourceName: sourceName!,
  sourceUrl: `https://data.gov.tw/dataset/${dataset}`,
  licenseId: 'OGDL-Taiwan-1.0',
  licenseUrl: 'https://data.gov.tw/license',
  sourceUpdatedAt: null,
  sourceVersion: '115 學年度',
}));

function csvLoader(cityId: string, parse: typeof parseTaipeiSchoolCsv): SchoolCounty['loadRules'] {
  return async () => {
    const files = (['elementary', 'junior'] as const).map((level) => ({
      level, file: path.resolve('data/raw/school', `${cityId}-${level}.csv`),
    }));
    if (!files.some(({ file }) => existsSync(file))) return undefined;
    const rules = await Promise.all(files.map(async ({ level, file }) => parse(await readFile(file, 'utf8'), level)));
    return rules.flat();
  };
}

export const taipei: SchoolCounty = {
  cityId: 'taipei',
  sources,
  name: '臺北市',
  group: 'north',
  doorplate: 'data/raw/address/155472/address-155472.csv',
  loadRules: csvLoader('taipei', parseTaipeiSchoolCsv),
};

export const newtaipei: SchoolCounty = {
  cityId: 'newtaipei',
  sources,
  name: '新北市',
  group: 'north',
  doorplate: 'data/raw/ntpc/address/ntpc-address-full.csv',
  lookup: {
    districtCodeMap: NEWTAIPEI_DISTRICT_CODE_MAP,
    bbox: NEWTAIPEI_BBOX,
    cityName: '新北市',
    headerNames: NEWTAIPEI_ADDRESS_HEADER_NAMES,
  },
  loadRules: csvLoader('newtaipei', parseNewTaipeiSchoolCsv),
};

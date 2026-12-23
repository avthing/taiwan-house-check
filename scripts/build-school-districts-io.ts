import { existsSync } from 'node:fs';
import { readFile } from 'node:fs/promises';
import path from 'node:path';
import { parseNewTaipeiSchoolCsv, parseTaipeiSchoolCsv } from './school-districts.ts';
import type { SchoolRule } from '../src/schoolDistrictTypes.ts';

/** 學區表學年度（#64）；換年度時連同 data/raw/school/*.csv 一起更新。 */
export const SCHOOL_YEAR = 115;

/**
 * 讀取雙北四個學區表並合併：兩市的表都含對方的里（如臺北國中表有新北汐止、淡水的里），只用單一市的表會漏。
 * 四個檔都沒有回 undefined（不附加 schools）；只缺一部分會丟錯，避免缺的部分整批變成「無資料」。
 */
export async function loadSchools(dir = 'data/raw/school'): Promise<{ rules: SchoolRule[]; year: number } | undefined> {
  const files = (['taipei', 'newtaipei'] as const).flatMap((city) =>
    (['elementary', 'junior'] as const).map((level) => ({
      level,
      parse: city === 'taipei' ? parseTaipeiSchoolCsv : parseNewTaipeiSchoolCsv,
      file: path.resolve(dir, `${city}-${level}.csv`),
    })));
  if (!files.some(({ file }) => existsSync(file))) return undefined;
  const rules = await Promise.all(files.map(async ({ level, parse, file }) => parse(await readFile(file, 'utf8'), level)));
  return { rules: rules.flat(), year: SCHOOL_YEAR };
}

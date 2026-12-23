import { SCHOOL_COUNTIES } from './school-counties/index.ts';
import type { SchoolRule } from '../src/schoolDistrictTypes.ts';

/** 學區表學年度（#64）；換年度時連同 data/raw/school/ 的原始檔一起更新。 */
export const SCHOOL_YEAR = 115;

/**
 * 讀取某縣市（含同組縣市）的學區規則。尚未支援或原始檔全缺回 undefined（不附加 schools）；
 * 同組只缺一部分會丟錯，避免缺的部分整批變成「無資料」。
 */
export async function loadSchools(cityId: string): Promise<{ rules: SchoolRule[]; year: number } | undefined> {
  const group = SCHOOL_COUNTIES.find((c) => c.cityId === cityId)?.group;
  if (!group) return undefined;
  const loaded = await Promise.all(SCHOOL_COUNTIES.filter((c) => c.group === group).map((c) => c.loadRules()));
  if (loaded.every((rules) => rules === undefined)) return undefined;
  if (loaded.some((rules) => rules === undefined)) throw new Error(`${group} 組的學區原始檔不齊`);
  return { rules: loaded.flatMap((rules) => rules!), year: SCHOOL_YEAR };
}

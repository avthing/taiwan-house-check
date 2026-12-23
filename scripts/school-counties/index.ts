import { newtaipei, taipei } from './north.ts';
import { county as taoyuan } from './taoyuan.ts';
import { county as taichung } from './taichung.ts';
import { county as tainan } from './tainan.ts';
import { county as kaohsiung } from './kaohsiung.ts';
import { county as hsinchucity } from './hsinchucity.ts';
import { county as hsinchucounty } from './hsinchucounty.ts';
import type { SchoolCounty } from './types.ts';

export const SCHOOL_COUNTIES: readonly SchoolCounty[] = [
  taipei, newtaipei, taoyuan, taichung, tainan, kaohsiung, hsinchucity, hsinchucounty,
].filter((c): c is SchoolCounty => c !== null);

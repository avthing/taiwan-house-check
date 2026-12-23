import { readFileSync } from 'node:fs';
import { describe, expect, it } from 'vitest';
import {
  matchSchools,
  parseNewTaipeiSchoolCsv,
  parseTaipeiSchoolCsv,
} from '../scripts/school-districts.ts';

const fixture = (name: string) =>
  readFileSync(new URL(`./fixtures/school-districts/${name}.csv`, import.meta.url), 'utf8');
const taipei = parseTaipeiSchoolCsv(fixture('taipei'), 'elementary');
const newTaipei = parseNewTaipeiSchoolCsv(fixture('newtaipei'), 'elementary');

const tp = (village: string, ...lins: number[]) => matchSchools(taipei, '大安區', village, lins, 115).elementary;
const ntp = (district: string, village: string, ...lins: number[]) =>
  matchSchools(newTaipei, district, village, lins, 115).elementary;
const basic = (name: string, needsConfirm = false) => ({ name, kind: 'basic', needsConfirm });

describe('學區表解析與比對', () => {
  it('TC-01 臺北全里：任一鄰都是基本學區', () => {
    expect(tp('龍坡里', 1)).toEqual([basic('市立龍安國小')]);
    expect(tp('龍坡里', 45)).toEqual([basic('市立龍安國小')]);
  });

  it('TC-02 臺北部分鄰', () => {
    expect(tp('龍生里', 13)).toEqual([basic('市立大安國小')]);
    expect(tp('龍生里', 16)).toEqual([]);
  });

  it('TC-03 臺北共同學區：全部列出且各一次', () => {
    expect(tp('龍生里', 14)).toEqual([
      { name: '市立建安國小', kind: 'shared', needsConfirm: false },
      { name: '市立龍安國小', kind: 'shared', needsConfirm: false },
    ]);
  });

  it('TC-04 新北全形括號與鄰號區間', () => {
    expect(ntp('板橋區', '留侯里', 3)).toEqual([basic('甲國小')]);
    expect(ntp('板橋區', '留侯里', 10)).toEqual([basic('甲國小')]);
    expect(ntp('板橋區', '留侯里', 6)).toEqual([]);
  });

  it('TC-05 新北除外鄰', () => {
    expect(ntp('板橋區', '流芳里', 9)).toEqual([]);
    expect(ntp('板橋區', '流芳里', 8)).toEqual([basic('甲國小')]);
    expect(ntp('板橋區', '流芳里', 10)).toEqual([basic('甲國小')]);
  });

  it('TC-06 新北自由學區（含他區里）', () => {
    const both = [
      { name: '甲國小', kind: 'free', needsConfirm: false },
      { name: '乙國小', kind: 'free', needsConfirm: false },
    ];
    expect(ntp('板橋區', '赤松里', 1)).toEqual(both);
    expect(ntp('中和區', '瑞穗里', 6)).toEqual([both[0]]);
  });

  it('TC-07 道路、單雙號、部分、身分證尾數一律需確認', () => {
    expect(ntp('板橋區', '新興里', 5)).toEqual([basic('乙國小', true)]);
    expect(ntp('板橋區', '新興里', 6)).toEqual([basic('乙國小')]);
    expect(ntp('板橋區', '黃石里', 24)).toEqual([basic('乙國小', true)]);
    expect(ntp('板橋區', '挹秀里', 16)).toEqual([basic('乙國小', true)]);
    expect(ntp('板橋區', '自強里', 1)).toEqual([basic('己國中', true)]);
    expect(ntp('板橋區', '中山里', 1)).toEqual([]); // 兄姊優先不是學區
  });

  it('TC-08 「甲、乙等里」補里字；全區轄區與其排除鄰', () => {
    expect(ntp('板橋區', '八賢里', 1)).toEqual([basic('丙高中(國中部)')]);
    expect(ntp('板橋區', '萬里里', 1)).toEqual([basic('丙高中(國中部)')]);
    expect(ntp('八里區', '任意里', 7)).toEqual([basic('丁國中')]);
    expect(ntp('貢寮區', '龍門里', 13)).toEqual([basic('戊國中')]);
    expect(ntp('貢寮區', '和美里', 12)).toEqual([basic('戊國中')]);
    expect(ntp('貢寮區', '和美里', 13)).toEqual([{ name: '戊國中', kind: 'free', needsConfirm: false }]);
  });

  it('TC-09 同名里不跨區', () => {
    expect(ntp('中和區', '留侯里', 1)).toEqual([]);
    expect(matchSchools(taipei, '中正區', '龍坡里', [1], 115).elementary).toEqual([]);
  });

  it('TC-10 查無里或鄰為空陣列，並帶學年度', () => {
    expect(matchSchools(taipei, '大安區', '不存在里', [1], 115)).toEqual({ year: 115, elementary: [], junior: [] });
    expect(ntp('板橋區', '留侯里', 99)).toEqual([]);
  });

  it('TC-11 一個門牌跨多鄰且結果不同：全部列出並需確認', () => {
    expect(tp('龍生里', 13, 14)).toEqual([
      basic('市立大安國小', true),
      { name: '市立建安國小', kind: 'shared', needsConfirm: true },
      { name: '市立龍安國小', kind: 'shared', needsConfirm: true },
    ]);
  });

  it('缺字與異體字只在能唯一對上時採用', () => {
    expect(ntp('中和區', '安樂里', 1)).toEqual([basic('庚國小')]);
    expect(ntp('中和區', '安■里', 1)).toEqual([]); // 安樂里、安平里都符合
    expect(ntp('中和區', '福■里', 1)).toEqual([basic('庚國小')]);
  });
});

it('某一學制的里名缺字時，不被另一學制的完整里名蓋掉', () => {
  const rule = { school: '甲校', district: '萬華區', lins: null, kind: 'basic' as const, needsConfirm: false };
  const result = matchSchools(
    [
      { ...rule, level: 'elementary', village: '糖廍里' },
      { ...rule, level: 'junior', village: '糖?里' },
    ],
    '萬華區', '糖廍里', [1], 115,
  );
  expect(result.junior.map((s) => s.name)).toEqual(['甲校']);
});

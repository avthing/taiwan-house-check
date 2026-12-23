import { readFileSync } from 'node:fs';
import { describe, expect, it } from 'vitest';
import { matchSchools } from '../scripts/school-districts.ts';
import { parseHsinchuCountySchools } from '../scripts/school-counties/hsinchucounty.ts';

const header = 'level,town,school,area\n';
const rules = parseHsinchuCountySchools(
  readFileSync('tests/fixtures/school-districts/hsinchucounty/hsinchucounty-115.csv', 'utf8'),
);
const match = (district: string, village: string, lin: number) => {
  const r = matchSchools(rules, district, village, [lin], 115);
  const show = (list: typeof r.elementary) =>
    list.map((m) => `${m.name}${m.kind === 'basic' ? '' : `:${m.kind}`}${m.needsConfirm ? '?' : ''}`).sort();
  return { elementary: show(r.elementary), junior: show(r.junior) };
};

describe('新竹縣 115 學年度學區', () => {
  it('門牌檔的缺字寫法都對得到', () => {
    for (const village of ['上舘里', '上?里', '上\uE397里']) {
      expect(match('竹東鎮', village, 9)).toEqual({ elementary: ['上舘國小'], junior: ['員東國中'] });
    }
    for (const village of ['鷄林里', '?林里']) {
      expect(match('竹東鎮', village, 3).junior).toEqual(['竹東國中']);
    }
    for (const village of ['水磜村', '水?村', '水？村']) {
      expect(match('北埔鄉', village, 16).elementary).toEqual(['北埔國小']);
    }
  });

  it('只扣部分門牌的鄰需確認，其餘確定', () => {
    expect(match('新豐鄉', '崎頂村', 21).junior).toEqual(['新豐國中']);
    expect(match('新豐鄉', '崎頂村', 14).junior).toEqual(['忠孝國中']);
    expect(match('新豐鄉', '崎頂村', 15).junior).toEqual(['忠孝國中?', '新豐國中?']);
  });

  it('道路、單雙號分界需確認', () => {
    expect(match('湖口鄉', '仁勢村', 1).junior).toEqual(['新湖國中?', '湖口國中?']);
  });

  it('跨鄉鎮的村與共同學區', () => {
    expect(match('橫山鄉', '南昌村', 1)).toEqual({
      elementary: ['瑞峰國小:shared'],
      junior: ['員東國中:shared', '華山國中:shared'],
    });
    expect(match('新埔鎮', '田新里', 11).elementary).toEqual(['新埔國小:shared', '新星國小:shared']);
    expect(match('新埔鎮', '田新里', 9).elementary).toEqual(['新星國小']);
    expect(match('湖口鄉', '鳳山村', 1).elementary).toEqual(['山崎國小:shared?', '華興國小:shared']);
  });

  it('「各村」、分部、公告沒列的鄰', () => {
    expect(match('寶山鄉', '寶斗村', 1).junior).toEqual(['寶山國中']);
    expect(match('寶山鄉', '寶山村', 1).junior).toEqual(['寶山國中?', '寶山國中莒光分部?']);
    expect(match('竹東鎮', '大鄉里', 25)).toEqual({ elementary: [], junior: ['竹東國中'] });
  });

  it('看不懂的條件直接丟錯', () => {
    expect(() => parseHsinchuCountySchools(`${header}junior,竹北市,某國中,中興里以北。\n`)).toThrow('無法解析');
  });
});

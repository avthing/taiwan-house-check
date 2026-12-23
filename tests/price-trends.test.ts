import { readFile } from 'node:fs/promises';
import { describe, expect, it } from 'vitest';
import { CITY_CONFIGS } from '../src/cityConfig';
import { aggregateTrends, median, quarterRange, seasonToQuarter } from '../scripts/build-price-trends';

const HEADER = '鄉鎮市區,交易標的,交易年月日,主要用途,單價元平方公尺,編號';
const row = (date: string, price: number, serial: string, use = '住家用', district = '大安區') =>
  `${district},房地(土地+建物),${date},${use},${price},${serial}`;
const csv = (rows: string[]) => [HEADER, ...rows].join('\n');

describe('房價走勢彙總', () => {
  it('季別換算與區間', () => {
    expect(seasonToQuarter('110S4')).toBe('2021Q4');
    expect(quarterRange('2025Q4', '2026Q2')).toEqual(['2025Q4', '2026Q1', '2026Q2']);
    expect(median([3, 1, 2, 10])).toBe(2.5);
  });

  it('依交易日歸季、跨檔去重採新版、排除非住宅與異常值，未滿 30 筆不給中位數', () => {
    const base = Array.from({ length: 29 }, (_, i) => row('1150110', 100_000, `S${i}`));
    const newer = csv([...base, row('1150331', 200_000, 'DUP')]);
    const older = csv([
      row('1150110', 900_000, 'DUP'), // 舊版同編號，不採
      row('1141231', 100_000, 'Q4'), // 歸 2025Q4
      row('1150110', 100_000, 'SHOP', '商業用'),
      row('1150110', 9_000, 'LOW'), // 29,752 元／坪，低於走勢下限
      row('1150110', 100_000, 'X', '住家用', '不存在區'),
    ]);
    const result = aggregateTrends([newer, older], ['2025Q4', '2026Q1'], ['大安區', '信義區']);
    expect(result.districts[0]).toEqual({ name: '大安區', median: [null, 330_579], count: [1, 30] });
    expect(result.districts[1]).toEqual({ name: '信義區', median: [null, null], count: [0, 0] });
    expect(result.city.count).toEqual([1, 30]);
  });

  it('public/trends 九城檔符合資料契約，只有彙總欄位', async () => {
    for (const { id } of CITY_CONFIGS) {
      const data = JSON.parse(await readFile(`public/trends/${id}.json`, 'utf8'));
      expect(Object.keys(data)).toEqual([
        'cityId', 'cityName', 'generatedAt', 'minSample', 'incompleteQuarter', 'quarters', 'city', 'districts',
      ]);
      expect(data.incompleteQuarter).toBe(data.quarters.at(-1));
      for (const series of [data.city, ...data.districts]) {
        expect(series.median).toHaveLength(data.quarters.length);
        expect(series.count).toHaveLength(data.quarters.length);
        series.count.forEach((n: number, i: number) => {
          if (n < data.minSample) expect(series.median[i]).toBeNull();
          else expect(Number.isInteger(series.median[i])).toBe(true);
        });
      }
    }
  });
});

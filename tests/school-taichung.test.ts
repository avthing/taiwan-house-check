import { readFileSync } from 'node:fs';
import { describe, expect, it } from 'vitest';
import { matchSchools } from '../scripts/school-districts.ts';
import { county, parseTaichungSchoolCsv } from '../scripts/school-counties/taichung.ts';

const fixture = (name: string) =>
  readFileSync(new URL(`./fixtures/school-districts/taichung/${name}.csv`, import.meta.url), 'utf8');
const elementary = parseTaichungSchoolCsv(fixture('elementary'), 'elementary');
const junior = parseTaichungSchoolCsv(fixture('junior'), 'junior');

const all = (district: string, village: string, ...lins: number[]) =>
  matchSchools(elementary, district, village, lins, 115).elementary;
// 中科實小國小部在大雅、西屯是整區共同學區，另外驗證。
const e = (district: string, village: string, ...lins: number[]) =>
  all(district, village, ...lins).filter((s) => !s.name.startsWith('國立中科'));
const j = (district: string, village: string, ...lins: number[]) =>
  matchSchools(junior, district, village, lins, 115).junior;
const school = (name: string, needsConfirm = false, kind = 'basic') => ({ name, kind, needsConfirm });

describe('臺中市學區表解析', () => {
  it('全里與部分鄰', () => {
    expect(e('中區', '光復里', 40)).toEqual([school('光復國小')]);
    expect(e('中區', '大誠里', 8)).toEqual([school('光復國小')]);
    expect(e('中區', '大誠里', 7)).toEqual([]);
    expect(e('中區', '大誠里', 1)).toEqual([school('光復國小', false, 'shared')]);
  });

  it('道路、門牌號條件只有該鄰需確認', () => {
    expect(e('南區', '國光里', 34)).toEqual([school('臺中國小')]);
    expect(e('南區', '國光里', 1)).toEqual([school('臺中國小', true)]);
    expect(e('東區', '干城里', 6)).toEqual([school('北勢國小')]);
    expect(e('東區', '干城里', 7)).toEqual([school('北勢國小', true)]);
    expect(e('東區', '東門里', 18)).toEqual([school('北勢國小')]);
    expect(e('東區', '東門里', 20)).toEqual([school('北勢國小', true)]);
    expect(e('后里區', '舊社里', 5)).toEqual([school('七星國小')]);
    expect(e('后里區', '舊社里', 7)).toEqual([school('七星國小', true)]);
    expect(e('北屯區', '舊社里', 6)).toEqual([school('大坑國小', true)]);
    expect(e('北屯區', '舊社里', 11)).toEqual([school('大坑國小')]);
  });

  it('清單末尾省略「鄰」字', () => {
    expect(e('清水區', '南社里', 28)).toEqual([school('建國國小')]);
    expect(e('清水區', '橋頭里', 34)).toEqual([school('建國國小')]);
    expect(e('西屯區', '何仁里', 33)).toEqual([school('大仁國小')]);
  });

  it('除外：全里扣掉、單一鄰扣掉，以及附道路的「除…以外」', () => {
    expect(j('西屯區', '大石里', 13)).toEqual([school('大德國中')]);
    expect(j('西屯區', '大石里', 14)).toEqual([]);
    expect(e('梧棲區', '福德里', 17)).toEqual([school('中正國小')]);
    expect(e('梧棲區', '福德里', 18)).toEqual([]);
    expect(e('北屯區', '后庄里', 2)).toEqual([school('陳平國小', true)]);
    expect(e('北屯區', '后庄里', 4)).toEqual([]);
  });

  it('共同學區與自由學區註記', () => {
    expect(e('沙鹿區', '南勢里', 1)).toEqual([school('北勢國小', false, 'shared')]);
    expect(e('沙鹿區', '南勢里', 11)).toEqual([school('北勢國小', false, 'shared')]);
    expect(e('西屯區', '福林里', 30)).toEqual([school('永安國小', false, 'shared')]);
    expect(e('西屯區', '林厝里', 2)).toEqual([school('永安國小', false, 'shared')]);
    expect(e('和平區', '中坑里', 1)).toEqual([school('中坑國小', false, 'free')]);
    expect(j('西區', '利民里', 7)).toEqual([school('大安國中', false, 'shared')]);
    expect(j('西區', '利民里', 8)).toEqual([]);
    expect(j('和平區', '天輪里', 1)).toEqual([school('和平國中', true, 'free')]);
  });

  it('沒括號清單裡的道路條件只屬於前一個鄰', () => {
    const shared = elementary.filter((r) => r.village === '南勢里' && r.school === '北勢國小' && r.kind === 'shared');
    expect(shared.map((r) => [r.needsConfirm, r.lins])).toEqual([[false, [[1, 9], [11, 11]]], [true, [[10, 10]]]]);
  });

  it('漏寫右括號不會吞掉後面的里', () => {
    expect(e('豐原區', '南嵩里', 1)).toEqual([school('豐村國小')]);
    expect(e('豐原區', '翁子里', 11)).toEqual([school('豐村國小')]);
    expect(e('豐原區', '南田里', 15)).toEqual([school('豐村國小', true)]);
  });

  it('行政區換寫、漏寫與門牌用字', () => {
    expect(e('和平區', '南勢里', 2)).toEqual([school('福民國小')]);
    expect(j('西屯區', '港尾里', 13)).toEqual([school('四張犁國中', false, 'shared')]);
    expect(e('東勢區', '中嵙里', 1)).toEqual([school('中科國小')]);
    expect(j('潭子區', '潭陽里', 1)).toEqual([school('潭子國中', true)]);
  });

  it('整區的寫法', () => {
    expect(all('大雅區', '大雅里', 1)).toEqual([school('國立中科實驗高級中學國小部', false, 'shared')]);
    expect(j('新社區', '月湖里', 1)).toEqual([school('新社高中國中部')]);
    expect(j('新社區', '福興里', 1)).toEqual([]);
    expect(j('新社區', '中和里', 1)).toEqual([school('新社高中國中部', true)]);
  });

  it('縣市設定：公告出處標明年度，原始檔不入版控', () => {
    expect(county?.cityId).toBe('taichung');
    expect(county?.group).toBe('taichung');
    expect(county?.sources.map((s) => s.sourceVersion)).toEqual(['115 學年度', '115 學年度']);
  });
});

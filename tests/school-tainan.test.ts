import { readFileSync } from 'node:fs';
import { describe, expect, it } from 'vitest';
import { matchSchools } from '../scripts/school-districts.ts';
import { parseTainanCell, parseTainanSchoolCsv } from '../scripts/school-counties/tainan.ts';

const read = (level: string) =>
  readFileSync(new URL(`./fixtures/school-districts/tainan/${level}.csv`, import.meta.url), 'utf8');
const rules = [...parseTainanSchoolCsv(read('elementary'), 'elementary'), ...parseTainanSchoolCsv(read('junior'), 'junior')];
const match = (district: string, village: string, lin: number) => matchSchools(rules, district, village, [lin], 115);
const names = (list: Array<{ name: string }>) => list.map((s) => s.name);

describe('臺南市學區', () => {
  it('基本與共同學區依鄰號區分，換行折斷的鄰號接得回去', () => {
    expect(match('東區', '大同里', 7).elementary).toEqual([{ name: '東區勝利國小', kind: 'basic', needsConfirm: false }]);
    expect(match('東區', '大同里', 9).elementary).toEqual([{ name: '東區勝利國小', kind: 'shared', needsConfirm: false }]);
    expect(match('東區', '大同里', 15).elementary).toEqual([]);
  });

  it('不同行政區的同名學校加區名', () => {
    expect(names(match('永康區', '勝利里', 29).elementary).sort()).toEqual(['東光國小', '永康區勝利國小'].sort());
  });

  it('國中表省略「里」字、鄰號寫在括號內', () => {
    expect(match('東區', '大同里', 10).junior).toEqual([{ name: '忠孝國中', kind: 'shared', needsConfirm: false }]);
    expect(match('東區', '大同里', 5).junior).toEqual([{ name: '忠孝國中', kind: 'basic', needsConfirm: false }]);
    // 「4鄰與…，餘與…」＝全里
    expect(names(match('安南區', '梅花里', 9).junior)).toEqual(['安順國中']);
  });

  it('里名對到門牌資料的寫法', () => {
    expect(parseTainanCell('西港:檨林', 'junior')[0]!.village).toBe('(檨)林里');
  });

  it('備註欄的南科實中範圍一律需確認', () => {
    expect(match('善化區', '胡厝里', 1).junior).toContainEqual({ name: '南科實中(國中部)', kind: 'free', needsConfirm: true });
  });

  it('看不懂的內容丟錯，不默默略過', () => {
    expect(() => parseTainanCell('東區：大同里中山路以南', 'elementary')).toThrow();
    expect(() => parseTainanCell('大同里', 'elementary')).toThrow();
    expect(() => parseTainanCell('東區：大同(1鄰以外)', 'junior')).toThrow();
  });
});

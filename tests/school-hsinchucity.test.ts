import { readFileSync } from 'node:fs';
import { fileURLToPath } from 'node:url';
import { describe, expect, it } from 'vitest';
import { loadTaipeiAddressLookup, resolveBuildingSchools } from '../scripts/build-price-points.ts';
import { county, parseHsinchuCitySchoolCsv } from '../scripts/school-counties/hsinchucity.ts';
import { matchSchools } from '../scripts/school-districts.ts';

const fixture = (name: string) =>
  fileURLToPath(new URL(`./fixtures/school-districts/hsinchucity/${name}`, import.meta.url));
const rules = parseHsinchuCitySchoolCsv(readFileSync(fixture('districts.csv'), 'utf8'));

const at = (level: 'elementary' | 'junior', village: string, lin: number) =>
  matchSchools(rules, '東區', village, [lin], 115)[level];
const match = (name: string, kind = 'basic', needsConfirm = false) => ({ name, kind, needsConfirm });

describe('新竹市學區', () => {
  it('部分鄰與共同學區', () => {
    expect(at('elementary', '民富里', 6)).toEqual([match('西門國小')]);
    expect(at('elementary', '民富里', 4).map((m) => [m.name, m.kind]).sort()).toEqual(
      [['民富國小', 'shared'], ['西門國小', 'shared']],
    );
    expect(at('junior', '埔頂里', 1)).toEqual([match('建功高中(國中部)')]);
    expect(at('junior', '埔頂里', 5)).toEqual([match('光武國中')]);
  });

  it('清大附小未能入學者分發西門國小：兩校都需確認', () => {
    const found = at('elementary', '育英里', 14);
    expect(found.map((m) => m.name).sort()).toEqual(['國立清華大學附設實驗國民小學', '西門國小']);
    expect(found.every((m) => m.needsConfirm)).toBe(true);
    expect(at('elementary', '育英里', 1)).toEqual([match('西門國小')]);
  });

  it('公告沒列到的鄰維持無資料', () => {
    expect(at('junior', '客雅里', 7)).toHaveLength(3);
    expect(at('junior', '客雅里', 8)).toEqual([]);
  });

  it('全部里鄰的里不分鄰號', () => {
    expect(at('elementary', '香山里', 20)).toEqual([match('大庄國小')]);
  });

  it('門牌檔的村里、鄰欄有進到比對，「香C-」視為香村里', async () => {
    const { exactMap } = await loadTaipeiAddressLookup(fixture('doorplate.csv'), {
      ...county!.lookup,
      extraCsvPaths: [],
    });
    const [entry] = [...exactMap.values()];
    expect(resolveBuildingSchools(rules, '香山區', entry!.places, 115).elementary).toEqual([match('大庄國小')]);
  });

  it('看不懂的條件丟錯，不猜', () => {
    const csv = (spec: string) => `level,school,full,village,spec\nelementary,西門國小,,民富,${spec}\n`;
    expect(() => parseHsinchuCitySchoolCsv(csv('中正路以北'))).toThrow('無法解析');
    expect(() => parseHsinchuCitySchoolCsv(csv('民富、北門共同學區'))).toThrow('無法解析');
  });
});

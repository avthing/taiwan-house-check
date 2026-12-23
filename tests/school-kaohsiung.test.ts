import { readFileSync } from 'node:fs';
import { describe, expect, it } from 'vitest';
import { county, parseKaohsiungSchools } from '../scripts/school-counties/kaohsiung.ts';
import { matchSchools } from '../scripts/school-districts.ts';
import type { SchoolLevel } from '../src/schoolDistrictTypes.ts';

const fixture = (level: SchoolLevel) => parseKaohsiungSchools(
  readFileSync(new URL(`./fixtures/school-districts/kaohsiung/${level}.csv`, import.meta.url), 'utf8'), level);
const rules = [...fixture('elementary'), ...fixture('junior')];

const at = (level: SchoolLevel, district: string, village: string, lin: number) =>
  matchSchools(rules, district, village, [lin], 115)[level]
    .map((m) => `${m.name}${m.kind === 'free' ? '(自由)' : ''}${m.needsConfirm ? '?' : ''}`)
    .sort();
const e = (district: string, village: string, lin: number) => at('elementary', district, village, lin);
const j = (district: string, village: string, lin: number) => at('junior', district, village, lin);
const sorted = (...names: string[]) => names.sort();

describe('高雄市學區表', () => {
  it('同一里的第二組括號是自由學區', () => {
    expect(e('前鎮區', '明義里', 5)).toEqual(['明正國小']);
    expect(e('前鎮區', '明義里', 11)).toEqual([]);
    expect(e('前鎮區', '明義里', 12)).toEqual(sorted('小港國小(自由)', '明正國小(自由)'));
  });

  it('表上行政區欄不符的里改歸實際行政區', () => {
    expect(e('前鎮區', '瑞隆里', 1)).toEqual(sorted('正義國小(自由)', '瑞豐國小(自由)'));
    expect(j('前鎮區', '瑞南里', 13)).toEqual(sorted('五甲國中(自由)', '瑞祥高中國中部(自由)'));
    expect(j('前鎮區', '瑞南里', 14)).toEqual(['瑞祥高中國中部']);
  });

  it('社區、路段分界一律需確認', () => {
    expect(e('大樹區', '竹寮里', 2)).toEqual(sorted('九曲國小(自由)?', '大樹國小(自由)?'));
    expect(e('大樹區', '和山里', 2)).toEqual(['大樹國小']);
    expect(e('湖內區', '湖內里', 17)).toEqual(sorted('大湖國小(自由)?', '竹滬國小(自由)?'));
    expect(e('湖內區', '湖內里', 1)).toEqual(['大湖國小']);
    expect(e('大寮區', '永芳里', 17)).toEqual(['山頂國小?']);
    expect(e('大寮區', '山頂里', 1)).toEqual(['山頂國小']);
    expect(j('橋頭區', '橋頭里', 1)).toEqual(['橋頭國中?']);
  });

  it('道路只是說明鄰的範圍：同一鄰沒有別校認領就不用確認', () => {
    expect(j('三民區', '川東里', 3)).toEqual(['鼓山高中國中部']);
    expect(j('三民區', '川東里', 6)).toEqual(['前金國中']);
    expect(j('鼓山區', '龍子里', 1)).toEqual(['明華國中']);
    expect(j('鼓山區', '龍子里', 7)).toEqual(sorted('明華國中(自由)', '龍華國中(自由)?'));
  });

  it('除外與其餘各鄰', () => {
    expect(j('左營區', '新下里', 9)).toEqual(sorted('左營國中(自由)', '龍華國中(自由)'));
    expect(j('左營區', '新下里', 10)).toEqual(sorted('大義國中(自由)', '左營國中(自由)'));
    expect(j('鼓山區', '前峰里', 9)).toEqual(['鼓山高中國中部']);
    expect(j('鼓山區', '前峰里', 4)).toEqual(sorted('大義國中(自由)', '鼓山高中國中部(自由)'));
    expect(j('前鎮區', '鎮北里', 1)).toEqual(['興仁國中']);
    expect(j('前鎮區', '鎮北里', 18)).toEqual(['獅甲國中']);
  });

  it('全區各里與括號內的例外', () => {
    expect(j('燕巢區', '角宿里', 10)).toEqual(['燕巢國中']);
    expect(j('燕巢區', '角宿里', 11)).toEqual(sorted('岡山國中(自由)', '燕巢國中(自由)'));
  });

  it('非地點的文字略過；門牌缺「里」字的里名對得上', () => {
    expect(e('楠梓區', '宏南里', 1)).toEqual(['油廠國小']);
    expect(e('茄萣區', '崎漏里', 1)).toEqual(['興達國小']);
    expect(e('那瑪夏區', '達卡努瓦', 1)).toEqual(['民生國小']);
  });

  it('CRLF 與 LF 解析結果相同', () => {
    for (const level of ['elementary', 'junior'] as const) {
      const lf = readFileSync(new URL(`./fixtures/school-districts/kaohsiung/${level}.csv`, import.meta.url), 'utf8')
        .replace(/\r\n/g, '\n');
      expect(parseKaohsiungSchools(lf.replace(/\n/g, '\r\n'), level)).toEqual(parseKaohsiungSchools(lf, level));
    }
  });

  it('看不懂的條件或不存在的學校要丟錯', () => {
    const parse = (text: string) => () => parseKaohsiungSchools(`school,district,text\n甲國小,左營區,${text}\n`, 'elementary');
    expect(parse('新光里以鐵路為界')).toThrow('看不懂');
    expect(parse('新光里(與乙國小自由學區)')).toThrow('乙國小');
  });

  it('出處標明政府公告與 115 學年度', () => {
    expect(county.sources).toHaveLength(2);
    for (const source of county.sources) {
      expect(source).toMatchObject({ licenseId: '政府公告（著作權法第 9 條）', sourceVersion: '115 學年度' });
      expect(source.sourceUrl).toContain('orgws.kcg.gov.tw');
    }
  });
});

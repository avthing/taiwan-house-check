import { readFileSync } from 'node:fs';
import { describe, expect, it } from 'vitest';
import { parseTaoyuanArea, parseTaoyuanCsv } from '../scripts/school-counties/taoyuan.ts';
import { matchSchools } from '../scripts/school-districts.ts';

// fixture 是 taoyuan-extract.py 對 13 區 115 學年度公告的完整輸出。
const rules = parseTaoyuanCsv(
  readFileSync(new URL('./fixtures/school-districts/taoyuan/taoyuan-115.csv', import.meta.url), 'utf8'),
);
const at = (district: string, village: string, lin: number) => matchSchools(rules, district, village, [lin], 115);
const m = (name: string, kind = 'basic', needsConfirm = false) => ({ name, kind, needsConfirm });

describe('桃園市 115 學年度學區', () => {
  it('鄰號區間：大樹里分屬建德、建國', () => {
    expect(at('桃園區', '大樹里', 6).elementary).toEqual([m('建德國小')]);
    expect(at('桃園區', '大樹里', 16).elementary).toEqual([m('建國國小')]);
  });

  it('◎ 是自由學區；鄰號寫在括號外也讀得到', () => {
    expect(at('大園區', '後厝里', 3).junior).toEqual([m('大園國中', 'free'), m('竹圍國中', 'free')]);
    expect(at('中壢區', '過嶺里', 5).elementary).toEqual([m('大崙國小')]);
    expect(at('八德區', '大湳里', 26).junior.map((s) => s.name)).toEqual(['大成國中', '福豐國中']);
  });

  it('道路、門牌條件一律需確認', () => {
    const qingxi = at('桃園區', '青溪里', 17).junior;
    expect(qingxi).toEqual([m('文昌國中', 'basic', true), m('青溪國中', 'basic', true)]);
    expect(at('大溪區', '一心里', 3).elementary.every((s) => s.needsConfirm)).toBe(true);
  });

  it('「等N鄰【…】」的條件套用到前面每一鄰', () => {
    for (const lin of [1, 3, 8]) {
      expect(at('桃園區', '南埔里', lin).junior.every((s) => s.needsConfirm)).toBe(true);
    }
    expect(at('桃園區', '南埔里', 2).junior).toEqual([m('慈文國中')]);
  });

  it('「N【…】除外」：其他鄰確定，該鄰需確認', () => {
    expect(at('大溪區', '仁和里', 3).elementary).toEqual([m('仁和國小')]);
    expect(at('大溪區', '仁和里', 14).elementary.every((s) => s.needsConfirm)).toBe(true);
    expect(at('八德區', '大智里', 1).elementary).toEqual([m('大成國小')]);
  });

  it('仁武里 2 鄰依太武新村分界：兩校都需確認', () => {
    expect(at('大溪區', '仁武里', 2).elementary).toEqual([m('僑愛國小', 'free', true), m('仁善國小', 'free', true)]);
  });

  it('跨區寫法：桃園區公告裡的「蘆竹區：」歸到蘆竹區', () => {
    expect(at('蘆竹區', '中福里', 15).junior.map((s) => s.name)).toEqual(['中興國中', '大竹國中']);
  });

  it('龍潭 PDF 缺字補回；中正路條件不把基本學區改成自由', () => {
    expect(at('龍潭區', '九龍里', 4).elementary.every((s) => s.needsConfirm)).toBe(true);
    expect(at('龍潭區', '龍星里', 37).elementary).toContainEqual(m('龍星國小'));
  });

  it('新竹縣公告多列的上湖里鄰號：湖口國中標需確認', () => {
    const hukou = (lin: number) => at('楊梅區', '上湖里', lin).junior.find((s) => s.name === '湖口國中');
    expect(hukou(10)).toEqual(m('湖口國中', 'free'));
    expect(hukou(11)).toEqual(m('湖口國中', 'free', true));
    expect(hukou(19)).toBeUndefined();
  });

  it('看不懂的寫法直接丟錯，不猜', () => {
    expect(() => parseTaoyuanArea('大樹(1-4、靠河邊)', '桃園區', 'x', 'elementary')).toThrow();
    expect(() => parseTaoyuanArea('大樹(1【中正路)', '桃園區', 'x', 'elementary')).toThrow();
  });
});

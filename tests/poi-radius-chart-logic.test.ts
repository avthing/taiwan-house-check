import { describe, expect, it } from 'vitest';
import { buildPoiRadiusChart, poiSegmentWidths } from '../src/poiRadiusChartLogic';
import type { PoiRadiusSummary } from '../src/focusMode';

// 樣式稿中的臺北評分點。打亂順序以確認顯示順序與輸入無關。
const PREVIEW_POINT: PoiRadiusSummary[] = [
  { layerId: 'poi-mrt-exits', title: '臺北捷運出入口', counts: [4, 14, 24] },
  { layerId: 'poi-youbike', title: 'YouBike 2.0 站點', counts: [17, 48, 98] },
  { layerId: 'poi-bus-stops', title: '臺北市公車站牌', counts: [20, 71, 148] },
  { layerId: 'poi-medical', title: '醫院與診所', counts: [1, 7, 30] },
  { layerId: 'poi-stores', title: '超商、超市與市場', counts: [19, 64, 167] },
  { layerId: 'poi-parks', title: '臺北市公園', counts: [3, 18, 38] },
  { layerId: 'poi-fuel', title: '加油站與加氣站', counts: [1, 1, 1] },
  { layerId: 'poi-nimby-facilities', title: '嫌惡設施', counts: [0, 2, 6] },
  { layerId: 'poi-public-safety', title: '警察局與消防局', counts: [4, 7, 14] },
  { layerId: 'poi-parking', title: '停車場', counts: [5, 18, 48] },
  { layerId: 'poi-rail-stations', title: '火車站與高鐵站', counts: [0, 0, 0] },
  { layerId: 'poi-transfer-stations', title: '轉運站', counts: [0, 0, 1] },
  { layerId: 'poi-interchanges', title: '交流道', counts: [0, 0, 2] },
  { layerId: 'poi-schools', title: '學校與幼兒園', counts: [7, 16, 25] },
  { layerId: 'poi-pharmacy', title: '藥局', counts: [1, 9, 27] },
  { layerId: 'poi-library', title: '圖書館', counts: [1, 3, 5] },
  { layerId: 'poi-post-office', title: '郵局', counts: [2, 5, 10] },
  { layerId: 'poi-sports', title: '運動中心與健身房', counts: [0, 3, 7] },
];

function analyze(items = PREVIEW_POINT) {
  const result = buildPoiRadiusChart(items);
  if (result.status !== 'ready') throw new Error('預期有圖層資料');
  return result;
}

describe('周邊設施圖表邏輯', () => {
  it('套用六組的類別順序，保留資料本身的城市標題', () => {
    const { groups, missing } = analyze();
    expect(groups.map(({ title, rows }) => [title, rows.map((row) => row.title)])).toEqual([
      ['交通', ['臺北捷運出入口', 'YouBike 2.0 站點', '臺北市公車站牌', '停車場', '火車站與高鐵站', '轉運站', '交流道']],
      ['日常生活', ['超商、超市與市場', '藥局', '郵局', '運動中心與健身房']],
      ['醫療與教育', ['醫院與診所', '學校與幼兒園', '圖書館']],
      ['休閒', ['臺北市公園']],
      ['安全', ['警察局與消防局']],
      ['需留意', ['嫌惡設施', '加油站與加氣站']],
    ]);
    expect(missing).toEqual([]);
  });

  it('將累計相減成三段，各自以至少 5 個為滿格，統一以全體最大值為滿格', () => {
    const { groups, maximum } = analyze();
    const [stores] = groups[1].rows;
    const [fuel] = groups[5].rows.filter((row) => row.layerId === 'poi-fuel');
    expect(maximum).toBe(167);
    expect(stores.totals).toEqual([19, 64, 167]);
    expect(stores.segments).toEqual([19, 45, 103]);
    expect(poiSegmentWidths(stores, 'row', maximum).reduce((sum, width) => sum + width, 0)).toBeCloseTo(100);
    expect(poiSegmentWidths(fuel, 'row', maximum)).toEqual([20, 0, 0]);
    const [first, ...rest] = poiSegmentWidths(fuel, 'all', maximum);
    expect(first).toBeCloseTo(100 / 167);
    expect(rest).toEqual([0, 0]);
  });

  it('以 18 類樣式稿資料算出新手標題及三類清單，區分三種距離的零值', () => {
    const { overview } = analyze();
    expect(overview.headline).toBe('16 類生活設施中，12 類 500 公尺內就有，4 類要走遠一點');
    expect(overview.nearby).toHaveLength(12);
    expect(overview.nearby.every((row) => row.near > 0 && !row.caution)).toBe(true);
    expect(overview.farther.map((row) => [row.layerId, row.note, row.positive])).toEqual([
      ['poi-rail-stations', '1500 公尺內沒有', false],
      ['poi-transfer-stations', '500m 內沒有，1500m 內才有', false],
      ['poi-interchanges', '500m 內沒有，1500m 內才有', false],
      ['poi-sports', '500m 內沒有，1000m 內才有', false],
    ]);
    expect(overview.caution.map((row) => [row.layerId, row.note, row.positive])).toEqual([
      ['poi-nimby-facilities', '✓ 500m 內沒有', true],
      ['poi-fuel', '', false],
    ]);
  });

  it('缺捷運及 YouBike 只在未提供清單，未知 poi- 類別留在其他生活設施', () => {
    const { groups, missing, overview } = analyze([
      { layerId: 'poi-schools', title: '學校', counts: [2, 4, 8] },
      { layerId: 'poi-nimby-unmapped', title: '額外類別', counts: [0, 0, 1] },
    ]);
    expect(groups.map((group) => group.title)).toEqual(['醫療與教育', '其他']);
    expect(groups[1].rows[0]).toMatchObject({ title: '額外類別', caution: false });
    expect(missing).toContain('捷運出入口');
    expect(missing).toContain('YouBike 2.0 站點');
    expect(missing).not.toContain('學校與幼兒園');
    expect(missing).not.toContain('額外類別');
    expect(overview.headline).toBe('2 類生活設施中，1 類 500 公尺內就有，1 類要走遠一點');
    expect(overview.farther.map((row) => row.title)).toEqual(['額外類別']);
    expect(overview.caution).toEqual([]);
  });

  it('圖層都有資料但點數均是 0 時，尺度仍有效，需留意類以正向文案呈現', () => {
    const { overview, maximum } = analyze(PREVIEW_POINT.map((item) => ({ ...item, counts: [0, 0, 0] })));
    expect(maximum).toBe(0);
    expect(overview.headline).toBe('16 類生活設施中，0 類 500 公尺內就有，16 類要走遠一點');
    expect(overview.nearby).toHaveLength(0);
    expect(overview.farther).toHaveLength(16);
    expect(overview.farther.every((row) => row.note === '1500 公尺內沒有' && !row.positive)).toBe(true);
    expect(overview.caution.every((row) => row.note === '✓ 1500m 內都沒有' && row.positive)).toBe(true);
    expect(poiSegmentWidths(overview.caution[0], 'row', maximum)).toEqual([0, 0, 0]);
    expect(poiSegmentWidths(overview.caution[0], 'all', maximum)).toEqual([0, 0, 0]);
  });

  it.each([[undefined, 'hidden'], [null, 'loading'], [[], 'empty']] as const)('辨識資料狀態 %j 為 %s', (summary, status) => {
    expect(buildPoiRadiusChart(summary)).toEqual({ status });
  });
});

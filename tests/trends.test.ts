// @vitest-environment jsdom
import { createElement } from 'react';
import { renderToString } from 'react-dom/server';
import { describe, expect, it } from 'vitest';
import { createDistrictMarkerElement } from '../src/DistrictPriceCard';
import type { DistrictCardData } from '../src/districtCardConfig';
import { niceTicks } from '../src/trends/TrendsChart';
import { TrendsPage } from '../src/trends/TrendsPage';
import { latestSummary, trendsMeta, trendsPath } from '../src/trends/trendsData';
import type { CityTrends } from '../src/trends/trendsData';
import { createWorker } from '../worker/index';

const data: CityTrends = {
  cityId: 'taipei',
  cityName: '臺北市',
  generatedAt: '2026-12-24',
  minSample: 30,
  incompleteQuarter: '2026Q3',
  quarters: ['2025Q2', '2025Q3', '2025Q4', '2026Q1', '2026Q2', '2026Q3'],
  city: { median: [800000, 810000, 820000, 830000, 880000, 900000], count: [100, 100, 100, 100, 100, 40] },
  districts: [
    { name: '大安區', median: [1000000, null, null, null, 1100000, 1200000], count: [40, 9, 9, 9, 50, 31] },
    { name: '萬華區', median: [null, null, null, null, null, null], count: [5, 5, 5, 5, 5, 5] },
  ],
};

describe('房價走勢', () => {
  it('摘要略過未完整季、算年增；樣本不足的區沒有摘要', () => {
    expect(latestSummary(data, data.districts[0])).toMatchObject({ quarter: '2026Q2', median: 1100000, count: 50 });
    expect(latestSummary(data, data.districts[0])?.yoyPct).toBeCloseTo(10);
    expect(latestSummary(data, data.districts[1])).toBeNull();
    expect(trendsMeta('臺北市', data, '大安區').description).toContain('110.0 萬／坪');
  });

  it('刻度涵蓋資料範圍', () => {
    expect(niceTicks(0, 250, 3)).toEqual([0, 100, 200, 300]);
    expect(niceTicks(83, 91)[0]).toBeLessThanOrEqual(83);
  });

  it('頁面註明中位數與平均數差別、非估價、最新季未完整', () => {
    const html = renderToString(createElement(TrendsPage, { cityId: 'taipei', district: '大安區', data }));
    for (const text of ['中位數', '平均數', '不能直接對照', '每坪 3 萬元', '非估價', '未完整', '樣本不足', '加入比較']) expect(html).toContain(text);
    expect(html).toContain(trendsPath('taipei', '萬華區'));
  });

  it('沒有資料或沒有分區時仍可渲染', () => {
    expect(renderToString(createElement(TrendsPage, { cityId: 'keelung', district: null, data: null }))).toContain('目前沒有走勢資料');
    expect(renderToString(createElement(TrendsPage, { cityId: 'taipei', district: null, data: { ...data, districts: [] } }))).not.toContain('加入比較');
  });

  it('Worker：中文區名對到預渲染檔，不存在的區回 404', async () => {
    const asked: string[] = [];
    const ASSETS = {
      async fetch(request: Request) {
        const path = new URL(request.url).pathname;
        asked.push(path);
        return path.includes(encodeURIComponent('不存在')) ? new Response(null, { status: 404 }) : new Response('ok');
      },
    };
    const app = createWorker({});
    expect((await app.request(trendsPath('taipei', '大安區'), {}, { ASSETS })).status).toBe(200);
    expect(asked.at(-1)).toBe(`/trends/taipei/${encodeURIComponent('大安區')}.html`);
    expect((await app.request(trendsPath('taipei', '不存在區'), {}, { ASSETS })).status).toBe(404);
    const redirect = await app.request(`${trendsPath('taipei')}/`, {}, { ASSETS });
    expect(redirect.headers.get('location')).toBe('/trends/taipei');
  });

  it('地圖行政區卡片「看走勢」：滑到連結時卡片不收起', () => {
    const card = { district: '大安區', cityName: '臺北市', avgPriceWanPerPing: 100, sampleCount: 40, lowSample: false } as DistrictCardData;
    const { wrapper, button } = createDistrictMarkerElement(card, { onHoverStart() {}, onHoverEnd() {}, onClick() {} });
    const link = wrapper.querySelector('a') as HTMLAnchorElement;
    expect(link.getAttribute('href')).toBe(trendsPath('taipei', '大安區'));
    button.dispatchEvent(new MouseEvent('mouseenter'));
    button.dispatchEvent(new MouseEvent('mouseleave', { relatedTarget: link }));
    expect(button.classList.contains('is-active')).toBe(true);
    link.dispatchEvent(new MouseEvent('mouseleave', { relatedTarget: document.body }));
    expect(button.classList.contains('is-active')).toBe(false);
  });
});

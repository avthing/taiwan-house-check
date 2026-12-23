import { describe, expect, it } from 'vitest';
import {
  cityPoiLayers,
  districtBoundaryLayer,
  districtPriceLayer,
  pricePointsLayer,
  source18703,
  sourceOsm,
} from '../scripts/city-manifest-layers';
import { validateManifest } from '../worker/manifest';

const releaseId = 'r1';
const importedAt = '2026-01-01T00:00:00+08:00';
const priceSummary = {
  currentStats: { period: '本期', acceptedRows: 11 },
  priorStats: null,
} as unknown as Parameters<typeof districtPriceLayer>[0]['priceSummary'];

const poiLayers = (hasSource: boolean, cityName = '測試市') => cityPoiLayers({
  releaseId,
  cityName,
  importedAt,
  poiSummaryById: new Map([['poi-youbike', { taipeiCount: 0, rawCount: 0 }]]),
  youbike: { authority: '交通局', source: hasSource ? sourceOsm : null },
  busAuthority: '公車主管機關',
  parks: { usageNotice: '僅供參考', area: '全區', included: ['公園'], excluded: [], notes: () => '', sources: [sourceOsm] },
});

const boundary = districtBoundaryLayer({
  releaseId, cityName: '測試市', areaLabel: '測試市 2 行政區', file: 'test-districts.geojson', priceSummary, importedAt,
});
const price = districtPriceLayer({
  releaseId, title: '測試市均價', area: '測試市 2 行政區', priceSummary, importedAt, sources: [source18703],
});
const points = pricePointsLayer({
  releaseId,
  areaLabel: '測試市 2 行政區',
  summary: null,
  missingReason: { code: 'missing-price-points-raw', message: '缺門牌資料。' },
  importedAt,
  sources: [source18703],
});

describe('city-manifest-layers', () => {
  it('行政區界與區均價：有摘要即可用，沒有去年同期時標「無」', () => {
    expect(boundary).toMatchObject({ status: 'available', dataUrl: '/data/r1/test-districts.geojson' });
    expect(price).toMatchObject({ status: 'available', dataUrl: '/data/r1/district-price.geojson' });
    expect(price.coverage.notes).toBe('近 4 季（本期）有效住宅 11 筆；去年同 4 季（無）有效住宅 0 筆。');
  });

  it('逐棟成交缺摘要時帶出缺資料原因', () => {
    expect(points).toMatchObject({ status: 'unavailable', dataUrl: null, importedAt: null, reason: { code: 'missing-price-points-raw', message: '缺門牌資料。' } });
  });

  it('POI 圖層順序固定，缺摘要的標 missing-poi-raw，整組通過 validateManifest', () => {
    const poi = poiLayers(true);
    expect(poi.map((l) => l.id)).toEqual(['poi-youbike', 'poi-bus-stops', 'poi-medical', 'poi-stores', 'poi-parks', 'poi-fuel', 'poi-nimby-facilities']);
    expect(poi[0]).toMatchObject({ status: 'available', dataUrl: '/data/r1/poi/youbike.geojson', reason: null });
    expect(poi[1]).toMatchObject({ status: 'unavailable', dataUrl: null, reason: { code: 'missing-poi-raw' } });
    expect(validateManifest({ schemaVersion: 1, releaseId, layers: [boundary, price, points, ...poi] }, releaseId)).not.toBeNull();
  });

  it('YouBike 未開辦的城市即使有摘要也不提供資料，訊息帶該市名稱', () => {
    const [youbike] = poiLayers(false, '基隆市');
    expect(youbike).toMatchObject({ status: 'unavailable', dataUrl: null, importedAt: null, serviceType: 'none', sources: [] });
    expect(youbike.reason).toEqual({ code: 'youbike-not-operating', message: '基隆市 YouBike 系統尚未開辦，官方站點 feed 於基隆市站點數為 0，本圖層不適用。' });
    expect(youbike.coverage.notes).toBe('收錄基隆市內 0 站。');
    expect(poiLayers(false, '宜蘭縣')[0].reason?.message).toContain('宜蘭縣 YouBike');
  });
});

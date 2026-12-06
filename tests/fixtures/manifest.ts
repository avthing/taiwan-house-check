import type { LayerManifest } from '../../worker/manifest';

export function manifestFixture(releaseId = 'taipei-001'): LayerManifest {
  return {
    schemaVersion: 1,
    releaseId,
    layers: [{
      id: 'basemap',
      dataUrl: `/api/releases/${releaseId}/taipei.pmtiles`,
      status: 'available',
      reason: null,
      usageNotice: '僅供環境概覽，勿作為買賣或建築決策依據。',
      coverage: { area: '臺北市', includedCategories: ['道路'], excludedCategories: ['門牌'], notes: null },
      importedAt: '2026-12-06T12:00:00+08:00',
      serviceType: 'pmtiles',
      sources: [{
        sourceName: '合成測試資料',
        sourceUrl: null,
        licenseId: 'MIT',
        licenseUrl: 'https://example.test/license',
        sourceUpdatedAt: null,
        sourceVersion: null,
      }],
    }],
  };
}

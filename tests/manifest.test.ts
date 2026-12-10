import { describe, expect, it } from 'vitest';
import { validateManifest } from '../worker/manifest';
import { manifestFixture } from './fixtures/manifest';

describe('圖層清單驗證', () => {
  const id = 'taipei-001';

  it.each([
    ['根物件', [], ['schemaVersion', 'releaseId', 'layers']],
    ['圖層', ['layers', 0], ['id', 'dataUrl', 'status', 'reason', 'usageNotice', 'coverage', 'importedAt', 'serviceType', 'sources']],
    ['涵蓋範圍', ['layers', 0, 'coverage'], ['area', 'includedCategories', 'excludedCategories', 'notes']],
    ['來源', ['layers', 0, 'sources', 0], ['sourceName', 'sourceUrl', 'licenseId', 'licenseUrl', 'sourceUpdatedAt', 'sourceVersion']],
  ] as const)('%s缺少任一必填欄位即拒絕', (_name, path, fields) => {
    for (const field of fields) {
      const manifest = manifestFixture();
      let object: unknown = manifest;
      for (const key of path) object = (object as Record<string | number, unknown>)[key];
      delete (object as Record<string, unknown>)[field];
      expect(validateManifest(manifest, id), `缺少 ${field}`).toBeNull();
    }
  });

  it.each(['degraded', 'unavailable', 'unknown'] as const)('%s 必須提供代碼與繁中說明', (status) => {
    const manifest = manifestFixture();
    const layer = manifest.layers[0];
    layer.status = status;
    layer.dataUrl = null;
    layer.sources = [];
    layer.importedAt = null;
    expect(validateManifest(manifest, id)).toBeNull();
    layer.reason = { code: 'pending-review', message: '來源仍待查核。' };
    expect(validateManifest(manifest, id)).toEqual(manifest);
    expect(validateManifest({ ...manifest, layers: [{ ...layer, reason: { message: '來源仍待查核。' } }] }, id)).toBeNull();
    layer.reason.message = 'Unverified';
    expect(validateManifest(manifest, id)).toBeNull();
  });

  it('available 可使用 null 原因，來源更新與匯入日期各自呈現', () => {
    const manifest = manifestFixture();
    const layer = manifest.layers[0];
    expect(validateManifest(manifest, id)).toEqual(manifest);
    expect(layer.sources[0].sourceUpdatedAt).toBeNull();
    expect(layer.importedAt).toBe('2026-12-06T12:00:00+08:00');
    layer.importedAt = null;
    layer.sources[0].sourceUpdatedAt = '2026-11-30';
    expect(validateManifest(manifest, id)).toEqual(manifest);
    layer.sources[0].sourceUpdatedAt = '2026-02-30';
    expect(validateManifest(manifest, id)).toBeNull();
  });

  it.each([' ', 'For reference only.'])('拒絕無繁中用途說明 %j', (usageNotice) => {
    const manifest = manifestFixture();
    manifest.layers[0].usageNotice = usageNotice;
    expect(validateManifest(manifest, id)).toBeNull();
  });

  it('拒絕未知狀態、重複 ID 與未授權的公開檔案', () => {
    const manifest = manifestFixture();
    const layer = manifest.layers[0];
    expect(validateManifest({ ...manifest, layers: [{ ...layer, status: 'stale' }] }, id)).toBeNull();
    expect(validateManifest({ ...manifest, layers: [layer, layer] }, id)).toBeNull();
    layer.sources[0].licenseId = null;
    expect(validateManifest(manifest, id)).toBeNull();
  });

  it('拒絕跨版本、路徑逃逸與未核可的外部服務', () => {
    const manifest = manifestFixture();
    const layer = manifest.layers[0];
    expect(validateManifest(manifest, 'taipei-002')).toBeNull();
    for (const url of ['/data/taipei-002/taipei.pmtiles', `/data/${id}/../taipei.pmtiles`, 'https://example.test/wms']) {
      layer.dataUrl = url;
      expect(validateManifest(manifest, id)).toBeNull();
    }
    layer.serviceType = 'wms';
    expect(validateManifest(manifest, id, new Set(['https://example.test/wms']))).toEqual(manifest);
  });

  it('scoringDataUrl：同 release 版本化路徑通過，跨 release／路徑逃逸拒絕，null 可省略', () => {
    const manifest = manifestFixture();
    const layer = manifest.layers[0];
    layer.scoringDataUrl = `/data/${id}/hazard-fault.geojson`;
    expect(validateManifest(manifest, id)).toEqual(manifest);
    layer.scoringDataUrl = `/data/taipei-002/hazard-fault.geojson`;
    expect(validateManifest(manifest, id)).toBeNull();
    layer.scoringDataUrl = `/data/${id}/../hazard-fault.geojson`;
    expect(validateManifest(manifest, id)).toBeNull();
    layer.scoringDataUrl = null;
    expect(validateManifest(manifest, id)).toEqual(manifest);
    delete layer.scoringDataUrl;
    expect(validateManifest(manifest, id)).toEqual(manifest);
  });
});

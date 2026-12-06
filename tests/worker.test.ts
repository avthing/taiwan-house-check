import { describe, expect, it, vi } from 'vitest';
import worker, { createWorker } from '../worker';
import type { Bindings } from '../worker';
import { freeQuotaFixture } from './fixtures/free-quota';
import { manifestFixture } from './fixtures/manifest';

describe('發行版本與 API', () => {
  const id = 'taipei-001';
  const app = createWorker({ releaseId: id });

  it('GET /api/health 在初始未發布時仍回 200 JSON', async () => {
    const response = await worker.request('/api/health');
    expect(response.status).toBe(200);
    expect(await response.json()).toEqual({ status: 'ok' });
  });

  it('GET /api/layers 回 200 與 Git 選定的發行清單', async () => {
    const manifest = manifestFixture();
    const get = vi.fn().mockResolvedValue({ json: async () => manifest });
    const response = await app.request('/api/layers', {}, { RELEASES: { get }, FREE_QUOTA_EVIDENCE: JSON.stringify(freeQuotaFixture()) });
    expect(response.status).toBe(200);
    expect(response.headers.get('Cache-Control')).toBe('no-store');
    expect(await response.json()).toEqual(manifest);
    expect(get).toHaveBeenCalledExactlyOnceWith(`releases/${id}/manifest.json`);
  });

  it.each([null, {}, { releaseId: null }, { releaseId: '../other' }])('無效 Git 參照 %j 回 503 且不讀 R2', async (reference) => {
    const get = vi.fn();
    const response = await createWorker(reference).request('/api/layers', {}, { RELEASES: { get }, FREE_QUOTA_EVIDENCE: JSON.stringify(freeQuotaFixture()) });
    expect(response.status).toBe(503);
    expect(get).not.toHaveBeenCalled();
    expect(await response.json()).toEqual({ status: 'unavailable', reason: '目前未提供可用圖資。' });
  });

  const unavailable: [string, Bindings][] = [
    ['缺少 R2 綁定', {}],
    ['查無物件', { RELEASES: { get: vi.fn().mockResolvedValue(null) } }],
    ['無法存取', { RELEASES: { get: vi.fn().mockRejectedValue(new Error('fixture')) } }],
    ['JSON 損毀', { RELEASES: { get: vi.fn().mockResolvedValue({ json: async () => JSON.parse('{') }) } }],
    ['清單欄位錯誤', { RELEASES: { get: vi.fn().mockResolvedValue({ json: async () => ({ releaseId: id }) }) } }],
    ['清單版本不符', { RELEASES: { get: vi.fn().mockResolvedValue({ json: async () => manifestFixture('taipei-002') }) } }],
  ];

  it.each(unavailable)('%s 時圖層清單回 503', async (_name, bindings) => {
    const response = await app.request('/api/layers', {}, { ...bindings, FREE_QUOTA_EVIDENCE: JSON.stringify(freeQuotaFixture()) });
    expect(response.status).toBe(503);
    expect(response.headers.get('Cache-Control')).toBe('no-store');
  });
});

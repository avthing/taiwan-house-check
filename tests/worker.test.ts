import { describe, expect, it, vi } from 'vitest';
import worker, { createWorker } from '../worker';
import type { Bindings } from '../worker';
import { freeQuotaFixture } from './fixtures/free-quota';
import { manifestFixture } from './fixtures/manifest';

function mockAssets(handler: (input: Request | URL | string) => Promise<Response> | Response) {
  return { fetch: vi.fn(async (input: Request | URL | string) => handler(input)) };
}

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
    const assets = mockAssets(() => new Response(JSON.stringify(manifest), { status: 200 }));
    const response = await app.request('/api/layers', {}, { ASSETS: assets, FREE_QUOTA_EVIDENCE: JSON.stringify(freeQuotaFixture()) });
    expect(response.status).toBe(200);
    expect(response.headers.get('Cache-Control')).toBe('no-store');
    expect(response.headers.get('Content-Location')).toBe(`/data/${id}/manifest.json`);
    expect(await response.json()).toEqual(manifest);
    expect(assets.fetch).toHaveBeenCalledOnce();
    const calledRequest = assets.fetch.mock.calls[0][0] as Request;
    expect(new URL(calledRequest.url).pathname).toBe(`/data/${id}/manifest.json`);
  });

  it.each([null, {}, { releaseId: null }, { releaseId: '../other' }])('無效 Git 參照 %j 回 503 且不讀靜態資產', async (reference) => {
    const assets = mockAssets(() => new Response('ok'));
    const response = await createWorker(reference).request('/api/layers', {}, { ASSETS: assets, FREE_QUOTA_EVIDENCE: JSON.stringify(freeQuotaFixture()) });
    expect(response.status).toBe(503);
    expect(assets.fetch).not.toHaveBeenCalled();
    expect(await response.json()).toEqual({ status: 'unavailable', reason: '目前未提供可用圖資。' });
  });

  const unavailable: [string, Bindings][] = [
    ['缺少 ASSETS 綁定', {}],
    ['查無清單資產', { ASSETS: mockAssets(() => new Response(null, { status: 404 })) }],
    ['無法存取資產', { ASSETS: mockAssets(() => Promise.reject(new Error('fixture'))) }],
    ['JSON 損毀', { ASSETS: mockAssets(() => new Response('{', { status: 200 })) }],
    ['清單欄位錯誤', { ASSETS: mockAssets(() => new Response(JSON.stringify({ releaseId: id }), { status: 200 })) }],
    ['清單版本不符', { ASSETS: mockAssets(() => new Response(JSON.stringify(manifestFixture('taipei-002')), { status: 200 })) }],
  ];

  it.each(unavailable)('%s 時圖層清單回 503', async (_name, bindings) => {
    const response = await app.request('/api/layers', {}, { ...bindings, FREE_QUOTA_EVIDENCE: JSON.stringify(freeQuotaFixture()) });
    expect(response.status).toBe(503);
    expect(response.headers.get('Cache-Control')).toBe('no-store');
  });
});

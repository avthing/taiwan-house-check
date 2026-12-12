import { describe, expect, it, vi } from 'vitest';
import { createWorker } from '../worker';
import { WMS_HEALTH_CANARIES, handleWmsHealth, pngHasVisiblePixels } from '../worker/wms-health';
import type { WmsCacheStore } from '../worker/wms-proxy';
import { blankPng, contentPng } from './fixtures/png';

const pngResponse = (bytes: Uint8Array) => new Response(bytes as BodyInit, { status: 200, headers: { 'Content-Type': 'image/png' } });

function memoryCache(): WmsCacheStore {
  const store = new Map<string, Response>();
  return {
    async match(request) { return store.get(request.url)?.clone(); },
    async put(request, response) { store.set(request.url, response.clone()); },
  };
}

describe('pngHasVisiblePixels', () => {
  it('全透明 PNG 回傳 false', async () => {
    expect(await pngHasVisiblePixels(blankPng())).toBe(false);
  });
  it('只要有一個非透明像素就回傳 true', async () => {
    expect(await pngHasVisiblePixels(contentPng())).toBe(true);
  });
  it('不是 PNG 的內容回傳 false', async () => {
    expect(await pngHasVisiblePixels(new Uint8Array([1, 2, 3]))).toBe(false);
  });
});

describe('GET /api/wms/gsmma/health', () => {
  const layerId = 'soil-liquefaction';

  it('上游回全透明圖：標為失效（blank）', async () => {
    const fetcher = vi.fn(async () => pngResponse(blankPng()));
    const app = createWorker({ releaseId: 'taipei-20261206' });
    const res = await app.request('http://127.0.0.1:8787/api/wms/gsmma/health', {}, { WMS_FETCH: fetcher, WMS_CACHE: null });
    expect(res.status).toBe(200);
    const body = await res.json() as { layers: Record<string, { ok: boolean; reason: string }> };
    expect(body.layers[layerId]).toEqual({ ok: false, reason: 'blank' });
  });

  it('上游有圖：標為正常，且哨兵請求固定打地調所指定圖層與範圍', async () => {
    const fetcher = vi.fn(async (_url: string) => pngResponse(contentPng()));
    const res = await handleWmsHealth(fetcher, null);
    const body = await res.json() as { layers: Record<string, { ok: boolean; reason: string }> };
    expect(body.layers[layerId]).toEqual({ ok: true, reason: 'ok' });
    const url = new URL(fetcher.mock.calls[0][0]);
    expect(url.origin + url.pathname).toBe('https://geomap.gsmma.gov.tw/mapguide/mapagent/mapagent.fcgi');
    expect(url.searchParams.get('LAYERS')).toBe(WMS_HEALTH_CANARIES[layerId].layer);
    expect(url.searchParams.get('BBOX')).toBe(WMS_HEALTH_CANARIES[layerId].bbox);
  });

  it('上游連不上或回非 PNG：標為失效', async () => {
    const down = await handleWmsHealth(vi.fn(async () => { throw new Error('boom'); }), null);
    expect((await down.json() as { layers: Record<string, { reason: string }> }).layers[layerId].reason).toBe('unreachable');

    const html = await handleWmsHealth(vi.fn(async () => new Response('<html/>', { status: 200, headers: { 'Content-Type': 'text/html' } })), null);
    expect((await html.json() as { layers: Record<string, { reason: string }> }).layers[layerId].reason).toBe('invalid-response');
  });

  it('失效時在 Worker 日誌留警告', async () => {
    const warn = vi.spyOn(console, 'warn').mockImplementation(() => {});
    await handleWmsHealth(vi.fn(async () => pngResponse(blankPng())), null);
    expect(warn).toHaveBeenCalledWith(expect.stringContaining('soil-liquefaction'));
    warn.mockRestore();
  });

  it('結果快取：第二次請求不再打上游', async () => {
    const fetcher = vi.fn(async () => pngResponse(contentPng()));
    const cache = memoryCache();
    await handleWmsHealth(fetcher, cache);
    const second = await handleWmsHealth(fetcher, cache);
    expect(fetcher).toHaveBeenCalledTimes(1);
    expect(second.headers.get('Cache-Control')).toContain('max-age=300');
  });
});

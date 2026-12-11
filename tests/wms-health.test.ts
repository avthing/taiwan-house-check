import { deflateSync } from 'node:zlib';
import { describe, expect, it, vi } from 'vitest';
import { createWorker } from '../worker';
import { WMS_HEALTH_CANARIES, handleWmsHealth, pngHasVisiblePixels } from '../worker/wms-health';
import type { WmsCacheStore } from '../worker/wms-proxy';

/** 組一張 RGBA8 PNG（chunk CRC 填 0，解析端不驗 CRC）。pixel(x,y) 回傳 [r,g,b,a]。 */
function makePng(width: number, height: number, pixel: (x: number, y: number) => number[]): Uint8Array {
  const rows: number[] = [];
  for (let y = 0; y < height; y += 1) {
    rows.push(0);
    for (let x = 0; x < width; x += 1) rows.push(...pixel(x, y));
  }
  const chunk = (type: string, body: Uint8Array) => {
    const out = new Uint8Array(12 + body.length);
    const view = new DataView(out.buffer);
    view.setUint32(0, body.length);
    out.set(new TextEncoder().encode(type), 4);
    out.set(body, 8);
    return out;
  };
  const ihdr = new Uint8Array(13);
  const ihdrView = new DataView(ihdr.buffer);
  ihdrView.setUint32(0, width);
  ihdrView.setUint32(4, height);
  ihdr[8] = 8;
  ihdr[9] = 6;
  const parts = [
    new Uint8Array([0x89, 0x50, 0x4e, 0x47, 0x0d, 0x0a, 0x1a, 0x0a]),
    chunk('IHDR', ihdr),
    chunk('IDAT', new Uint8Array(deflateSync(Buffer.from(rows)))),
    chunk('IEND', new Uint8Array(0)),
  ];
  const png = new Uint8Array(parts.reduce((n, p) => n + p.length, 0));
  let at = 0;
  for (const p of parts) {
    png.set(p, at);
    at += p.length;
  }
  return png;
}

const blankPng = () => makePng(64, 64, () => [0, 0, 0, 0]);
const contentPng = () => makePng(64, 64, (x, y) => (x === 10 && y === 20 ? [229, 57, 53, 255] : [0, 0, 0, 0]));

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

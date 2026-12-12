import { describe, expect, it, vi } from 'vitest';
import { createWorker } from '../worker';
import {
  GSMMA_ALLOWED_LAYERS,
  GSMMA_WMS_UPSTREAM,
  WMS_BLANK_CACHE_TTL_SECONDS,
  WMS_CACHE_TTL_SECONDS,
  buildValidatedGsmmaUrl,
  proxyGsmmaWms,
} from '../worker/wms-proxy';
import type { WmsCacheStore } from '../worker/wms-proxy';
import { blankPng, contentPng, makePng } from './fixtures/png';

function validQuery(overrides: Record<string, string> = {}) {
  const params = new URLSearchParams({
    SERVICE: 'WMS',
    VERSION: '1.3.0',
    REQUEST: 'GetMap',
    LAYERS: 'WMS/25K_Geomap_fault_2021',
    STYLES: '',
    CRS: 'EPSG:3857',
    BBOX: '13510000,2865000,13560000,2915000',
    WIDTH: '256',
    HEIGHT: '256',
    FORMAT: 'image/png',
    TRANSPARENT: 'TRUE',
    ...overrides,
  });
  return `http://127.0.0.1:8787/api/wms/gsmma?${params.toString()}`;
}

describe('地調所 WMS 代理安全與座標轉換（3.2）', () => {
  it('合法 EPSG:3857 請求固定轉發至 geomap.gsmma.gov.tw，換算為 EPSG:4326 且不轉發 Cookie 與授權標頭', async () => {
    const pngBytes = new Uint8Array([0x89, 0x50, 0x4e, 0x47, 0x0d, 0x0a, 0x1a, 0x0a]);
    const fetcher = vi.fn(async () => new Response(pngBytes, {
      status: 200,
      headers: { 'Content-Type': 'image/png' },
    }));

    const app = createWorker({ releaseId: 'taipei-20261206' });
    const reqUrl = validQuery({ LAYERS: 'WMS/Geomap_Envi_Soil_liquefatcion_2021' });
    const res = await app.request(reqUrl, {
      headers: {
        Cookie: 'session=secret-cookie',
        Authorization: 'Bearer secret-token',
      },
    }, { WMS_FETCH: fetcher });

    expect(res.status).toBe(200);
    expect(res.headers.get('Content-Type')).toBe('image/png');
    expect(fetcher).toHaveBeenCalledOnce();

    const [forwardedUrl, init] = fetcher.mock.calls[0] as unknown as [string, RequestInit];
    const parsed = new URL(forwardedUrl);
    expect(parsed.origin + parsed.pathname).toBe(GSMMA_WMS_UPSTREAM);
    expect(parsed.host).toBe('geomap.gsmma.gov.tw');
    expect(parsed.searchParams.get('CRS')).toBe('EPSG:4326');
    expect(parsed.searchParams.get('LAYERS')).toBe('WMS/Geomap_Envi_Soil_liquefatcion_2021');

    // 確認座標已換算為台北附近合理 lat,lon 範圍
    const [minLat, minLon, maxLat, maxLon] = parsed.searchParams.get('BBOX')!.split(',').map(Number);
    expect(minLat).toBeGreaterThan(24.5);
    expect(maxLat).toBeLessThan(25.6);
    expect(minLon).toBeGreaterThan(121.0);
    expect(maxLon).toBeLessThan(122.0);

    // 確認完全未轉發 Cookie 與 Authorization
    const forwardedHeaders = new Headers(init?.headers);
    expect(forwardedHeaders.get('Cookie')).toBeNull();
    expect(forwardedHeaders.get('Authorization')).toBeNull();
  });

  it('白名單三個圖層皆可通過驗證', () => {
    for (const layer of GSMMA_ALLOWED_LAYERS) {
      const result = buildValidatedGsmmaUrl(validQuery({ LAYERS: layer }));
      expect(result.ok, layer).toBe(true);
    }
  });

  it('拒絕非白名單圖層（回 403 且不呼叫上游）', async () => {
    const fetcher = vi.fn();
    const res = await proxyGsmmaWms(validQuery({ LAYERS: 'WMS/500K_Geomap_fault_2000' }), fetcher);
    expect(res.status).toBe(403);
    expect(fetcher).not.toHaveBeenCalled();
  });

  it.each(['GetCapabilities', 'GetFeatureInfo', 'DescribeLayer'])('拒絕非 GetMap 的 REQUEST=%s（回 403）', async (reqType) => {
    const fetcher = vi.fn();
    const res = await proxyGsmmaWms(validQuery({ REQUEST: reqType }), fetcher);
    expect(res.status).toBe(403);
    expect(fetcher).not.toHaveBeenCalled();
  });

  it.each([
    ['嘗試指定其他主機 target', { target: 'https://evil.example/wms' }],
    ['嘗試指定 url 參數', { url: 'http://169.254.169.254/latest/meta-data/' }],
    ['嘗試帶額外未知參數', { foo: 'bar' }],
    ['無效 CRS', { CRS: 'EPSG:3826' }],
    ['無效 FORMAT', { FORMAT: 'image/svg+xml' }],
    ['無效尺寸', { WIDTH: '4096' }],
    ['無效 BBOX 順序', { BBOX: '13560000,2865000,13510000,2915000' }],
  ])('拒絕非法參數：%s（回 400 且不呼叫上游）', async (_label, overrides) => {
    const fetcher = vi.fn();
    const res = await proxyGsmmaWms(validQuery(overrides), fetcher);
    expect(res.status).toBe(400);
    expect(fetcher).not.toHaveBeenCalled();
  });

  it('快取命中時不再呼叫上游，並回傳 24 小時 Cache-Control 與正確圖磚內容', async () => {
    const store = new Map<string, { status: number; headers: [string, string][]; body: ArrayBuffer }>();
    const fakeCache: WmsCacheStore = {
      async match(request: Request) {
        const saved = store.get(request.url);
        if (!saved) return undefined;
        return new Response(saved.body.slice(0), { status: saved.status, headers: saved.headers });
      },
      async put(request: Request, response: Response) {
        store.set(request.url, {
          status: response.status,
          headers: [...response.headers.entries()],
          body: await response.arrayBuffer(),
        });
      },
    };

    const pngBytes = new Uint8Array([0x89, 0x50, 0x4e, 0x47, 0x0d, 0x0a, 0x1a, 0x0a, 0x01, 0x02]);
    const fetcher = vi.fn(async () => new Response(pngBytes, {
      status: 200,
      headers: { 'Content-Type': 'image/png' },
    }));

    const url = validQuery({ WIDTH: '512', HEIGHT: '512' });
    const first = await proxyGsmmaWms(url, fetcher, fakeCache);
    expect(first.status).toBe(200);
    expect(first.headers.get('Cache-Control')).toBe(`public, max-age=${WMS_CACHE_TTL_SECONDS}`);
    expect(first.headers.get('X-Wms-Cache')).toBe('MISS');
    expect(fetcher).toHaveBeenCalledTimes(1);

    // 第二次相同查詢（鍵為驗證後的上游 URL）必須直接命中快取、不再呼叫上游
    const second = await proxyGsmmaWms(url, fetcher, fakeCache);
    expect(second.status).toBe(200);
    expect(second.headers.get('Cache-Control')).toBe(`public, max-age=${WMS_CACHE_TTL_SECONDS}`);
    expect(second.headers.get('X-Wms-Cache')).toBe('HIT');
    expect(new Uint8Array(await second.arrayBuffer())).toEqual(pngBytes);
    expect(fetcher).toHaveBeenCalledTimes(1);
  });
});

describe('圖磚快取 TTL：全透明圖磚短快取，避免上游恢復後長時間吐空白圖', () => {
  function memoryCache(): WmsCacheStore {
    const store = new Map<string, Response>();
    return {
      async match(request) { return store.get(request.url)?.clone(); },
      async put(request, response) { store.set(request.url, response.clone()); },
    };
  }
  const png = (bytes: Uint8Array) => new Response(bytes as BodyInit, { status: 200, headers: { 'Content-Type': 'image/png' } });

  it('全透明圖磚：寫入與命中都只有短 TTL（600 秒）', async () => {
    const cache = memoryCache();
    const fetcher = vi.fn(async () => png(blankPng()));
    const first = await proxyGsmmaWms(validQuery(), fetcher, cache);
    expect(first.headers.get('Cache-Control')).toBe(`public, max-age=${WMS_BLANK_CACHE_TTL_SECONDS}`);
    const second = await proxyGsmmaWms(validQuery(), fetcher, cache);
    expect(second.headers.get('X-Wms-Cache')).toBe('HIT');
    expect(second.headers.get('Cache-Control')).toBe(`public, max-age=${WMS_BLANK_CACHE_TTL_SECONDS}`);
    expect(fetcher).toHaveBeenCalledTimes(1);
  });

  it('有內容的小圖磚：維持 24 小時', async () => {
    const res = await proxyGsmmaWms(validQuery(), vi.fn(async () => png(contentPng())), memoryCache());
    expect(res.headers.get('Cache-Control')).toBe(`public, max-age=${WMS_CACHE_TTL_SECONDS}`);
  });

  it('超過 4KB 的圖磚不解碼，直接 24 小時', async () => {
    const big = makePng(256, 256, (x, y) => [(x * 7) % 256, (y * 13) % 256, (x + y) % 256, 255]);
    expect(big.length).toBeGreaterThan(4096);
    const res = await proxyGsmmaWms(validQuery(), vi.fn(async () => png(big)), memoryCache());
    expect(res.headers.get('Cache-Control')).toBe(`public, max-age=${WMS_CACHE_TTL_SECONDS}`);
  });
});

import { pngVisibility } from './png-visibility';

/** 經濟部地質調查及礦業管理中心（地調所）公開 WMS 固定端點。 */
export const GSMMA_WMS_UPSTREAM = 'https://geomap.gsmma.gov.tw/mapguide/mapagent/mapagent.fcgi';

/** 核可代理的白名單 WMS 圖層名稱（來自 2026-12-07 實測 GetCapabilities）。 */
export const GSMMA_ALLOWED_LAYERS = new Set([
  'WMS/25K_Geomap_fault_2021',
  'WMS/Sensitive_area_fault',
  'WMS/Geomap_Envi_Soil_liquefatcion_2021',
]);

/** 僅允許轉發的 GetMap 查詢參數白名單。 */
const ALLOWED_QUERY_KEYS = new Set([
  'SERVICE',
  'VERSION',
  'REQUEST',
  'LAYERS',
  'STYLES',
  'CRS',
  'BBOX',
  'WIDTH',
  'HEIGHT',
  'FORMAT',
  'TRANSPARENT',
]);

const WEB_MERCATOR_HALF_WORLD = 20_037_508.342789244;

export type UpstreamFetcher = (input: string, init?: RequestInit) => Promise<Response>;

/** 最小快取介面（相容 Cloudflare Workers caches.default 與測試假快取）。 */
export type WmsCacheStore = {
  match(request: Request): Promise<Response | undefined>;
  put(request: Request, response: Response): Promise<void>;
};

/** WMS 圖磚快取 TTL（24 小時）。 */
export const WMS_CACHE_TTL_SECONDS = 86_400;

/**
 * 全透明圖磚的快取 TTL（10 分鐘）。
 * 上游圖層失效時會回 200＋全透明圖；若與正常圖磚一樣快取 24 小時，上游恢復後
 * 邊緣與瀏覽器仍會吐出舊的空白圖長達一天。範圍外（山區）的空白圖磚本來就常見，
 * 縮短 TTL 只多幾次上游請求，代價可接受。
 */
export const WMS_BLANK_CACHE_TTL_SECONDS = 600;

/** 只對小檔案解碼判斷是否全透明（512px 全透明約 1.1KB），避免在 Worker 內解壓大圖耗 CPU。 */
const BLANK_CHECK_MAX_BYTES = 4096;

async function cacheTtlFor(bytes: ArrayBuffer): Promise<number> {
  if (bytes.byteLength > BLANK_CHECK_MAX_BYTES) return WMS_CACHE_TTL_SECONDS;
  try {
    return (await pngVisibility(new Uint8Array(bytes))) === 'blank'
      ? WMS_BLANK_CACHE_TTL_SECONDS
      : WMS_CACHE_TTL_SECONDS;
  } catch {
    return WMS_CACHE_TTL_SECONDS;
  }
}

function resolveDefaultWmsCache(): WmsCacheStore | null {
  const g = globalThis as unknown as { caches?: { default?: WmsCacheStore } };
  return g.caches?.default ?? null;
}

/** 將 EPSG:3857（Web Mercator 公尺）BBOX 轉為 WMS 1.3.0 EPSG:4326（minLat,minLon,maxLat,maxLon）。 */
export function convert3857BboxTo4326LatLon(minX: number, minY: number, maxX: number, maxY: number): string {
  const xToLon = (x: number) => (x / WEB_MERCATOR_HALF_WORLD) * 180;
  const yToLat = (y: number) => (Math.atan(Math.exp((y / WEB_MERCATOR_HALF_WORLD) * Math.PI)) * 360) / Math.PI - 90;

  const minLon = Math.max(-180, Math.min(180, xToLon(minX)));
  const maxLon = Math.max(-180, Math.min(180, xToLon(maxX)));
  const minLat = Math.max(-85.05112878, Math.min(85.05112878, yToLat(minY)));
  const maxLat = Math.max(-85.05112878, Math.min(85.05112878, yToLat(maxY)));
  return `${minLat.toFixed(6)},${minLon.toFixed(6)},${maxLat.toFixed(6)},${maxLon.toFixed(6)}`;
}

function errorJson(status: number, code: string, message: string): Response {
  return new Response(JSON.stringify({ error: code, message }), {
    status,
    headers: {
      'Content-Type': 'application/json; charset=utf-8',
      'Cache-Control': 'no-store',
    },
  });
}

/** 驗證並建構轉發至地調所的固定安全 GetMap URL；不合規則回傳錯誤 Response。 */
export function buildValidatedGsmmaUrl(requestUrl: string): { ok: true; url: string } | { ok: false; response: Response } {
  let parsed: URL;
  try {
    parsed = new URL(requestUrl);
  } catch {
    return { ok: false, response: errorJson(400, 'invalid-url', '請求網址格式錯誤。') };
  }

  const normalized = new Map<string, string>();
  for (const [rawKey, value] of parsed.searchParams.entries()) {
    const key = rawKey.toUpperCase();
    if (!ALLOWED_QUERY_KEYS.has(key)) {
      return { ok: false, response: errorJson(400, 'disallowed-param', `不允許的查詢參數：${rawKey}`) };
    }
    if (normalized.has(key)) {
      return { ok: false, response: errorJson(400, 'duplicate-param', `重複的查詢參數：${key}`) };
    }
    normalized.set(key, value);
  }

  if ((normalized.get('SERVICE') ?? '').toUpperCase() !== 'WMS') {
    return { ok: false, response: errorJson(400, 'invalid-service', 'SERVICE 必須為 WMS。') };
  }
  if (normalized.get('VERSION') !== '1.3.0') {
    return { ok: false, response: errorJson(400, 'invalid-version', 'VERSION 必須為 1.3.0。') };
  }
  if (normalized.get('REQUEST') !== 'GetMap') {
    return { ok: false, response: errorJson(403, 'disallowed-request', '僅允許 GetMap 請求。') };
  }

  const layer = normalized.get('LAYERS') ?? '';
  if (!GSMMA_ALLOWED_LAYERS.has(layer)) {
    return { ok: false, response: errorJson(403, 'disallowed-layer', '請求圖層不在白名單內。') };
  }

  const styles = normalized.get('STYLES') ?? '';
  if (styles.length > 64 || !/^[a-zA-Z0-9._-]*$/.test(styles)) {
    return { ok: false, response: errorJson(400, 'invalid-styles', 'STYLES 參數無效。') };
  }

  const crs = (normalized.get('CRS') ?? '').toUpperCase();
  if (crs !== 'EPSG:3857' && crs !== 'EPSG:4326') {
    return { ok: false, response: errorJson(400, 'invalid-crs', 'CRS 僅允許 EPSG:3857 或 EPSG:4326。') };
  }

  const rawBbox = normalized.get('BBOX') ?? '';
  const bboxParts = rawBbox.split(',').map((part) => Number(part.trim()));
  if (bboxParts.length !== 4 || bboxParts.some((n) => !Number.isFinite(n))) {
    return { ok: false, response: errorJson(400, 'invalid-bbox', 'BBOX 格式無效。') };
  }
  const [a, b, c, d] = bboxParts;
  if (a >= c || b >= d) {
    return { ok: false, response: errorJson(400, 'invalid-bbox', 'BBOX 範圍上下界順序無效。') };
  }

  let upstreamBbox: string;
  if (crs === 'EPSG:3857') {
    upstreamBbox = convert3857BboxTo4326LatLon(a, b, c, d);
  } else {
    if (a < -90 || c > 90 || b < -180 || d > 180) {
      return { ok: false, response: errorJson(400, 'invalid-bbox', 'EPSG:4326 BBOX 超出合理經緯度範圍。') };
    }
    upstreamBbox = `${a},${b},${c},${d}`;
  }

  const width = Number(normalized.get('WIDTH'));
  const height = Number(normalized.get('HEIGHT'));
  if (!Number.isInteger(width) || width < 1 || width > 1024 || !Number.isInteger(height) || height < 1 || height > 1024) {
    return { ok: false, response: errorJson(400, 'invalid-size', 'WIDTH 與 HEIGHT 必須為 1 至 1024 的整數。') };
  }

  const format = (normalized.get('FORMAT') ?? '').toLowerCase();
  if (format !== 'image/png') {
    return { ok: false, response: errorJson(400, 'invalid-format', 'FORMAT 僅允許 image/png。') };
  }

  const transparent = (normalized.get('TRANSPARENT') ?? 'TRUE').toUpperCase();
  if (transparent !== 'TRUE' && transparent !== 'FALSE') {
    return { ok: false, response: errorJson(400, 'invalid-transparent', 'TRANSPARENT 僅允許 TRUE 或 FALSE。') };
  }

  // 上游地調所僅支援 EPSG:4326（1.3.0 軸序為 lat,lon），主機永遠固定為 GSMMA_WMS_UPSTREAM
  const upstreamParams = new URLSearchParams({
    SERVICE: 'WMS',
    VERSION: '1.3.0',
    REQUEST: 'GetMap',
    LAYERS: layer,
    STYLES: styles,
    CRS: 'EPSG:4326',
    BBOX: upstreamBbox,
    WIDTH: String(width),
    HEIGHT: String(height),
    FORMAT: 'image/png',
    TRANSPARENT: transparent,
  });

  return { ok: true, url: `${GSMMA_WMS_UPSTREAM}?${upstreamParams.toString()}` };
}

/** 同源代理地調所 WMS GetMap：固定主機、嚴格白名單、絕不轉發 Cookie 與授權標頭，並以 Cache API 快取 24 小時。 */
export async function proxyGsmmaWms(
  requestUrl: string,
  fetcher: UpstreamFetcher = (input, init) => fetch(input, init),
  cacheOverride?: WmsCacheStore | null,
): Promise<Response> {
  const validated = buildValidatedGsmmaUrl(requestUrl);
  if (!validated.ok) return validated.response;

  const cache = cacheOverride === undefined ? resolveDefaultWmsCache() : cacheOverride;
  const cacheKey = new Request(validated.url, { method: 'GET' });

  if (cache) {
    try {
      const cached = await cache.match(cacheKey);
      if (cached) {
        const hitHeaders = new Headers(cached.headers);
        // 沿用寫入時決定的 Cache-Control（全透明圖磚為短 TTL），不可再覆寫成 24 小時。
        if (!hitHeaders.has('Cache-Control')) hitHeaders.set('Cache-Control', `public, max-age=${WMS_CACHE_TTL_SECONDS}`);
        hitHeaders.set('X-Content-Type-Options', 'nosniff');
        hitHeaders.set('X-Wms-Cache', 'HIT');
        return new Response(cached.body, {
          status: cached.status,
          headers: hitHeaders,
        });
      }
    } catch {
      // 快取讀取異常時降級回上游抓取，不影響圖磚回應
    }
  }

  let upstreamResponse: Response;
  try {
    // 刻意不轉發任何來自瀏覽器的 Cookie、Authorization 或其他標頭
    upstreamResponse = await fetcher(validated.url, {
      method: 'GET',
      headers: { Accept: 'image/png' },
    });
  } catch {
    return errorJson(502, 'upstream-unreachable', '無法連線至地調所圖磚服務。');
  }

  const contentType = upstreamResponse.headers.get('Content-Type') ?? '';
  if (!upstreamResponse.ok || !contentType.toLowerCase().startsWith('image/png')) {
    return errorJson(502, 'upstream-invalid-response', '地調所回傳非預期的圖磚回應。');
  }

  const bodyBytes = await upstreamResponse.arrayBuffer();
  const ttl = await cacheTtlFor(bodyBytes);
  const baseHeaders = {
    'Content-Type': 'image/png',
    'Cache-Control': `public, max-age=${ttl}`,
    'X-Content-Type-Options': 'nosniff',
  };

  if (cache) {
    try {
      await cache.put(
        cacheKey,
        new Response(bodyBytes.slice(0), { status: 200, headers: baseHeaders }),
      );
    } catch {
      // 快取寫入失敗不阻斷回應
    }
  }

  return new Response(bodyBytes, {
    status: 200,
    headers: {
      ...baseHeaders,
      'X-Wms-Cache': 'MISS',
    },
  });
}

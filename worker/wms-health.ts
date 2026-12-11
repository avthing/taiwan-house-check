import { pngVisibility } from './png-visibility';
import { GSMMA_WMS_UPSTREAM } from './wms-proxy';
import type { UpstreamFetcher, WmsCacheStore } from './wms-proxy';

/**
 * 上游 WMS 健康檢查。
 *
 * 地調所圖層壞掉時不會報錯，而是回 HTTP 200 加全透明 PNG，瀏覽器端的 error 事件偵測不到。
 * 這裡以「哨兵圖磚」判斷：對一塊必定有資料的範圍取一張圖，整張全透明就視為上游失效。
 * 單張一般圖磚全透明可能只是範圍外（山區），不能拿來判斷，所以只看哨兵。
 */

export type WmsHealthReason = 'ok' | 'blank' | 'unreachable' | 'invalid-response';

export type WmsHealthEntry = { ok: boolean; reason: WmsHealthReason };

export type WmsHealthReport = {
  checkedAt: string;
  layers: Record<string, WmsHealthEntry>;
};

/** 以「前端圖層 ID」為鍵；bbox 為 EPSG:4326 的 minLat,minLon,maxLat,maxLon（WMS 1.3.0 軸序）。 */
export const WMS_HEALTH_CANARIES: Record<string, { layer: string; bbox: string }> = {
  // 大臺北盆地：初級土壤液化潛勢必有大面積圖斑
  'soil-liquefaction': {
    layer: 'WMS/Geomap_Envi_Soil_liquefatcion_2021',
    bbox: '24.90,121.40,25.15,121.65',
  },
};

/** 健康檢查結果快取時間（秒）；前端輪詢頻率與此對齊。 */
export const WMS_HEALTH_TTL_SECONDS = 300;

const WMS_HEALTH_FETCH_TIMEOUT_MS = 8_000;
/** 非 RGBA8 的 PNG 無法逐位元判斷時，改以檔案大小判斷（全透明 512px 約 1.1KB）。 */
const BLANK_SIZE_FALLBACK_BYTES = 2048;

/** PNG 是否含任何可見內容；全透明或不是有效 PNG 回傳 false。 */
export async function pngHasVisiblePixels(bytes: Uint8Array): Promise<boolean> {
  const result = await pngVisibility(bytes);
  if (result === 'visible') return true;
  if (result === 'unsupported') return bytes.length > BLANK_SIZE_FALLBACK_BYTES;
  return false;
}

function canaryUrl(layer: string, bbox: string): string {
  const params = new URLSearchParams({
    SERVICE: 'WMS',
    VERSION: '1.3.0',
    REQUEST: 'GetMap',
    LAYERS: layer,
    STYLES: '',
    CRS: 'EPSG:4326',
    BBOX: bbox,
    WIDTH: '512',
    HEIGHT: '512',
    FORMAT: 'image/png',
    TRANSPARENT: 'TRUE',
  });
  return `${GSMMA_WMS_UPSTREAM}?${params.toString()}`;
}

async function checkCanary(fetcher: UpstreamFetcher, layer: string, bbox: string): Promise<WmsHealthEntry> {
  let response: Response;
  try {
    response = await fetcher(canaryUrl(layer, bbox), {
      method: 'GET',
      headers: { Accept: 'image/png' },
      signal: AbortSignal.timeout(WMS_HEALTH_FETCH_TIMEOUT_MS),
    });
  } catch {
    return { ok: false, reason: 'unreachable' };
  }
  const contentType = response.headers.get('Content-Type') ?? '';
  if (!response.ok || !contentType.toLowerCase().startsWith('image/png')) {
    return { ok: false, reason: 'invalid-response' };
  }
  const visible = await pngHasVisiblePixels(new Uint8Array(await response.arrayBuffer()));
  return visible ? { ok: true, reason: 'ok' } : { ok: false, reason: 'blank' };
}

/** 對所有哨兵圖磚做一次即時檢查（不經圖磚快取）。 */
export async function checkWmsHealth(fetcher: UpstreamFetcher): Promise<WmsHealthReport> {
  const entries = await Promise.all(
    Object.entries(WMS_HEALTH_CANARIES).map(async ([layerId, canary]) => (
      [layerId, await checkCanary(fetcher, canary.layer, canary.bbox)] as const
    )),
  );
  return { checkedAt: new Date().toISOString(), layers: Object.fromEntries(entries) };
}

const HEALTH_CACHE_KEY = 'https://wms-health.local/gsmma/v1';

function resolveDefaultCache(): WmsCacheStore | null {
  const g = globalThis as unknown as { caches?: { default?: WmsCacheStore } };
  return g.caches?.default ?? null;
}

/** 回傳健康檢查 JSON；結果快取 5 分鐘，失效時在 Worker 日誌留一筆警告（每次重新檢查才記）。 */
export async function handleWmsHealth(
  fetcher: UpstreamFetcher = (input, init) => fetch(input, init),
  cacheOverride?: WmsCacheStore | null,
): Promise<Response> {
  const cache = cacheOverride === undefined ? resolveDefaultCache() : cacheOverride;
  const cacheKey = new Request(HEALTH_CACHE_KEY, { method: 'GET' });
  if (cache) {
    try {
      const cached = await cache.match(cacheKey);
      if (cached) return cached;
    } catch {
      // 快取讀取失敗時直接重新檢查
    }
  }

  const report = await checkWmsHealth(fetcher);
  for (const [layerId, entry] of Object.entries(report.layers)) {
    if (!entry.ok) console.warn(`[wms-health] ${layerId} 上游 WMS 失效（${entry.reason}），前端將改用自有資料`);
  }

  const headers = {
    'Content-Type': 'application/json; charset=utf-8',
    'Cache-Control': `public, max-age=${WMS_HEALTH_TTL_SECONDS}`,
  };
  const body = JSON.stringify(report);
  if (cache) {
    try {
      await cache.put(cacheKey, new Response(body, { status: 200, headers }));
    } catch {
      // 快取寫入失敗不阻斷回應
    }
  }
  return new Response(body, { status: 200, headers });
}

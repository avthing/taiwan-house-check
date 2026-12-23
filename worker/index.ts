import { Hono } from 'hono';
import type { Context } from 'hono';
import release from '../release.json';
import { handleAnalytics } from './analytics';
import type { AnalyticsEnv } from './analytics';
import { evaluateFreeQuota, readFreeQuotaEvidence } from './free-quota';
import { handleFeedback } from './feedback';
import type { FeedbackEnv } from './feedback';
import { releaseIdSchema, validateManifest } from './manifest';
import {
  applyPmtilesCorsHeaders,
  isLogicalPmtilesFilename,
  pmtilesErrorResponse,
  serveLogicalPmtiles,
} from './pmtiles-range';
import type { AssetsFetcher } from './pmtiles-range';
import { proxyGsmmaWms } from './wms-proxy';
import { handleWmsHealth } from './wms-health';
import type { UpstreamFetcher, WmsCacheStore } from './wms-proxy';

export type Bindings = {
  ASSETS?: AssetsFetcher;
  FREE_QUOTA_EVIDENCE?: string;
  WMS_FETCH?: UpstreamFetcher;
  WMS_CACHE?: WmsCacheStore | null;
} & FeedbackEnv & AnalyticsEnv;

const CANONICAL_ORIGIN = 'https://taiwan-house-check.barstudio.dev';
const LEGACY_WORKERS_DEV_HOST = 'taiwan-house-check.avthing.workers.dev';

/** /guides/* 允許的靜態主題頁 slug 清單（與 src/guides/guidesData.ts 同步）。 */
export const GUIDE_SLUGS: readonly string[] = [
  'buying-checklist',
  'soil-liquefaction',
  'flood-potential',
  'active-fault',
  'nimby-facilities',
  'earthquake-921',
  'school-district',
];
const GUIDE_SLUG_SET = new Set<string>(GUIDE_SLUGS);

/**
 * 地圖 URL codec 參數（與 src/store/urlCodec.ts 的 encode/decode 清單一致）。
 * 根目錄帶任一參數視為舊地圖分享連結，直達地圖且參數原樣保留；
 * 無參數（或只有 utm 等非地圖參數）則預設顯示介紹頁
 * （Barry 2026-12-11 23:15 拍板 A）。
 */
export const MAP_URL_PARAMS: readonly string[] = [
  'v', 'city', 'mode', 'c', 'layers', 'fill', 'pm', 'op', 'sc',
  'pfBasis', 'pfMin', 'pfMax', 'pfCats', // 舊分享連結：解碼仍接受，新連結改用 sf*
  'sfCats',
  'sfUnitMin', 'sfUnitMax', 'sfTotalMin', 'sfTotalMax', 'sfScore', 'sf921', 'sfMgmt',
  'sfAreaMin', 'sfAreaMax', 'sfRooms',
  'sfAgeMin', 'sfAgeMax', 'sfAgeCustom', 'sfSeis',
  'sfMrt', 'sfBus', 'sfFac', 'sfFacDist', 'sfNimby', 'sfHaz',
  'cmpA', 'cmpB',
  'nimby', 'temple', 'national',
];

export function hasMapUrlParams(searchParams: URLSearchParams): boolean {
  return MAP_URL_PARAMS.some((key) => searchParams.has(key));
}

function resolveAssets(env: Bindings | undefined): AssetsFetcher | null {  if (!env?.ASSETS) return null;
  // 本機開發未設定 FREE_QUOTA_EVIDENCE 時直接放行；有提供時才套用既有檢核。
  if (env.FREE_QUOTA_EVIDENCE !== undefined) {
    const quota = evaluateFreeQuota(readFreeQuotaEvidence(env.FREE_QUOTA_EVIDENCE));
    if (!quota.canServeData) return null;
  }
  return env.ASSETS;
}

export function createWorker(reference: unknown) {
  const parsed = releaseIdSchema.safeParse(
    typeof reference === 'object' && reference !== null && 'releaseId' in reference ? reference.releaseId : null,
  );
  const releaseId = parsed.success ? parsed.data : null;

  // 多城市設定（release.json 的 cities）：城市 id 或 releaseId 皆可指定；未設定時只有預設城市。
  const cityReleaseIds = new Map<string, string>();
  if (releaseId) cityReleaseIds.set(releaseId, releaseId);
  if (typeof reference === 'object' && reference !== null && 'cities' in reference && Array.isArray(reference.cities)) {
    for (const city of reference.cities as Array<{ id?: unknown; releaseId?: unknown }>) {
      const cityRelease = releaseIdSchema.safeParse(city?.releaseId);
      if (cityRelease.success) {
        cityReleaseIds.set(cityRelease.data, cityRelease.data);
        if (typeof city?.id === 'string' && city.id.length > 0) {
          cityReleaseIds.set(city.id, cityRelease.data);
        }
      }
    }
  }
  const knownReleaseIds = new Set(cityReleaseIds.values());

  const app = new Hono<{ Bindings: Bindings }>();

  // 主網域統一（seo-canonical-and-discovery）：只將正式舊 workers.dev 主機名 301 轉址至正式自訂網域，
  // 保留原始 pathname 與 query string；develop 與分支預覽站（*.workers.dev）維持正常存取並加上
  // X-Robots-Tag: noindex, nofollow 防止被搜尋引擎收錄。
  app.use('*', async (c, next) => {
    const url = new URL(c.req.url);
    const hostname = url.hostname.toLowerCase();
    const method = c.req.method;
    if ((method === 'GET' || method === 'HEAD') && hostname === LEGACY_WORKERS_DEV_HOST) {
      return c.redirect(`${CANONICAL_ORIGIN}${url.pathname}${url.search}`, 301);
    }
    await next();
    if (hostname.endsWith('.workers.dev') && hostname !== LEGACY_WORKERS_DEV_HOST) {
      c.header('X-Robots-Tag', 'noindex, nofollow');
    }
  });

  app.get('/api/health', (c) => c.json({ status: 'ok' }));

  // 回饋表單：Turnstile 驗證後開 GitHub issue（見 worker/feedback.ts）。
  app.post('/api/feedback', (c) => handleFeedback(c.req.raw, c.env));
  app.post('/api/e', (c) => handleAnalytics(c.req.raw, c.env));

  // 頁面路由（Barry 2026-12-11 23:15 拍板 A）：根目錄預設介紹頁，
  // 帶地圖參數的舊連結直達地圖（不轉址、參數原樣保留）；
  // /map 為地圖乾淨路徑，/intro 為介紹頁乾淨路徑。
  // HTML 一律向 ASSETS 取既有建置檔（地圖取 '/' 的 index、介紹取 intro.html），
  // 不經 free-quota 檢核（那是圖資閘門，頁面本身照常提供）。
  async function servePage(
    c: Context<{ Bindings: Bindings }>,
    assetPath: '/' | '/intro.html' | '/sources.html' | '/privacy.html' | `/guides/${string}.html` | `/trends/${string}.html`,
  ) {
    const assets = c.env?.ASSETS;
    if (!assets) return c.notFound();
    return assets.fetch(new Request(`https://assets.local${assetPath}`, { method: c.req.method }));
  }

  app.on(['GET', 'HEAD'], '/', (c) =>
    servePage(c, hasMapUrlParams(new URL(c.req.url).searchParams) ? '/' : '/intro.html'));
  app.on(['GET', 'HEAD'], ['/map', '/map/'], (c) => servePage(c, '/'));
  app.on(['GET', 'HEAD'], ['/intro', '/intro/'], (c) => servePage(c, '/intro.html'));
  app.on(['GET', 'HEAD'], ['/sources', '/sources/'], (c) => servePage(c, '/sources.html'));
  app.on(['GET', 'HEAD'], ['/privacy', '/privacy/'], (c) => servePage(c, '/privacy.html'));
  app.on(['GET', 'HEAD'], '/guides', (c) => {
    const search = new URL(c.req.url).search;
    return c.redirect(`/guides/${search}`, 301);
  });
  app.on(['GET', 'HEAD'], '/guides/', (c) => servePage(c, '/guides/index.html'));
  app.on(['GET', 'HEAD'], '/guides/:slug/', (c) => {
    const slug = c.req.param('slug');
    if (!GUIDE_SLUG_SET.has(slug)) return c.notFound();
    const search = new URL(c.req.url).search;
    return c.redirect(`/guides/${slug}${search}`, 301);
  });
  app.on(['GET', 'HEAD'], '/guides/:slug', (c) => {
    const slug = c.req.param('slug');
    if (!GUIDE_SLUG_SET.has(slug)) return c.notFound();
    return servePage(c, `/guides/${slug}.html`);
  });

  // 房價走勢：每區一個預渲染頁；沒有對應檔案（不存在的縣市或行政區）回 404。
  async function serveTrends(c: Context<{ Bindings: Bindings }>, assetPath: `/trends/${string}.html`) {
    const response = await servePage(c, assetPath);
    return response.status === 404 ? c.notFound() : response;
  }

  app.on(['GET', 'HEAD'], ['/trends', '/trends/'], (c) => serveTrends(c, '/trends/index.html'));
  app.on(['GET', 'HEAD'], ['/trends/:city/', '/trends/:city/:district/'], (c) => {
    const url = new URL(c.req.url);
    return c.redirect(`${url.pathname.slice(0, -1)}${url.search}`, 301);
  });
  app.on(['GET', 'HEAD'], '/trends/:city', (c) =>
    serveTrends(c, `/trends/${encodeURIComponent(c.req.param('city'))}.html`));
  app.on(['GET', 'HEAD'], '/trends/:city/:district', (c) =>
    serveTrends(c, `/trends/${encodeURIComponent(c.req.param('city'))}/${encodeURIComponent(c.req.param('district'))}.html`));

  async function serveManifest(c: Context<{ Bindings: Bindings }>) {
    c.header('Cache-Control', 'no-store');
    const requestedCity = c.req.query('city');
    const targetReleaseId = requestedCity ? (cityReleaseIds.get(requestedCity) ?? null) : releaseId;
    const assets = targetReleaseId && resolveAssets(c.env);
    if (assets && targetReleaseId) {
      try {
        const response = await assets.fetch(new Request(`https://assets.local/data/${targetReleaseId}/manifest.json`));
        if (response.ok) {
          const manifest = validateManifest(await response.json(), targetReleaseId);
          if (manifest) {
            c.header('Content-Location', `/data/${targetReleaseId}/manifest.json`);
            return c.json(manifest);
          }
        }
      } catch {
        // 讀取失敗時只回傳公開狀態，避免暴露內部資產服務細節。
      }
    }
    return c.json({ status: 'unavailable', reason: '目前未提供可用圖資。' }, 503);
  }

  app.get('/api/layers', serveManifest);

  app.get('/api/wms/gsmma', (c) => proxyGsmmaWms(c.req.url, c.env?.WMS_FETCH, c.env?.WMS_CACHE));
  app.get('/api/wms/gsmma/health', (c) => handleWmsHealth(c.env?.WMS_FETCH, c.env?.WMS_CACHE));

  app.options('/data/:releaseId/:filename', (c) => {
    const { releaseId: requestedReleaseId, filename } = c.req.param();
    if (!isLogicalPmtilesFilename(filename)) return c.notFound();
    if (!knownReleaseIds.has(requestedReleaseId)) return pmtilesErrorResponse(404);
    const headers = applyPmtilesCorsHeaders(new Headers({ 'Cache-Control': 'no-store' }));
    return new Response(null, { status: 204, headers });
  });

  app.on(['GET', 'HEAD'], '/data/:releaseId/:filename', async (c) => {
    const { releaseId: requestedReleaseId, filename } = c.req.param();
    if (!isLogicalPmtilesFilename(filename)) return pmtilesErrorResponse(404);
    if (!knownReleaseIds.has(requestedReleaseId)) return pmtilesErrorResponse(404);
    const assets = resolveAssets(c.env);
    if (!assets) {
      const headers = applyPmtilesCorsHeaders(new Headers({
        'Cache-Control': 'no-store',
        'Content-Type': 'application/json; charset=utf-8',
      }));
      return new Response(
        JSON.stringify({ status: 'unavailable', reason: '目前未提供可用圖資。' }),
        { status: 503, headers },
      );
    }
    return serveLogicalPmtiles(assets, requestedReleaseId, filename, c.req.header('Range'), c.req.method);
  });

  return app;
}

export default createWorker(release);

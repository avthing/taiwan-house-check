import { Hono } from 'hono';
import type { Context } from 'hono';
import release from '../release.json';
import { evaluateFreeQuota, readFreeQuotaEvidence } from './free-quota';
import { releaseIdSchema, validateManifest } from './manifest';
import {
  applyPmtilesCorsHeaders,
  isLogicalPmtilesFilename,
  pmtilesErrorResponse,
  serveLogicalPmtiles,
} from './pmtiles-range';
import type { AssetsFetcher } from './pmtiles-range';
import { proxyGsmmaWms } from './wms-proxy';
import type { UpstreamFetcher, WmsCacheStore } from './wms-proxy';

export type Bindings = {
  ASSETS?: AssetsFetcher;
  FREE_QUOTA_EVIDENCE?: string;
  WMS_FETCH?: UpstreamFetcher;
  WMS_CACHE?: WmsCacheStore | null;
};

function resolveAssets(env: Bindings | undefined): AssetsFetcher | null {
  if (!env?.ASSETS) return null;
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
  const app = new Hono<{ Bindings: Bindings }>();

  app.get('/api/health', (c) => c.json({ status: 'ok' }));

  async function serveManifest(c: Context<{ Bindings: Bindings }>) {
    c.header('Cache-Control', 'no-store');
    const assets = releaseId && resolveAssets(c.env);
    if (assets && releaseId) {
      try {
        const response = await assets.fetch(new Request(`https://assets.local/data/${releaseId}/manifest.json`));
        if (response.ok) {
          const manifest = validateManifest(await response.json(), releaseId);
          if (manifest) {
            c.header('Content-Location', `/data/${releaseId}/manifest.json`);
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

  app.options('/data/:releaseId/:filename', (c) => {
    const { releaseId: requestedReleaseId, filename } = c.req.param();
    if (!isLogicalPmtilesFilename(filename)) return c.notFound();
    if (!releaseId || requestedReleaseId !== releaseId) return pmtilesErrorResponse(404);
    const headers = applyPmtilesCorsHeaders(new Headers({ 'Cache-Control': 'no-store' }));
    return new Response(null, { status: 204, headers });
  });

  app.on(['GET', 'HEAD'], '/data/:releaseId/:filename', async (c) => {
    const { releaseId: requestedReleaseId, filename } = c.req.param();
    if (!isLogicalPmtilesFilename(filename)) return pmtilesErrorResponse(404);
    if (!releaseId || requestedReleaseId !== releaseId) return pmtilesErrorResponse(404);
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
    return serveLogicalPmtiles(assets, releaseId, filename, c.req.header('Range'), c.req.method);
  });

  return app;
}

export default createWorker(release);

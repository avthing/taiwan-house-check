import type { R2Bucket } from '@cloudflare/workers-types';
import { Hono } from 'hono';
import type { Context } from 'hono';
import release from '../release.json';
import { evaluateFreeQuota, readFreeQuotaEvidence } from './free-quota';
import { isPublicFilename, releaseIdSchema, validateManifest } from './manifest';
import { serveObject } from './objects';

export type Bindings = {
  RELEASES?: Pick<R2Bucket, 'get'>;
  FREE_QUOTA_EVIDENCE?: string;
};

function eligibleBucket(env: Bindings | undefined) {
  if (!env?.RELEASES) return null;
  const quota = evaluateFreeQuota(readFreeQuotaEvidence(env.FREE_QUOTA_EVIDENCE));
  return quota.canServeData ? env.RELEASES : null;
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
    const bucket = releaseId && eligibleBucket(c.env);
    if (bucket && releaseId) {
      try {
        const object = await bucket.get(`releases/${releaseId}/manifest.json`);
        const manifest = object && validateManifest(await object.json(), releaseId);
        if (manifest) {
          c.header('Content-Location', `/api/releases/${releaseId}/manifest.json`);
          return c.json(manifest);
        }
      } catch {
        // 讀取失敗時只回傳公開狀態，避免暴露儲存服務細節。
      }
    }
    return c.json({ status: 'unavailable', reason: '目前未提供可用圖資。' }, 503);
  }

  app.get('/api/layers', serveManifest);

  app.get('/api/releases/:releaseId/:filename', async (c) => {
    const { releaseId: requestedReleaseId, filename } = c.req.param();
    if (!releaseId || requestedReleaseId !== releaseId) return c.notFound();
    if (filename === 'manifest.json') return serveManifest(c);
    if (!isPublicFilename(filename)) return c.notFound();
    const bucket = eligibleBucket(c.env);
    if (!bucket) return c.json({ status: 'unavailable', reason: '目前未提供可用圖資。' }, 503, { 'Cache-Control': 'no-store' });
    return serveObject(bucket, releaseId, filename, c.req.header('Range'));
  });

  return app;
}

export default createWorker(release);

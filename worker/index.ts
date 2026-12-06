import type { R2Bucket } from '@cloudflare/workers-types';
import { Hono } from 'hono';
import release from '../release.json';
import { releaseIdSchema, validateManifest } from './manifest';

export type Bindings = { RELEASES?: Pick<R2Bucket, 'get'> };

export function createWorker(reference: unknown) {
  const parsed = releaseIdSchema.safeParse(
    typeof reference === 'object' && reference !== null && 'releaseId' in reference ? reference.releaseId : null,
  );
  const releaseId = parsed.success ? parsed.data : null;
  const app = new Hono<{ Bindings: Bindings }>();

  app.get('/api/health', (c) => c.json({ status: 'ok' }));

  app.get('/api/layers', async (c) => {
    c.header('Cache-Control', 'no-store');
    const bucket = c.env?.RELEASES;
    if (bucket && releaseId) {
      try {
        const object = await bucket.get(`releases/${releaseId}/manifest.json`);
        const manifest = object && validateManifest(await object.json(), releaseId);
        if (manifest) return c.json(manifest);
      } catch {
        // 讀取失敗時只回傳公開狀態，避免暴露儲存服務細節。
      }
    }
    return c.json({ status: 'unavailable', reason: '目前未提供可用圖資。' }, 503);
  });

  return app;
}

export default createWorker(release);

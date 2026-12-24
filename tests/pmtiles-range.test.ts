import { build } from 'esbuild';
import { mkdir, mkdtemp, readFile, rm, writeFile } from 'node:fs/promises';
import os from 'node:os';
import path from 'node:path';
import { Miniflare } from 'miniflare';
import { afterAll, beforeAll, describe, expect, it } from 'vitest';
import { splitFileIntoShards } from '../scripts/assemble-release-assets';
import { manifestFixture } from './fixtures/manifest';

/** 使用 esbuild 打包測試用 Worker 入口，並加上回應標頭標記以便確認一般靜態檔未經過 Worker。 */
async function buildTestWorkerScript(releaseId: string): Promise<string> {
  const entryCode = `
    import { createWorker } from './worker/index.ts';
    const app = createWorker({ releaseId: ${JSON.stringify(releaseId)} });
    export default {
      async fetch(request, env, ctx) {
        const res = await app.fetch(request, env, ctx);
        const headers = new Headers(res.headers);
        headers.set('X-Test-Handled-By-Worker', 'true');
        return new Response(res.body, { status: res.status, headers });
      },
    };
  `;
  const result = await build({
    stdin: {
      contents: entryCode,
      resolveDir: process.cwd(),
      loader: 'ts',
    },
    bundle: true,
    format: 'esm',
    platform: 'browser',
    target: 'es2022',
    write: false,
  });
  return result.outputFiles[0].text;
}

describe('Workers 靜態資產直出與邏輯 PMTiles Range（3.2）', () => {
  const releaseId = 'taipei-001';
  const previousId = 'taipei-000';
  const logicalPath = `/data/${releaseId}/taipei.pmtiles`;
  const originalBytes = Buffer.from('0123456789abcdef'); // 16 bytes，切成兩片各 8 bytes

  let tmpRoot: string;
  let assetsDir: string;
  let mf: Miniflare;

  beforeAll(async () => {
    tmpRoot = await mkdtemp(path.join(os.tmpdir(), 'thc-assets-range-'));
    assetsDir = path.join(tmpRoot, 'dist');
    const sourcePath = path.join(tmpRoot, 'taipei-source.pmtiles');

    await mkdir(path.join(assetsDir, 'data', releaseId), { recursive: true });
    await mkdir(path.join(assetsDir, 'data', previousId), { recursive: true });
    await writeFile(sourcePath, originalBytes);

    // 寫入一般靜態檔與版本化圖資清單
    await writeFile(path.join(assetsDir, 'index.html'), '<!doctype html><title>Taipei</title>');
    await writeFile(path.join(assetsDir, 'data', releaseId, 'manifest.json'), JSON.stringify(manifestFixture(releaseId)));
    await writeFile(
      path.join(assetsDir, 'data', releaseId, 'parks.geojson'),
      JSON.stringify({ type: 'FeatureCollection', features: [] }),
    );
    await writeFile(path.join(assetsDir, 'data', previousId, 'manifest.json'), JSON.stringify(manifestFixture(previousId)));

    // 切出兩片合成 PMTiles 分片與分片清單
    await splitFileIntoShards({
      sourcePath,
      outputRootDir: assetsDir,
      releaseId,
      logicalFilename: 'taipei.pmtiles',
      shardCount: 2,
    });
    // 也替舊版放入分片清單，確認 Worker 仍會依 release.json 拒絕舊版邏輯路徑
    await splitFileIntoShards({
      sourcePath,
      outputRootDir: assetsDir,
      releaseId: previousId,
      logicalFilename: 'taipei.pmtiles',
      shardCount: 2,
    });

    const script = await buildTestWorkerScript(releaseId);
    mf = new Miniflare({
      modules: true,
      script,
      compatibilityDate: '2026-07-30',
      assets: {
        directory: assetsDir,
        binding: 'ASSETS',
        routerConfig: {
          has_user_worker: true,
          static_routing: {
            user_worker: ['/api/*', '/data/*/*.pmtiles'],
          },
        },
      },
    });
  });

  afterAll(async () => {
    if (mf) await mf.dispose();
    if (tmpRoot) await rm(tmpRoot, { recursive: true, force: true });
  });

  it('wrangler.jsonc 移除 R2 綁定，改採 [assets] 且僅在 API、邏輯 PMTiles 與頁面路由啟用 run_worker_first', async () => {
    const raw = await readFile(path.resolve(process.cwd(), 'wrangler.jsonc'), 'utf8');
    const config = JSON.parse(raw) as {
      r2_buckets?: unknown;
      assets?: { directory?: string; binding?: string; run_worker_first?: string[] };
    };
    expect(config.r2_buckets).toBeUndefined();
    expect(config.assets).toEqual({
      directory: './dist',
      binding: 'ASSETS',
      // 頁面路由（/、/map、/intro）2026-12-11 Barry 拍板預設介紹頁後加入，
      // /sources 於 2026-12-12 新增，/guides/* 於 2026-12-19 新增。其餘靜態檔案仍由 assets 直出。
      run_worker_first: ['/api/*', '/data/*/*.pmtiles', '/', '/map', '/map/', '/intro', '/intro/', '/sources', '/sources/', '/privacy', '/privacy/', '/guides', '/guides/*', '/trends', '/trends/*', '!/trends/*.json'],
    });
  });

  it('一般靜態檔案由 [assets] 直接回應 200，不經過 Worker', async () => {
    for (const pathname of ['/index.html', `/data/${releaseId}/parks.geojson`, `/data/${releaseId}/manifest.json`]) {
      const response = await mf.dispatchFetch(`http://127.0.0.1${pathname}`);
      expect(response.status, pathname).toBe(200);
      expect(response.headers.get('X-Test-Handled-By-Worker'), `${pathname} 不應經過 Worker`).toBeNull();
    }
  });

  it('API 端點仍經 Worker 回應健康狀態與版本化 manifest', async () => {
    const health = await mf.dispatchFetch('http://127.0.0.1/api/health');
    expect(health.status).toBe(200);
    expect(health.headers.get('X-Test-Handled-By-Worker')).toBe('true');

    const layers = await mf.dispatchFetch('http://127.0.0.1/api/layers');
    expect(layers.status).toBe(200);
    expect(layers.headers.get('X-Test-Handled-By-Worker')).toBe('true');
    expect(layers.headers.get('Content-Location')).toBe(`/data/${releaseId}/manifest.json`);
    expect(await layers.json()).toEqual(manifestFixture(releaseId));
  });

  it.each([
    ['第一片同片 bytes=0-3', 'bytes=0-3', 'bytes 0-3/16', '0123'],
    ['第一片尾端 bytes=4-7', 'bytes=4-7', 'bytes 4-7/16', '4567'],
    ['第二片同片 bytes=8-11', 'bytes=8-11', 'bytes 8-11/16', '89ab'],
    ['第二片開放尾端 bytes=12-', 'bytes=12-', 'bytes 12-15/16', 'cdef'],
    ['尾端長度 bytes=-4', 'bytes=-4', 'bytes 12-15/16', 'cdef'],
    ['超過檔案尾端截斷 bytes=12-99', 'bytes=12-99', 'bytes 12-15/16', 'cdef'],
  ])('同片 Range（%s）回 206、正確標頭、CORS 與 immutable 快取', async (_label, range, contentRange, expected) => {
    const response = await mf.dispatchFetch(`http://127.0.0.1${logicalPath}`, {
      headers: { Range: range },
    });
    expect(response.status).toBe(206);
    expect(response.headers.get('X-Test-Handled-By-Worker')).toBe('true');
    expect(response.headers.get('Content-Range')).toBe(contentRange);
    expect(response.headers.get('Accept-Ranges')).toBe('bytes');
    expect(response.headers.get('Content-Length')).toBe(String(expected.length));
    expect(response.headers.get('Cache-Control')).toContain('immutable');
    expect(response.headers.get('Access-Control-Allow-Origin')).toBe('*');
    expect(response.headers.get('Access-Control-Allow-Headers')).toContain('Range');
    expect(response.headers.get('Access-Control-Expose-Headers')).toContain('Content-Range');
    expect(response.headers.get('Access-Control-Expose-Headers')).toContain('Content-Length');
    expect(response.headers.get('Access-Control-Expose-Headers')).toContain('Accept-Ranges');
    expect(await response.text()).toBe(expected);
  });

  it.each([
    ['規格範例跨片 bytes=6-9', 'bytes=6-9', 'bytes 6-9/16', '6789'],
    ['跨整份檔案 bytes=0-15', 'bytes=0-15', 'bytes 0-15/16', '0123456789abcdef'],
    ['跨片開放尾端 bytes=5-', 'bytes=5-', 'bytes 5-15/16', '56789abcdef'],
    ['跨片尾端長度 bytes=-10', 'bytes=-10', 'bytes 6-15/16', '6789abcdef'],
  ])('跨片 Range（%s）依序串接兩片且位元組與原檔完全相同', async (_label, range, contentRange, expected) => {
    const response = await mf.dispatchFetch(`http://127.0.0.1${logicalPath}`, {
      headers: { Range: range },
    });
    expect(response.status).toBe(206);
    expect(response.headers.get('Content-Range')).toBe(contentRange);
    expect(response.headers.get('Accept-Ranges')).toBe('bytes');
    expect(response.headers.get('Content-Length')).toBe(String(expected.length));
    expect(response.headers.get('Cache-Control')).toContain('immutable');
    const body = Buffer.from(await response.arrayBuffer());
    expect(body.toString('utf8')).toBe(expected);
  });

  it('HEAD 與 OPTIONS 預檢回傳正確標頭與 CORS', async () => {
    const options = await mf.dispatchFetch(`http://127.0.0.1${logicalPath}`, { method: 'OPTIONS' });
    expect(options.status).toBe(204);
    expect(options.headers.get('Access-Control-Allow-Origin')).toBe('*');
    expect(options.headers.get('Access-Control-Allow-Headers')).toContain('Range');

    const head = await mf.dispatchFetch(`http://127.0.0.1${logicalPath}`, {
      method: 'HEAD',
      headers: { Range: 'bytes=6-9' },
    });
    expect(head.status).toBe(206);
    expect(head.headers.get('Content-Range')).toBe('bytes 6-9/16');
    expect(head.headers.get('Content-Length')).toBe('4');
    expect(head.headers.get('Cache-Control')).toContain('immutable');
    expect(await head.text()).toBe('');
  });

  it.each([
    'bytes=5-2',
    'bytes=0-1,4-6',
    'bytes=-0',
    'bytes=-',
    'items=0-3',
    'bytes=16-',
    'bytes=16-20',
  ])('無效或無法滿足的範圍 %s 回 416、Content-Range: bytes */16 且不含 immutable', async (range) => {
    const response = await mf.dispatchFetch(`http://127.0.0.1${logicalPath}`, {
      headers: { Range: range },
    });
    expect(response.status).toBe(416);
    expect(response.headers.get('Content-Range')).toBe('bytes */16');
    expect(response.headers.get('Cache-Control')).toBe('no-store');
    expect(response.headers.get('Cache-Control')).not.toContain('immutable');
    expect(response.headers.get('Access-Control-Expose-Headers')).toContain('Content-Range');
  });

  it('舊版本邏輯 PMTiles 路徑回 404 且不使用 immutable 快取', async () => {
    const response = await mf.dispatchFetch(`http://127.0.0.1/data/${previousId}/taipei.pmtiles`, {
      headers: { Range: 'bytes=0-3' },
    });
    expect(response.status).toBe(404);
    expect(response.headers.get('Cache-Control')).toBe('no-store');
    expect(response.headers.get('Cache-Control')).not.toContain('immutable');
  });
});

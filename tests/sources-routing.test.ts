import { readFileSync } from 'node:fs';
import { resolve } from 'node:path';
import { describe, expect, it, vi } from 'vitest';
import worker from '../worker';

const sourcesHtml = readFileSync(resolve('sources.html'), 'utf8');

function mockAssets() {
  return {
    fetch: vi.fn(async (request: Request) => {
      const path = new URL(request.url).pathname;
      const body = path === '/sources.html' ? sourcesHtml : path;
      return new Response(request.method === 'HEAD' ? null : body, {
        headers: { 'Content-Type': 'text/html; charset=utf-8' },
      });
    }),
  };
}

describe('資料來源頁路由', () => {
  it.each(['/sources', '/sources/'])('GET %s 由 Worker 讀取 sources.html', async (path) => {
    const assets = mockAssets();
    const response = await worker.request(path, { method: 'GET' }, { ASSETS: assets });
    expect(response.status).toBe(200);
    expect(response.headers.get('content-type')).toContain('text/html');
    expect(await response.text()).toBe(sourcesHtml);
    expect(sourcesHtml).toContain('<title>資料來源｜台灣買房環境查詢地圖</title>');
    expect(sourcesHtml).toContain('name="description"');
    expect(assets.fetch).toHaveBeenCalledTimes(1);
    expect(assets.fetch.mock.calls[0][0].url).toBe('https://assets.local/sources.html');
  });

  it.each(['/sources', '/sources/'])('HEAD %s 保留請求方法且沒有回應本文', async (path) => {
    const assets = mockAssets();
    const response = await worker.request(path, { method: 'HEAD' }, { ASSETS: assets });
    expect(response.status).toBe(200);
    expect(await response.text()).toBe('');
    expect(assets.fetch.mock.calls[0][0].method).toBe('HEAD');
  });

  it.each([['/', '/intro.html'], ['/intro', '/intro.html'], ['/map', '/'], ['/?city=taipei', '/']])(
    '%s 仍提供 %s', async (path, assetPath) => {
      const response = await worker.request(path, {}, { ASSETS: mockAssets() });
      expect(response.status).toBe(200);
      expect(await response.text()).toBe(assetPath);
    },
  );
});

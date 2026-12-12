import { readFileSync } from 'node:fs';
import { describe, expect, it, vi } from 'vitest';
import worker from '../worker';

const html = readFileSync('privacy.html', 'utf8');

function mockAssets() {
  return {
    fetch: vi.fn(async (request: Request) => new Response(request.method === 'HEAD' ? null : html, {
      headers: { 'Content-Type': 'text/html; charset=utf-8' },
    })),
  };
}

describe('隱私聲明路由', () => {
  it.each(['/privacy', '/privacy/'])('GET %s 提供隱私聲明', async (path) => {
    const ASSETS = mockAssets();
    const response = await worker.request(path, {}, { ASSETS });
    expect(response.status).toBe(200);
    expect(await response.text()).toContain('<title>隱私聲明｜台灣買房環境查詢地圖</title>');
    expect(response.headers.get('Content-Type')).toContain('text/html');
    expect(ASSETS.fetch.mock.calls[0][0].url).toBe('https://assets.local/privacy.html');
  });

  it.each(['/privacy', '/privacy/'])('HEAD %s 不回傳本文', async (path) => {
    const ASSETS = mockAssets();
    const response = await worker.request(path, { method: 'HEAD' }, { ASSETS });
    expect(response.status).toBe(200);
    expect(await response.text()).toBe('');
    expect(ASSETS.fetch.mock.calls[0][0].method).toBe('HEAD');
  });
});

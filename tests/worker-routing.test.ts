import { describe, expect, it, vi } from 'vitest';
import { createWorker, GUIDE_SLUGS, hasMapUrlParams, MAP_URL_PARAMS } from '../worker';

/**
 * 頁面路由測試（2026-12-11 Barry 23:15 拍板 A）：
 * 根目錄預設介紹頁；帶地圖參數的舊連結直達地圖且參數保留；
 * /map 直達地圖、/intro 直達介紹頁；/api 與 /data 路由不受影響。
 */

const MAP_HTML = '<!doctype html><title>台灣買房環境查詢地圖</title>MAP';
const INTRO_HTML = '<!doctype html><title>台灣買房環境查詢地圖｜先找地點，再找房</title>INTRO';

function mockAssets() {
  const requested: string[] = [];
  const assets = {
    fetch: vi.fn(async (input: Request | URL | string) => {
      const url = new URL((input as Request).url);
      requested.push(url.pathname);
      if (url.pathname === '/') {
        return new Response(MAP_HTML, { status: 200, headers: { 'Content-Type': 'text/html' } });
      }
      if (url.pathname === '/intro.html') {
        return new Response(INTRO_HTML, { status: 200, headers: { 'Content-Type': 'text/html' } });
      }
      if (url.pathname.startsWith('/guides/') && url.pathname.endsWith('.html')) {
        return new Response(`<!doctype html><title>GUIDE</title>${url.pathname}`, {
          status: 200,
          headers: { 'Content-Type': 'text/html' },
        });
      }
      return new Response(null, { status: 404 });
    }),
  };
  return { assets, requested };
}

const app = createWorker({ releaseId: 'taipei-001' });

describe('頁面路由（預設介紹頁）', () => {
  it('根目錄無參數 → 介紹頁', async () => {
    const { assets, requested } = mockAssets();
    const response = await app.request('/', {}, { ASSETS: assets });
    expect(response.status).toBe(200);
    expect(await response.text()).toBe(INTRO_HTML);
    expect(requested).toEqual(['/intro.html']);
  });

  it('根目錄只有非地圖參數（utm）→ 介紹頁', async () => {
    const { assets } = mockAssets();
    const response = await app.request('/?utm_source=threads&utm_medium=social', {}, { ASSETS: assets });
    expect(response.status).toBe(200);
    expect(await response.text()).toBe(INTRO_HTML);
  });

  it('根目錄帶地圖參數的舊連結 → 直達地圖（不轉址）', async () => {
    const { assets, requested } = mockAssets();
    const response = await app.request(
      '/?v=1&layers=district-boundary,district-price,poi-nimby-facilities,price-points',
      {},
      { ASSETS: assets },
    );
    expect(response.status).toBe(200);
    expect(response.headers.get('location')).toBeNull();
    expect(await response.text()).toBe(MAP_HTML);
    expect(requested).toEqual(['/']);
  });

  it.each([
    '/?city=tainan',
    '/?mode=expert',
    '/?national=1',
    '/?temple=1',
    '/?c=120.2,23,13',
    '/?sfScore=70',
    '/?cmpA=121.5450,25.0420',
    '/?cmpB=121.5510,25.0380',
  ])('根目錄帶單一地圖參數 %s → 地圖', async (path) => {
    const { assets } = mockAssets();
    const response = await app.request(path, {}, { ASSETS: assets });
    expect(response.status).toBe(200);
    expect(await response.text()).toBe(MAP_HTML);
  });

  it('/map 與 /map/（含參數）→ 地圖', async () => {
    const { assets } = mockAssets();
    for (const path of ['/map', '/map/', '/map?v=1&city=kaohsiung']) {
      const response = await app.request(path, {}, { ASSETS: assets });
      expect(response.status).toBe(200);
      expect(await response.text()).toBe(MAP_HTML);
    }
  });

  it('/intro 與 /intro/ → 介紹頁', async () => {
    const { assets } = mockAssets();
    for (const path of ['/intro', '/intro/']) {
      const response = await app.request(path, {}, { ASSETS: assets });
      expect(response.status).toBe(200);
      expect(await response.text()).toBe(INTRO_HTML);
    }
  });

  it('HEAD / → 介紹頁（200）', async () => {
    const { assets } = mockAssets();
    const response = await app.request('/', { method: 'HEAD' }, { ASSETS: assets });
    expect(response.status).toBe(200);
  });

  it('無 ASSETS binding 時頁面路由回 404，不拋錯', async () => {
    const response = await app.request('/', {}, {});
    expect(response.status).toBe(404);
  });

  it('/api/health 不受影響', async () => {
    const { assets } = mockAssets();
    const response = await app.request('/api/health', {}, { ASSETS: assets });
    expect(response.status).toBe(200);
    expect(await response.json()).toEqual({ status: 'ok' });
  });

  it('POST /api/feedback 仍進回饋 handler（無 secrets 回 503）', async () => {
    const { assets } = mockAssets();
    const response = await app.request('/api/feedback', {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({ type: 'bug', message: '測試', website: '', turnstileToken: 'x' }),
    }, { ASSETS: assets });
    expect(response.status).toBe(503);
  });

  it('/data pmtiles 路由不受影響（未知 release 回 404）', async () => {
    const { assets } = mockAssets();
    const response = await app.request('/data/unknown-001/taipei.pmtiles', {}, { ASSETS: assets });
    expect(response.status).toBe(404);
    expect(await response.text()).not.toContain('INTRO');
  });

  it('hasMapUrlParams：codec 參數全清單皆判定為地圖意圖', () => {
    for (const key of MAP_URL_PARAMS) {
      expect(hasMapUrlParams(new URLSearchParams(`${key}=1`))).toBe(true);
    }
    expect(hasMapUrlParams(new URLSearchParams(''))).toBe(false);
    expect(hasMapUrlParams(new URLSearchParams('utm_source=x&fbclid=y'))).toBe(false);
  });
});

describe('主網域統一（*.workers.dev 301 轉址）', () => {
  it('GET *.workers.dev 帶路徑與查詢參數 → 301 轉址至 barstudio.dev', async () => {
    const { assets } = mockAssets();
    const response = await app.request(
      'https://taiwan-house-check.avthing.workers.dev/map?city=taipei&layers=soil-liquefaction',
      {},
      { ASSETS: assets },
    );
    expect(response.status).toBe(301);
    expect(response.headers.get('location')).toBe(
      'https://taiwan-house-check.barstudio.dev/map?city=taipei&layers=soil-liquefaction',
    );
  });

  it('HEAD *.workers.dev → 301 轉址', async () => {
    const { assets } = mockAssets();
    const response = await app.request(
      'https://taiwan-house-check.avthing.workers.dev/',
      { method: 'HEAD' },
      { ASSETS: assets },
    );
    expect(response.status).toBe(301);
    expect(response.headers.get('location')).toBe('https://taiwan-house-check.barstudio.dev/');
  });

  it('正式網域與本機開發不轉址', async () => {
    const { assets } = mockAssets();
    for (const url of [
      'https://taiwan-house-check.barstudio.dev/map',
      'http://127.0.0.1:8787/map',
      'http://localhost:5173/map',
    ]) {
      const response = await app.request(url, {}, { ASSETS: assets });
      expect(response.status).toBe(200);
      expect(response.headers.get('location')).toBeNull();
      expect(response.headers.get('x-robots-tag')).toBeNull();
    }
  });

  it('develop 與分支預覽站（*.workers.dev）不轉址，並加上 X-Robots-Tag: noindex, nofollow', async () => {
    const { assets } = mockAssets();
    const response = await app.request(
      'https://develop-taiwan-house-check.avthing.workers.dev/guides/',
      {},
      { ASSETS: assets },
    );
    expect(response.status).toBe(200);
    expect(response.headers.get('location')).toBeNull();
    expect(response.headers.get('x-robots-tag')).toBe('noindex, nofollow');
  });

  it('舊正式 workers.dev 上的 POST /api/e 不轉址', async () => {
    const { assets } = mockAssets();
    const response = await app.request(
      'https://taiwan-house-check.avthing.workers.dev/api/e',
      {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: '{}',
      },
      { ASSETS: assets },
    );
    expect(response.status).not.toBe(301);
    expect(response.headers.get('location')).toBeNull();
  });
});

describe('/guides/* 主題懶人包路由', () => {
  it('/guides 301 正規化至 /guides/（保留查詢參數），/guides/ 回傳 /guides/index.html（不受 free-quota 閘門影響）', async () => {
    const { assets, requested } = mockAssets();
    const redirectRes = await app.request('/guides?utm_source=test', {}, { ASSETS: assets });
    expect(redirectRes.status).toBe(301);
    expect(redirectRes.headers.get('location')).toBe('/guides/?utm_source=test');

    const response = await app.request('/guides/', {}, { ASSETS: assets, FREE_QUOTA_EVIDENCE: '' });
    expect(response.status).toBe(200);
    expect(await response.text()).toContain('/guides/index.html');
    expect(requested).toEqual(['/guides/index.html']);
  });

  it('所有合法 slug 回傳對應 HTML，帶尾斜線時 301 正規化至無尾斜線', async () => {
    const { assets } = mockAssets();
    for (const slug of GUIDE_SLUGS) {
      const response = await app.request(`/guides/${slug}`, {}, { ASSETS: assets, FREE_QUOTA_EVIDENCE: '' });
      expect(response.status).toBe(200);
      expect(await response.text()).toContain(`/guides/${slug}.html`);

      const trailingRes = await app.request(`/guides/${slug}/?utm_source=x`, {}, { ASSETS: assets });
      expect(trailingRes.status).toBe(301);
      expect(trailingRes.headers.get('location')).toBe(`/guides/${slug}?utm_source=x`);
    }
  });

  it('未知 slug（含或不含尾斜線）回傳 404 且不回退首頁', async () => {
    const { assets, requested } = mockAssets();
    for (const path of ['/guides/non-existent-topic', '/guides/non-existent-topic/']) {
      const response = await app.request(path, {}, { ASSETS: assets });
      expect(response.status).toBe(404);
    }
    expect(requested).toEqual([]);
  });
});

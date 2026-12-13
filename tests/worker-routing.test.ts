import { describe, expect, it, vi } from 'vitest';
import { createWorker, hasMapUrlParams, MAP_URL_PARAMS } from '../worker';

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

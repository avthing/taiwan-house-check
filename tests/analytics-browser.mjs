/** 本機瀏覽器驗收：先建置 dist，再以 node tests/analytics-browser.mjs <截圖目錄> 執行。 */
import assert from 'node:assert/strict';
import { mkdir, readFile } from 'node:fs/promises';
import path from 'node:path';
import { build } from 'esbuild';
import { Miniflare } from 'miniflare';
import { chromium, expect } from '@playwright/test';

const dir = process.argv[2];
if (!dir) throw new Error('請指定截圖目錄');
await mkdir(dir, { recursive: true });
const config = JSON.parse(await readFile('wrangler.jsonc', 'utf8'));
const bundled = await build({
  entryPoints: ['worker/index.ts'],
  bundle: true,
  format: 'esm',
  platform: 'browser',
  target: 'es2022',
  write: false,
});
const emulator = new Miniflare({
  modules: true,
  script: bundled.outputFiles[0].text,
  // 沿用既有 PMTiles 測試日期，支援鎖版 Miniflare 的 workerd。
  compatibilityDate: '2026-07-30',
  assets: {
    directory: 'dist',
    binding: config.assets.binding,
    routerConfig: {
      has_user_worker: true,
      static_routing: { user_worker: config.assets.run_worker_first },
    },
  },
});

const base = (await emulator.ready).origin;
const browser = await chromium.launch({
  args: ['--enable-webgl', '--use-gl=angle', '--use-angle=swiftshader', '--enable-unsafe-swiftshader'],
});

const banner = (page) => page.getByRole('region', { name: '匿名使用統計' });
const privacySwitch = (page) => page.getByRole('switch', { name: '匿名使用統計' });
const eventUrl = (url) => new URL(url).pathname === '/api/e';
const shot = async (page, name, options = {}) => {
  await page.evaluate(() => document.fonts.ready);
  await page.screenshot({ path: path.join(dir, name + '.png'), ...options });
};
const matchingResponse = (page, name) => page.waitForResponse((response) =>
  eventUrl(response.url()) && response.request().postDataJSON()?.name === name,
);
const sameSite = (url) => new URL(url).origin === base;

async function makePage(width, height, reducedMotion = 'reduce') {
  const page = await browser.newPage({ viewport: { width, height }, reducedMotion });
  await page.route((url) => !sameSite(url), (route) => {
    if (/^fonts\.(googleapis|gstatic)\.com$/.test(new URL(route.request().url()).hostname)) return route.continue();
    return route.abort();
  });
  return page;
}

async function loadMap(page, query = '') {
  const response = await page.goto(base + '/map' + query);
  assert.equal(response.status(), 200);
  await expect(page.locator('.map-frame canvas').first()).toBeVisible();
  await expect(page.locator('.map-status[aria-hidden="true"]')).toHaveCount(0, { timeout: 15000 });
}

try {
  const desktop = await makePage(1440, 900);
  const events = [];
  await desktop.route('**/api/e', (route) => {
    events.push(route.request().postDataJSON().name);
    return route.continue();
  });
  await desktop.context().addCookies([{ name: 'qa-sentinel', value: 'local', url: base, httpOnly: true }]);
  assert.equal((await desktop.context().cookies(base)).length, 1);
  await loadMap(desktop, '?city=taipei&c=121.52,25.04,13');
  await expect(banner(desktop)).toBeVisible();
  assert.equal(events.length, 0);
  await expect(desktop.getByRole('link', { name: '隱私', exact: true })).toBeVisible();
  const allow = banner(desktop).getByRole('button', { name: '同意', exact: true });
  const decline = banner(desktop).getByRole('button', { name: '不用了' });
  const style = (button) => button.evaluate((e) => {
    const { backgroundColor, color, fontWeight, minHeight, padding } = getComputedStyle(e);
    return { backgroundColor, color, fontWeight, minHeight, padding };
  });
  assert.deepEqual(await style(allow), await style(decline));
  assert.equal(await banner(desktop).evaluate((element) => getComputedStyle(element).animationName), 'none');
  await shot(desktop, 'map-banner-desktop');

  const pageView = matchingResponse(desktop, 'page_view');
  await allow.focus();
  await desktop.keyboard.press('Enter');
  await expect(banner(desktop)).toBeHidden();
  const granted = await pageView;
  assert.equal(granted.status(), 204);
  const requestHeaders = await granted.request().allHeaders();
  assert.equal(requestHeaders.cookie, undefined);
  assert.equal(requestHeaders.referer, base + '/');
  assert.deepEqual(granted.request().postDataJSON().props, { page: 'map' });
  await shot(desktop, 'map-granted-desktop');
  console.log('桌機鍵盤同意：橫幅消失，POST /api/e → 204，沒有 Cookie，referrer 只到站點原點');

  // 新手面板：總價選「自訂…」後輸入上限；連續輸入合併為一筆（兩秒穩定後送）。
  await desktop.getByLabel('總價', { exact: true }).selectOption('custom');
  const quickBudget = desktop.getByRole('spinbutton', { name: '總價上限', exact: true });
  const quickEvent = matchingResponse(desktop, 'filter_apply');
  await quickBudget.fill('1537');
  await desktop.waitForTimeout(600);
  await quickBudget.fill('1563');
  assert(!events.includes('filter_apply'));
  const quick = await quickEvent;
  assert.equal(quick.status(), 204);
  assert.deepEqual(quick.request().postDataJSON().props, { surface: 'explore', totalMax: '1500-2000' });
  const modeEvent = matchingResponse(desktop, 'mode_change');
  await desktop.getByRole('button', { name: '專家模式' }).click();
  assert.equal((await modeEvent).status(), 204);
  const cityEvent = matchingResponse(desktop, 'city_change');
  await desktop.getByRole('combobox', { name: '切換城市' }).selectOption('newtaipei');
  const city = await cityEvent;
  assert.equal(city.status(), 204);
  assert.deepEqual(city.request().postDataJSON().props, { city: 'newtaipei' });
  console.log('篩選條件連續輸入合併為一筆 1500-2000；切換專家模式與新北市均回 204');

  const exploreEvent = matchingResponse(desktop, 'filter_apply');
  const exploreBudget = desktop.getByRole('spinbutton', { name: '總價上限', exact: true });
  await exploreBudget.fill('2867');
  const explore = await exploreEvent;
  assert.equal(explore.status(), 204);
  assert.deepEqual(explore.request().postDataJSON().props, { surface: 'explore', totalMax: '2500-3000' });
  await exploreBudget.fill('');
  const mrtEvent = matchingResponse(desktop, 'filter_apply');
  await desktop.getByLabel('捷運站', { exact: true }).selectOption('800');
  const mrtFilter = await mrtEvent;
  assert.equal(mrtFilter.status(), 204);
  assert.deepEqual(mrtFilter.request().postDataJSON().props, { surface: 'explore', mrt: '<=800' });
  assert.equal(events.filter((name) => name === 'filter_apply').length, 3);
  console.log('總價與捷運條件各一筆分級事件，清回全預設未新增事件');

  await desktop.getByRole('button', { name: '設定', exact: true }).click();
  await expect(privacySwitch(desktop)).toBeChecked();
  const privacySettings = desktop.getByRole('region', { name: '隱私設定' });
  await privacySettings.scrollIntoViewIfNeeded();
  await shot(desktop, 'settings-privacy-desktop');
  await privacySwitch(desktop).uncheck();
  assert.equal(await desktop.evaluate(() => localStorage.getItem('taiwan-house-check.vid')), null);
  await desktop.keyboard.press('Escape');
  await expect(desktop.getByRole('dialog', { name: '設定' })).toBeHidden();

  const mobile = await makePage(390, 844, 'no-preference');
  let deniedRequests = 0;
  await mobile.route('**/api/e', (route) => {
    deniedRequests += 1;
    return route.abort();
  });
  await loadMap(mobile);
  await expect(banner(mobile)).toBeVisible();
  await expect(mobile.getByRole('link', { name: '隱私', exact: true })).toBeHidden();
  const bannerRect = await banner(mobile).boundingBox();
  assert(bannerRect && bannerRect.x >= 0 && bannerRect.x + bannerRect.width <= 390 && bannerRect.y + bannerRect.height <= 844);
  for (const name of ['位置評分', '回到台北市', '展開工作區']) {
    const control = mobile.getByRole('button', { name });
    const area = await control.boundingBox();
    assert(area && area.y + area.height <= bannerRect.y, name + ' 不被橫幅蓋住');
    await control.click({ trial: true });
  }
  await shot(mobile, 'map-banner-mobile');
  await banner(mobile).getByRole('button', { name: '不用了' }).click();
  await expect(banner(mobile)).toBeHidden();
  await mobile.getByRole('button', { name: '專家模式' }).click();
  await mobile.getByRole('combobox', { name: '切換城市' }).selectOption('tainan');
  await mobile.goto(base + '/privacy');
  await expect(privacySwitch(mobile)).not.toBeChecked();
  await mobile.waitForTimeout(2200);
  assert.equal(deniedRequests, 0);
  assert.equal(await mobile.evaluate(() => localStorage.getItem('taiwan-house-check.vid')), null);
  await expect(banner(mobile)).toBeHidden();
  assert.equal(await mobile.evaluate(() => document.documentElement.scrollWidth), 390);
  await shot(mobile, 'privacy-mobile', { fullPage: true });
  console.log('手機 390 px 三個地圖控制可點、無橫幅遮蔽；拒絕後切模式、換城市、瀏覽隱私頁共攔截 0 次 /api/e，匿名 ID 不存在');

  const privacy = await makePage(1440, 900);
  const privacyResponse = await privacy.goto(base + '/privacy/');
  assert.equal(privacyResponse.status(), 200);
  await expect(privacy).toHaveTitle('隱私聲明｜台灣買房環境查詢地圖');
  await expect(privacy.getByRole('heading', { name: '隱私聲明', exact: true })).toBeVisible();
  await expect(banner(privacy)).toBeHidden();
  const privacyEvent = matchingResponse(privacy, 'page_view');
  await privacySwitch(privacy).check();
  assert.equal((await privacyEvent).status(), 204);
  await shot(privacy, 'privacy-desktop', { fullPage: true });
  const sourceEvent = matchingResponse(privacy, 'source_view');
  await privacy.goto(base + '/sources');
  assert.equal((await sourceEvent).status(), 204);

  for (const route of ['intro', 'sources']) {
    const page = await makePage(1440, 900);
    const response = await page.goto(base + '/' + route);
    assert.equal(response.status(), 200);
    await expect(banner(page)).toBeInViewport();
    const learnMore = banner(page).getByRole('link', { name: '了解更多' });
    await learnMore.click();
    await expect(page).toHaveURL(base + '/privacy');
    await page.goBack();
    await banner(page).getByRole('button', { name: '不用了' }).click();
    const footer = page.locator('footer');
    await footer.scrollIntoViewIfNeeded();
    await expect(footer.getByRole('link', { name: '隱私聲明' })).toHaveAttribute('href', '/privacy');
    await shot(page, route + '-footer-desktop');
    await page.close();
  }

  const narrow = await makePage(375, 812);
  await loadMap(narrow);
  const bar = narrow.locator('header').first();
  const widths = await bar.evaluate((e) => ({ scroll: e.scrollWidth, client: e.clientWidth }));
  await expect(narrow.getByRole('link', { name: '隱私', exact: true })).toBeHidden();
  await shot(narrow, 'map-375');
  await narrow.setViewportSize({ width: 640, height: 812 });
  await expect(narrow.getByRole('link', { name: '隱私', exact: true })).toBeVisible();
  console.log('375 px 頂欄寬度 ' + JSON.stringify(widths) + '；640 px 顯示隱私連結');
} finally {
  await browser.close();
  await emulator.dispose();
}

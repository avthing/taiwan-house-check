import { expect, test } from '@playwright/test';
import type { Page } from '@playwright/test';
import { join } from 'node:path';

const A: [number, number] = [121.5435, 25.042];
const B: [number, number] = [121.5525, 25.042];
const C: [number, number] = [121.5495, 25.045];
const start = '/map?c=121.5435,25.0420,14.0';
const base = '/data/compare-fixture';
const boundary = {
  type: 'FeatureCollection',
  features: [{
    type: 'Feature',
    properties: { district: '大安區' },
    geometry: { type: 'Polygon', coordinates: [[[121.52, 25.02], [121.57, 25.02], [121.57, 25.06], [121.52, 25.06], [121.52, 25.02]]] },
  }],
};
const building = {
  type: 'Feature',
  properties: {
    id: 'test-building', address: '臺北市大安區測試路1號', district: '大安區',
    count: 1, nonSpecialCount: 1, avgUnitPriceWan: 80, buildingType: '住宅大樓',
    buildingCategory: 'highrise', totalFloors: 12, hasElevator: true, ageYears: 5, ageTier: 'under10',
    latest: { date: '2026-01-19', unitPriceWan: 80, totalPriceWan: 2400 }, transactions: [],
  },
  geometry: { type: 'Point', coordinates: A },
};

async function mockData(page: Page) {
  await page.route('**/api/layers*', (route) => route.fulfill({ json: {
    schemaVersion: 1, releaseId: 'compare-fixture',
    layers: [
      { id: 'district-boundary', status: 'available', serviceType: 'static', dataUrl: `${base}/boundary.json` },
      { id: 'price-points', status: 'available', serviceType: 'static', dataUrl: `${base}/index.json` },
      { id: 'poi-mrt-exits', status: 'available', serviceType: 'static', dataUrl: `${base}/mrt.json` },
    ],
  } }));
  await page.route(`**${base}/boundary.json`, (route) => route.fulfill({ json: boundary }));
  await page.route(`**${base}/index.json`, (route) => route.fulfill({ json: {
    version: '1', period: '測試期間', totalBuildings: 1, totalTransactions: 1, maxTransactionsPerBuilding: 1,
    specialKeywords: [], districts: [{
      district: '大安區', slug: 'daan', buildingCount: 1, transactionCount: 1,
      dataUrl: `${base}/daan.json`, bbox: [121.52, 25.02, 121.57, 25.06],
    }],
  } }));
  await page.route(`**${base}/daan.json`, (route) => route.fulfill({ json: {
    type: 'FeatureCollection', metadata: { district: '大安區', slug: 'daan' }, features: [building],
  } }));
  await page.route(`**${base}/mrt.json`, (route) => route.fulfill({ json: {
    type: 'FeatureCollection', features: [{
      type: 'Feature', properties: { name: '測試捷運站' }, geometry: { type: 'Point', coordinates: A },
    }],
  } }));
}

async function mapPoint(page: Page, coordinate: [number, number]) {
  return page.evaluate((coordinate) => {
    const map = (window as Window & { __thcMap: import('maplibre-gl').Map }).__thcMap;
    const { x, y } = map.project(coordinate);
    const rect = map.getCanvas().getBoundingClientRect();
    return { x: rect.left + x, y: rect.top + y };
  }, coordinate);
}

async function clickMap(page: Page, coordinate: [number, number]) {
  const { x, y } = await mapPoint(page, coordinate);
  await page.mouse.click(x, y);
}

async function checkPin(page: Page, slot: 'A' | 'B', point: [number, number]) {
  const pin = page.getByRole('img', { name: `比較地點 ${slot}` });
  await expect(pin).toBeVisible();
  await expect.poll(async () => {
    const box = (await pin.boundingBox())!;
    const { x, y } = await mapPoint(page, point);
    return Math.hypot(x - (box.x + box.width / 2), y - (box.y + box.height));
  }).toBeLessThan(4);
}

async function screenshot(page: Page, file: string) {
  if (process.env.COMPARE_SHOT_DIR) {
    await page.screenshot({ path: join(process.env.COMPARE_SHOT_DIR, file), animations: 'disabled' });
  }
}

async function startPage(page: Page, url = start, consent = '不用了') {
  await mockData(page);
  await page.goto(url);
  await page.getByRole('button', { name: consent, exact: true }).click();
  await page.waitForFunction(() => (window as Window & { __thcMap?: import('maplibre-gl').Map }).__thcMap?.isStyleLoaded());
}

test.use({ viewport: { width: 1280, height: 800 }, reducedMotion: 'reduce' });

test('桌機加入建物及地圖點、核對圖釘與表格、回到單點、對調移除再分享還原', async ({ page, context }) => {
  await context.grantPermissions(['clipboard-read', 'clipboard-write']);
  const comparisonEvents: { name: string; props: Record<string, string> }[] = [];
  await context.route('**/api/e', (route) => {
    const event = route.request().postDataJSON();
    if (event.name.startsWith('compare_')) comparisonEvents.push({ name: event.name, props: event.props });
    return route.fulfill({ status: 204 });
  });
  await startPage(page, start, '同意');
  await page.waitForFunction(() => {
    const map = (window as Window & { __thcMap?: import('maplibre-gl').Map }).__thcMap;
    const layer = 'overlay-price-points-unclustered';
    return Boolean(map?.getLayer(layer) && map.queryRenderedFeatures({ layers: [layer] }).length);
  });
  await clickMap(page, A);
  const add = page.getByRole('button', { name: '加入比較', exact: true });
  await expect(add).toBeEnabled();
  await screenshot(page, '01-初始單點.png');
  await add.click();
  await expect(page.getByRole('button', { name: '已加入比較 A' })).toBeDisabled();
  await checkPin(page, 'A', A);
  await screenshot(page, '02-加入A.png');

  await page.getByRole('button', { name: '位置評分', exact: true }).click();
  await clickMap(page, B);
  await add.click();
  const table = page.getByRole('table', { name: '地點比較分數' });
  await expect(table.getByRole('rowheader')).toHaveCount(7);
  for (const label of ['總分', '交通', '生活', '醫療', '公園', '災害', '嫌惡']) {
    await expect(table.getByRole('rowheader', { name: new RegExp(`^${label}`) })).toBeVisible();
  }
  await expect(table.getByText('較高').first()).toBeVisible();
  await expect(table).toContainText('測試捷運站');
  await expect(table).not.toContainText('附近房價');
  await checkPin(page, 'A', A);
  await checkPin(page, 'B', B);
  await screenshot(page, '03-加入B比分表.png');

  await page.getByRole('button', { name: '回到單點' }).click();
  await expect(page.locator('[data-location-score-panel]')).toBeVisible();
  await checkPin(page, 'B', B);
  await clickMap(page, C);
  await expect(add).toBeDisabled();
  await expect(page.getByText('已選滿兩個地點，請先移除一個。')).toBeVisible();
  await page.getByRole('button', { name: '開啟比分表' }).click();
  await page.getByRole('button', { name: '對調 A／B' }).click();
  await checkPin(page, 'A', B);
  await checkPin(page, 'B', A);
  await page.getByRole('button', { name: '移除 A', exact: true }).click();
  await expect(page.getByRole('img', { name: '比較地點 A' })).toHaveCount(0);
  await checkPin(page, 'B', A);
  await page.keyboard.press('Escape');
  await add.click();
  await expect(table.getByRole('rowheader')).toHaveCount(7);
  await page.getByRole('button', { name: '複製比較連結' }).click();
  await expect(page.getByText('已複製比較連結')).toBeVisible();
  const copied = await page.evaluate(() => navigator.clipboard.readText());
  const url = new URL(copied);
  expect(url.searchParams.get('cmpA')).toMatch(/^121\.549[45]\d{2},25\.0(449|450)\d{2}$/);
  expect(url.searchParams.get('cmpB')).toBe('121.543500,25.042000');
  expect(url.href).not.toContain(encodeURIComponent(building.properties.address));
  await expect.poll(() => comparisonEvents.filter(({ name }) => name === 'compare_add')).toEqual([
    { name: 'compare_add', props: { city: 'taipei', source: 'building' } },
    { name: 'compare_add', props: { city: 'taipei', source: 'point' } },
    { name: 'compare_add', props: { city: 'taipei', source: 'point' } },
  ]);
  expect(comparisonEvents).toContainEqual({ name: 'compare_open', props: { city: 'taipei' } });
  await expect.poll(() => comparisonEvents).toContainEqual({ name: 'compare_share', props: { city: 'taipei' } });

  const restored = await context.newPage();
  await mockData(restored);
  await restored.goto(copied);
  await expect(restored.getByRole('table').getByText('較高').first()).toBeVisible();
  await expect(restored.getByRole('columnheader', { name: /地點 A/ })).toBeVisible();
  await expect(restored.getByRole('columnheader', { name: /地點 B/ })).toBeVisible();
  await expect(restored.getByText(building.properties.address)).toHaveCount(0);
});

test('定位座標警告可取消，確認才更新剪貼簿，專家模式同樣可比較', async ({ page, context }) => {
  await context.grantPermissions(['clipboard-read', 'clipboard-write']);
  await startPage(page, `${start}&mode=expert`);
  await expect(page.getByRole('button', { name: '專家模式' })).toHaveAttribute('aria-pressed', 'true');
  // 定位是另一個 change，注入定位完成後的狀態測試比較功能。
  await page.evaluate(async ({ moduleUrl, A, B }) => {
    const { mapStore } = await import(moduleUrl) as typeof import('../src/store/mapStore');
    const state = mapStore.getState();
    state.addComparison({ lng: A[0], lat: A[1], source: 'point' });
    state.addComparison({ lng: B[0], lat: B[1], source: 'locate' });
    await navigator.clipboard.writeText('比較前的剪貼簿');
  }, { moduleUrl: '/src/store/mapStore.ts', A, B });
  await expect(page.getByRole('table').getByText('較高').first()).toBeVisible();
  await page.getByRole('button', { name: '複製比較連結' }).click();
  await expect(page.getByRole('group', { name: '分享定位座標' })).toBeVisible();
  await screenshot(page, '04-分享警告.png');
  await page.getByRole('button', { name: '取消', exact: true }).click();
  expect(await page.evaluate(() => navigator.clipboard.readText())).toBe('比較前的剪貼簿');
  await page.reload();
  await page.getByRole('button', { name: '複製比較連結' }).click();
  await page.getByRole('button', { name: '確認複製' }).click();
  await expect(page.getByText('已複製比較連結')).toBeVisible();
  expect(await page.evaluate(() => navigator.clipboard.readText())).toContain('cmpB=121.552500,25.042000');
  await page.setViewportSize({ width: 1440, height: 900 });
  await checkPin(page, 'B', B);
  await screenshot(page, '06-1440專家比分表.png');
});

test('市界外的網址座標棄用，另一點仍有效，切縣市清空並提示', async ({ page }) => {
  // B 在臺北外框內、行政區多邊形外。
  await startPage(page, `${start}&cmpA=121.5435,25.0420&cmpB=121.4900,25.0400`);
  await expect(page.getByText('已略過格式錯誤或不在目前縣市的比較地點。')).toBeVisible();
  await checkPin(page, 'A', A);
  await expect(page.getByRole('img', { name: '比較地點 B' })).toHaveCount(0);
  expect(new URL(page.url()).searchParams.has('cmpB')).toBe(false);
  await page.getByRole('combobox', { name: '切換城市' }).selectOption('taichung');
  await expect(page.getByText('切換縣市，已清空比較地點。')).toBeVisible();
  await expect(page.getByRole('img', { name: '比較地點 A' })).toHaveCount(0);
  expect(new URL(page.url()).searchParams.has('cmpA')).toBe(false);
});

test('899px 不渲染比較面板、入口及圖釘，900px 顯示比較', async ({ page }) => {
  await startPage(page, `${start}&cmpA=121.5435,25.0420&cmpB=121.5525,25.0420`);
  await page.getByRole('button', { name: '回到單點' }).click();
  await page.getByRole('button', { name: '位置評分', exact: true }).click();
  await clickMap(page, C);
  await expect(page.getByRole('button', { name: '加入比較', exact: true })).toBeDisabled();
  await page.setViewportSize({ width: 899, height: 800 });
  await expect(page.locator('[data-location-score-panel]')).toBeAttached();
  await expect(page.getByRole('button', { name: '加入比較', exact: true })).toHaveCount(0);
  await expect(page.locator('[data-comparison-panel], [data-comparison-pin]')).toHaveCount(0);
  await page.setViewportSize({ width: 900, height: 800 });
  await page.getByRole('button', { name: '開啟比分表' }).click();
  await expect(page.getByRole('table', { name: '地點比較分數' })).toBeVisible();
  await page.setViewportSize({ width: 899, height: 800 });
  await expect(page.locator('[data-comparison-panel], [data-comparison-pin]')).toHaveCount(0);
});

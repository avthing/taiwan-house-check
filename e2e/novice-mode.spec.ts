import { expect, test } from '@playwright/test';
import type { Page } from '@playwright/test';

/**
 * 雙模式第二批（新手模式內容）冒煙測試。
 * 沿用條件找房 e2e 的 mock 寫法：page.route 攔截 /api 與 /data，餵入小型合成
 * 資料（臺北 3 棟），不依賴 wrangler dev（8787）。
 * mock 建物帶完整六項評分（交通 100、生活 80、醫療 60、公園 40、
 * 自然災害 −20、嫌惡 −8），結論卡總分應為 51（加權 78.75 − 扣 28）。
 * 驗收：預設新手（篩選條件在上方、進階收合、沒有分頁）→ 設定條件後推薦前 10 名 →
 * 點結果開結論卡（大總分＋動態三項）→ 切專家恢復完整版面。
 */

function measurements(mrtDistanceM: number | null) {
  return {
    transit: {
      mrtNearestName: '捷運站',
      mrtDistanceM,
      busNearestName: '公車站',
      busDistanceM: 150,
      busBonus: 5,
    },
    living: { storeCount500: 20, nearestName: '全家', nearestDistanceM: 120 },
    medical: {
      nearestName: '醫院',
      nearestKind: 'hospital',
      nearestDistanceM: 800,
      hospitalDistanceM: 800,
      clinicDistanceM: 300,
    },
    park: { nearestName: '公園', nearestDistanceM: 250, count800: 12 },
    hazard: { worstScenario: null, depthLevel: null, minDepthCm: null, deduction: 0, liquefactionScored: false },
    nimby: {
      nearestName: null,
      nearestKind: null,
      distanceM: null,
      standardDistanceM: null,
      towerDistanceM: null,
      templeDistanceM: null,
      deduction: 0,
    },
  };
}

function makeFeature(id: string, district: string, address: string, lng: number, lat: number, unitPrice: number) {
  return {
    type: 'Feature',
    properties: {
      id,
      address,
      district,
      count: 2,
      nonSpecialCount: 2,
      avgUnitPriceWan: unitPrice,
      buildingType: '住宅大樓',
      buildingCategory: 'highrise',
      totalFloors: 12,
      hasElevator: true,
      builtYearMonth: '11001',
      ageYears: 5,
      ageTier: 'under10',
      latest: { date: '2026-01-19', unitPriceWan: unitPrice, totalPriceWan: unitPrice * 30 },
      livability: {
        score: 51,
        scoreWithTemple: 51,
        items: [
          { key: 'transit', label: '交通', nearest: '捷運站', distanceM: 400, points: 100, scored: true, detail: null, updatedAt: null },
          { key: 'living', label: '生活機能', nearest: '全家', distanceM: 120, points: 80, scored: true, detail: null, updatedAt: null },
          { key: 'medical', label: '醫療', nearest: '醫院', distanceM: 800, points: 60, scored: true, detail: null, updatedAt: null },
          { key: 'park', label: '公園', nearest: '公園', distanceM: 250, points: 40, scored: true, detail: null, updatedAt: null },
          { key: 'hazard', label: '自然災害', nearest: null, distanceM: null, points: -20, scored: true, detail: '淹水扣 12 分、斷層扣 8 分', updatedAt: null },
          { key: 'nimby', label: '嫌惡設施', nearest: null, distanceM: null, points: -8, scored: true, detail: null, updatedAt: null },
        ],
        measurements: measurements(400),
        weights: { transit: 30, living: 25, medical: 15, park: 10 },
      },
      transactions: [],
    },
    geometry: { type: 'Point', coordinates: [lng, lat] },
  };
}

function manifestFor(cityId: string) {
  const layers: Record<string, unknown>[] = [];
  if (cityId === 'taipei') {
    layers.push({ id: 'price-points', status: 'available', serviceType: 'static', dataUrl: `/data/${cityId}-x/price-points/index.json` });
  }
  layers.push({ id: 'poi-schools', status: 'available', serviceType: 'static', dataUrl: `/data/${cityId}-x/poi/schools.geojson` });
  layers.push({ id: 'poi-stores', status: 'available', serviceType: 'static', dataUrl: `/data/${cityId}-x/poi/stores.geojson` });
  layers.push({ id: 'poi-pharmacy', status: 'available', serviceType: 'static', dataUrl: `/data/${cityId}-x/poi/pharmacy.geojson` });
  return { schemaVersion: 1, releaseId: `${cityId}-x`, layers };
}

async function mockNoviceData(page: Page) {
  await page.route('**/api/layers*', async (route) => {
    const url = new URL(route.request().url());
    const cityId = url.searchParams.get('city') ?? 'taipei';
    await route.fulfill({ status: 200, contentType: 'application/json', body: JSON.stringify(manifestFor(cityId)) });
  });
  await page.route('**/data/*/price-points/index.json', async (route) => {
    await route.fulfill({
      status: 200,
      contentType: 'application/json',
      body: JSON.stringify({
        version: '1',
        period: '2025 Q4～2026 Q3',
        totalBuildings: 3,
        totalTransactions: 0,
        maxTransactionsPerBuilding: 1,
        specialKeywords: [],
        districts: [
          { district: '大安區', slug: 'daan', buildingCount: 2, dataUrl: '/data/taipei-x/price-points/daan.geojson', transactionCount: 2, bbox: null },
          { district: '中山區', slug: 'zhongshan', buildingCount: 1, dataUrl: '/data/taipei-x/price-points/zhongshan.geojson', transactionCount: 1, bbox: null },
        ],
      }),
    });
  });
  await page.route('**/data/*/price-points/daan.geojson', async (route) => {
    await route.fulfill({
      status: 200,
      contentType: 'application/json',
      body: JSON.stringify({
        type: 'FeatureCollection',
        metadata: { district: '大安區', slug: 'daan', period: 'p', buildingCount: 2, transactionCount: 0, bbox: null },
        features: [
          makeFeature('t1', '大安區', '臺北市大安區測試路1號', 121.5435, 25.042, 80),
          makeFeature('t2', '大安區', '臺北市大安區測試路2號', 121.585, 25.06, 55),
        ],
      }),
    });
  });
  await page.route('**/data/*/price-points/zhongshan.geojson', async (route) => {
    await route.fulfill({
      status: 200,
      contentType: 'application/json',
      body: JSON.stringify({
        type: 'FeatureCollection',
        metadata: { district: '中山區', slug: 'zhongshan', period: 'p', buildingCount: 1, transactionCount: 0, bbox: null },
        features: [makeFeature('t3', '中山區', '臺北市中山區測試路3號', 121.5, 25.075, 65)],
      }),
    });
  });
  await page.route('**/data/*/poi/*.geojson', async (route) => {
    await route.fulfill({
      status: 200,
      contentType: 'application/json',
      body: JSON.stringify({
        type: 'FeatureCollection',
        features: [
          { type: 'Feature', properties: { id: 'p1', name: '學校', subcategory: '學校' }, geometry: { type: 'Point', coordinates: [121.544, 25.0425] } },
        ],
      }),
    });
  });
}

test('新手模式預設：篩選條件在上方、沒有分頁，進階只展開全部圖層；展開狀態重新整理後記住', async ({ page }) => {
  await page.setViewportSize({ width: 1280, height: 800 });
  await page.goto('/');
  await expect(page.locator('[data-mode="novice"]')).toBeAttached();
  await expect(page.getByRole('heading', { name: '篩選條件' })).toBeVisible();
  await expect(page.getByRole('button', { name: /進階/ })).toBeVisible();
  await expect(page.getByRole('tab')).toHaveCount(0);

  // 點開進階：下方出現「全部圖層」標題列（沒有分頁，篩選條件仍在上方）；再點收合：標題列消失
  await page.getByRole('button', { name: /進階/ }).click();
  await expect(page.getByRole('button', { name: /全部圖層/ })).toBeVisible();
  await expect(page.getByRole('heading', { name: '篩選條件' })).toBeVisible();
  await expect(page.getByRole('tab')).toHaveCount(0);
  await page.getByRole('button', { name: /全部圖層/ }).click();
  await expect(page.getByRole('button', { name: /進階/ })).toBeVisible();

  // 展開狀態記住：點開後重新整理，全部圖層標題列仍在
  await page.getByRole('button', { name: /進階/ }).click();
  await page.reload();
  await expect(page.getByRole('button', { name: /全部圖層/ })).toBeVisible();
});

test('新手模式：設定總價後推薦前 10 名，點結果，結論卡顯示大總分與動態三項', async ({ page }) => {
  await page.setViewportSize({ width: 1280, height: 800 });
  await mockNoviceData(page);
  await page.goto('/');
  await expect(page.locator('.map-frame canvas').first()).toBeVisible();

  await page.getByLabel('總價', { exact: true }).selectOption('custom');
  await page.getByLabel('總價上限', { exact: true }).fill('3000');
  await page.getByRole('button', { name: '推薦前 10 名（依最近一筆成交）' }).click();
  await expect(page.getByText('Top 3 推薦地點')).toBeVisible();

  await page.getByRole('button', { name: /第 1 名/ }).first().click();
  await expect(page.getByTestId('verdict-total')).toHaveText('51');
  await expect(page.getByTestId('verdict-summary')).toHaveText('交通最加分，自然災害扣最多');
  await expect(page.getByTestId('verdict-factor-transit')).toHaveText('+37.5');
  await expect(page.getByTestId('verdict-factor-living')).toHaveText('+25');
  await expect(page.getByTestId('verdict-factor-hazard')).toHaveText('-20');

  // 完整明細收在展開區：未展開看不到，點開才看得到（實價登錄彙總為明細面板標記）
  await expect(page.getByText('實價登錄彙總')).toHaveCount(0);
  await page.getByRole('button', { name: '查看完整明細' }).click();
  await expect(page.getByText('實價登錄彙總')).toBeVisible();
});

test('切到專家模式：進階按鈕消失，兩個分頁直接顯示', async ({ page }) => {
  await page.setViewportSize({ width: 1280, height: 800 });
  await page.goto('/');
  await expect(page.locator('[data-mode="novice"]')).toBeAttached();

  await page.getByRole('button', { name: '專家模式' }).click();
  await expect(page.locator('[data-mode="expert"]')).toBeAttached();
  await expect(page.getByRole('heading', { name: '篩選條件' })).toHaveCount(0);
  await expect(page.getByRole('button', { name: /進階/ })).toHaveCount(0);
  await expect(page.getByRole('tab', { name: '篩選條件' })).toBeVisible();
  await expect(page.getByRole('tab', { name: '全部圖層' })).toBeVisible();
  await expect(page.getByRole('tab')).toHaveCount(2);
});

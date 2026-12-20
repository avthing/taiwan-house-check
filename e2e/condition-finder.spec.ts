import { expect, test } from '@playwright/test';
import type { Page } from '@playwright/test';

/**
 * 條件找房冒煙測試（Playwright）。
 * 以 page.route 攔截 /api 與 /data，餵入小型合成資料（臺北 3 棟），
 * 不依賴 wrangler dev（8787）；manifest 不含 basemap 圖層，地圖以空白
 * style 載入（mapRuntime 無 basemap 時用空 style，load 事件仍會觸發）。
 * 驗收：開條件表單 → 填一組條件 → 看到 Top 10（此處 Top 3）→ 地圖打點出現 → 點列／點打點開周邊檢視。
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

function makeFeature(id: string, district: string, address: string, lng: number, lat: number, unitPrice: number, score: number) {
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
        score,
        scoreWithTemple: score,
        items: [{ key: 'transit', points: 90 }],
        measurements: measurements(400),
        weights: { transit: 30, living: 25, medical: 15, park: 10 },
      },
      transactions: [],
    },
    geometry: { type: 'Point', coordinates: [lng, lat] },
  };
}

function manifestFor(cityId: string, extraPriceCities: string[] = []) {
  const layers: Record<string, unknown>[] = [];
  if (cityId === 'taipei' || extraPriceCities.includes(cityId)) {
    layers.push({ id: 'price-points', status: 'available', serviceType: 'static', dataUrl: `/data/${cityId}-x/price-points/index.json` });
  }
  layers.push({ id: 'poi-schools', status: 'available', serviceType: 'static', dataUrl: `/data/${cityId}-x/poi/schools.geojson` });
  layers.push({ id: 'poi-stores', status: 'available', serviceType: 'static', dataUrl: `/data/${cityId}-x/poi/stores.geojson` });
  layers.push({ id: 'poi-pharmacy', status: 'available', serviceType: 'static', dataUrl: `/data/${cityId}-x/poi/pharmacy.geojson` });
  return { schemaVersion: 1, releaseId: `${cityId}-x`, layers };
}

async function mockFinderData(page: Page, extraPriceCities: string[] = []) {
  await page.route('**/api/layers*', async (route) => {
    const url = new URL(route.request().url());
    const cityId = url.searchParams.get('city') ?? 'taipei';
    await route.fulfill({ status: 200, contentType: 'application/json', body: JSON.stringify(manifestFor(cityId, extraPriceCities)) });
  });
  await page.route('**/data/*/price-points/index.json', async (route) => {
    const isNewTaipei = route.request().url().includes('/newtaipei-x/');
    await route.fulfill({
      status: 200,
      contentType: 'application/json',
      body: JSON.stringify(
        isNewTaipei
          ? {
              version: '1',
              period: '2025 Q4～2026 Q3',
              totalBuildings: 1,
              totalTransactions: 0,
              maxTransactionsPerBuilding: 1,
              specialKeywords: [],
              districts: [
                { district: '板橋區', slug: 'banqiao', buildingCount: 1, dataUrl: '/data/newtaipei-x/price-points/banqiao.geojson', transactionCount: 1, bbox: null },
              ],
            }
          : {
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
            },
      ),
    });
  });
  await page.route('**/data/*/price-points/banqiao.geojson', async (route) => {
    await route.fulfill({
      status: 200,
      contentType: 'application/json',
      body: JSON.stringify({
        type: 'FeatureCollection',
        metadata: { district: '板橋區', slug: 'banqiao', period: 'p', buildingCount: 1, transactionCount: 0, bbox: null },
        features: [
          makeFeature('n1', '板橋區', '新北市板橋區測試路1號', 121.46, 25.01, 75, 99),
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
          makeFeature('t1', '大安區', '臺北市大安區測試路1號', 121.5435, 25.042, 80, 82),
          // t2 刻意與 t1 拉開（約 4km），避免預設縮放下編號打點重疊、點擊判讀不清
          makeFeature('t2', '大安區', '臺北市大安區測試路2號', 121.585, 25.06, 55, 70),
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
        features: [
          makeFeature('t3', '中山區', '臺北市中山區測試路3號', 121.5, 25.075, 65, 78),
        ],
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

/** 搜尋範圍是複選下拉：先勾要的、再取消其餘的（至少要留一個縣市）。 */
async function chooseCities(page: Page, names: string[]) {
  await page.getByRole('button', { name: /^搜尋範圍：/ }).click();
  const group = page.getByRole('group', { name: '搜尋範圍' });
  const boxes = group.getByRole('checkbox');
  const count = await boxes.count();
  for (const wantChecked of [true, false]) {
    for (let i = 0; i < count; i += 1) {
      const box = boxes.nth(i);
      const label = (await group.locator('label').nth(i).innerText()).trim();
      const wanted = names.some((n) => label.includes(n));
      if (wanted === wantChecked && (await box.isChecked()) !== wantChecked) await box.setChecked(wantChecked);
    }
  }
  await page.getByRole('button', { name: /^搜尋範圍：/ }).click();
}

async function openFinderAndSearch(
  page: Page,
  fill: (page: Page) => Promise<void>,
  { cities, extraPriceCities = [], query = '' }: { cities?: string[]; extraPriceCities?: string[]; query?: string } = {},
) {
  await page.setViewportSize({ width: 1280, height: 800 });
  await mockFinderData(page, extraPriceCities);
  // 專家模式「篩選條件」分頁直接顯示全部條件；搜尋範圍預設是目前縣市（臺北市）。
  await page.goto(`/?mode=expert${query}`);
  await expect(page.locator('.map-frame canvas').first()).toBeVisible();
  if (cities) await chooseCities(page, cities);
  await fill(page);
  await page.getByRole('button', { name: '推薦前 10 名（依最近一筆成交）' }).click();
}

test('條件找房：填條件後看到 Top 3，地圖出現 3 個編號打點', async ({ page }) => {
  await openFinderAndSearch(page, async (p) => {
    await p.getByLabel('單價上限', { exact: true }).fill('90');
    await p.getByLabel('捷運站').selectOption('500');
  }, { cities: ['臺北市', '基隆市'] });
  await expect(page.getByText('Top 3 推薦地點')).toBeVisible();
  await expect(page.getByText('總分 82 分').first()).toBeVisible();
  // 搜尋範圍含基隆時，基隆無逐棟資料應明確提示
  await expect(page.getByText('基隆市目前無逐棟成交資料')).toBeVisible();

  // 地圖打點：source 與圖層存在、3 個編號點（DEV 專用 __thcMap 驗證）
  await expect
    .poll(async () =>
      page.evaluate(() => {
        const m = (window as unknown as { __thcMap?: { getSource: (id: string) => unknown; getLayer: (id: string) => unknown } }).__thcMap;
        if (!m) return null;
        const src = m.getSource('src-finder-results') as
          | { serialize?: () => { data?: { features?: unknown[] } }; _data?: { features?: unknown[] } }
          | undefined;
        if (!src) return null;
        const data = src.serialize?.().data ?? src._data;
        return { hasLayer: Boolean(m.getLayer('overlay-finder-results')), count: data?.features?.length ?? null };
      }),
    )
    .toEqual({ hasLayer: true, count: 3 });
});

test('條件找房：點結果列飛到地點並開啟周邊檢視', async ({ page }) => {
  await openFinderAndSearch(page, async (p) => {
    await p.getByLabel('單價上限', { exact: true }).fill('90');
    await p.getByLabel('捷運站').selectOption('500');
  });
  await expect(page.getByText('Top 3 推薦地點')).toBeVisible();
  await page.getByRole('button', { name: /第 1 名：臺北市/ }).click();
  const inspector = page.locator('aside[aria-label="檢視面板"]');
  await expect(inspector).toBeVisible();
  await expect(inspector).toContainText('臺北市大安區測試路1號');
});

test('條件找房：點地圖編號點開啟該地點周邊檢視', async ({ page }) => {
  await openFinderAndSearch(page, async (p) => {
    await p.getByLabel('單價上限', { exact: true }).fill('90');
    await p.getByLabel('捷運站').selectOption('500');
  });
  await expect(page.getByText('Top 3 推薦地點')).toBeVisible();
  // 注意：不在此先點結果列飛往——飛到 16.5 倍率後第 2 名會移出可見地圖範圍；
  // 直接在預設視角（12.5）點第 2 名編號點，編號打點在任何縮放都可點。
  // 另：地圖 style 需先完成載入（mock 環境空 style 約 2 秒），否則打點尚未渲染、點擊無效。
  await page.waitForFunction(() => {
    const m = (window as unknown as { __thcMap?: { isStyleLoaded: () => boolean; queryRenderedFeatures: (opts: { layers: string[] }) => unknown[] } }).__thcMap;
    return Boolean(m) && m.isStyleLoaded() && m.queryRenderedFeatures({ layers: ['overlay-finder-results'] }).length > 0;
  });
  const inspector = page.locator('aside[aria-label="檢視面板"]');
  const point = await page.evaluate(() => {
    const m = (window as unknown as {
      __thcMap?: {
        project: (lngLat: [number, number]) => { x: number; y: number };
        getCanvas: () => { getBoundingClientRect: () => { left: number; top: number } };
      };
    }).__thcMap;
    if (!m) throw new Error('__thcMap 不可用');
    const p = m.project([121.585, 25.06]);
    const rect = m.getCanvas().getBoundingClientRect();
    return { x: rect.left + p.x, y: rect.top + p.y };
  });
  await page.mouse.click(point.x, point.y);
  await expect(inspector).toContainText('臺北市大安區測試路2號');
});

test('條件找房：條件太嚴時放寬捷運距離並說明', async ({ page }) => {
  // 200 公尺不在下拉的固定選項裡，用網址帶入（面板會多出該選項）。
  await openFinderAndSearch(page, async () => {}, { query: '&sfMrt=200' });
  await expect(page.getByText('捷運距離放寬至 400 公尺')).toBeVisible();
  await expect(page.getByText('Top 3 推薦地點')).toBeVisible();
});

test('條件找房：跨縣市點第 1 名（臺北→新北）不空白、切城市後飛往並開檢視面板', async ({ page }) => {
  // 2026-12-10 實測 bug：跨縣市點擊時整頁變空白（打點 cleanup 對已銷毀地圖拋錯、
  // App 無 error boundary）。此測試以新北 99 分建物為第 1 名重現該路徑。
  await openFinderAndSearch(
    page,
    async (p) => {
      await p.getByLabel('單價上限', { exact: true }).fill('90');
      await p.getByLabel('捷運站').selectOption('500');
    },
    { cities: ['臺北市', '新北市'], extraPriceCities: ['newtaipei'] },
  );
  await expect(page.getByText('Top 4 推薦地點')).toBeVisible();
  await page.getByRole('button', { name: /第 1 名：新北市/ }).click();

  // 整頁不可空白：App 外殼仍在、網址切到新北市、檢視面板開啟目標建物
  await expect(page.getByText('台灣買房環境查詢地圖')).toBeVisible();
  await expect.poll(() => page.url()).toContain('city=newtaipei');
  const inspector = page.locator('aside[aria-label="檢視面板"]');
  await expect(inspector).toBeVisible();
  await expect(inspector).toContainText('新北市板橋區測試路1號');
  // 結果清單在切城市後保留（非無聲消失）
  await expect(page.getByText('Top 4 推薦地點')).toBeVisible();
});

test('條件找房：改條件後上一輪推薦立刻消失，再按一次才重新推薦（快取命中也顯示載入狀態）', async ({ page }) => {
  // 2026-12-20 Barry：條件一改，原本推薦的前 10 名就清掉，要自己再按一次。
  await openFinderAndSearch(page, async (p) => {
    await p.getByLabel('單價上限', { exact: true }).fill('90');
    await p.getByLabel('捷運站').selectOption('500');
  });
  await expect(page.getByText('Top 3 推薦地點')).toBeVisible();
  const inspector = page.locator('aside[aria-label="檢視面板"]');
  await expect(inspector).toBeHidden();

  // 改條件（總價上限 2000 萬，排除總價 2400 萬的第 1 名 t1）：舊結果立刻消失。
  await page.getByLabel('總價上限', { exact: true }).fill('2000');
  await expect(page.getByText('Top 3 推薦地點')).toHaveCount(0);
  await expect(page.getByRole('button', { name: /^第 1 名/ })).toHaveCount(0);

  // 自己再按一次：快取命中也看得到搜尋中狀態（取消搜尋按鈕），之後只剩 2 名。
  await page.getByRole('button', { name: '推薦前 10 名（依最近一筆成交）' }).click();
  await expect(page.getByRole('button', { name: '取消搜尋' })).toBeVisible();
  await expect(page.getByText('Top 2 推薦地點')).toBeVisible();
  await expect(page.getByRole('button', { name: /^第 1 名：臺北市中山區/ })).toBeVisible();
  await expect(inspector).toBeHidden();
});

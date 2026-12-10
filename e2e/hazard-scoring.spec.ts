import { expect, test } from '@playwright/test';
import type { Page } from '@playwright/test';

/**
 * 自然災害評分冒煙測試（Playwright）。
 * 以 page.route 攔截 /api 與 /data，餵入小型合成資料（臺北 1 棟＋四災分級檔），
 * 不依賴 wrangler dev（8787）；manifest 不含 basemap 圖層，地圖以空白
 * style 載入（mapRuntime 無 basemap 時用空 style，load 事件仍會觸發）。
 * 驗收：
 * 1. 點建物開檢視面板，災害子項各列一行（不需展開），0 分／無資料合併成一句，共用上限封頂說明在扣分標題。
 * 2. 「位置評分」模式點地圖任意位置，即時重算的災害明細與儲存值一致（四災皆扣、合計封頂 20）。
 * 3. 「全部圖層」→「自然現象」群組：土石流／地質敏感區圖層勾選後地圖出現圖層、取消後隱藏。
 */

const BUILDING_LNG = 121.5435;
const BUILDING_LAT = 25.042;

function hazardMeasurements() {
  return {
    transit: {
      mrtNearestName: '捷運站',
      mrtDistanceM: 400,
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
    hazard: {
      worstScenario: null,
      depthLevel: null,
      minDepthCm: null,
      deduction: 20,
      floodScored: false,
      faultDistanceM: 50,
      liquefactionLevel: 'high',
      liquefactionScored: true,
      debrisFlowRisk: 'high',
      debrisFlowScored: true,
      sensitiveLandslide: true,
      sensitiveScored: true,
    },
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

const STORED_HAZARD_DETAIL =
  '淹水：資料未提供，未計分；活動斷層扣 8 分（最近斷層線約 50 公尺）；土壤液化扣 8 分（高潛勢）；' +
  '土石流扣 8 分（高風險，落在影響範圍內）；地質敏感區：位於山崩與地滑敏感區內，扣 6 分；' +
  '合計扣 20 分（原始合計 30 分，已達淹水＋四種災害共用上限 20 分）';

function manifestFor() {
  return {
    schemaVersion: 1,
    releaseId: 'taipei-x',
    layers: [
      { id: 'price-points', status: 'available', serviceType: 'static', dataUrl: '/data/taipei-x/price-points/index.json' },
      { id: 'district-score', title: '行政區環境參考分數', status: 'available', serviceType: 'static', dataUrl: '/data/taipei-x/district-score.geojson' },
      { id: 'active-fault', title: '活動斷層分布圖', status: 'available', serviceType: 'wms', dataUrl: null, scoringDataUrl: '/data/taipei-x/hazard-fault.geojson' },
      { id: 'soil-liquefaction', title: '初級土壤液化潛勢', status: 'available', serviceType: 'wms', dataUrl: null, scoringDataUrl: '/data/taipei-x/hazard-liquefaction.geojson' },
      { id: 'debris-flow', title: '土石流潛勢溪流影響範圍', status: 'available', serviceType: 'static', dataUrl: '/data/taipei-x/hazard-debrisflow.geojson' },
      { id: 'landslide-sensitive-zone', title: '山崩與地滑地質敏感區', status: 'available', serviceType: 'static', dataUrl: '/data/taipei-x/hazard-sensitive.geojson' },
    ],
  };
}

function squareAround(lng: number, lat: number, d: number): number[][][] {
  return [[
    [lng - d, lat - d],
    [lng + d, lat - d],
    [lng + d, lat + d],
    [lng - d, lat + d],
    [lng - d, lat - d],
  ]];
}

function hazardGeoJson(kind: 'fault' | 'liquefaction' | 'debrisflow' | 'sensitive') {
  if (kind === 'fault') {
    return {
      type: 'FeatureCollection',
      features: [{
        type: 'Feature',
        properties: { name: '測試斷層', type: '第一類' },
        geometry: { type: 'LineString', coordinates: [[121.544, 25.03], [121.544, 25.054]] },
      }],
    };
  }
  const props =
    kind === 'liquefaction' ? { level: 'high' } :
    kind === 'debrisflow' ? { risk: 'high' } : {};
  return {
    type: 'FeatureCollection',
    features: [{
      type: 'Feature',
      properties: props,
      geometry: { type: 'Polygon', coordinates: squareAround(BUILDING_LNG, BUILDING_LAT, 0.002) },
    }],
  };
}

async function mockHazardData(page: Page) {
  await page.route('**/api/layers*', async (route) => {
    await route.fulfill({ status: 200, contentType: 'application/json', body: JSON.stringify(manifestFor()) });
  });
  await page.route('**/data/*/price-points/index.json', async (route) => {
    await route.fulfill({
      status: 200,
      contentType: 'application/json',
      body: JSON.stringify({
        version: '1',
        period: '2025 Q4～2026 Q3',
        totalBuildings: 1,
        totalTransactions: 0,
        maxTransactionsPerBuilding: 1,
        specialKeywords: [],
        districts: [
          { district: '大安區', slug: 'daan', buildingCount: 1, dataUrl: '/data/taipei-x/price-points/daan.geojson', transactionCount: 1, bbox: [121.5, 25.02, 121.58, 25.06] },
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
        metadata: { district: '大安區', slug: 'daan', period: 'p', buildingCount: 1, transactionCount: 0, bbox: null },
        features: [{
          type: 'Feature',
          properties: {
            id: 't1',
            address: '臺北市大安區測試路1號',
            district: '大安區',
            count: 1,
            nonSpecialCount: 1,
            avgUnitPriceWan: 80,
            buildingType: '住宅大樓',
            buildingCategory: 'highrise',
            totalFloors: 12,
            hasElevator: true,
            builtYearMonth: '11001',
            ageYears: 5,
            ageTier: 'under10',
            latest: { date: '2026-01-19', unitPriceWan: 80, totalPriceWan: 2400 },
            livability: {
              score: 62,
              scoreWithTemple: 62,
              items: [
                { key: 'transit', label: '交通', nearest: '捷運站', distanceM: 400, points: 90, scored: true, detail: null, updatedAt: null },
                { key: 'hazard', label: '自然災害', nearest: null, distanceM: null, points: -20, scored: true, detail: STORED_HAZARD_DETAIL, updatedAt: null },
              ],
              measurements: hazardMeasurements(),
              weights: { transit: 30, living: 25, medical: 15, park: 10 },
            },
            transactions: [],
          },
          geometry: { type: 'Point', coordinates: [BUILDING_LNG, BUILDING_LAT] },
        }],
      }),
    });
  });
  await page.route('**/data/*/district-score.geojson', async (route) => {
    await route.fulfill({ status: 200, contentType: 'application/json', body: JSON.stringify({ type: 'FeatureCollection', features: [] }) });
  });
  await page.route('**/data/*/hazard-fault.geojson', async (route) => {
    await route.fulfill({ status: 200, contentType: 'application/json', body: JSON.stringify(hazardGeoJson('fault')) });
  });  await page.route('**/data/*/hazard-liquefaction.geojson', async (route) => {
    await route.fulfill({ status: 200, contentType: 'application/json', body: JSON.stringify(hazardGeoJson('liquefaction')) });
  });
  await page.route('**/data/*/hazard-debrisflow.geojson', async (route) => {
    await route.fulfill({ status: 200, contentType: 'application/json', body: JSON.stringify(hazardGeoJson('debrisflow')) });
  });
  await page.route('**/data/*/hazard-sensitive.geojson', async (route) => {
    await route.fulfill({ status: 200, contentType: 'application/json', body: JSON.stringify(hazardGeoJson('sensitive')) });
  });
  await page.route('**/data/*/poi/*.geojson', async (route) => {
    await route.fulfill({ status: 200, contentType: 'application/json', body: JSON.stringify({ type: 'FeatureCollection', features: [] }) });
  });
}

async function openPage(page: Page) {
  await page.setViewportSize({ width: 1280, height: 800 });
  await mockHazardData(page);
  // 本檔測專家模式檢視面板／圖層：以 ?mode=expert 進站（預設新手檢視面板為結論卡、圖層收進「進階」）。
  await page.goto('/?mode=expert');
  await expect(page.locator('.map-frame canvas').first()).toBeVisible();
}

async function clickMapAt(page: Page, lng: number, lat: number) {
  const point = await page.evaluate(([targetLng, targetLat]: [number, number]) => {
    const m = (window as unknown as {
      __thcMap?: {
        project: (lngLat: [number, number]) => { x: number; y: number };
        getCanvas: () => { getBoundingClientRect: () => { left: number; top: number } };
      };
    }).__thcMap;
    if (!m) throw new Error('__thcMap 不可用');
    const p = m.project([targetLng, targetLat]);
    const rect = m.getCanvas().getBoundingClientRect();
    return { x: rect.left + p.x, y: rect.top + p.y };
  }, [lng, lat] as [number, number]);
  await page.mouse.click(point.x, point.y);
}

test('檢視面板：點建物看到自然災害逐項一行扣分明細與共用上限封頂', async ({ page }) => {
  await openPage(page);
  // 評分模式由 district-score 圖層開關控制，預設關閉；先在圖層面板開啟
  await page.getByRole('tab', { name: '全部圖層' }).click();
  await page.getByRole('button', { name: '行政區群組展開' }).click();
  await page.getByRole('checkbox', { name: '評分模式（環境參考分數）' }).check();
  // 逐棟標記只在 zoom ≥ 13（叢集）／≥ 14.5（圖示）出現；預設 12.5 看不到，先拉到 14（叢集模式，單棟以 unclustered 呈現）
  await page.evaluate(() => {
    const m = (window as unknown as { __thcMap?: { setZoom: (z: number) => void } }).__thcMap;
    m?.setZoom(14);
  });
  await page.waitForFunction(() => {
    const m = (window as unknown as { __thcMap?: { isStyleLoaded: () => boolean; queryRenderedFeatures: (opts: { layers: string[] }) => unknown[] } }).__thcMap;
    return Boolean(m) && m.isStyleLoaded() && m.queryRenderedFeatures({ layers: ['overlay-price-points-unclustered'] }).length > 0;
  });
  await clickMapAt(page, BUILDING_LNG, BUILDING_LAT);
  const inspector = page.locator('aside[aria-label="檢視面板"]');
  await expect(inspector).toBeVisible();
  await expect(inspector).toContainText('臺北市大安區測試路1號');
  // 檢視面板重寫：災害子項各列一行（純文字、不需展開）；無資料的淹水合併成一句
  await expect(inspector).toContainText('活動斷層');
  await expect(inspector).toContainText('最近斷層線約 50 公尺');
  await expect(inspector).toContainText('土壤液化');
  await expect(inspector).toContainText('高潛勢');
  await expect(inspector).toContainText('土石流');
  await expect(inspector).toContainText('高風險，落在影響範圍內');
  await expect(inspector).toContainText('地質敏感區');
  await expect(inspector).toContainText('扣 6 分');
  await expect(inspector).toContainText('位於山崩與地滑敏感區內');
  await expect(inspector).toContainText('其他災害');
  await expect(inspector).toContainText('淹水無資料');
  await expect(inspector).toContainText('災害原始合計 30 分，已達上限 20 分');
});

test('位置評分：點地圖任意位置，即時重算的災害明細與封頂一致', async ({ page }) => {
  await openPage(page);
  await page.waitForFunction(() => {
    const m = (window as unknown as { __thcMap?: { isStyleLoaded: () => boolean } }).__thcMap;
    return Boolean(m) && m.isStyleLoaded();
  });
  await page.getByRole('button', { name: '位置評分' }).click();
  await clickMapAt(page, BUILDING_LNG, BUILDING_LAT);
  const inspector = page.locator('aside[aria-label="檢視面板"]');
  await expect(inspector).toBeVisible();
  await expect(inspector).toContainText('位置評分');
  // 檢視面板重寫：災害子項各列一行（純文字、不需展開）；無資料的淹水合併成一句
  // 位置評分為即時量測，點擊落點與建物錨點略有偏移，斷層距離不斷言精確值
  await expect(inspector).toContainText('活動斷層');
  await expect(inspector).toContainText('最近斷層線約');
  await expect(inspector).toContainText('土壤液化');
  await expect(inspector).toContainText('高潛勢');
  await expect(inspector).toContainText('土石流');
  await expect(inspector).toContainText('高風險，落在影響範圍內');
  await expect(inspector).toContainText('地質敏感區');
  await expect(inspector).toContainText('扣 6 分');
  await expect(inspector).toContainText('位於山崩與地滑敏感區內');
  await expect(inspector).toContainText('其他災害');
  await expect(inspector).toContainText('淹水無資料');
  await expect(inspector).toContainText('災害原始合計 30 分，已達上限 20 分');
});

test('圖層開關：土石流／地質敏感區勾選後地圖出現圖層、取消後隱藏', async ({ page }) => {
  await openPage(page);
  await page.getByRole('tab', { name: '全部圖層' }).click();
  await page.getByRole('button', { name: '自然現象群組展開' }).click();
  const debrisCheckbox = page.getByRole('checkbox', { name: '土石流潛勢溪流影響範圍' });
  const sensitiveCheckbox = page.getByRole('checkbox', { name: '山崩與地滑地質敏感區' });
  await expect(debrisCheckbox).toBeVisible();
  await expect(sensitiveCheckbox).toBeVisible();

  await debrisCheckbox.check();
  await expect
    .poll(async () =>
      page.evaluate(() => {
        const m = (window as unknown as { __thcMap?: { getLayer: (id: string) => unknown } }).__thcMap;
        return Boolean(m?.getLayer('overlay-debris-flow-fill'));
      }),
    )
    .toBe(true);

  await sensitiveCheckbox.check();
  await expect
    .poll(async () =>
      page.evaluate(() => {
        const m = (window as unknown as { __thcMap?: { getLayer: (id: string) => unknown } }).__thcMap;
        return Boolean(m?.getLayer('overlay-landslide-sensitive-zone-fill'));
      }),
    )
    .toBe(true);

  await debrisCheckbox.uncheck();
  // 取消勾選為隱藏（visibility none），圖層物件本身保留（單元測試亦鎖住此行為）
  await expect
    .poll(async () =>
      page.evaluate(() => {
        const m = (window as unknown as { __thcMap?: { getLayoutProperty: (id: string, prop: string) => unknown } }).__thcMap;
        return m?.getLayoutProperty('overlay-debris-flow-fill', 'visibility');
      }),
    )
    .toBe('none');
});

import { expect, test } from '@playwright/test';

/**
 * Phase 0 冒煙測試骨架：開頁面、等地圖 load、切城市。
 * 注意：本機 dev 模式下 /api 與 /data 由 vite proxy 轉至 127.0.0.1:8787
 *（wrangler dev）；若 worker 未啟動，資料圖層請求會失敗，但底圖（遠端
 * PMTiles）與城市切換 UI 仍應正常運作。本測試只鎖住這三個行為。
 */
test('開頁面、等地圖 load、切換到臺中市', async ({ page }) => {
  await page.goto('/');

  // 城市切換器出現，代表 React 已掛載。
  const citySelect = page.locator('select[aria-label="切換城市"]');
  await expect(citySelect).toBeVisible();

  // MapLibre 建立 canvas，代表地圖已 load。
  const mapCanvas = page.locator('.map-frame canvas');
  await expect(mapCanvas.first()).toBeVisible();

  // 預設城市為臺北。
  await expect(page.locator('section[aria-label="台北市地圖"]')).toBeAttached();

  // 切換城市到臺中：地圖區塊的 aria-label 應跟著換。
  await citySelect.selectOption('taichung');
  await expect(page.locator('section[aria-label="臺中市地圖"]')).toBeAttached();
  await expect(citySelect).toHaveValue('taichung');
});

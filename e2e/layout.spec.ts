import { expect, test } from '@playwright/test';

/**
 * Phase 4 新版面測試：工作區收合／檢視面板預設關閉／URL 同步。
 * 注意：本機 dev 模式下 /api 與 /data 由 vite proxy 轉至 127.0.0.1:8787
 *（wrangler dev）；若 worker 未啟動，資料圖層請求會失敗，但版面骨架
 * 與 URL 同步（store 層行為）仍應正常運作。本測試只鎖住這三個行為。
 */
test('工作區可收合與展開', async ({ page }) => {
  await page.setViewportSize({ width: 1280, height: 800 });
  await page.goto('/');
  const workspace = page.locator('aside[aria-label="工作區"]');
  await expect(workspace).toBeVisible();

  await page.locator('button[aria-label="收合工作區"]').click();
  await expect(workspace).toBeHidden();

  // 收合後地圖左緣出現展開按鈕，點了回到展開狀態。
  const expandBtn = page.locator('button[aria-label="展開工作區"]');
  await expect(expandBtn).toBeVisible();
  await expandBtn.click();
  await expect(workspace).toBeVisible();
});

test('檢視面板預設不展開', async ({ page }) => {
  await page.setViewportSize({ width: 1280, height: 800 });
  await page.goto('/');
  await expect(page.locator('.map-frame canvas').first()).toBeVisible();
  // 未選取任何建物／位置時，檢視面板欄寬為 0、不可見。
  await expect(page.locator('aside[aria-label="檢視面板"]')).toBeHidden();
});

test('URL 同步：切城市寫入 city 參數，重新整理後還原', async ({ page }) => {
  await page.goto('/');
  const citySelect = page.locator('select[aria-label="切換城市"]');
  await expect(citySelect).toBeVisible();

  await citySelect.selectOption('taichung');
  await expect(page).toHaveURL(/city=taichung/);
  await expect(page.locator('section[aria-label="臺中市地圖"]')).toBeAttached();

  await page.reload();
  await expect(page.locator('select[aria-label="切換城市"]')).toHaveValue('taichung');
  await expect(page.locator('section[aria-label="臺中市地圖"]')).toBeAttached();
});

test('URL 同步：帶 sfScore 參數開頁，評分下限還原，重新整理後參數仍在', async ({ page }) => {
  // 注意：無 worker 時逐棟資料不可用，評分滑桿為 disabled，只能測
  // URL→store→UI 的解碼方向（編碼方向由城市／寺廟測試覆蓋同一條
  // urlSync 訂閱路徑）；滑桿 value 仍反映 store，disabled 不影響讀值。
  // 評分滑桿在探索篩選分頁：以 ?mode=expert 進站（預設新手版型也有分頁，這裡固定用專家模式）。
  await page.goto('/?sfScore=70&mode=expert');
  const scoreSlider = page.locator('input[aria-label="評分下限滑桿"]');
  await expect(scoreSlider).toHaveValue('70');

  await page.reload();
  await expect(page).toHaveURL(/sfScore=70/);
  await expect(page.locator('input[aria-label="評分下限滑桿"]')).toHaveValue('70');
});

test('URL 同步：設定頁寺廟計分開關寫入 temple 參數，重新整理後還原', async ({ page }) => {
  await page.goto('/');
  await page.locator('button[aria-label="設定"]').click();
  const templeToggle = page.locator('input[aria-label="將寺廟／宮廟列入嫌惡設施計分"]');
  await expect(templeToggle).toBeVisible();

  await templeToggle.check();
  await expect(page).toHaveURL(/temple=1/);

  await page.reload();
  await expect(page).toHaveURL(/temple=1/);
  await page.locator('button[aria-label="設定"]').click();
  await expect(page.locator('input[aria-label="將寺廟／宮廟列入嫌惡設施計分"]')).toBeChecked();
});

test('URL 同步：上一頁回到前一城市', async ({ page }) => {
  await page.goto('/');
  const citySelect = page.locator('select[aria-label="切換城市"]');
  await expect(citySelect).toBeVisible();

  await citySelect.selectOption('taichung');
  await expect(page).toHaveURL(/city=taichung/);

  await page.goBack();
  await expect(page).not.toHaveURL(/city=taichung/);
  await expect(citySelect).toHaveValue('taipei');
  await expect(page.locator('section[aria-label="台北市地圖"]')).toBeAttached();
});

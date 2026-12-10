import { expect, test } from '@playwright/test';

/**
 * 雙模式第一批（模式基礎建設）冒煙測試：切換開關、URL 同步、重新載入記住選擇、
 * 首次預設新手。注意：本機 dev 模式下 /api 與 /data 由 vite proxy 轉至
 * 127.0.0.1:8787（wrangler dev）；若 worker 未啟動，資料圖層請求會失敗，
 * 但版面骨架與 URL 同步（store 層行為）仍應正常運作。本測試只鎖住這四個行為。
 */
test('首次進站預設新手模式，網址不帶 mode 參數', async ({ page }) => {
  await page.goto('/');
  const noviceBtn = page.getByRole('button', { name: '新手模式' });
  const expertBtn = page.getByRole('button', { name: '專家模式' });
  await expect(noviceBtn).toBeVisible();
  await expect(noviceBtn).toHaveAttribute('aria-pressed', 'true');
  await expect(expertBtn).toHaveAttribute('aria-pressed', 'false');
  await expect(page.locator('[data-mode="novice"]')).toBeAttached();
  await expect(page).not.toHaveURL(/mode=/);
});

test('切換到專家寫入 mode=expert，重新整理後還原', async ({ page }) => {
  await page.goto('/');
  const expertBtn = page.getByRole('button', { name: '專家模式' });
  await expect(expertBtn).toBeVisible();

  await expertBtn.click();
  await expect(page).toHaveURL(/mode=expert/);
  await expect(expertBtn).toHaveAttribute('aria-pressed', 'true');
  await expect(page.locator('[data-mode="expert"]')).toBeAttached();

  await page.reload();
  await expect(page).toHaveURL(/mode=expert/);
  await expect(page.getByRole('button', { name: '專家模式' })).toHaveAttribute('aria-pressed', 'true');
  await expect(page.locator('[data-mode="expert"]')).toBeAttached();
});

test('帶 ?mode=expert 開頁為專家，切回新手後網址去掉 mode 參數', async ({ page }) => {
  await page.goto('/?mode=expert');
  await expect(page.getByRole('button', { name: '專家模式' })).toHaveAttribute('aria-pressed', 'true');
  await expect(page.locator('[data-mode="expert"]')).toBeAttached();

  await page.getByRole('button', { name: '新手模式' }).click();
  await expect(page).not.toHaveURL(/mode=/);
  await expect(page.getByRole('button', { name: '新手模式' })).toHaveAttribute('aria-pressed', 'true');
  await expect(page.locator('[data-mode="novice"]')).toBeAttached();

  // 選擇已記住：重新整理後仍為新手。
  await page.reload();
  await expect(page.getByRole('button', { name: '新手模式' })).toHaveAttribute('aria-pressed', 'true');
});

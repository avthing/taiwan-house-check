import { writeFileSync } from 'node:fs';
import { expect, test } from '@playwright/test';

/**
 * Phase 4 視覺基線（新版面）：同一視口（1280×800）下的截圖快照與關鍵元素
 * computed-style 傾印。截圖快照用 Playwright 內建比對（首次執行建立
 * 基準，之後執行以 maxDiffPixelRatio 0.01 比對）；computed-style 傾印
 * 寫入 e2e/screenshots/computed-style.json，改動前後以 diff 比對。
 * 底圖為遠端 PMTiles，載入時序可能造成零星像素差異，截圖比對以
 * 1% 像素差為容許值；computed-style 是決定性的驗收依據。
 * 舊版面（rail／抽屜／浮動頂列）的 audit 目標已於 Phase 4 移除，
 * 改為頂部指令列、工作區、檢視面板的新版面目標。
 */
const AUDIT_TARGETS: Array<{ selector: string; props: string[] }> = [
  { selector: 'body', props: ['background-color', 'color', 'font-family'] },
  { selector: '.map-frame', props: ['background-color'] },
  { selector: 'header', props: ['background-color', 'border-bottom-color', 'height'] },
  { selector: 'aside[aria-label="工作區"]', props: ['background-color', 'border-right-color', 'width'] },
  { selector: 'aside[aria-label="檢視面板"]', props: ['background-color', 'border-left-color', 'width'] },
  { selector: 'h1', props: ['font-size', 'color'] },
  { selector: 'select[aria-label="切換城市"]', props: ['background-color', 'color', 'border-radius', 'font-size'] },
];

test('視覺基線：首頁截圖與 computed-style 傾印', async ({ page }) => {
  await page.setViewportSize({ width: 1280, height: 800 });
  await page.goto('/');
  await expect(page.locator('.map-frame canvas').first()).toBeVisible();
  await page.waitForTimeout(2500);

  await expect(page).toHaveScreenshot('home.png', { maxDiffPixelRatio: 0.01 });

  const audit = await page.evaluate((targets) => {
    const out: Record<string, Record<string, string>> = {};
    for (const { selector, props } of targets) {
      const el = document.querySelector(selector);
      if (!el) {
        out[selector] = { __missing: 'true' };
        continue;
      }
      const cs = getComputedStyle(el);
      const row: Record<string, string> = {};
      for (const p of props) row[p] = cs.getPropertyValue(p);
      out[selector] = row;
    }
    return out;
  }, AUDIT_TARGETS);
  writeFileSync('e2e/screenshots/computed-style.json', `${JSON.stringify(audit, null, 2)}\n`);
});

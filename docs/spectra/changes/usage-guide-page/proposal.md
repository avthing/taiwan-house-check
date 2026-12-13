## Why

首頁（`/intro`）只有概念介紹，沒有教人「怎麼用」。新使用者面對地圖、圖層、篩選與位置評分常不知從何開始。Barry 要一個詳細的操作介紹：每個功能怎麼使用、用真實網站截圖做簡單動畫、依「我想做什麼」分類讓人快速找到，並以國中畢業程度的白話撰寫。

## What Changes

- 新增獨立頁 `/guide`，從 `/intro` 與地圖頂欄進入。
- 依使用目的分 7 類，每類標記「新手」或「專家」適用：
  1. 找符合條件的房子（條件找房、新手快捷、屋齡與 921 篩選）
  2. 看附近房價行情（實價點、行政區均價）
  3. 知道某個地點的生活機能（位置評分、周邊設施圖表）
  4. 避開風險（淹水、土壤液化、嫌惡設施）
  5. 看建案細節（建物明細、屋齡與耐震）
  6. 保存與分享（網址分享、設定、手機用法）
  7. 資料可不可信、怎麼回報錯誤（資料來源、隱私、回饋）
- 每則教學是「步進動畫」：真實截圖加高亮與箭頭，可暫停、上一步、下一步，手機可用。
- 截圖由 Playwright 腳本以固定的合成資料重新產生，改版後重跑即可，不會過時。
- 文字用國中畢業程度的白話，只教網站現在真的有的功能。

## Non-Goals

- 不做影片或 GIF（檔案大、無法逐步暫停、不利手機與無障礙）。
- 不教尚未存在的功能。
- 不做互動式導覽覆蓋層（tour overlay）疊在地圖上。
- 不替使用者做購屋建議或好壞評語。

## Capabilities

### New Capabilities

- `usage-guide-page`: `/guide` 頁的路由與入口、依目的分類、步進動畫、截圖產生、白話與可及性要求。

### Modified Capabilities

（無）

## Impact

- 新增：`guide.html`、`src/guide/**`、截圖產生腳本與固定合成資料、靜態截圖資產。
- 修改：`vite.config.ts`、`worker/index.ts`、`wrangler.jsonc`（`/guide` 路由與 `run_worker_first`）、`tests/pmtiles-range.test.ts` 的 `run_worker_first` 陣列、`src/intro/IntroPage.tsx`、`src/TopBar.tsx`、`worker/analytics.ts` 與 `src/analytics/**`（事件頁面白名單加入 `guide`）。
- 相依：`age-921-filter` 已完成（教學要涵蓋新篩選）；`anonymous-usage-analytics` 已上線（沿用同意機制）。
- 靜態資產須符合「單檔 < 25 MiB、每版 ≤ 20,000 檔」的既有限制。

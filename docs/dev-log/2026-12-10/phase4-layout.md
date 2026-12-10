# Phase 4 新版桌機版面（2026-12-10）

基準 `090fb10`（PR #6 merge 後的 main）上的 Phase 3 完成態。本階段 9 筆提交，
各自可回退；每步皆跑過 typecheck／vitest／build:frontend，骨架完成後另跑
Playwright 冒煙＋視覺比對＋新版面測試。

## 設計（依 materials/ui-draft，方向 A 測繪圖紙風）

- 版面骨架（`src/AppShell.module.css`）：CSS grid `48px / 360px 1fr 380px`，
  區域 topbar／workspace／map／inspector；工作區或檢視面板收合時對應欄寬為 0，
  地圖吃掉空間。MapLibre `trackResize` 預設開啟，欄寬變化時地圖自動跟著縮放，
  不需手動 resize。窄螢幕（≤899px）改單欄，工作區為左側浮動抽屜、檢視面板為
  底部面板（max-height 68dvh）。
- 頂部指令列（`src/TopBar.tsx`）：品牌 `h1`、地址搜尋（flex:1，`/` 快捷鍵聚焦）、
  城市切換器、設定齒輪。扁平 A 方向樣式，無浮動陰影。
- 工作區（`src/Workspace.tsx`）：單一 `aside[aria-label="工作區"]`，頂部分頁
  「探索篩選／全部圖層」（role=tablist／tab），收合按鈕；Esc 關閉（氣泡階段，
  明細面板的 capture 階段 Esc 優先）。導覽做成可切換結構：日後改回左側 rail
  只需換掉分頁區塊，Workspace 其餘部分不動。
- 檢視面板（`src/Inspector.tsx`）：右欄 `aside[aria-label="檢視面板"]`，
  只在選取建物或進入位置評分時展開（`open = selectedBuilding || locationPoint`），
  其餘時間欄寬為 0。成交明細與位置評分面板改為檢視面板內的靜態 flex 子元素，
  不再是浮動面板；摘要網格由 4 欄改 2 欄（檢視面板僅 380px 寬）。
- 圖層面板（`src/LayerPanel.tsx`）：左側 rail 移除，五個分類改為垂直堆疊的
  `<section aria-label={分類標題}>`，每區標頭顯示「已啟用 X／Y 層」；
  分類標頭由可收合按鈕改為靜態區段標頭。根元素保留 `id="layer-drawer"` 作為
  測試鉤子（見下）。
- 搜尋與篩選（`src/SearchFilterPanel.tsx`）：改為工作區內的靜態 pane（flex:1、
  自帶捲動、底部 sticky 頁尾）；地址搜尋移至頂部指令列，面板不再含搜尋區塊。
- 方向 A 全面套用：根元素掛 `data-theme="survey-a"`，整站切為 A 方向 token
  （群青墨藍、陶土紅、暖紙白、IBM Plex Mono 數字）；Phase 1 只驗證了決策標頭，
  本階段為預期的視覺變化。地圖內 marker／區均價卡的硬編碼顏色維持不變。
- 字體：`index.html` 加入 Google Fonts（Noto Sans TC 400/500/700、IBM Plex Mono
  400/500）；無網路時退回系統字體。

## CSS Module 遷移（先搬模組、再動骨架，依 Phase 2 回報建議）

- `bfa0bf0` 版面 token 與字體：`--workspace-width: 360px`、`--inspector-width: 380px`。
- `577dd51` 價格篩選與嫌惡篩選控制項改 CSS Module（styles.css −312 行）。
- `eb62b66` 設定面板與地址搜尋改 CSS Module；地址搜尋加 `/` 快捷鍵
  （焦點已在 input/textarea/select/contentEditable 時跳過）。
- `e47af72` 評分面板改 CSS Module；給分標準說明抽為共用模組
  （`src/ScoringGuide.module.css`，LivabilityScorePanel 與 LayerPanel 共用）。
- `7b2b6b0` 成交明細與位置評分面板改 CSS Module（共用 `BuildingDetail.module.css`）。
- `b82b884` 城市切換載入 overlay 改 CSS Module（`data-testid="city-loading-overlay"`，
  因 `[role="status"]` 與地圖狀態 pill、`[role="alert"]` 與 manifest 錯誤橫幅重疊）。
- `d7bc8fe` 版面骨架交換時一併清理 styles.css：rail、抽屜、頂部浮動列、
  搜尋浮動面板、active-filter-bar、899px 舊響應式區塊全部刪除；`.map-layer-loading`
  top 改 0.75rem、`.map-bottom-hud` left 改 0.75rem、`.map-frame` 補 min 尺寸；
  `--rail-width`／`--drawer-width` token、`DRAWER_CATEGORY_STORAGE_KEY`、
  `isPanelCategoryId` 等死碼一併移除。
- 遷移後 styles.css 2,966 → 633 行，僅剩 MapLibre 產生之 DOM（區均價卡、建物標記、
  搜尋圖釘、位置圖釘、hover 提示、POI Popup）與地圖覆蓋層（載入指示、底部 HUD）
  的全域樣式，檔頭註解已更新說明此範圍。

## 版面交換時的行為調整（與舊版等價，測試鎖住）

- 全區預載條件：舊版「抽屜開啟於行政區分類」觸發全部行政區分檔預載；
  新版改為「工作區開啟」即觸發——探索頁總棟數與圖層頁各房屋類型棟數都需要
  全區統計，工作區預設開啟，行為與舊版相同（Phase 0 A 測試涵蓋）。
- 區均價卡點擊 `fitBounds` 左側 padding 由 410 改為常數 80：工作區與檢視面板
  已是 grid 兄弟欄，不再浮在地圖上方遮擋，`drawerOpenRef` 一併移除。
- 工作區開合狀態沿用舊 `DRAWER_STORAGE_KEY`（`taiwan-house-check.drawerOpen`），
  舊用戶偏好不斷；分頁（探索／圖層）預設探索頁，不持久化。
- 測試鉤子保留：`.map-frame`、`select[aria-label="切換城市"]`、
  `section[aria-label="...地圖"]`、`.location-score-btn`、`.reset-view-btn`、
  `id="layer-drawer"` 不變；其餘改以 role／label／文字查詢。

## 測試更新（commit 7–8）

- 刪除 LayerPanel rail／inert／Esc 測試（行為改由 Workspace 持有，見 layout.spec.ts）；
  其餘測試改為分頁點擊（`button[role="tab"]` 文字查詢）與區段範圍查詢
  （`section[aria-label="..."]`），雜湊 class 名一律改以 role／label／文字查詢。
- 測試數量 341 → 340（刪 1 個 rail 測試）；另修 5 個因版面交換暴露的測試，
  其中 Phase 0 A 同名 slug 測試失敗的根因是預載條件未跟上新分頁預設
  （見上節），非測試本身問題。
- `9c95a3c` Playwright 新版面與 URL 同步測試：`e2e/layout.spec.ts` 新增
  （工作區收合／展開、檢視面板預設關閉、切城市→`city` 參數→重新整理還原、
  `sfScore` 解碼還原、寺廟開關→`temple=1` 編碼、上一頁回到前一城市）；
  `e2e/visual-baseline.spec.ts` audit 目標改為新版面元素（header／工作區／
  檢視面板／h1／城市切換器），快照 `home.png` 已重建。
- 限制：無 worker 時逐棟資料不可用，評分滑桿為 disabled，故 `sfScore` 只測
  解碼方向（帶參數開頁→滑桿值還原→重新整理後參數仍在）；編碼方向由城市與
  寺廟測試覆蓋同一條 urlSync 訂閱路徑。wrangler dev 在本機亦無法提供 manifest：
  `/api/layers` 需 `dist/data/<releaseId>/manifest.json`，而本地 `npm run build`
  在 sync-release-assets 的 chown 步驟失敗（沙箱拒絕 chown 至 uid 0，
  Phase 0 已知環境限制），dist 只有前端產物。快照 PNG 與 computed-style 傾印
  為 gitignored，新 checkout 需重建快照再跑視覺比對。

## 遷移步驟（commit）

- `bfa0bf0` [REFACTOR] 版面 token 與字體：工作區 360／檢視 380、載入 Noto Sans TC 與 IBM Plex Mono
- `577dd51` [REFACTOR] 價格篩選與嫌惡篩選控制項改 CSS Module
- `eb62b66` [REFACTOR] 設定面板與地址搜尋改 CSS Module，地址搜尋加 / 快捷鍵
- `e47af72` [REFACTOR] 評分面板改 CSS Module，給分標準說明抽為共用模組
- `7b2b6b0` [REFACTOR] 成交明細與位置評分面板改 CSS Module
- `b82b884` [REFACTOR] 城市切換載入 overlay 改 CSS Module
- `d7bc8fe` [REFACTOR] 新版桌機版面：頂部指令列、工作區、檢視面板
- `9c95a3c` [TEST] Playwright 新版面與 URL 同步測試
- `[DOC] Phase 4 開發紀錄：新版桌機版面`（本檔）

## 驗收數字（最終態，分別於 commit 7、8 後驗證）

- `npx tsc --noEmit` 通過。
- `npm test`：340 通過／5 跳過（42 檔；Phase 3 結束時 341 通過，差 1 為刪除的 rail 測試）。
- `npm run build:frontend` 通過（約 7.8 秒）。
- `npx playwright test`：8 通過（smoke 1、visual-baseline 1、layout 6；vite proxy
  報 `/api/layers` ECONNREFUSED 為預期——無 worker，見限制一節）。
- computed-style 傾印：指令列高 48px、工作區寬 360px、檢視面板收合約 0 寬、
  地圖底色暖紙白 #F7F6F2。

# Phase 2 拆分 TaipeiMap.tsx（2026-12-10）

基準 `bb01b96`（2,435 行）→ 本輪結束 1,901 行（−534 行）。
三步驟各獨立提交、各自可回退；每步皆跑過 typecheck／vitest／
build:frontend／Playwright smoke＋visual-baseline。

## 步驟 1：地圖生命週期 → `src/mapRuntime.ts`（commit 2010f39）

- `mountMapRuntime(refs, actions, basemapUrl)`：Map 建立、PMTiles 協定註冊、
  NavigationControl、click／moveend／zoom／sourcedata／error／idle／load
  事件綁定與銷毀清理，原樣搬移；`createBasemapStyle` 一併移入（只被此
  effect 使用）。
- 元件 effect 只剩一呼叫，deps 維持 `[basemapUrl]`；單城切換行為不變。
- 底圖 sprite 固定 light（`namedTheme('light')`），深色底圖啟用時另行處理。

## 步驟 2：疊加圖層同步 → `src/overlayLayers.ts`（commit 4c7bae9）

- `syncOverlayLayers(instance, ctx)`：區界、WMS、淹水潛勢、實價淡色區塊著色、
  靜態 POI 五個子同步函式＋疊加順序維護；`buildWmsTileTemplate`、
  `OVERLAY_Z_ORDER`、`defaultOpacityFor` 一併移入（後者仍由 TaipeiMap
  的初始透明度使用，改為 import）。
- 行為差異刻意保留：
  - 區均價卡片開啟 vs 區塊著色是兩個條件：fill 只有在圖層啟用且勾選
    「區塊著色」時才顯示（`fillVisible = enabled && showPriceFill`）。
  - POI 與建物重疊的點擊優先序：POI click handler 先查
    `overlay-price-points-icons` 有無已渲染建物，有則讓位不開 Popup；
    位置評分模式下亦不開 Popup。

## 步驟 3：逐棟索引與分檔載入 → `src/pricePointsData.ts`（本提交）

- `PricePointsStore`：分檔快取、pending 去重、索引、建物／原始建物／座標
  對照的單一資料入口；視窗（`syncPricePointsViewport`）、地址
  （`handleSelectAddressCandidate`）、統計（`allLoadedFeatures`、
  `globalFilterSummary`、區均價重算）都經它讀取。
- **修復任務書第 5 節非同步歸屬缺陷**（Phase 0 測試 A 重現成功）：
  - 切換城市時世代（generation）+1 並清空快取／pending／建物索引；
  - 分檔與索引懶載入寫入前檢查世代，舊城市晚到結果一律丟棄；
  - pending 刪除時只刪仍是自己的那一筆，避免蓋掉新城市同名 slug
    （`dongqu`、`beiqu` 跨市重名）的待處理請求。
  - `closeLocationScore` 遞增 `locationSeqRef`，修復退出位置評分後
    晚到計算寫入孤兒 `locationScore`／`locationStatus` 的潛在問題
    （Phase 0 測試 B2 鎖住的行為不變）。
- Phase 0 的兩條 `it.fails`（A 主測試＋同名 slug 變體）改回一般 `it`，
  現皆通過；測試檔頭註解同步更新。
- 單城行為保留：`ensureDistrictPointsLoaded`／`ensureAllDistrictsLoaded`
  在元件內保留為薄 wrapper（簽名不變），其餘呼叫點不動。

## 雙北聯看預留（Barry 2026-12-10 拍板：B 無縫地圖，視口驅動）

- `PricePointsStore` 目前以「單一城市＋單一 index」為單位；未來多城
  分檔按視窗載入時，世代鍵改為 cityId＋releaseId、快取鍵改為
  `cityId:slug`，`ensureDistrictLoaded` 簽名不需改（呼叫端傳入的
  indexUrl 已帶城市）。
- 仍待拍板的子決策（本輪未自行決定）：multi-city-merge-view 決策 1–4
  的最終版本；雙北時篩選統計是否改為「目前視窗」；是否保留左側 rail
  圖示導覽或改頂部分頁。
- 其餘未動：Phase 5 啟用雙北聯看不在本輪範圍；評分公式、scripts 資料
  管線、release.json、worker 路由皆未改。

## 驗收（每步皆同）

- `npm run typecheck`：通過。
- `npm test`：314 passed／5 skipped（40 檔；另 1 檔略過）。
- `npm run build:frontend`：通過（約 7.9 秒）。
- `npx playwright test e2e/`：smoke＋visual-baseline 皆通過；
  visual-baseline 的 computed-style 與 Phase 1 基準一致、截圖在 1%
  像素差內容許。
- 步驟 3 另驗：`tests/phase0-characterization.test.tsx` 7 測試全通過
  （含兩條由 `it.fails` 轉回的 A 測試）。

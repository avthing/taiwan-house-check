# Phase 3 Zustand 與 URL 同步（2026-12-10）

基準 `090fb10`（PR #6 merge 後的 main）。本階段 6 筆提交，各自可回退；
每步皆跑過 typecheck／vitest／build:frontend。

## 設計（見 materials/04 Codex 建議）

- Zustand vanilla store（`src/store/mapStore.ts`，`createStore`＋`useStore`），
  單一持有者；Map 實例、DOM marker、popup、快取、取消控制仍由執行期模組持有，不進 store。
- 切片：
  - view：cityId、camera → 進 URL。
  - layers：enabledLayerIds、showPriceFill、priceDisplayMode、opacities、selectedScenarios → 進 URL。
  - filters：priceFilter、nimbyDisplayFilter、searchFilter、includeTempleNimby → 進 URL。
  - interaction（選取明細、搜尋輸入、面板開合）：不進 store、不進 URL，仍由 TaipeiMap 元件狀態持有。
- 初始值優先序：URL 明確值 ＞ 舊 localStorage ＞ 預設值（分享網址優先）。
- URL codec（`src/store/urlCodec.ts`，版本化 `v=1`）：扁平參數，預設值不進 URL，
  全部預設時編碼為空字串（裸路徑）。參數：city、c（lng,lat,zoom，四捨五入 4／4／1 位）、
  layers、fill、pm、op、sc、pfBasis／pfMin／pfMax／pfCats、sfUnitMin／sfUnitMax／
  sfTotalMin／sfTotalMax／sfScore／sf921／sfMgmt、nimby、temple。
  decode 嚴格驗證：未知城市、越界數字、未知類別一律丟棄；分組數字參數出現非法值時整組丟棄。
- URL 同步（`src/store/urlSync.ts`）：訂閱 store，編碼與現行網址相同時不寫（避免 echo）；
  城市變化用 pushState，其餘用 replaceState；popstate 以 resetMissing 套用（缺席欄位重設為預設）。
  與 Codex 建議的差異：篩選改用 replaceState——本專案篩選即時套用、無「套用」按鈕，
  逐字 pushState 會污染歷史紀錄；分享時網址仍為最新狀態。
- 歷史還原的視角：store 的 `restoreSeq` 遞增時，TaipeiMap 以實際中心比對決定是否
  jumpTo，避免地圖重建瞬間誤判已套用；moveend 回寫的相同視角因編碼不變而不會重寫網址。

## 遷移步驟（commit）

- `aedf216` [DEP] 加入 Zustand 狀態管理庫（zustand ^5.1.0）。
- `206f4af` [REFACTOR] 新增 Zustand 地圖 store 與 URL 編解碼（未接線；附 27 測試）。
  - 另抽 `src/layerDefaults.ts`（defaultOpacityFor 純函式）：overlayLayers 引用 maplibre-gl
    會讓 jsdom 單元測試在 import 時崩潰（URL.createObjectURL 不存在）。
- `dbbe8e7` [REFACTOR] 城市與視角狀態遷入 store 並同步 URL。
  - 元件測試需 `resetMapStore('')`：store 是模組單例，同一檔案內前一測試的城市狀態
    會殘留（切換到同一城市時 handleCityChange 視為 no-op）；已補進 5 個掛載 TaipeiMap
    的測試檔 beforeEach（TaipeiMap、focus-mode-ui、layer-loading-map、location-mode-ui、
    phase0-characterization）。
- `d97757a` [REFACTOR] 圖層狀態遷入 store。
  - manifest 載入後：無 URL 圖層時維持現行行為（重算三個預設圖層）；有 URL 圖層時
    以分享設定與可用圖層取交集（Codex 提醒的 manifest 覆蓋分享設定問題）。
  - 情境現值只保留 manifest 確實提供的 id；透明度維持現值優先。
- `4dc750f` [REFACTOR] 篩選狀態遷入 store（寫回 localStorage 改由 store 負責）。
- `b82fda7` [REFACTOR] 地圖回呼改讀 store 取代 ref 鏡像。
  - 移除 6 個 ref 鏡像（priceFilter、searchFilter、includeTempleNimby、
    priceDisplayMode、scoreModeEnabled、pricePointsEnabled），
    `syncPricePointsViewport` 內各使用點改為 `mapStore.getState()` 即時讀取
    （await 後仍讀最新值，語意與原 ref 相同）。
  - 保留的 ref：drawerOpenRef（Phase 4 版面重組時再處理）、locationModeArmedRef
    與 focusBuildingIdRef（interaction 仍為元件狀態）、cityRef（mapRuntime 掛載時讀
    初始城市）、enterLocationScoreRef／syncPricePointsViewportRef／trackedLayerIdsRef
    （函式／集合 ref，非狀態鏡像）。
  - `useIncludeTempleNimby` hook 已無使用者，移除；load／save 函式由 store 使用。

## 驗收

- `npm run typecheck`：通過。
- `npm test`：341 passed／5 skipped（42 檔；基準 314，新增 url-codec 12＋map-store 15）。
- `npm run build:frontend`：通過（約 8 秒）。

## 留給 Phase 4

- drawerOpen／activeCategory／searchPanelOpen 仍為元件狀態；Phase 4 版面重組時改為
  workspaceOpen／workspaceTab（見 phase4 規劃）。
- 選取明細（selectedBuilding）與位置評分仍為元件狀態；右側檢視面板展開條件不變。
- 雙北聯看啟用仍在 Phase 5；本階段只做到單城 URL 分享與狀態集中。

# 條件找房跨縣市點擊整頁空白（feat/finder-cross-city-fix）開發紀錄

日期：2026-12-10。分支 `feat/finder-cross-city-fix`，自 `origin/main`（`fc43c45`，已含 PR #10、PR #11）開出。

## 重現證據（Barry 實測回報＋瀏覽器重現，2026-12-10 12:56）

- 新竹市狀態下，點條件找房第 1 名「臺北市大同區錦西街 46 號」（總分 100）：地圖沒飛、檢視面板沒開，整頁變空白／灰色、可互動元素 0 個、無錯誤訊息；網址變成 `?v=1&layers=...&sfTotalMax=3000`（city 參數消失，也沒有飛往目標的 `c` 座標參數）。重新整理後恢復臺北市預設畫面，但搜尋結果與明細都消失、沒有飛往目標。
- 對照：臺北市狀態下點第 4 名「新北市永和區信義路 8 巷 9 號」（99 分）：再度全空白；網址變成 `city=newtaipei` 但 `c` 仍停在舊的臺北座標。重新整理後恢復新北市底圖、中心仍是舊座標，搜尋結果與明細皆未恢復。
- 同縣市點擊正常：重新搜尋後在臺北市點同一棟錦西街 46 號，地圖正常飛往（`c=121.519,25.0602,16.5`），右側檢視面板正常開啟成交明細。
- 結論：觸發條件是「跨縣市點擊」；同縣市點擊正常。次要症狀：重新整理後搜尋結果消失（找房狀態未進 URL／localStorage）。

## 根因（單元測試重現＋maplibre 原始碼對照，確切錯誤已拿到）

- 條件找房編號打點 effect（`src/TaipeiMap.tsx`，deps `[finderResults, finderSelectedRank, mapReadyTick, handleFinderSelectResult]`）的 cleanup 閉包抓住舊地圖實例。
- 跨縣市點擊時，`basemapUrl` 變化 → `mountMapRuntime` effect 的 cleanup 執行 `instance.remove()`。maplibre-gl 5.24.1 的 `remove()` 會 `setStyle(null)` → `_updateStyle(null)` 執行 `delete this.style`；之後對該實例呼叫 `getLayer`（`return this.style.getLayer(id)`）即拋 `TypeError: Cannot read properties of null (reading 'getLayer')`，`removeLayer`／`removeSource` 同理（`off` 是 Evented 方法，不碰 style，安全）。
- 新地圖 `load` → `bumpMapReadyTick()` → 打點 effect 重跑 → 其 cleanup 先執行 → 對已銷毀實例呼叫 `getLayer` → 拋錯。
- 當時 `src/` 內沒有任何 error boundary（grep `ErrorBoundary`／`componentDidCatch` 為零），React 在 passive-effect cleanup 拋錯時整棵樹卸載 → 整頁空白、零互動元素、無可見錯誤。
- 為何只在跨縣市＋有找房結果時發生：無找房結果時 effect 提早 `return`、不註冊 cleanup；同縣市點擊不銷毀地圖。與 2/2 重現＋同市對照完全吻合。網址線索亦一致：crash 發生在切市後的 commit，URL 同步已寫入新城市、但 `flyTo` 還沒跑（元件已先卸載）。
- 其他 effect cleanup 已稽核、安全：行政區標記 cleanup 只移除 Marker 物件（runtime cleanup 已先清空該 ref）；位置標記 effect 無 cleanup；fetch abort 與 keydown 移除皆安全。`Marker.remove()` 安全（只呼叫 `off()`＋DOM 移除）。
- `handleFinderSelectResult` 跨市路徑本身沒問題：先記 `finderPendingFocusRef`、再 `handleCityChange`；待新市 `pricePointsIndex` 就緒且 `!citySwitchPending` 才 `focusFinderBuilding`（讀新鮮 `map.current`，安全）。`finderResults` 切市後本來就留在元件狀態、不會消失；消失的是「重新整理後」（見下方持久化）。

## 修復（每步單獨提交、單獨可回退）

1. `[TEST] 條件找房跨縣市點擊回歸測試`（`tests/finder-cross-city.test.tsx`，先跑紅）：mock 地圖刻意模擬真實 maplibre 行為（`remove()` 後 `getLayer`／`removeLayer`／`removeSource`／`getSource` 皆拋 TypeError）；三組測試：臺北市→新北市點第 1 名、新竹市→臺北市點第 1 名（經 TopBar 城市選單切市）、同縣市對照（臺北市點第 2 名）。修復前三組皆以 `TypeError: Cannot read properties of null (reading 'getLayer')` 失敗，錯誤位置 `src/TaipeiMap.tsx:1534`，經 React passive-effect unmount 傳播——與正式站現象一致。測試架設教訓：mock factory 內的 `new Map()` 會解析到被 mock 的 `Map`（模組內的 import 綁定），造成無限遞迴（1,448 次呼叫、實例數 0）；handlers 改用普通物件存放。
2. `[FIX] 條件找房打點 cleanup 不對已銷毀地圖呼叫方法`（`src/TaipeiMap.tsx`）：cleanup 開頭加 `if (map.current !== instance) return;`——圖層隨實例消失、無需再清。安全性：同地圖換條件時 `map.current === instance` 正常清理；切市後 `map.current` 是新實例或 null，跳過；元件卸載時 runtime cleanup（較早宣告）已將 `map.current` 設 null，跳過。
3. `[FEAT] 全站錯誤邊界`（`src/ErrorBoundary.tsx`、`src/ErrorBoundary.module.css`、`src/main.tsx`、`tests/error-boundary.test.tsx`）：class component（`getDerivedStateFromError`＋`componentDidCatch`，錯誤只印 console），包住 `<TaipeiMap />`；fallback 為繁體中文錯誤卡＋重新整理按鈕（`role="alert"`、`data-theme="survey-a"`，群青標題、陶土按鈕、tabular-nums）。此後單一面板出錯不再拖垮整頁。
4. `[FEAT] 條件找房結果存 localStorage，重新整理後恢復`（`src/conditionFinderData.ts`、`src/TaipeiMap.tsx`、`tests/finder-cross-city.test.tsx`）：key `taiwan-house-check.finder-state.v1`，存 `{ criteria, outcome }`（outcome 含 results）；搜尋完成即存、清除或失敗即刪；掛載時以 lazy initializer 恢復（狀態回到 `done`、結果清單與放寬說明直接顯示，不自動飛往）；形狀不符（舊版／損毀）一律視為無存檔、不拋錯。測試四組：預存結果直接顯示、搜尋寫入後重新掛載仍在、清除後不再出現、損毀存檔不掛頁面。
5. `[TEST] Playwright 跨縣市點擊冒煙測試`（`e2e/condition-finder.spec.ts`）：mock 擴充新北資料（manifest、index、板橋分檔，僅跨縣市測試啟用，既有測試的 Top 3 不變）；斷言：點第 1 名（新北市板橋區測試路1號，99 分）後 App 外殼仍在、網址含 `city=newtaipei`、檢視面板開啟目標建物、結果清單保留 Top 4。

## 測試覆蓋的誠實說明（重要）

- 單元測試是 crash 路徑的真正回歸測試：mock 地圖完整模擬 `remove()` 後的拋錯語義（已對照 maplibre-gl 5.24.1 原始碼：`delete this.style`），修復前跑紅、修復後跑綠。
- Playwright 測試覆蓋跨縣市流程（切市、飛往、開面板、結果保留），但**不覆蓋 crash 路徑**：e2e mock 的 manifest 不含 basemap 圖層，`basemapUrl` 退回常數 `devBasemapUrl`（兩市相同），切市時地圖實例不重建、cleanup 不會碰到已銷毀實例。已實測確認：拿掉 guard 後 e2e 仍通過。若要 e2e 也走重建路徑，須給每市不同的 pmtiles basemap dataUrl，但 `createBasemapStyle` 的 sprite／glyphs 走外部 CDN（protomaps），會讓測試依賴外部網路、變脆弱，故不採用。
- 同理，正式站的 crash 須由單元測試守住；e2e 守流程。

## 驗收數字（2026-12-10）

- `npm run typecheck`：通過。
- `npm test`：49 檔通過、1 檔跳過；406 通過、5 跳過（新增 9 測：跨縣市 3、持久化 4、錯誤邊界 2）。
- `npm run build:frontend`：通過（8.05s；chunk > 500kB 警告為既有）。
- Playwright `e2e/condition-finder.spec.ts`：5/5 通過（含新增跨縣市測試，4.6s）。
- 未改評分公式（`src/livabilityScore.ts`）、scripts 資料管線、`release.json`、`worker/` 路由；無手動部署。

## 已知限制

- 恢復的找房結果是上次搜尋的快照：若之後資料版本更新（新一季實價），分數／價格可能與當下搜尋結果略有差異；座標與地址不變。未做版本校驗（結果內無 releaseId 欄位可比對），使用者重新搜尋即更新。
- 恢復後不自動飛往目標（`finderSelectedRank` 不持久化），避免重新整理後無預期跳轉。

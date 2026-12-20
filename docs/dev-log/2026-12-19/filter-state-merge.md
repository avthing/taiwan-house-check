# 篩選狀態合併：金額與房屋類型併入搜尋篩選（篩選重新設計 PR 2a）

## 背景

篩選重新設計（issue #67、#62）的第二步，PR 2 拆成 2a 與 2b：2a 只合併狀態、畫面不動；2b 換成版本 B 面板。PR 1（#69）已把計算收斂成單一管線，剩下兩份棟層級狀態（圖層面板的 `priceFilter`、搜尋面板的 `searchFilter`）要合成一份，2b 才能直接蓋新面板。

## 做了什麼

- **一份狀態。** `BuildingSearchFilterState` 新增 `categories`（房屋類型，全選＝不限，空陣列＝啟用但沒有符合的棟）。store 移除 `priceFilter` 與 `setPriceFilter`。`applyBuildingSearchFilter` 負責類型過濾，`applyBuildingFilters` 只剩「類型棟數統計＋呼叫它」，`BuildingFilters` 型別、`isAnyBuildingFilterActive`、`mergePriceIntoSearch`、`matchesTransactionFilters`、`filterBuildingFeatures` 都不再需要。
- **轉接層。** 圖層面板的「金額範圍＋房屋類型」元件（`PriceFilterControls`）一行不改，透過 `src/priceFilterView.ts` 讀寫同一份狀態：只有單價範圍啟用時顯示單價，其餘顯示總價；切換基準時清掉舊基準的上下限（與舊元件行為一致）。這層在 2b 換面板後整個移除。
- **網址。** 新連結只輸出 `sf*`，新增 `sfCats`；舊連結的 `pf*` 仍可解碼，轉成同一份狀態，與 `sf*` 同基準時取交集，交集不成立時捨棄舊金額範圍、保留其他條件；`pf*` 非法整組丟棄；`sfCats` 優先於 `pfCats`。`worker/index.ts` 的 `MAP_URL_PARAMS` 加入 `sfCats`，保留 `pf*` 讓舊連結仍被辨識。
- **localStorage。** `taiwan-house-check.searchFilter` 現在帶 `categories`。讀取時若沒有 `categories`（合併前存的），一次性併入舊的 `taiwan-house-check.priceFilter`；舊鍵只讀不寫、不刪。`finder-state.v2` 沒動。
- **標籤列與明細。** `ActiveFilterBar` 只吃一份狀態，總價與單價各一個標籤；`BuildingPriceDetail` 的「不在篩選範圍」淡化改看總價與單價兩者（PR 1 留下的缺口）。
- **分析事件。** 金額只以 `totalMin`／`totalMax`／`unitMin`／`unitMax` 送出，不再送 `priceBasis`／`priceMin`／`priceMax`；Worker 白名單不動，舊版前端送來的事件照常收。
- **`TaipeiMap.tsx`。** 只動 store 選取、計算點、傳給子元件的 props，以及兩處 `useEffect` 依賴（拿掉 `priceFilter`）。地圖實例、圖層 source、事件處理與 ref 生命週期沒動。

## 刻意沒做的事

- 條件找房（`finderCriteria`、`finder-state.v2`）沒有併入，留給 2b。
- 面板外觀、版面、文案都沒動。
- 沒有刪除舊的 `taiwan-house-check.priceFilter` 鍵：使用者回滾到舊版時，舊版仍讀得到。

## 行為上的差異

- 過去圖層面板的總價與搜尋面板的總價是兩組獨立條件，同時設會 AND；合併後是同一組欄位，**同一基準會取交集**。結果與合併前兩者同時生效相同，只是改任一邊，另一邊的輸入框會跟著變。
- 地圖上方的條件標籤列現在會列出「搜尋面板設的單價／總價」（過去只列圖層面板的金額）。

## 驗證

| 檢查 | 結果 |
| --- | --- |
| `npm run typecheck` | 通過 |
| `npm test` | 88 個測試檔、884 個測試通過（2 個本來就跳過）；新增 `tests/price-filter-view.test.ts`，並擴充 `search-filter`、`url-codec`、`map-store`、`building-filters` |
| `npm run build` | 通過 |
| `npm run check:public-output` | 9 個資料包、1,000 個檔案通過 |
| `npm run check:assets` | 1,033 個檔案通過 |
| 真實資料前後對照（臺北、1440×900、新手與專家各跑一次） | 同一組網址在 develop 預覽站（改前）與本機（改後）的「符合 N 棟／M 筆」逐組相同：舊連結 `pfMin=2000&pfMax=3000` 1,731／1,985；`pfBasis=unit&pfMin=50&pfMax=90&pfCats=highrise,midrise` 2,230／2,776；`pf*` 加 `sfTotalMax=2500` 990／1,110；`pf*` 加 `sfAgeMax=20` 413／609；舊 localStorage（總價 2,000–3,000、住宅大樓＋公寓）1,114／1,306 |
| 無條件畫面 | 新手版前後截圖逐像素相同（行政區卡片、左側面板、頂欄都沒變） |
| 舊連結改寫 | 開啟舊 `pf*` 連結後，網址自動改成 `sfTotalMin`／`sfCats` 等新參數 |
| 圖層面板互通（專家、真實資料） | 搜尋面板設 `sfUnitMax=80`，圖層面板的金額基準顯示單價、最高 80；點「65–75 萬」→ 標籤「單價 65–75 萬／坪」、1,123 棟；切換基準 → 範圍清空；點「2,000–3,000 萬」→ 1,731 棟；取消勾選公寓 → 網址出現 `sfCats`；「重設篩選」→ 全部清除 |
| JS 錯誤 | 以上所有情況皆無 |

- 覆蓋率：專案沒有安裝 `@vitest/coverage-v8`，沒有量測數字。改以逐項對照：`mergeLegacyPriceFilter`（總價／單價、交集、交集無效、只併類型）、localStorage 讀取（只有舊鍵、新鍵缺類型加舊鍵、新鍵有類型、未知類型、損毀）、網址編碼與解碼（`sfCats`、舊 `pf*`、交集、優先序、非法整組丟棄、重新編碼只輸出 `sf*`）、轉接層（單價／總價判斷、同基準寫入、切換基準清空、類型）、`ActiveFilterBar`、`BuildingPriceDetail` 各分支皆有案例。
- 網站上看不到的改動：`MAP_URL_PARAMS` 新增 `sfCats` 後，分享連結帶 `sfCats` 的頁面仍會走地圖頁的動態中繼資料，這由 `tests/worker-routing.test.ts` 逐一檢查參數清單涵蓋。

## 已知缺口

- 地圖上方標籤列仍沒有「環境評分」「有管理組織」的標籤，2b 的條件標籤一併處理。
- `PriceFilterControls` 一次只能顯示單價或總價其中一種；兩種都設定時顯示總價（單價範圍仍在生效，標籤列兩個都會列出）。這是合併後唯一的顯示落差，2b 換面板後消失。

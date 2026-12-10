# 條件找房學校圖層載入失敗 — 診斷與修復

日期：2026-12-10。分支：`feat/finder-school-layer-load`。

## 觀測

正式站實測（2026-12-10 約 17:15，PR #20 部署後）：條件找房表單下方出現一次
「學校圖層載入失敗，該條件改以無結果計」，其他功能正常（找房有結果、災害扣分正常、
比對總數 48,893 棟）。當時為唯一一次觀測。

## 觸發機制（程式路徑）

- `src/conditionFinderData.ts` `runFinderSearch`：每市每設施以 `loadFinderPoiIndex` 載入 POI 索引；
  某設施在全部勾選城市皆未載入時，推入 `poiWarnings`：`${label}圖層載入失敗，該條件改以無結果計`。
- 學校設施定義（`src/conditionFinder.ts` `FINDER_FACILITY_LIST`）：`poiLayerId: 'poi-schools'`、
  `poiSubcategory: '學校'`；`poiLayerUrl` 只接受 manifest 中 status 為 available／degraded 且有
  dataUrl 的圖層，否則回傳 null → 索引載入失敗。
- 找房預設 `facilities: []`，須使用者主動勾選學校才會觸發；這解釋了為何先前多次驗證未見此提示。

## 診斷證據

1. **九市新包皆無學校圖層**：逐一解開 `~/workspace/city-bundles/` 九個新包，manifest 中
   `poi-schools` 九市皆為 `unavailable`（dataUrl 為 null），tarball 內皆無 `schools.geojson`。
   同批缺失的還有藥局（`poi-pharmacy`，亦為找房設施條件）、警察／消防、停車場、台鐵／高鐵站、
   交流道、圖書館、郵局、運動中心——共 9 層。僅 8 層 POI 可用（捷運出口、YouBike、公車站、
   醫療、商店、公園、加油站、嫌惡設施）。
2. **舊包（12-09）九市皆有**：瀏覽器備份的舊包（`~/workspace/browser_downloads/sess-3493286174/`）
   以臺北、新北抽查，manifest 中 17 個 POI 圖層皆為 available，`schools.geojson` 在包內。
   屬 12-10 重建引入的迴歸，非偶發網路失敗。
3. **缺失環節**：`scripts/build-poi-layers.ts` `generateTaipeiPoiLayers` 第 9 節「生活設施補充」
   只有在 `poiRawDir/amenities-supplement.geojson` 存在時才寫出上述 9 層；不存在時無 else 分支、
   無任何告警，靜默略過。組裝端再依 `poiResult.summaries` 有無該層 id 標 `unavailable`
   （`scripts/assemble-release-assets.ts`），組裝仍 exit=0，無人察覺。
4. **檔案去向**：`amenities-supplement.geojson`（6MB、33,451 筆，Geofabrik PBF 擷取，2026-12-09）
   只存在於 `~/workspace/thc-amenities`（`data/raw/poi/2026-12-07/` 與各市 staging 目錄），
   12-10 重建的 `~/workspace/thc-hazards` 複本內沒有（其 `ntpc-poi-raw/` 只有 6 個檔案，
   其 `data/raw/poi/2026-12-07/` 只有 7 個檔案，皆無此檔）；組裝程式亦從未將它排進 staging
   清單（新北只排 5 檔、通用市只排 YouBike／加油站／捷運／公園），只仰賴它「本來就在」staging 目錄。

## 根本原因

重建環境缺少 `amenities-supplement.geojson`，且管線對此缺失靜默容忍：
組裝不補檔、生成不告警、manifest 誠實標 unavailable 但組裝仍成功，導致九市新包整批缺少
9 個 POI 圖層上線；找房的學校與藥局條件因此在所有城市載入失敗。

## 本次修正（本 PR，僅程式碼）

1. `scripts/assemble-release-assets.ts`：新北（`assembleNewTaipei`）與通用七市
   （`assembleGenericCity`）在 POI staging 時，若原始資料目錄有
   `data/raw/poi/2026-12-07/amenities-supplement.geojson`，一併複製進各市 staging 目錄。
   臺北不需改（其 poiRawDir 即為該原始資料目錄，直接讀取）。
2. `scripts/build-poi-layers.ts`：第 9 節補 else 分支，缺檔時以 console.warn 大聲告警，
   列出將缺席的 9 個圖層 id，並點明學校與藥局為找房設施條件、缺失時找房會顯示「圖層載入失敗」，
   以及補檔方式（`extract-amenities-osm.py` 重擷或自既有複本補齊）。`AMENITY_LAYER_FILES`
   常數上提至第 9 節共用（行為不變）。
3. 不動評分公式與數值、不動 `src/`、不動 Release 資產。

## 驗證

- `npm run typecheck` 通過。
- `npm test`（vitest 全套）：504 通過／5 跳過。
- `npm run build:frontend` 通過（8.56s；chunk 過大 warning 為既有）。
- 功能實證（以修改後 `scripts/build-poi-layers.ts` 的 `generateTaipeiPoiLayers`、
  臺北真實 pmtiles／行政區界／門牌檔、`/tmp/poi-verify` 隔離輸出直接跑生成）：
  - 無補充檔：印出本 PR 的 `[POI] 缺少生活設施補充檔 …` 告警，僅寫出 8 層
   （捷運出口、YouBike、公車站、醫療、商店、公園、加油站、嫌惡設施），
    `schools.geojson` 未寫出——與 12-10 新包內容完全一致，重現診斷。
  - 補入補充檔（自 `thc-amenities` 既有複本 symlink）：無告警，17 層全寫出，
    `schools.geojson` 459 筆（學校 293、幼兒園 166），`pharmacy.geojson` 亦寫出。
  - 證明：缺檔是唯一原因；檔案在 poiRawDir 時生成即完整。staging 修正的邏輯
    （把原始檔複製進 staging 目錄）即是把「補入補充檔」這一步收進組裝程式。

## 剩餘工作（不在本 PR，需另派工／Barry 拍板）

正式站目前仍缺少 9 個 POI 圖層，找房學校／藥局條件仍會警告。本 PR 合併後仍須走一次資料修復，
流程同自然災害收尾：

1. 將 `amenities-supplement.geojson` 補進重建環境（自 `~/workspace/thc-amenities/data/raw/poi/2026-12-07/`
   複製；臺北讀 `data/raw` 直取，七市與新北由本 PR 的 staging 邏輯補進）。
2. 重建九市包（本 PR 合併後，組裝會自動納入該檔；若組裝 log 出現本 PR 的告警，即代表檔案仍缺，
   不可繼續）。
3. 換九個 Release 資產 → 更新 release.json 開 PR → CI → 合併部署 → 正式站驗證
   （學校圖層 present、找房勾選學校不再警告、地圖可顯示學校／藥局等 9 層）。

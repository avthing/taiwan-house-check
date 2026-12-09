# 2026-12-09 兩包合併（二）：地址環境評分＋八市淹水圖層

## 合併方式

- 交付分支：`feat/combined-2`，自 `feat/address-env-score`（7fd7f43）開出。
- 以 `git fetch` 自本機 clone `~/workspace/thc-flood` 取得 `feat/flood-layers`（a59dd5a），`--no-ff` merge，合併 commit `2006f21`。
- 未 push、未部署正式站、未碰 GitHub Release。

## 衝突與解法

- **文字衝突：0 處。** 預期熱區 `scripts/build-livability-scores.ts` 由 ort 策略自動合併。
- 自動合併不等于語意正確，已逐處人工核對淹水分支的三個 hunk 在重構後結構中落點正確：
  1. `loadLivabilityContext` 新增 `floodScenarios` 選項（情境檔清單）；
  2. 情境載入迴圈改走 `options.floodScenarios ?? TAIPEI_FLOOD_SCENARIOS`，載入後交給共用量測器 `createLocationMeasurer`；
  3. `generateLivabilityScores` 新增 `floodScenarios`／`hazardUpdatedAt` 並透傳（第三代城市由組裝端傳 `WRA_GEN3_FLOOD_SCENARIOS`＋`hazardUpdatedAt: null`）。
- 合併原則落實：評分與量測邏輯維持單一來源（`src/locationMeasure.ts`＋`src/livabilityScore.ts`）；淹水情境決策照淹水分支定案（24h 四情境 200/350/500/650、深度 ≥0.3m、扣分 8/12/16/20＋深度加成、cap −20），`src/livabilityScore.ts` 的第三代扣分表與 `floodScenarioDisplayLabel` 完整併入。

## 驗證結果（合併後重跑）

| 項目 | 結果 |
| --- | --- |
| typecheck | 通過 |
| npm test | 30 檔、**256/256 全過**（地址 247＋淹水 9） |
| 地址評分一致性複驗 | 一次性複驗 5/5（以淹水分支 staging 資料跑合併後程式碼）：臺北／新北／桃園各 1 棟一般建物＋新北 1 棟淹水有扣分建物（worstScenario 為 24h 情境、deduction > 0）＋桃園 1 棟淹水有扣分建物，score／各面向 points·scored／measurements 逐欄位全等 |
| 公開閘門複核 | 九包實檔 sha256／bytes 與 `release.json` 全數相符；逐包解開跑閘門 **違規 0**；臺北包 sha256 與合併前一致（未動） |
| 新北回歸 | staging vs 舊 dist 差異僅限淹水與評分：新增 4 個 flood-24h*.geojson、manifest 僅 flood-potential 條目變動、district-price／district-score 與 21 個 price-points 檔變動；板橋 1,710 棟逐棟比對，非 livability 欄位差異 0、300 棟變動全為 hazard 量測、其他量測差異 0 |
| 預覽站 | 合併版已部署 `taiwan-house-check-preview`（assets＝合併後前端 build＋九包公開資料解開組裝）：首頁 200、九市 manifest 200 且淹水皆 available（臺北 3 情境、八市各 4 情境）、未知城市 503、九市 PMTiles Range 皆 206、JS bundle 同時含「位置評分」與「24 小時累積雨量／24h650」 |

## 待辦（交付後）

- `tests/location-score-consistency.test.ts` 內「僅臺北有淹水計分」的可用性斷言是對主 repo dist（舊組裝）的事實描述；待 Barry 上傳八包並重新同步 dist 後，該斷言需改為三市淹水皆可用（新北情境鍵為 24h 組），否則屆時測試會紅。本次未改，因目前 dist 仍是舊組裝、改了會先紅。
- Barry 上傳順序：先換八個 Release 資產（`~/workspace/city-bundles/` 現行版，臺北包不變免換）、再將 `feat/combined-2` 合入 main push。地址評分不需額外資料包。

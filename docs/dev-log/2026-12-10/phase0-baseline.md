# Phase 0 行為基線（2026-12-10）

基準 commit：`bb01b96`（origin/main HEAD）。分支：`feat/ui-phase0-2`。

## 基準數字（實測）

| 項目 | 結果 |
|---|---|
| `npm run typecheck` | 通過（`tsc --noEmit`） |
| `npm test` | 307 passed／5 skipped（38 個測試檔通過、1 個略過，共 39 檔；耗時約 27 秒） |
| `npm run build:frontend`（vite build） | 通過，8.14 秒；`dist/assets/index-DgXtqXo1.js` 1,488,919 bytes、`index-DDTQeBo4.css` 114,399 bytes、`three.module-BSwTHy4A.js` 753,487 bytes；`dist/` 共 71M |
| `npm run build`（vite + sync-release-assets） | 本機失敗：`sync-release-assets.ts` 解開公開包時 `tar` 嘗試 chown 至 uid 0 被沙箱拒絕（`Operation not permitted`）。**既有環境限制，與程式碼無關**；CI（GitHub Actions）環境不受影響。Phase 0–2 驗收以 `build:frontend` 為準 |

## 資料規模

- 逐棟分檔：8 市共 174 區、48,893 棟（基隆無逐棟資料）。
  臺北 12 區／6,724 棟、新北 29 區／13,980 棟、桃園 13 區／8,434 棟、
  臺中 29 區／5,763 棟、臺南 37 區／4,027 棟、高雄 38 區／7,209 棟、
  新竹市 3 區／1,178 棟、新竹縣 13 區／1,578 棟。
- 公開包 bytes（九市 tar.gz）：臺北 31,920,265、新北 66,989,465、桃園 58,828,786、
  臺中 51,320,145、臺南 50,002,436、高雄 84,088,111、新竹市 10,107,827、
  新竹縣 32,472,061、基隆 7,899,491；合計約 394MB。

## 篩選耗時（臺北全市 6,724 棟、Node、10 次中位數）

| 操作 | 中位數 |
|---|---|
| `filterBuildingFeatures`（無篩選） | 0.57ms |
| `filterBuildingFeatures`（總價 1000–3000 萬） | 10.15ms |
| `applyBuildingSearchFilter`（無篩選） | 1.03ms |
| `applyBuildingSearchFilter`（評分 ≥70） | 0.27ms |

## Characterization tests（`tests/phase0-characterization.test.tsx`）

| 測試 | 結論 |
|---|---|
| A. 換城後舊分檔晚到不得寫回新視圖快取 | **重現成功**（兩種形態）。① 臺北中山區分檔在切到臺中後才回應，寫回快取，`loadedShards` 從 0 變 1。② 同名行政區 slug 跨市重名（`dongqu` 同時存在於新竹市／臺中／臺南，`beiqu` 同時存在於新竹市／臺中／臺南）：舊市分檔晚到會以同一 key 蓋掉新市同 slug 區的分檔。以 `it.fails` 標記，Phase 2 修復後改回一般 `it`。污染路徑：舊分檔殘留於快取 → 計入 `allLoadedFeatures`／篩選統計；同名 slug 時更會直接覆寫新市資料。 |
| B1. 地址搜尋連續查詢 | 未重現缺陷。`AddressSearch` 的 `cancelled` 旗標已擋住舊查詢結果；測試鎖住此行為（通過）。 |
| B2. 退出位置評分後舊結果返回 | 面板層面**無法重現**：`LocationScorePanel` 以 `point` 為開關，`closeLocationScore` 會清掉 point，舊結果只寫入不可見的 `locationScore`／`locationStatus` 狀態。測試鎖住「面板不再出現」（通過），並記錄潛在的孤兒狀態寫入：`closeLocationScore` 不遞增 `locationSeqRef`。Phase 2 拆資料入口時應以視圖版本界定結果歸屬。 |
| C. 圖層載入錯誤後重試 | 未重現缺陷。POI 圖層 error 後按重試會重新加入 source、錯誤狀態清除（通過）。過程中發現 LayerPanel 的錯誤提示 class 為 `.layer-load-error`（非 `.layer-load-status`），測試已依實況修正。 |
| D. 區均價卡 aria-label 城市前綴 | Phase 0 順手修復（`DistrictPriceCard.tsx:46` 寫死「臺北市」），測試通過。`DistrictCardData` 新增選填 `cityName`，`TaipeiMap` 組卡時帶入目前城市名；未提供時回退臺北市（舊資料相容）。`recomputeFilteredDistrictCards` 以 spread 保留該欄位。 |

## 順手修復（獨立提交）

- `[FIX] 區均價卡 aria-label 城市前綴改跟隨目前城市`：`src/districtCardConfig.ts`、`src/DistrictPriceCard.tsx`、`src/TaipeiMap.tsx`（組卡時帶入 `cityName`，effect deps 補 `cityId`）。

## 已知環境問題（與本輪無關）

- 本機 clone 初建時工作樹缺 248 個已追蹤檔案且無 `.git/index`（前手 clone 過程異常）；已用 `git reset --hard HEAD` 還原，工作樹乾淨。
- `npm run build` 本機在 `sync-release-assets` 的 tar chown 失敗（見上）；CI 不受影響。

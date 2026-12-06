## Why

整合地圖公開前，需要一致的免責與圖資說明、可用的手機操作、可驗證的載入上限及穩定的排程更新。

## What Changes

- 對齊地圖與 DISCLAIMER.md 的說明，公開各圖層來源、授權、更新日期及可用性。
- 完成桌機優先的手機操作、瀏覽器本機收藏與縮放載入限制。
- 完成 GitHub Actions 資料排程、驗證與失敗回復，正式發布經 GitHub push 觸發。

## Capabilities

### New Capabilities

- `taipei-map-release-quality`： 揭露、跨裝置操作、載入預算及資料發行。

### Modified Capabilities

## Impact

- 涵蓋 `src/` 操作與資料揭露、`DISCLAIMER.md`、Worker 查詢上限、資料腳本、`.github/workflows/` 及相關測試。
- 依賴 `scaffold-and-cicd`、`risk-layers`、`price-layer`、`amenity-transit-school` 與 `extra-layers`。已查核不可用的可選圖層依其 change 的降級方式驗收。

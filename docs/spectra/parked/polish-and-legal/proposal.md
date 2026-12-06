## Why

整合地圖公開前，需要一致的免責與圖資說明、可用的手機操作、可驗證的載入上限及穩定的排程更新。

## What Changes

- 對齊地圖與 DISCLAIMER.md 的說明，照共用 manifest 公開各圖層用途、來源、授權、更新日期、覆蓋及可用性。
- 完成桌機優先的手機操作、瀏覽器本機收藏與縮放載入限制。
- 將各來源排程接上 scaffold 的 GitHub Actions 靜態資產發布流程，驗收受限資料防護、失敗保留與 Git revert。

## Capabilities

### New Capabilities

- `taipei-map-release-quality`： 揭露、跨裝置操作、載入預算及資料發行。

### Modified Capabilities

## Impact

- 涵蓋 `src/` 操作與資料揭露、`DISCLAIMER.md`、靜態圖資載入上限、資料腳本、`.github/workflows/` 及相關測試。
- 在 `scaffold-and-cicd`、`risk-layers`、`price-layer`、`amenity-transit-school` 與 `extra-layers` 後套用。已查核不可用的可選圖層依其 change 的降級方式驗收。

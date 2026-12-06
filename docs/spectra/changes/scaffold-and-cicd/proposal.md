## Why

各圖層需要共用可操作的台北市地圖、資料存取方式與可重現的上線流程，才能各自開發和驗收。底圖保留 z15，以兩片符合單檔限制的靜態資產保留近看建物的細節。

## What Changes

- 建立 Vite、React、TypeScript 與 MapLibre GL JS 地圖骨架。預設顯示台北市，可平移縮放並標示 OpenStreetMap。
- 使用 Workers Free 提供版本化靜態資產及共用圖層 manifest。一般檔案由靜態資產直接回應，z15 PMTiles 由 Worker 依分片清單回應 Range。
- GitHub Actions 先驗證程式與公開資料，再建置。只有 `main` 的驗證全綠後才由 Actions 部署。Git 內的 `release.json` 是唯一版本來源，回滾沿用同一套驗證與部署流程。

## Capabilities

### New Capabilities

- `taipei-map-foundation` 為台北市底圖、圖層讀取契約與 Git 發布閘門。

### Modified Capabilities

## Impact

- 前端入口、Vite 設定、Worker 與靜態資產設定、資料管線和 GitHub Actions。
- 本 change 先於 `risk-layers`、`price-layer`、`amenity-transit-school`、`extra-layers` 與 `polish-and-legal` 套用，提供其發布入口及共用 manifest。

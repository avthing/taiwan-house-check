## Why

各圖層需要共用可操作的台北市地圖、資料存取方式與可重現的上線流程，才能各自開發和驗收。

## What Changes

- 建立 Vite、React、TypeScript 與 MapLibre GL JS 地圖骨架。預設顯示台北市，可平移縮放並標示 OpenStreetMap。
- 使用 Workers Free 與符合零支出條件的 R2 Standard，提供版本化檔案和一套固定的圖層 manifest。
- 先建立 GitHub Actions 建置、必過檢查與最小資料發布流程。Actions 上傳已驗證的 R2 物件並提交 `release.json`，Cloudflare Git 整合只由受保護的 `main` 更新觸發正式部署。

## Capabilities

### New Capabilities

- `taipei-map-foundation` 為台北市底圖、圖層讀取契約與 Git 發布閘門。

### Modified Capabilities

## Impact

- 前端入口、Vite 設定、Worker 與 R2 綁定、資料管線和 GitHub Actions。
- 本 change 先於 `risk-layers`、`price-layer`、`amenity-transit-school`、`extra-layers` 與 `polish-and-legal` 套用，提供其發布入口及共用 manifest。

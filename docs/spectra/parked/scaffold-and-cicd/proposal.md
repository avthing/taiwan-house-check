## Why

各圖層需要共用可操作的台北市地圖、資料存取方式與可重現的上線流程，才能各自開發和驗收。

## What Changes

- 建立 Vite、React、TypeScript 與 MapLibre GL JS 地圖骨架。預設顯示台北市，可平移縮放並標示 OpenStreetMap。
- 建立 Hono Worker、R2、D1 與資料圖層的共用讀取設定。
- 裁切 Protomaps 台北市底圖並存於 R2，建立 Actions 建置、測試與資料更新排程骨架，串接 GitHub push 觸發的 Cloudflare Git 整合。

## Capabilities

### New Capabilities

- `taipei-map-foundation`：台北市底圖、圖層基礎設施與 Git 驗證流程。

### Modified Capabilities

## Impact

- 前端入口、Vite 設定、Worker 與 R2／D1 綁定、GitHub Actions。
- 本 change 為 `risk-layers`、`price-layer`、`amenity-transit-school`、`extra-layers` 與 `polish-and-legal` 所共用。

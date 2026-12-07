## 1. 資料管線（已完成並驗證）

- [x] 1.1 淹水 KML（121550）轉為三情境 GeoJSON，`scripts/convert-flood-kml.ts` 輸出可被圖層載入；驗證：`tests/flood-kml.test.ts` 通過。證據：`docs/dev-log/2026-12-07-agy/agy-report-multilayer-local.md`。 （Requirement: Flood potential static layer）
- [x] 1.2 行政區界（7441）與臺北市門牌（155472，251,759 個唯一門牌）轉為區界檔與 64 個地址分片加 `roads.json`；驗證：`tests/address-search.test.ts` 通過，座標抽查落在臺北市範圍內。證據：`agy-report-ux-batch3.md`。 （Requirement: Offline address and road search）
- [x] 1.3 實價登錄近 4 季加前年同期聚合為區均價（樣本少於 30 不顯示），輸出 12 區均價檔；驗證：`tests/district-price.test.ts` 通過，12 區同比皆為正。證據：`agy-report-ux-batch3.md`。 （Requirement: District boundaries and price cards）
- [x] 1.4 實價登錄與門牌串接為逐棟資料至 `local-only/price-points/`（8,463／8,469 比對、6,724 棟、特殊交易 18.23%、6 級切點）；驗證：`tests/price-points.test.ts` 通過，`npm run check:local-output` 通過 87／87。證據：`agy-report-building-points.md`、`agy-report-4c-4d.md` 第 1 節。 （Requirement: Per-building transaction aggregation kept local-only; Special transaction handling） [after: 1.2]
- [x] 1.5 公開輸出閘門與本機組裝：`scripts/public-output-gate.ts` 預設拒絕 `local-only/`，`npm run prepare:local-release` 組出 `dist/data/taipei-20261206/`；驗證：`tests/public-output-gate.test.ts`、`tests/release-assets.test.ts` 通過。證據：`agy-report-multilayer-local.md`。 （Requirement: Per-building transaction aggregation kept local-only） [after: 1.4]

## 2. Worker（已完成並驗證）

- [x] 2.1 `/api/wms/gsmma` 白名單同源代理加 24 小時邊緣快取；驗證：`tests/wms-proxy.test.ts` 通過，探測腳本 `scripts/probe-wms-perf.mjs` 實測首次 1.28 秒、快取 16 毫秒。證據：`agy-report-multilayer-local.md`。 （Requirement: Same-origin whitelisted WMS proxy for geological layers; Hazard layers carry usage limits）
- [x] 2.2 PMTiles 邏輯分片與 Range（206／416）路由及 manifest 驅動的 `/api/layers`；驗證：`tests/pmtiles-range.test.ts`（22 項）與 `tests/manifest.test.ts` 通過。證據：`agy-report-scaffold-batch1.md`。 （Requirement: Full-screen map with category rail and layer drawer）

## 3. 前端（已完成並驗證）

- [x] 3.1 滿版地圖、左側五分類功能列與可勾選圖層抽屜；驗證：`tests/LayerPanel.test.tsx`、`tests/ui-interactions.test.tsx` 通過，截圖 `agy-shots-4d/01-filter-total-2000-3000.png` 顯示五分類與抽屜。 （Requirement: Full-screen map with category rail and layer drawer） [after: 2.2]
- [x] 3.2 行政區界與區均價卡片（hover 放大動畫與區界高亮、預設縮放 12.5 無重疊）；驗證：瀏覽器實測 12 張卡片 0 交集，`tests/ui-interactions.test.tsx` 通過。證據：`agy-report-ux-batch3.md`。 （Requirement: District boundaries and price cards） [after: 1.3]
- [x] 3.3 離線地址與路名搜尋；驗證：`tests/address-search.test.ts` 通過，搜尋時無第三方請求。 （Requirement: Offline address and road search） [after: 1.2]
- [x] 3.4 逐棟標記、型態與屋齡圖示、成交明細與特殊交易 ※ 呈現；驗證：`tests/BuildingPriceDetail.test.tsx` 通過，截圖驗收。 （Requirement: Building icons and color tiers; Special transaction handling） [after: 1.4]
- [x] 3.5 依縮放分層（13 至 14.5 叢集、14.5 以上 25 種 WebGL 圖示、16 以上避讓標籤）；驗證：z14.5 實測 1,037 圖示、z16 標籤 104 個 0 重疊，連續平移前端重算 0.2 毫秒，截圖 `agy-shots-4c/`。Claude 於 2026-12-07 21:57 獨立重跑 `tsc` 0 錯誤、146 測試通過、build 成功。 （Requirement: Zoom-tiered building display） [after: 3.4]
- [x] 3.6 金額範圍與房屋類型篩選（前端重算、localStorage 持久化、篩選列、區卡重算）；驗證：總價 2,000 至 3,000 萬為 1,731 棟、1,985 筆，只選公寓為 2,528 棟，皆與原始 CSV 獨立腳本一致，`tests/price-filter-and-tiered-zoom.test.tsx` 通過。 （Requirement: Price and building-type filters） [after: 3.5]

## 4. 尚待處理

- [ ] 4.1 圖例與圖層說明文字與目前縮放分層同步（例如「zoom ≥ 14 圓點」舊字樣），並把 `docs/dev-log/2026-12-07-agy/` 的結論更新到 README 開發狀態；驗證：人工比對畫面圖例與 `src/districtCardConfig.ts`、`src/buildingPointsTypes.ts` 常數一致。 [after: 3.6]
- [ ] 4.2 Barry 本機操作驗收：以 `npm run dev` 與 `npm run dev:worker` 走完斷層、液化、淹水、區均價、搜尋、逐棟明細、篩選流程並回報修正清單；驗證：Barry 確認或列出返工項。 [after: 4.1]

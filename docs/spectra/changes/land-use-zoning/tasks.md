## 1. 規格確認與都市計畫資料盤點

- [ ] 1.1 拍板圖層封裝格式（決策 1：資料格式與傳送策略（PMTiles vs GeoJSON））、統一大類色階（決策 2：統一大類色階與原始分區保留）、預設狀態與建物明細標註（決策 3：圖層預設狀態與互動）及非都市土地缺口揭露（決策 4：資料範圍與缺口揭露）；驗證：四項決策定稿寫入 `design.md` 並經 Barry 確認。
- [ ] 1.2 實地取得並檢驗臺北市與新北市「都市計畫土地使用分區」Shapefile 網址、OGDL 授權、EPSG:3826 座標與屬性欄位清單；驗證：產出欄位對照表並確認無地號／所有權人個資（Requirement: Urban zoning shapefiles normalize to six standard groups）。 [after: 1.1]

## 2. 分區正規化與向量圖磚管線

- [ ] 2.1 實作 `scripts/build-zoning-layer.ts` 將縣市分區 SHP 轉 WGS84、正規化為 6 大類並保留原始 `zoneName`；驗證：單元測試確認住／商／工分類正確且不含禁用欄位（Requirement: Urban zoning shapefiles normalize to six standard groups）。 [after: 1.2]
- [ ] 2.2 將正規化分區打包為 `zoning.pmtiles` 並接入 `scripts/assemble-release-assets.ts`、`worker/index.ts` 與 `scripts/public-output-gate.ts`；驗證：Worker Range 請求回 206、`check:assets` 單檔嚴格 < 25 MiB 且通過每城重核後額度（Requirement: Zoning polygons publish as sharded vector tiles under asset limits）。 [after: 2.1]

## 3. 前端疊圖、查詢與驗收

- [ ] 3.1 更新 `src/layerTypes.ts` 與 `src/TaipeiMap.tsx` 於「行政區」分類新增預設關閉之土地使用分區圖層、6 大類圖例、透明度滑桿、點擊顯示法定 `zoneName` 與非都市土地免責聲明；驗證：UI 測試確認預設關閉、可調透明度且點擊顯示正確分區與免責文案（Requirement: Zoning layer renders with opacity control and legal disclaimer）。 [after: 2.2]
- [ ] 3.2 抽查雙北已知住宅／商業／工業區地標吻合度，執行 `npm run typecheck`、`npm test`、`npm run build`、`npm run check:public-output`、`npm run check:assets` 並更新 GitHub Release；驗證：地標抽查全數吻合且全套測試與閘門零違規。 [after: 3.1]

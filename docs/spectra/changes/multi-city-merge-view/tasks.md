## 1. 規格確認與決策拍板

- [ ] 1.1 拍板互動模式（決策 1：互動模式（Preset 組合 vs 任意複選））、底圖策略（決策 2：底圖策略）與跨界評分／淹水口徑規則（決策 3：跨縣市資料落差與誠實標示、決策 4：效能與記憶體守門）；驗證：四項決策紀錄定稿寫入 `design.md` 並經 Barry 確認。

## 2. 城市設定與多城資料載入層

- [ ] 2.1 擴充 `src/cityConfig.ts` 與 `src/TaipeiMap.tsx` 支援組合視圖並行載入多城 manifest、區界、均價與 POI，並以 `cityId` 命名空間區隔與單城失敗降級提示；驗證：單元測試覆蓋雙北同顯與單城 503 降級（Requirement: Composite city view loads multiple manifests and overlays）。 [after: 1.1]
- [ ] 2.2 調整逐棟成交懶載入快取鍵為 `cityId:district`，維持 zoom ≥ 13 依視窗 bbox 按區懶載入並修正 `src/DistrictPriceCard.tsx` 所屬縣市前綴；驗證：單元測試確認跨界視窗僅抓取相交區分檔且無撞名（Requirement: Composite building price points remain viewport-lazy）。 [after: 2.1]

## 3. 跨城搜尋、口徑提示與驗收

- [ ] 3.1 擴充 `src/AddressSearch.tsx` 合併載入所選城市 `roads.json` 並以「縣市＋行政區」標示重名路段；驗證：單元測試搜尋「中山路」同時列出臺北市與新北市候選並飛往正確座標（Requirement: Multi-city search labels include city and district）。 [after: 2.1]
- [ ] 3.2 於 `src/LayerPanel.tsx` 與評分說明補齊跨城淹水口徑與交界 POI 覆蓋差異提示；驗證：UI 測試確認雙北模式下顯示臺北／新北淹水口徑差異說明（Requirement: Cross-city data parity differences are disclosed）。 [after: 2.1]
- [ ] 3.3 執行 `npm run typecheck`、`npm test`、`npm run build`、`npm run check:public-output`、`npm run check:assets` 與雙北交界（古亭／永和、南港／汐止）瀏覽器實測；驗證：全套檢查零違規且跨城比價、明細與手機端捲動正常。 [after: 2.2, 3.1, 3.2]

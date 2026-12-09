# 地址環境評分（2026-12-09，分支 `feat/address-env-score`）

任意地址或地圖任意點，即時算出該位置的環境分數，不依賴成交紀錄。設計經 Barry 核准後實作。

## 設計落地

- **共用量測收斂（一致性前提）**：原本只存在於建置腳本 `scripts/build-livability-scores.ts` 的量測邏輯（PoiGrid 格網索引、haversine、點落多邊形、淹水情境索引、嫌惡分組量測）抽出為 `src/locationMeasure.ts`，建置端與前端共用同一份；建置腳本改為委派共用模組，原匯出介面（`generateLivabilityScores`、`NIMBY_DISPLAY_ONLY_SUBCATEGORIES` 等）保留不變。評分公式沿用 `src/livabilityScore.ts` 的 `buildLivabilityScore`，權重滑桿即時重算沿用 `LivabilityScorePanel`。
- **前端組裝**：`src/locationScore.ts` 依 manifest 圖層組裝量測輸入（`collectLocationMeasureInput`）— 圖層 unavailable 或抓取失敗時以空集合替代，比照建置端 tolerateMissing 語義（該面向不計分、權重正規化）；淹水三情境（78.8／100／130mm）由 manifest `flood-potential` 圖層的 `scenarios` 清單逐一抓取，情境鍵由檔名推導，與建置端相同。scorer 每城市只組裝一次並快取，圖層 JSON 以 promise 快取按需抓取（沿用專注模式圈內清單的抓取方式）。
- **呈現**：`src/LocationScorePanel.tsx` 沿用建物明細版式與專注模式（點位圖釘、500/1000/1500m 距離圈、圈內設施清單），加上環境評分卡（總分＋各因子分數＋扣分明細），並固定標示「此位置無成交紀錄，僅環境評分」。不顯示價格、不顯示周邊成交行情（Barry 指定先不混入）。斷層／液化維持不計分（與現行一致）。

## 兩個入口

1. **地址搜尋**：既有離線門牌索引。選到有成交建物的門牌 → 原建物明細行為不變；完整門牌但無成交建物 → 直接對該門牌座標做位置評分（取代舊的「近 4 季無住宅成屋成交紀錄」提示）。路段中心（road kind）行為不變。目前有門牌索引的城市（臺北、新北、桃園、臺南）可用，其餘五市待門牌補齊後自然可用，未另做 geocoder。
2. **地圖點選**：地圖右上「位置評分」切換鈕啟用點選模式，九市皆可用。

## 互動分流規則（避免誤觸）

- 未啟用位置評分模式時：點建物開明細、點空白處無動作（既有行為完全不變）。
- 啟用「位置評分」模式後：點地圖任意位置（含建物所在位置）一律評分該點，建物圖層點擊、價格標籤點擊、POI Popup 點擊全部讓位；畫面顯示提示條說明目前模式。再點其他位置可移動評分點重新評分。
- 選到建物（開建物明細）即自動退出位置評分（清圖釘、清圈、清分數）。
- 關閉面板或 Esc：完全退出（清圈、清圖釘、解除模式），不留半套狀態；模式啟用但尚未選點時按 Esc 直接解除模式。

## 邊界處理

- 點位落在目前城市行政區界外 → 面板顯示「不在目前城市的資料涵蓋範圍內」，不硬算（涵蓋檢查以 district-boundary 圖層多邊形做點落判定）。
- 某因子圖層在該城市 unavailable（如八市缺淹水、無捷運城市缺捷運出口）→ 該因子不計分、權重正規化，評分卡列出「未計入因子」註記（如「自然災害：資料未提供，未計入總分」），不當 0 分硬扣。實作上以 `markUnavailableFactors` 將無淹水資料時的自然災害面向標為 unscored 並重算總分（原扣分為 0，總分不變）。

## 一致性驗證（硬性，全過）

`tests/location-score-consistency.test.ts` 以 dist 內真實 release 資料驗證：臺北、新北、桃園三市各抽 2 棟有預算分數的建物，以其座標即時評分，與儲存的 `properties.livability` 逐欄位比對（總分、各面向 points／scored、原始量測 measurements 全量 deep equal）— 6/6 棟一致。另加驗一棟臺北受淹水扣分的建物（worstScenario 130mm、扣 16 分，三情境齊備後量測與分數一致），證明多情境路徑無落差。過程中發現並修正一個 −0／0 的序列化差異（嫌惡扣分回填時 points 為 0 產生 −0，與建置端 JSON 落盤後的 0 在嚴格比較下不一致），已在 `createLocationScorer` 正規化。

## 測試與驗證

- 新增測試 20 項：`location-measure.test.ts`（量測單元：最近距離、半徑計數、醫療分流、嫌惡分組與電塔輕級距、display-only 排除、淹水最嚴重情境、涵蓋判定）、`location-score-consistency.test.ts`（5 項，含淹水建物與三市淹水可用性）、`location-score-panel.test.tsx`（評分卡渲染、無成交標示、無價格資訊、範圍外與未計入因子）、`location-mode-ui.test.tsx`（互動分流：未啟用點按無動作、啟用後點建物座標開位置評分不開明細、Esc 退出、範圍外提示、門牌搜尋無成交建物直達位置評分）。
- 全量：`npm run typecheck` 通過、`npm test` 247/247 全過（原 227＋新 20）。
- 預覽站 `taiwan-house-check-preview` 已部署新版並 curl 驗證：首頁 200、新版 bundle 含「位置評分」、九市 `/api/layers` 全 200、未知城市 503、PMTiles Range 206、臺北 POI 資料 200。正式站未動、未 push。
- 未驗證：地圖實際點按與面板視覺呈現待 Barry 在預覽站實看（自動化已覆蓋狀態流與渲染內容，未做截圖比對）。

## 待後續

- 五市門牌資料補齊後，地址入口自動可用（地圖點選已九市可用）。
- 八市淹水資料補齊後，自然災害因子自動計入（manifest 圖層轉 available 即生效，不需改程式）。

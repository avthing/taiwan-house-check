# 建物專注模式＋距離圈＋圈內設施清單＋設施圖示放大

日期：2026-12-09
分支：`feat/building-focus-mode`（獨立 clone `~/workspace/thc-focus` 作業，未 push、未部署）
需求來源：Barry 2026-12-09 拍板（退出方式：關閉面板或 Esc；圈內設施清單要做；設施 icon 放大）

## 功能內容

### 1. 專注模式（`src/TaipeiMap.tsx`）
- 點選建物開啟明細即進入專注模式：`syncPricePointsViewport` 依 `focusBuildingIdRef` 把建物圖層（叢集／WebGL 圖示／DOM 價格標籤三種縮放情境共用同一份篩選後 features）收斂為只剩被選中的那一棟；被選建物即使被價格篩選排除也會強制顯示。
- 被選建物沿用既有 hover 高亮圖層（`overlay-price-points-icon-hover`，icon-size 1.32）以 filter 鎖定該棟，呈現放大高亮效果。
- 使用者已開啟的其他圖層（POI、WMS、淹水等）完全不動。
- 選取另一棟（再次點選、門牌搜尋命中）時專注自動切換，距離圈與統計即時重算。
- 退出：關閉明細面板或按 Esc（明細面板既有 Esc 處理呼叫 `onClose`）→ `selectedBuilding` 清空 → 專注 effect 同步清掉距離圈、重置高亮 filter 並重跑 viewport 同步還原全部建物，不留半套狀態。

### 2. 距離圈（`src/focusMode.ts`、`src/TaipeiMap.tsx`）
- 進入專注模式自動顯示，無額外開關。
- `geodesicCircleCoordinates` 以球面目的地公式產生 500／1000／1500m geodesic 圓（128 段），非經緯度等距直畫；單元測試驗證環上取樣點 haversine 距離與半徑誤差 <0.5%、且東向經度位移 > 北向緯度位移（cos(lat) 修正存在）。
- 圖層：`src-focus-circles` 來源＋fill（#0284c7，opacity 0.05）／line（#0369a1，1.4px，opacity 0.8）／label（圓正北邊標籤點，文字 12px、白色 halo）三層，並固定壓在建物圖示層之下（moveLayer 至 `overlay-price-points-hover-ring` 之前），也加入 `OVERLAY_Z_ORDER` 的 `focus-circles` 段位維持疊加順序。

### 3. 圈內設施清單（`src/TaipeiMap.tsx`、`src/BuildingPriceDetail.tsx`）
- 選取建物後，逐一抓取該城市 release 提供的每個靜態 POI 圖層 GeoJSON（以完整 URL 快取於 `poiPointsCacheRef`，切換建物不重抓），以 `countFacilitiesWithinRadii`（haversine 直線距離、累計制）統計 500／1000／1500m 內數量。
- 明細面板在摘要卡下方新增「周邊設施（直線距離）」區塊：每類一列，類別名稱用圖層既有中文標題（`getLayerDisplayName`，優先 manifest title），格式如「臺北捷運出入口：500m 內 1 · 1000m 內 2 · 1500m 內 2」。計算中顯示「設施數量計算中…」，該城市無 POI 圖層時顯示「此城市未提供設施點位圖層」。抓取失敗的類別自動略過，不阻斷其他類別。
- 序列號（`focusSummarySeqRef`）防護快速切換建物時的過期非同步結果覆寫。

### 4. 設施圖示放大（全域）
| 圖層 | 項目 | 調整前 | 調整後 | 倍率 |
| --- | --- | --- | --- | --- |
| POI 圓點（zoom 13–15） | circle-radius | z13: 3.8、z14.9: 5.4 | z13: 6、z14.9: 8.6 | ≈1.58× |
| POI 圓點（zoom 13–15） | circle-stroke-width（白色 halo） | 1.2 | 2 | — |
| POI 圖示（zoom ≥15） | icon-size | z15: 0.85、z17: 1.05 | z15: 1.4、z17: 1.75 | ≈1.65× |
| POI sprite 本身 | 白色外框 lineWidth／陰影 alpha | 2.6／0.28 | 3.6／0.38 | 對比加強 |
| 逐棟叢集徽章（zoom 13–14.5） | circle-radius 階梯 | 16／20／24／29 | 20／25／30／36 | ≈1.25× |
| 逐棟叢集徽章 | 數字 text-size／halo | 12／1.2 | 14／1.6 | 可讀性 |

建物本身的 WebGL 圖示（0.85–1.0）與 hover 高亮（1.32）非「設施」，維持原值。

## 驗證
- `npx tsc --noEmit`：通過。
- `npx vitest run`：24 個測試檔、209 項全過（原 199 項＋新增 10 項）。
  - 新增 `tests/focus-mode.test.ts`（7 項）：haversine、geodesic 圓、圈 GeoJSON 結構、累計統計、座標擷取。
  - 新增 `tests/focus-mode-ui.test.tsx`（1 項）：以 mock MapLibre 驗證完整流程——點建物後圖示來源只剩該棟、高亮 filter 鎖定、距離圈 3 環＋3 標籤、面板清單數量正確（捷運出口 500m 內 1／1000m 內 1／1500m 內 2）、Esc 退出後圈清空且兩棟全數還原。
  - `tests/BuildingPriceDetail.test.tsx` 新增 2 項：poiSummary 渲染（含 null 計算中與未傳入不顯示）。
- `npx vite build --outDir /tmp/thc-focus-build`：通過（僅既有 chunk 大小警告）。未跑完整 `npm run build`（含 release 資產同步，需資料層）。

## 未驗證／限制
- 本 clone 無 `data/` 與 `dist/` 資料層（gitignore），無法以真實臺北／新北資料做瀏覽器視覺驗證：距離圈與底圖的實際疊加效果、放大後 POI 圖示在真實密度下的遮擋程度，需在本機資料環境（主 repo）合併後人工看圖確認。
- 專注模式下若使用者把地圖縮到 zoom <13，建物圖層依既有規則隱藏（行政區卡片模式），距離圈與明細面板仍保留；此為沿用既有縮放分層行為，未另行改變。

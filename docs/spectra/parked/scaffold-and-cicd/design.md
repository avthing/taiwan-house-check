## Context

專案目前在規劃階段。共用入口須先固定台北市地圖、圖層清單和發布介面，供後續 change 接上資料。

## Goals / Non-Goals

**Goals:** 可操作的台北市底圖、可追蹤的 Git 上線、清楚的圖資讀取契約。允許範圍為前端骨架（`src/`、Vite／TS／依賴設定）、Worker、Cloudflare 綁定、資料腳本、測試與 `.github/workflows/`。

**Non-Goals:** 天災、實價及其他主題圖層、帳號與日照模擬。禁止觸碰 `docs/research/`、`LICENSE`、其他專案與私人資料。

## Decisions

### 台北底圖裁切

使用資料調查所列 Protomaps 發行來源的 PMTiles，依核定的台北市範圍裁切，使用 R2 的版本化物件與 Worker Range 回應。比起引用第三方底圖端點，能控制發行版本與可用性。沿用樣式前核對 BSD-3 標示，若修改分發須核對命名規定。保存 ODbL 義務、OpenStreetMap 歸屬及裁切衍生物的分發證據。商用許可保持未證實，若現有公開散布權利無法確認，後續以具許可的 OSM 裁切來源重新建檔，開發測試使用合成底圖。

### 發行指標與物件

R2 存 PMTiles、GeoJSON 和版本化 manifest，D1 只存目前發行版本與 manifest 路徑。指標最後切換，使半成品不會出現在正式讀取端。替代方案是直接覆蓋固定路徑，會讓讀取者混用不同版本。

### GitHub 發布閘門

Actions 處理檢查和排程骨架，Cloudflare Git 整合只接 main push。以相同 commit 核對兩邊狀態。排程骨架可手動在 Actions 驗證為安全空跑，完成資料發布留到最後一個 change。

## Implementation Contract

- MapLibre 開啟台北市預設視野並提供平移縮放。歸屬在一般與縮窄視窗仍可讀，底圖失敗時保留視窗與可讀訊息。
- `GET /api/health` 回 JSON。`GET /api/layers` 回 `releaseId` 及 `layers[]`，每層含 `id`、`dataUrl`、`sourceName`、`sourceUrl`、`licenseId`、`licenseUrl`、`sourceUpdatedAt`（未知則為 null 並明示）及可用性。無有效發行回 503。底圖單段 Range 請求回 206 及正確 Content-Range，無效範圍回 416。
- 必過項目為前端建置、型別與測試、底圖瀏覽及歸屬、HTTP 200／206／416／503、Actions 與 Cloudflare 同 commit 的成功證據。規格覆蓋門檻為每個情境至少一個測試或附紀錄的操作證據。
- 上線先以 GitHub push 驗證，回復時以 Git 提交回復既有設定或指標，保留先前的發行物件。

## Risks / Trade-offs

- 部署環境對 Range、CORS 與快取的處理可能不同 → 用 R2 實際回應驗證 206 與 Content-Range。
- 底圖裁切體積及目標縮放層級目前未量測 → 記錄裁切後檔案大小、範圍邊界與首屏請求，再由效能 change 驗證預算。

## Context

先建立台北市地圖、共用圖層清單和發布入口，供主題圖層各自接上資料。

## Goals / Non-Goals

**Goals:** 可操作的底圖、免費基礎設施、可追蹤的 Git 上線與固定圖層契約。允許前端骨架（`src/`、Vite／TS／依賴設定）、Worker、Cloudflare 綁定、資料腳本、測試與 `.github/workflows/`。

**Non-Goals:** 天災、實價等主題圖層、帳號、日照、付費運算與執行時空間聚合。禁止修改 `docs/research/`、`LICENSE`、其他專案及私人資料。

## Decisions

### 台北底圖裁切

使用資料調查所列 Protomaps 的 PMTiles，確認資料與樣式的散布權利後裁切台北，保留 ODbL 義務、OpenStreetMap 歸屬與 BSD-3 樣式標示。以版本化 R2 物件及 Worker Range 回應服務，避免第三方底圖端點變動。若無免費散布權利，驗證可免費重用的 OSM 裁切來源。若兩者均不可用，測試用合成底圖，公開版保留地圖框架並明示底圖未提供。

### 發行指標與物件

**Supersedes**: scaffold-and-cicd / 發行指標與物件，改由 Git 版控選定正式版本。

Worker 只從部署提交內的根目錄 `release.json` 讀取 `releaseId`，據此選擇 R2 `releases/<id>/manifest.json` 與同目錄的固定物件。無有效參照時以未發布狀態啟動。發行物件不可覆寫，manifest 與圖層 URL 均含版本。保留目前與至少一個可回復的已驗證版本，依免費預算清理無參照暫存。換版中收到舊版本的資料請求時回 404，前端重讀清單以免混用。回復以 Git revert 送回同一發布閘門，保留原不可變物件供舊參照使用。

### 免費方案預算

只用 Workers Free。R2 僅可使用私有 Standard bucket 且必須能證明零支出。按整個帳戶計入儲存、Class A／B 操作、上傳驗證、候選與保留版本。資料服務每次公開 Worker 請求最多讀一個 R2 物件，透過 Workers Free 請求上限估算月上界，合計同帳戶所有其他流量及工作流讀寫預算，禁止公開 bucket 或繞過 Worker 的讀取入口。發布前留存官方條款、日期、操作上界與安全餘裕，採保守固定的工作流用量上限，遇配額異常即停寫。若無法把帳戶上界約束在免費額度或需付費，停用 R2 發布及圖資服務，保留地圖框架、健康端點和可讀狀態。不得自動升級。

### GitHub 發布閘門

Cloudflare 正式 Git 整合只追蹤 `main`。在 `main` 啟用分支保護，指定 GitHub Actions 的建置、型別、測試及發布檢查為必過。停用強制推送和繞過。CI 先在候選分支的提交上出具檢查。資料工作流在同一次 run 內產出並驗證圖資、將核可檔案用 GitHub Secrets 的限權 R2 API Token 上傳，核對大小與 SHA-256，再建立僅更新 `release.json` 的候選提交。以 GitHub App 短效安裝權杖推到非正式候選分支觸發 CI。工作流確認候選 SHA 的必過檢查皆成功、`main` 基點未變，再 fast-forward 推同一 SHA 至 `main`。任何檢查失敗、配額不足、上傳缺件或 `main` 已前進，就停止推送。無更新只記錄結果。初始合成圖資驗收沿用同一工作流。

### 公開資料輸出閘門

原始下載僅放 `data/raw/<source>/<version>/`。地理編碼快取、未發布產物和暫存僅放 `data/cache/<pipeline>/<run>/`。公開候選先寫在 `data/cache/<pipeline>/<run>/publish/`，依固定檔名和格式白名單解析實際路徑及封裝內容，拒絕路徑逃逸、符號連結、未知容器及壓縮／解包超過預算的檔案。CI 核對單檔及總大小、授權證據、欄位白名單與黑名單，拒絕憑證、非核可原始地址、來源列識別碼及原始列。只有通過檢查的候選可上傳 `releases/<id>/`；Git 只收小型參照、合成 fixtures 及潔淨報告。公開 Actions artifact 僅可包含去識別的統計及驗證報告，排除原始、受限、快取及未驗證產物。日誌只輸出遮罩過的錯誤代碼及統計，不輸出授權標頭、請求列、地址、憑證或帶金鑰的 URL。

## Implementation Contract

- `GET /api/health` 回 JSON。 `GET /api/layers` 回發行 manifest，無有效或無法讀取的發行時回 503。圖資路由只串流該發行下的公開物件，單段 PMTiles Range 回 206 及正確 Content-Range，無效範圍回 416。
- Manifest 根物件必填 `schemaVersion`（初版為 1）、`releaseId` 與 `layers[]`。每個圖層／服務類別必填穩定且唯一的 `id`、`dataUrl`（同版公開路徑、核可外部服務 URL 或 null）、`status`、`reason`（穩定代碼與繁中說明，正常可為 null）、`usageNotice`（非空繁中用途與限制）、`coverage`（`area`、`includedCategories[]`、`excludedCategories[]`、`notes`）、`importedAt`（ISO 8601 或未匯入為 null）、`serviceType`（`pmtiles`、`static`、`wms`、`official-link` 或 `none`）與 `sources[]`。
- `status` 只接受 `available`（已驗證主要服務）、`degraded`（已驗證的替代服務或已知缺口）、`unavailable`（確定停用）、`unknown`（證據未確認）。後三者須填 `reason`。每筆來源必填 `sourceName`、`sourceUrl`、`licenseId`、`licenseUrl`、`sourceUpdatedAt` 與 `sourceVersion`。未查到的來源資料填 null 並明示未知，授權未確認的圖資不得發布；真正無來源時 `sources` 可為空陣列並顯示原因。來源更新日期與匯入時間分別呈現。主題規格沿用這個 schema，專屬資料放其公開檔 payload。
- 必過項目含建置、型別、測試、來源歸屬、HTTP 200／206／416／503、manifest 正反例、發布保護拒絕測試與同 SHA 的 Actions／Cloudflare 證據。每個情境至少一個測試或具紀錄的操作證據。

## Risks / Trade-offs

- 免費額度或條款可能調整 → 上線前重核官方條款並留存日期，配額無法證明時維持停用。
- R2 實際 Range／快取行為可能異於測試 → 用發布版本核對 206、Content-Range 與拒絕切換時的行為。

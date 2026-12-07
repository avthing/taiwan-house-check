## Context

台北市地圖、共用圖層清單與發布入口是主題圖層的基礎。2026-12-07 決策採 Workers Free 靜態資產與 GitHub Actions 部署。台北 z15 底圖實測 26,489,634 bytes，超過單檔門檻 26,214,400 bytes。

## Goals / Non-Goals

**Goals:** 可操作的底圖、免費基礎設施、可追蹤的 Git 上線與固定圖層契約。實作範圍含前端骨架、Worker 路由與靜態資產設定、資料腳本、測試及 `.github/workflows/`。

**Non-Goals:** 天災、實價等主題圖層、帳號、日照、付費服務、付款方式及執行時空間聚合。實作不得修改 `docs/research/`、`LICENSE`、其他專案及私人資料。

## Decisions

### 台北底圖裁切與 Range

使用研究所列 Protomaps 的 PMTiles，確認資料與樣式的散布權利後裁切台北，保留 ODbL 義務、OpenStreetMap 歸屬與 BSD-3 樣式標示。若無免費散布權利，驗證可免費重用的 OSM 裁切來源。兩者均不可用時，以合成底圖驗收，公開版保留地圖框架並明示底圖未提供。

z15 PMTiles 按位元組接近等分為兩片，每片嚴格小於 25 MiB（26,214,400 bytes）。以實測原檔等分估算每片約 12.6 MiB，建置須查核實際大小。分片 manifest 記錄邏輯檔名、總長，以及每片的版本化檔名、順序、位元組起始 offset、length 和 SHA-256。驗證兩片排列連續、無缺口或重疊，長度合計等於總長，重組後與裁切原檔一致。

Wrangler 的 `[assets]` 指向已驗證的發布目錄並提供資產綁定。僅邏輯 PMTiles 路徑以 `run_worker_first` 交由 Worker 處理 Range，一般靜態請求走資產直接回應。Worker 依 manifest 將單段邏輯範圍對應到分片，以分片內位置讀取並依序串流跨片資料。有效範圍回 `206`、`Content-Range: bytes <start>-<end>/<total>`、`Accept-Ranges: bytes` 及正確 `Content-Length`。無效或無法滿足的範圍回 `416` 及 `Content-Range: bytes */<total>`。CORS 允許用戶端傳送 Range 並曝光讀取所需的標頭。版本化資產和有效 Range 回應使用 含 `immutable` 的 `Cache-Control`，錯誤回應不採不可變快取。

### 發行指標與靜態資產

**Supersedes**: scaffold-and-cicd / 原發行指標與物件及台北底圖裁切決策。保留 Git 版控的正式版本選擇，改由同一部署的版本化靜態資產提供圖資，底圖由 Worker 依兩片的 manifest 處理邏輯 Range。

從部署提交內根目錄的 `release.json` 取得 `releaseId`，以 `/data/<releaseId>/` 下的靜態資產提供同版 manifest、圖層與底圖分片。資產 URL 必須含版本，內容變更須使用新版本路徑。無有效參照時維持未發布狀態。舊版本的邏輯 PMTiles 路徑回 404，前端重讀清單，避免混用新舊版。Git 追蹤版本指標、已核可來源版本、建置參數及雜湊，使 Actions 能重建並核對該次發布。以 `git revert` 還原 Git 參照，再用同一驗證與部署流程重建舊版。

### 免費方案預算

**Supersedes**: scaffold-and-cicd / 原物件儲存配額預算，改以 Workers Free 請求、CPU 及靜態資產限制查核。沿用 `worker/free-quota.ts` 在證據不足、過期、需要付款方式或超額時停止發布及動態圖資的閘門，移除舊的儲存與操作配額判斷。

Workers Free 的公開上限為每帳戶每天 100,000 次 Worker 請求，每請求 CPU 上限 10 ms。一般靜態資產直接回應免費且不計入 Worker 請求次數。PMTiles Range 每次進入 Worker 計一次，跨片仍是一次外部 Worker 請求，且同一帳戶的其他 Worker 呼叫也占每日額度。發布前留存免費資格、帳戶用量與安全餘裕的證據，量測單片與跨片的 CPU、讀取放大及每次瀏覽的請求量。證據缺失或超出免費預算時停止發布，動態圖資在 Worker 仍可執行時回可讀降級狀態。平台請求用盡時 Worker 路徑回 `429`，前端停止重試該底圖並顯示暫時不可用，直接提供的地圖框架與其他靜態資產可繼續載入。維持免費方案且不綁付款方式。

靜態資產的公開限制為單檔 25 MiB、每個 Worker 版本最多 20,000 檔。專案 CI 對全部建置靜態資產採嚴格小於 25 MiB（26,214,400 bytes），超大的主題圖資拆成版本化分檔或 PMTiles 分片，資產目錄的總檔數包含前端與圖資。量測實際發布大小及檔數，超限就停止部署。

### GitHub Actions 發布與回滾

**Supersedes**: scaffold-and-cicd / 原 GitHub 發布閘門。GitHub Actions 對 PR 只驗證，`main` 的完整驗證通過後才建置並部署。移除早期的提交比對閘門，Git 內的 `release.json` 仍是唯一正式版本來源。

工作流先執行 `npm ci`、`npm run typecheck`、`npm test`、公開資料輸出閘門與圖資分片大小／檔數檢查。通過後建置站台，並對最終整包資產再次檢查同一大小及檔數限制。部署是 Actions 內的最後一步，只有 `main` 驗證全綠才用 GitHub Secrets 內的 `CLOUDFLARE_API_TOKEN` 和 `CLOUDFLARE_ACCOUNT_ID` 執行 `wrangler deploy`。Secrets 由 Barry 自行建立，任務與日誌不得要求、貼出或輸出權杖。不得在本機或手動部署。

排程在 Actions 產生並驗證資料。任何新發布都先把版本指標與重建參照記入 Git，使部署只使用 `main` 上已驗證的 `release.json`。新增版本或回滾一律經相同的驗證、建置與部署流程。排程缺件、驗證失敗、額度不足或資料無變更時保留當前發布。公開儲存庫的標準 GitHub Actions 執行器免費，儲存庫 60 天無活動時排程會自動停用，維運時須檢查排程是否仍啟用。先驗證排程及自動化的 Git 更新流程，最後才啟用 `main` 分支保護與必過檢查。

### 公開資料輸出閘門

原始下載僅放 `data/raw/<source>/<version>/`。地理編碼快取、未發布產物和暫存僅放 `data/cache/<pipeline>/<run>/`。公開成品先寫在 `data/cache/<pipeline>/<run>/publish/`，依固定檔名和格式白名單解析實際路徑及封裝內容，拒絕路徑逃逸、符號連結、未知容器及壓縮／解包超過預算的檔案。CI 核對單檔及總大小、授權證據、欄位白名單與黑名單，拒絕憑證、非核可原始地址、來源列識別碼及原始列。只有通過檢查的成品可打包為同版靜態資產。Git 只收小型參照、合成 fixtures 及潔淨報告。公開 Actions artifact 僅可包含去識別的統計及驗證報告，排除原始、受限、快取及未驗證產物。日誌只輸出遮罩過的錯誤代碼及統計，不輸出授權標頭、請求列、地址、憑證或帶金鑰的 URL。

## Implementation Contract

- `GET /api/health` 回 JSON。`GET /api/layers` 回發行 manifest，無有效或無法讀取的發行時回 503。同版邏輯 PMTiles 路徑支援單片與跨片 Range，頭尾位元組及回應標頭須與原檔相符。
- Manifest 根物件必填 `schemaVersion`（初版為 1）、`releaseId` 與 `layers[]`。每個圖層／服務類別必填穩定且唯一的 `id`、`dataUrl`（同版公開路徑、核可外部服務 URL 或 null）、`status`、`reason`（穩定代碼與繁中說明，正常可為 null）、`usageNotice`（非空繁中用途與限制）、`coverage`（`area`、`includedCategories[]`、`excludedCategories[]`、`notes`）、`importedAt`（ISO 8601 或未匯入為 null）、`serviceType`（`pmtiles`、`static`、`wms`、`official-link` 或 `none`）與 `sources[]`。
- `status` 只接受 `available`（已驗證主要服務）、`degraded`（已驗證的替代服務或已知缺口）、`unavailable`（確定停用）、`unknown`（證據未確認）。後三者須填 `reason`。每筆來源必填 `sourceName`、`sourceUrl`、`licenseId`、`licenseUrl`、`sourceUpdatedAt` 與 `sourceVersion`。未查到的來源資料填 null 並明示未知，授權未確認的圖資不得發布。真正無來源時 `sources` 可為空陣列並顯示原因。來源更新日期與匯入時間分別呈現。主題規格沿用 schema，專屬資料放其公開檔 payload。
- 每個情境至少留存一個測試或可重跑的操作證據。驗收含靜態 200、單片和跨片 206、版本不符 404、範圍無效 416、額度降級、manifest 503、PR 與失敗 run 未部署、成功 run 的公開版本及 Git 回滾。

## Risks / Trade-offs

- 免費額度或條款可能調整，上線前須重核官方條款並留存日期，額度無法證明時維持停用。
- 靜態資產來源可能須搬運整片才能回小段，須量測公開版的讀取放大及 CPU。跨片 Range 須核對位元組和回應標頭。

## 2026-12-07 本機優先備註（ingest）

Barry 決定先在本機跑通再上線（「先本地開發 跑通再說吧 不要一直想著上限」）。任務 3.3（免費額度驗證）、2.4 至 2.6（部署與 GitHub Secrets）、3.4（分支保護）因此**延後而非取消**，重啟條件：本機 UX 驗收通過（見 `local-multilayer-prototype` 4.2），且 Barry 提供 `CLOUDFLARE_API_TOKEN` 與 `CLOUDFLARE_ACCOUNT_ID` 至 GitHub Secrets。仍適用「Cloudflare 一律走 GitHub 觸發部署、禁止手動部署」。本機版的 Worker、manifest、PMTiles Range 與公開輸出閘門已由 `local-multilayer-prototype` 實作並驗證。逐棟與 POI 資料量增加後，3.3 須重新量測檔數與大小。

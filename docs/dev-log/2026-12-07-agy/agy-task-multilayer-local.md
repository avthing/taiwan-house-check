# 任務書（第二批）：本機多層疊圖（斷層、液化、淹水、實價區級）

專案：`C:\Users\s8130\Documents\code\taiwan-house-check`。你是被派出的開發者，派工者是 Claude（terminal id：`t7j`）。
第一批的成果（Worker 邏輯 PMTiles Range、本機 release、真實底圖）已驗收通過，本批在它之上做。

## 1. 背景與目標

Barry 要在**本機**看到「多層疊圖」：台北底圖上可勾選疊加下列四層，面板仿 NCDR 災害潛勢地圖（每層一個勾選框、「說明」按鈕、圖例；淹水有情境下拉）。本批只求本機跑通、看得到、能操作，**不處理上線、CI、額度與各種上限，也不要為這些加任何機制**。

| 層 | 來源與做法 |
| --- | --- |
| 活動斷層、斷層地質敏感區、土壤液化潛勢 | 經濟部地調所 WMS（OGDL-1.0），以 raster 疊圖，經本專案 Worker 代理 |
| 淹水潛勢 | 臺北市降雨積水模擬圖（data.gov.tw 資料集 121550，KML，OGDL-1.0），轉成靜態檔，依降雨情境切換 |
| 實價登錄區級均價 | 內政部實價登錄批次開放下載（plvr.land.moi.gov.tw/DownloadOpenData）的台北市資料，離線算各行政區住宅均價，以區界著色 |

## 2. 必讀

- `~/.claude/skills/barstack/SKILL.md`（已讀過可略）、`bar-style-ui` skill（介面與資料呈現偏好）
- `docs/research/data-sources.md`（各來源的已知事實與限制，唯讀）
- `docs/spectra/changes/risk-layers/` 與 `docs/spectra/changes/price-layer/` 的 `design.md`、`specs/*/spec.md`、`tasks.md`：只取**功能面**需求與用語。這兩個 change 裡關於送件申請、TGOS、官方抽樣一致率、CI、免費額度與大小上限的要求**本批一律不做**
- 第一批已改好的 `worker/`、`src/TaipeiMap.tsx`、`scripts/assemble-release-assets.ts`、`worker/manifest.ts`（共用 manifest schema，新圖層一律登記在 `layers[]`）

原則：最簡解優先、外科手術式改動、遵循既有風格；文件、UI 文案、註解一律繁體中文。

## 3. 範圍與順序

依序完成，每層完成後 `hc send t7j "<一句話進度>"`（這是允許的進度回報），再做下一層。某層來源真的取不到時，記錄原因並跳到下一層，不要卡死。

### 3.1 圖層面板與 manifest 串接（先做骨架）
- 前端新增圖層面板：群組「淹水潛勢」「斷層與土壤液化」「實價登錄」，各圖層有勾選框、「說明」按鈕（展開來源名稱、授權、來源更新日期、用途限制、覆蓋範圍）、圖例。可摺疊群組，圖層可獨立勾選、可同時疊加，另有簡單的透明度控制。
- 面板內容由 `GET /api/layers` 的 manifest 驅動：新圖層登記在 `layers[]`（沿用既有 schema 欄位：`id`、`status`、`reason`、`usageNotice`、`coverage`、`serviceType`、`sources[]`…）。manifest 中狀態為 `unavailable`／`unknown` 的圖層面板要顯示原因並禁用勾選。
- 液化的說明必須含「不可用於個案設計」，淹水必須含「僅供防救災，不可作土地使用管制判定」，這兩句是 `usageNotice` 的內容。

### 3.2 斷層與土壤液化（WMS 疊圖）
- 服務：`https://geomap.gsmma.gov.tw/mapguide/mapagent/mapagent.fcgi?SERVICE=WMS&VERSION=1.3.0&REQUEST=GetCapabilities`。先讀 GetCapabilities，從中選出「1/25,000 臺灣活動斷層分布圖」、「活動斷層地質敏感區」、「初級土壤液化潛勢」三個圖層，記錄實際圖層名稱與版本。
- 該服務**沒有 CORS 標頭**，所以由 Worker 新增同源代理路由（例如 `/api/wms/gsmma`）轉發 GetMap。MapLibre 以 raster source（`{bbox-epsg-3857}`，EPSG:3857）載入。
- **安全要求（必測）**：代理只能轉發到上述固定主機；只允許白名單內的圖層名稱與固定的 GetMap 參數集（SERVICE、VERSION、REQUEST、LAYERS、STYLES、CRS、BBOX、WIDTH、HEIGHT、FORMAT、TRANSPARENT）；拒絕其他主機、其他圖層、其他 REQUEST（回 400／403）；不轉發請求端的 Cookie 與授權標頭。
- 圖例：液化高／中／低依 `bar-style-ui` 與規格建議用紅／黃／綠；斷層為紅色虛線。若 WMS 提供 GetLegendGraphic 可直接用，否則自繪圖例。

### 3.3 淹水潛勢（KML → 靜態資料）
- 從 data.gov.tw 資料集 121550 取得官方 KML 下載連結並下載到 `data/raw/flood/<version>/`（已被 Git 忽略）。記錄資料集頁面網址、下載日期、檔案 SHA-256、授權（OGDL-1.0）。
- 寫轉換腳本（`scripts/`）：KML → GeoJSON（WGS84），**依降雨情境各一檔**（來源有 78.8／100／130 mm/h 等情境，以來源實際為準），保留原始深度級別與單位，不自行改寫級別；來源不顯示 15 cm 以下的範圍須在說明註明。產物放 `dist/data/<releaseId>/` 由既有 release 組裝流程帶入（擴充 `prepare:local-release`）。
- 前端：情境下拉選單（仿截圖）、依深度級別著色並附圖例；切換情境只換資料不重載頁面。
- 若 KML 檔很大導致瀏覽器卡頓，才做必要的簡化或分區載入，且在報告註明；不需要做大小上限檢查。

### 3.4 實價登錄區級均價
- 從內政部實價登錄批次開放下載取得台北市成屋買賣資料（CSV，近期一期即可），放 `data/raw/price/<source>/<version>/`（已被 Git 忽略，**原始檔與含地址的資料不得進入 `dist/` 與 Git**）。記錄下載頁網址、日期、檔案 SHA-256。若頁面需要登入、簽約或驗證碼才能下載，**不要繞過**，改用腳本內建的合成資料 fixtures 完成開發，並在報告註明「待 Barry 取得合法樣本」。
- 離線腳本：只計入「住宅用」交易（排除純車位、土地、商辦等），單價以「元／坪」呈現（來源為元／平方公尺，1 坪 ≈ 3.305785 平方公尺），排除單價缺失與明顯異常值（在腳本內寫明規則）。依行政區輸出：區名、樣本數、均價、期間。**只輸出彙總**，不得含地址、門牌、交易編號等任何列級資料。
- 區界：使用政府公開的台北市行政區界（優先台北市資料大平臺／data.gov.tw 的行政區界，或由鄰界圖 SHP（data.gov.tw 121424，TWD97）dissolve 成 12 區）。需要座標轉換時可新增 devDependency（如 `proj4`、`shapefile`），在報告寫明理由與版本。
- 前端：實價層以 choropleth 依區均價分級著色（建議 5 級，圖例標單位「萬元／坪」與期間、樣本數），滑過或點擊顯示區名、均價、樣本數。`usageNotice` 註明資料來源為內政部實價登錄、彙總為區級、僅供參考。

## 4. 允許與禁止修改

**允許：** `src/`、`index.html`、`worker/`、`scripts/`、`tests/`（含 fixtures）、`wrangler.jsonc`、`package.json`、`package-lock.json`、`vite.config.ts`、`tsconfig.json`、`release.json`、`README.md`（只更新啟動與圖層說明）、`data/raw/`、`data/cache/`（均被 Git 忽略）。

**禁止：** `docs/`（任何檔案，含 `docs/spectra/` 與 `docs/research/`，連 `tasks.md` 也**不要勾選**，由派工者統一處理）、`LICENSE`、`DISCLAIMER.md`、`CLAUDE.md`、`.claude/`、`.spectra/`、`.spectra.yaml`、`.github/`（本批不動 CI）、專案以外任何目錄、`.env.local`（不得讀取、輸出或修改）。

## 5. 硬性禁令

1. 不得自行啟動其他 agent，也不得找同 space 的其他 agent 或終端機。
2. 不得對 `t7j` 以外的終端機執行 `hc send`、`hc keys`、`hc interrupt`。
3. 做完只做兩件事：寫報告檔，然後 `hc send t7j "<一句話結果>"`。卡住時也用它回報並停下。
4. 禁止 `git commit`、`git push`、`git add`、建立或切換分支。
5. 禁止手動部署 Cloudflare（`wrangler deploy`、`wrangler pages deploy`、`wrangler login`、Dashboard、MCP 一律不得）。`wrangler dev --local` 可用。
6. 憑證零貼上：不得要求、輸出或寫入任何金鑰與權杖。本批的所有資料來源皆為免金鑰公開服務。
7. **資料來源限制**：只用上述政府公開來源與 OSM。**不得使用 realping.tw 或任何民間／第三方資料 API，不得爬取任何網站**（政府開放資料的正常下載不算爬取）。不得繞過驗證碼、登入或任何存取限制。
8. 新增依賴前先確認既有依賴做不到，並在報告寫明理由；版本沿用專案的精確版本寫法。
9. 網路下載只限本任務列出的政府來源，且只落地到被 Git 忽略的 `data/raw/` 與 `data/cache/`。

## 6. 可執行的驗收標準

「程式已寫好」不算完成，每項都貼實際指令與輸出摘要。

- 全域：`npm run typecheck`、`npm test`、`npm run build` 全部通過，且新增測試涵蓋下列各項。
- **代理安全測試**：非白名單圖層、非白名單參數、其他主機目標皆被拒絕；合法請求的轉發目標主機固定。
- **WMS 實測**：本機 Worker 起來後，以 curl 對代理路由請求台北範圍的一張 GetMap，輸出 `Content-Type: image/png` 與回應大小；斷層與液化各一次。
- **淹水轉換測試**：以小型 KML fixture 驗證情境分檔、深度級別與單位保留。並貼出對真實 KML 的轉換結果（情境清單、各情境要素數）。
- **實價彙總測試**：用合成 fixture 驗證住宅篩選、元／平方公尺轉元／坪、異常值排除、每區樣本數與均價；驗證輸出 JSON 不含任何列級欄位。
- **公開輸出檢查**：`npm run check:public-output` 對組裝後的 `dist/data/<releaseId>` 通過（證明沒有原始檔或地址外洩）。
- **瀏覽器實測（agent-browser）**：依序啟動 `npm run build`、`npm run prepare:local-release`、`npm run dev:worker`、`npm run dev`，開 `http://127.0.0.1:5173/`，截圖存到
  `C:\Users\s8130\AppData\Local\Temp\claude\s\299385721659\scratchpad\agy-shots\`：
  1. 面板初始狀態；2. 只開斷層；3. 只開液化；4. 淹水（至少兩個情境各一張）；5. 實價區級；6. **全部圖層同時開啟的疊圖**；7. 面板「說明」展開一張。
  每張截圖用一句話描述你實際看到的內容（不得只貼檔名）。
- 若某層因來源取得失敗而用合成資料或停用，必須在報告明確標示，不得假裝完成。

## 7. 報告

寫到：`C:\Users\s8130\AppData\Local\Temp\claude\s\299385721659\scratchpad\agy-report-multilayer-local.md`

內容：
1. 四層與面板各自：狀態（真實資料／合成資料／未完成）、改動檔案、驗收指令與輸出摘要。
2. 每個資料來源的實際網址、下載日期、SHA-256、授權與更新日期。
3. 本機啟動步驟（從零開始到看到疊圖）。
4. `git status --short` 完整輸出。
5. 偏離任務書之處與需要 Barry 決定的事項。
6. 對照 `risk-layers`、`price-layer` 兩個 change 的 tasks.md，逐項列出「本批功能面已涵蓋／僅部分涵蓋／完全未涵蓋」，供派工者決定如何勾選。
7. 最後固定一行：`第 N 輪通過；返工原因屬 規格不清／實作偏離／驗收誤判／其他`（未通過則寫「第 N 輪未通過；原因：…」）。

寫完報告後，只執行 `hc send t7j "agy 第二批完成：<一句話結果>，報告在上述路徑"`，然後停下。

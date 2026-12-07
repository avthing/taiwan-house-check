# scaffold-and-cicd 第一批實作報告（含方向調整：本機真實底圖跑通）

- 專案：`C:\Users\s8130\Documents\code\taiwan-house-check`
- 執行說明：已依任務書完成 2.1、2.3、3.1、3.2，並依 `t7j` 指示取消 3.3（已還原 `worker/free-quota.ts` 與 `tests/fixtures/free-quota.ts`，不碰額度／付款／429 降級），改以**本機雙服務跑通台北真實底圖**作為 3.2 核心目標並完成實測與截圖。
- 本機瀏覽器實測截圖：`C:\Users\s8130\AppData\Local\Temp\claude\s\299385721659\scratchpad\taipei-basemap-local.png`

---

## 1. 各項任務狀態與驗收摘要

### 2.1 GitHub Actions 必過驗證工作流
- **狀態**：完成（`tasks.md` 已勾選 `[x]`）
- **新增／修改檔案**：
  - `.github/workflows/ci.yml`（新增）
  - `scripts/check-assets.ts`（新增）
  - `tests/ci-workflow.test.ts`（新增）
  - `package.json`、`tsconfig.json`
- **實作重點**：
  - 觸發條件：`pull_request` 與 `push` 到 `main`。
  - `validate` job 依序執行：`npm ci` → `npm run typecheck` → `npm test` → `npm run check:public-output` → `npm run build` → `npm run check:assets`。
  - `deploy` job 保留條件骨架：`needs: validate` 且 `if: github.event_name == 'push' && github.ref == 'refs/heads/main'`，PR 與驗證失敗不會進入部署；不執行實際部署，僅以 `${{ secrets.CLOUDFLARE_API_TOKEN }}` 與 `${{ secrets.CLOUDFLARE_ACCOUNT_ID }}` 參照 Secrets。
- **驗收指令與輸出摘要**：
  - `python -c "import yaml, ..."`：
    ```json
    {"name": "CI Validation and Release Gate", "on": ["pull_request", "push"], "jobs": ["validate", "deploy"]}
    ```
  - `tests/ci-workflow.test.ts`：4/4 通過。

### 2.3 公開資料輸出閘門
- **狀態**：完成（`tasks.md` 已勾選 `[x]`）
- **新增／修改檔案**：
  - `scripts/public-output-gate.ts`（新增）
  - `tests/public-output-gate.test.ts`（新增）
  - `package.json`（新增 `check:public-output`）
- **實作重點**：
  - 拒收原始下載路徑（`data/raw/`）、路徑逃逸（`..`）、符號連結、非白名單副檔名、未知封裝容器（ZIP／7z／RAR／TAR／BZIP2／XZ／GZIP）、超大單檔與高壓縮比解包炸彈、禁用欄位（憑證、門牌地址、來源列識別碼、原始列）、敏感值與缺授權（`licenseId`／`licenseUrl`／`manifest.json`）。
  - `buildPublicArtifactList` 只保留潔淨報告檔（`*-report.json`），排除 `data/raw/`、`data/cache/` 與未核可檔案。
  - `sanitizeLogText` 與 `formatSanitizedGateLog` 遮罩門牌地址、Authorization／Bearer／JWT／API Key 與帶金鑰／帳密 URL。
- **驗收指令與輸出摘要**：
  - `tests/public-output-gate.test.ts`：13/13 通過。
  - `npm run check:public-output`（對本機組裝完成的 `dist/data/taipei-20261206`）：
    ```json
    {"ok":true,"checkedFiles":4,"approvedFileCount":4,"totalBytes":26491872,"violationCodes":[],"violations":[]}
    ```

### 3.1 靜態資產組裝與兩片 z15 分片清單（含 SHA-256）
- **狀態**：完成（`tasks.md` 已勾選 `[x]`）
- **新增／修改檔案**：
  - `worker/shard-manifest.ts`（新增）
  - `scripts/assemble-release-assets.ts`（新增）
  - `scripts/check-assets.ts`（整合分片清單與實體分片雜湊查核）
  - `tests/release-assets.test.ts`（新增）
- **驗收指令與輸出摘要**：
  - `tests/release-assets.test.ts`：6/6 通過（含合成資料分片重組雜湊、單檔 26,214,400 / 26,214,399 邊界、總檔數 20,001 / 20,000 邊界、竄改分片雜湊不符拒收、缺口／重疊／順序錯亂清單拒收）。
  - 本機真實底圖原檔 `data/cache/scaffold-and-cicd-1.2/taipei-20261206-z15.pmtiles`（26,489,634 bytes）實測分片（輸出至已忽略路徑 `data/cache/scaffold-and-cicd-3.1/` 與 `dist/data/taipei-20261206/`）：
    - `part00`：`13,244,817` bytes（offset `0`，SHA-256：`a59da1b35ebed4ed169cb1f9da1fc7d8dbab6077b6e067c61a477f2000555bc4`）
    - `part01`：`13,244,817` bytes（offset `13,244,817`，SHA-256：`a4cdb5fe2a9fa3530283ff7fc9f70c8bd499cd748445a2f5e246d9ae727bbe3e`）
    - 原檔 SHA-256：`afc02c4eeb79380e6f24f43e9be7f1ce23f5c414b5f88d78b8ba85e094eb06a0`
    - 重組後 SHA-256：`afc02c4eeb79380e6f24f43e9be7f1ce23f5c414b5f88d78b8ba85e094eb06a0`（完全一致）

### 3.2 取代 R2 為 Workers 靜態資產與邏輯 PMTiles Range（含本機真實底圖跑通）
- **狀態**：完成（`tasks.md` 已勾選 `[x]`）
- **新增／修改／刪除檔案**：
  - `wrangler.jsonc`：移除 `r2_buckets`，改用 `assets`（`directory: "./dist"`、`binding: "ASSETS"`、`run_worker_first: ["/api/*", "/data/*/*.pmtiles"]`）。
  - `worker/pmtiles-range.ts`（新增）：實作邏輯 PMTiles 單片與跨片 Range 串流（於 workerd 環境使用 `FixedLengthStream` 保持零緩衝串流並輸出正確 `Content-Length`）、`206`/`416`/`404`、CORS 與 `immutable`/`no-store` 快取。
  - `worker/index.ts`：移除 R2 綁定與 `/api/releases/*`，改由 `env.ASSETS` 提供 `/api/layers` 與 `/data/:releaseId/:filename`；未設定 `FREE_QUOTA_EVIDENCE` 時直接放行，方便本機零設定開發。
  - `worker/manifest.ts`：同版公開路徑前綴由 `/api/releases/<id>/` 更新為 `/data/<id>/`。
  - `worker/objects.ts`、`tests/objects.test.ts`（刪除）。
  - `tests/pmtiles-range.test.ts`（新增）：使用真實 Miniflare `[assets]` + `run_worker_first` 驗證一般靜態檔 200 直出不經 Worker、同片／跨片 Range 206、HEAD／OPTIONS、無效範圍 416、舊版 404、CORS 與 `immutable`／`no-store`。
  - `tests/worker.test.ts`、`tests/manifest.test.ts`、`tests/fixtures/manifest.ts`、`tests/free-quota.test.ts`（僅將 HTTP 測試從 `RELEASES` 切換為 `ASSETS` 與 `/data/` 路徑）。
  - 本機跑通相關改動（詳見第 2 節）：`release.json`、`vite.config.ts`、`src/TaipeiMap.tsx`、`tests/TaipeiMap.test.tsx`、`scripts/assemble-release-assets.ts`、`package.json`、`README.md`。
- **驗收指令與輸出摘要**：
  - `npm run typecheck`：退出碼 `0`
  - `npm test`：8 個測試檔、95 個測試全部通過
  - `npm run build`：退出碼 `0`
  - 本機雙服務實測（`wrangler dev --local` 於 `127.0.0.1:8787` + `vite` 於 `127.0.0.1:5173`）：
    - `GET /api/health` → `200`（兩端點皆通）
    - `GET /api/layers` → `200`（回傳 `releaseId: "taipei-20261206"` 與 `dataUrl: "/data/taipei-20261206/taipei.pmtiles"`）
    - 同片 Range `bytes=0-126` → `206`，`Content-Range: bytes 0-126/26489634`，`Content-Length: 127`，位元組與真實原檔完全一致（開頭 `PMTiles`）
    - 跨片 Range `bytes=13244810-13244825`（橫跨 `13,244,817` 分界）→ `206`，`Content-Range: bytes 13244810-13244825/26489634`，`Content-Length: 16`，位元組與真實原檔完全一致
    - 無效 Range `bytes=99999999-` → `416`，`Content-Range: bytes */26489634`
    - 舊版路徑 `/data/taipei-old/taipei.pmtiles` → `404`
  - 瀏覽器實測（`agent-browser` 開啟 `http://127.0.0.1:5173/`）：
    - 狀態列顯示「已載入台北市底圖。」
    - 地圖畫布成功繪出台北市真實向量底圖（道路、河川、綠地與繁體中文地名）並保留 OSM／Protomaps／ESA WorldCover 歸屬。
    - Worker 日誌確認前端透過 `GET /data/taipei-20261206/taipei.pmtiles` 連續收到 `206 Partial Content`。
    - 截圖已存至：`C:\Users\s8130\AppData\Local\Temp\claude\s\299385721659\scratchpad\taipei-basemap-local.png`。

### 3.3 補正免費額度閘門
- **狀態**：已依 `t7j` 方向調整**取消不做**（`tasks.md` 維持 `[ ]` 未勾選）。
- `worker/free-quota.ts` 與 `tests/fixtures/free-quota.ts` 已還原未變更，未新增額度或 429 降級機制。

---

## 2. 本機啟動步驟與為本機跑通所做改動

### 本機啟動步驟
目前 `dist/data/taipei-20261206/` 已預先建置就緒；若重新執行過 `npm run build`（會清空 `dist/`），再補跑第 2 步即可：

1. 建置前端至 `dist/`：
   ```sh
   npm run build
   ```
2. 產生本機 release 分片與清單至 `dist/data/taipei-20261206/`（從已忽略快取 `data/cache/scaffold-and-cicd-1.2/taipei-20261206-z15.pmtiles` 切出兩片）：
   ```sh
   npm run prepare:local-release
   ```
3. 在兩個終端機分別啟動本機 Worker 與 Vite 開發伺服器：
   ```sh
   npm run dev:worker   # http://127.0.0.1:8787
   npm run dev          # http://127.0.0.1:5173
   ```
4. 瀏覽器開啟 `http://127.0.0.1:5173/` 即可瀏覽由 Worker 邏輯 PMTiles 路徑提供的台北市真實底圖。

### 為了本機跑通而改動的檔案清單
- `release.json`：將 `releaseId` 從 `null` 改為 `"taipei-20261206"`，讓本機 Worker 有可用的版本參照。
- `vite.config.ts`：`server.proxy` 新增 `'/data': 'http://127.0.0.1:8787'`，讓前端經 Vite 存取 `/data/<releaseId>/taipei.pmtiles`。
- `src/TaipeiMap.tsx`：讓 `fetch('/api/layers')` 成功回 200 時，直接讀取 manifest 中 `basemap` 的同源 `dataUrl` 並以 `pmtiles://` 載入底圖（未覆寫既有 `VITE_DEV_BASEMAP_URL` 預覽 fallback 與無底圖行為）。
- `tests/TaipeiMap.test.tsx`：新增一筆驗證 `GET /api/layers` 回 200 時自動載入同源邏輯 PMTiles 的測試。
- `worker/index.ts`：未提供 `FREE_QUOTA_EVIDENCE` 時直接放行 `env.ASSETS`，避免本機 `wrangler dev --local` 被額度擋住。
- `scripts/assemble-release-assets.ts` 與 `package.json`：新增 `prepare:local-release`（`node scripts/assemble-release-assets.ts local`）一鍵產生本機 `dist/data/<releaseId>/` 分片與 `manifest.json`。
- `README.md`：更新開發狀態與本機啟動步驟。

---

## 3. `git status --short` 完整輸出

```text
 M README.md
 M docs/spectra/changes/scaffold-and-cicd/tasks.md
 M package.json
 M release.json
 M src/TaipeiMap.tsx
 M tests/TaipeiMap.test.tsx
 M tests/fixtures/manifest.ts
 M tests/free-quota.test.ts
 M tests/manifest.test.ts
 D tests/objects.test.ts
 M tests/worker.test.ts
 M tsconfig.json
 M vite.config.ts
 M worker/index.ts
 M worker/manifest.ts
 D worker/objects.ts
 M wrangler.jsonc
?? .github/
?? scripts/
?? tests/ci-workflow.test.ts
?? tests/pmtiles-range.test.ts
?? tests/public-output-gate.test.ts
?? tests/release-assets.test.ts
?? worker/pmtiles-range.ts
?? worker/shard-manifest.ts
```

---

## 4. 偏離原任務書之處與待 Barry 決定事項

1. **偏離原任務書（均依 `t7j` 方向調整指示覆蓋）**：
   - 取消 3.3，未修改 `worker/free-quota.ts`，未實作 429 降級與新額度判斷。
   - 為了讓瀏覽器開啟 `http://127.0.0.1:5173/` 直接渲染由 Worker 邏輯 PMTiles 路徑提供的台北真實底圖，最小幅度修改了 `src/TaipeiMap.tsx`、`vite.config.ts` 與 `release.json`。
2. **待 Barry 決定／後續事項**：
   - 提交前確認 `release.json` 是否要保留 `"taipei-20261206"`（方便本機與後續上線對齊）或先維持 `null` 待正式發布流程再填入。
   - 任務 2.5 串接正式 GitHub Actions 部署前，需由 Barry 在 GitHub Repository Secrets 建立 `CLOUDFLARE_API_TOKEN` 與 `CLOUDFLARE_ACCOUNT_ID`。
   - 本機瀏覽器實測時，若 `.env.local` 仍有舊的 `VITE_DEV_BASEMAP_URL=/data/cache/...`，初始渲染會先發一次 404 再於 5ms 後切到 `/api/layers` 的 `/data/taipei-20261206/taipei.pmtiles`（不影響顯示；本任務未碰 `.env.local`）。

第 1 輪通過；返工原因屬 其他

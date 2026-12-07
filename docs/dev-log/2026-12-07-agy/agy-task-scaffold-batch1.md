# 任務書：scaffold-and-cicd 第一批實作（2.1、2.3、3.1、3.2、3.3）

專案：`C:\Users\s8130\Documents\code\taiwan-house-check`（台北市買房環境查詢地圖）。
你是被派出的開發者。派工者是 Claude（terminal id：`t7j`）。

## 1. 背景與目標

Spectra change `scaffold-and-cicd` 已完成 1.1～1.4 與 2.2。2026-12-07 的決策把發布方式從 R2 物件上傳改成 Workers 靜態資產加 GitHub Actions 部署，所以這一批要依序完成下列任務，每項的驗收標準以 `tasks.md` 該項文字為準：

1. **2.1** GitHub Actions 必過驗證工作流（npm ci、typecheck、test、資產檢查）。
2. **2.3** 公開資料輸出閘門（拒收原始路徑、超大封裝、禁用欄位、缺授權）。
3. **3.1** 靜態資產組裝與兩片 z15 分片清單（含 SHA-256）。
4. **3.2** 取代 R2 路由：以 `[assets]` 直出一般檔案，Worker 只處理邏輯 PMTiles 的 Range。
5. **3.3** 補正免費額度閘門：保留資格與有效期，移除舊儲存配額判斷。

必須依上面順序做（3.1 依賴 2.3，3.2 依賴 3.1，3.3 依賴 3.2）。**任一項驗收失敗，修到過或停下回報，不得跳過去做後面的。** 後面的 2.4、2.5、2.6、3.4 不在本批範圍，不要做。

## 2. 必讀（先讀完再動手）

- `~/.claude/skills/barstack/SKILL.md`（一定要讀，只需讀「怎麼用」與 principle 索引；本任務不走 Spectra 的 apply skill）
- `docs/spectra/changes/scaffold-and-cicd/tasks.md`（任務與驗收標準，唯一準則）
- `docs/spectra/changes/scaffold-and-cicd/design.md`（設計決策與 Implementation Contract）
- `docs/spectra/changes/scaffold-and-cicd/specs/taipei-map-foundation/spec.md`（需求與情境）
- `docs/research/basemap-license-and-size.md`（底圖授權與實測大小）
- 既有程式：`worker/index.ts`、`worker/manifest.ts`、`worker/objects.ts`、`worker/free-quota.ts`、`tests/` 全部、`wrangler.jsonc`、`release.json`、`package.json`

原則：最簡解優先、外科手術式改動，只改必要程式碼並遵循既有風格。文件與註解一律繁體中文。

## 3. 允許與禁止修改

**允許新增或修改：**
- `.github/workflows/`（新增）
- `worker/`、`tests/`（含 `tests/fixtures/`）
- `scripts/`（新增，放資產組裝與閘門腳本）
- `wrangler.jsonc`、`package.json`、`package-lock.json`、`release.json`、`vite.config.ts`、`tsconfig.json`
- `docs/spectra/changes/scaffold-and-cicd/tasks.md`：**只能**把已有可重跑證據的項目從 `[ ]` 改成 `[x]`，不得改任務文字
- `README.md`：僅限更新「開發狀態」與發布流程描述使其與實作一致
- 根目錄可新增 `public/` 或 `dist/` 相關的建置輸出設定（`dist/` 已被 Git 忽略）

**禁止修改：**
- `docs/research/`、`LICENSE`、`DISCLAIMER.md`、`CLAUDE.md`、`.claude/`、`.spectra/`、`.spectra.yaml`
- `docs/spectra/changes/` 下 `tasks.md` 以外的檔案，以及 `docs/spectra/parked/`
- `src/`（前端本批不動；若為了 Worker 介面變更必須動，先停下回報）
- 專案以外的任何目錄，包含 `C:\Users\s8130\.claude`
- **不得讀取、輸出或修改 `.env.local`**，也不得把任何權杖、金鑰寫進檔案或日誌

## 4. 硬性禁令

1. **不得自行啟動其他 agent**，也不得找同一個 space 的其他 agent 或終端機。
2. **不得對 `t7j` 以外的任何終端機執行 `hc send`**（包含 `hc keys`、`hc interrupt` 等）。
3. 做完只做兩件事：寫報告檔，然後 `hc send t7j "<一句話結果>"`。卡住時也用同一個指令回報，然後停下。
4. **禁止 `git commit`、`git push`、`git add`、建立或切換分支**。所有改動留在工作樹，由派工者驗收後決定。
5. **禁止手動部署 Cloudflare**：不得執行 `wrangler deploy`、`wrangler pages deploy`、`wrangler login`、`wrangler publish`，不得使用 Dashboard 或 MCP 推版。上線一律走 GitHub Actions（本任務只寫工作流檔，不觸發）。`wrangler dev --local` 可用於本機驗證。
6. **憑證零貼上**：workflow 內只引用 `${{ secrets.CLOUDFLARE_API_TOKEN }}` 與 `${{ secrets.CLOUDFLARE_ACCOUNT_ID }}`，不得出現任何實際值，日誌不得輸出權杖。
7. 不安裝與設計無關的新依賴；新增依賴前先確認既有依賴（hono、zod、pmtiles、miniflare、vitest、wrangler）做不到，並在報告寫明理由。npm 套件版本沿用專案的精確版本寫法。

## 5. 實作提醒

- 底圖原檔：`data/cache/scaffold-and-cicd-1.2/taipei-20261206-z15.pmtiles`（26,489,634 bytes，已被 Git 忽略，只能讀取、不得修改或刪除）。公開 Actions 與 CI 不一定有此檔，所以閘門與測試必須同時有「合成 fixtures」版本，真實大檔的驗證只作為本機額外證據。
- 單檔門檻 **嚴格小於 26,214,400 bytes**，資產總檔數 **不得多於 20,000**，兩者都要有「剛好在線上／剛好超線」的測試。
- 分片清單欄位：邏輯檔名、總長，每片的版本化檔名、順序、offset、length、SHA-256；須驗證連續無缺口、無重疊、長度合計等於總長、重組雜湊等於原檔。
- Worker 對無效或無法滿足的 Range 回 `416` 與 `Content-Range: bytes */<total>`；有效範圍回 `206`、`Content-Range`、`Accept-Ranges: bytes`、正確 `Content-Length`；舊版本路徑回 404；CORS 暴露 Range 所需標頭；有效回應用含 `immutable` 的 `Cache-Control`，錯誤回應不用。
- 工作流：PR 只驗證不部署；只有 `main` 且全部驗證通過才進入部署步驟（本批 2.1 只需寫到「驗證＋建置＋資產檢查」，並預留部署 job 的條件骨架但不得讓 PR 或失敗路徑走到部署；真正部署串接屬 2.5，不在本批）。
- 沒有遠端 CI 可跑時，以本機可重跑的指令與 fixtures 作證（例如 `npm ci && npm run typecheck && npm test` 及閘門腳本），並可用 YAML 語法檢查驗證工作流檔可被解析。

## 6. 可執行的驗收標準

「程式已寫好」不算完成。每項都要貼上實際指令與輸出摘要。

全域（每項完成後與最後都要過）：
```sh
npm ci            # 退出碼 0
npm run typecheck # 退出碼 0
npm test          # 全部通過，且包含本批新增的測試
npm run build     # 退出碼 0
```

- **2.1**：`.github/workflows/` 內的工作流檔可被 YAML 解析；觸發條件含 `pull_request` 與 `push` 到 `main`；步驟順序含 `npm ci`、typecheck、test、資產檢查；PR 事件下沒有任何步驟會執行部署。附上檔案內容摘要與解析指令輸出。
- **2.3**：用「原始路徑、超大封裝、禁用欄位、缺授權」四類 fixtures 各至少一個測試，證明被拒收；另有一個合格 fixture 通過；測試證明公開 artifact 清單不含原始檔，且日誌輸出已遮罩（不含地址、憑證、帶金鑰 URL）。
- **3.1**：用合成資料測「重組雜湊等於原檔」、「單檔剛好 26,214,400 bytes 被拒、少 1 byte 通過」、「檔數 20,001 被拒、20,000 通過」、「雜湊不符被拒」。另在本機對真實底圖原檔跑一次分片，貼出兩片大小（皆須小於 26,214,400）與重組後 SHA-256 等於原檔 SHA-256 的比對輸出；產物只放在被忽略的路徑（`data/cache/...` 或 `dist/`）。
- **3.2**：用 Miniflare 加合成分片 fixtures，測：一般靜態檔 200（不經 Worker）、同片 Range 206、跨片 Range 206 且位元組與原檔對應區段完全相同、無效範圍 416、舊版本路徑 404、CORS 標頭、有效回應含 `immutable`、錯誤回應不含 `immutable`。移除舊 R2 路由與 `wrangler.jsonc` 的 `r2_buckets` 綁定（含對應型別與舊測試的調整），`npm test` 不得殘留對 R2 的依賴。
- **3.3**：測試涵蓋：付款要求、無有效證據、額度不足、Worker 回 429 時的發布阻擋與地圖降級；舊的儲存／操作配額判斷已移除且無殘留引用（`grep` 證明）；保留免費資格與有效期閘門。

## 7. 報告

完成（或卡住）後，把報告寫到：
`C:\Users\s8130\AppData\Local\Temp\claude\s\299385721659\scratchpad\agy-report-scaffold-batch1.md`

報告內容：
1. 每項任務（2.1、2.3、3.1、3.2、3.3）：狀態（完成／未完成）、改了哪些檔案、驗收指令與輸出摘要。
2. 執行 `git status --short` 的完整輸出。
3. 任何偏離任務書或規格的地方、需要 Barry 決定的事項（例如需建立的 GitHub Secrets）。
4. 最後固定加一行：`第 1 輪通過；返工原因屬 其他`（若自己判斷未全數通過，改寫「第 1 輪未通過；原因：…」）。

寫完報告後，只執行：
```sh
hc send t7j "agy 第一批完成：<一句話結果>，報告在上述路徑"
```
然後停下，不要做任何其他事。

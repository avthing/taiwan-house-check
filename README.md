# 台北市買房環境查詢地圖

協助準備在台北市買房的人查詢物件周邊環境，規劃整合以下資訊：

- 天災風險，例如土壤液化與淹水潛勢
- 內政部實價登錄
- 生活機能，例如市場、公園與醫療設施
- 交通與學區

## 資料原則

僅使用政府公開資料及其他具開放授權的資料，不爬取任何第三方網站。各資料集的來源、更新日期及授權資訊將隨功能整理於 [免責聲明與資料來源](DISCLAIMER.md)。

## 開發狀態

規劃中。

預計採用 React、TypeScript、Vite 與 MapLibre GL JS，後端及資料儲存預計使用 Cloudflare Workers、R2 與 D1。

## 本機開發與測試

使用 Node.js 22.12 以上。先在專案目錄執行 `npm install --no-package-lock`，再分別於兩個終端機執行 `npm run dev` 和 `npm run dev:worker`。開啟 `http://127.0.0.1:5173/` 即可操作地圖。Vite 會把 `/api` 轉送到 `127.0.0.1:8787` 的本機 Worker。`npm run build`、`npm run typecheck` 和 `npm test` 分別驗證建置、型別和測試，R2 測試使用 Miniflare 的合成資料。

初始 `release.json` 的 `releaseId` 是 `null`。Worker 以這份 Git 檔案選擇正式版本，使用 R2 保存版本物件，本批無 D1 綁定或依賴。尚無發行版本或無法證明零支出時，`/api/health` 回 200，`/api/layers` 回 503，地圖保留平移和縮放。

本機底圖預覽使用 `data/cache/scaffold-and-cicd-1.2/taipei-20261206-z15.pmtiles`。檔案保留在快取目錄，Vite 開發伺服器會從原路徑提供 HTTP Range 讀取。
在專案根目錄的 `.env.local`（已由 Git 忽略）加入下列設定，再重啟前端 Vite。

```dotenv
VITE_DEV_BASEMAP_URL=/data/cache/scaffold-and-cicd-1.2/taipei-20261206-z15.pmtiles
```

移除變數並重啟 Vite 即可回到空白底圖。預覽的字型和圖示使用 Protomaps 官方資產，正式版需自行託管並保留 SIL OFL 和 MIT 授權。

### 免費方案與配額查核

查證日期為 2026-12-06，台北時間。下列額度為服務商公開條件，實際帳戶資格與用量上界仍待驗證。

| 項目 | 官方公開條件 |
| --- | --- |
| Workers Free | 每個帳戶每日 100,000 次請求，每次 HTTP 請求 CPU 上限 10 ms。每日限額在 UTC 00:00 重置。[Workers 限制](https://developers.cloudflare.com/workers/platform/limits/) · [Workers 定價](https://developers.cloudflare.com/workers/platform/pricing/) |
| R2 Standard | 免費每月 10 GB-month、100 萬次 Class A、1,000 萬次 Class B，網際網路出口流量免費。免費層僅適用於 Standard，超額另計。前 100,000 個 bucket 包含在額度中。[R2 定價](https://developers.cloudflare.com/r2/pricing/) |
| R2 付款方式 | 啟用需要 R2 訂閱與結帳。官方明列 CLI／MCP 啟用須有現存付款方式，帳務政策也涵蓋 R2 的付款預授權。此帳戶能否從 Dashboard 免付款方式啟用及維持零支出均未證實。Workers 支出上限不涵蓋 R2。[R2 入門](https://developers.cloudflare.com/r2/get-started/) · [CLI／MCP 啟用條件](https://developers.cloudflare.com/changelog/post/2026-11-25-activate-pay-as-you-go-cli-mcp/) · [帳務政策](https://developers.cloudflare.com/billing/understand/billing-policy/) · [支出上限](https://developers.cloudflare.com/billing/manage/spend-management/) |
| Cloudflare Git 整合 | Workers Builds 免費方案每月 3,000 分鐘、同時 1 個建置、單次逾時 20 分鐘。[建置限制與定價](https://developers.cloudflare.com/workers/ci-cd/builds/limits-and-pricing/) |
| GitHub Actions | 公開儲存庫使用 GitHub 標準託管 runner 免費。公開儲存庫 60 天無活動時會自動停用排程工作流。[Actions 計費與用量](https://docs.github.com/en/actions/concepts/billing-and-usage) · [排程事件](https://docs.github.com/en/actions/reference/workflows-and-actions/events-that-trigger-workflows#schedule) |

每次公開 Worker 請求最多讀取一個 R2 物件。以帳期最多涵蓋 32 個 UTC 日期估算，公開流量最多 320 萬次 Class B。另為工作流保留每帳期 2,000 次 Class A 和 4,000 次 Class B，包含上傳、驗證、列檔及重試。帳戶在本案的保守上限為 90 萬次 Class A、900 萬次 Class B、9 GB 儲存尖峰及 90,000 個 bucket。扣除本案保留額度後，其他來源的已用量和剩餘用量上界合計最多 898,000 次 Class A 和 5,796,000 次 Class B。

每版最多 500 MB，保留當前版、至少一個已驗證的回復版及最多一個候選版。若三個位置都滿載，R2 儲存尖峰為 1.5 GB，整個帳期維持此值仍以 1.5 GB-month 預算估算，帳戶其他資料尖峰不得超過 7.5 GB。候選大小包含暫存及未完成上傳。下一批工作流必須先確認仍有空間和操作餘額，額度異常就停止上傳。

`worker/free-quota.ts` 提供發布和圖資共用的判斷。Worker 從 `FREE_QUOTA_EVIDENCE` 讀取查核資料。缺少證據、有效期已過、需要付款方式、帳戶或工作流上界無法證明、超過任一預算時，服務會在接觸 R2 前停用圖資。此帳戶未提供合格證據，圖資與發布均維持停用。後續部署仍須由 GitHub 觸發。

## 授權

專案程式碼採 [MIT 授權](LICENSE)。各資料集適用其來源所列的授權條款。

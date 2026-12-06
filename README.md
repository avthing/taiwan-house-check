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

預計採用 React、TypeScript、Vite 與 MapLibre GL JS，正式部署規劃採 Cloudflare Workers Free 與版本化靜態資產，由 GitHub Actions 驗證、建置及部署。

## 本機開發與測試

使用 Node.js 22.12 以上。先在專案目錄執行 `npm install --no-package-lock`，再分別於兩個終端機執行 `npm run dev` 和 `npm run dev:worker`。開啟 `http://127.0.0.1:5173/` 即可操作地圖。Vite 會把 `/api` 轉送到 `127.0.0.1:8787` 的本機 Worker。`npm run build`、`npm run typecheck` 和 `npm test` 分別驗證建置、型別和測試，現有 Worker 路由測試使用 Miniflare 的合成資料。

初始 `release.json` 的 `releaseId` 是 `null`。Worker 以這份 Git 檔案選擇正式版本。正式圖資規劃以同版的靜態資產提供，相關流程尚待實作。尚無發行版本或無法證明零支出時，`/api/health` 回 200，`/api/layers` 回 503，地圖保留平移和縮放。

本機底圖預覽使用 `data/cache/scaffold-and-cicd-1.2/taipei-20261206-z15.pmtiles`。檔案保留在快取目錄，Vite 開發伺服器會從原路徑提供 HTTP Range 讀取。
在專案根目錄的 `.env.local`（已由 Git 忽略）加入下列設定，再重啟前端 Vite。

```dotenv
VITE_DEV_BASEMAP_URL=/data/cache/scaffold-and-cicd-1.2/taipei-20261206-z15.pmtiles
```

移除變數並重啟 Vite 即可回到空白底圖。預覽的字型和圖示使用 Protomaps 官方資產，正式版需自行託管並保留 SIL OFL 和 MIT 授權。

### 免費方案與配額查核

以下依 2026-12-07 決策整理，日期為台北時間。下列額度為服務商公開條件，實際帳戶資格與用量上界仍待驗證。

| 項目 | 官方公開條件 |
| --- | --- |
| Workers Free | 每個帳戶每日 100,000 次請求，每次 HTTP 請求 CPU 上限 10 ms。每日限額在 UTC 00:00 重置。[Workers 限制](https://developers.cloudflare.com/workers/platform/limits/) · [Workers 定價](https://developers.cloudflare.com/workers/platform/pricing/) |
| Workers 靜態資產 | 每個版本最多 20,000 檔，單檔上限 25 MiB。一般靜態請求免費且不限次，經 Worker 的 PMTiles Range 逐次計入 Worker 額度。[靜態資產計費與限制](https://developers.cloudflare.com/workers/static-assets/billing-and-limitations/) |
| GitHub Actions | 公開儲存庫使用 GitHub 標準託管 runner 免費。公開儲存庫 60 天無活動時會自動停用排程工作流。[Actions 計費與用量](https://docs.github.com/en/actions/concepts/billing-and-usage) · [排程事件](https://docs.github.com/en/actions/reference/workflows-and-actions/events-that-trigger-workflows#schedule) |

正式版規劃將 z15 PMTiles 拆成兩個接近等分的靜態資產，由 Worker 提供 Range 與跨片讀取。CI 拒絕任一大於或等於 25 MiB（26,214,400 bytes）的靜態資產，以及總檔數超過 20,000 的部署。Worker 額度用盡時，底圖顯示暫時不可用，靜態地圖框架仍可載入。免費資格或用量上界缺乏證據時暫停部署。

正式部署一律由 GitHub Actions 執行。PR 只驗證，main 通過驗證才建置並使用 GitHub Secrets 部署。發行版本以 Git 內的 `release.json` 為準，回滾用 `git revert` 觸發同一流程。

## 授權

專案程式碼採 [MIT 授權](LICENSE)。各資料集適用其來源所列的授權條款。

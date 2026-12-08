# 台北市買房環境查詢地圖

協助準備在台北市買房的人查詢物件周邊環境，規劃整合以下資訊：

- 天災風險，例如土壤液化與淹水潛勢
- 內政部實價登錄
- 生活機能，例如市場、公園與醫療設施
- 交通與學區

## 目標範圍

目標涵蓋六都（臺北、新北、桃園、臺中、臺南、高雄）加新竹市與新竹縣。目前採「先把臺北做成完整樣板，再改成可設定的城市清單，逐城擴充」的順序。各城市的資料來源需分別查證，查證前不宣稱涵蓋。

| 城市 | 狀態 |
| --- | --- |
| 臺北市 | 開發中。底圖、行政區界、斷層、液化、淹水、實價區級均價已在本機跑通，互動改版與地址搜尋進行中 |
| 新北市、桃園市、臺中市、臺南市、高雄市、新竹市、新竹縣 | 規劃中，尚未開始 |

## 資料原則

僅使用政府公開資料及其他具開放授權的資料，不爬取任何第三方網站，也不使用民間資料 API。各資料集的來源、更新日期及授權資訊見下方「資料來源」，完整免責內容見 [免責聲明與資料來源](DISCLAIMER.md)。

## 資料來源

下列為目前實際使用的資料，日期為下載或查核日（臺北時間）。所有下載的原始檔只放在被 Git 忽略的 `data/raw/`，不進入 Git 與公開成品。

| 資料 | 提供單位與來源 | 授權 | 版本或更新日期 | 使用方式與限制 |
| --- | --- | --- | --- | --- |
| 向量底圖 | [Protomaps](https://docs.protomaps.com/basemaps/downloads) 每日建置，內容衍生自 OpenStreetMap | ODbL（資料）、BSD-3（樣式）、SIL OFL（字型） | 臺北裁切 `taipei-20261206`，查核日 2026-12-06 | 地圖須標示 OpenStreetMap contributors、Protomaps 與 ESA WorldCover。詳見 [底圖授權與大小實測](docs/research/basemap-license-and-size.md) |
| 活動斷層、活動斷層地質敏感區、初級土壤液化潛勢 | 經濟部地質調查及礦業管理中心 [WMS 服務](https://geomap.gsmma.gov.tw/mapguide/mapagent/mapagent.fcgi?SERVICE=WMS&VERSION=1.3.0&REQUEST=GetCapabilities)，資料集 [5976](https://data.gov.tw/dataset/5976)、[28708](https://data.gov.tw/dataset/28708) | 政府資料開放授權條款第 1 版（OGDL-Taiwan-1.0） | 斷層與液化為 2021 版，查核日 2026-12-07 | 以 raster 疊圖呈現，經本專案 Worker 同源代理，不保存圖磚。液化為初級潛勢，**不可用於個案設計**。臺北市目前沒有公告山腳斷層的地質敏感區，面板標示為「部分可用」 |
| 淹水潛勢（降雨積水模擬圖） | 臺北市政府，資料集 [121550](https://data.gov.tw/dataset/121550)，經由 [臺北市資料大平臺](https://data.taipei/) 下載 KML | OGDL-Taiwan-1.0 | 112 年（2023）更新版，下載日 2026-12-07，含 78.8、100、130 mm/h 三種情境 | 轉成靜態 GeoJSON，保留原始深度級別與單位。來源不顯示 15 公分以下的積水。**僅供防救災，不可作土地使用管制判定** |
| 實價登錄 | 內政部不動產交易實價查詢服務網 [批次開放下載](https://plvr.land.moi.gov.tw/DownloadOpenData)，歷史季別檔 | 下載頁標示 OGDL-Taiwan-1.0；再散布條款尚待確認 | 近 4 季（114S4～115S3，交易日 2025-10-01～2026-09-30）與前一年同 4 季（113S4～114S3），下載日 2026-12-07 | 只輸出行政區彙總（區均價、樣本數、期間、與去年同期變動），不含地址、門牌或交易編號。僅計入住宅交易，排除窗口外的補登交易與異常單價。區樣本數少於 30 筆時標示「樣本少，僅供參考」。目前僅供本機驗證，**公開前須先確認授權與再散布條件** |
| 臺北市門牌位置 | 臺北市民政局「臺北市門牌位置數值資料」，資料集 [155472](https://data.gov.tw/dataset/155472)，經由臺北市資料大平臺下載 CSV | OGDL-Taiwan-1.0 | 2026-12-02 版，下載日 2026-12-07 | 座標為 TWD97 TM2 121 分帶（EPSG:3826），已轉成 WGS84 並去除樓層與戶別，建成離線搜尋索引。搜尋在瀏覽器內完成，查詢文字不會送到任何外部服務。門牌位置僅供定位參考 |
| 行政區界 | 內政部國土測繪中心「鄉鎮市區界線（TWD97 經緯度）」，資料集 [7441](https://data.gov.tw/dataset/7441) | OGDL-Taiwan-1.0 | 114 年 3 月 18 日版（1140318），下載日 2026-12-07 | 用於區界線與區均價著色 |
| 捷運出入口 | 臺北大眾捷運股份有限公司，資料集 [128428](https://data.gov.tw/dataset/128428)「臺北捷運車站出入口座標」 | OGDL-Taiwan-1.0 | 下載日 2026-12-07（來源不定期更新），輸出 280 點 | 交通類點位圖層。只保留名稱、子類別與座標 |
| YouBike 站點 | 臺北市政府交通局，資料集 [137993](https://data.gov.tw/dataset/137993)「YouBike2.0臺北市公共自行車即時資訊」 | OGDL-Taiwan-1.0 | 下載日 2026-12-07，輸出 1,826 點 | 只取站點位置，**不使用即時車輛數**，不代表當下可借可還 |
| 臺北市公園 | 臺北市政府工務局公園路燈工程管理處，資料集 [128366](https://data.gov.tw/dataset/128366)「臺北市公園基本資料」 | OGDL-Taiwan-1.0 | 下載日 2026-12-07，輸出 811 點 | 醫療與生活類點位圖層 |
| 加油站與加氣站 | 台灣中油股份有限公司，資料集 [6065](https://data.gov.tw/dataset/6065)「加油站服務資訊」、[16834](https://data.gov.tw/dataset/16834)「液化石油氣加氣站」（門牌轉 WGS84），另補 OSM 加油加氣站 | OGDL-Taiwan-1.0（中油）、ODbL-1.0（OSM） | 下載日 2026-12-07，輸出 77 點 | 嫌惡設施類點位圖層。僅含中油與 OSM 收錄者，**非完整名單** |
| 公車站牌、醫院診所、超商超市市場、變電所、殯葬與焚化廢棄物設施 | [OpenStreetMap](https://www.openstreetmap.org/copyright) 貢獻者，經由上方 Protomaps 臺北底圖的 `pois` 圖層抽出（不另外呼叫 Overpass 或其他服務） | ODbL-1.0 | 同底圖 `taipei-20261206`，查核日 2026-12-06。輸出：公車站牌 3,167、醫療 539、超商超市市場 2,217、鄰避設施 146（變電所、殯葬、焚化與廢棄物設施） | 對應圖層須標示「© OpenStreetMap contributors」。底圖只收錄 OSM 的部分 POI，**覆蓋不完整，缺漏處不代表不存在**。公車站牌以約 35 公尺格網去重 |

<details>
<summary>原始檔 SHA-256（供重現與核對）</summary>

| 檔案 | SHA-256 |
| --- | --- |
| 淹水 78.8 mm/h KML | `57678962de4940b705778958a0bb9702b99613e108164a2daf22e33b8a3cfbea` |
| 淹水 100 mm/h KML | `7371234d7277fe321167f61282ad602cd52012bb2f81c26e8ecdd60c3ac527d7` |
| 淹水 130 mm/h KML | `d3035877420759139b1cbc8f0ab16db795558224e95ca4fc871baef870ba2725` |
| 實價登錄 115S3 | `290dd64e55b81cb7f8011b0433df5b7029ca87a3c77cb4b6d0c503831d2dc6e7` |
| 實價登錄 115S2 | `6b4c148bad106a235dddf214001d605ff9ffa45ac50561f7125c6d7fa795d4da` |
| 實價登錄 115S1 | `8d0bfbaea4fe56d7aa9876b8d587d51d6f69f3419ba1d4e5bab59ec198fe9fe2` |
| 實價登錄 114S4 | `68315c006fa367834eaacf032ceccb22a114fc8798d87b8dac23cf5eb64030ab` |
| 實價登錄 114S3 | `a3b3b51c7cdc9b9790a51a78f232fb3875ca5e1ff2f12a32644109dd4ba962bc` |
| 實價登錄 114S2 | `9562aa1e268bb13698a3118bfaae366edf4499745a637456a953584e5ed2a23c` |
| 實價登錄 114S1 | `c541074f34f4c5ecde81e4926823d664a9eb9d09c2b020ba7179604c88bdeb2a` |
| 實價登錄 113S4 | `4bb63c1858d5bc6f821280a7d7dfa81b6daefa610e5dc47cb7f4fb53e330b913` |
| 捷運出入口 128428 CSV | `134d8488c240fb23e04535db6a94da73006f890c83617eeedaa9b26c9f120015` |
| YouBike 137993 JSON | `b25a9b6f023669bdc8dc7525d5e841dd18c93109619d4528556fd2cfed4dfcd4` |
| 臺北市公園 128366 JSON | `4302e2c01fb7359846cd1337276ddb690524909b6d8a654d4043aa4ecbdcd5a8` |
| 中油加油站 6065 XML | `9e792fb9eeae6b668c6a1a7e82dc6d41dea37f34b1e1697f3034139609f5d249` |
| 中油加氣站 16834 JSON | `e1f3d89bc479ccfa5596639c607b7b0f2d66d4b9655b8124d2772fe99ba3a6d3` |
| 臺北市門牌位置 20261202 CSV | `d9f15cd5e77e19bd21dea5e87876fc140a48248b68c987ce565806effce42beb` |
| 鄉鎮市區界線 1140318 ZIP | `c5dc6c0f9a8cc1aad6758a0a6fb81b203718b37f42c5aa8e684262ca24a7d9dd` |
| 台北底圖 z15 PMTiles | `afc02c4eeb79380e6f24f43e9be7f1ce23f5c414b5f88d78b8ba85e094eb06a0` |

</details>

**評估後暫不採用的資料**（2026-12-07 盤點）：內政部「查詢鄰避設施」（資料集 152928，下載到的只有 API 說明，沒有設施清單）、土壤及地下水污染場址（8817）、健保署特約醫療院所（168341）、臺北市公車站牌 GetStop.gz。後三項的個別原因（無清單、需金鑰或授權未證實）待 agy 的盤點報告落檔後補上。這幾類在抽屜內列為「預計加入」，取得可用清單與授權後才會加入。

所有圖資僅供環境概覽與參考，實際資訊請以各主管機關公開資料為準。

## 開發狀態

基礎建設與臺北市樣板開發中（已完成滿版地圖介面、左側滑動圖層抽屜、臺北市 12 行政區界線與近 4 季實價區均價互動卡片、155472 門牌離線分檔搜尋、本機驗證版逐棟成屋成交標記與明細面板、地調所斷層與液化 WMS 安全代理、臺北市淹水潛勢三情境轉換及 Workers 靜態資產 Range 路由）。

本機版目前另已完成依縮放分層的逐棟顯示（叢集、25 種 WebGL 圖示、避讓價格標籤）、金額範圍與房屋類型篩選、五分類左側功能列；交通、醫療與生活、嫌惡設施三類共 8 個點位圖層（9,063 點）已完成，縮放 13 以上顯示小點、15 以上顯示依子類別區分形狀的圖示，點擊可看名稱、子類別、來源與更新日期（盤點紀錄見 `docs/research/poi-survey.md`）；評分尚未開始。目前開發規格與接手指引見 `docs/spectra/changes/` 與 `docs/dev-log/README.md`。

採用 React、TypeScript、Vite 與 MapLibre GL JS，正式部署採 Cloudflare Workers Free 與版本化靜態資產（`wrangler.jsonc` 的 `assets` 綁定），由 GitHub Actions（`.github/workflows/ci.yml`）驗證、建置及部署。

## 本機開發與測試

使用 Node.js 22.12 以上。先在專案目錄執行 `npm install --no-package-lock`，再分別於兩個終端機執行 `npm run dev` 和 `npm run dev:worker`。開啟 `http://127.0.0.1:5173/` 即可操作地圖。Vite 會把 `/api` 轉送到 `127.0.0.1:8787` 的本機 Worker。`npm run build`、`npm run typecheck` 和 `npm test` 分別驗證建置、型別和測試，現有 Worker 路由測試使用 Miniflare 的合成資料。

目前 `release.json` 指向版本 `taipei-20261206` 並設定公開圖資包（`publicBundle`，含 GitHub Release URL 與 SHA-256）。雲端（Cloudflare Workers Builds／GitHub Actions）與本機皆可透過以下方式啟動：

1. `npm run build`（建置前端靜態資產至 `dist/`，並自動依 `release.json` 下載或從快取解壓公開版圖資至 `dist/data/taipei-20261206/`，不含 `local-only/`；離線純前端建置可用 `npm run build:frontend`）
2. **選用（完整本機開發版）**：若本機備有 `data/raw/` 原始檔，執行 `npm run prepare:local-release` 會將 `dist/data/taipei-20261206/` 升級為完整本機版（新增 `local-only/price-points/` 逐棟成交與逐棟評分）；若要重新打包公開版圖資包供發布至 GitHub Release，執行 `npm run prepare:public-release`。
3. 分別在兩個終端機執行 `npm run dev:worker`（`127.0.0.1:8787`）與 `npm run dev`（`127.0.0.1:5173`）
4. 開啟 `http://127.0.0.1:5173/` 即可瀏覽滿版臺北市地圖：預設顯示 12 行政區界線與區均價互動卡片，縮放 13～14.5 顯示逐棟成交叢集、≥ 14.5 顯示依建物型態與屋齡區分的圖示、≥ 16 加上避讓後的價格標籤（可切換單價／總價、點擊檢視成交明細，並可依金額與房屋類型篩選）；上方可離線搜尋臺北市門牌並自動連動該棟成交明細；左側為五分類功能列（行政區、自然現象、交通、醫療與生活、嫌惡設施），點開後才列出該類可勾選圖層。

一般靜態檔由 `[assets]` 直接回應，僅 `/api/*` 與 `/data/*/*.pmtiles` 經 Worker 處理。Vite 會把 `/api` 與 `/data` 轉送到本機 Worker。可使用 `npm run check:local-output` 驗證含 `local-only/` 的本機成品（仍禁交易編號與憑證）、`npm run check:public-output` 驗證嚴格公開閘門（遇 `local-only/` 會以 `LOCAL_ONLY_PRESENT` 拒收）、`npm run check:assets` 驗證靜態資產與分片雜湊。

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

正式版已實作將 z15 PMTiles 拆成兩個接近等分的版本化靜態分片（`scripts/assemble-release-assets.ts`），由 Worker 依分片清單提供單片與跨片 Range 讀取。CI（`.github/workflows/ci.yml`）在建置前後驗證公開資料輸出、單檔嚴格小於 25 MiB（26,214,400 bytes）與總檔數不超過 20,000。規劃中：Worker 額度用盡回 429 時，底圖顯示暫時不可用，靜態地圖框架與一般靜態資產仍可載入；免費資格或用量上界缺乏證據時暫停部署。這兩項目前尚未實作。

正式部署一律由 GitHub Actions 執行。PR 只執行驗證（`npm ci`、`typecheck`、`test`、公開輸出與資產檢查），不進入部署；`main` 驗證全綠才進入部署階段（正式部署步驟待任務 2.5 串接 GitHub Secrets `CLOUDFLARE_API_TOKEN` 與 `CLOUDFLARE_ACCOUNT_ID`）。發行版本以 Git 內的 `release.json` 為準，回滾用 `git revert` 觸發同一流程。

## 授權

專案程式碼採 [MIT 授權](LICENSE)。各資料集適用其來源所列的授權條款。

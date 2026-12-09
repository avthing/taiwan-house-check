# 台灣買房環境查詢地圖

協助準備買房的人查詢物件周邊環境。把天災風險、實價登錄、生活機能、嫌惡設施整合在同一張地圖上，並依建物計算一個「環境參考分數」。

> **目前狀態：本機開發與驗證階段，尚未部署正式站、尚未對外公開。** 公開上線前仍有待辦事項，見〈[限制與公開前待辦](#限制與公開前待辦)〉。

## 功能

- **九市切換**：臺北、新北、桃園、臺中、臺南、高雄、新竹市、新竹縣、基隆。各城資料完整度不同，見〈[九市資料覆蓋](#九市資料覆蓋)〉。
- **行政區均價**：近 4 季住宅實價登錄的區均價、樣本數、期間與去年同期變動；樣本少於 30 筆標示「樣本少，僅供參考」。
- **逐棟成交**：縮放 13～14.5 顯示叢集，14.5 以上依建物型態與屋齡區分圖示，16 以上加上避讓後的價格標籤；可切換單價／總價，並依金額與房屋類型篩選，點擊看成交明細。逐棟成交資料包含在各城公開資料包內，本機與遠端 Cloudflare 部署都適用。
- **自然現象**：活動斷層、斷層地質敏感區、初級土壤液化潛勢（地調所 WMS 疊圖）；臺北另有三種降雨情境的淹水潛勢。
- **生活與嫌惡設施點位**：交通（捷運出入口、公車站牌、YouBike）、醫療與生活（醫院診所、超商超市市場、公園）、嫌惡設施（加油加氣站、變電所、高壓電塔、殯葬、焚化與廢棄物、污水廠、掩埋場、瓦斯槽、納骨塔、機場、矯正機關）。縮放 13 以上顯示專屬 pictogram，共 24 個子類別。
- **建物專注模式**：點選建物後只保留該棟，顯示 500／1000／1500 公尺距離圈，並在明細面板列出圈內各類設施數量（直線距離）。
- **環境參考分數**：逐棟計分，行政區卡片顯示該區平均與各項得分。規則見下表。
- **門牌離線搜尋**：搜尋在瀏覽器內完成，查詢文字不會送到任何外部服務（僅限有門牌檔的城市）。

### 環境參考分數

| 項目 | 規則摘要 |
| --- | --- |
| 交通（預設權重 30） | 最近捷運出口 ≤300 m 滿分、2000 m 歸零；公車站 ≤100 m +10、≤300 m +5 |
| 生活機能（25） | 500 m 內超商、超市、市場總家數分級計分 |
| 醫療（15） | 醫院或診所 ≤500 m 滿分、3000 m 歸零；診所 ×0.85 |
| 公園（10） | 最近距離與 800 m 內處數各佔一半 |
| 自然災害扣分（上限 −20） | 依最嚴重淹水情境扣 8–16，並依深度加扣最多 4；**液化不計分**；未取得淹水資料的城市不計淹水扣分 |
| 嫌惡設施扣分（上限 −15） | 標準組 ≤100 m −15、≤300 m −8、≤500 m −3；高壓電塔輕級距 ≤100 m −8、≤300 m −4、≤500 m −1；兩組相加後上限 −15。機場與矯正機關僅呈現、不計分 |

沒有資料的面向不計分，其餘面向自動重新正規化，不以 0 分硬算。分數是參考值，不是買賣建議。完整規則與門檻校正過程見 [`src/livabilityScore.ts`](src/livabilityScore.ts) 與 [`docs/spectra/changes/livability-categories-score/design.md`](docs/spectra/changes/livability-categories-score/design.md)。

## 九市資料覆蓋

可用＝資料已納入；部分＝納入但有缺口或精度限制；缺＝尚未取得；不適用＝該城沒有此類設施。各項原因與來源見 [`docs/data-sources.md`](docs/data-sources.md)。

| 城市 | 區均價 | 斷層 | 液化 | 淹水 | 門牌搜尋 | 捷運 | 逐棟成交與評分 |
| --- | --- | --- | --- | --- | --- | --- | --- |
| 臺北 | 可用 | 部分¹ | 可用 | 可用 | 可用 | 可用 | 可用 |
| 新北 | 可用 | 部分¹ | 可用 | 缺² | 可用 | 可用 | 可用 |
| 桃園 | 可用 | 部分¹ | 可用 | 缺² | 可用 | 部分³ | 可用 |
| 臺中 | 可用 | 可用 | 可用 | 缺² | 缺⁴ | 缺⁵ | 缺⁴ |
| 臺南 | 可用 | 可用 | 可用 | 缺² | 可用 | 不適用 | 可用 |
| 高雄 | 可用 | 可用 | 可用 | 缺² | 缺⁴ | 缺⁵ | 缺⁴ |
| 新竹市 | 可用⁶ | 可用 | 可用 | 缺² | 缺⁴ | 不適用 | 缺⁴ |
| 新竹縣 | 可用 | 可用 | 可用 | 缺² | 缺⁴ | 不適用 | 缺⁴ |
| 基隆 | 可用 | 部分⁷ | 可用 | 缺² | 缺⁴ | 不適用 | 缺⁴ |

1. 斷層本身可用，但斷層地質敏感區：臺北、新北目前沒有公告山腳斷層的敏感區；桃園境內覆蓋 0%。
2. 水利署資料集 25766 的 SHP 尚未取得，只有臺北使用臺北市政府自己的淹水模擬圖。未以其他資料冒充。
3. 僅機場線，2018 年版，站位級精度約 100 m；綠線未收錄。
4. 門牌資料檔未取得（市府或縣府平臺連線失敗，基隆無官方批次檔）。逐棟成交需門牌座標，因此逐棟與評分一併缺，不以區中心點冒充。
5. 官方座標僅 TDX 金鑰管道，待決策。
6. 實價登錄原始檔不分區，新竹市只提供全市單一均價，不硬切三區。
7. 基隆境內崁腳斷層於 WMS 空白，**不代表當地無活動斷層**。

公車站牌、醫療、超商超市市場、嫌惡設施、公園在九市皆有（多數來自 OpenStreetMap，覆蓋不完整）。YouBike 僅基隆不適用（尚未開辦）。

## 資料原則

僅使用政府公開資料及具開放授權的資料（OpenStreetMap 為 ODbL），不爬取任何第三方網站，也不使用民間資料 API。公開輸出只含去識別欄位：不含交易編號、備註原文與完整地址，由 `scripts/public-output-gate.ts` 以欄位白名單把關。所有下載的原始檔只放在被 Git 忽略的 `data/raw/`。完整免責內容見 [DISCLAIMER.md](DISCLAIMER.md)。

## 資料來源

下表為依主題分組的摘要。**逐項的資料集連結、逐城來源、版本日期與臺北原始檔 SHA-256 見 [`docs/data-sources.md`](docs/data-sources.md)。** 日期為下載或查核日（臺北時間）。

| 主題 | 資料 | 提供單位與來源 | 授權 | 版本或更新日 |
| --- | --- | --- | --- | --- |
| 底圖 | 向量底圖（含 ESA WorldCover 土地覆蓋） | [Protomaps](https://docs.protomaps.com/basemaps/downloads) 每日建置，衍生自 [OpenStreetMap](https://www.openstreetmap.org/copyright) | ODbL-1.0（資料）、BSD-3（樣式）、SIL OFL（字型）、CC BY 4.0（WorldCover） | `20261206`，各城裁切至 z15 |
| 天災 | 活動斷層、斷層地質敏感區 | 經濟部地質調查及礦業管理中心 [WMS](https://geomap.gsmma.gov.tw/mapguide/mapagent/mapagent.fcgi?SERVICE=WMS&VERSION=1.3.0&REQUEST=GetCapabilities)，資料集 [5976](https://data.gov.tw/dataset/5976) | OGDL-Taiwan-1.0 | 2021 版 |
| 天災 | 初級土壤液化潛勢 | 同上，資料集 [28708](https://data.gov.tw/dataset/28708) | OGDL-Taiwan-1.0 | 2021 版 |
| 天災 | 臺北降雨淹水潛勢（78.8／100／130 mm/h） | 臺北市政府，資料集 [121550](https://data.gov.tw/dataset/121550) | OGDL-Taiwan-1.0 | 112 年（2023）版，下載日 2026-12-07 |
| 價格 | 實價登錄（近 4 季與前一年同 4 季） | 內政部不動產交易實價查詢服務網[批次下載](https://plvr.land.moi.gov.tw/DownloadOpenData)，資料集 [18703](https://data.gov.tw/dataset/18703) | 下載頁標示 OGDL-Taiwan-1.0 | 114S4～115S3 與 113S4～114S3，下載日 2026-12-07 |
| 行政區 | 鄉鎮市區界線 | 內政部國土測繪中心，資料集 [7441](https://data.gov.tw/dataset/7441) | OGDL-Taiwan-1.0 | 1140318 版 |
| 門牌 | 臺北、新北、桃園、臺南門牌位置（轉 WGS84，去除樓層與戶別，建成離線搜尋索引） | 臺北市民政局 [155472](https://data.gov.tw/dataset/155472)、新北市民政局（data.ntpc.gov.tw）、桃園市民政局 [28619](https://data.gov.tw/dataset/28619)、臺南市民政局 [151937](https://data.gov.tw/dataset/151937) | OGDL-Taiwan-1.0 | 臺北 2026-12-02 版；新北 20261208；桃園、臺南 20261209 |
| 交通 | 捷運出入口 | 臺北大眾捷運 [128428](https://data.gov.tw/dataset/128428)（雙北）；桃園大眾捷運官方 XML（2018 版） | OGDL-Taiwan-1.0 | 2026-12-07 |
| 交通 | YouBike 站點（不使用即時車輛數） | 臺北市交通局 [137993](https://data.gov.tw/dataset/137993)、新北市交通局（data.ntpc.gov.tw）、其餘城市為 YouBike 官方統一 feed | OGDL-Taiwan-1.0 | 2026-12-07～08 |
| 交通、醫療與生活 | 公車站牌、醫院診所、超商超市市場 | OpenStreetMap，由 Protomaps 底圖 `pois` 圖層抽出 | ODbL-1.0 | 同底圖 `20261206` |
| 生活 | 公園 | 臺北市公園路燈工程管理處 [128366](https://data.gov.tw/dataset/128366)；新北、桃園、臺南市政府公園清單（經門牌地理編碼）；其餘城市為 OSM | OGDL-Taiwan-1.0、ODbL-1.0 | 2023～2026-12-08，依城市 |
| 嫌惡設施 | 加油站、加氣站 | 台灣中油 [6065](https://data.gov.tw/dataset/6065)、[16834](https://data.gov.tw/dataset/16834)，另補 OSM | OGDL-Taiwan-1.0、ODbL-1.0 | 2026-12-07 |
| 嫌惡設施 | 高壓電塔、變電所補漏、污水廠、掩埋場、瓦斯槽、納骨塔 | OpenStreetMap，經 [Geofabrik](https://download.geofabrik.de/) 全臺 PBF 離線擷取 | ODbL-1.0 | 2026-12-09 下載 |
| 嫌惡設施 | 殯葬、焚化與廢棄物、機場、矯正機關 | OpenStreetMap，由 Protomaps 底圖 `pois` 圖層抽出 | ODbL-1.0 | 同底圖 `20261206` |

使用限制：

- 液化為初級潛勢，**不可用於個案設計**；淹水潛勢僅供防救災，不可作土地使用管制判定。
- OSM 來源的圖層覆蓋不完整，**缺漏處不代表不存在**；加油加氣站亦非完整名單。
- 門牌位置僅供定位參考；YouBike 不代表當下可借可還。
- 地圖須標示「© OpenStreetMap contributors」、Protomaps 與 ESA WorldCover。
- 目前瀏覽器載入字型與圖示時，會直接向 Protomaps 官方資產網址（`protomaps.github.io/basemaps-assets`）請求；正式版需自行託管並保留 SIL OFL 與 MIT 授權。

**評估後暫不採用**：內政部 152928「查詢鄰避設施」（只有 API 說明，沒有設施清單）、8817 土壤及地下水污染場址（需金鑰）、168341 健保署特約醫療院所、臺北市公車站牌 GetStop.gz（授權未證實）。基地台與特種行業因沒有合法公開座標資料而不收錄，已在圖層說明中揭露。

## 限制與公開前待辦

以下尚未解決，公開上線前需要處理：

1. **九市 GitHub Release 尚未全部就緒。** `release.json` 已預填九市資料包網址與 SHA-256，但七市 Release 尚未建立，臺北與新北既有 Release 的資產也待換成新包。必須先建立並上傳 Release，再 push，否則 Cloudflare 建置下載資料包會失敗。
2. **OSM（ODbL）義務。** 需確認衍生資料庫的署名與分享條件，並確認發布閘門是否檢查底圖建物層可能含有的門牌欄位。
3. **字型與 sprite 自行託管。** 目前為執行時外部請求。
4. **免費額度與降級。** 尚未驗證帳戶實際資格與用量上界；規劃中的「額度用盡回 429 時底圖顯示暫時不可用」尚未實作。
5. **資料缺口。** 淹水（水利署 25766 SHP）、臺中／高雄／新竹／基隆門牌、臺中／高雄捷運（TDX）、寺廟圖層與官方嫌惡設施清冊尚未取得或未決策。

所有圖資僅供環境概覽與參考，實際資訊請以各主管機關公開資料為準。

## 快速開始

使用 Node.js 22.12 以上。

```bash
npm install --no-package-lock
npm run dev:worker   # 本機 Worker，127.0.0.1:8787
npm run dev          # Vite，127.0.0.1:5173（/api 與 /data 會轉送到本機 Worker）
```

開啟 `http://127.0.0.1:5173/`。資料產物（`data/raw/`、`dist/data/`）不進 Git，需用下方腳本重建。

### 常用指令

| 指令 | 用途 |
| --- | --- |
| `npm run typecheck`、`npm test` | 型別檢查、測試 |
| `npm run build` | 建置前端到 `dist/`，並依 `release.json` 下載或自快取解壓各城公開資料包。七市 Release 尚未建立時會下載失敗 |
| `npm run build:frontend` | 只建置前端，不同步資料包（離線或資料包未就緒時使用） |
| `npm run sync:public-release` | 只同步公開資料包 |
| `npm run prepare:local-release` | 本機備有 `data/raw/` 時，組裝完整本機版 |
| `npm run prepare:public-release`、`npm run prepare:public-release:<city>` | 重新打包公開資料包。`<city>` 為 `newtaipei`、`taoyuan`、`taichung`、`tainan`、`kaohsiung`、`hsinchucity`、`hsinchucounty`、`keelung`，不帶城市則為臺北 |
| `npm run check:public-output` | 嚴格公開閘門（欄位白名單、單檔 <25 MiB、各城額度） |
| `npm run check:local-output` | 本機成品檢查（允許 `local-only/`，仍禁交易編號與憑證） |
| `npm run check:assets` | 靜態資產大小與分片雜湊 |

驗收時請勿讓 `vite build` 覆蓋 `dist/`（會清掉 `dist/data`），改用 `vite build --outDir <暫存資料夾>`。

### 本機底圖預覽

在專案根目錄的 `.env.local`（已由 Git 忽略）加入下列設定，再重啟 Vite；移除變數即回到空白底圖。

```dotenv
VITE_DEV_BASEMAP_URL=/data/cache/scaffold-and-cicd-1.2/taipei-20261206-z15.pmtiles
```

## 技術與部署

React、TypeScript、Vite、MapLibre GL JS，後端為 Cloudflare Workers（Hono）搭配靜態資產（`wrangler.jsonc` 的 `assets` 綁定）。一般靜態檔由 `[assets]` 直接回應，僅 `/api/*` 與 `/data/*/*.pmtiles` 經 Worker 處理。

- **資料版本**：`release.json` 以 `cities[]` 登記九市，每城有獨立的 `releaseId`、公開資料包網址與 SHA-256，以及各自的 `publicBundleMaxBytes` 閘門額度（組裝實測總量 ×1.2，向上取整至 MiB）。Worker 路由由 `release.json` 驅動，`/api/layers?city=<id>` 回該城 manifest。
- **底圖分片**：各城 z15 PMTiles 拆成每片小於 25 MiB（26,214,400 bytes）的版本化分片，由 Worker 依分片清單處理單片與跨片 Range 讀取。
- **CI**：`.github/workflows/ci.yml` 只做驗證（`npm ci`、typecheck、test、build、`check:public-output`、`check:assets`），不部署、不持有任何 Cloudflare 憑證。
- **部署**：由 Cloudflare Workers Builds（Git 整合）負責，push 到 `main` 後自動建置與部署；**嚴禁手動部署**（含 `wrangler deploy`）。回滾使用 `git revert`。正式站目前尚未部署。
- **Workers Free 額度**（服務商公開條件，實際帳戶資格仍待驗證，日期為臺北時間）：每帳戶每日 100,000 次請求、每次 HTTP 請求 CPU 10 ms（UTC 00:00 重置）；靜態資產每版本最多 20,000 檔、單檔 25 MiB，一般靜態請求免費不限次，經 Worker 的 PMTiles Range 逐次計額。參見 [Workers 限制](https://developers.cloudflare.com/workers/platform/limits/)、[靜態資產限制](https://developers.cloudflare.com/workers/static-assets/billing-and-limitations/)。

## 文件索引

| 文件 | 內容 |
| --- | --- |
| [`docs/data-sources.md`](docs/data-sources.md) | 實際採用的資料來源、逐城明細、臺北原始檔 SHA-256 |
| [`DISCLAIMER.md`](DISCLAIMER.md) | 免責聲明與資料來源授權標示 |
| [`docs/research/`](docs/research) | 底圖授權與大小實測、POI 盤點、事前資料調查（歷史） |
| [`docs/dev-log/`](docs/dev-log) | 開發紀錄與接手指引（從 [`README.md`](docs/dev-log/README.md) 開始） |
| [`docs/spectra/`](docs/spectra) | Spectra 規格與各 change 的 proposal、design、tasks |
| [`docs/test-reports/`](docs/test-reports) | 驗收報告 |

## 授權

專案程式碼採 [MIT 授權](LICENSE)。各資料集適用其來源所列的授權條款。

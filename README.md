# 台灣買房環境查詢地圖

[![CI](https://github.com/avthing/taiwan-house-check/actions/workflows/ci.yml/badge.svg)](https://github.com/avthing/taiwan-house-check/actions/workflows/ci.yml)

買房前先查清楚。把九個縣市的實價登錄（逐棟成交與區均價）、天災風險、生活機能與嫌惡設施放在同一張地圖上，並替每一棟建物算出一個「環境參考分數」。所有資料都來自政府開放資料或具開放授權的資料。

| | 網址 |
| --- | --- |
| 介紹頁（根網址預設） | <https://taiwan-house-check.avthing.workers.dev/> |
| 地圖 | <https://taiwan-house-check.avthing.workers.dev/map> |
| 資料來源宣告 | <https://taiwan-house-check.avthing.workers.dev/sources> |
| 隱私聲明 | <https://taiwan-house-check.avthing.workers.dev/privacy> |

目前版本與每個版本的變化見 [`CHANGELOG.md`](CHANGELOG.md)。

> **分數與圖資是參考值，不是估價、鑑價或買賣建議。** 液化為初級潛勢，淹水潛勢僅供防救災，OpenStreetMap 來源的圖層覆蓋不完整。使用前請讀 [DISCLAIMER.md](DISCLAIMER.md)。

## 它能做什麼

- **新手／專家雙模式**：新手模式先給結論，點一棟建物會看到「一個分數＋最影響分數的三項原因」，細節預設收合；專家模式提供全部圖層、搜尋與篩選、完整成交明細。頂欄可隨時切換。
- **條件找房**：輸入預算、交通距離、附近要有的設施，並可排除天災高風險區，系統跨縣市比對後列出前 10 個地點與入選理由；條件太嚴時會依序放寬並說明放寬了什麼。
- **環境參考分數**：逐棟計分，也能對任意地址或地圖上任一點即時計算（不需要有成交紀錄）。規則見下節。
- **兩地點比較（桌機）**：在同一縣市加入兩個地點，並排查看總分、六個面向與距離，也能複製連結分享。
- **逐棟成交與區均價**：近 4 季住宅實價登錄的區均價（樣本少於 30 筆會標示）；放大後依建物型態與屋齡顯示逐棟圖示與價格標籤，可依金額與房屋類型篩選。
- **屋齡與 921 篩選**：可用快選（5、10、20 年內、30 年以上）或手填屋齡範圍，也能只看 921 後完工、新耐震規範世代（用完工年推估，不是法律認定）的建物。
- **自然災害圖層**：活動斷層、斷層與山崩地滑地質敏感區、土壤液化、土石流潛勢溪流，以及淹水潛勢。
- **生活與嫌惡設施**：交通（捷運、公車、台鐵、轉運站、高鐵、YouBike）、醫療、超商超市市場、公園，以及加油站、變電所、高壓電塔、殯葬、焚化廠、機場等嫌惡設施，各子類別都有專屬圖示，可逐項勾選。
- **建物專注模式**：點選建物後只保留該棟，畫出 500／1000／1500 公尺距離圈，並列出圈內各類設施數量。
- **離線門牌搜尋**：搜尋在瀏覽器內完成，輸入的地址不會送到任何外部服務（限有門牌檔的城市）。
- **資料來源與隱私**：[`/sources`](https://taiwan-house-check.avthing.workers.dev/sources) 逐項列出每個圖層的來源、授權與版本；[`/privacy`](https://taiwan-house-check.avthing.workers.dev/privacy) 說明匿名使用統計。統計採同意制：你同意前不會送出任何事件，事件不含座標、地址、搜尋文字或 IP，可隨時撤回。事件清單見 [`docs/analytics-events.md`](docs/analytics-events.md)。
- **介紹頁與互動引導**：介紹頁用捲動帶你認識產品；地圖頂欄的問號按鈕提供 3 步操作引導。
- **回饋按鈕**：頂欄的「回饋」會經 Turnstile 驗證後，在本 repo 自動開一則 GitHub issue，並附上當下的頁面狀態（網址、城市、圖層等）。

涵蓋城市：臺北、新北、桃園、臺中、臺南、高雄、新竹市、新竹縣、基隆。各城資料完整度不同，詳見 [`docs/data-sources.md`](docs/data-sources.md)。

### 環境參考分數怎麼算

四個加分面向，再扣掉風險：

| 項目 | 說明 |
| --- | --- |
| 交通 | 預設實佔 37.5%。捷運（或無捷運城市的公車）以距離衰減計分，台鐵、轉運站、高鐵、公車、YouBike 另有加分，六種運具都計入。 |
| 生活機能 | 預設實佔 31.25%。500 公尺內超商、超市、市場的家數。 |
| 醫療 | 預設實佔 18.75%。到最近醫院或診所的距離。 |
| 公園 | 預設實佔 12.5%。最近距離與 800 公尺內的處數。 |
| 自然災害扣分 | 淹水、活動斷層、土壤液化、土石流、山崩與地滑敏感區，**合計最多扣 20 分**。 |
| 嫌惡設施扣分 | 依距離分級扣分，**最多扣 15 分**；機場與矯正機關只顯示、不計分。 |

- 預設權重 30／25／15／10 換算成上表的實佔比例，可在設定裡自行調整。
- 沒有資料的面向不計分，其餘面向自動重新正規化，不會用 0 分硬算；災害資料缺漏處標示「無資料」，與「無風險」區分。
- 同時提供「縣市分數」（同一縣市內相對位置）與「全國分數」（可跨縣市比較）兩種口徑；介面預設顯示縣市分數。
- 完整規則與門檻在 [`src/livabilityScore.ts`](src/livabilityScore.ts)；決策過程見 [`docs/dev-log/`](docs/dev-log) 內的各功能紀錄（例如 `2026-12-10/natural-hazard-scoring.md`、`2026-12-11/transit-dual-score.md`）。

## 快速開始

需要 Node.js 22.12 以上。

```bash
git clone https://github.com/avthing/taiwan-house-check.git
cd taiwan-house-check
npm ci

# 第一次：建置前端，並依 release.json 下載九市公開資料包到 dist/data（需要網路，檔案較大）
npm run build

npm run dev:worker   # 終端機 1：本機 Worker，http://127.0.0.1:8787
npm run dev          # 終端機 2：Vite，http://127.0.0.1:5173（/api 與 /data 轉送到本機 Worker）
```

開啟 <http://127.0.0.1:5173/>。介紹頁在 `/intro.html`。

注意事項：

- `data/raw/`、`dist/data/` 等資料產物不進 Git，需用上述指令或下方腳本重建。
- 資料包下載失敗、或只想改介面時，可用 `npm run build:frontend` 只建置前端；此時地圖沒有資料包，只有底圖與介面。
- 想驗證建置結果時，請用 `vite build --outDir <暫存資料夾>`，不要直接 `vite build`：後者會清掉 `dist/data`，執行中的本機服務會壞掉。
- **回饋按鈕在沒有設定 secrets 的環境（本機、PR 預覽站）送出會回 503**，這是設計：它需要 Turnstile 與 GitHub 的 secrets，只設定在正式環境。

### 本機底圖預覽（選用）

在專案根目錄建立 `.env.local`（已被 Git 忽略），加入下列設定後重啟 Vite；移除變數即回到空白底圖。

```dotenv
VITE_DEV_BASEMAP_URL=/data/cache/scaffold-and-cicd-1.2/taipei-20261206-z15.pmtiles
```

## 常用指令

| 指令 | 用途 |
| --- | --- |
| `npm run typecheck` | TypeScript 型別檢查 |
| `npm test` | Vitest 單元與整合測試（`tests/`） |
| `npx playwright test` | Playwright 端對端測試（`e2e/`），預設啟動 `npm run dev`；需先 `npx playwright install`。**目前不在 CI 內執行** |
| `npm run build` | 建置前端到 `dist/`，並依 `release.json` 同步各城公開資料包 |
| `npm run build:frontend` | 只建置前端，不同步資料包 |
| `npm run sync:public-release` | 只同步公開資料包 |
| `npm run check:public-output` | 嚴格公開閘門：欄位白名單、單檔小於 25 MiB、各城額度 |
| `npm run check:local-output` | 本機成品檢查（允許 `local-only/`，仍禁止交易編號與憑證） |
| `npm run check:assets` | 靜態資產大小與分片雜湊 |
| `npm run prepare:local-release` | 本機備有 `data/raw/` 時，組裝完整本機版 |
| `npm run prepare:public-release[:<city>]` | 重新打包公開資料包。`<city>` 為 `newtaipei`、`taoyuan`、`taichung`、`tainan`、`kaohsiung`、`hsinchucity`、`hsinchucounty`、`keelung`，不帶城市則為臺北 |

## 專案結構

| 路徑 | 內容 |
| --- | --- |
| `src/` | 前端（React＋TypeScript）。`TaipeiMap.tsx` 是地圖主元件；`livabilityScore.ts` 與 `locationMeasure.ts` 是評分與量測邏輯（建置端與前端共用）；`cityConfig.ts` 登記九市設定 |
| `src/store/` | Zustand 狀態與 URL 同步 |
| `src/analytics/`、`src/consent/` | 匿名使用統計的事件定義與上報、同意橫幅與撤回；Worker 端見 `worker/analytics.ts` |
| `src/intro/`、`intro.html` | 介紹頁（GSAP＋Three.js），與地圖頁分開建置 |
| `src/styles/` | 設計 token 與全域樣式 |
| `worker/` | Cloudflare Worker（Hono）：頁面路由、圖層 manifest、PMTiles Range 讀取、WMS 代理、回饋 API |
| `scripts/` | 資料轉換、評分重算、資料包組裝與公開閘門 |
| `tests/`、`e2e/` | Vitest 測試、Playwright 端對端測試 |
| `release.json` | 九市資料包登記（releaseId、下載網址、SHA-256、大小額度） |
| `docs/` | 資料來源、開發紀錄、規格、研究與驗收報告，見〈[文件索引](#文件索引)〉 |

## 技術與部署

React 19、TypeScript、Vite、MapLibre GL JS、Zustand；後端是 Cloudflare Workers（Hono）搭配靜態資產。

| 路徑 | 處理者 |
| --- | --- |
| `/`、`/map`、`/intro`、`/sources`、`/privacy` | Worker 回應對應頁面。根網址預設是介紹頁，帶有地圖參數的舊連結則直接進地圖 |
| `/api/layers?city=<id>` | 回傳該城的圖層 manifest |
| `/api/feedback` | `POST`，驗證 Turnstile 後開 GitHub issue |
| `/api/e` | `POST`，匿名使用統計事件（需使用者同意；驗證後寫入 Analytics Engine） |
| `/api/wms/gsmma` | 地調所 WMS 代理 |
| `/api/health` | 健康檢查 |
| `/data/*/*.pmtiles` | Worker 處理單片與跨片 Range 讀取 |
| 其他靜態檔 | 由 `assets` 綁定直接回應 |

- **資料版本**：`release.json` 為每個城市登記獨立的 `releaseId`、公開資料包網址與 SHA-256，以及資料包大小額度。底圖 PMTiles 切成每片小於 25 MiB 的版本化分片。
- **分支流程**：功能分支從 `develop` 切出，PR 一律開向 `develop`；在 Cloudflare 的 develop 預覽站（`https://develop-taiwan-house-check.avthing.workers.dev`）確認後，維護者再開 `develop` → `main` 的發版 PR。`main` 受保護：必須走 PR、通過檢查「Validate, Build and Check Assets」，禁止強推與刪除。細節見 [`CONTRIBUTING.md`](CONTRIBUTING.md)。
- **CI**：[`.github/workflows/ci.yml`](.github/workflows/ci.yml) 在 PR 與 push 到 `main` 時執行 `npm ci`、typecheck、test、build、`check:public-output`、`check:assets`。它只驗證，不部署，也不持有任何 Cloudflare 憑證。
- **部署**：由 Cloudflare Workers Builds（Git 整合）負責。合併到 `main` 後自動建置與部署，`develop` 與每個 PR 都會自動產生預覽版。**嚴禁手動部署**（包含 `wrangler deploy`）；回滾使用 `git revert`。
- **免費額度**：目前跑在 Workers Free 方案，限制見 [Workers 限制](https://developers.cloudflare.com/workers/platform/limits/) 與[靜態資產限制](https://developers.cloudflare.com/workers/static-assets/billing-and-limitations/)。經 Worker 的 PMTiles Range 讀取會逐次計額。

## 資料與免責

僅使用政府公開資料與具開放授權的資料（OpenStreetMap 為 ODbL），**不爬取任何第三方網站，也不使用民間資料 API**。公開輸出只含去識別欄位：不含交易編號、備註原文與完整地址，由 `scripts/public-output-gate.ts` 以欄位白名單把關。下載的原始檔只放在被 Git 忽略的 `data/raw/`。

逐項資料集連結、逐城來源、版本日期、授權與評估後暫不採用的資料，見 [`docs/data-sources.md`](docs/data-sources.md)。

使用限制：

- 液化為初級潛勢，**不可用於個案設計**；淹水潛勢僅供防救災，不可作土地使用管制判定。
- OSM 來源的圖層覆蓋不完整，**缺漏處不代表不存在**；加油加氣站亦非完整名單。
- 門牌位置僅供定位參考；YouBike 不代表當下可借可還。
- 基地台與特種行業因沒有合法公開座標資料而不收錄。
- 地圖須標示「© OpenStreetMap contributors」、Protomaps 與 ESA WorldCover。

已知限制：

- 地圖字型與圖示目前在執行時向 Protomaps 官方資產網址（`protomaps.github.io/basemaps-assets`）請求，尚未自行託管。
- 網頁字型（Noto Sans TC、IBM Plex Mono）目前由 Google Fonts（`fonts.googleapis.com`、`fonts.gstatic.com`）載入，尚未自行託管。
- 各城資料完整度不同，例如部分城市缺少門牌檔，逐棟成交與評分就會受限；沒有資料時介面會標示，不會以其他資料冒充。

## 文件索引

| 文件 | 內容 |
| --- | --- |
| [`CHANGELOG.md`](CHANGELOG.md) | 每個版本的使用者變化；版本與 tag 規則 |
| [`CONTRIBUTING.md`](CONTRIBUTING.md) | 如何回報問題、提交程式、貢獻資料與提 PR，每個 PR 都要遵守的規則 |
| [`DISCLAIMER.md`](DISCLAIMER.md) | 免責聲明與資料來源授權標示 |
| [`docs/data-sources.md`](docs/data-sources.md) | 實際採用的資料來源、逐城明細、臺北原始檔 SHA-256 |
| [`docs/UI-GUIDELINES.md`](docs/UI-GUIDELINES.md) | 風格與操作一致性規範（改介面前必讀） |
| [`docs/analytics-events.md`](docs/analytics-events.md) | 匿名使用統計的事件白名單與欄位 |
| [`docs/dev-log/`](docs/dev-log) | 各功能的開發紀錄與決策（按日期分資料夾） |
| [`docs/research/`](docs/research) | 底圖授權與大小實測、POI 盤點、事前資料調查（歷史） |
| [`docs/test-reports/`](docs/test-reports) | 驗收報告 |

## 授權

程式碼採 [MIT 授權](LICENSE)。各資料集適用其來源所列的授權條款，見 [`docs/data-sources.md`](docs/data-sources.md)。

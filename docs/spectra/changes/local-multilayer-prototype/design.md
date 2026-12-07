## Context

專案是「台北市買房環境查詢地圖」（React + TypeScript + Vite + MapLibre，Cloudflare Workers 靜態資產加 Hono Worker，GitHub Actions 部署）。2026-12-07 Barry 決定本機優先：先跑通多層疊圖，上線、額度、授權留後。實作由 agy（Gemini 4 Neon high，Herdr 分頁 t7k）依 Claude（t7j）撰寫的任務書完成，Claude 每批獨立重跑 `tsc`、`vitest`、`vite build`、閘門與截圖驗收。任務書與驗收報告存於 `docs/dev-log/2026-12-07-agy/`（agy-task-*.md、agy-report-*.md），本 change 的證據欄位指向它們。

本地服務：Vite `http://127.0.0.1:5173/`，Worker `http://127.0.0.1:8787/api/health`。`npm run prepare:local-release` 組裝 `dist/data/taipei-20261206/`，`npm run check:local-output` 以 `--allow-local-only` 檢查。

## Goals / Non-Goals

**Goals:**

- 本機可操作：地調所斷層與液化 WMS、臺北市淹水三情境、行政區界與區均價卡片、離線地址搜尋、逐棟成交標記與明細、金額與房屋類型篩選。
- 資料全部可由腳本從公開來源重建（README「資料來源」記錄來源與 SHA-256），不手動編輯產物。
- 前端在縮放、平移與篩選時維持順暢，且不產生第三方執行期請求（地圖底圖、WMS 皆走同源）。

**Non-Goals:**

- 公開上線與授權：逐筆成交與門牌因內政部再散布條款未確認，全部放在 `local-only/`，公開輸出閘門預設拒絕。
- 分類功能列的完整點位圖層與評分（見 `livability-categories-score`）。
- 其他縣市（見 `multi-city-rollout`）。

## Decisions

### 本機優先，上線任務延後而非取消

`scaffold-and-cicd` 的 3.3（免費額度驗證）、2.4 至 2.6（部署與 Secrets）、3.4（分支保護）延後。原因：Barry 明確要求不要被上限綁住進度。重新啟動條件：本機 UX 驗收通過，且 Barry 提供 `CLOUDFLARE_API_TOKEN` 與 `CLOUDFLARE_ACCOUNT_ID` 到 GitHub Secrets。Cloudflare 一律走 GitHub 觸發部署，不得手動部署。

### 逐筆成交只存在 `local-only/`

`scripts/public-output-gate.ts` 拒絕原始、地址、逐筆交易欄位；`dist/data/<release>/local-only/` 預設回報 `LOCAL_ONLY_PRESENT`，只有 `--allow-local-only` 或 `npm run check:local-output` 放行。`search/`（門牌與路名索引）因門牌位置資料有授權證據而有狹窄例外。輸出欄位以白名單列舉，備註與編號原文一律不輸出，僅輸出固定列舉標籤（`增建`、`陽台外推`）。

### 地調所 WMS 走同源白名單代理加邊緣快取

上游只支援 EPSG:4326（緯度在前）、無 CORS、每圖磚約 0.7 秒。`/api/wms/gsmma` 固定主機、白名單三個圖層（`WMS/25K_Geomap_fault_2021`、`WMS/Sensitive_area_fault`、`WMS/Geomap_Envi_Soil_liquefatcion_2021`），使用 512 px 圖磚並以 `caches.default` 快取 24 小時。實測首次載入 3.1 秒降至 1.28 秒，快取命中 16 毫秒。活動斷層地質敏感區在臺北與新北來源本身無資料，圖層說明明示「本區無劃設」而不是空白。

### 地址到門牌座標的離線串接

實價登錄的地址以 `addressNormalize` 正規化後對臺北市門牌位置（TWD97 TM2 轉 WGS84，251,759 個唯一門牌）比對。近 4 季 8,469 筆有效住宅交易中 8,463 筆比對成功（99.93%），聚合為 6,724 棟，單棟最多 26 筆交易。預售屋（約 4,328 筆）因無屋齡與完整地址，略過並於報告記錄。

### 價格呈現規則

- 區均價：樣本數少於 30 的行政區不顯示均價（`MIN_RELIABLE_DISTRICT_SAMPLES`）；12 區近 4 季對前年同期皆為正成長（約 +2.09% 至 +11.67%）。
- 建物色階：以近 4 季非特殊交易的 6 等分位，取整至 5 萬，切點 `[55, 65, 75, 90, 105]`；區均價仍用既有 5 級色階，兩者刻意分開。
- 特殊交易：只把關係人、急買急賣、債權債務、法拍、毛胚、瑕疵、預售、合建等顯著偏離者算特殊（18.23% 列，原先 53.70% 因把增建與陽台外推當特殊而過度排除）。整棟皆特殊時仍顯示灰色 `※` 價格與提示，不顯示「特殊交易」字樣。

### 依縮放分層，避免 DOM 上限

縮放門檻集中於 `src/districtCardConfig.ts` 與 `src/buildingPointsTypes.ts`：

| 縮放 | 呈現 |
| --- | --- |
| 小於 13 | 12 區均價卡片（預設初始縮放 12.5，無重疊） |
| 13 至 14.5 | GeoJSON 叢集（`clusterMaxZoom: 14`、`clusterRadius: 48`），泡泡顯示棟數，顏色依平均單價 |
| 14.5 以上 | WebGL symbol 圖示，5 種建物型態乘 5 種屋齡共 25 種，點擊開明細 |
| 16 以上 | 貪婪法避讓的 DOM 價格標籤，筆數多者優先 |

### 篩選在前端重算，不重新請求

`src/priceFilter.ts` 在記憶體中對交易層級做金額（總價或單價，端點含）篩選、對棟層級做房屋類型多選，並重算最近成交、筆數與 12 區均價；篩選條件存 `localStorage` 並防呆還原。明細面板仍列出全部交易，不在範圍者淡化並標示「不在篩選範圍」。

### 範圍變更：總分改為需求

原 `price-layer`、`risk-layers` 規格把「總分」列為非目標。2026-12-07 Barry 要求點開建物後顯示成交均價與各面向評分及總分（交通、醫療、生活機能、公園為加分，自然災害與嫌惡設施為扣分）。此項由 `livability-categories-score` 承接，並一律標示為「參考分數」。

## Implementation Contract

- Behavior: 開啟 `http://127.0.0.1:5173/` 可看到滿版地圖、左側五分類功能列與抽屜；勾選圖層即疊加；縮放與篩選如上表。
- Interface / data shape: 圖層清單由 `/api/layers`（zod 驗證的 manifest）提供；`/api/wms/gsmma` 接受固定白名單圖層；`/data/<release>/*.pmtiles` 支援 Range（206/416）；價格資料為 `local-only/price-points/<district>.geojson` 加 `index.json`，每棟欄位為 id、address、district、count、nonSpecialCount、avgUnitPriceWan、buildingType、buildingCategory、totalFloors、hasElevator、builtYearMonth、ageYears、ageTier、latest、latestAny、transactions；每筆交易欄位為 date、floor、totalFloors、buildingType、buildingCategory、hasElevator、builtYearMonth、totalPriceWan、unitPriceWan、areaPing、ageYears、hasParking、parkingType、special、tags。
- Failure modes: 上游 WMS 失敗回 502 並在圖層說明顯示；非白名單圖層回 400；無符合篩選的交易顯示提示而非空白；比對不到門牌的交易（0.07%）不出現在地圖上。
- Acceptance criteria: `npx tsc --noEmit` 0 錯誤；`npx vitest run` 全過（17 檔 146 測試，截至 2026-12-07 21:57）；`npx vite build --outDir <暫存>` 成功；`npm run check:local-output` 通過；篩選結果與原始 CSV 獨立腳本一致（總價 2,000 至 3,000 萬為 1,731 棟、1,985 筆；只選公寓為 2,528 棟）。
- Scope boundaries: 不改 `.github/workflows/ci.yml` 的部署段、不碰 Cloudflare 帳號、不 commit 原始資料與 `local-only/` 產物。

## Risks / Trade-offs

- 公開發布前必須確認內政部實價登錄再散布條款，否則逐筆資料只能留在本機。降級方案：只發布區級聚合。
- 逐棟資料量大（6,724 棟、12 區分檔）；上線時須重新驗證 Workers 免費額度與資產檔數（`scaffold-and-cicd` 3.3）。
- 建物色階切點取自單季樣本，換期時須重算並更新 `BUILDING_UNIT_PRICE_CUTS`。
- 圖層說明與圖例文字在縮放分層調整後可能不同步，需在驗收時人工比對。

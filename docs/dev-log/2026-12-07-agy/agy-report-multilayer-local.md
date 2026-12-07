# 第二批實作報告：本機多層疊圖（斷層、液化、淹水、實價區級）與圖層面板

- 專案：`C:\Users\s8130\Documents\code\taiwan-house-check`
- 整體結論：**四個資料圖層全部使用政府公開真實資料**（無任何合成資料替代），零新增 npm 依賴；全套型別檢查、12 檔 113 個測試、建置、`npm run check:public-output` 與瀏覽器 7 組（共 8 張）疊圖截圖全部實測通過。
- 截圖資料夾：`C:\Users\s8130\AppData\Local\Temp\claude\s\299385721659\scratchpad\agy-shots\`

---

## 1. 四層與面板實作狀態與驗收摘要

### 3.1 圖層面板與 manifest 串接
- **狀態**：完成（真實 manifest 驅動）
- **新增／修改檔案**：
  - `src/layerTypes.ts`（新增）：面板群組定義（「淹水潛勢」「斷層與土壤液化」「實價登錄」）、圖例色票與可用狀態判定。
  - `src/LayerPanel.tsx`（新增）：仿 NCDR 災害潛勢地圖的可摺疊圖層面板，支援獨立勾選、多層同時疊加、透明度滑桿、「說明」展開（來源名稱、授權、來源更新日期、用途限制、覆蓋範圍）、圖例、淹水情境下拉、以及 `unavailable`／`unknown` 停用勾選並顯示原因。
  - `src/TaipeiMap.tsx`、`src/styles.css`：整合面板與多層疊圖管線（固定 Z-order：底圖 → 實價區級 → 液化 → 斷層敏感區 → 淹水 → 活動斷層線）及行政區實價點擊／滑過摘要卡。
  - `worker/manifest.ts`：向後相容擴充 `title`、`group`、`scenarios` 選填欄位，允許 `serviceType === 'wms'` 使用同源代理 `/api/wms/gsmma?...` 並驗證 `scenarios[].dataUrl`。
  - `tests/LayerPanel.test.tsx`（新增）：驗證群組折疊、獨立切換、不可用圖層禁用與原因顯示、說明展開（含法定用途限制）與情境切換。
- **驗收輸出**：`tests/LayerPanel.test.tsx` 1/1 通過，`tests/TaipeiMap.test.tsx` 5/5 通過，`tests/manifest.test.ts` 12/12 通過。

### 3.2 斷層與土壤液化（經濟部地調所 WMS 疊圖）
- **狀態**：完成（**真實資料**）
- **GetCapabilities 實測結果**：
  - 服務版本：`WMS 1.3.0`，官方僅支援 `EPSG:4326`（lat,lon 軸序），不支援 `GetLegendGraphic`（已改以面板自繪圖例：液化紅／黃／綠、斷層紅色虛線、敏感區橘紅邊框）。
  - 選用三個實際圖層代碼（注意液化官方拼字為 `liquefatcion`）：
    1. `WMS/25K_Geomap_fault_2021`（1/25,000_臺灣活動斷層分布圖(含名稱)_2021）
    2. `WMS/Sensitive_area_fault`（活動斷層地質敏感區；台北市目前無公告山腳斷層敏感區，面板以「部分可用」明示）
    3. `WMS/Geomap_Envi_Soil_liquefatcion_2021`（初級土壤液化潛勢_2021；`usageNotice` 含「不可用於個案設計」）
- **新增／修改檔案**：
  - `worker/wms-proxy.ts`（新增）：同源代理 `/api/wms/gsmma`，主機硬編碼為 `https://geomap.gsmma.gov.tw/mapguide/mapagent/mapagent.fcgi`，嚴格白名單 3 個圖層與 11 個 GetMap 參數，自動將 MapLibre 的 `EPSG:3857` BBOX 換算為上游接受的 `EPSG:4326` lat,lon 軸序，拒絕非白名單圖層／非 `GetMap`（403）與非白名單參數／主機（400），且完全不轉發請求端 `Cookie` 與 `Authorization`。
  - `worker/index.ts`：掛載 `GET /api/wms/gsmma`。
  - `tests/wms-proxy.test.ts`（新增）：13 項安全與座標轉換測試。
- **驗收指令與輸出摘要**：
  - `tests/wms-proxy.test.ts`：13/13 通過。
  - 本機 Worker 實測 curl：
    ```text
    HEALTH: 200
    LAYERS: 200 application/json 7159B
    WMS_FAULT: 200 image/png 7370B
    WMS_LIQUEFACTION: 200 image/png 15083B
    WMS_BLOCKED_LAYER: 403
    ```

### 3.3 淹水潛勢（臺北市降雨積水模擬圖 121550 KML → 靜態 GeoJSON）
- **狀態**：完成（**真實資料**）
- **新增／修改檔案**：
  - `scripts/convert-flood-kml.ts`（新增）：純 TypeScript 解析 KML `<Placemark>`、`<SimpleData>` 與 `<Polygon>`（含外環與內環洞），座標取至小數第 6 位（約 0.1 m 精度），保留原始公尺深度級別（`0.15m_0.30m`、`0.30m_0.50m`、`0.50m_1.00m`、`1.00m_2.00m`、`Above 2.00m`）與 `mm/h` 降雨單位，依情境各輸出獨立 GeoJSON，不需簡化幾何即可流暢繪製。
  - `scripts/assemble-release-assets.ts`、`scripts/public-output-gate.ts`：整合進 `prepare:local-release` 與公開欄位白名單；`usageNotice` 明確寫出「僅供防救災，不可作土地使用管制判定」並註明來源不顯示 0.15 m（15 cm）以下範圍。
  - `tests/flood-kml.test.ts`（新增）：2 項小型 KML fixture 測試。
- **驗收指令與輸出摘要**：
  - `tests/flood-kml.test.ts`：2/2 通過。
  - 真實 KML 轉換結果（`node scripts/convert-flood-kml.ts data/raw/flood/112 ...`）：
    - `78_8mm`（`78.8mm_hr` → `flood-78.8mm.geojson`）：3 深度級別（`0.15m_0.30m`, `0.30m_0.50m`, `0.50m_1.00m`），**1,945** 個多邊形，333,725 bytes
    - `100mm`（`100mm_hr` → `flood-100mm.geojson`）：4 深度級別（含 `1.00m_2.00m`），**7,330** 個多邊形，1,254,029 bytes
    - `130mm`（`130mm_hr` → `flood-130mm.geojson`）：5 深度級別（含 `Above 2.00m`），**29,738** 個多邊形，5,259,683 bytes

### 3.4 實價登錄區級均價（內政部批次開放下載 + 國土測繪中心 7441 區界）
- **狀態**：完成（**真實資料**；內政部 `Download?type=zip&fileName=lvr_landcsv.zip` 免登入免驗證碼直接下載，且國土測繪中心 7441 區界為 TWD97 經緯度 SHP，純 TypeScript 解析零新依賴）
- **新增／修改檔案**：
  - `scripts/read-taipei-districts.ts`（新增）：純 Node `Buffer` 解析 `TOWN_MOI_1140318.shp` + `.dbf`（UTF-8），擷取臺北市 12 行政區 MultiPolygon 並符合 GeoJSON 右手法則。
  - `scripts/aggregate-district-prices.ts`（新增）：
    - 住宅篩選：`交易標的` 限 `房地(土地+建物)` 與 `房地(土地+建物)+車位`，`主要用途` 限 `住家用`／`國民住宅`／`集合住宅`（排除純車位、純土地、商辦、商業用、停車空間等）。
    - 單價換算：`元／坪 = 元／平方公尺 × 3.305785`（亦計算 1 位小數「萬元／坪」）。
    - 異常值排除：排除單價缺失／非正數，以及 `< 150,000 元／坪`（15 萬以下）或 `> 4,000,000 元／坪`（400 萬以上）之極端異常值。
    - 只輸出 12 區去識別彙總 GeoJSON（屬性僅含 `district`、`avgPricePerPing`、`avgPriceWanPerPing`、`sampleCount`、`period`、`unit`），**絕不含任何地址、門牌、交易編號或列級欄位**。
  - `tests/district-price.test.ts`（新增）：2 項合成 CSV fixture 測試，驗證篩選、換算、異常排除與零列級外洩。
- **驗收指令與輸出摘要**：
  - `tests/district-price.test.ts`：2/2 通過。
  - 真實資料彙總結果（原始 260 筆 → 排除非住宅 73 筆 → 有效住宅 187 筆，涵蓋期間 `2020-08～2026-10`，12 區完整輸出 338,460 bytes）：
    - 中正區 122.6 萬/坪（4 筆）、大安區 118.4 萬/坪（27 筆）、南港區 104.4 萬/坪（15 筆）、松山區 93.1 萬/坪（21 筆）、中山區 89.9 萬/坪（15 筆）、內湖區 82.7 萬/坪（14 筆）、信義區 79.1 萬/坪（10 筆）、北投區 73.8 萬/坪（30 筆）、士林區 72.6 萬/坪（14 筆）、大同區 68.2 萬/坪（4 筆）、文山區 65.1 萬/坪（20 筆）、萬華區 58.2 萬/坪（13 筆）。

### 全域測試與公開輸出閘門
- `npm run typecheck`：退出碼 `0`
- `npm test`：12 個測試檔、113 個測試全部通過
- `npm run build`：退出碼 `0`
- `npm run check:public-output`（檢查組裝後的 `dist/data/taipei-20261206`）：
  ```json
  {"ok":true,"checkedFiles":8,"approvedFileCount":8,"totalBytes":33685646,"violationCodes":[],"violations":[]}
  ```

### 瀏覽器實測截圖（agent-browser，1440×900，均已肉眼核對）
1. `01-initial.png`：開啟 `http://127.0.0.1:5173/` 顯示臺北市真實向量底圖（含道路、河川與繁中地名），左上「圖層套疊」面板呈「已啟用 0 層」，完整列出「淹水潛勢」「斷層與土壤液化」「實價登錄」三群組與降雨情境下拉選單。
2. `02-fault-only.png`：勾選「1/25,000 臺灣活動斷層分布圖」後，西北側關渡／北投沿線清晰繪出紅色虛線與「山腳斷層」字樣，面板展開透明度 95% 滑桿與紅色虛線圖例。
3. `03-liquefaction-only.png`：勾選「初級土壤液化潛勢」後，臺北盆地（社子、三重蘆洲、雙連、中山、大同、內湖、萬華等區域）精準疊上紅／黃／綠三級液化潛勢色塊，面板呈現高／中／低三色圖例與透明度 72% 滑桿。
4. `04a-flood-78.8mm.png`：勾選「臺北市降雨積水模擬圖」並選「時雨量 78.8（mm/h）」，關渡、社子與市區雙連／中山一帶出現局部藍色點狀積水範圍，面板顯示公尺原級別圖例與「來源不顯示 0.15 m（15 cm）以下積水範圍」。
5. `04b-flood-130mm.png`：不重載頁面改選「時雨量 130（mm/h）」，關渡、北投、社子、大同、中山、松山、大安、文山等處藍紫色積水區域明顯擴大且深淺分級清楚。
6. `05-district-price.png`：勾選「臺北市各行政區住宅均價」後，臺北市 12 區依 5 級色階著色（中正／大安紅、南港橘、中山／內湖／松山黃、士林／北投／信義／文山／大同綠、萬華淺綠），面板圖例標示「萬元／坪、期間 2020-08～2026-10、樣本數 187 筆」，點擊大安區後右上角彈出摘要卡顯示「臺北市大安區 118.4 萬元／坪・樣本數 27 筆」。
7. `06-all-layers.png`：同時啟用全部 5 個疊加圖層（淹水 130 mm/h、活動斷層、斷層敏感區、初級土壤液化、實價區級），畫面上清楚並存山腳斷層紅虛線、盆地紅黃綠液化區、藍紫積水點與 12 行政區實價著色及大安區摘要卡。
8. `07-layer-info.png`：取消所有勾選後地圖即刻恢復乾淨底圖，點開「臺北市降雨積水模擬圖」的「說明」抽屜，完整展開用途限制（「僅供防救災，不可作土地使用管制判定」）、覆蓋範圍、包含／不包含項目、資料來源連結、授權 `OGDL-Taiwan-1.0` 與更新日期 `2023-12-31`。

---

## 2. 資料來源清冊（實際網址、下載日期、SHA-256、授權與更新日期）

| 圖層／資料 | 實際來源網址 | 下載／查核日期 | 原始檔 SHA-256 | 授權 | 來源更新日期／版本 |
| --- | --- | --- | --- | --- | --- |
| 地調所 WMS（活動斷層、敏感區、初級液化） | `https://geomap.gsmma.gov.tw/mapguide/mapagent/mapagent.fcgi?SERVICE=WMS&VERSION=1.3.0&REQUEST=GetCapabilities`（資料集 `https://data.gov.tw/dataset/5976`、`https://data.gov.tw/dataset/28708`） | 2026-12-07 | 即時 WMS 圖磚（無靜態原檔） | OGDL-Taiwan-1.0 | 斷層／液化 2021 版；敏感區依 WMS 1.3.0 即時公告 |
| 淹水潛勢 78.8 mm/h | `https://data.taipei/api/dataset/fa1e8012-ebb4-473b-888e-97f9a9ce365e/resource/173adcbe-0f2e-4941-b2bc-127c09db0391/download`（資料集 `https://data.gov.tw/dataset/121550`） | 2026-12-07 | `57678962de4940b705778958a0bb9702b99613e108164a2daf22e33b8a3cfbea` | OGDL-Taiwan-1.0 | 112 年更新版（2023） |
| 淹水潛勢 100 mm/h | `https://data.taipei/api/dataset/fa1e8012-ebb4-473b-888e-97f9a9ce365e/resource/4b14c3a0-fcf2-48d4-9c93-e27784cae29d/download`（資料集 `https://data.gov.tw/dataset/121550`） | 2026-12-07 | `7371234d7277fe321167f61282ad602cd52012bb2f81c26e8ecdd60c3ac527d7` | OGDL-Taiwan-1.0 | 112 年更新版（2023） |
| 淹水潛勢 130 mm/h | `https://data.taipei/api/dataset/fa1e8012-ebb4-473b-888e-97f9a9ce365e/resource/2954e8d4-cb67-40c9-8ab8-019ad10b758e/download`（資料集 `https://data.gov.tw/dataset/121550`） | 2026-12-07 | `d3035877420759139b1cbc8f0ab16db795558224e95ca4fc871baef870ba2725` | OGDL-Taiwan-1.0 | 112 年更新版（2023） |
| 內政部實價登錄批次開放下載 | `https://plvr.land.moi.gov.tw/Download?type=zip&fileName=lvr_landcsv.zip`（下載頁 `https://plvr.land.moi.gov.tw/DownloadOpenData`） | 2026-12-07 | `516b0bd1150d878594fa4cd619bb7a5db971a5d284f135cf2f06a1484df22e4f` | OGDL-Taiwan-1.0（見開放資料頁） | 當期發布（內含交易期間 `2020-08～2026-10`） |
| 國土測繪中心 鄉鎮市區界線(TWD97經緯度) | `https://www.tgos.tw/tgos/VirtualDir/Product/3fe61d4a-ca23-4f45-8aca-4a536f40f290/鄉(鎮、市、區)界線1140318.zip`（資料集 `https://data.gov.tw/dataset/7441`） | 2026-12-07 | `c5dc6c0f9a8cc1aad6758a0a6fb81b203718b37f42c5aa8e684262ca24a7d9dd` | OGDL-Taiwan-1.0 | 2025-03-18（1140318） |

> 所有下載原始檔均存放於被 `.gitignore` 忽略的 `data/raw/`（`data/raw/flood/112/`、`data/raw/price/moi/latest/`、`data/raw/boundaries/7441/`），絕不進入 Git 或 `dist/`。

---

## 3. 本機啟動步驟（從零開始到看到四層疊圖）

目前 `dist/data/taipei-20261206/` 已組裝完成；若從乾淨狀態開始或重新執行過 `npm run build`：

1. 確認本機原始快取檔存在：
   - 底圖：`data/cache/scaffold-and-cicd-1.2/taipei-20261206-z15.pmtiles`
   - 淹水 KML：`data/raw/flood/112/flood-{78.8,100,130}mm.kml`
   - 實價 CSV：`data/raw/price/moi/latest/extracted/a_lvr_land_a.csv`
   - 區界 SHP：`data/raw/boundaries/7441/extracted/TOWN_MOI_1140318.{shp,dbf}`
2. 建置前端並組裝本機 release 靜態資產：
   ```sh
   npm run build
   npm run prepare:local-release
   ```
3. 在兩個終端機分別啟動本機 Worker 與 Vite 開發伺服器：
   ```sh
   npm run dev:worker   # http://127.0.0.1:8787
   npm run dev          # http://127.0.0.1:5173
   ```
4. 瀏覽器開啟 `http://127.0.0.1:5173/`，使用左上「圖層套疊」面板勾選淹水（可下拉切換 78.8 / 100 / 130 mm/h）、活動斷層、斷層地質敏感區、初級土壤液化、實價區級均價並調整透明度，點擊行政區即可查看均價與樣本數。

---

## 4. `git status --short` 完整輸出

```text
 M README.md
 M docs/spectra/changes/scaffold-and-cicd/tasks.md
 M package.json
 M release.json
 M src/TaipeiMap.tsx
 M src/styles.css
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
?? docs/spectra/changes/price-layer/
?? docs/spectra/changes/risk-layers/
?? scripts/
?? src/LayerPanel.tsx
?? src/layerTypes.ts
?? tests/LayerPanel.test.tsx
?? tests/ci-workflow.test.ts
?? tests/district-price.test.ts
?? tests/flood-kml.test.ts
?? tests/pmtiles-range.test.ts
?? tests/public-output-gate.test.ts
?? tests/release-assets.test.ts
?? worker/pmtiles-range.ts
?? worker/shard-manifest.ts
?? worker/wms-proxy.ts
```

> 備註：本批未修改 `docs/` 任何檔案（`docs/spectra/changes/scaffold-and-cicd/tasks.md` 為第一批已驗收變更；`risk-layers/`、`price-layer/` 為既有未追蹤規格目錄）。

---

## 5. 偏離任務書之處、`bar-style-ui` 採用紀錄與待 Barry 決定事項

1. **偏離與實測調整**：
   - 無偏離功能目標；實測發現地調所 WMS 1.3.0 上游僅接受 `CRS=EPSG:4326`（lat,lon），故代理路由 `/api/wms/gsmma` 接受前端傳入 `EPSG:3857` 並在 Worker 內精準換算為 `EPSG:4326`（lat,lon）轉發。
   - 依任務書「零不必要依賴」原則，實作純 TypeScript KML 與 ESRI Shapefile/DBF 解析器，**未新增任何 npm 依賴**。
   - 實價登錄單期開放下載資料（`lvr_landcsv.zip`）樣本數為 187 筆住宅交易（部分行政區如中正、大同各 4 筆），涵蓋交易期間為 `2020-08～2026-10`。
2. **`bar-style-ui` 採用與未採用說明**：
   - **已採用**：先摘要再明細（面板與實價卡片先顯示摘要數字／色票，按「說明」展開詳細來源與限制）、局部更新保留使用者狀態（切換液化不動淹水情境，切換情境不重載頁面）、狀態用短文字加顏色（「可用／部分可用／暫停提供」徽章）、窄螢幕友善（可收合面板按鈕與 RWD 媒體查詢）、繁體中文清晰動詞。
   - **未採用**：長時間作業進度條、圖片網格輪播與持久化格式遷移規則（本批介面為即時地圖套疊而非長批次管理或圖片牆，不適用）。
3. **待 Barry 決定事項**：
   - 實價登錄目前使用內政部最新單期批次開放資料（187 筆住宅，部分區 4 筆）；未來正式版是否改併入近 1 年（4 季）歷史開放下載 ZIP 以提高小區樣本穩定度，以及 5 級切點（目前 `<65 / 65–80 / 80–95 / 95–110 / >=110` 萬元／坪）與異常單價門檻（`15 萬～400 萬／坪`）是否核定。
   - 實價登錄開放資料頁面的非專屬授權／再散布條款仍待正式上線前完成法務／主管機關核對（本批僅供本機驗證）。

---

## 6. 對照 `risk-layers` 與 `price-layer` 的 `tasks.md` 涵蓋情形（供派工者勾選參考）

### `docs/spectra/changes/risk-layers/tasks.md`
- `1.1`（WMS 初驗與山腳斷層送件）：**僅部分涵蓋**（已完成 WMS GetCapabilities 實測、三圖層確認與本機 GetMap 代理驗證；不含向主管機關送件與保存送件紀錄）。
- `1.2`（液化台北 SHP 查核／合法 WMS 疊圖）：**僅部分涵蓋**（已完成地調所初級液化 WMS 合法疊圖與未知／限制說明；未另驗證台北 SHP 向量點查詢）。
- `1.3`（北市 121550 KML 驗證與水利署比對）：**僅部分涵蓋**（已完成北市 121550 KML 三情境、深度欄位、公尺單位與免費下載轉換；未核對水利署 25766）。
- `1.4`（斷層 WMS 疊圖與前端固定縮放點查詢）：**僅部分涵蓋**（已完成安全 WMS 疊圖代理；不含前端固定縮放向量點查詢）。
- `1.5`（液化固定 maxzoom 查詢圖磚）：**完全未涵蓋**（本批採 WMS 疊圖）。
- `1.6`（淹水 KML 固定 maxzoom 查詢圖磚）：**僅部分涵蓋**（已完成 KML 轉換原單位／深度／三情境靜態 GeoJSON；未轉固定 maxzoom 查詢圖磚）。
- `1.7`（查收山腳斷層回覆）：**完全未涵蓋**（送件不在本批範圍）。
- `2.1`（Hazard overlays：獨立切換、情境保留、共用 manifest 來源／用途／覆蓋／授權／日期）：**本批功能面已涵蓋**。
- `2.2`（Location hazard summary 點查詢卡片）：**完全未涵蓋**（本批重點為多層疊圖與面板，不含按點風險摘要卡）。
- `2.3`～`2.6`（24 點官方抽樣對照）：**完全未涵蓋**（任務書明列本批不做）。
- `2.7`（Workers Free CPU 查核與量測）：**完全未涵蓋**（任務書明列本批不做額度與上限）。
- `2.8`（Official hazard comparison 與 CI 部署門檻）：**完全未涵蓋**（任務書明列本批不做）。

### `docs/spectra/changes/price-layer/tasks.md`
- `1.1`（實價下載授權送件）：**完全未涵蓋**（任務書明列本批不做送件）。
- `1.2`（成屋欄位與合成測試）：**僅部分涵蓋**（已完成真實成屋 CSV 欄位解析與合成測試；未涵蓋預售屋欄位）。
- `1.3`、`1.7`（TGOS 申請與收件）：**完全未涵蓋**（任務書明列本批不做 TGOS）。
- `1.4`、`1.5`、`2.2`（60 筆門牌地址基準與地理編碼精度）：**完全未涵蓋**（本批採區級彙總，無地址定位）。
- `1.6`（查收免費條款與散布資格）：**完全未涵蓋**（任務書明列本批不做）。
- `2.1`（受限資料輸出契約：下載、清洗、原料只進 `data/raw/price/`、公開閘門防外洩）：**本批功能面已涵蓋**（含單期去重／清洗／排除統計與 `check:public-output` 驗證；尚未做跨期合併去重）。
- `2.3`（三軸固定分箱組合目錄）：**完全未涵蓋**（本批為單一區級均價彙總）。
- `3.1`（區級均價地圖呈現、樣本數與期間顯示）：**僅部分涵蓋**（已完成 12 區 choropleth 5 級著色、圖例、期間、樣本數與點擊／滑過互動；不含年份／總價／屋齡三軸切換）。
- `3.2`、`3.3`（門牌點自繪 SVG 與單棟標籤）：**完全未涵蓋**（本批僅區級）。
- `3.4`（離線地址與地標搜尋索引）：**完全未涵蓋**。
- `3.5`（CI workflow 與大小／檔數上限發布驗收）：**僅部分涵蓋**（`npm run check:public-output` 已驗證零原始檔與零門牌外洩；CI 部署不在本批範圍）。

第 1 輪通過；返工原因屬 其他

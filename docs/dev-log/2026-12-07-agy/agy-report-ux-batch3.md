# 第三批實作報告：滿版地圖、行政區與價格卡片互動、左側抽屜、離線地址搜尋

- 專案：`C:\Users\s8130\Documents\code\taiwan-house-check`
- 整體結論：**全部項目（3.1、3.2b、3.2、3.3、3.4）皆以政府公開真實資料完成**，零新增 npm 依賴；全套型別檢查、14 檔 124 測試、建置、74 檔公開輸出閘門檢查與 7 組（共 9 張）瀏覽器截圖全部通過。
- **常駐服務狀態**：`npm run dev:worker`（`http://127.0.0.1:8787`）與 `npm run dev`（`http://127.0.0.1:5173/`）**目前均維持運作中**，實測回 `200`，Barry 可直接開瀏覽器操作。
- 截圖資料夾：`C:\Users\s8130\AppData\Local\Temp\claude\s\299385721659\scratchpad\agy-shots-3\`

---

## 1. 各項狀態、改動檔案與驗收摘要

### 3.1 滿版版面
- **狀態**：完成
- **改動檔案**：`src/TaipeiMap.tsx`、`src/styles.css`
- **實作重點**：
  - 整個視窗改為 `100vw × 100dvh` 滿版地圖，移除原本外框、外距與大標題列。
  - 原標題縮成左上角浮動品牌徽章並與地址搜尋列並排，隨抽屜開合自動偏移不被遮擋。
  - 「回到台北市」改為右上角縮放控制左側的浮動按鈕；中心座標與縮放資訊置於左下歸屬上方，完全不遮擋右下角 MapLibre／OpenStreetMap／Protomaps／ESA WorldCover 歸屬列。

### 3.2b 實價資料改用近 4 季＋去年同 4 季（YoY）與樣本門檻
- **狀態**：完成（**真實資料**；成功免登入免驗證碼取得 8 季內政部歷史批次 ZIP）
- **改動檔案**：`scripts/aggregate-district-prices.ts`、`scripts/read-taipei-districts.ts`、`scripts/assemble-release-assets.ts`、`tests/district-price.test.ts`
- **實作重點**：
  - 近 4 個完整季（`114S4`、`115S1`、`115S2`、`115S3` → `2025 Q4～2026 Q3`，限定交易日 `2025-10-01`～`2026-09-30`）：原始 22,595 筆 → 排除非住宅 7,672 筆、窗口外舊交易 6,423 筆、異常單價 30 筆、缺單價 1 筆 → **有效住宅 8,469 筆**。
  - 去年同 4 季（`113S4`、`114S1`、`114S2`、`114S3` → `2024 Q4～2025 Q3`，限定交易日 `2024-10-01`～`2025-09-30`）：原始 22,621 筆 → 排除非住宅 8,116 筆、窗口外 6,375 筆、異常單價 28 筆、缺單價 3 筆 → **有效住宅 8,099 筆**。
  - 集中常數：`MIN_RELIABLE_DISTRICT_SAMPLES = 30`（樣本 `< 30` 標示「樣本少，僅供參考」；雙窗口皆 `>= 30` 才輸出 `yoyChangePct`）。
  - 12 行政區均以簡化 Pole of Inaccessibility 算出嚴格位於主多邊形內部的標籤點與 `bbox`，並透過單元測試驗證 12 區內部點 100% 落在各自多邊形內部。

#### 修正後 12 區統計與第二批差異比較
| 行政區 | 第二批（單期 260 筆） | 第三批近 4 季（`2025 Q4～2026 Q3`） | 去年同 4 季（`2024 Q4～2025 Q3`） | 與去年同期（YoY） |
| --- | ---: | ---: | ---: | ---: |
| 大安區 | 118.4 萬/坪（27 筆） | **109.13 萬/坪（1,040 筆）** | 102.77 萬/坪（937 筆） | ▲ +6.20% |
| 中正區 | 122.6 萬/坪（4 筆） | **106.11 萬/坪（512 筆）** | 95.02 萬/坪（424 筆） | ▲ +11.67% |
| 松山區 | 93.1 萬/坪（21 筆） | **94.01 萬/坪（674 筆）** | 85.30 萬/坪（617 筆） | ▲ +10.21% |
| 信義區 | 79.1 萬/坪（10 筆） | **88.20 萬/坪（693 筆）** | 84.57 萬/坪（678 筆） | ▲ +4.30% |
| 中山區 | 89.9 萬/坪（15 筆） | **84.58 萬/坪（957 筆）** | 82.16 萬/坪（985 筆） | ▲ +2.94% |
| 大同區 | 68.2 萬/坪（4 筆） | **80.43 萬/坪（371 筆）** | 75.78 萬/坪（311 筆） | ▲ +6.14% |
| 南港區 | 104.4 萬/坪（15 筆） | **79.87 萬/坪（361 筆）** | 77.17 萬/坪（344 筆） | ▲ +3.50% |
| 內湖區 | 82.7 萬/坪（14 筆） | **72.59 萬/坪（860 筆）** | 71.10 萬/坪（903 筆） | ▲ +2.09% |
| 士林區 | 72.6 萬/坪（14 筆） | **70.20 萬/坪（759 筆）** | 68.54 萬/坪（752 筆） | ▲ +2.42% |
| 萬華區 | 58.2 萬/坪（13 筆） | **63.60 萬/坪（596 筆）** | 58.13 萬/坪（534 筆） | ▲ +9.40% |
| 北投區 | 73.8 萬/坪（30 筆） | **62.77 萬/坪（812 筆）** | 60.46 萬/坪（812 筆） | ▲ +3.82% |
| 文山區 | 65.1 萬/坪（20 筆） | **62.64 萬/坪（834 筆）** | 58.45 萬/坪（802 筆） | ▲ +7.16% |

- **與第二批差異說明**：第二批僅用最新單期（187 筆有效住宅），導致小樣本行政區受極端個案影響劇烈（例如中正 4 筆飆至 122.6 萬、南港 15 筆達 104.4 萬、信義 10 筆偏低至 79.1 萬），且期間因 19 筆舊補登交易被誤拉成 `2020-08～2026-10`。第三批改採近 4 季合併並嚴格排除窗口外紀錄後，各區樣本數介於 361～1,040 筆（全數遠高於 30 筆門檻），區均價排序回歸市場常態（大安 109.13 > 中正 106.11 > 松山 94.01 > 信義 88.20 > 中山 84.58），且可計算精準的 12 區去年同期變動 %。

### 3.2 行政區界與區均價互動卡片
- **狀態**：完成（**真實資料**）
- **新增／修改檔案**：`src/districtCardConfig.ts`（新增）、`src/DistrictPriceCard.tsx`（新增）、`src/TaipeiMap.tsx`、`src/layerTypes.ts`、`src/styles.css`、`tests/ui-interactions.test.tsx`（新增）
- **實作重點**：
  - 獨立圖層 `district-boundary`（「行政區界」）登記於 manifest 並預設開啟，以 2.5px 藍灰線（`#4a6b82`）永久繪製 12 區界線。
  - `district-price` 預設開啟，主視覺為 12 張掛載於區內部點的 MapLibre `Marker` `<button>` 卡片；「區塊著色」改為淡色（opacity 0.35）且預設關閉，可於抽屜內獨立勾選開啟。
  - 滑過／聚焦／觸控點一下卡片時：以 CSS `transform: scale(1.24)` 與 `transition: 220ms ease-out` 放大、提高 `z-index` 不被鄰卡遮住、用 `setFilter` 即時高亮該區輪廓（`#0284c7` 4.5px 線＋淡藍底，不重畫整張地圖），並展開樣本數與「與去年同期 ▲ +x.xx%」。
  - 點擊卡片以 `fitBounds` 動畫飛往該區範圍並保留左側抽屜寬度；zoom `< 10` 或 `> 14` 時卡片自動淡出（常數集中於 `src/districtCardConfig.ts`）；支援 `prefers-reduced-motion` 關閉動畫。
- **Hover 動畫 computed style 實測證據（大安區卡片）**：
  - Hover 前：`transform: "matrix(1, 0, 0, 1, 0, 0)"`, `transitionDuration: "0.22s, 0.22s, 0.22s, 0.22s"`
  - Hover 後：`transform: "matrix(1.24, 0, 0, 1.24, 0, 0)"`, `transitionDuration: "0.22s, 0.22s, 0.22s, 0.22s"`, `isActive: true`

### 3.3 左側抽屜
- **狀態**：完成
- **改動檔案**：`src/LayerPanel.tsx`、`src/styles.css`、`tests/LayerPanel.test.tsx`
- **實作重點**：
  - 最左側 56px 固定功能列附「圖層」按鈕與啟用層數徽章、`aria-expanded`、`aria-controls="layer-drawer"`。
  - 320px 抽屜浮於地圖之上以 `transform: translateX(...)` 250ms 滑出／收回，不推動或縮小地圖。
  - 視窗 `>= 900px` 首次載入預設展開，窄螢幕預設收合，展開狀態存入 `localStorage`（`taiwan-house-check.drawerOpen`）。
  - 內含關閉按鈕與 `Esc` 關閉；收合時加上 `inert`、`aria-hidden="true"` 及內部互動元件 `tabIndex={-1}`，確保不可被 Tab 聚焦。

### 3.4 離線地址搜尋與公開輸出閘門例外
- **狀態**：完成（**真實資料**；臺北市民政局 155472 門牌位置數值資料 2026-12-02 版，全離線分檔查詢，不呼叫外部服務或 Worker 查詢端點）
- **新增／修改檔案**：`src/addressNormalize.ts`（新增）、`src/AddressSearch.tsx`（新增）、`scripts/build-address-index.ts`（新增）、`scripts/public-output-gate.ts`、`worker/manifest.ts`、`tests/address-search.test.ts`（新增）、`tests/public-output-gate.test.ts`
- **實作重點**：
  - 以純 TypeScript GRS80 橫麥卡托反算將 1,159,286 筆 TWD97 TM2 門牌轉為 WGS84，去除樓層／戶別並去重為 **251,759 筆**不重複門牌、**919 條**路街段，輸出 `search/roads.json`（109 KB）與 **64 個分檔** `search/shards/s00.json`～`s63.json`（最大單檔 286 KB）。
  - 座標驗證與異常統計：
    - 「臺北市信義區市府路1號」轉換結果：`25.037523°N, 121.563784°E`（精準落在臺北市政大樓門牌點，符合預期 `~25.0375°N, 121.5645°E`）。
    - 落在臺北市外框（`24.95–25.22°N, 121.45–121.67°E`）以外之筆數：**0 筆**（`excludedOutsideTaipeiBbox: 0`）；無效座標 **0 筆**；缺路名或無法正規化為門牌號 **3,633 筆**（已排除不納入索引）。
  - 搜尋框支援防抖、全形／半形、臺／台、`之`/`-`、中文與阿拉伯數字段、省略縣市與區、最多 8 筆候選、選取後飛到 zoom 17 放標記與 Popup（僅路名飛至路中心 zoom 15.5）、再次搜尋清除舊標記、查無地址顯示「查無此地址（目前僅收錄臺北市門牌）」、索引載入失敗顯示可讀錯誤。
  - 公開輸出閘門新增窄範圍 `search/` 例外：僅允許具備 `address-search` 完整授權（`licenseId`、`licenseUrl`、`sourceVersion`）之 `search/` 索引檔，仍嚴格拒收任何交易價格、交易編號或憑證欄位；非 `search/` 檔案之地址拒收與日誌遮罩完全不變。

### 全域指令與測試輸出摘要
- `npm run typecheck`：退出碼 `0`
- `npm test`：**14 個測試檔、124 個測試全部通過**
- `npm run build`：退出碼 `0`
- `npm run check:public-output`（檢查組裝後的 `dist/data/taipei-20261206`）：
  ```json
  {"ok":true,"checkedFiles":74,"approvedFileCount":74,"totalBytes":43214706,"violationCodes":[],"violations":[]}
  ```

### 瀏覽器實測截圖（agent-browser，1440×900，全部肉眼核對）
1. `01-fullscreen-initial.png`：滿版 100vw×100dvh 臺北市底圖無外框，左側抽屜展開顯示行政區界與實價預設啟用（2 層），12 條藍灰區界與 12 張精巧區均價卡片各自清晰落於區內互不遮擋，左下座標 HUD 浮在右下歸屬列上方無重疊。
2. `02-drawer-closed.png`：點擊抽屜關閉按鈕後抽屜完全收回僅留左側 56px 功能列（徽章顯示 2），頂部標題與搜尋列自動向左對齊，地圖視域完整展開。
3. `03a-before-hover.png`：滑鼠尚未移到大安區卡片前，大安區呈現緊湊小卡「大安區 109.13 萬/坪」與藍灰標準區界線（`transform: matrix(1, 0, 0, 1, 0, 0)`）。
4. `03b-after-hover.png`：滑鼠移到大安區卡片後，卡片以 220ms 動畫放大至 1.24 倍浮於最頂層、大安區輪廓轉為亮藍粗線高亮，並展開「樣本 1,040 筆」與暖紅色「與去年同期 ▲ +6.20%」。
5. `04-click-card-fitbounds.png`：點擊大安區卡片後地圖以 `fitBounds` 縮放至 zoom 13.5 完整框住大安區街廓，中正區與信義區卡片同步清晰可見於兩側。
6. `05a-search-candidates.png`：在上方搜尋框輸入「台北市信義區市府路1號」，立即離線載入對應分檔並列出「臺北市信義區市府路1號（門牌）」與「臺北市信義區市府路（路段中心）」兩筆候選。
7. `05b-search-selected-popup.png`：點選「臺北市信義區市府路1號」後下拉選單收合、地圖飛至 zoom 17（`25.0375°N, 121.5638°E`），紅色地標針精準釘於臺北市政府建築上並展開完整地址與定位參考 Popup，且區均價卡片於高縮放自動淡出。
8. `06-search-not-found.png`：搜尋不存在地址「火星大道999號」，下拉區塊清楚顯示「查無此地址（目前僅收錄臺北市門牌）」。
9. `07-all-overlays-drawer-open.png`：抽屜展開且同時啟用行政區界、實價卡片、淹水 130 mm/h、活動斷層與土壤液化共 5 層，畫面上清楚疊合山腳斷層紅虛線、盆地紅黃綠液化區、藍紫積水範圍、藍灰區界與 12 張區均價卡片。

---

## 2. 本批新增資料來源清冊

| 資料 | 實際下載網址 | 下載日期 | 原始檔 SHA-256 | 授權 | 更新日期／版本 |
| --- | --- | --- | --- | --- | --- |
| 內政部實價登錄 `115S3` | `https://plvr.land.moi.gov.tw/DownloadSeason?season=115S3&type=zip&fileName=lvr_landcsv.zip` | 2026-12-07 | `290dd64e55b81cb7f8011b0433df5b7029ca87a3c77cb4b6d0c503831d2dc6e7` | OGDL-Taiwan-1.0（再散布條款待正式上線前確認） | 115 年第 3 季（2026 Q3） |
| 內政部實價登錄 `115S2` | `https://plvr.land.moi.gov.tw/DownloadSeason?season=115S2&type=zip&fileName=lvr_landcsv.zip` | 2026-12-07 | `6b4c148bad106a235dddf214001d605ff9ffa45ac50561f7125c6d7fa795d4da` | 同上 | 115 年第 2 季（2026 Q2） |
| 內政部實價登錄 `115S1` | `https://plvr.land.moi.gov.tw/DownloadSeason?season=115S1&type=zip&fileName=lvr_landcsv.zip` | 2026-12-07 | `8d0bfbaea4fe56d7aa9876b8d587d51d6f69f3419ba1d4e5bab59ec198fe9fe2` | 同上 | 115 年第 1 季（2026 Q1） |
| 內政部實價登錄 `114S4` | `https://plvr.land.moi.gov.tw/DownloadSeason?season=114S4&type=zip&fileName=lvr_landcsv.zip` | 2026-12-07 | `68315c006fa367834eaacf032ceccb22a114fc8798d87b8dac23cf5eb64030ab` | 同上 | 114 年第 4 季（2025 Q4） |
| 內政部實價登錄 `114S3` | `https://plvr.land.moi.gov.tw/DownloadSeason?season=114S3&type=zip&fileName=lvr_landcsv.zip` | 2026-12-07 | `a3b3b51c7cdc9b9790a51a78f232fb3875ca5e1ff2f12a32644109dd4ba962bc` | 同上 | 114 年第 3 季（2025 Q3） |
| 內政部實價登錄 `114S2` | `https://plvr.land.moi.gov.tw/DownloadSeason?season=114S2&type=zip&fileName=lvr_landcsv.zip` | 2026-12-07 | `9562aa1e268bb13698a3118bfaae366edf4499745a637456a953584e5ed2a23c` | 同上 | 114 年第 2 季（2025 Q2） |
| 內政部實價登錄 `114S1` | `https://plvr.land.moi.gov.tw/DownloadSeason?season=114S1&type=zip&fileName=lvr_landcsv.zip` | 2026-12-07 | `c541074f34f4c5ecde81e4926823d664a9eb9d09c2b020ba7179604c88bdeb2a` | 同上 | 114 年第 1 季（2025 Q1） |
| 內政部實價登錄 `113S4` | `https://plvr.land.moi.gov.tw/DownloadSeason?season=113S4&type=zip&fileName=lvr_landcsv.zip` | 2026-12-07 | `4bb63c1858d5bc6f821280a7d7dfa81b6daefa610e5dc47cb7f4fb53e330b913` | 同上 | 113 年第 4 季（2024 Q4） |
| 臺北市門牌位置數值資料（資料集 155472） | `https://data.taipei/api/dataset/b7c8e724-1e98-45ee-a0bd-f3840623ed97/resource/ce76ca0c-7f94-4935-ab47-1d2a41ca2abb/download`（資料集頁 `https://data.gov.tw/dataset/155472`） | 2026-12-07 | `d9f15cd5e77e19bd21dea5e87876fc140a48248b68c987ce565806effce42beb` | 政府資料開放授權條款第 1 版（OGDL-Taiwan-1.0） | 2026-12-02 版（`臺北市門牌位置數值資料_20261202.CSV`） |

- **座標系統驗證方式**：155472 原始欄位 `橫座標`/`縱座標` 實測為 TWD97 TM2 121° 分帶（EPSG:3826），以臺北市政府門牌「臺北市信義區市府路1號」（`X=306891.63355, Y=2770052.15071`）驗算轉 WGS84 得 `25.037523°N, 121.563784°E`，誤差在 1 公尺內且 1,155,653 筆有效點 0 筆落在臺北市外框之外。
- **「與去年同期」實作結果**：**已完整做到**（8 季官方資料全部免登入下載，12 區當期與去年同期樣本數皆在 311～1,040 筆之間，全數達到 ≥ 30 筆門檻）。

---

## 3. 本機啟動步驟與目前運作狀態

### 本機啟動步驟
1. `npm run build`
2. `npm run prepare:local-release`（輸出兩片底圖、行政區界、8 季實價區均價、3 情境淹水、64 分檔門牌搜尋索引與 `manifest.json` 至 `dist/data/taipei-20261206/`）
3. `npm run dev:worker`（`http://127.0.0.1:8787`）與 `npm run dev`（`http://127.0.0.1:5173/`）
4. 開啟 `http://127.0.0.1:5173/` 瀏覽操作。

### 目前常駐服務實測狀態（均維持運行中未關閉）
- `npm run dev:worker`（`http://127.0.0.1:8787`）：運作中
  - `GET http://127.0.0.1:8787/api/health` → `200`
  - `GET http://127.0.0.1:8787/api/layers` → `200`（9,073 bytes）
- `npm run dev`（`http://127.0.0.1:5173/`）：運作中
  - `GET http://127.0.0.1:5173/` → `200`
  - `GET http://127.0.0.1:5173/api/layers` → `200`（9,073 bytes）
  - `GET http://127.0.0.1:5173/data/taipei-20261206/search/roads.json` → `200`（109,018 bytes）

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
?? src/AddressSearch.tsx
?? src/DistrictPriceCard.tsx
?? src/LayerPanel.tsx
?? src/addressNormalize.ts
?? src/districtCardConfig.ts
?? src/layerTypes.ts
?? tests/LayerPanel.test.tsx
?? tests/address-search.test.ts
?? tests/ci-workflow.test.ts
?? tests/district-price.test.ts
?? tests/flood-kml.test.ts
?? tests/pmtiles-range.test.ts
?? tests/public-output-gate.test.ts
?? tests/release-assets.test.ts
?? tests/ui-interactions.test.tsx
?? tests/wms-proxy.test.ts
?? worker/pmtiles-range.ts
?? worker/shard-manifest.ts
?? worker/wms-proxy.ts
```

> 確認：`README.md` 的「資料來源」章節與 SHA-256 表格原封未動；未碰 `docs/`、`.env.local` 與任何禁止目錄。

---

## 5. 偏離任務書之處與待 Barry 決定事項

1. **偏離說明**：無功能面偏離；依「零不必要依賴」原則以純 TypeScript 實作 TWD97 TM2 轉 WGS84、KML 與 SHP/DBF 解析，未新增任何 npm 依賴。
2. **待 Barry 決定事項**：
   - `README.md` 的「資料來源」章節待派工者依上表更新 8 季實價登錄與 155472 臺北市門牌位置數值資料（含 SHA-256 與 2026-12-02 版本）。
   - 卡片淡出縮放區間（目前 `DISTRICT_CARD_MIN_ZOOM = 10`、`DISTRICT_CARD_MAX_ZOOM = 14`，定義於 `src/districtCardConfig.ts`）與近 4 季異常單價排除門檻（`15 萬～400 萬／坪`）可依 Barry 實際操作手感再微調。

## 6. 返工（第 2 輪）

依派工者驗收回饋修正以下 3 項：

1. **預設視角改為聚焦中心市區（`zoom 12.5`，`[121.545, 25.042]`）**：
   - 集中定義於 `src/districtCardConfig.ts`（`DEFAULT_MAP_CENTER = [121.545, 25.042]`、`DEFAULT_MAP_ZOOM = 12.5`），「回到台北市」按鈕共用同一組預設視角；同步更新 `tests/TaipeiMap.test.tsx`。
   - 解決原 zoom 11 視角下大同／中山、中正／萬華／大安／信義卡片互相壓蓋的問題；北投、士林、文山等外圍區可由平移或縮小查看。
2. **「行政區界」群組圖例改為線段樣式，消除「看似未勾選方塊」誤解**：
   - 原 `district-boundary` 的兩個項目是**圖例色票**而非子核取方塊，但因採用空心方框外觀（`transparent` + 邊框）看起來像未打勾的 checkbox。
   - 修改 `src/layerTypes.ts`、`src/LayerPanel.tsx`、`src/styles.css`，將線型圖例加上 `line: true`（`.legend-swatch.is-line`），改以藍灰實線（`#4a6b82`）與亮藍實線（`#0284c7`）呈現，與實際唯讀圖例行為完全一致。
3. **1440×900 瀏覽器 `getBoundingClientRect` 兩兩相交量測證據（0 組相交）**：
   - **抽屜展開（`leftBound = 376`）**：可見 8 張卡片，兩兩比對 **28 組** → **0 組相交**（全部 12 張卡片兩兩比對亦 **0 組相交**）：
     - 大同區 `[423, 280, 493, 316]`、中山區 `[582, 278, 652, 314]`、松山區 `[787, 276, 857, 312]`、內湖區 `[1098, 46, 1168, 82]`、中正區 `[447, 454, 523, 490]`、大安區 `[678, 513, 754, 549]`、信義區 `[913, 520, 983, 556]`、南港區 `[1172, 450, 1242, 486]`。
   - **抽屜收合（`leftBound = 56`）**：可見 9 張卡片（增加萬華區 `[272, 511, 342, 547]`），兩兩比對 **36 組** → **0 組相交**（全部 12 張卡片兩兩比對亦 **0 組相交**）。
   - 已重拍並肉眼核對 `01-fullscreen-initial.png` 與 `02-drawer-closed.png`：市中心各區卡片間距寬敞完全不重疊，左側「行政區界」清楚顯示兩條水平實線圖例。
4. **返工後回歸與服務驗證**：
   - `npm run typecheck`：退出碼 `0`；`npm test`：14 檔 124 測試全過；`npm run build`：退出碼 `0`；`npm run prepare:local-release` 與 `npm run check:public-output`（74 檔全過）。
   - 常駐服務維持運作並實測 200：`http://127.0.0.1:5173/`（200）、`http://127.0.0.1:8787/api/health`（200）、`http://127.0.0.1:8787/api/layers`（200）、`http://127.0.0.1:5173/api/layers`（200）。
   - `README.md` 未做任何修改。

第 2 輪通過；返工原因屬 實作偏離

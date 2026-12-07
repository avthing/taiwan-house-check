# 第四批驗收報告：逐棟成交標記、建物型態與屋齡視覺化、WMS 512px 快取加速與斷層敏感區引導

日期：2026-12-07  
工作目錄：`C:\Users\s8130\Documents\code\taiwan-house-check`  
版本識別：`taipei-20261206`

---

## 1. 各項目狀態、改動檔案與驗收輸出摘要

### 3.1 成交 ⨝ 門牌離線建置腳本（含追加建物型態／電梯／建築完成年月／屋齡欄位）
- **狀態**：完成
- **新增／修改檔案**：
  - `scripts/build-price-points.ts`（新增）：近 4 季成屋住宅（`114S4`–`115S3`，`2025-10-01`～`2026-09-30`）與臺北市 155472 門牌座標離線精準 Join；沿用 `aggregate-district-prices.ts` 的住宅標的、主要用途、窗口與 15–400 萬／坪異常值口徑；輸出 12 行政區 GeoJSON 與 `index.json` 至 `dist/data/taipei-20261206/local-only/price-points/`。每筆與每棟額外輸出白名單欄位：`buildingType`、`buildingCategory`（5 類）、`totalFloors`、`hasElevator`（`電梯` 欄位 100% 有值）、`builtYearMonth`（民國 `YYYMM`，8,361／8,469 筆有值）、`ageYears`、`ageTier`（5 級）；同一門牌型態不一致取最近一筆。
  - `scripts/assemble-release-assets.ts`（修改）：整合 `generateLocalPricePoints()` 進 `prepare:local-release`，並於 `manifest.json` 註冊 `price-points` 圖層。
  - `tests/price-points.test.ts`（新增）：5 項單元測試（全形／巷弄之號與去樓層合併、PUA 造字／命名巷／尾端標點／多門牌並列／公路名／遮罩號段拒收、子號獨立不互借、建物型態 5 類／屋齡 5 級／電梯與民國年月解析、特殊交易排除 `latest` 與輸出不含編號／移轉編號／備註原文）。
- **驗收輸出摘要**：
  - `npx vitest run tests/price-points.test.ts` → `5 passed (5)`
  - 預售屋（`a_lvr_land_b.csv`）因僅為區段門牌未納入標記，近 4 季合計略過 **4,328 列**（`114S4`: 917、`115S1`: 1,185、`115S2`: 955、`115S3`: 1,271）。

### 3.2 本機專用輸出管制（`local-only/` 與 `manifest.json`）
- **狀態**：完成（CI `.github/` 完全未改動）
- **修改檔案**：
  - `scripts/public-output-gate.ts`：新增違規代碼 `LOCAL_ONLY_PRESENT`；預設嚴格模式遇到 `local-only/` 目錄或 `manifest.json` 中指向 `local-only/` 的 `dataUrl` 即拒收並回傳非零結束碼；新增 `--allow-local-only` 旗標放行本機驗證，但放行模式下仍嚴格拒收 `編號`、`移轉編號`、`serial_number`、`transaction_id`、`備註` 原文與任何憑證欄位。
  - `package.json`：新增 `"check:local-output": "node scripts/public-output-gate.ts --allow-local-only"`。
  - `tests/public-output-gate.test.ts`：補齊 3 項測試（預設拒收 `LOCAL_ONLY_PRESENT`、帶旗標放行合法 `local-only/price-points/`、帶旗標仍拒收含交易編號／移轉編號／備註原文檔案）。
  - `manifest.json`（由 `prepare:local-release` 產出）：註冊 `price-points`（「逐棟成交」，群組 `price`，`serviceType: static`），`usageNotice` 明寫：「本機驗證版：含逐筆成交與門牌，僅供本機開發；公開前須確認內政部實價登錄再散布條款。僅顯示近 4 季住宅成屋交易，預售屋因門牌不精確未納入。」
- **驗收輸出摘要**：
  - `npm run check:local-output`（exit 0）：
    ```json
    {"ok":true,"checkedFiles":87,"approvedFileCount":87,"totalBytes":49093614,"violationCodes":[],"violations":[]}
    ```
  - `npm run check:public-output`（**預期失敗，exit 1**）：
    ```json
    {"ok":false,"checkedFiles":74,"approvedFileCount":0,"totalBytes":43216629,"violationCodes":["LOCAL_ONLY_PRESENT"],"violations":[{"code":"LOCAL_ONLY_PRESENT","file":"local-only","detail":"偵測到本機專用 local-only/ 目錄；公開輸出閘門預設拒收，僅本機驗證可加 --allow-local-only。"},{"code":"LOCAL_ONLY_PRESENT","file":"manifest.json","field":"layers.price-points.dataUrl","detail":"圖層 price-points 指向本機專用 local-only/ 路徑，公開輸出預設拒收。"}]}
    ```

### 3.3 前端逐棟標記、建物型態 SVG／屋齡外框、成交明細摘要與搜尋連動
- **狀態**：完成
- **新增／修改檔案**：
  - `src/buildingPointsTypes.ts`（新增）：逐棟資料型別、5 種建物型態專屬 SVG 輪廓（高樓／中樓／低矮舊公寓／斜頂透天／通用）、5 級屋齡配色與外框線型（`<10 年` 綠實線、`10–20 年` 藍實線、`20–30 年` 琥珀實線、`≥30 年 老屋` 磚紅雙框、`未知` 灰虛線）、單價 5 級色階、視窗內最多 400 標記近中心篩選。
  - `src/BuildingMarker.ts`（新增）：DOM `<button>` 標記（左側屋齡外框＋型態 SVG、右側單價／總價標籤、多筆右上角 `×N` 徽章、hover／focus 放大 `scale(1.2)` 與 `z-index: 40`＋提示地址／型態／屋齡／電梯／筆數／最近日、原地更新價格標籤不重建 DOM）。
  - `src/BuildingPriceDetail.tsx`（新增）：桌面浮動面板、窄螢幕（≤640px）底部面板；標題區先呈現 4 張摘要卡片（近 4 季非特殊均價、最近非特殊成交、屋齡與民國完工年月、型態圖示／總樓層／電梯），再接依交易日由新到舊排序之明細表格（交易日、樓層如「8／23 層」、型態、電梯、總價、單價、建坪、屋齡、車位、特殊交易標示「特殊交易，可能偏離市價」）與表尾統計；支援 `Esc` 與關閉按鈕。
  - `src/layerTypes.ts`、`src/LayerPanel.tsx`：實價登錄群組新增「逐棟成交」（預設開啟）、「顯示：單價／總價」切換、圖例同時標示單價 5 級＋建物型態 5 種 SVG＋屋齡 5 級外框與文字。
  - `src/TaipeiMap.tsx`、`src/styles.css`：zoom < 14 由區均價卡片概覽；zoom 14 起區均價卡片淡出、逐棟成交懶載入視窗相交行政區分檔（14 ≤ z < 16 顯示 5 級著色小圓點並可點擊開明細；z ≥ 16 差異掛載最多 400 個建物標記）；忽略過期非同步結果；地址搜尋選到門牌飛至 z17 後自動開啟成交明細，無紀錄於 Popup 顯示「近 4 季無住宅成屋成交紀錄」。
  - `tests/BuildingPriceDetail.test.tsx`（新增）：4 項測試（明細摘要與表格／特殊標示／Esc 關閉、建物標記與 5 種獨立 SVG 路徑／單總價切換、400 上限近中心篩選、抽屜單總價切換與型態／屋齡圖例）。

### 追加 A：WMS 512px 切片與 Cache API（24 小時 TTL）效能優化
- **狀態**：完成
- **改動檔案**：
  - `src/TaipeiMap.tsx`：三個 WMS raster source（活動斷層、活動斷層地質敏感區、土壤液化）統一改為 `tileSize: 512`（`WIDTH=512&HEIGHT=512`）。
  - `worker/wms-proxy.ts`、`worker/index.ts`：加入 Cloudflare Cache API（`caches.default`，快取鍵為驗證後的上游 URL，TTL 24 小時 `Cache-Control: public, max-age=86400`，附 `X-Wms-Cache: HIT | MISS` 標頭）。
  - `tests/wms-proxy.test.ts`：新增快取命中單元測試（驗證第二次請求回 `HIT`、`max-age=86400` 且上游 `fetcher` 僅呼叫 1 次）。
  - `scripts/probe-wms-perf.mjs`（新增）：本機實測腳本。
- **前後實測數據對照（`node scripts/probe-wms-perf.mjs` 對本機 `wrangler dev --local`）**：
  - **優化前（派工者基準，256px 切片 24 張、無快取）**：第 1 次約 **3,100 ms**、第 2 次約 **3,100 ms**。
  - **優化後（512px 切片 6 張涵蓋同範圍＋`caches.default` 24h 快取）**：
    - 第 1 次（6/6 `MISS`）：總耗時 **1,280 ms**（平均 1,030 ms、中位 993 ms、最慢 1,264 ms、非 200 = 0、`Cache-Control: public, max-age=86400`）— **較 3,100 ms 減少約 59%**。
    - 第 2 次（6/6 `HIT`）：總耗時 **16 ms**（平均 13 ms、中位 15 ms、最慢 15 ms、非 200 = 0）— **較優化前快約 194 倍、較首次載入快約 80 倍**。

### 追加 B：活動斷層地質敏感區常駐顯著提示與「看有資料的地方」
- **狀態**：完成
- **改動檔案**：
  - `src/LayerPanel.tsx`、`src/styles.css`：於「活動斷層地質敏感區」圖層項下常駐顯著提示卡片（非小字）：「臺北市與新北市目前沒有公告的活動斷層地質敏感區（山腳斷層尚未公告），所以這裡看不到圖面；其他縣市有資料。」，附按鈕「看有資料的地方」。
  - `src/TaipeiMap.tsx`：點擊「看有資料的地方」確保勾選 `fault-sensitive-zone` 並以動畫飛往臺中車籠埔一帶（`120.75° E, 24.15° N`，`zoom 11`）；在臺北畫面中與 `active-fault`（山腳斷層）完全獨立互不影響。
  - `tests/LayerPanel.test.tsx`、`tests/TaipeiMap.test.tsx`：補 2 項 UI 測試驗證常駐提示文字、按鈕飛行至 `[120.75, 24.15]` `zoom 11` 並勾選敏感區，且不影響活動斷層線獨立狀態。
  - `scripts/probe-wms-perf.mjs` 實測 512px 單張圖磚：臺北 `1,112 bytes`（空白透明）、臺中車籠埔 `29,895 bytes`（具完整紅色斜線敏感區圖面）。

### 全域驗證指令摘要
- `npm run typecheck`：通過（0 errors）
- `npm test`：**16 個測試檔、139 項測試全部通過**（1.62s）
- `npm run build`：通過（`dist/assets/index-DPr3iAKU.js` 1,365.16 kB / gzip 379.82 kB）
- `npm run prepare:local-release`：通過（87 檔、合計 49,093,614 bytes）
- `npm run check:local-output`：通過（87/87 檔核可）
- `npm run check:public-output`：如預期失敗（exit 1，`violationCodes: ["LOCAL_ONLY_PRESENT"]`）

---

## 2. 命中統計與真實資料抽驗 5 棟

### 2.1 命中統計（近 4 季 `114S4`～`115S3`，交易日 `2025-10-01`～`2026-09-30`）
| 項目 | 數值 |
| --- | --- |
| 原始成屋 CSV 總列數（`a_lvr_land_a.csv`） | 22,595 |
| 略過預售屋列數（`a_lvr_land_b.csv`，不納入標記） | 4,328 |
| 通過住宅篩選與窗口／單價口徑列數 | 8,469 |
| 可解析門牌列數 | 8,469（100.00%） |
| 精準命中 155472 門牌列數 | **8,463** |
| 未命中列數 | **6** |
| 整體命中率（對住宅列／可解析列） | **99.93%**（目標 ≥ 97%） |
| 建物棟數（正規化到號合併後） | **6,724 棟** |
| 單棟最多筆數 | **26 筆** |
| 建物型態分布（8,469 列） | 住宅大樓 3,456、公寓 2,640、華廈 2,216、透天厝 157 |
| 電梯欄位有值列數 | 8,469（100%：有 5,678、無 2,791） |
| 建築完成年月有值列數 | 8,361（98.72%） |

#### 12 行政區各自命中率與棟數
| 行政區 | 住宅列 | 可解析列 | 命中列 | 命中率 | 棟數 |
| --- | ---: | ---: | ---: | ---: | ---: |
| 中山區 | 957 | 957 | 957 | 100.00% | 700 |
| 中正區 | 512 | 512 | 512 | 100.00% | 357 |
| 信義區 | 693 | 693 | 691 | 99.71% | 601 |
| 內湖區 | 860 | 860 | 860 | 100.00% | 721 |
| 北投區 | 812 | 812 | 812 | 100.00% | 661 |
| 南港區 | 361 | 361 | 361 | 100.00% | 309 |
| 士林區 | 759 | 759 | 759 | 100.00% | 651 |
| 大同區 | 371 | 371 | 371 | 100.00% | 247 |
| 大安區 | 1,040 | 1,040 | 1,039 | 99.90% | 818 |
| 文山區 | 834 | 834 | 834 | 100.00% | 734 |
| 松山區 | 674 | 674 | 672 | 99.70% | 521 |
| 萬華區 | 596 | 596 | 595 | 99.83% | 404 |

#### 未命中樣態分析與修正紀錄
- **初版未命中 45 列（99.47%）→ 修正後僅餘 6 列（99.93%）**：
  1. **北投「公\uE16D路」Big5 PUA 造字（36 列）**：實價登錄 CSV 使用 `U+E16D` 造字，155472 門牌為「公舘路」；加入 `PUA_CHAR_MAP` 正規化後 36 列全數精準命中。
  2. **命名巷（3 列）**：如「大屯路光華1巷」（155472 寫「光華一巷」）、「中和街錫安巷」、「溫泉路銀光巷」；擴充命名巷解析與中文數字巷名正規化後 3 列全數命中。
  3. **剩餘 6 列未命中樣態（各 1 筆，嚴守不猜測鄰近號）**：
     - `信義區:not-in-155472:永吉路N巷N號`（1）
     - `信義區:not-in-155472:永吉路N巷N弄N號`（1）
     - `松山區:not-in-155472:南京東路5段N巷N弄N號`（1）
     - `松山區:not-in-155472:八德路4段N號`（1）
     - `萬華區:not-in-155472:桂林路N號`（1）
     - `大安區:not-in-155472:安和路N巷N號`（1，原 CSV 漏寫段別）

### 2.2 真實資料隨機抽驗 5 棟（對照原始 `a_lvr_land_a.csv`）
| 門牌（僅到號） | GeoJSON 筆數／原始 CSV 筆數 | 前 2 筆交易核對（日期、樓層、總價、單價） | 一致性 |
| --- | :---: | --- | :---: |
| （地址已遮蔽） | 9／9 | 前 2 筆日期、樓層、總價、單價逐筆核對（逐筆成交資料依授權規定不公開，不收錄於儲存庫） | 完全一致 |
| （地址已遮蔽） | 6／6 | 前 2 筆日期、樓層、總價、單價逐筆核對（逐筆成交資料依授權規定不公開，不收錄於儲存庫） | 完全一致 |
| （地址已遮蔽） | 8／8 | 前 2 筆日期、樓層、總價、單價逐筆核對（逐筆成交資料依授權規定不公開，不收錄於儲存庫） | 完全一致 |
| （地址已遮蔽） | 9／9 | 前 2 筆日期、樓層、總價、單價逐筆核對（逐筆成交資料依授權規定不公開，不收錄於儲存庫） | 完全一致 |
| （地址已遮蔽） | 3／3 | 前 2 筆日期、樓層、總價、單價逐筆核對（逐筆成交資料依授權規定不公開，不收錄於儲存庫） | 完全一致 |

---

## 3. 瀏覽器實測截圖與量測證據

截圖目錄：`C:\Users\s8130\AppData\Local\Temp\claude\s\299385721659\scratchpad\agy-shots-4\`（每張均已實開檢視）：

1. **`01-zoom14.5-dots-legend.png`**：zoom 14.5 聚焦大安／松山／信義區，12 張區均價卡片已全數淡出，畫面呈現 5 級單價色階小圓點與灰色僅特殊交易點；左側抽屜完整顯示「逐棟成交」單價色階、5 種建物型態 SVG 與 5 級屋齡外框圖例。
2. **`02-zoom16.5-markers-unit.png`**：zoom 16.5 顯示 90 個建物標記（含 21 個 `×N` 多筆徽章，如 `150.1 萬 ×7`、`136.5 萬 ×6`、`119.9 萬 ×4`），標記左側呈現不同建物型態 SVG 與 5 級屋齡彩色／線型外框（涵蓋 `under10`: 17、`10to20`: 3、`20to30`: 5、`over30`: 63、`unknown`: 2）。
3. **`03a-hover-before.png` 與 `03b-hover-after.png`**：滑鼠移至 `臺北市大安區敦化南路一段138號`（`×6`）前後，按鈕 computed `transform` 由 `matrix(1, 0, 0, 1, 0, 0)` 放大為 `matrix(1.2, 0, 0, 1.2, 0, 0)`、外層 `zIndex: 40`，上方浮出深色提示「臺北市大安區敦化南路一段138號 · 住宅大樓 · 屋齡 5.8 年（新） · 有電梯 · 共 6 筆 · 最近 2026-06-07」。
4. **`04-detail-panel-multi-special.png`**：點擊 `臺北市大安區敦化南路一段138號` 開啟桌面浮動成交明細，頂部先呈現 4 張摘要卡片（近 4 季非特殊均價、最近成交（數值不收錄）、屋齡 `5.8 年（新屋）` 完工民國 109 年 9 月、`住宅大樓 23 層 · 有電梯`），下方 6 列單行呈現含 `2026-05-02` 橘色「特殊交易，可能偏離市價」標示與表尾統計。
5. **`05-toggle-total-price.png`**：按 `Esc` 關閉明細後切換「總價」，抽屜按鈕高亮「總價」，地圖上所有非特殊建物標記原地切換為總價（如 `136.5 萬` → `7,700 萬`、`150.1 萬` → `2,388 萬`、`151.5 萬` → `3,820 萬`）。
6. **`06a-search-with-tx.png` 與 `06b-search-no-tx.png`**：搜尋「大安區臥龍街268號」飛至 z17 後自動開啟 9 筆（含 2 筆特殊交易）成交明細面板；搜尋「信義區市府路1號」飛至 z17 後關閉明細並於 Popup 顯示橘黃提示「近 4 季無住宅成屋成交紀錄」。
7. **`07-narrow-bottom-sheet.png`**：390×844 窄螢幕搜尋「大安區敦化南路一段138號」，明細面板改為貼齊底部的 Bottom Sheet（`left: 0, width: 390, height: 574, bottom: 844`），附拖曳條、2×2 摘要卡片與可橫向捲動表格。
8. **`08-perf-downtown.png`（效能實測）**：zoom 16.3–16.5 在市中心（大安／中山／松山／信義交界）連續 4 次拖曳平移，腳本量測結果：
   - 步驟 1：`visibleMarkers = 129`，已載入 7 個行政區分檔（合計 3,504,651 bytes，約 3.34 MB）
   - 步驟 2：`visibleMarkers = 138`，已載入 7 個分檔（命中快取，無新增網路請求）
   - 步驟 3：`visibleMarkers = 114`，已載入 7 個分檔
   - 步驟 4：`visibleMarkers = 117`，已載入 7 個分檔
   - 觀察：視窗內標記數皆遠低於 400 上限，採 DOM 差異掛載且行政區分檔首次載入後全數快取，平移縮放無卡頓。
9. **`09-fault-sensitive-taichung.png`**：抽屜地質群組常駐顯著橘框提示與「看有資料的地方」按鈕；點擊後自動勾選「活動斷層地質敏感區」並飛至 `24.1500° N, 120.7500° E`（zoom 11.0），畫面清晰繪出臺中「車籠埔斷層地質」紅色斜線敏感區範圍。

---

## 4. 本機啟動步驟與服務運作狀態

### 啟動步驟
1. `npm run build`（建置前端靜態資產至 `dist/`）
2. `npm run prepare:local-release`（產生 `dist/data/taipei-20261206/` 含底圖分片、行政區界、區均價、64 分檔門牌搜尋與 `local-only/price-points/` 逐棟成交）
3. 分別啟動 `npm run dev:worker`（`http://127.0.0.1:8787`）與 `npm run dev`（`http://127.0.0.1:5173/`）
4. 開啟 `http://127.0.0.1:5173/` 瀏覽與操作；驗證本機輸出使用 `npm run check:local-output`

### 目前背景服務實測狀態（保持持續運作中）
- Vite 前端開發伺服器：`http://127.0.0.1:5173/` → **HTTP 200**
- Local Worker：`http://127.0.0.1:8787/api/health` → **HTTP 200**
- Layer Manifest：`http://127.0.0.1:8787/api/layers` → **HTTP 200**（已包含 `price-points`）
- 逐棟索引：`http://127.0.0.1:8787/data/taipei-20261206/local-only/price-points/index.json` → **HTTP 200**

---

## 5. `git status --short` 完整輸出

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
?? src/BuildingMarker.ts
?? src/BuildingPriceDetail.tsx
?? src/DistrictPriceCard.tsx
?? src/LayerPanel.tsx
?? src/addressNormalize.ts
?? src/buildingPointsTypes.ts
?? src/districtCardConfig.ts
?? src/layerTypes.ts
?? tests/BuildingPriceDetail.test.tsx
?? tests/LayerPanel.test.tsx
?? tests/address-search.test.ts
?? tests/ci-workflow.test.ts
?? tests/district-price.test.ts
?? tests/flood-kml.test.ts
?? tests/pmtiles-range.test.ts
?? tests/price-points.test.ts
?? tests/public-output-gate.test.ts
?? tests/release-assets.test.ts
?? tests/ui-interactions.test.tsx
?? tests/wms-proxy.test.ts
?? worker/pmtiles-range.ts
?? worker/shard-manifest.ts
?? worker/wms-proxy.ts
```

（說明：`.github/` 與 `docs/` 均為前序批次遺留狀態，本第四批未修改 `.github/`、`docs/`、`LICENSE`、`DISCLAIMER.md`、`CLAUDE.md`、`.env.local` 或 `README.md` 之「資料來源」與「目標範圍」章節。）

---

## 6. 偏離任務書之處與待 Barry 決定事項

- **偏離之處**：無功能缺漏。唯因真實資料篩選口徑嚴格沿用 `aggregate-district-prices.ts`（近 4 季交易日 `2025-10-01`～`2026-09-30`、排除窗口外補登 6,423 筆與異常單價 30 筆），有效成屋住宅列數為 **8,469 列**（6,724 棟、單棟最多 26 筆），少於派工者未濾窗口前粗估的 14,923 列。
- **需要 Barry 決定的事項**：
  1. **特殊交易關鍵字「增建」的處理（強烈建議檢視）**：依任務書清單納入「增建」後，因臺北市中古屋備註常含「其他增建；」「陽台外推；」，光是「增建」單一關鍵字就命中 **3,093 列（36.5%）**，加上親友／員工／特殊關係（1,429 列）合計 4,545 列為 `special: true`，導致 **3,718 棟（55.3%）在地圖上沒有非特殊 `latest` 價格而顯示「特殊交易」**（仍可點擊查看所有成交）。建議 Barry 決定：是否將「增建／陽台外推」拆成獨立的資訊標籤（不排除於最近成交價之外），僅保留親友、員工、特殊關係、法拍、毛胚、瑕疵、急買急賣、債權債務等會顯著偏離市價的項目作為 `special`？
  2. **單價色階切點**：目前沿用區均價 5 級切點（`<65 / 65–80 / 80–95 / 95–110 / ≥110` 萬元／坪）；大安、信義新成屋單價多超過 120–180 萬／坪，後續是否要新增 `110–140` 與 `≥140` 級距？
  3. **納入季別長度**：目前僅顯示近 4 季（約 1 年）成屋住宅；若想提高老社區「有成交紀錄」覆蓋率，是否要讓使用者切換近 4 季／近 8 季？
  4. **預售屋（`b` 檔）處理**：本批共略過 4,328 列預售屋，未來是否以「區段／建案彙總」另開圖層呈現，或維持只顯示精確門牌成屋？
  5. **公開前法務確認**：本機 `local-only/price-points/` 已被 `check:public-output` 強制擋下（`LOCAL_ONLY_PRESENT`），正式上線前須先確認內政部實價登錄逐筆＋門牌再散布條款。

---

第 1 輪通過；返工原因屬 其他

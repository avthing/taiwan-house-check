# 任務書：第五批 A 3.3 收尾（接手 agy）

專案：`C:\Users\s8130\Documents\code\taiwan-house-check`（台北市買房環境查詢地圖，React + TS + Vite + MapLibre，Cloudflare Worker）。
你是被派出的開發者，派工者是 Claude（terminal id：`t7j`）。上一位開發者 agy（t7k）因額度用盡停手，你從它的進度接力。

## 0. 先讀

1. `~/.claude/skills/barstack/SKILL.md`（必讀，只讀與 dispatch／verify 有關的段落即可）
2. `docs/spectra/changes/livability-categories-score/`（proposal、design、specs、tasks，**本批對應 tasks 2.1、2.2、2.3 的實作與驗收**）
3. `docs/dev-log/README.md` 與 `docs/dev-log/2026-12-07-agy/agy-task-categories-poi.md`（原任務書，第 3.3 節是需求原文）
4. 程式：`scripts/build-poi-layers.ts`、`src/poiIconSprites.ts`、`src/layerTypes.ts`、`src/TaipeiMap.tsx`、`src/LayerPanel.tsx`、`src/styles.css`、`worker/manifest.ts`、`scripts/assemble-release-assets.ts`、`scripts/public-output-gate.ts`、`tests/poi-layers.test.ts`

## 1. 目前狀態（Claude 於 2026-12-07 22:30 左右實測）

- `npx tsc --noEmit` 0 錯誤；`npx vitest run` 18 檔 151 測試全過；`npm run check:local-output` 95／95 通過。
- `dist/data/taipei-20261206/poi/` 已有 8 個 GeoJSON：`mrt-exits`(280)、`youbike`(1,826)、`bus-stops`(3,167)、`medical`(539)、`stores`(2,217)、`parks`(811)、`fuel`(77)、`nimby-facilities`(146)。屬性僅 `id,name,subcategory,iconKey,source,updatedAt`。
- `worker/manifest.ts` 已登記 8 個 `poi-*` 圖層（group：transit／living／nimby）。
- agy 已寫完 `src/poiIconSprites.ts`、`src/TaipeiMap.tsx`／`src/layerTypes.ts`／`src/styles.css` 的 POI 接線與 `tests/poi-layers.test.ts`，**但最後一步的整合驗證（prepare:local-release、check:public-output、瀏覽器實測與截圖）與報告都沒完成**。你的工作就是把這一步做完、修掉發現的問題。
- 本機服務已由別的分頁啟動：Vite `http://127.0.0.1:5173/`、Worker `http://127.0.0.1:8787/api/health`（目前皆 200）。**不要啟動第二份、不要關掉它們。**

## 2. 要做的事（依序）

### 2.1 資料核對（不信任 agy 的報告，自己驗）
- 重新執行 `npm run prepare:local-release`，確認 8 個圖層筆數與上面一致。
- 每個圖層抽樣 5 點，對回 `data/raw/poi/2026-12-07/` 的原始檔（捷運 CSV、YouBike JSON、公園 JSON、中油 XML 與 JSON）核對名稱與座標；OSM 類（公車、醫療、超商超市市場、鄰避）核對座標落在臺北市範圍內、名稱沒有門牌或電話。
- 確認每個 feature 屬性只有 `id,name,subcategory,iconKey,source,updatedAt`，**不得有地址、電話、負責人**。
- 把核對結果（每層幾點、抽樣點的來源值與輸出值）寫進報告。

### 2.2 公開輸出閘門
- 要求：加入 `poi/` 後，**不加 `--allow-local-only` 旗標**的 `npm run check:public-output` 仍應通過（`poi/` 是公開設施資料，無交易價格或個資）。
- 因為 `dist/` 同時含 `local-only/`，直接跑會因 `LOCAL_ONLY_PRESENT` 失敗，這是預期行為。請用**複本**驗證：把 `dist/data/taipei-20261206/` 複製到暫存資料夾（放 scratchpad，不放專案內），**排除 `local-only/`**，再對它跑嚴格閘門，證明 `poi/` 單獨可通過。若需為 `poi/` 加允許規則，維持窄範圍（只放行 `poi/*.geojson` 的白名單欄位）並補 `tests/public-output-gate.test.ts`。
- 同時確認閘門會**拒絕**把 `address`、`phone`、`電話`、`住址` 欄位放進 `poi/` 的檔案（補一個負向測試）。

### 2.3 瀏覽器實測（agent-browser 或 Playwright 皆可；截圖存 `C:\Users\s8130\AppData\Local\Temp\claude\s\299385721659\scratchpad\codex-shots-poi\`）
視窗 1440×900。逐項驗證並截圖：
1. 左側五分類按鈕：點「交通」→ 抽屜只列捷運出入口、YouBike、公車站牌；「醫療與生活」→ 醫院診所、超商超市市場、公園；「嫌惡設施」→ 加油站與加氣站、鄰避設施。每個按鈕右上角徽章數字會隨勾選變動。
2. 勾選一個 POI 圖層：zoom < 13 不顯示、zoom 13 以上顯示小點、zoom 15 以上顯示圖示（不同子類別要有**形狀或文字備援**，不得只靠顏色）。圖例放在該圖層項目下，列出各子類別與形狀。
3. 點一個點位：Popup 顯示名稱、子類別、來源、更新日期，**沒有地址與電話**。
4. 嫌惡設施類圖層的說明含「設施位置僅供參考，是否構成困擾因人而異」；醫療類含「營業狀態與科別以主管機關公告為準」；OSM 類圖層說明含「© OpenStreetMap contributors」與「覆蓋不完整，缺漏處不代表不存在」。
5. 與逐棟成交共存：在大安區 zoom 15、16 同時開「逐棟成交」與兩三個 POI 圖層，POI 不得讓成交圖示無法點擊或價格標籤看不清（可用圖層順序與縮放門檻處理，採最簡單做法）。
6. 窄螢幕 390×844：五分類功能列與抽屜仍可用。
7. 效能：zoom 14.5 開 3 個 POI 圖層後，連續平移 4 次，記錄每次耗時，不得出現卡頓或主控台錯誤（附主控台錯誤計數）。

### 2.4 修正
- 2.1 到 2.3 發現的缺陷在本批內修掉，並補測試。不要加不必要的功能，不要重構無關程式碼（外科手術式改動）。
- 若發現某圖層資料根本有問題（座標錯位、大量重複、名稱含個資），記錄在報告並修正建置腳本，不要手改產物。

## 3. 驗收標準（全部要附實際輸出）

1. `npx tsc --noEmit` 0 錯誤。
2. `npx vitest run` 全過，列出檔數與測試數（只增不減，目前 18 檔 151 項）。
3. 建置驗證請用 `npx vite build --outDir C:\Users\s8130\AppData\Local\Temp\claude\s\299385721659\scratchpad\verify-build-codex --emptyOutDir`，**不要執行會清空 `dist/` 的 `npm run build`**（會讓執行中的服務壞掉）。`npm run prepare:local-release` 可以跑，它只寫 `dist/data/`。
4. `npm run check:local-output` 通過，附 JSON 結果。
5. 嚴格公開閘門對「排除 local-only 的複本」通過，且負向測試通過。
6. 2.3 的 7 項各有截圖與數字或文字證據。
7. 報告寫明每項修改的檔案與原因。

## 4. 允許與禁止修改

**允許**：`src/**`、`tests/**`、`worker/manifest.ts`、`scripts/build-poi-layers.ts`、`scripts/assemble-release-assets.ts`、`scripts/public-output-gate.ts`、`package.json`（僅限必要的 script）。

**禁止**：
- `README.md`（資料來源與目標範圍由 Claude 維護；你發現需要改的地方寫進報告）、`docs/spectra/**`、`docs/dev-log/**`、`.github/**`、`wrangler.jsonc`、`release.json`。
- 任何會碰 Cloudflare 帳號的動作：**嚴格禁止手動部署**（`wrangler deploy`、`wrangler pages deploy`、Dashboard 上傳、MCP 推版皆禁止）。上線一律走 GitHub，本批不處理上線。
- 逐棟成交的 `local-only/` 管制規則不得放寬。
- 不得 `git commit`、`git push`、`git add`。
- 憑證零貼上：不得把任何 token、金鑰、帳號資訊寫進程式、log、報告或對話。

## 5. 三條硬規則（務必遵守）

1. 不得自行啟動其他 agent。
2. 不得對派工者（`t7j`）以外的終端機 `hc send`。同 space 有其他對話分頁，打字進去會污染它們。
3. 做完只做兩件事：寫報告檔，然後 `hc send t7j "<一句話結果>"`（卡住時也用它回報）。之後停下，不要自行接續下一批。

## 6. 報告

寫到 `C:\Users\s8130\AppData\Local\Temp\claude\s\299385721659\scratchpad\codex-report-poi.md`，用繁體中文，包含：
- 2.1 資料核對表（每層筆數、抽樣結果）
- 2.2 閘門結果與新增測試
- 2.3 七項實測證據（截圖檔名、數字）
- 2.4 修改清單（檔案與原因）
- 驗收標準 1～5 的實際輸出摘要
- 未解問題與建議（含你認為 README 需補的地方）

報告最後一行固定寫：「第 N 輪通過；返工原因屬 規格不清／實作偏離／驗收誤判／其他」（首輪通過寫「第 1 輪通過」）。

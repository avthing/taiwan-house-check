# Phase 1 設計 token 與樣式分層（2026-12-10）

視覺方向：**A 測繪圖紙風**（Barry 2026-12-10 拍板；B、C 不再是候選，
三方向只換 token 的結構保留）。
深色底圖：**A，只備 token，不啟用**。

## 做了什麼

### 1. 三層 token（`src/styles/tokens.css`，新增）

- **primitive**：中性色階（現有青綠墨色系）、品牌色、間距 4／8／12／16／24／32px、
  字體（系統字／數字字）、字級、行高、圓角、陰影、動畫時長（150／250ms，
  皆為現有規則使用的數值）。
- **semantic**：`--surface-panel`、`--surface-muted`、`--text-primary`、`--text-muted`、
  `--border-subtle`、`--focus-ring`、`--accent`、`--status-danger`／`--status-warning`／
  `--status-good`、`--price-up`／`--price-down`、`--map-background`；數值＝現有外觀。
  舊變數名（`--surface`、`--line`、`--muted`、`--focus`、`--accent`、`--danger`、
  `--warn`、`--up`、`--down`、`--map`、`--rail-width`、`--drawer-width`）保留為 alias，
  供尚未遷移的 styles.css 規則繼續使用。
- **component**：`--workspace-width`（340px＝現有 drawer）、`--inspector-width`（400px，
  Phase 4 右側面板預留）、`--map-control-size`（29px＝MapLibre 預設）、
  z-index（`--z-floating` 10、`--z-drawer` 11、`--z-panel` 20、`--z-modal` 60，
  對應現有數值）。
- **A 主題** `[data-theme="survey-a"]`：覆寫 semantic 層為 draft 方向 A 數值
  （群青墨藍 #1E3A5F、陶土紅 #C2412D、暖紙白 #F7F6F2、面板 6px／控制項 4px、
  IBM Plex Mono 數字、Noto Sans TC 中文、陰影 none）。套用方式為在目標子樹
  設 `data-theme="survey-a"`，其餘介面不受影響。
- **深色主題** `[data-theme="dark"]`：draft 方向 A 深色版數值已備妥，本輪不啟用。
  啟用前須另行處理：底圖 sprite 固定 light、淹水疊圖色寫在 MapLibre paint 內
  （見下「深色底圖未處理的事項」）。

### 2. 全域基礎（`src/styles/base.css`，新增）

reset（box-sizing、html／body／#root）、button 基礎、focus-visible、
button:disabled、`.num`（等寬數字公用 class）、MapLibre 控制項尺寸
對齊 `--map-control-size`。

### 3. `src/styles.css` 瘦身

移除 `:root` 變數區塊與 reset／button 基礎規則（已移至 tokens.css／base.css），
其餘 2,900＋行元件樣式不動。`src/main.tsx` 依序 import
tokens.css → base.css → styles.css。

### 4. 視覺驗證

- `e2e/visual-baseline.spec.ts`（新增）：同一視口 1280×800 的 Playwright
  截圖快照（`home.png`，容許 1% 像素差）＋關鍵元素 computed-style 傾印
  （`e2e/screenshots/computed-style.json`，本機證據，不進版本控制）。
- Token 抽離前後比對：截圖快照通過；computed-style 與抽離前基準
  **逐字相同**（body／.map-frame／.side-rail／.layer-drawer／
  .floating-brand／.map-top-bar／城市切換 select，見
  `e2e/screenshots/computed-style.baseline.json`）。

### 5. 決策標頭 A 方向驗證（折衷 B，Barry 2026-12-10 拍板）

- `src/BuildingPriceDetailHeader.module.css`（新增）：決策標頭（地址標題＋副標＋
  pills＋關閉鈕）遷為 CSS Module，規則一律用 semantic 層 token；
  `BuildingPriceDetail.tsx` 在 `<header>` 設 `data-theme="survey-a"`。
  設計：暖紙底（`--surface-sunk`）、左側 3px 群青墨藍 accent 邊（沿用 draft
  的 `.item[aria-current]` 做法）、標題墨色、pills 改 2px 圓角＋群青／陶土
  tint、數字用 IBM Plex Mono。版面骨架（flex 排列、間距、字級）不動；
  過程中發現標題行高改 1.25 會讓面板矮 1px、推移下方內容，已改回 1.3。
- `LocationScorePanel` 仍共用 styles.css 的 `.building-detail-header` 等
  全域規則（未納入本輪單一元件驗證），全域規則予以保留並加註。
- 前後截圖（`e2e/screenshots/decision-header-before.png`／
  `decision-header-after.png`，740×299，暫時預覽頁已刪除）：
  標頭區 96.0% 像素不同（預期的改色），面板其餘區域僅 1.7% 不同
  （邊界抗鋸齒殘差），證實只動了標頭、未推移版面。
- 測試調整：`tests/BuildingPriceDetail.test.tsx` 的關閉鈕查詢改為
  `button[aria-label="關閉成交明細"]`（class 已雜湊化）。

## 驗收

- `npm run typecheck`：通過。
- `npm test`：314 passed／5 skipped（40 檔；另 1 檔略過）。
- `npm run build:frontend`：通過（7.83 秒）。
- `npx playwright test e2e/`：smoke＋visual-baseline 皆通過。
- 修正一處測試骨架問題：vitest 預設會撈到 `e2e/*.spec.ts` 並以
  vitest 執行 Playwright 測試而失敗；新增 `vitest.config.ts` 排除 `e2e/**`
 （獨立提交）。

## 未做／留待後續

- 其餘元件的 CSS Module 遷移（一次搬一個元件）：本輪只搬了決策標頭；
  styles.css 仍有約 2,900 行待遷移，建議 Phase 3（Zustand＋URL 同步）或
  Phase 4（新版面）時按元件分批搬。
- 深色底圖未處理的事項：底圖 sprite 固定 light（`protomaps-themes-base`
  `namedTheme('light')`）、淹水疊圖色寫在 MapLibre paint 內；啟用深色
  底圖時需改這兩處，另需全介面逐元件驗收深色對比。
- `src/styles.css` 內的硬編色值（如 `#e0f2f1`、`#153b43`）尚未全面
  token 化；遷移 CSS Module 時順手改用 semantic token。

## 需拍板事項

無（本輪的四題已於 2026-12-10 00:49–00:50 全數拍板：A 方向、
無縫地圖、折衷 B、深色只備 token、Phase 2 後直接推 PR）。

## Context

`/sources`（PR #38）與 `/privacy`（PR #39）已建立「獨立靜態頁」的完整做法：`*.html` 入口、`vite.config.ts` input、`worker/index.ts` 的 `servePage`、`wrangler.jsonc` 的 `run_worker_first`，以及 `tests/pmtiles-range.test.ts` 對該陣列的完整比對。`/guide` 沿用同一套。介面風格為風格 A，規範見 `docs/UI-GUIDELINES.md`（【拍板】項目要改須先問 Barry）。

## Goals / Non-Goals

**Goals:**

- 讓不熟悉的使用者依「我想做什麼」快速找到操作方式。
- 截圖可由腳本重產，改版後不過時。
- 國中畢業程度的白話。

**Non-Goals:**

- 影片／GIF、地圖疊加導覽層、尚未存在的功能、購屋建議。

## Decisions

### 獨立 `/guide` 頁，而不是放進 `/intro`

Barry 選擇獨立頁（拷問 2026-12-12）。`/intro` 維持輕量封面並放入口連結，避免首頁變長變慢。

### 步進截圖加 CSS 高亮，不用影片或 GIF

截圖搭配高亮框與箭頭，以步驟為單位切換，可暫停、上一步、下一步，手機可用且利於無障礙。影片／GIF 檔案大、無法逐步暫停、改版就要重錄。

### 截圖由 Playwright 腳本以合成資料產生

腳本驅動真實應用，使用固定的合成資料與固定視窗大小（桌機與手機），輸出到靜態資產。找不到目標控制項時腳本失敗並指出教學與步驟，避免產出誤導的截圖。**截圖以 WebP 輸出並檢查單檔大小；總量與檔案數須符合既有限制（單檔 < 25 MiB、每版 ≤ 20,000 檔），實際大小待實作後量測。**

### 白話標準先定可檢查的規則

「國中畢業程度」以可檢查的規則落地：每句以不超過約 30 個字為目標；專有名詞第一次出現時附一句解釋；避免未解釋的縮寫。**這些數字是提議的啟發式規則，不是已驗證的閱讀等級量測，需由 Barry 在預覽時確認。**

## Implementation Contract

- **Behavior**：見 `specs/usage-guide-page/spec.md`。
- **Interface**：`/guide`、`/guide/` 由 worker 回傳 `guide.html`；教學資料為版本控管的結構化資料（類別、目的、新手／專家標記、步驟：圖片、高亮區、一句說明、替代文字）；截圖腳本以指令執行並輸出固定檔名。
- **Failure modes**：目標控制項不存在則腳本失敗；單一圖片載入失敗時顯示步驟文字與替代文字，其餘步驟不受影響。
- **Acceptance criteria**：`npx tsc --noEmit` 0 錯誤；`npx vitest run` 全過（含路由測試與 `pmtiles-range` 陣列比對）；`vite build` 產出 `guide.html`；預覽站 `/guide` 200；桌機與手機截圖無溢出；減少動態偏好下無自動播放；Barry 在預覽站看過並同意文案。
- **Scope**：範圍內為 `/guide` 頁、教學資料、截圖腳本與資產、入口連結、事件頁面白名單加入 `guide`；範圍外為變更地圖或篩選功能本身、新增依賴、`scripts/**` 的資料管線。

## Risks / Trade-offs

- 截圖資產增加建置產物大小與檔案數；以 WebP 與固定尺寸控制，並在任務中量測。
- 介面再改版時截圖會過時；以腳本重產與「目標不存在即失敗」降低風險。
- 教學內容只教現有功能，隨功能增加需維護；每次新增功能的 change 應檢視是否更新教學。

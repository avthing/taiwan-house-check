## Context

資料端每棟建物已有 `builtYearMonth`（民國 YYYMM 字串）、`ageYears` 與 `ageTier`。臺北公開資料 6,724 棟中 6,622 棟有完成年月（約 98.5%，2026-12-12 實測）；原始 CSV 的缺值最高約 17%。資料只收成屋，預售屋被排除，且沒有建照／使照日期。探索篩選原本只有 `post921Only`；條件找房與新手快捷沒有屋齡條件。

耐震規範沿革（搜尋所得，未逐條核對原文）：88 年 12 月 29 日耐震設計規範再次修正、89 年 8 月 7 日相關條文修正、93 年 12 月 14 日修正（94 版）。

## Goals / Non-Goals

**Goals:**

- 三個篩選介面共用同一組判斷函式，結果一致。
- 誠實標示推估與缺值。
- 不破壞既有分享連結與本機存檔。

**Non-Goals:**

- 建照日期篩選、預售屋、屋齡好壞評語。
- 統計事件的屋齡欄位（屬 `anonymous-usage-analytics`）。

## Decisions

### 兩層 921 標籤，而不是單一標籤

「921 後完工」只代表蓋好的時間，建照多半早於完工，不等於適用新規範。新增「新耐震規範世代（推估）」，以完成年月不早於民國 92 年 1 月判定。

**依據與性質**：92 年是「88 年 12 月規範修正」加約 3 年施工緩衝的推估，**緩衝年數是設計假設，不是法規；沒有以建照資料實測**。若日後取得建照日，應以建照日取代此推估。

### 共用判斷模組

新增 `src/buildingAgeFilter.ts`，提供完成時間判斷、屋齡快選與範圍、缺值判斷及共用文案；探索、條件找房、新手快捷都經由它。現有 `isPost921Built` 保持行為並重新匯出。

### 缺值一律排除並計數

屋齡或 921 條件啟用時，缺完成年月的建物排除，篩選列顯示筆數；與既有 921 勾選行為一致。

### 持久化與網址

探索端新增 `sfAgeMin`、`sfAgeMax`、`sfAgeCustom`、`sfSeis`，並加入 `worker/index.ts` 的 `MAP_URL_PARAMS`；`sf921` 不改名。條件找房維持不進網址，只存在 localStorage `taiwan-house-check.finder-state.v2`，載入時缺欄位補預設。

### 新手進階展開為單一捲軸

Barry 看過三種 HTML 預覽後選擇「單一捲軸，接在快捷下面」：展開時整個左欄只有一條捲軸，「進階 ▾」按鈕改為進階區標題列，分頁列 sticky，探索分頁的底部資訊列 sticky。專家模式與收合狀態不變。

## Implementation Contract

- **Behavior**：見 `specs/building-age-filter/spec.md`。
- **Interface**：`isPost921Completed(builtYearMonth)`、`isNewSeismicGeneration(builtYearMonth)`；屋齡快選與範圍對應純函式；`FinderCriteria` 新增 `ageMin`、`ageMax`、`post921`、`newSeismic`；探索 `SearchFilter` 對應欄位。
- **Failure modes**：完成年月缺值或格式不合視為「屋齡不明」，不拋錯；舊存檔缺欄位補預設。
- **Acceptance criteria**：`npx tsc --noEmit` 0 錯誤；`npx vitest run` 全過（上線時 758 項）；`npx vite build` 成功；新手展開時左欄可捲動元素量測為 1；專家模式前後截圖逐位元相同。
- **Scope**：範圍內為上列前端檔案與 `worker/index.ts` 的參數清單；範圍外為 `scripts/**`、資料包、統計事件、`docs/UI-GUIDELINES.md`。

## Risks / Trade-offs

- 92 年門檻是推估，使用者可能誤讀為安全保證；已用白話說明並避免「保證」字眼。
- 屋齡缺值排除會讓少數建物在條件啟用時消失；以筆數提示緩解。
- 屋齡以建物既有的 `ageYears`（相對最近交易日推算）為準，與「今天的屋齡」可能差約一年內。

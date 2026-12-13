## Why

使用者買房時常問「屋齡多久」與「是不是 921 地震後才蓋的」。資料端早已有 `builtYearMonth`、`ageYears`，臺北約 98.5% 的逐棟成交有建築完成年月，但前端沒有任何屋齡篩選，探索面板只有一個「921 後建築」勾選，條件找房與新手快捷完全沒有。

另外 921 後蓋好的房子不等於適用新耐震規範：建照多半早於完工，而資料沒有建照日。因此需要誠實標示「推估」。

本 change 補記 2026-12-13 已上線的工作（PR #40，已合併）。

## What Changes

- 新增共用判斷模組，探索面板、條件找房、新手快捷三處用同一套規則。
- 屋齡快選：新成屋 5 年內、10 年內、20 年內、30 年以上；專家可自訂最小／最大屋齡。
- 兩層 921 標籤：「921 後完工」（完成年月不早於民國 88 年 10 月）與「新耐震規範世代（推估）」（完成年月不早於民國 92 年 1 月）。
- 屋齡不明的建物在條件啟用時排除，篩選列顯示筆數並說明預售屋不在資料內。
- 篩選列標籤、分享網址與 localStorage 皆支援，舊的 `sf921` 連結與舊版找房存檔保持有效。
- 新手模式「進階」展開改為單一捲軸，進階內容接在找房快捷下方（Barry 看過 HTML 預覽後選定）。

## Non-Goals

- 不提供建照／使照日期篩選（資料沒有）。
- 不納入預售屋（資料來源本就排除）。
- 不替屋齡訂好壞門檻或評語。
- 不改專家模式版面。

## Capabilities

### New Capabilities

- `building-age-filter`: 屋齡與 921 後完工篩選的規則、缺值處理、持久化與新手進階版面。

### Modified Capabilities

（無）

## Impact

- 前端：`src/buildingAgeFilter.ts`（新）、`src/searchFilter.ts`、`src/SearchFilterPanel.tsx`、`src/conditionFinder.ts`、`src/conditionFinderData.ts`、`src/FinderQuick.tsx`、`src/ConditionFinderPanel.tsx`、`src/ActiveFilterBar.tsx`、`src/Workspace.tsx`、`src/store/urlCodec.ts`、`src/TaipeiMap.tsx`。
- Worker：`worker/index.ts` 的 `MAP_URL_PARAMS`。
- 與 `anonymous-usage-analytics` 的關係：統計事件補屋齡欄位屬於該 change，不在此範圍。
- 已上線：PR #40（`9d5bdbe`）。

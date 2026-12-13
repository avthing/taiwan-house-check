## 1. 共用規則與探索篩選

- [x] 1.1 （估 40 分鐘）新增共用判斷模組：完成年月門檻（88/10、92/01）、快選與範圍、缺值判斷。驗收：`tests/building-age-filter.test.ts` 涵蓋 08809、08810、09112、09201、空值、非法字串。 （對應需求：Shared age and completion-time rules；Age quick tags and custom range；Estimated new-seismic-generation label is disclosed。設計：兩層 921 標籤，而不是單一標籤）
- [x] 1.2 [after: 1.1] （估 55 分鐘）探索篩選套用共用規則並回傳排除筆數，面板加快選、專家範圍與兩個 921 勾選。驗收：`tests/search-filter.test.ts` 與面板測試涵蓋互斥與自訂。 （對應需求：Age quick tags and custom range；Unknown ages are excluded and counted。設計：缺值一律排除並計數）
- [x] 1.3 [after: 1.2] （估 45 分鐘）網址編碼新增 `sfAgeMin`、`sfAgeMax`、`sfAgeCustom`、`sfSeis` 並同步 `MAP_URL_PARAMS`，`sf921` 不變。驗收：`tests/url-codec.test.ts` 往返與舊連結還原。 （對應需求：Backward-compatible persistence and sharing。設計：持久化與網址）

## 2. 條件找房與新手快捷

- [x] 2.1 [after: 1.1] （估 55 分鐘）條件找房新增屋齡與 921 條件、建物欄位投影與排除筆數，舊 v2 存檔補預設。驗收：`tests/condition-finder-data.test.ts` 與 `tests/condition-finder-panel.test.tsx` 含舊存檔載入。 （對應需求：Backward-compatible persistence and sharing；Unknown ages are excluded and counted。設計：持久化與網址；缺值一律排除並計數）
- [x] 2.2 [after: 1.1] （估 45 分鐘）新手快捷加白話標籤與說明，結果卡顯示屋齡或「屋齡不明」。驗收：`tests/finder-quick.test.tsx`。 （對應需求：Estimated new-seismic-generation label is disclosed；Shared age and completion-time rules。設計：兩層 921 標籤，而不是單一標籤）
- [x] 2.3 [after: 1.2, 2.1] （估 40 分鐘）篩選列各條件獨立標籤與「另有 N 棟屋齡不明」提示。驗收：`tests/building-age-ui.test.tsx` 三處對同一批資料結果一致、獨立移除。 （對應需求：Active filter bar reflects age conditions；Unknown ages are excluded and counted。設計：缺值一律排除並計數）

## 3. 新手進階單一捲軸

- [x] 3.1 [after: 2.2] （估 60 分鐘）新手展開時改為單一捲軸、標題列、sticky 分頁列與底部資訊列，專家與收合不變。驗收：`tests/workspace-advanced.test.tsx` 7 項，且量測展開時左欄可捲動元素為 1。 （對應需求：Novice advanced section uses one scroll area。設計：新手進階展開為單一捲軸）

## 4. 驗證與上線

- [x] 4.1 [after: 2.3, 3.1] （估 30 分鐘）完整驗證：`tsc` 0 錯誤、`vitest` 全過、`vite build` 成功、桌機與手機截圖、預覽站舊連結與新參數皆 200。
- [x] 4.2 [after: 4.1] （估 20 分鐘）PR #40 合併，main 的 Workers Builds 與 CI 皆成功，正式站 `/map` 與帶參數連結 200。

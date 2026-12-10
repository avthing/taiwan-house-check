# 加油站併入嫌惡設施子類別（2026-12-10）

## 背景

Barry 在 PR #17 的 preview 上指出：嫌惡設施群組裡「加油站與加氣站」那一列跑到篩選按鈕（全部／只看計分項目／清空）上方，與其他 11 類分開顯示，應該跟其他嫌惡設施列在一起。

## 成因

- 加油站是獨立圖層 `poi-fuel`（`src/layerTypes.ts:339`，圖例在自身 legend：加油站／加氣站，iconKey fuel／lpg），不在 `src/nimbyDisplayFilter.ts` 的 `NIMBY_SUBCATEGORIES`（11 項）裡。
- `src/LayerPanel.tsx` 嫌惡群組先渲染獨立圖層 `displayItems`，再渲染 `renderNimbySubsection`（篩選按鈕＋11 個子類別列），所以加油站列落在按鈕上方、視覺上分開。
- 此為 PR #9 做嫌惡子類別獨立勾選時留下的舊結構，不是 #17 造成的。Barry 決定先合併 #17 再修，本修復以含 #16＋#17 的 main（`b0a0c60`）為底。

## 做法

1. `src/nimbyDisplayFilter.ts`：`NIMBY_SUBCATEGORIES` 加入 `'加油站與加氣站'`（第 12 項，列於最後）；新增 `NIMBY_DISPLAY_ONLY_SUBCATEGORIES`（矯正機關／機場／加油站與加氣站），`NIMBY_SCORED_SUBCATEGORIES` 改以排除它計算，仍為 9 項計分；加油站維持不計分、僅呈現。
2. `src/LayerPanel.tsx`：`displayItems` 同時排除 `poi-nimby-facilities` 與 `poi-fuel`，加油站列改由子類別清單渲染，與其他 11 類同列、同一 `<ul>`、篩選按鈕之後；圖示對應抽成可測試函式 `getNimbySubcategoryIconKey`（加油站取 poi-fuel 圖例的 fuel 為代表圖示）。
3. `src/TaipeiMap.tsx`：圖層開關連動 effect 泛化為一次算出新集合再寫回——`poi-nimby-facilities` 至少一子類別可見時開啟、`poi-fuel` 在「加油站與加氣站」可見時開啟；圖層未提供（manifest 無此圖層）時不動。舊版 localStorage 偏好遷移：已存 hidden 非空且未提及加油站時補隱藏（舊預設為關閉），`hidden` 為空（全部顯示）則不補；URL `nimby` 參數不遷移（字面語義：只隱藏列出的項目）。
4. 其餘行為不變：群組計數仍為 12 層、預設啟用 9 層；加油站預設隱藏；「只看計分項目」隱藏它；群組全選／全不選包含它；URL `nimby` 參數來回帶得上它；列上顯示「僅呈現」標籤。

## 已知限制

- 加油站不再有獨立透明度滑桿（與其他 11 個子類別一致，共用嫌惡圖層單一透明度控制；既有儲存的 `poi-fuel` 透明度值仍保留）。
- 若某市 manifest 無 `poi-fuel`，該列仍會出現（與無點位的子類別同例），切換時地圖無變化；`TaipeiMap` 同步 effect 會跳過未提供的圖層。

## 驗收

- `npm run typecheck`：通過。
- `npm test`：**503 通過／5 跳過**（基底 501＋#16 的 1 項＋本批新增遷移測試 1 項；既有 LayerPanel／nimby 測試已更新為 12 類）。
- `npm run build:frontend`：通過（chunk > 500kB 警告為既有）。
- Playwright 全套：**22/23**；唯一失敗為 base 既有不穩的條件找房「點地圖編號點」測試——對照：本分支與 base `b0a0c60` 各跑 3 次皆為 2 敗 1 勝，失敗率相同，非本批回歸。
- 視覺基線：首次在本複本執行時因 gitignored 的 `e2e/screenshots/` 目錄缺失而 `ENOENT`（快照本身像素一致），補目錄後通過。

## 提交

- `46adda9` [FIX] 加油站併入嫌惡子類別第 12 列（與其他 11 類同列）
- `8b01fa3` [TEST] 嫌惡子類別 12 類測試（加油站同列、預設隱藏、舊偏好遷移）
- `0eb09ef` [REFACTOR] 嫌惡子類別圖示對應抽成可測試函式（加油站取 fuel）
- （開發紀錄本檔另行提交）

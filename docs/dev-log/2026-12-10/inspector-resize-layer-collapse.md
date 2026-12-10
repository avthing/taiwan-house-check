# 檢視面板可拖拉＋圖層群組收合／全選＋嫌惡獨立勾選（2026-12-10）

基準 `9a3150e`（PR #7／#8 merge 後的 main）上的介面調整。Barry 2026-12-10
實測後交辦，經 grill-me 兩輪共十一題全部拍板（2026-12-10 11:19 確認動手）。
本階段 5 筆提交，各自可回退；每步皆跑過 typecheck／相關測試，完成後另跑
全量測試、build:frontend 與 Playwright 冒煙＋版面＋視覺基線。

分支：`feat/inspector-resize-layer-collapse`

## 十一題共識（照做，不重述推論）

### A. 右側檢視面板可拖拉

1. 左緣一條 3px 隱形拖曳熱區，平常看不見，hover 顯示群青色細線＋↔ 游標；
   不另外寫教學文字。
2. 寬度範圍 320～640px，預設 380px（現狀）。
3. 拖曳時地圖即時重排（邊拖邊 `map.resize()`），放開就定位。
4. 拖完的寬度記在 localStorage，下次開站沿用。
5. 行動版（≤899px，檢視面板為底部面板）不給拖，維持現狀。
6. 面板拉到最窄時，周邊設施 500m／1000m／1500m 三欄表維持三欄、
   表格橫向捲動，不改上下堆疊。

### B. 左側圖層群組收合＋全選

7. 每個圖層群組（行政區／自然現象／交通／醫療與生活／嫌惡設施等）各一個
   收合標頭，預設全部摺疊（2026-12-10 11:59 Barry 實測糾正，原 Q3「預設
   全開」作廢：全開太長、很難看懂），收合狀態記 localStorage（不進 URL）。
8. 群組標頭保留「已啟用 n/m 層」計數，收合後仍可見。
9. 每組各一個「全選／全不選」，不要一個總全選（一次開三十幾個圖層地圖會糊掉）。
10. 左側工作區維持 360px 固定，不跟著拖。

### C. 嫌惡設施獨立勾選

11. 把 11 個嫌惡子類別從「子面板＋全部／只看計分項目／清空」拆出來，
    變成圖層清單裡 11 個各自獨立的勾選列（跟捷運出口、YouBike 同級）。
12. 群組標頭不再放總開關，開關交給 11 個各自的勾選（全不選就等於關掉整組）。
13. 預設改為只勾計分項目（真的會扣分的子類別），不計分的（矯正機關、機場）
    預設不勾；原本的 全部／只看計分項目／清空三個快捷按鈕保留。
14. 注意：這是「顯示篩選」預設值的改變，顯示篩選不影響評分（PR #5 已確立）；
    計分邏輯、寺廟開關、嫌惡合計上限 −15 全部不動。

## 實作

### `979ec98` 嫌惡顯示預設改為只勾計分項目

- `src/nimbyDisplayFilter.ts`：`createDefaultNimbyDisplayFilter()` 改回傳
  `applyNimbyDisplayPreset('scored')`（隱藏＝矯正機關、機場）。
- `src/store/urlCodec.ts`：encode 只在隱藏集合與新預設不同時寫入；
  全部顯示編碼為空 `nimby=`，讓分享連結保持精確；decode 把空 `nimby=`
  視為明確的全部顯示。
- 既有 localStorage 值沿用，只有新使用者拿到新預設。

### `55d921d` 檢視面板左緣可拖曳調整寬度

- 新增純模組 `src/inspectorWidth.ts`：常數 MIN 320／MAX 640／DEFAULT 380、
  行動版斷點 900、storage key `taiwan-house-check.inspectorWidth`、
  `clampInspectorWidth`／`loadInspectorWidth`／`saveInspectorWidth`
 （沿用 nimby 的 storage 模式，可注入假 storage 測試）。
- `src/Inspector.tsx`：`role="separator"` 拖曳把手（左緣，8px 命中區、
  hover／focus／active 時顯示 3px 群青細線，`aria-valuenow/min/max`、
  鍵盤 ArrowLeft +16／ArrowRight −16、行動版 `< 900px` 不給拖、
  window 層級 pointermove／pointerup 監聽）。
- `src/Inspector.module.css`：`.inspector` 加 `position: relative`；
  `.resizeHandle` 樣式（群青細線用 `var(--accent)`，`@media (max-width: 899px)` 隱藏）。
- `src/TaipeiMap.tsx`：`inspectorWidth` state 由 localStorage 初始化；
  `handleInspectorWidthChange` 設 state＋`map.current?.resize()`（邊拖邊重排），
  `handleInspectorWidthCommit` 才寫回 storage；shell 根 div 以行內
  `--inspector-width` 覆寫 token 的 380px。
- `src/BuildingDetail.module.css`：`.buildingDetailPoiList` 加 `overflow-x: auto`、
  `.buildingDetailPoiRow` 加 `min-width: max-content`（最窄時三欄表維持三欄、
  橫向捲動）。

### `2eb42e6` 嫌惡設施子類別拆成圖層清單獨立勾選列

- `src/LayerPanel.tsx`：`nimbyFilterSlot` 插槽改為 `nimbyFilter`＋
  `onNimbyFilterChange` props（可選，未傳入時以預設值顯示）；嫌惡分類不再
  以一般圖層列呈現 `poi-nimby-facilities`，改以 `renderNimbySubsection`
  呈現快捷列（全部／只看計分項目／清空＋說明按鈕）、11 個子類別獨立勾選列
  （勾選框＋圖示＋名稱，不計分者附「僅呈現」標籤）、「顯示篩選不影響評分」
  小字；圖層啟用時才顯示透明度控制、圖例與說明抽屜。圖例與說明抽屜抽成
  `renderLayerLegend`／`renderLayerInfoDrawer` 共用 helper（一般圖層列與
  嫌惡子區段共用）。群組計數改為「其他圖層啟用數＋可見子類別數／
  其他圖層數＋11」。圖示對照 `getLayerLegend('poi-nimby-facilities')` 的
  圖例項目，以標籤去括號後對應，11 類皆有圖示。
- `src/TaipeiMap.tsx`：`NimbyFilterControls` 插槽移除，改傳
  `nimbyFilter`／`onNimbyFilterChange`；新增同步 effect：圖層開關跟著
  子類別可見數連動（至少一個可見時開啟、全不選時關閉；manifest 無此圖層時
  不動；單向收斂，設定後下一輪 effect 即為 no-op）。
- 刪除 `src/NimbyFilterControls.tsx`、`src/NimbyFilterControls.module.css`
  （只有 TaipeiMap 引用；無測試引用）。
- 另補 `.gitignore`：`e2e/*-snapshots/` 不進版本控制（測試產生的
  `home-linux.png` 曾被 `git add -A` 誤加，已從提交抽掉；依慣例 PNG 快照
  不進 PR，見 PR #7）。

### `0328d85` 圖層群組收合標頭＋每組全選／全不選

- 新增純模組 `src/layerGroupCollapsed.ts`：storage key
  `taiwan-house-check.layerGroupCollapsed`、`loadCollapsedLayerGroups`／
  `saveCollapsedLayerGroups`（只保留已知分類的布林值，無效 JSON 安全退回
  全部摺疊；可注入假 storage 測試）。
- `src/LayerPanel.tsx`：`collapsedGroups` state（預設全部摺疊）；
  群組標頭改為收合開關按鈕（`aria-expanded`、caret ▸／▾、圖示、標題、
  「已啟用 n/m 層」計數；標題由 h3 改 span，避免按鈕內嵌標題元素）＋
  各自的「全選／全不選」按鈕（不設總全選）；收合後內容隱藏、計數仍可見。
  全選只動可互動圖層（`isLayerInteractive`）；嫌惡組另加 11 個子類別
  （全選＝其他圖層全開＋預設 all，全不選＝其他圖層全關＋預設 none）；
  `onToggleLayer` 為切換語義（父層翻轉），只對狀態與目標不同的圖層呼叫；
  無可選圖層的組（如只有不可用圖層的行政區）不顯示全選按鈕。
- `src/LayerPanel.module.css`：`.layerGroupToggle`／`.layerGroupCaret`／
  `.layerGroupSelectAll` 樣式。

## 不動的東西

- 評分公式（`src/livabilityScore.ts`）、scripts 資料管線、`release.json`、
  worker 路由：未動。
- 寺廟開關、嫌惡合計上限 −15、顯示篩選不影響評分的原則：未動。
- 左側工作區 360px 固定；行動版檢視面板維持底部面板、不給拖。

## 驗收（2026-12-10，分支完成時）

- `npm run typecheck`：通過。
- `npm test`：356 passed／5 skipped。
- `npm run build:frontend`：通過（8.07s；chunk > 500 kB 警告為既有）。
- Playwright：8 passed（冒煙 1、版面 6、視覺基線 1）。
- 新增／更新測試：`tests/inspector-width.test.ts`（3）、
  `tests/inspector-resize.test.tsx`（4：拖曳左移 +100px→480px 並 commit、
  兩端夾住、鍵盤方向鍵、行動版不拖）、`tests/layer-group-collapsed.test.ts`（4）、
  `tests/LayerPanel.test.tsx` 新增嫌惡獨立列（1）、群組收合（1）、
  每組全選（1）、嫌惡組全選（1）；`tests/nimby-display-filter.test.ts`、
  `tests/url-codec.test.ts` 隨預設改變更新。
- e2e 拖曳測試未補：位置評分模式可同步開檢視面板，但分數計算需 Worker，
  本機無 Worker 時面板開啟仍可測，留待日後；收合／全選的 e2e 亦需 Worker
  提供的 manifest，本機不覆蓋。

## 後續修正：收合預設改為摺疊（2026-12-10，分支 `feat/layer-collapse-default`）

- 原因：Barry 實測 PR #9 後回饋，預設全開時左側拉得太長、很難看懂；
  原 Q3「預設全開」作廢，改為預設全部摺疊（只有標頭＋「已啟用 n/m 層」
  計數可見，點標頭才展開）。
- 改動：`src/layerGroupCollapsed.ts` 預設值改為全部 `true`（無值／無效 JSON／
  非物件時安全退回全部摺疊）；`src/LayerPanel.tsx` 註解同步；
  `tests/layer-group-collapsed.test.ts` 預期值全改為摺疊；
  `tests/LayerPanel.test.tsx` 收合測試重寫為「預設摺疊、點開後 localStorage
  記 `false`、重開沿用使用者選擇、清掉紀錄重開回到摺疊」，其餘需看群組
  內容的測試改為先寫入全部展開的 localStorage 紀錄。
- 使用者手動展開／摺疊後仍記 localStorage，下次開站沿用自己的選擇；
  只有第一次使用、localStorage 裡沒有紀錄時才是預設摺疊。其餘十一題
  共識（每組全選／全不選、嫌惡獨立勾選列、檢視面板拖曳）全部不動。
- 驗收：`npm run typecheck` 通過；`npm test` 356 passed／5 skipped（與 PR #9
  基線一致；中途曾因其他測試假設預設展開而掉 7 項，已補為各檔 beforeEach
  先展開群組，收合預設本身由專屬測試鎖住）；
  `npm run build:frontend` 通過（13.44s；chunk > 500 kB 警告為既有）；
  Playwright 8 passed（冒煙 1、版面 6、視覺基線 1）。注意：新 clone 跑
  視覺基線前須先 `mkdir -p e2e/screenshots`，否則寫入 computed-style.json
  會 ENOENT（該目錄 gitignored、新 clone 沒有）。

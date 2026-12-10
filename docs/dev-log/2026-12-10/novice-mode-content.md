# 雙模式第二批：新手模式內容（2026-12-10）

分支 `feat/novice-mode-content`，基底為已合併 #13／#14／#15 的新 main（`11cb36d`）。
六題共識見 MEMORY／dual-mode-shell.md；本批做 Q2 主軸、Q3 結論卡、Q4 數字圖示、Q5 進階收合。
專家模式完全不動（Workspace 預設 props、TaipeiMap 條件渲染皆以 expert 為舊路徑）。

## 做了什麼

### 1. 結論卡（VerdictCard）
- `src/verdictCard.ts`：純函式 `selectVerdictFactors(items, weights)`——以
  `computeLivabilityBreakdown` 算出的「對總分貢獻」排序（加分面向取加權貢獻、
  扣分面向取扣分絕對值），取絕對值最大的三項。災害扣分夠大時自然入選
  （例如淹水＋斷層合計 −20）；未計分面向不入選；扣 0 分不佔名額，
  前三名湊不滿時才以 0 貢獻面向補位。同值時扣分優先。
  `buildVerdictSummary` 產一句資料摘要（「交通最加分，自然災害扣最多」），
  只陳述資料、不做買賣判斷。
- `src/VerdictCard.tsx` + `VerdictCard.module.css`：大數字總分（IBM Plex Mono、
  tabular-nums）、三項各一條橫條（加分群青墨藍、扣分陶土紅，寬度按三項內最大
  絕對值正規化）、1.5px 線性 SVG 圖示（交通／生活／醫療／公園／災害／嫌惡，
  不用 emoji）。完整成交明細＋分數面板收在「查看完整明細」展開區，資料一樣不少。
- 注意：結論卡直接用建物 `livability` 逐項資料，不依賴 `district-score` 圖層
  開關（該圖層預設關閉，專家模式的 LivabilityScorePanel 預設也不顯示）——
  新手點房子一定看得到分數。
- 測試：`tests/verdict-card.test.ts`（9 項，取法／災害入選／未計分排除／補位／
  同值扣分優先／摘要句）、`tests/verdict-card-ui.test.tsx`（3 項，渲染／無分數／
  明細展開）。

### 2. 找房快捷（FinderQuick）
- `src/FinderQuick.tsx` + `FinderQuick.module.css`：工作區頂部三個核心問題——
  預算（總價／單價上限）、交通（捷運／公車距離下拉）、附近設施（學校／公園／
  市場／醫院四個常用勾選）——填完給 Top 10 精簡結果（名次、行政區、總分、地址，
  點了飛往該處開結論卡）。
- 沿用現有條件找房引擎與同一份 `finderCriteria` state（TaipeiMap 持有）：
  搜尋、取消、清除、選結果皆走同一組 handler；完整表單（九市勾選、排除條件、
  591 連結、座標複製）在「進階」裡的條件找房分頁。
- 縣市未勾時快捷搜尋預設搜全部九市（同時寫回 criteria，完整表單也看得到；
  基隆無逐棟資料由引擎跳過並提示，與完整表單行為一致）。
- 測試：`tests/finder-quick.test.tsx`（6 項，三問題渲染／預設九市／設施勾選／
  點結果／搜尋中／更多條件）。

### 3. 「進階」按鈕（Workspace 新手模式）
- `src/noviceAdvanced.ts`：展開狀態讀寫 localStorage
 （`taiwan-house-check.novice-advanced-open`，預設收合），比照 modePreference 寫法。
- `src/Workspace.tsx`：新增可選 props（`mode`／`quickSlot`／`advancedOpen`／
  `onAdvancedOpenChange`），預設 expert 時渲染與舊版完全相同。新手模式：
  快捷區置頂（可捲動，進階展開時上限 45% 高度）＋「進階 ▾／▴」按鈕＋收合按鈕；
  進階展開後才顯示三個分頁與面板。收合時分頁不渲染（不是 CSS 隱藏）。
- 測試：`tests/novice-advanced.test.ts`（2 項）。
- 既有測試調整：六個渲染 TaipeiMap 的測試檔（TaipeiMap、finder-cross-city、
  layer-loading-map、phase0-characterization、focus-mode-ui、location-mode-ui）
  在 beforeEach 把模式設為 expert（本來就是測專家模式既有行為；預設新手會把
  分頁收進「進階」，找不到分頁），afterEach 清掉。行為本身未改。

### 4. TaipeiMap 接線
- `mode === 'novice'` 時：Workspace 傳入 `quickSlot`（FinderQuick）與進階狀態；
  選取建物時檢視面板改 render VerdictCard（完整明細當 children 傳入）；
  位置評分面板（LocationScorePanel）兩種模式相同。
- 「更多條件」：展開「進階」並切到條件找房分頁。
- 專家模式：Workspace 不傳 quickSlot、檢視面板維持原 BuildingPriceDetail。

### 5. Playwright 冒煙測試
- `e2e/novice-mode.spec.ts`（3 項，沿用條件找房 mock 寫法，mock 建物帶完整六項
  評分、結論卡總分應為 51）：
  1. 預設新手：找房快捷在上方、進階收合、分頁隱藏；展開狀態重新整理後記住。
  2. 找房快捷搜尋（總價 3000 萬）→ Top 3 → 點第 1 名開結論卡（總分 51、
     摘要句、三項 ＋37.5／＋25／−20）；完整明細未展開看不到「實價登錄彙總」，
     點開才看得到。
  3. 切專家：快捷與進階按鈕消失，三分頁直接顯示。
- 測試寫法教訓：總價上限 2000 萬會排除 mock 的 t1（2400 萬），只剩 2 筆，
  故改填 3000 萬；「成交明細」只是 aria-label 不是可見文字，改以
  「實價登錄彙總」斷言明細展開。

## 驗收

- `npm run typecheck`：通過
- `npm test`：501 通過／5 跳過（基底 481＋本批新增 20：結論卡邏輯 9、結論卡 UI 3、找房快捷 6、進階狀態 2）
- `npm run build:frontend`：通過（13.24s；chunk > 500kB 警告為既有）
- Playwright `e2e/novice-mode.spec.ts`：3/3 通過；全 e2e：22/23（唯一失敗為 base
  既有不穩的條件找房「點地圖編號點」測試，見下）。

### 全套 e2e 失敗→修復（模式宣告）

第一輪全套 13 通過／10 失敗，全部是既有測試假設「單一（專家）版面」、
預設新手模式下的必然結果，與本批邏輯無關：
- 條件找房 ×6：等 `getByRole('tab', { name: '條件找房' })` 逾時（分頁收進「進階」）。
- 災害評分 2 項：檢視面板改結論卡（災害明細在展開區內）、圖層開關收進「進階」。
- layout sfScore：評分滑桿在探索篩選分頁，收進「進階」後找不到。
- 視覺基線：首頁截圖改為新手版面。

修復：既有 e2e 以 `?mode=expert` 進站，明確宣告測的是專家模式——
`condition-finder.spec.ts`（openFinderAndSearch）、`hazard-scoring.spec.ts`
（openPage）、`layout.spec.ts`（sfScore 一題；其餘 layout 題目不依賴分頁，
維持預設新手、順帶覆蓋新手行為）。視覺基線改以新手預設首頁重新產生快照
（`--update-snapshots`；快照與 computed-style.json 皆為本機 gitignored 產物，
新 checkout 須重新產生；重新產生後 computed-style.json 無差異——受稽核的
殼層樣式未變，變的只是工作區內容）。
修復後全套 22/23，唯一失敗為既有不穩的條件找房「點地圖編號點開啟該地點
周邊檢視」：已在不含本批改動的 base commit（`11cb36d`，獨立 worktree）
對照重跑，同樣失敗、錯誤完全相同（點編號點後檢視面板仍為 `_isClosed`、
內容為空），屬 mock 地圖打點渲染時序敏感，非本批回歸（PR #11／#13／#15
開發紀錄已有相同記載）。

## 未做／注意事項

- 評分公式、災害級距、scripts 管線、release.json、worker 路由、Release 資產皆未動。
- 土石流 SHP 組裝由另一路工作處理，不在本批範圍。
- 既有不穩的條件找房「點地圖編號點」e2e 測試未修（base 既有問題，見 PR #13／#15 紀錄）。

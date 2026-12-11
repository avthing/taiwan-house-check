# 封面介紹頁＋問號互動引導（2026-12-11）

Barry 21:55–22:02 逐題拍板、22:59 指示現在派工。決策：獨立介紹頁
按鈕進地圖（地圖網址不動）；引導輕量 3 步、點問號才開始、實際
操作才進下一步；動畫酷炫優先、手機降級、重視滾動體感。

## 介紹頁（/intro.html）

- 多頁建置：`intro.html`＋`src/intro/`，與地圖頁完全分離。
  GSAP／Three.js 只在介紹頁路由 lazy load（dynamic import），
  地圖頁 bundle 近乎不變（見下）。未動 worker/ 路由：
  介紹頁是靜態資產 `intro.html`，由既有 assets 直接服務；
  分享連結用 `/intro.html`（`/intro` 無副檔名路徑未驗證，
  不依賴它）。
- 內容主軸：主命題「先找地點再找房」，支撐材料「房仲不會
  主動講的事」（淹水、斷層、液化、土石流、嫌惡設施、寺廟
  可選計分）；四面向權重實佔比例、雙分數口徑、怎麼用三步、
  資料來源與已知限制。文案白話、不用「您」。
- Three.js 場景（`IntroScene.ts`）：臺灣簡化輪廓點雲＋西岸
  都會帶建物量體（InstancedMesh），ScrollTrigger scrub 驅動
  相機推進、量體升起、陶紅風險標記浮現、臺北評分圈擴散；
  捲到內容區後 canvas opacity 退到 0.42 讓文字好讀。
  動畫只動 transform／opacity，不用 pin，避免捲動延遲。
- 手機降級：窄螢幕或粗指標裝置減少點數（步距 0.055）、
  量體數（620→260）、pixelRatio 上限 1.5、關閉 idle 搖擺與
  標記浮動、reveal 動畫縮短。
- `prefers-reduced-motion`：不掛 canvas、不載 GSAP／Three.js，
  靜態完整內容直接呈現。WebGL 不可用時退回紙面格線背景。
- 視覺沿用 A 測繪圖紙風（靛藍 #1E3A5F、陶紅 #C2412D、
  暖紙 #F7F6F2、IBM Plex Mono、Noto Sans TC、tabular-nums），
  避開藍紫漸層、玻璃擬態、發光陰影、emoji 圖示。
- 進地圖按鈕：header、首屏、結尾各一，皆指向 `/`。

## 問號互動引導

- 頂部指令列新增問號按鈕（新手／專家都看得到）與「介紹」
  連結（回介紹頁入口）。
- 3 步 action-gated（`src/guideTour.ts` 純邏輯＋
  `src/GuideTour.tsx` 提示卡）：
  1. 點一棟建物看結論卡（訊號：選取建物 id 變化）
  2. 開一個圖層（訊號：啟用圖層集合新增；進入此步自動
     展開工作區並切到「全部圖層」，新手模式同步展開進階）
  3. 用條件找房（訊號：找房狀態進入 loading／done；
     進入此步切到「條件找房」分頁）
- 每步以進入當下訊號為基準，只認相對變化；開始前已選建物
  時要選到不同建物才算完成。跳過／完成後回到 idle，
  不自動再跳。
- 提示卡固定左下，手機版貼齊底部兩側、不全屏遮擋。

## Bundle 大小（vite build 實測）

- 地圖頁：改版前 index JS 1,624.76 kB（gzip 460.04）；
  改版後 main 1,434.81＋共用 chunk 188.53＝1,623.34 kB
  （gzip 合計約 459.66），近乎不變（引導程式碼被 chunk
  切分抵銷）。CSS 146.74→149.27 kB（引導卡與頂欄按鈕）。
- 介紹頁 lazy chunk：intro 10.99 kB、IntroScene 5.92 kB、
  gsap 71.28 kB、ScrollTrigger 44.09 kB（gzip 合計約
  51.1 kB），外加 three 753.49 kB（gzip 192.67，與地圖
  城市切換 loading 共用同一 chunk，只在介紹頁載入）。
- 新增依賴：gsap ^3.15.1（three 原本已在依賴中）。

## 驗證

- typecheck 過；`npm test` 568 passed／5 skipped
  （新增 `tests/intro-guide.test.tsx` 8 支：引導推進／跳過、
  提示卡渲染與分頁通知、介紹頁 reduced-motion 靜態路徑與
  進地圖連結、手機降級判定）。
- 本機 vite preview＋Playwright 截圖自驗：桌面首屏／中段／
  結尾、手機首屏，場景與文字可讀性確認（截圖未入版控）。

## 已知缺口

- 介紹頁網址為 `/intro.html`；想要 `/intro` 乾淨網址需
  worker 或 assets html_handling 配合，依指示未動 worker，
  待 Barry 決定。
- 臺灣輪廓為簡化多邊形，僅供視覺呈現，非測量用途。
- 引導第 2 步若使用者在引導中切換城市，manifest 預設
  圖層重算可能造成誤推進（機率低，未特別處理）。

## 決策變更：預設介紹頁＋生活圈四站敘事（2026-12-11 23:15–23:17 Barry 拍板）

- Barry 看預覽後改決策：根目錄預設先顯示介紹頁再帶到地圖，
  帶地圖參數（URL codec 參數清單）的舊連結直達地圖、不轉址、
  參數原樣保留；只有 utm 等非地圖參數仍顯示介紹頁。
  地圖乾淨路徑 `/map`，介紹頁 `/intro`（`/intro.html` 由
  assets html_handling 307 導向 `/intro`）。Worker 新增頁面
  路由向 ASSETS 取既有建置檔，`run_worker_first` 只加
  `/`、`/map(/)`、`/intro(/)`，`/api/*`、pmtiles Range、
  靜態資產直出不受影響。介紹頁補 OG meta，根目錄分享
  呈現介紹頁資訊。進地圖按鈕改指 `/map`，地圖頂欄品牌
  標題與「介紹」連結回 `/intro`。
- 介紹頁動畫改生活圈依序聚焦：全臺遠景 → 雙北（逐棟評分
  與結論卡、四面向權重）→ 台中（條件找房）→ 台南高雄
  （淹水、液化、嫌惡扣分，風險標記浮現）→ 拉遠全臺
  （九市覆蓋、開放資料與限制、進地圖壓軸）。相機隨
  ScrollTrigger scrub 飛向該區，該區量體亮起、其他區退後；
  只動 transform／opacity／instance color、不用 pin。
  手機降級與 prefers-reduced-motion 靜態四站完整呈現維持。
- 引導提示卡由左下改畫面下方中央（手機貼頂欄下方），
  避免第 3 步覆蓋條件找房面板「找地點」按鈕。
- 新增 `tests/worker-routing.test.ts` 路由邏輯測試；
  `tests/pmtiles-range.test.ts` 的 run_worker_first 期望
  同步新清單。本機 wrangler dev 實測各路徑回應與
  Playwright 四站截圖自驗。

## 預覽重觸發（2026-12-11 23:32）

- PR #30 head `3c416605` 的 Workers Builds 檢查於 15:27 UTC
  同秒 success，但預覽部署未更新，PR 留言仍是 15:11 UTC 的
  舊預覽（根目錄仍地圖、`/map` 404、無四站敘事），瀏覽器
  驗證確認為舊版。
- 補記本段並推送小 commit，觸發 Workers Builds 重新部署
  預覽，供 Barry 看新版（根目錄介紹頁＋四站動畫）後再
  決定 merge。

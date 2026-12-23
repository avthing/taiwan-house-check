# 房價走勢頁與每區網址（#112、#113）

## 做了什麼
- `/trends`、`/trends/<縣市>`、`/trends/<縣市>/<行政區>`：建置時由 `scripts/prerender-seo.ts` 讀 `public/trends/<cityId>.json`，把內容與資料寫進 HTML，瀏覽器端只做 hydrate，不另外抓資料。
- 圖表是自畫 SVG（`src/trends/TrendsChart.tsx`），沒有新增套件。價格與成交量分兩張圖共用 X 軸，不用雙 Y 軸。
- 地圖行政區卡片啟用時顯示「看走勢」。

## 決定
- sitemap 收錄規則：近 4 個完整季至少一季有中位數。不符的區仍有頁面，只是不收。
- 比較限同一縣市，最多 3 區；比較清單不寫進網址。
- 換縣市、換行政區是整頁跳轉到該網址。
- `run_worker_first` 用 `!/trends/*.json` 讓資料檔照舊由靜態資產直出。
- `vite dev` 看不到走勢頁（內容來自預渲染），要用 `npm run build` 加 `npm run dev:worker`。

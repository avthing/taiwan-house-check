# 指南頁地圖截圖（#126）

地圖介面改版後重拍（需要 Playwright 的 Chromium，版本隨 `@playwright/test`）：

```powershell
npm run build
npm run dev:worker          # 另一個終端機，預設 http://127.0.0.1:8787
node scripts/guide-screenshots.ts                              # 全部重拍
node scripts/guide-screenshots.ts http://127.0.0.1:8787 nimby  # 只拍名稱含 nimby 的
npm run build               # 把新圖帶進 dist
```

- 輸出：`public/guide-shots/<名稱>-{desktop,mobile}.webp`。放在 `/guides/` 之外，因為該路徑由 Worker 接手。
- 步驟文字與尺寸在 `src/guides/guideShots.ts`；圈選框由腳本依 DOM 位置計算。
- 拍完要逐張打開檢查。土壤液化若上游即時圖層沒資料，畫面會出現「改顯示本站離線資料」提示，屬實際行為。

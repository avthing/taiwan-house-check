# 開發紀錄與接手指引

最後更新：2026-12-08

## 先讀什麼

1. 根目錄 `README.md`：目標範圍、資料來源、本機啟動方式。
2. `docs/spectra/changes/local-multilayer-prototype/`：目前已完成的本機原型（spec、design、tasks 含驗證證據）。
3. `docs/spectra/changes/livability-categories-score/`：進行中的分類圖層、資料盤點與評分。
4. `docs/spectra/parked/` 與 `docs/spectra/changes/multi-city-rollout/`：之後才做的範圍。

## 目前進度

- 已完成並驗證：多層疊圖、區均價卡片、離線地址搜尋、逐棟成交、縮放分層、金額與房屋類型篩選、五分類抽屜、8 個生活機能與嫌惡設施點位圖層（資料盤點見 `docs/research/poi-survey.md`）。
- 已完成並驗證（2026-12-08）：建物生活機能評分（`livability-categories-score` 任務 3.1–3.3）。權重與門檻經 Barry 確認並以全市 6,724 棟分布校正，決策紀錄見該 change 的 design.md；10 棟獨立驗證全數一致，紀錄見 `2026-12-08/livability-verification.md`。逐棟分數僅在本機版，公開版只有 12 行政區平均分。
- 進行中：無。
- 未開始：多城市。
- 延後：上線、CI 部署、免費額度驗證（見 `scaffold-and-cicd` 備註）。

## 派工方式

`2026-12-07-agy/` 內是當日給 agy 的任務書（agy-task-*.md）與驗收報告（agy-report-*.md），可直接當範本。流程：寫任務書（允許與禁止修改檔案、驗收標準、報告檔）→ 派工 → 驗收者獨立重跑 `npx tsc --noEmit`、`npx vitest run`、`npx vite build --outDir <暫存資料夾>`（不要覆蓋 `dist/`，會中斷執行中的服務）、`npm run check:local-output`，並看截圖。

## 本機啟動

見 README「本機開發」。服務：Vite `http://127.0.0.1:5173/`、Worker `http://127.0.0.1:8787/api/health`。資料產物（`data/raw/`、`dist/data/`）不進 git，需以 `package.json` 內的腳本重建。

## 硬規則

- Cloudflare 禁止手動部署，只能經 GitHub 觸發。
- 逐筆成交與門牌資料只放 `local-only/`，未確認授權前不得公開。
- 憑證不得貼進對話、log 或檔案。

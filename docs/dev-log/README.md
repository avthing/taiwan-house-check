# 開發紀錄與接手指引

最後更新：2026-12-09

## 先讀什麼

1. 根目錄 `README.md`：目標範圍、資料來源、本機啟動方式。
2. `docs/spectra/changes/local-multilayer-prototype/`：目前已完成的本機原型（spec、design、tasks 含驗證證據）。
3. `docs/spectra/changes/livability-categories-score/`：進行中的分類圖層、資料盤點與評分。
4. `docs/spectra/parked/` 與 `docs/spectra/changes/multi-city-rollout/`：之後才做的範圍。

## 目前進度

- 已完成並驗證：多層疊圖、區均價卡片、離線地址搜尋、逐棟成交、縮放分層、金額與房屋類型篩選、五分類抽屜、8 個生活機能與嫌惡設施點位圖層（資料盤點見 `docs/research/poi-survey.md`）。
- 已完成並驗證（2026-12-08）：建物生活機能評分（`livability-categories-score` 任務 3.1–3.3）。權重與門檻經 Barry 確認並以全市 6,724 棟分布校正，決策紀錄見該 change 的 design.md；10 棟獨立驗證全數一致，紀錄見 `2026-12-08/livability-verification.md`。逐棟分數僅在本機版，公開版只有 12 行政區平均分。
- 已完成並驗證（2026-12-08）：多城市第一期——新北市 release `newtaipei-20261206`（底圖、29 區界與均價、門牌搜尋、8 類 POI、逐棟成交、區平均分、前端城市切換），紀錄見 `2026-12-08/multi-city-rollout-ntpc-phase1.md`。已知缺口：新北淹水 SHP 未取得（圖層 unavailable）、公園地理編碼率 24.4%、新北本機版總量 139MB 超過閘門預設 100MB 上限（公開複本 97.3MB 通過）。
- 已完成並驗證（2026-12-09，分支 `feat/building-focus-mode`）：建物專注模式（點建物只顯示該棟、其他圖層不動）、500／1000／1500m geodesic 距離圈、明細面板圈內設施清單、設施圖示全面放大（POI 圓點 ≈1.58×、POI 圖示 ≈1.65×、叢集徽章 ≈1.25×），紀錄見 `2026-12-09/building-focus-mode.md`。
- 已完成並驗證（2026-12-09，分支 `feat/seven-cities`）：多城市第二批七市實作（桃園、臺中、臺南、高雄、新竹市、新竹縣、基隆），九市登記於 `src/cityConfig.ts` 與 `release.json`，七市公開包位於 repo 外 `~/workspace/city-bundles/` 待 Barry 上傳 GitHub Release，紀錄見 `2026-12-09/multi-city-rollout-seven-cities.md`。
- 已合併並驗證（2026-12-09，分支 `feat/combined-delivery`）：七市＋專注模式兩包合併（零文字衝突），typecheck 通過、219/219 測試全過、九市 Worker 冒煙通過，合併版已部署至預覽站 `taiwan-house-check-preview`（僅雙北資料），紀錄見 `2026-12-09/merge-combined-delivery.md`。待 Barry 上傳七市 Release 並將本分支合入 main。
- 已完成並驗證（2026-12-09，分支 `feat/poi-icons-nimby`）：嫌惡設施九市補齊（高壓電塔、污水廠、掩埋場、瓦斯槽、納骨塔、變電所補漏、矯正機關、機場；九市 1,006→13,460 筆）＋評分重算（機場／矯正機關不計分）＋九市公開包重組；POI 24 子類別專屬 pictogram、圖示自 zoom 13 起取代圓點、圖例同步顯示圖示。typecheck 通過、222/222 測試全過、九市閘門與冒煙通過，紀錄見 `2026-12-09/poi-icons-nimby-expansion.md`。待 Barry 以新包更新九市 Release（含雙北既有 Release 資產置換）。
- 已完成並驗證（2026-12-09，分支 `feat/poi-icons-nimby` 續）：高壓電塔輕級距＋嫌惡分組計算（Barry 拍板：電塔 ≤100m −8／≤300m −4／≤500m −1，與標準組分開計算、合計上限 −15），四市逐棟分數與區平均重算、四包重組並更新 `release.json`。typecheck 通過、227/227 測試全過、33,165 棟全量公式一致性與 20 棟獨立抽驗全過，紀錄見 `2026-12-09/nimby-tower-light-tier.md`。待 Barry 換上四包新資產（臺北、新北、桃園、臺南）後 push。
- 已完成並驗證（2026-12-09，分支 `feat/address-env-score`）：新功能「地址環境評分」— 任意地址（離線門牌）或地圖任意點（位置評分模式）即時算環境分數，不依賴成交紀錄；量測邏輯收斂為建置端／前端共用模組 `src/locationMeasure.ts`，一致性測試以真實 release 資料抽驗三市 6 棟＋1 棟淹水扣分建物逐欄位全等。typecheck 通過、247/247 測試全過，新版已部署預覽站 `taiwan-house-check-preview` 並 curl 冒煙通過（九市 manifest 200、未知 503、Range 206），紀錄見 `2026-12-09/address-env-score.md`。待 Barry 實看預覽站後合入 main；正式站未動。
- 已完成並驗證（2026-12-09，分支 `feat/flood-layers`，於隔離 clone 開發）：八市水利署第三代淹水潛勢圖層接入（24h 四情境 200/350/500/650、深度 0.3m 起、扣分 8/12/16/20＋深度加成、cap −20）＋三市評分重算＋八個公開包重組，紀錄見 `2026-12-09/flood-layers-eight-cities.md`。
- 已合併並驗證（2026-12-09，分支 `feat/combined-2`）：地址環境評分＋八市淹水兩包合併（零文字衝突，熱區 `build-livability-scores.ts` 自動合併後逐處人工核對語意），typecheck 通過、256/256 測試全過、淹水接入後一致性複驗 5/5、九包閘門違規 0，合併版已部署預覽站 `taiwan-house-check-preview`（九市皆含淹水資料），紀錄見 `2026-12-09/merge-combined-2.md`。待 Barry 先換八個 Release 資產、再將本分支合入 main。
- 收尾小修完成（2026-12-09，分支 `feat/combined-2`）：合併回報列的兩件待辦已修 — 一致性測試淹水斷言改資料驅動（依各市 manifest 判斷，新舊兩種 dist 全套各 256/256 通過）、位置評分淹水資料日期改讀各市 manifest 來源日期（第三代各市為 null 不顯示，不再寫死臺北的 2023-12-31）；預覽站已以修正版重新部署驗證，紀錄見 `2026-12-09/combined-2-followup-fixes.md`。
- 進行中：無。
- 未開始：無（多城市九市實作已全數完成，待上傳 Release 與合入 main）。
- 延後：上線、CI 部署、免費額度驗證（見 `scaffold-and-cicd` 備註）。

## 派工方式

`2026-12-07-agy/` 內是當日給 agy 的任務書（agy-task-*.md）與驗收報告（agy-report-*.md），可直接當範本。流程：寫任務書（允許與禁止修改檔案、驗收標準、報告檔）→ 派工 → 驗收者獨立重跑 `npx tsc --noEmit`、`npx vitest run`、`npx vite build --outDir <暫存資料夾>`（不要覆蓋 `dist/`，會中斷執行中的服務）、`npm run check:local-output`，並看截圖。

## 本機啟動

見 README「本機開發」。服務：Vite `http://127.0.0.1:5173/`、Worker `http://127.0.0.1:8787/api/health`。資料產物（`data/raw/`、`dist/data/`）不進 git，需以 `package.json` 內的腳本重建。

## 硬規則

- Cloudflare 禁止手動部署，只能經 GitHub 觸發。
- 逐筆成交與門牌資料只放 `local-only/`，未確認授權前不得公開。
- 憑證不得貼進對話、log 或檔案。

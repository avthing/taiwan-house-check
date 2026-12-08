## 1. 分類與資料盤點

- [x] 1.1 左側五分類按鈕與抽屜重構完成，徽章顯示各類已勾選數；驗證：`tests/LayerPanel.test.tsx` 通過，截圖 `docs/dev-log/2026-12-07-agy/` 與 agy-report-4c-4d.md 第 4 節確認整合穩定。已由 agy 完成。
- [x] 1.2 資料盤點報告：每個候選資料集有網址、格式、座標系統、筆數、台北筆數、授權、更新日期與可用結論，寫入 `docs/research/poi-survey.md`；驗證：Claude 逐項抽樣下載核對至少 5 個資料集，並確認 OSM Overpass 備案可用。已完成：盤點結果落檔於 `docs/research/poi-survey.md`；三項未納入資料集的個別原因待補。（Requirement: Dataset survey before building a layer） [after: 1.1]

## 2. 點位圖層

- [x] 2.1 交通類圖層（捷運出入口、YouBike 站點、公車站牌，依盤點結果）輸出 `poi/*.geojson` 並登記 manifest；驗證：`npm run prepare:local-release` 通過，排除 local-only 的複本以不加旗標的嚴格閘門通過（82／82），畫面抽查 5 個點。證據：`docs/dev-log/2026-12-07-agy/codex-report-poi.md`。（Requirement: Minimal POI fields and notices） [after: 1.2]
- [x] 2.2 醫療與生活類圖層（醫院診所、超商、超市、公園）；驗證：點擊 Popup 只含名稱、子類別、來源與日期，縮放 13 與 15 的顯示符合門檻。（Requirement: Zoom thresholds and non-color cues） [after: 1.2]
- [x] 2.3 嫌惡設施類圖層（加油站與加氣站、鄰避設施、污染場址、變電所、殯儀館與焚化爐，以盤點可用者為準）與 `usageNotice`；驗證：說明文字含指定句，`tests/public-output-gate.test.ts` 新增 `poi/` 規則測試通過。（Requirement: Public output gate keeps passing） [after: 1.2]
- [x] 2.4 README「資料來源」新增 POI 資料集與 OSM ODbL 標示；驗證：每個已上線圖層在 README 都能找到來源、授權與更新日期。 [after: 2.3]

## 3. 評分

- [x] 3.1 與 Barry 確認權重與距離門檻（建議值加台北分布實測）；驗證：決策記錄在本 change 的 design。已完成（2026-12-08）：權重 30／25／15／10、權重可調、嫌惡緩衝 500m 經 Barry 核准；全市 6,724 棟分布校正後微調生活機能與公園兩面向門檻，理由與分位數見 design.md「3.1 決策紀錄」。 [after: 2.3]
- [x] 3.2 建置階段預算各建物各面向距離與分數；驗證：10 棟抽樣獨立腳本重算一致。已完成（2026-12-08）：`scripts/build-livability-scores.ts` 串入 `prepare:local-release`；獨立驗證（Python 暴力距離＋自寫 ray-casting）10 棟各面向與總分誤差全為 0，紀錄見 `docs/dev-log/2026-12-08/livability-verification.md`。公開版衍生 12 行政區平均分 `district-score.geojson` 並通過公開閘門。（Requirement: Published formula and calibration） [after: 3.1]
- [x] 3.3 建物明細顯示總分、各面向與展開說明，標示參考分數；驗證：UI 測試與截圖，無資料面向顯示「未計分」。已完成（2026-12-08）：`src/LivabilityScorePanel.tsx`（總分、六面向展開明細、權重滑桿即時重算、資料更新日期、「未計分」狀態），`tests/livability-ui.test.tsx` 與 `tests/livability-score.test.ts` 通過；行政區卡片同步顯示區平均參考分數。（Requirement: Reference score with visible breakdown; Not an investment judgment） [after: 3.2]

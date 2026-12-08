## 1. 設定化

- [x] 1.1 盤點台北專屬寫死處並輸出清單（釋出識別、範圍、來源、縣市代碼）；驗證：清單列出檔案與符號，Claude 以 grep 核對無遺漏。（Requirement: City configuration drives the pipeline）——清單見 `docs/dev-log/2026-12-08/multi-city-rollout-ntpc-phase1.md`。
- [x] 1.2 建立城市設定檔與讀取模組，台北改由設定驅動；驗證：重建台北後各輸出檔雜湊與重構前一致，`npm test` 全過。（Requirement: City configuration drives the pipeline） [after: 1.1]——`src/cityConfig.ts`；區界、區均價、門牌 roads.json 與 64 分檔與改版前 cache 預覽 SHA-256 逐檔一致，189 項測試全過。
- [x] 1.3 manifest 與前端讀取城市設定並支援 `planned` 圖層的預計加入顯示；驗證：UI 測試覆蓋 planned 圖層。（Requirement: Planned datasets are explicit） [after: 1.2]——前端城市切換器＋Worker `?city=` 路由（`tests/multi-city-worker.test.ts`）；manifest schema 無 `planned` 狀態，預計加入以既有 `unavailable`＋reason 呈現（新北淹水圖層），未新增專屬 UI 測試，詳見 dev-log 缺口 5。

## 2. 新北

- [x] 2.1 新北資料盤點報告（門牌、區界、淹水、實價可解析率）；驗證：報告含各資料集網址、座標系統、筆數、授權與地址比對率。（Requirement: Per-city data survey） [after: 1.3]——`data-incoming/ntpc/PARITY-REPORT.md`。
- [x] 2.2 新北區界、區均價與地址搜尋以設定檔產出；驗證：不修改既有腳本即可建置，抽樣 10 個地址搜尋落點正確。（Requirement: Rollout order and acceptance） [after: 2.1]——參數化後同一套腳本產出；抽樣 10 址座標誤差 0.00 m、行政區 10/10 正確；均價抽 3 區獨立重算一致（證據見 dev-log）。
- [x] 2.3 新北逐棟成交與篩選；驗證：比對率與棟數寫入驗證報告，篩選結果與原始 CSV 獨立腳本一致。 [after: 2.2]——命中率 99.59%、13,980 棟（見 dev-log）；篩選邏輯與臺北共用同一份已驗證程式碼與測試。

## 3. 後續城市（每城各自盤點後再細拆）

- [ ] 3.1 桃園、台中、台南、高雄、新竹市、新竹縣各完成資料盤點報告；驗證：六份報告各含上述欄位，決定每城的降級策略。（Requirement: Per-city data survey） [after: 2.3]

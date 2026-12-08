## 1. 規格確認與官方資料盤點

- [ ] 1.1 拍板評分扣分範圍（決策 1：評分扣分範圍是否跟著擴大）、圖層拆分粒度（決策 2：圖層拆分粒度）與多城市覆蓋一致策略（決策 3：多城市覆蓋一致性）；驗證：三項決策寫入 `design.md` 並經 Barry 確認。
- [ ] 1.2 實地盤點第一批官方公開資料集（環境部焚化廠／掩埋場、國土署污水廠、內政部殯葬／靈骨塔、法務部矯正署、民航局機場）與第二批資料（OSM 高壓電塔／線、能源署儲氣設施、內政部登記立案宮廟）之網址、授權與雙北覆蓋品質；驗證：產出盤點紀錄確認皆為零費用合法開放資料（Requirement: Official NIMBY registries enrich point layers with licenses）。 [after: 1.1]

## 2. 建置管線與評分規則更新

- [ ] 2.1 擴充 `scripts/build-poi-layers.ts` 與 `scripts/assemble-release-assets.ts` 解析新嫌惡資料集、執行門牌地理編碼與去重，並寫入完整來源授權與排除項目（基地台、特種行業）；驗證：`npm run check:public-output` 確認僅含公開白名單欄位、零禁用欄位外洩（Requirement: Official NIMBY registries enrich point layers with licenses; Requirement: Restricted or legally sensitive categories are explicitly excluded）。 [after: 1.2]
- [ ] 2.2 依決策 1 更新 `scripts/build-livability-scores.ts` 與 `src/livabilityScore.ts` 給分標準說明；驗證：`tests/livability-score.test.ts` 與抽樣重算一致。 [after: 2.1]

## 3. 前端獨立開關、測試與發佈

- [ ] 3.1 更新 `src/layerTypes.ts` 與 `src/TaipeiMap.tsx` 依子類別提供獨立開關（登記宮廟預設關閉）、形狀＋文字雙重圖例與排除揭露文案；驗證：UI 測試確認各嫌惡圖層可獨立開關且說明列明排除基地台與特種行業（Requirement: NIMBY subcategories are independently toggleable; Requirement: Restricted or legally sensitive categories are explicitly excluded）。 [after: 2.1]
- [ ] 3.2 重組裝雙北公開圖資包、驗證每城市 `public-output-gate` 額度與 `check:assets`、執行 `npm test` 並上傳新版 GitHub Release；驗證：全套自動化測試與雙城公開閘門零違規。 [after: 2.2, 3.1]

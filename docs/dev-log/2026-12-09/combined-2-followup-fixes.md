# feat/combined-2 收尾小修：一致性測試資料驅動＋淹水資料日期改讀各市 manifest

日期：2026-12-09
分支：`feat/combined-2`（接續合併 commit `2006f21`／dev-log `834523c`）
commits：`457dcec`（測試）、`8ccf1c4`（前端日期）

合併回報（MERGE2-REPORT）「未驗證／注意事項」列了兩件待辦，本次全數修完。

## 小修一：一致性測試的淹水斷言改資料驅動

- 原問題：`tests/location-score-consistency.test.ts` 硬編碼「僅臺北有淹水計分」（可用性對照表寫死 `{ taipei: true, newtaipei: false, taoyuan: false }`，另有一條臺北專屬的淹水建物測試寫死情境鍵 `78.8/100/130mm` 與 `worstScenario = 130mm`）。八市淹水上線、dist 重新同步後必然變紅。
- 改法：可用性、情境鍵集合、淹水資料日期一律由測試實際載入的各市 manifest 推導（圖層存在＋狀態可用＋情境帶 dataUrl；情境鍵以 `scenarioKeyFromUrl` 自 dataUrl 檔名推導，與建置端／前端同一規則）：
  - 淹水可用的城市：逐市找一棟受淹水扣分的建物，驗證即時評分與預算分數逐欄位一致（含量測 hazard），並驗證其 worstScenario 屬於該市 manifest 宣告的情境集合。
  - 淹水不可用的城市：驗證量測輸入不含淹水情境、`includeFlood` 為 false，且抽樣建物的預算量測 `hazard.worstScenario = null`、`deduction = 0`（淹水未計入）。
  - 至少一市有淹水資料才算驗證成立（避免全跳過變假綠）。
- 雙狀態驗證：舊 dist（僅臺北有淹水）全套 256/256 通過；以淹水 staging 資料（新北／桃園）換入模擬新 dist 後本測試 5/5 通過；再以九包公開資料實際重組 dist（`npm run build` 同步）後全套 256/256 再次通過。驗證後 dist 已還原為原組裝狀態。

## 小修二：位置評分淹水資料日期改讀各市 manifest

- 原問題：`src/locationScore.ts` 的 `collectLocationMeasureInput` 在淹水可用城市把 `hazardUpdatedAt` 寫死 `'2023-12-31'`（臺北 KML 資料集 121550 的日期），第三代淹水城市（建置端以 `hazardUpdatedAt: null` 組裝、manifest 來源 `sourceUpdatedAt: null`）的評分卡會顯示臺北的日期。
- 資料流查證：建置端 `generateLivabilityScores` 的 `hazardUpdatedAt`（臺北預設 2023-12-31、第三代各市傳 null）與各市 manifest 淹水圖層 `sources[0].sourceUpdatedAt` 一致（臺北 2023-12-31、第三代各市 null）。
- 改法（最小化）：前端改讀該城市自己 manifest 淹水圖層的 `sources[0].sourceUpdatedAt`，為 null 時 `hazardUpdatedAt` 為 null，評分卡不顯示日期。不碰分數與量測邏輯；小修一的資料驅動斷言同時涵蓋此日期（可用城市的 `hazardUpdatedAt` 必須等於該市 manifest 來源日期），舊寫死寫法在新 dist 狀態下會被此斷言抓到。

## 驗證

- typecheck 通過；npm test 256/256 全過（舊 dist 與新 dist 兩種狀態各跑一次全套，皆 256/256）。
- 一致性複驗：新北板橋區中山路一段50巷36號（預算分數 63、淹水量測 worstScenario `24h650`、深度 0.3-0.5、扣分 20）在新 dist 狀態下即時重算與預算逐欄位一致，分數未受小修影響（兩修皆未動量測／分數邏輯）。
- 預覽站已以修正後 build 重新部署（資料沿用九包公開組裝）：首頁 200、九市 manifest 200 且淹水皆 available（臺北 3 情境、八市各 4 情境）、未知城市 503、九市 PMTiles Range 皆 206；部署後 JS bundle 已不含寫死的 `2023-12-31` 字串。正式站未動、未 push、city-bundles 未更動。
- 操作備註：本機以 city-bundles 的 tar 解壓同步時，tar 會因 ownership 還原失敗（條目 uid 0／gid 65534、本環境不可 chown）；以 `TAR_OPTIONS=--no-same-owner` 執行 sync 即可，檔案內容不受影響。

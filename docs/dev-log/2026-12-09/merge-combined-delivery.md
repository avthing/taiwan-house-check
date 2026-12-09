# 兩包合併紀錄（七市實作＋建物專注模式 → `feat/combined-delivery`）

日期：2026-12-09
分支：`feat/combined-delivery`（自 `feat/seven-cities` `feeebb5` 開出；未 push、未部署正式站、未建立 GitHub Release）
合併 commit：`b622bab`（merge `ca1951d`）

## 合併方式

- 專注模式的改動在獨立 clone `~/workspace/thc-focus` 原為未提交狀態，先於該 clone 提交為 `ca1951d`（`feat/building-focus-mode`），再以 `git fetch` 自本機路徑取回為 `import/focus-mode`，以 `--no-ff` merge 進 `feat/combined-delivery`。
- **結果：零文字衝突**（ort 策略自動合併完成）。原預期衝突點為 `src/TaipeiMap.tsx`、`src/styles.css`、`tests/TaipeiMap.test.tsx`，經逐一人工核對，兩邊修改不重疊：
  - 七市分支（`feeebb5`）未修改 `src/TaipeiMap.tsx` 與 `src/styles.css` 本體；其前端改動為新增 `src/cityConfig.ts`、`tests/TaipeiMap.test.tsx` 城市下拉期望 +7 行，其餘在 `scripts/`、`release.json`、`package.json`。
  - 專注模式改動集中在 `src/TaipeiMap.tsx`、`src/styles.css`、新增 `src/focusMode.ts` 與 `tests/focus-mode*.test.*`，與七市改動檔案／區塊無交集。
- 語意核對：合併後 `src/TaipeiMap.tsx` 同時含 `cityConfig` 引用（九市下拉）與 `focusMode` 邏輯（`focus-circles` 圖層、`focusBuildingIdRef`、圈內設施統計），兩邊功能皆保留。

## 驗證結果（合併後實際重跑）

- `npm run typecheck`：通過。
- `npm test`：25 個測試檔、**219/219 全過**（七市分支 209 項＋專注模式新增 10 項，含 `focus-mode-ui.test.tsx` 專注模式整合測試與 `seven-cities-worker.test.ts`）。
- 七市公開閘門複核（不重新組裝）：`~/workspace/city-bundles/` 七包以 sha256sum 實檔比對 `release.json`，sha256 與 bytes **逐一相符**，且皆低於各自 `publicBundleMaxBytes` 額度。
- 臺北＋新北回歸：`npm run check:local-output` 通過（臺北 96 檔／68,340,307 bytes、新北 112 檔／139,177,397 bytes，與七市報告一致）。
- Worker 冒煙（真實資產，一次性 vitest 檔驗後刪除，比照七市分支做法）：資產根目錄 = 主 repo `dist`（雙北本機資料）＋七市公開包解開內容；預設回臺北、九市 `?city=` 各回該市 manifest、未知城市 503、九市 PMTiles Range 皆 206 且回應內容具 PMTiles magic header，共 20 項全過。
- 未執行完整 `npm run build` 的 Release 同步步驟：七市 GitHub Release 尚未建立（待 Barry 上傳），同步下載必 404，屬預期；前端建置改用 `npm run build:frontend`。

## 預覽站更新

- 以合併後程式碼 `build:frontend` 建置（`dist/data` 雙北本機資料原樣保留，建置前後檔案數與 bytes 不變），部署至 **`taiwan-house-check-preview`**（211 檔），正式站 `taiwan-house-check` 未更動。
- 部署後 curl 驗證：首頁 200、`/api/layers` 預設回臺北 manifest、新北 `?city=newtaipei` 200、臺北 PMTiles Range 206（Content-Range `bytes 0-99/26489634`）、前端 JS 為含專注模式的新 bundle。
- 預覽站 dist 僅含雙北資料，七市於預覽站回 503（七市本機組裝資料不在主 repo dist 內）；七市資料待 Barry 上傳 GitHub Release 後由正式管線同步。

## 交付

- 合併交付包：`~/workspace/taiwan-house-check-combined-package.zip`，內含相對 main `0bd74e2` 的程式碼差異檔集與 `MERGE-REPORT.md`（含 Barry 上傳步驟）。
- 七市公開包不入 zip，位於 `~/workspace/city-bundles/`，上傳資訊見 `MERGE-REPORT.md`。

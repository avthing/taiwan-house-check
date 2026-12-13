<!-- 標題用「[標籤] 繁體中文描述」，寫使用者看得懂的話。標籤見 CONTRIBUTING.md。 -->

## 摘要

這個 PR 做了什麼、為什麼要做（一兩段就好）。

## 改了什麼

- 前端：
- Worker／資料：

## 上線前需要維護者做的設定

沒有就寫「無」。例如新的 secret、Cloudflare 設定、需要先上傳的 Release 資產。

## 驗證

- typecheck、測試、build、閘門的結果（附數字，例如 568 passed）
- 你實際操作預覽站看到的結果
- UI 變更請附前後截圖

## 已知缺口

還沒做、做不到、刻意不做的部分。

## 每個 PR 都要確認

- [ ] 這個 PR 的 **base 是 `develop`**（只有維護者的 `develop` → `main` 發版 PR 才開向 `main`）。
- [ ] 提交訊息是 `[標籤] 繁體中文描述`，沒有 `feat:`、`fix:` 前綴。
- [ ] 改了行為就補了測試；`npm run typecheck`、`npm test`、`npm run check:public-output`、`npm run check:assets` 都通過。
- [ ] 使用者看得到的變化，已在 `CHANGELOG.md` 的「未發布」加一行（純內部重構或維護可以不加，並在摘要說明）。
- [ ] 相關文件一起更新了（README、`docs/data-sources.md`、`docs/analytics-events.md`、`docs/UI-GUIDELINES.md` 等，沒有相關就不用）。
- [ ] 沒有提交憑證、原始資料或 `.env*`；沒有手動部署。
- [ ] 沒有改動 `package.json` 的 `version`、也沒有打 tag（版號與 tag 只在發版時由維護者處理）。

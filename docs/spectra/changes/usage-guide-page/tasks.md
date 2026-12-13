## 1. 頁面骨架與入口

- [ ] 1.1 （估 55 分鐘）新增 `/guide` 路由（入口頁、vite input、worker、wrangler 與 `pmtiles-range` 陣列四處）與空頁面骨架。驗收：`tests/guide-routing.test.ts` 與預覽站 `/guide`、`/guide/` 皆 200。 （對應需求：Guide page and entry points。設計：獨立 `/guide` 頁，而不是放進 `/intro`）
- [ ] 1.2 [after: 1.1] （估 30 分鐘）`/intro` 與地圖頂欄加入口連結，桌機頂欄在 ≥ 640px 顯示、不讓 375px 頂欄更糟。驗收：元件測試與量測 375px 頂欄 `scrollWidth` 不增加。 （對應需求：Guide page and entry points）
- [ ] 1.3 [after: 1.1] （估 25 分鐘）統計事件頁面白名單加入 `guide`（前端與 worker 一致）。驗收：worker 測試接受 `guide`、拒絕未知頁面；拒絕同意時不送事件。 （對應需求：Accessible and privacy-respecting）

## 2. 教學資料與步進元件

- [ ] 2.1 [after: 1.1] （估 45 分鐘）定義教學資料結構與 7 個類別、新手／專家標記、目的導向分類導覽與篩選。驗收：資料型別檢查與渲染測試涵蓋「僅新手」篩選。 （對應需求：Task-oriented categories）
- [ ] 2.2 [after: 1.1] （估 60 分鐘）步進元件：截圖、高亮與箭頭、播放／暫停／上一步／下一步、步驟計數、鍵盤左右鍵、減少動態偏好、替代文字。驗收：元件測試涵蓋手動步進、減少動態、鍵盤。 （對應需求：Step-through screenshot animation；Accessible and privacy-respecting。設計：步進截圖加 CSS 高亮，不用影片或 GIF）

## 3. 截圖產生

- [ ] 3.1 [after: 2.1] （估 60 分鐘）截圖腳本與固定合成資料：固定視窗（桌機、手機）、輸出 WebP、目標不存在即失敗並指出教學步驟。驗收：連跑兩次檔名與步數相同；故意破壞一個目標時腳本失敗並指出位置。 （對應需求：Reproducible screenshots。設計：截圖由 Playwright 腳本以合成資料產生）
- [ ] 3.2 [after: 3.1] （估 45 分鐘）量測截圖總大小與檔案數並調整格式／尺寸。驗收：單檔 < 25 MiB 且總檔數仍在每版 20,000 內，結果寫入 dev-log。 （對應需求：Reproducible screenshots）

## 4. 內容撰寫

- [ ] 4.1 [after: 2.2, 3.1] （估 60 分鐘）類別 1 與 2：條件找房與新手快捷（含屋齡與 921 篩選）、實價點與行政區均價。驗收：每則步驟的控制項都存在於現行介面，白話規則自檢通過。 （對應需求：Plain language and only existing features；Task-oriented categories）
- [ ] 4.2 [after: 2.2, 3.1] （估 60 分鐘）類別 3 與 4：位置評分與周邊設施圖表、淹水／土壤液化／嫌惡設施。驗收：同上。 （對應需求：Plain language and only existing features；Task-oriented categories）
- [ ] 4.3 [after: 2.2, 3.1] （估 60 分鐘）類別 5、6、7：建物明細與屋齡耐震、網址分享／設定／手機、資料來源／隱私／回饋。驗收：同上。 （對應需求：Plain language and only existing features；Task-oriented categories）
- [ ] 4.4 [after: 4.1, 4.2, 4.3] （估 40 分鐘）白話審稿：每句長度、術語首次解釋、無未解釋縮寫；並核對所有提及功能皆存在。驗收：自檢清單與可重跑的檢查腳本輸出。 （對應需求：Plain language and only existing features。設計：白話標準先定可檢查的規則）

## 5. 驗證與上線

- [ ] 5.1 [after: 4.4] （估 45 分鐘）完整驗證與預覽：`tsc`、`vitest`、`vite build`、桌機與手機截圖無溢出、減少動態無自動播放。驗收：附輸出，推分支給 Barry 看預覽網址。
- [ ] 5.2 [after: 5.1] （估 40 分鐘）依 Barry 預覽意見修正，更新 `docs/UI-GUIDELINES.md`（`/guide` 與步進元件規則）、開 PR、CI 綠後合併並驗證正式站 `/guide`。驗收：正式站 `/guide` 200 且 main 的 Workers Builds 與 CI 皆成功。

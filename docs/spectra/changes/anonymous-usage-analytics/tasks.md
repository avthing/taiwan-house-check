## 1. 同意與匿名身分

- [x] 1.1 （估 50 分鐘）同意狀態機與匿名 ID：同意／拒絕／GPC／DNT、拒絕或撤回時刪除 ID、90 天輪換。驗收：`tests/analytics-consent.test.ts` 涵蓋 89 天保留與 91 天更換、拒絕時無任何網路請求。 （對應需求：Consent gate for behavioural events；Anonymous visitor ID with rotation）

## 2. 事件收集與 Worker

- [x] 2.1 [after: 1.1] （估 60 分鐘）前端事件模組：白名單事件、分級純函式、篩選序列化器（兩秒防抖、預設不送）、地圖狀態訂閱。驗收：`tests/analytics-filters.test.ts` 確認不含精確數值。 （對應需求：Whitelisted, banded event payloads。設計：事件白名單、分級與欄位對映；事件傳送用不帶憑證的 fetch keepalive）
- [x] 2.2 [after: 1.1] （估 60 分鐘）Worker `POST /api/e`：同源檢查、2 KiB 上限、白名單與型別驗證、寫入 `EVENTS`（含 hostKind、台北時間時段、國家）。驗收：`tests/analytics-worker.test.ts` 涵蓋 400／403／204 與無 binding 不拋錯。 （對應需求：Server-side validation and storage。設計：事件白名單、分級與欄位對映）

## 3. 介面、隱私頁與信標

- [x] 3.1 [after: 1.1] （估 45 分鐘）首次進站同意橫幅，兩顆按鈕同等重量，出現在 intro、map、sources，不阻擋操作。驗收：`tests/privacy-ui.test.tsx` 與 390 寬、1440 寬截圖。 （對應需求：Consent gate for behavioural events）
- [x] 3.2 [after: 3.1] （估 60 分鐘）獨立 `/privacy` 頁（四處路由：入口頁、vite input、worker、wrangler）、頁內開關、設定面板與頁尾入口、桌機頂欄連結。驗收：`tests/privacy-routing.test.ts` 與頁面截圖。 （對應需求：Plain-language privacy page）
- [x] 3.3 （估 30 分鐘）以 `VITE_CF_WA_TOKEN` 控制的 Web Analytics 信標。驗收：`tests/web-analytics-beacon.test.ts`，未設值的建置產物不含 `cloudflareinsights`。 （對應需求：Basic traffic stays without consent。設計：流量面用 Cloudflare Web Analytics，行為面自送事件）

## 4. 上線與設定

- [x] 4.1 [after: 2.2, 3.3] （估 20 分鐘）Barry 在 Cloudflare 啟用 Analytics Engine、建立 Web Analytics 站點並在 Workers Builds 設 `VITE_CF_WA_TOKEN`。驗收：重試建置成功，正式站頁面含信標。
- [x] 4.2 [after: 3.2, 4.1] （估 20 分鐘）PR #39 合併後驗證正式站：`/privacy` 200、`/api/e` 亂格式 400／跨站 403／合法 204、`/api/health` 正常。

## 5. 補屋齡事件與文件

- [ ] 5.1 （估 55 分鐘）`filter_apply` 事件補屋齡與 921 條件欄位（級距化），同步 worker 的 strict schema、序列化器與測試。驗收：新欄位往返測試，且 worker 仍拒絕未知欄位。 （對應需求：Whitelisted, banded event payloads。設計：事件白名單、分級與欄位對映）
- [ ] 5.2 （估 15 分鐘）修正 `docs/analytics-events.md`：Analytics Engine 需先在帳號啟用（錯誤碼 10089）。驗收：文件內容審閱，不再出現「無須先啟用」。

## 6. 每日彙總與管理頁

- [ ] 6.1 （估 50 分鐘）D1 彙總資料表結構與 migration、`wrangler.jsonc` 綁定；Barry 建立 D1 並提供資料庫識別。驗收：migration 在本機測試庫可重複執行，資料表無任何匿名 ID 欄位。 （對應需求：Daily aggregation into durable storage。設計：原始事件與彙總分層保存）
- [ ] 6.2 [after: 6.1] （估 60 分鐘）每日排程：讀前一個台北日曆日的原始事件彙總進 D1，重跑同一天為覆寫。API 權杖由 Barry 存為 Worker secret。驗收：與原始查詢計數對照一致的測試，重跑不重複。 （對應需求：Daily aggregation into durable storage；Distinct visitors per day without cross-day linking。設計：原始事件與彙總分層保存）
- [ ] 6.3 [after: 6.1] （估 55 分鐘）唯讀統計 API，Worker 驗證 Access JWT（簽章、aud、iss、期限）。驗收：無或錯誤權杖回 401／403，有效權杖回資料。 （對應需求：Protected admin statistics page。設計：管理頁由 Cloudflare Access 保護並在 Worker 驗證）
- [ ] 6.4 [after: 6.3] （估 60 分鐘）管理統計頁：台北時段與星期、縣市與行政區分佈、熱門篩選級距、功能漏斗，可選日期範圍。驗收：元件測試與桌機截圖；Barry 設定 Access 政策後實際登入驗證。 （對應需求：Protected admin statistics page）
- [ ] 6.5 [after: 6.2, 6.4] （估 30 分鐘）`/privacy` 補長期保存每日計數的說明並驗證正式站。驗收：頁面文字與實際保存行為一致。 （對應需求：Privacy page reflects long-term storage；Plain-language privacy page）

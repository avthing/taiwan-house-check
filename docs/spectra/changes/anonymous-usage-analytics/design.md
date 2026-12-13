## Context

專案沒有帳號系統，網站部署在 Cloudflare Workers（Git 整合自動部署，嚴禁手動部署）。上線前沒有任何分析機制、也沒有隱私聲明；回饋表單會載入 Turnstile 並把內容送到 GitHub issue。Barry 已拍板（2026-12-12 拷問）：匿名但可辨識回訪、要同意橫幅、拒絕後仍保留最基本流量、篩選值分級記錄、獨立 `/privacy` 頁、第二階段要長期保存與受保護的管理頁。

## Goals / Non-Goals

**Goals:**

- 以最小個資風險回答「幾點來、看哪些縣市、用什麼篩選、功能漏斗」。
- 使用者能清楚知道並隨時關閉。
- 預覽站與正式站的資料可分辨。

**Non-Goals:**

- 個別使用者軌跡、跨站追蹤、A/B 測試、第三方分析服務、帳號。

## Decisions

### 流量面用 Cloudflare Web Analytics，行為面自送事件

Web Analytics 免 cookie 且免寫程式，但不知道篩選條件與縣市行政區，所以行為面另送事件到 Analytics Engine。信標以建置變數 `VITE_CF_WA_TOKEN` 控制，未設值則完全不注入。拒絕同意後信標仍載入（Barry 拍板）。

### 事件傳送用不帶憑證的 fetch keepalive

W3C Beacon 規格會附帶可用的 Cookie，且無法對單次呼叫指定 referrer。為保護隱私，一般瀏覽器走 `fetch` keepalive 並省略憑證；只有瀏覽器停用 Cookie 且位於不帶查詢參數的已知頁面時才優先用 `sendBeacon`。

### 事件白名單、分級與欄位對映

事件名稱與欄位由 worker 以白名單驗證；分級規則（總價每 500 萬、單價每 10 萬/坪、距離固定檔位）寫成純函式。欄位對映（blobs／doubles 順序）以 `docs/analytics-events.md` 為單一事實來源，本 design 不重複。

### 原始事件與彙總分層保存

原始事件放 Analytics Engine（保留期依 Cloudflare 公告約 3 個月，**此為依官方文件的說法，尚未由我們實測**）；每日彙總放 D1 長期保存，只存計數，不存匿名 ID。每日不重複訪客數只存一個整數。

### 管理頁由 Cloudflare Access 保護並在 Worker 驗證

Access 負責登入，Worker 另外驗證 `Cf-Access-Jwt-Assertion`（簽章、`aud`、`iss`、期限）。Worker 的驗證是第二道防線，不單靠路徑規則。

## Implementation Contract

- **Behavior**：見 `specs/anonymous-usage-analytics/spec.md` 與 `specs/usage-stats-dashboard/spec.md`。
- **Interface**：`POST /api/e`（JSON，≤ 2 KiB，204／400／403）；`EVENTS` Analytics Engine 綁定（dataset `house_check_events`）；第二階段新增 D1 綁定、排程觸發與唯讀統計 API，具體名稱於實作時寫入 `docs/analytics-events.md`。
- **Failure modes**：binding 不存在時 `/api/e` 仍回 204 不拋錯；彙總任務失敗時不寫半套資料，下次重跑同一天為覆寫；Access 驗證失敗一律拒絕。
- **Acceptance criteria**：`npx tsc --noEmit` 0 錯誤；`npx vitest run` 全過；拒絕同意時以 Playwright 攔截確認 0 筆 `/api/e` 請求且無 `vid`；正式站 `/privacy` 200、信標存在、`/api/e` 對亂格式 400、對跨站 403；第二階段另需彙總計數與原始查詢一致的對照測試。
- **Scope**：範圍內為上列前端、worker、`wrangler.jsonc` 與 `docs/analytics-events.md`；範圍外為任何第三方分析、帳號、個別使用者軌跡、`scripts/**` 與資料包。

## Risks / Trade-offs

- **Analytics Engine 必須先在帳號啟用**：2026-12-12 合併後正式站建置因錯誤 10089 失敗（預覽分支只上傳版本不會報錯），Barry 啟用後重試成功。文件須如實寫「需先啟用」。
- **排程讀取原始事件需要 API 權杖**：Account Analytics 讀取權限，須存成 Worker secret；權杖不進程式碼、不貼進對話。**未驗證**：免費方案可否使用 Analytics Engine SQL API 與 Cron Trigger 的額度，實作前需查證並保留降級方案（只保留 3 個月原始資料、管理頁改在 Cloudflare Dashboard 直接查）。
- 拒絕同意者仍有 Web Analytics 的流量計數，隱私頁須說清楚。
- 匿名 ID 90 天輪換，無法追蹤超過 90 天的回訪。

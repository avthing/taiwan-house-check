## Why

Barry 想知道使用者幾點來、看哪些縣市、用了什麼篩選、哪些功能被用到，用來決定產品優先順序。專案原本沒有任何網站分析或追蹤機制，也沒有隱私聲明。買房查詢屬偏私密行為，所以必須匿名、可拒絕，並公開說明記什麼與不記什麼。

本 change 補記 2026-12-13 已上線的第一階段（PR #39），並規劃尚未做的第二階段（補屋齡事件欄位、每日彙總與管理統計頁）。

## What Changes

- **已上線（第一階段）**：同意橫幅、獨立 `/privacy` 頁、匿名事件上報到 Cloudflare Analytics Engine（`POST /api/e`）、Cloudflare Web Analytics 信標（以 `VITE_CF_WA_TOKEN` 控制）、設定面板與頁尾的隱私入口。
- **待做（第二階段）**：
  - 篩選事件補上屋齡與 921 條件欄位（依賴 `age-921-filter`，已上線）。
  - 修正文件中「Analytics Engine 無須先啟用」的錯誤說法（實際上線時因未啟用而部署失敗，錯誤碼 10089）。
  - 每日排程把原始事件彙總進 D1 長期保存（只存計數，不存匿名 ID）。
  - 受 Cloudflare Access 保護的管理統計頁，只有 Barry 能看。
  - `/privacy` 補上長期保存彙總資料的說明。

## Non-Goals

- 不記 IP、地址搜尋文字、座標、User-Agent 原文、回饋表單內容或任何自由文字。
- 不記精確價格與距離，只記級距。
- 不做 A/B 測試、不做跨站追蹤、不接第三方廣告或分析服務。
- 不建立使用者帳號。

## Capabilities

### New Capabilities

- `anonymous-usage-analytics`: 同意與匿名身分、事件白名單與分級、Worker 收件與寫入、隱私聲明頁與 Web Analytics 信標。
- `usage-stats-dashboard`: 每日彙總到 D1 與受保護的管理統計頁（尚未實作）。

### Modified Capabilities

（無）

## Impact

- 前端：`src/consent/**`、`src/analytics/**`、`src/privacy/**`（新）、`privacy.html`、`src/SettingsPanel.tsx`、`src/TopBar.tsx`、`src/intro/IntroPage.tsx`、`src/sources/SourcesPage.tsx`、`src/TaipeiMap.tsx`、`src/FeedbackPanel.tsx`、`vite.config.ts`。
- Worker：`worker/analytics.ts`（新）、`worker/index.ts`、`wrangler.jsonc`（`EVENTS` 綁定與 `/privacy` 路由）。
- 第二階段會新增 D1 綁定、排程觸發與管理頁路由，並需要 Barry 在 Cloudflare Dashboard 建立 D1、設定 Access 與 API 權杖（Worker secret）。
- 與其他 change：`age-921-filter` 已完成；`usage-guide-page` 的 `/guide` 頁需把 `guide` 加進事件頁面白名單。
- 已上線：PR #39（`db72bdb`）。

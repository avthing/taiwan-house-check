# 回饋按鈕：問卷回饋／回報 ＋ Turnstile ＋ Worker 開 GitHub issue

日期：2026-12-11。分支：`feat/feedback-button`（stacked PR，base `feat/transit-dual-score`；
PR #26 merge 後 rebase 到 main）。Barry 2026-12-11 22:00 提出並逐題拍板：
表單類型＋文字＋選填聯絡方式、自動附頁面資訊、送出後開 GitHub issue、
Turnstile 防濫用、PR #26 先上線本包另開。22:06 Barry 已建立 Turnstile widget
（site key 為公開金鑰，嵌入前端）。

## 前端

- 頂部指令列新增「回饋」按鈕（新手／專家模式都看得到），點開 modal 表單。
- 把使用者當國中生：類型三選一（回報錯誤／功能建議／其他，附白話提示）、
  「想說的話」文字欄（必填，上限 2000 字）、選填聯絡方式（上限 200 字）。
- 頁面資訊送出時自動組裝，使用者不用填：目前網址、城市、模式、
  地圖中心與 zoom、已開啟圖層、選取中建物／地點（若有）、視窗尺寸、User-Agent。
- Turnstile explicit render（action=`feedback`），token 過期自動失效、
  送出失敗 reset 重新驗證；送出中停用按鈕防重複點擊。
- 成功顯示 issue 連結；失敗顯示白話錯誤訊息、保留已填內容可重試。
- Honeypot 隱藏欄位（`website`）擋粗糙機器人。

## Worker 後端（`worker/feedback.ts`）

`POST /api/feedback`（`run_worker_first` 已涵蓋 `/api/*`，不影響既有資產與
pmtiles Range 代理）：

1. content-type 須為 JSON；body 上限 16 KiB；欄位長度上限；honeypot 有值
   假裝成功但不開 issue。
2. 頻率限制：單一 isolate 記憶體計數，同 IP 10 分鐘最多 5 次。
   Workers 無狀態，isolate 重啟即歸零、多 isolate 各自計數，
   擋不住分散式濫用——主要防線是 Turnstile，此為第二層緩衝。
3. Turnstile siteverify：POST `https://challenges.cloudflare.com/turnstile/v0/siteverify`，
   secret 讀 env `TURNSTILE_SECRET`，驗 `success===true`、`action==='feedback'`、
   hostname 在 env `TURNSTILE_HOSTNAMES` 白名單（未設定時只允許正式站
   `taiwan-house-check.avthing.workers.dev`；正式環境白名單不可含 localhost）。
   token 先驗型別與長度，siteverify 逾時 10 秒，失敗一律 403。
4. 開 GitHub issue：`POST /repos/avthing/taiwan-house-check/issues`，
   Authorization 用 env `GITHUB_ISSUE_TOKEN`；title＝`[回饋][類型] 文字首行摘要`，
   body＝使用者文字＋聯絡方式（若有）＋頁面資訊表（白名單鍵、截斷清洗）；
   labels `feedback`＋類型，repo 無此 label 回 422 時不帶 label 重送。
   回傳 issue URL 給前端。
5. 任一 secret 未設定回 503 白話訊息（預覽站無 secrets 不崩潰、不假裝成功）；
   錯誤回應不洩漏 secret、token 或上游回應內容。

## Barry 需要做的設定（上線前）

1. **Turnstile widget hostname 綁定**：Cloudflare 後台 → Turnstile → 該 widget，
   hostnames 加入 `taiwan-house-check.avthing.workers.dev`
   （預覽站要測的話另加預覽 hostname，並同步放進下方白名單）。
2. **設定 Worker secrets**（在 repo 目錄執行，值不要貼進聊天室或任何檔案）：
   - `npx wrangler secret put TURNSTILE_SECRET`（widget 的 secret key）
   - `npx wrangler secret put GITHUB_ISSUE_TOKEN`（見下一步）
   - 選填：`npx wrangler secret put TURNSTILE_HOSTNAMES`
     （逗號分隔；未設定只允許正式站）
3. **GitHub fine-grained PAT**：以 avthing 帳號到 GitHub Settings →
   Developer settings → Fine-grained tokens 建立，Repository access 只選
   `avthing/taiwan-house-check`，Permissions 只給 Issues: Read and write，
   設定到期日（到期後回饋會回 502，需換新 token 重設 secret）。

## 驗證

- Worker endpoint 單元測試（mock fetch）：siteverify 成功／失敗／action 不符／
  hostname 不符／白名單覆寫、欄位超限、honeypot、secrets 缺失 503、
  label 422 退避、GitHub 失敗 502 不洩漏、頻率限制 429。
- 前端表單測試（mock Turnstile）：開啟渲染與 explicit render 參數、
  必填驗證、送出成功顯示 issue 連結且 payload 附頁面資訊、失敗 reset 可重試。

## 已知缺口

- 頻率限制為 isolate 記憶體計數（見上），非全域限制。
- 預覽站無 secrets 時送出回 503 白話訊息（設計如此）；要實測完整流程，
  需先完成上方設定並把預覽 hostname 加入 widget 與白名單。
- issue labels `feedback`／`bug`／`suggestion`／`other` 若 repo 尚未建立，
  會走不帶 label 的退避路徑；建議在 repo 先建好這四個 label。

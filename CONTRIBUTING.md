# 貢獻指南

謝謝你願意幫忙。這個專案幫準備買房的人查周邊環境，**資料正確與隱私**比功能多更重要，所以有幾條規則比一般專案嚴格，請先讀完〈[一定要遵守的規則](#一定要遵守的規則)〉。

專案是什麼、怎麼在本機跑起來，見 [README.md](README.md)。本文只講「怎麼貢獻」。

## 目錄

- [一定要遵守的規則](#一定要遵守的規則)
- [我想回報問題或提建議](#我想回報問題或提建議)
- [我想改程式或文件](#我想改程式或文件)
- [提交訊息格式](#提交訊息格式)
- [送出 PR 前的檢查](#送出-pr-前的檢查)
- [每個 PR 都要遵守的規則](#每個-pr-都要遵守的規則)
- [PR 描述範本](#pr-描述範本)
- [我想新增或更新資料](#我想新增或更新資料)
- [我想改介面或動畫](#我想改介面或動畫)
- [記錄開發過程](#記錄開發過程)
- [版本與發版](#版本與發版)
- [維護者：回饋功能的設定](#維護者回饋功能的設定)

## 一定要遵守的規則

1. **不要手動部署。** 不要執行 `wrangler deploy`，也不要從 Cloudflare Dashboard 上傳。所有上線一律走 GitHub：功能先合併進 `develop`，在 develop 預覽站確認後，才由維護者合併到 `main`，`main` 合併後由 Cloudflare 自動部署；回滾用 `git revert`。
2. **不要提交任何憑證。** 密碼、token、API key、`.env*`、`.dev.vars*` 都不能進 Git，也不要貼在 issue、PR、截圖或日誌裡。誤貼了請立刻告訴維護者，以便撤銷。
3. **不要提交原始資料。** 下載的原始檔只放在被 Git 忽略的 `data/raw/`。公開輸出不可含交易編號、備註原文與完整地址，由 `scripts/public-output-gate.ts` 以欄位白名單把關。
4. **資料來源只用政府開放資料、具開放授權的資料，以及政府機關發布的公告**（公文依[著作權法第 9 條](https://law.moj.gov.tw/LawClass/LawSingle.aspx?pcode=J0070017&flno=9)不得為著作權之標的，例如教育局的學區劃分表；須標明機關與年度）。不爬取任何第三方網站，也不使用民間資料 API。
5. **誠實標示缺資料。** 沒有資料就標「無資料」或不計分，不要用其他資料、區中心點或 0 分冒充。
6. **分數與圖資是參考值。** 文案不要寫成估價、鑑價或買賣建議。
7. **PR 一律開向 `develop`。** 只有維護者的發版 PR（`develop` → `main`）才開向 `main`；`main` 只能經由 PR 並通過檢查後合併，禁止強推與刪除。

## 我想回報問題或提建議

最簡單的方式：在網站頂欄按「**回饋**」，選類型、寫下想說的話。送出後會在本 repo 自動開一則 issue，並附上你當時的網址、城市、模式與開啟的圖層，我們才能重現你看到的畫面。

也可以直接在 [Issues](https://github.com/avthing/taiwan-house-check/issues) 開一則。回報 bug 時請寫：

- 你做了什麼、預期看到什麼、實際看到什麼。
- 頁面網址（網址已包含模式、城市、圖層與視角，可直接重現）。
- 如果是某一棟建物或某個地址的問題，請寫出是哪一棟或哪個地址。只看畫面很難判斷是哪一筆資料有誤。
- 瀏覽器與裝置。有截圖更好，但請先確認截圖裡沒有個人資料。

大型功能或改動範圍很大的修改，請**先開 issue 討論**再動手，避免做完才發現方向不合。

## 我想改程式或文件

### 1. 準備環境

照 [README 的「快速開始」](README.md#快速開始) 完成安裝並啟動。需要 Node.js 22.12 以上，安裝請用 `npm ci`，不要用 `npm install`，以免改動 `package-lock.json`。

### 2. 開分支

從最新的 `develop` 開分支，名稱用前綴加簡短英文描述：

| 前綴 | 用途 | 範例 |
| --- | --- | --- |
| `feat/` | 新功能或功能調整 | `feat/feedback-button` |
| `fix/` | 修 bug | `fix/finder-cross-city-blank` |
| `chore/` | 資料、設定、維護 | `chore/release-json-dual-score` |
| `docs/` | 只改文件 | `docs/refresh-readme` |

```bash
git switch develop
git pull --ff-only
git switch -c feat/你的主題
```

### 3. 動手

- **只改必要的部分**，沿用現有的檔案結構與寫法，不要順手重構不相關的程式碼。
- 文件與註解使用**繁體中文**，程式識別字維持英文。
- 改行為就要補測試：單元與整合測試放 `tests/`（Vitest），畫面流程放 `e2e/`（Playwright）。修 bug 時，先寫一個能重現問題的測試更好。
- `src/TaipeiMap.tsx` 是地圖主元件，串著底圖重建、視角還原、圖層與標記、跨市找房與評分，**改動前請先讀懂生命週期**。歷史上曾因對已銷毀的地圖樣式操作圖層，造成整頁空白（見 `docs/dev-log/2026-12-10/finder-cross-city-blank.md`）。盡量從元件內的 JSX 與 CSS Module 切入，而不是動地圖實例本身。
- 改評分規則時，同時更新 `src/livabilityScore.ts` 的規則說明、介面上的評分說明與相關測試，並在開發紀錄寫下決策理由。
- 新增依賴要在 PR 說明理由，並注意對 bundle 大小的影響。

### 4. 提交與推送

```bash
git add <你改的檔案>
git commit -m "[FIX] 修正地址搜尋比對不到里鄰的問題"
git push -u origin feat/你的主題
```

然後到 GitHub 開 PR，**base 選 `develop`**。合併後會自動產生 develop 預覽站（`https://develop-taiwan-house-check.avthing.workers.dev`），維護者在預覽站確認沒問題，才會發版到 `main`。

**疊在別人的 PR 上做事（stacked PR）**：base 先選上游分支，並在描述寫明。上游 PR 合併後，請把你的分支 rebase 到 `develop`、把 PR 的 base 改成 `develop` 再合併。

## 提交訊息格式

格式是 `[標籤] 繁體中文描述`，描述寫「做了什麼」，一句話說清楚。不使用 `feat:`、`fix:` 這類前綴。

| 標籤 | 用在 |
| --- | --- |
| `[FEAT]` | 新功能 |
| `[FIX]` | 修 bug |
| `[UI]` | 介面、文案、視覺調整 |
| `[REFACTOR]` | 重構（不改行為） |
| `[DATA]` | 資料與 `release.json` 更新 |
| `[ADD]` | 新增規格、模組或資源（早期常用，現在新功能多用 `[FEAT]`） |
| `[CHG]` | 調整既有內容 |
| `[DOC]` | 文件 |
| `[CONFIG]` | 設定檔 |
| `[CHORE]` | 維護性雜務，例如同步 `release.json` 的雜湊 |

範例：`[FEAT] 條件找房：依預算／交通／設施找出可買地點`。一個提交只做一件事，這樣出問題時可以單獨回退。

## 送出 PR 前的檢查

CI 會執行下面這些，請先在本機跑過：

```bash
npm run typecheck
npm test
npm run build              # 會依 release.json 下載資料包，需要網路
npm run check:public-output
npm run check:assets
```

- CI 失敗的 PR 請先修好再請人審查。
- 動到介面或流程時，建議另外跑 `npx playwright test`（CI 不會跑端對端測試）。
- 動到資料、評分或公開輸出時，務必跑 `npm run check:public-output`。
- PR 合併前，Cloudflare 會自動建一個**預覽站**（在 PR 的 Checks 裡可以找到連結）。請用預覽站實際操作一遍你改的功能。預覽站沒有 secrets，回饋按鈕送出回 503 是正常的。

## 每個 PR 都要遵守的規則

開 PR 時，[PR 模板](.github/pull_request_template.md) 會自動帶出下面這份檢查清單，請逐項確認再送出：

1. **base 是 `develop`。** 開錯 base 請先改掉再請人審查。
2. **提交訊息與 PR 標題格式一致**：`[標籤] 繁體中文描述`，標題寫使用者看得懂的話，不寫實作細節（寫「新增屋齡篩選」，不寫「重構 filter store」）。
3. **改行為就補測試**，並附上 `npm run typecheck`、`npm test`、`npm run check:public-output`、`npm run check:assets` 的結果。
4. **更新 `CHANGELOG.md`**：使用者看得到的變化，在「未發布」區塊對應的分類（新增、變更、修正、文件、資料、維護）加一行，結尾附 PR 編號。純內部重構或不影響使用者的維護可以不加，但要在 PR 摘要說明。
5. **同步更新相關文件**：改了資料來源就更新 `docs/data-sources.md`，改了統計事件就更新 `docs/analytics-events.md`，改了風格或操作規則就更新 `docs/UI-GUIDELINES.md`，改了使用方式或指令就更新 README。文件說的要與程式碼和上線現況一致，查不到的寫「未查到」，不要推測。
6. **不要改版本號、不要打 tag。** `package.json` 的 `version`、`vX.Y.Z` tag 與 GitHub Release 只在發版時由維護者處理（見〈[版本與發版](#版本與發版)〉）。
7. **新增資料、動到評分或公開輸出時**，另外遵守〈[我想新增或更新資料](#我想新增或更新資料)〉與上面的「一定要遵守的規則」。
8. **用 develop 預覽站實際操作一遍**你改的功能，再請人審查。

## PR 描述範本

以下是模板的主要段落（完整檢查清單見 `.github/pull_request_template.md`）：

```markdown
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
```

## 我想新增或更新資料

新增資料來源要走完下面幾步，缺一不可：

1. **確認授權**：只收政府開放資料授權或其他開放授權；寫明授權條款與標示義務。
2. **登記來源**：在 [`docs/data-sources.md`](docs/data-sources.md) 補上資料集連結、提供單位、授權、版本日與下載日。
3. **寫轉換腳本**：放在 `scripts/`，產出去識別後的欄位。原始檔只放在 `data/raw/` 或 `data-incoming/`（兩者都被 Git 忽略）。
4. **過公開閘門**：`npm run check:public-output` 必須通過，不可為了通過而放寬白名單，除非你能說明為什麼該欄位可以公開。
5. **處理缺口**：覆蓋不到的城市，介面要標示，評分不計分，不要補值。
6. **更新資料包**：資料包由維護者上傳到 GitHub Release，並更新 `release.json` 的網址與 SHA-256。如果你的修改需要新資料包，請在 PR 說明，由維護者協助。

## 我想改介面或動畫

- **先讀 [`docs/UI-GUIDELINES.md`](docs/UI-GUIDELINES.md)**：它是這個網站風格與操作邏輯的唯一依據，標為【拍板】的項目不得更動，要改請先問維護者。下面是重點摘要。
- 設計 token（顏色、字級、間距、圓角、陰影）集中在 `src/styles/tokens.css`，請優先用 token，不要新增寫死的數值。
- **新手與專家兩種模式都要看過**，並確認拖曳右欄寬度、收合圖層群組等既有行為沒被破壞。
- 動畫請尊重 `prefers-reduced-motion`：偏好減少動態的使用者應該直接看到結果，不要播放動畫。專案已有這類分支可以沿用。
- 面向的是**第一次買房的人**：文字要白話，一個畫面只講一件事，術語和公式收進「展開」。
- 視覺變更請在 PR 附桌機版前後截圖。

## 記錄開發過程

每個功能或修正，請在 `docs/dev-log/<日期>/<主題>.md` 留一份紀錄（日期用 `YYYY-MM-DD`，可參考同資料夾內既有檔案）。寫清楚：

- 做了什麼、為什麼這樣決定（尤其是有取捨的地方）。
- 怎麼驗證的，附數字。
- 已知缺口與後續。

專案的大型功能由維護者在本機使用 Spectra 管理規格（不公開）。外部貢獻者不需要安裝或使用它：先開 issue 討論，由維護者決定是否需要走規格流程。

## 版本與發版

版本號採 `0.MINOR.PATCH`（穩定後由維護者宣布 `1.0.0`）：新功能或明顯的功能調整加 MINOR，修 bug、文件、維護加 PATCH。詳細的使用者變化記錄在 [`CHANGELOG.md`](CHANGELOG.md)。

發版由維護者（`avthing` 帳號）進行，貢獻者不需要處理：

1. 在 develop 預覽站確認要發的內容沒問題。
2. 開一個 `develop` → `main` 的 PR：把 `CHANGELOG.md` 的「未發布」改名為版本號與日期、`package.json` 的 `version` 改成同一個版本號。
3. 有使用者看得到的變化時，在同一個 PR 的 `src/whatsNew.ts` 清單最上方加入新版本，版本號與日期和 `CHANGELOG.md` 同步。用 1 到 4 句白話說明，不放技術細節、網址參數或編號。純修正、文件或維護版本可略過。
4. 合併用 **merge commit**（不要 squash），避免 `develop` 與 `main` 的歷史分歧。
5. 合併後在 `main` 的合併 commit 打 tag `vX.Y.Z`，並建立 GitHub Release，內容貼上該版本的 changelog。`main` 合併會自動觸發部署，不需要手動部署。
6. 資料包的 tag 是 `data-<城市>-<日期>`，與應用程式版本互相獨立，登記在 `release.json`，不要與 `vX.Y.Z` 混用。

## 維護者：回饋功能的設定

回饋按鈕需要三個 Worker secrets，只設定在正式環境（程式碼見 `worker/feedback.ts`，完整背景見 `docs/dev-log/2026-12-11/feedback-button.md`）：

| 名稱 | 說明 |
| --- | --- |
| `TURNSTILE_SECRET` | Turnstile widget 的 secret key |
| `GITHUB_ISSUE_TOKEN` | GitHub fine-grained PAT，只給本 repo 的 **Issues: Read and write** |
| `TURNSTILE_HOSTNAMES` | 選填，逗號分隔的 hostname 白名單；未設定時只允許正式站，且正式環境不可含 `localhost` |

```bash
npx wrangler secret put TURNSTILE_SECRET
npx wrangler secret put GITHUB_ISSUE_TOKEN
npx wrangler secret list    # 只列名稱，不顯示值
```

- 值只在互動提示中貼上，不要放在指令參數、檔案或對話裡。
- `wrangler secret put` 只寫入設定，不是部署，不違反「不要手動部署」的規則。
- Turnstile widget 的 Hostname Management 要加入正式站網域（`taiwan-house-check.barstudio.dev` 與 `taiwan-house-check.avthing.workers.dev`）。
- PAT 要設到期日；到期後回饋會回 502，需換新 token 並重設 secret。
- 建議在 repo 先建立 `feedback`、`bug`、`suggestion`、`other` 四個 label；沒建的話 issue 仍會開，只是不帶 label。

## 授權

提交貢獻即表示你同意以 [MIT 授權](LICENSE) 釋出你的程式碼。資料集適用其來源所列的授權，見 [`docs/data-sources.md`](docs/data-sources.md)。

# 開發紀錄：雙模式第一批——模式基礎建設（2026-12-10）

> 分支：`feat/dual-mode-shell`（自 origin/main `a3f98da`，含 PR #10／#11／#12）
> 決策來源：Barry 2026-12-10 六題共識（Q1 雙模式、Q6 首次預設新手＋記住＋頂部切換開關）
> 本批只做基礎建設；新手模式內容（找房快捷置頂、結論卡、進階收合、數字圖示呈現）為第二批。

## 做了什麼

| 檔案 | 說明 |
|---|---|
| `src/modePreference.ts`（新） | 模式型別 `UiMode = 'novice' ｜ 'expert'`、預設 `novice`、localStorage 讀寫（key `taiwan-house-check.mode`，非法值退回 null） |
| `src/store/urlCodec.ts` | URL codec 加入 `mode` 參數：專家才編碼 `mode=expert`，新手為預設值省略；解碼嚴格驗證（非法值丟棄） |
| `src/store/mapStore.ts` | store 加入 `mode` state＋`setMode`（切換時寫 localStorage）；初始值優先序：URL 明確值 ＞ 舊 localStorage ＞ 預設新手；`applyUrlState` 支援 mode，`resetMissing` 時缺席重設為新手 |
| `src/TopBar.tsx`、`src/TopBar.module.css` | 頂部指令列加入新手／專家兩段式切換開關（`aria-pressed` 標示啟用段，A 方向扁平風格） |
| `src/TaipeiMap.tsx` | 訂閱 `mode`、傳入 TopBar、根節點加 `data-mode`（供第二批以 CSS／條件渲染換內容） |
| `tests/mode-preference.test.ts`（新） | 偏好讀寫往返、非法值退回 null |
| `tests/url-codec.test.ts` | mode 編解碼、round-trip、非法值丟棄 |
| `tests/map-store.test.ts` | 初始優先序（URL ＞ localStorage ＞ 預設）、`setMode` 持久化、`applyUrlState`／`resetMissing` |
| `e2e/mode-switch.spec.ts`（新） | 首次預設新手、切換寫入 URL＋重新整理還原、帶 `?mode=expert` 開頁與切回新手 |

## 設計選擇

- **模式放進現有 mapStore，不另開 store**：模式與城市、圖層、篩選一樣是進 URL 的可分享狀態；沿用同一份 `buildInitialState`（優先序）、同一條 `urlSync` 訂閱與同一套 `applyUrlState`／`resetMissing` 語義，不必複製第二份同步邏輯。
- **localStorage 讀寫模式比照 `scoringPreferences.ts`**：獨立小模組、try/catch 靜默失敗；store 的 setter 寫入，`applyUrlState`（popstate／分享連結）不寫入——與價格篩選等既有欄位一致（URL 明確值不反寫 localStorage）。
- **URL 省略預設值**：新手為預設，編碼時省略 `mode` 參數；只有專家寫入 `mode=expert`。分享連結帶 `?mode=expert` 時對方直接進專家模式。
- **切換用 `replaceState`**：模式切換不污染歷史紀錄（urlSync 既有邏輯：只有城市變化用 `pushState`，其餘 `replaceState`）。
- **第一批的殼**：`expert` 渲染現有畫面原封不動；`novice` 現階段也渲染現有畫面，差別只有切換開關狀態、`data-mode` 屬性與 URL／localStorage。第二批在 `data-mode="novice"` 的殼裡換內容（找房快捷、結論卡、進階收合），不需要再動 state／URL／持久化。

## 驗收

- `npm run typecheck`：通過
- `npm test`：**421 通過、5 跳過**（基準 406 通過／5 跳過，新增 15 測：偏好 4、codec 3、store 8）
- `npm run build:frontend`：通過（8.90s；chunk > 500kB 警告為既有）
- Playwright `e2e/mode-switch.spec.ts`：**3/3 通過**（首次預設新手、切換＋重新整理還原、帶參數開頁與切回新手）
- 全 e2e：**15 通過、1 失敗**——失敗的是 `e2e/condition-finder.spec.ts:228`「點地圖編號點開啟該地點周邊檢視」，經對照驗證為 **base 既有不穩，非本批回歸**：在不含本批改動的 base commit（`a3f98da`，獨立 worktree＋獨立 port 5174）上同一測試亦連續 2 次失敗、錯誤完全相同；本批分支在獨立 port 上亦同樣失敗。該測試在較早一次全套執行中曾通過，屬 mock 地圖 style 載入／打點渲染時序敏感（PR #11 開發紀錄已有相同記載）。mode＋layout＋smoke 共 10 測在獨立 port 上 **10/10 通過**。

## 已知限制

- **編號點 e2e 測試為 base 既有不穩**：`e2e/condition-finder.spec.ts:228` 在 base commit 與本批分支上皆連續失敗（同一 `toContainText` 逾時），與本批改動無關；見上節驗收。合併前可另案處理該測試的時序穩定性，不應擋本批。
- **全套 e2e 首次執行曾遇磁碟空間不足**：`/tmp`（tmpfs 512M）在第一次全套執行時滿載，報 `ENOSPC`；後續重跑正常（`/home/hatch` 尚有 140G）。疑似 Playwright／dev server 暫存檔未即時釋放，屬環境因素，與本批程式碼無關。
- **視覺基線在新 clone 須先建目錄**：`e2e/screenshots/` 為 gitignored，新 clone 沒有該目錄時 `writeFileSync('e2e/screenshots/computed-style.json')` 會 ENOENT（PR #10 已有相同記載）；`mkdir -p e2e/screenshots` 後通過，基準圖為本機新建立（快照推送排除 PNG，須在新 checkout 重新產生）。
- **本批新手模式外觀與專家模式相同**：這是設計使然（第一批只打通殼與狀態），視覺差異在第二批。不要誤以為切換開關壞了。
- 未改評分公式、scripts 資料管線、`release.json`、`worker/` 路由；無手動部署。

## 與第二批的交接點

- 讀模式：`useMapStore((s) => s.mode)`；切換：`mapStore.getState().setMode(next)`。
- 新手內容掛在 `data-mode="novice"` 的殼下（TaipeiMap 根節點已有 `data-mode` 屬性）。
- 與自然災害分支（`feat/natural-hazard-scoring`，另一 agent 進行中）的交界：本批未動檢視面板內部與找房檔案；第二批動到這些檔案時須先 rebase 到含災害 PR 的 main。

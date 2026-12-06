# 測試報告：骨架階段「台北地圖基本操作」驗收

| 項目 | 內容 |
|------|------|
| 日期 | 2026-12-06 |
| 被測功能 | 台北市買房環境查詢地圖（骨架階段：平移、縮放、回到台北、鍵盤操作、降級訊息、手機版面） |
| 環境 | 網址：`http://127.0.0.1:5173/`（API 代理至 `http://127.0.0.1:8787/`）　分支：`main`　commit／版本：`e16e8af`　資料庫：無（本批尚無發行圖資） |
| 測試員 | agy（模型：Gemini 4 Neon） |
| 驗收人 | Claude |

## 1. 給 Barry：摘要

- **結論**：全部通過（已驗證 8 項全數通過；T4 滾輪縮放因 `agent-browser` 工具限制列為未驗證，失敗 0 項）
- **統計**：通過 8 項、失敗 0 項、未驗證 1 項
- **需要你決定的事**：手機尺寸（390×844）下，右下角 `MapLibre` 圖示會稍微遮到左下角位置文字的縮放數字（見第 4 段與 `t9-init.png`），可決定是否於後續版面調整。
- **重點截圖**：
  - [首頁載入（桌機 1440×900）](./2026-12-06-scaffold-map-basic/t1.png)
  - [按鈕縮放後（縮放 12.0）](./2026-12-06-scaffold-map-basic/t3-in.png)
  - [手機尺寸（390×844）](./2026-12-06-scaffold-map-basic/t9-init.png)

## 2. 逐項結果（給 Claude 核對）

| 編號 | 測試項目 | 預期（標準答案） | 實際觀察 | 結果 | 證據 |
|------|----------|------------------|----------|------|------|
| T1 | 首頁載入 | 標題 `台北市買房環境查詢地圖`、按鈕 `回到台北市`、右上放大／縮小（無羅盤）、狀態文字 `目前未提供底圖。你仍可平移及縮放。 目前也未提供可用圖層。`、位置文字 `中心 25.0380° N，121.5654° E　縮放 11.0`；主控台無未捕捉錯誤（`/api/layers` 503 屬預期） | 所有文字、按鈕與控制項皆與標準答案完全一致；主控台僅有 Vite 連線與 React DevTools 提示，無未捕捉錯誤（`/api/layers` 回 503 屬預期） | PASS | [t1.png](./2026-12-06-scaffold-map-basic/t1.png) |
| T2 | 拖曳平移 | 滑鼠拖曳約 200 px，位置文字經緯度改變、縮放值不變 | 從 `(720, 450)` 拖曳至 `(520, 450)`，位置文字變為 `中心 25.0380° N，121.6341° E　縮放 11.0`（經度移動、縮放維持 `11.0`） | PASS | [t2.png](./2026-12-06-scaffold-map-basic/t2.png) |
| T3 | 按鈕縮放 | 按「放大」一次約 +1；按「縮小」兩次約 -2 | 起始 `11.0` → 按「放大」一次變 `12.0` → 按「縮小」一次變 `11.0` → 再按「縮小」一次變 `10.0` | PASS | [t3-in.png](./2026-12-06-scaffold-map-basic/t3-in.png)、[t3-out.png](./2026-12-06-scaffold-map-basic/t3-out.png) |
| T4 | 滾輪縮放 | 在地圖上向上滾放大、向下滾縮小，縮放值對應改變 | 使用 `agent-browser mouse wheel` 與 `scroll` 均無法讓滾輪事件落在地圖上；經檢查該工具送出的 `wheel` 事件座標固定為 `(0, 0)`（落在 `<main>` 而非地圖 canvas），因此未驗證 | 未驗證 | [t4-up.png](./2026-12-06-scaffold-map-basic/t4-up.png)、[t4-down.png](./2026-12-06-scaffold-map-basic/t4-down.png) |
| T5 | 回到台北市 | 從非預設位置按「回到台北市」，還原為 `25.0380° N，121.5654° E　縮放 11.0` | 從 `25.0380° N，121.6341° E　縮放 10.0` 按「回到台北市」後，位置文字還原為 `中心 25.0380° N，121.5654° E　縮放 11.0` | PASS | [t5.png](./2026-12-06-scaffold-map-basic/t5.png) |
| T6 | 鍵盤操作 | 點地圖取得焦點後，方向鍵可平移，`+`／`-` 可縮放 | 點擊地圖 `(720, 450)` 後，按 `ArrowRight`＋`ArrowUp` 變為 `25.0691° N，121.5997° E　縮放 11.0`；按 `+` 變 `縮放 12.0`；按 `-` 變 `縮放 11.0` | PASS | [t6-pan.png](./2026-12-06-scaffold-map-basic/t6-pan.png)、[t6-zoom.png](./2026-12-06-scaffold-map-basic/t6-zoom.png) |
| T7 | 重新整理 | 在非預設位置重整，位置回到預設值 | 重整前為 `25.0691° N，121.5654° E　縮放 12.0`；重整後回到 `中心 25.0380° N，121.5654° E　縮放 11.0`（未記住位置，符合預期） | PASS | [t7.png](./2026-12-06-scaffold-map-basic/t7.png) |
| T8 | 後端回應 | `/api/health` 回 200 且內容 `{"status":"ok"}`；`/api/layers` 回 HTTP 503 | `/api/health` 回 HTTP 200，內容 `{"status":"ok"}`；`/api/layers` 回 HTTP 503，內容 `{"status":"unavailable","reason":"目前未提供可用圖資。"}` | PASS | [t8-health.png](./2026-12-06-scaffold-map-basic/t8-health.png)、[t8-layers.png](./2026-12-06-scaffold-map-basic/t8-layers.png) |
| T9 | 手機尺寸（390×844） | 無橫向捲軸、狀態文字可換行完整可見、按鈕可點、拖曳平移有效 | `scrollWidth === clientWidth === 390`（無橫向捲軸）；狀態文字自動換行完整可見；拖曳後變 `25.0380° N，121.5997° E`；放大變 `12.0`、縮小變 `11.0`、按「回到台北市」還原為 `25.0380° N，121.5654° E　縮放 11.0` | PASS | [t9-init.png](./2026-12-06-scaffold-map-basic/t9-init.png)、[t9-after.png](./2026-12-06-scaffold-map-basic/t9-after.png) |

## 3. FAIL／未驗證詳述

- **T4（滾輪縮放）— 未驗證**：
  - 做了什麼：將滑鼠移至地圖中央 `(720, 450)`，分別執行 `agent-browser mouse wheel -120 0`（3 次）與 `agent-browser mouse wheel 120 0`（5 次），以及 `scroll up 300`／`scroll down 300`。
  - 看到什麼：位置文字均維持 `中心 25.0380° N，121.5654° E　縮放 11.0`（無變化）。
  - 原因確認：透過 `wheel` 事件監聽確認 `agent-browser mouse wheel` 送出的事件為 `{"target":"MAIN.","dx":0,"dy":-120,"cx":0,"cy":0}`，座標固定在 `(0, 0)` 而非游標所在之地圖區域，因此地圖容器未收到滾輪事件。依規定不以 JS 偽造事件，列為「未驗證」。
  - 截圖：[t4-up.png](./2026-12-06-scaffold-map-basic/t4-up.png)、[t4-down.png](./2026-12-06-scaffold-map-basic/t4-down.png)。

## 4. 外觀與操作觀察

- **桌機版（1440×900）**：整體版面簡潔清楚，標題、按鈕、狀態提示框與座標框對比良好，文字皆無截斷，格線底圖清楚呈現地圖可操作範圍。
- **手機版（390×844）重疊現象**：在 `t9-init.png` 中，右下角展開狀態的 `MapLibre (i)` 版權標示會重疊覆蓋到左下角座標卡片最右側的縮放數字（`縮放 11.0` 的 `1.0` 被 `MapLibre` 遮住）。建議後續在窄螢幕下調整座標卡片寬度、字級或將其移至版權標示上方，避免遮擋。

## 5. 資料還原對帳

本次無寫入。

## 6. 測試限制與雜訊

- `agent-browser mouse wheel` 指令送出的 CDP 滾輪事件座標固定於 `(0, 0)`，無法對準地圖 canvas 中心，導致 T4（滾輪縮放）無法以真實滾輪方式驗證，建議由人工在瀏覽器內快速補測滾輪縮放。
- 頁面載入時請求 `/api/layers` 收到 HTTP 503，屬本批骨架階段之預期行為，未造成未捕捉之 JS 錯誤。

## 7. 截圖清單

| 檔名 | 對應項目 |
|------|----------|
| [t1.png](./2026-12-06-scaffold-map-basic/t1.png) | T1 首頁載入（1440×900） |
| [t2.png](./2026-12-06-scaffold-map-basic/t2.png) | T2 拖曳平移後 |
| [t3-in.png](./2026-12-06-scaffold-map-basic/t3-in.png) | T3 按「放大」一次（縮放 12.0） |
| [t3-out.png](./2026-12-06-scaffold-map-basic/t3-out.png) | T3 按「縮小」兩次（縮放 10.0） |
| [t4-up.png](./2026-12-06-scaffold-map-basic/t4-up.png) | T4 滾輪向上嘗試（工具限制未驗證） |
| [t4-down.png](./2026-12-06-scaffold-map-basic/t4-down.png) | T4 滾輪向下嘗試（工具限制未驗證） |
| [t5.png](./2026-12-06-scaffold-map-basic/t5.png) | T5 按「回到台北市」還原 |
| [t6-pan.png](./2026-12-06-scaffold-map-basic/t6-pan.png) | T6 鍵盤方向鍵平移後 |
| [t6-zoom.png](./2026-12-06-scaffold-map-basic/t6-zoom.png) | T6 鍵盤 `+`／`-` 縮放後 |
| [t7.png](./2026-12-06-scaffold-map-basic/t7.png) | T7 重新整理後回到預設位置 |
| [t8-health.png](./2026-12-06-scaffold-map-basic/t8-health.png) | T8 `/api/health` 回應畫面 |
| [t8-layers.png](./2026-12-06-scaffold-map-basic/t8-layers.png) | T8 `/api/layers` 回應畫面 |
| [t9-init.png](./2026-12-06-scaffold-map-basic/t9-init.png) | T9 手機尺寸（390×844）初始畫面 |
| [t9-after.png](./2026-12-06-scaffold-map-basic/t9-after.png) | T9 手機尺寸操作並回到台北市後 |

## 8. Claude 核對結果

> **此段由 Claude 填寫，agy 不得填寫。**

- 抽查項目：親自開啟 `t1.png`（桌機）與 `t9-init.png`（手機）核對；另重跑 `npm run typecheck`、`npm test`（61 項通過）、`npm run build` 與 `/api/health`（200）、`/api/layers`（503）；`git status` 確認 agy 只新增 `docs/test-reports/`，沒有改動其他檔案。
- 與資料庫標準答案對照：本批無資料庫。標準答案取自 `src/TaipeiMap.tsx` 的常數（中心 25.0380／121.5654、縮放 11、狀態文字、按鈕文字），與 T1、T5、T7 的實際觀察一致。
- 最終結論：通過（8 通過、0 失敗、1 未驗證）。T4 滾輪縮放是 agy 工具把滾輪座標送到 (0,0) 造成，不是產品缺陷；程式碼 `scrollZoom: true` 已啟用，但仍未以真實滾輪驗證，需人工補測。手機版 MapLibre 標示蓋住座標卡右側數字的問題，截圖確認屬實。
- 後續行動：(1) 由 Barry 人工用滑鼠滾輪補測 T4；(2) 在後續 UI 任務調整窄螢幕下座標卡片與 MapLibre 標示的位置，避免重疊；(3) 加入底圖後（1.2、2.6）重做一次真實瀏覽器驗收，確認底圖歸屬顯示與台北範圍。

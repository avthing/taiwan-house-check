## Why

Barry 決定先在本機把台北市的多層疊圖跑通，再處理上線、授權與額度。2026-12-07 一天內已由 agy（Gemini 4 Neon high）依任務書完成大部分原型，內容遠超過 `risk-layers` 與 `price-layer` 原規格的第一個里程碑。這份 change 記錄已經做完並驗證的能力與仍在佇列中的兩項工作，讓額度用盡或換人接手時，可以從 Spectra 看懂現況、驗收方式與還欠什麼。

## What Changes

- 記錄已完成的本機原型：滿版地圖、左側圖層抽屜、由 manifest 驅動的圖層面板、行政區界與區均價互動卡片、離線地址搜尋、地調所 WMS 同源代理、臺北市淹水三情境、逐棟成交標記與明細、成交與門牌的離線串接，以及 `local-only/` 輸出管制。
- 記錄佇列中的兩項：4c 依縮放分層的叢集、圖示與標籤避讓；4d 金額範圍與房屋類型篩選。
- 把已驗證的實測結果、資料來源與決策寫進 design，並把任務書與驗收報告存入 `docs/dev-log/2026-12-07-agy/`，避免只留在暫存目錄。

## Non-Goals

- 上線、GitHub Actions 部署、Cloudflare 額度與各種大小與檔數上限：Barry 明確要求本機優先，留在 `scaffold-and-cicd` 未完成的任務。
- 公開發布逐筆成交與門牌：內政部再散布條款尚未確認，輸出一律受 `local-only/` 管制。
- 風險點查詢摘要卡、官方抽樣比對、授權送件、TGOS：仍屬 `risk-layers` 與 `price-layer`。
- 分類功能列、交通、醫療、嫌惡設施圖層與評分：屬 `livability-categories-score`。
- 多城市：屬 `multi-city-rollout`。

## Capabilities

### New Capabilities

- `taipei-map-shell`: 滿版地圖、左側抽屜、manifest 驅動圖層面板、行政區界與區均價卡片、離線地址搜尋。
- `taipei-hazard-overlays`: 地調所 WMS 同源代理、淹水情境靜態圖層、無資料範圍的提示與用途限制。
- `taipei-building-transactions`: 成交與門牌串接、逐棟標記、型態與屋齡圖示、成交明細、縮放分層、篩選與本機專用輸出管制。

### Modified Capabilities

## Impact

- 前端 `src/`（地圖、面板、卡片、搜尋、標記、明細）、`worker/`（WMS 代理、PMTiles Range、manifest）、`scripts/`（資料管線與公開輸出閘門）、`tests/`。
- 與 `scaffold-and-cicd` 共用 manifest 與發布入口；與 `risk-layers`、`price-layer` 的關係見各自 design 的「對照」小節。這份 change 先行交付本機版，公開版仍須完成那兩個 change 的授權、抽樣與發布任務。
- apply 順序：本 change 的 2.1 先於 2.2；`livability-categories-score` 在 2.2 之後。

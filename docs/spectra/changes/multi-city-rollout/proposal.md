## Why

專案長期目標是涵蓋六都（台北、新北、桃園、台中、台南、高雄）加新竹市與新竹縣。Barry 已決定先把台北做成完整範本，再把流程改成可設定的城市清單，逐城擴充。額度可能用盡，因此先記錄擴充範圍、順序與每城要驗證的資料條件。

## What Changes

- 把寫死在台北的設定（`taipei-20261206` 釋出識別、範圍座標、地址索引、門牌來源、區界來源、價格聚合）抽成城市設定檔。
- 管線與前端以城市清單驅動，新增城市只需新增設定與資料，不改程式。
- 依序擴充：新北（與台北合為雙北）、桃園、台中、台南、高雄、新竹市與新竹縣。
- 每城先做資料可用性驗證，不通過的圖層標為「預計加入」。

## Non-Goals

- 在台北範本完成並通過 Barry 驗收之前開始任何第二城的實作。
- 跨城市的統一評分校正（每城各自校正）。
- 公開上線與授權（仍受 `local-only/` 管制）。

## Capabilities

### New Capabilities

- `city-configuration`: 可設定的城市清單與每城資料來源描述。
- `city-rollout-verification`: 每城的資料可用性驗證與驗收門檻。

### Modified Capabilities

## Impact

- `scripts/`（各建置腳本讀城市設定）、`worker/manifest.ts`、`src/TaipeiMap.tsx`（改名與城市切換）、README「目標範圍」與「資料來源」。
- 依賴 `local-multilayer-prototype` 與 `livability-categories-score` 完成；之後才可 apply。

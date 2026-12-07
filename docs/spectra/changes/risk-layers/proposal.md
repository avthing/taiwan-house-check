## Why

買房者需要用同一處位置對照三種官方潛勢資料，並知道哪些結果有正式圖資支撐。

## What Changes

- 顯示台北市活動斷層、土壤液化及淹水潛勢圖層。點選地圖後以獨立列顯示事實、紅黃綠分級及資料缺口。
- 在前端以固定最高縮放層級、未簡化的向量圖磚判定點位。只取得合法免費疊圖時提供圖面及未知摘要。保留官方抽樣測試與各圖層用途限制。

## Capabilities

### New Capabilities

- `taipei-hazard-map`： 三種災害潛勢圖層、分項查詢與官方比對。

### Modified Capabilities

## Impact

- 關聯 `src/` 的地圖與摘要卡、前端圖磚查詢、災害圖資管線及測試。
- 在 `scaffold-and-cicd` 後套用，沿用其 manifest、版本化靜態資產及 GitHub Actions 發布工作流。完成摘要卡後，`amenity-transit-school` 才可接上摘要。

## Why

買房者需要用同一處位置對照三種官方潛勢資料，並知道哪些結果有正式圖資支撐。

## What Changes

- 顯示台北市活動斷層、土壤液化及淹水潛勢圖層。點選地圖後以獨立列顯示事實、紅黃綠分級及資料缺口。
- 比對官方查詢並保存可回歸的抽樣測試。液化與淹水列呈現各自的用途限制。

## Capabilities

### New Capabilities

- `taipei-hazard-map`： 三種災害潛勢圖層、分項查詢與官方比對。

### Modified Capabilities

## Impact

- 關聯 `src/` 的地圖與摘要卡、Worker 點位查詢、災害圖資管線及測試。
- 依賴 `scaffold-and-cicd`。供 `amenity-transit-school` 擴充摘要卡。

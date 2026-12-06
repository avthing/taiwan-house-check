## Why

買房者需要從地圖知道附近有哪些生活服務與交通設施，以及指定學年度的學區。

## What Changes

- 加入超商、超市、醫院、公園、捷運出口、YouBike、公車站及學區圖層。
- 摘要卡增加各類可計數設施在 500 公尺及 1 公里內的筆數，並區分資料缺口、基本與共同學區。

## Capabilities

### New Capabilities

- `taipei-local-services`： 生活與交通設施、附近數量及學區查詢。

### Modified Capabilities

## Impact

- 涵蓋 `src/` 的地圖與點位摘要、Worker 空間查詢、設施與學區轉換腳本及測試。
- 依賴 `scaffold-and-cicd` 與 `risk-layers`，共用 manifest 和摘要卡容器。

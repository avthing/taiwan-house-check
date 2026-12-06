## Why

買房者需要從地圖知道附近有哪些生活服務與交通設施，以及指定學年度的學區。

## What Changes

- 加入超商、超市、醫院、公園、捷運出口、YouBike、公車站及學區圖層。
- 摘要卡在前端計算各類已載入設施在 500 公尺及 1 公里內的筆數，並區分資料缺口、基本與共同學區。每種來源採用前驗證免費使用及散布條件。

## Capabilities

### New Capabilities

- `taipei-local-services`： 生活與交通設施、附近數量及學區查詢。

### Modified Capabilities

## Impact

- 涵蓋 `src/` 的地圖與點位摘要、前端距離及學區查詢、設施與學區轉換腳本及測試。
- 在 `scaffold-and-cicd` 與 `risk-layers` 後套用。2.4 接摘要前須完成 `risk-layers` 2.2，共用 manifest、版本化靜態資產及摘要卡容器。公園使用已查核的點位或 OSM，不依賴 `extra-layers`。

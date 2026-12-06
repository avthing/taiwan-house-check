## Why

使用者需要知道位置周邊已收錄的嫌惡設施，以及市府公布的土地用途與更新重劃資訊。

## What Changes

- 顯示加油站、加氣站、污染列管場址等已驗證的資料類型與覆蓋範圍。
- 加入主要計畫與細部計畫分區圖。都更與重劃經查核後才顯示向量，來源須可免費取得與散布。無合格幾何時呈現可使用的官方索引或查詢連結。

## Capabilities

### New Capabilities

- `taipei-planning-and-facilities`： 嫌惡設施、使用分區、都更與重劃。

### Modified Capabilities

## Impact

- 涵蓋 `src/` 擴充圖層、Worker 圖資回應、資料轉換、共用發行 metadata 及測試。
- 在 `scaffold-and-cicd` 後套用，沿用其共用底圖、manifest 與免費發行契約。可與 `amenity-transit-school` 獨立實作。

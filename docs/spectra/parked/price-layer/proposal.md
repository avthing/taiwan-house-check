## Why

使用者可在同一張地圖比較台北市成交單價，從里／區概覽放大到有可靠定位的單棟交易。

## What Changes

- 下載、清洗並按授權批次定位實價登錄。精度不足的資料以路段或里聚合。
- 低縮放看里／區均價，高縮放看自繪 3D 小樓及價格標籤。只請求畫面範圍，支援屋齡、總價與年份條件。

## Capabilities

### New Capabilities

- `taipei-transaction-prices`： 實價資料處理、定位分級、地圖呈現及查詢篩選。

### Modified Capabilities

## Impact

- 涵蓋實價資料腳本與測試、Worker 交易查詢、R2／D1、`src/` 實價圖層及搜尋框。
- 依賴 `scaffold-and-cicd` 的圖層 manifest、R2、D1 與 Git 發布。

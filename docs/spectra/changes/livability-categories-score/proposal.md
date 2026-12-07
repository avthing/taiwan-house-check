## Why

Barry 希望買房查詢不只看價格與天災，還能看生活機能與嫌惡設施，並在點開建物時看到各面向評分與總分。左側已改成五分類按鈕（行政區、自然現象、交通、醫療與生活、嫌惡設施），但後三類還沒有資料圖層，評分也還沒有。額度隨時可能用盡，因此先把範圍、資料盤點待辦與評分原則記下來，讓任何接手者可以續做。

## What Changes

- 五分類功能列與抽屜（3.1，agy 已完成並整合，歸入 `local-multilayer-prototype` 的畫面）。
- 資料盤點：捷運出入口、YouBike 站點、公車站牌、醫院診所、超商超市、公園、加油站與加氣站、鄰避設施、污染場址、變電所、殯儀館與焚化爐，記錄網址、格式、座標、筆數、授權與更新日期，結果落在 `docs/research/`。
- 點位圖層：只做盤點確認可用者，輸出靜態 GeoJSON 到 `poi/`，每點僅保留名稱、子類別與經緯度。
- 評分：以建物座標周邊距離計算交通、醫療、生活機能、公園（加分）與自然災害、嫌惡設施（扣分）並得總分，一律標示「參考分數」並公開權重與計算方式。

## Non-Goals

- 即時車輛數、營業狀態、住址與電話等非必要欄位。
- 把分數當成投資建議或房價預測。
- 其他縣市的 POI（歸 `multi-city-rollout`）。

## Capabilities

### New Capabilities

- `livability-poi-layers`: 交通、醫療與生活、嫌惡設施三類點位圖層與其資料來源紀錄。
- `building-livability-score`: 建物周邊各面向評分、總分與其說明。

### Modified Capabilities

## Impact

- `src/LayerPanel.tsx`、`src/TaipeiMap.tsx`、`worker/manifest.ts`、`scripts/assemble-release-assets.ts`、`scripts/public-output-gate.ts`（對 `poi/` 加窄範圍規則並補測試）、README「資料來源」（新增資料集與 OSM ODbL 標示）。
- 依賴 `local-multilayer-prototype` 已完成的 3.1 至 3.6；評分任務須等資料盤點審閱與 Barry 確認權重後才能開始。
- 任務書存放於 `docs/dev-log/2026-12-07-agy/agy-task-categories-poi.md`。

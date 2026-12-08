## Why

買房看的是「生活圈」而非行政區界線（例如古亭 vs 永和、萬華 vs 板橋、南港 vs 汐止、文山 vs 新店、林口 vs 龜山）。目前城市切換為單城互斥模式，使用者跨橋或跨捷運站看房時必須反覆切換城市，無法同畫面比較跨縣市均價、逐棟行情、環境參考分數與風險圖層。

## What Changes

- 規劃多城市合併顯示（初期以「雙北：臺北市＋新北市」為第一階段，長期擴展至六都加新竹跨城無縫檢視）。
- 定義多城市合併載入時的底圖策略（第一階段複用已覆蓋臺北的新北 PMTiles；多生活圈階段評估單一全臺 PMTiles 切片）。
- 定義前端並行載入多城 manifest 與 GeoJSON（區界、均價、逐棟成交 viewport 懶載入、POI、門牌索引）的合併規則與來源去重。
- 明確處理跨縣市同圖顯示會浮現的三類資料落差：淹水情境與評分口徑不對等、縣市交界處 POI 截斷效應、以及門牌重名消歧。

## Non-Goals

- 不在本提案討論前直接實作程式碼或變更線上版本。
- 不為湊齊同圖呈現而混用不同雨量／深度定義的淹水圖例（臺北時雨量 0.15m 起 vs 水利署累積雨量 0.3m 起必須明示區隔）。
- 不一次下載所有城市的全部逐棟檔案至瀏覽器記憶體（仍維持 zoom ≥ 13 與視窗 viewport 按區懶載入）。

## Capabilities

### New Capabilities

- `multi-city-composite-view`: 下拉選單支援單城或組合檢視（如「雙北聯看」或複選城市），單一地圖畫布同步疊合多城圖層。
- `cross-border-search-disambiguation`: 合併多城離線門牌索引，針對重名路段（如中正路、中山路）以「縣市＋行政區」清楚消歧。
- `cross-city-data-parity-notice`: 同圖檢視不同資料齊備度的城市時，於圖例與面板清楚標示各城淹水口徑與未計分差異。

### Modified Capabilities

- `city-configuration`: 擴充城市設定支援「組合視圖（preset）」或「複選清單」與共用底圖指向。

## Impact

- 前端：`src/cityConfig.ts`、`src/TaipeiMap.tsx`、`src/AddressSearch.tsx`、`src/LayerPanel.tsx`、`src/DistrictPriceCard.tsx`（區卡片 `aria-label` 與標題改用該特徵所屬縣市而非固定單城）。
- 建置管線（第二階段選配）：若決定解決跨界 POI 截斷效應，`scripts/build-livability-scores.ts` 需支援輸入相鄰縣市聯集 POI；若擴至六都多城同看，需新增全臺 PMTiles 切片組裝。
- Worker 與 Release：既有 `/api/layers?city=<id>` 與多城市 GitHub Release 同步機制可直接複用，無需破壞現有契約。

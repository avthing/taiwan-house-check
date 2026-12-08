## Why

買房評估環境與法規限制時，建物所在的「土地使用分區」（例如住宅區、商業區、工業區、保護區、公共設施用地）是核心參考指標——它直接關係到商業噪音、工業宅疑慮、容積環境與周遭開發強度。目前地圖僅有行政區界與均價，缺少土地使用分區圖層；同時，嫌惡設施需求中的「工業區」本質上也屬於土地使用分區多邊形。

## What Changes

- 規劃於「行政區」分類下新增「土地使用分區（都市計畫）」圖層，優先涵蓋臺北市與新北市，並設計可擴展至六都加新竹的標準化分類口徑。
- 將各縣市複雜的都市計畫細分代碼（如住一～住四、商一～商四、甲乙種工業區、農業區、保護區、河川區、學校／公園等公共設施）歸併為易讀的大類色階，同時點擊可查看原始法定分區名稱。
- 採用適合大量多邊形的向量圖磚化（PMTiles）或分區簡化策略，避免違反 Cloudflare 單檔 25 MiB 上限與每城市公開閘門額度。
- 與 `nimby-facilities-expansion` 連動：使「工業區」分區能作為視覺參考，並保留日後評估是否納入工業宅／鄰近工業區提示的擴充介面。

## Non-Goals

- 不替代主管機關之「土地使用分區證明書」或地籍精確套繪判定（法定效力仍以各縣市都發局／城鄉局公告為準）。
- 第一期不強求一次納入非都市土地（鄉村區、特定農業區等編定用地），待都市計畫分區穩定後再評估補齊。
- 不在本 change 內修改建築物主體評分權重（是否將工業區納入扣分留待實測後另案決策）。

## Capabilities

### New Capabilities

- `urban-zoning-normalization`: 將各縣市不同命名格式的都市計畫分區 SHP 正規化為統一大類（住宅／商業／工業／保護與農業／公共設施／其他）並保留原始法定分區名稱。
- `zoning-vector-tiles`: 將高密度分區多邊形打包為靜態 PMTiles（並依既有分片機制切 < 25 MiB），支援高流暢度縮放渲染與點擊查詢分區名稱。

### Modified Capabilities

- `city-configuration`: 每城市設定支援選配之 `zoning` 圖層來源、原始 SHP 欄位對應與更新日期。

## Impact

- 建置管線：新增 `scripts/build-zoning-layer.ts`（或整合 tippecanoe／PMTiles 產出流程），接入 `scripts/assemble-release-assets.ts` 與 `scripts/public-output-gate.ts`。
- Worker：`worker/index.ts` 與 `worker/pmtiles-range.ts` 既有邏輯 PMTiles Range 路由已支援 `/data/:releaseId/:filename`，可直接複用提供 `zoning.pmtiles`。
- 前端：`src/layerTypes.ts`（分區大類圖例與法定免責文案）、`src/TaipeiMap.tsx`（疊圖、透明度調整與點擊顯示原始分區名稱）。
- 公開閘門額度：需實測加入分區 PMTiles 後的雙城體積，依每城市獨立額度原則重新核定 `release.json` 的 `publicBundleMaxBytes`。

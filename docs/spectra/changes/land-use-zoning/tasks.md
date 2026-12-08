# Tasks（待 Barry 討論拍板後才可開始實作）

## 0. 規格確認與資料盤點

- [ ] 0.1 拍板圖層封裝格式：向量圖磚 `zoning.pmtiles`（推薦）vs 按區分檔簡化 GeoJSON
- [ ] 0.2 拍板建物明細是否同步標註「所在土地使用分區」（特別是工業區／住宅區／商業區辨識）
- [ ] 0.3 實地取得並檢驗臺北市與新北市「都市計畫土地使用分區」SHP 下載網址、授權、座標系統與屬性欄位清單
- [ ] 0.4 確認 6 大類歸併規則與色階對比度（確保色盲友善且不與淹水藍／液化紅黃綠混淆）

## 1. 建置管線與圖磚化

- [ ] 1.1 實作 `scripts/build-zoning-layer.ts`：讀取縣市 SHP、TWD97 轉 WGS84、正規化 6 大類並產出 `zoning.pmtiles`（或分區檔）
- [ ] 1.2 接入 `scripts/assemble-release-assets.ts` 與 `worker/index.ts`（確認邏輯 PMTiles 支援多檔名如 `taipei.pmtiles` 與 `zoning.pmtiles`）
- [ ] 1.3 更新 `scripts/public-output-gate.ts` 允許屬性白名單，實測雙城體積並更新 `release.json` 各城獨立額度

## 2. 前端疊圖與查詢

- [ ] 2.1 更新 `src/layerTypes.ts`（歸屬「行政區」分類、6 大類圖例與法定用途免責文案）
- [ ] 2.2 更新 `src/TaipeiMap.tsx` 載入分區圖層、透明度滑桿與點擊查詢分區名稱 Popup
- [ ] 2.3 （若 0.2 拍板納入）於建置階段做建物 point-in-polygon 標記並顯示於 `src/BuildingPriceDetail.tsx`

## 3. 驗證與發佈

- [ ] 3.1 補齊分區正規化與閘門單元測試，抽查已知住宅／商業／工業區地標吻合度
- [ ] 3.2 重組裝雙城公開包、上傳 GitHub Release 並完成端到端瀏覽器驗收

# Tasks（待 Barry 討論拍板後才可開始實作）

## 0. 規格確認與資料盤點

- [ ] 0.1 拍板評分扣分範圍：哪些新增嫌惡類別納入扣分、宮廟／機場／監獄是否僅顯示不扣分或分級半徑
- [ ] 0.2 拍板嫌惡分類的圖層拆分方式（建議拆為能源油氣、電力電塔、廢棄物污水、殯葬靈骨塔、宮廟、機場矯正）
- [ ] 0.3 實地檢驗並記錄第一批官方資料集下載網址、授權與座標格式（環境部焚化廠／掩埋場、國土署污水廠、內政部殯葬與靈骨塔、法務部矯正署、民航局機場）
- [ ] 0.4 實地檢驗第二批資料（OSM 高壓電塔／線、能源署儲氣設施、內政部登記立案宮廟）於雙北之筆數與覆蓋品質

## 1. 建置管線擴充

- [ ] 1.1 擴充 `scripts/build-poi-layers.ts` 支援新嫌惡資料集解析、門牌地理編碼與去重（適用雙北與後續多城市參數化）
- [ ] 1.2 擴充 `scripts/assemble-release-assets.ts` 產出新嫌惡圖層與完整 `manifest.json` 來源授權資訊
- [ ] 1.3 依決策 0.1 更新 `scripts/build-livability-scores.ts` 與 `src/livabilityScore.ts` 給分標準說明

## 2. 前端圖層、圖例與測試

- [ ] 2.1 更新 `src/layerTypes.ts` 與 `src/TaipeiMap.tsx` 支援新嫌惡圖層圖示、高壓線段渲染與中性免責文案
- [ ] 2.2 補齊 `tests/poi-layers.test.ts` 與 `tests/public-output-gate.test.ts` 驗證無個資／無禁用欄位外洩
- [ ] 2.3 重組裝雙北公開圖資包、驗證每城市公開閘門額度與上傳新版 GitHub Release

# 日照模擬與社區名稱：調查結論（2026-12-22）

## 決定

- **看日照維持外部連結**（#93，開 ShadeMap，帶當天上午 9 點）。站內日照圖層先不做。

## 日照圖層：已驗證可行

做過一份單檔原型（建物陰影、山的陰影、2D／3D、時間軸），放在維護者本機 `docs/handoff/previews/sunshade-prototype.html`（未納入版控）。

| 資料 | 來源 | 授權與狀態 |
|---|---|---|
| 建物輪廓與高度 | OpenStreetMap（本站 Protomaps 底圖） | 已在使用 |
| 地形 | [內政部 20 公尺 DTM](https://data.gov.tw/en/datasets/169807)，經 [Mapterhorn](https://mapterhorn.com/faq) 圖磚 | 政府資料開放授權；端點可商用、目前無流量限制，未見服務保證 |
| 樹冠高度 | [Meta／WRI](https://registry.opendata.aws/dataforgood-fb-forests/) | CC BY 4.0；臺灣是否涵蓋未驗證，需先轉成資料包 |

- 算法：建物依太陽方位與高度角投影；地形以 z12 圖磚逐格朝太陽方向比高（512×512 一次約 76 毫秒）。
- **主要限制是建物高度**。底圖有高度的比例：大安約 66%、信義 46%、板橋 33%、淡海 14%、北投公舘路一帶 3–7%。缺的只能用預設樓層推估。
- ShadeMap 的建物資料同樣來自 OpenStreetMap；它缺高度的部分如何處理沒有公開說明。它帳號底下的 API 與 Earth Engine 圖層不取用。
- 高度的可能升級來源：[國土測繪中心三維建物模型](https://www.nlsc.gov.tw/NLSC_Content.aspx?n=11987&s=235836)（臺北市除外，需憑證申請；格式與條款未查）。
- 若要做進網站：「全部圖層」加開關、下方時間軸與 2D／3D 切換、放大到街區等級才計算；3D 傾斜是新操作方式，需一併寫進 `docs/UI-GUIDELINES.md`。

## 社區／建案名稱（尚未決定是否做）

- 預售屋實價登錄（`*_lvr_land_b.csv`）有「建案名稱」「棟及號」，中古屋檔沒有。本站目前未使用。
- 管委會報備開放資料（管委會名稱＋地址）：[臺北](https://data.gov.tw/dataset/132391)、[新北](https://data.gov.tw/dataset/122971)、[桃園](https://data.nat.gov.tw/dataset/160189)、[臺中](https://data.gov.tw/dataset/105739)、[臺南](https://data.gov.tw/dataset/120168)、[新竹市](https://data.gov.tw/dataset/87886)；高雄、新竹縣沒找到。各檔內容與比對率尚未驗證。

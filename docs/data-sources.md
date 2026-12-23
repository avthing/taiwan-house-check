# 資料來源與重現細節（實際採用版）

最後更新：2026-12-23（臺北時間）

本文件是 [README](../README.md)「資料來源」的完整版，記錄**實際採用**的資料集、授權、版本日期、限制，以及供重現與核對的雜湊值。每一項的依據都是程式碼（`scripts/assemble-release-assets.ts`、`scripts/build-poi-layers.ts`、`release.json`）或 `docs/dev-log/` 的紀錄；查不到的欄位一律寫「未查到」，不推測。

> `docs/research/data-sources.md` 是 2026-12-06 的**事前調查**（只涵蓋臺北，且多項標「未證實」），僅供歷史參考，不代表目前採用狀態。

## 使用原則

- 只使用政府公開資料與具開放授權的資料（OSM 為 ODbL），不爬取第三方網站、不使用民間資料 API。
- 所有下載的原始檔放在被 Git 忽略的 `data/raw/`，不進入 Git。
- 公開輸出只含去識別欄位：不含交易編號、備註原文、完整地址或門牌；由 `scripts/public-output-gate.ts` 以欄位白名單與禁用欄位清單把關。
- 「版本或更新日」為資料集版本日或本專案下載／取得日（臺北時間），非資料集上游的最後修改日，除非另有註明。

## 一、全國共用來源

| 資料 | 提供單位與來源 | 授權 | 版本或更新日 | 使用方式與限制 |
| --- | --- | --- | --- | --- |
| 向量底圖 | [Protomaps](https://docs.protomaps.com/basemaps/downloads) 每日建置，內容衍生自 OpenStreetMap；以 `pmtiles extract` 逐城裁切至 z15 | ODbL-1.0（資料）、BSD-3（樣式）、SIL OFL 1.1（字型）、MIT 衍生（sprite） | `20261206`（OSM 快照 2026-12-06T04:00Z） | 須標示 OpenStreetMap contributors、Protomaps 與 ESA WorldCover。詳見 [底圖授權與大小實測](research/basemap-license-and-size.md) |
| 土地覆蓋（底圖內含） | ESA WorldCover 2020，經 Protomaps／Daylight 散布 | CC BY 4.0 | 2020 | 須保留歸屬標示 |
| 活動斷層、活動斷層地質敏感區 | 經濟部地質調查及礦業管理中心 [WMS](https://geomap.gsmma.gov.tw/mapguide/mapagent/mapagent.fcgi?SERVICE=WMS&VERSION=1.3.0&REQUEST=GetCapabilities)；[5976](https://data.gov.tw/dataset/5976) 是同機關的活動斷層參考資料目錄 | OGDL-Taiwan-1.0 | WMS 2021 版；評分採分級圖資第 3 版（2026-09-24），未更新縣市沿用第 2 版 | 以 Worker 同源代理提供 WMS 疊圖，逐棟評分另用裁切後的本地向量資料。各城覆蓋見下表 |
| 初級土壤液化潛勢 | 同上，資料集 [28708](https://data.gov.tw/dataset/28708) | OGDL-Taiwan-1.0 | WMS 2021 版；自有圖資為 110 年 12 月版 | WMS 疊圖，另用裁切後的自有圖資做評分與圖層備援。**初級潛勢，不可用於個案設計** |
| 土石流潛勢溪流影響範圍 | 農業部農村發展及水土保持署，[115 年度 J73](https://data.moa.gov.tw/open_detail.aspx?id=J73) | OGDL-Taiwan-1.0 | 115 年度；2026-12-10 取得 | 向量範圍依縣市整理，用於圖層顯示與評分。114 年度 J25 為比對參考 |
| 山崩與地滑地質敏感區 | 經濟部地質調查及礦業管理中心，資料集 [27744](https://data.gov.tw/dataset/27744) | OGDL-Taiwan-1.0 | 110 年 7 月修正公告 | 轉換成圖層與評分用向量範圍，法定範圍以主管機關公告為準 |
| 實價登錄 | 內政部不動產交易實價查詢服務網 [批次開放下載](https://plvr.land.moi.gov.tw/DownloadOpenData)，資料集 [18703](https://data.gov.tw/dataset/18703)，歷史季別檔 | 下載頁標示 OGDL-Taiwan-1.0 | 近 4 季（114S4～115S3，交易日 2025-10-01～2026-09-30）與前一年同 4 季，下載日 2026-12-07 | 輸出行政區彙總與逐棟成交點位（不含交易編號、備註原文與完整地址），隨各城公開資料包一併提供；逐棟成交每筆含建物現況格局的房、廳、衛數量（三項全為 0 視為未填，任一項超過 20 視為登錄異常，兩者都不採用，欄位為 null；房為 0 但廳或衛不為 0 者照原值保留）；僅計入住宅交易，排除窗口外補登與異常單價；區樣本少於 30 筆標示「樣本少，僅供參考」 |
| 實價登錄（房價走勢） | 同上，[歷史季別批次下載](https://plvr.land.moi.gov.tw/DownloadOpenData)（`/DownloadSeason?season=<季別>&type=zip&fileName=lvr_landcsv.zip`），資料集 [18703](https://data.gov.tw/dataset/18703) | OGDL-Taiwan-1.0 | 110S4～115S3 共 20 季（交易日 2021Q4～2026Q3）；113S4 起下載日 2026-12-07，110S4～113S3 下載日 2026-12-24 | `scripts/build-price-trends.ts` 合併各季檔、依交易日歸季、同一編號只採最新一季的版本，輸出 `public/trends/<城市>.json`（進 Git，不進資料包）：各縣市、各行政區的逐季單價中位數（元／坪）與成交筆數。只含住宅成屋，住宅認定同行政區均價，單價門檻為 3 萬～400 萬元／坪。**與地圖行政區卡片不同**：卡片是下限 15 萬元／坪的平均數，走勢是下限 3 萬元／坪的中位數，兩邊數字不能直接對照；原因是 15 萬下限會砍掉基隆、臺南、高雄大量正常的低價成交，讓走勢偏高、甚至方向相反。一季未滿 30 筆不給價格。2026Q3 申報未齊，標為未完整。新竹市實價檔不分區，僅一個全市項目 |
| 行政區界 | 內政部國土測繪中心「鄉鎮市區界線（TWD97 經緯度）」，資料集 [7441](https://data.gov.tw/dataset/7441) | OGDL-Taiwan-1.0 | 114 年 3 月 18 日版（1140318） | 用於區界線、區均價著色與落點判定 |
| 高壓電塔、變電所補漏、污水處理廠、垃圾掩埋場、瓦斯儲槽、納骨塔、寺廟宮廟 | OpenStreetMap 貢獻者，經由 [Geofabrik](https://download.geofabrik.de/) 全臺 PBF 以 osmium 離線擷取 | ODbL-1.0 | 2026-12-09 下載（檔案 `data/raw/osm/taiwan-latest.osm.pbf`；完整下載網址與 SHA-256 **未查到**） | 以 `nimby-supplement.geojson` 補入，寺廟為可選計分項。OSM 覆蓋不完整，缺漏不代表不存在；電塔登錄密度各地不一 |
| 機場、矯正機關 | OpenStreetMap，由 Protomaps 底圖 `pois` 圖層 kind（`aerodrome`、`prison`）抽出 | ODbL-1.0 | 同底圖 `20261206` | 僅呈現，不計分 |
| 公車站牌、醫院診所、超商超市市場、公園補充、變電所、殯葬、焚化與廢棄物設施 | OpenStreetMap，由 Protomaps 底圖 `pois` 圖層抽出（不另外呼叫 Overpass 等服務） | ODbL-1.0 | 同底圖 `20261206` | 公車站牌以約 35 公尺格網去重。底圖只收錄 OSM 部分 POI，**覆蓋不完整** |
| 臺鐵、高鐵、轉運站、停車場、交流道、學校與幼兒園、藥局、圖書館、郵局、運動中心與健身房、警察與消防據點 | OpenStreetMap，經 [Geofabrik](https://download.geofabrik.de/asia/taiwan.html) 臺灣 PBF 離線擷取 | ODbL-1.0 | 2026-12-09 擷取 | `build-poi-layers.ts` 從 `amenities-supplement.geojson` 與轉運站 `bus-stations-supplement.geojson` 分類；`poi-schools` 取 `amenity=school` 與 `amenity=kindergarten`。補充檔缺失時圖層不會產出，OSM 點位本身也可能缺漏 |
| 臺中、高雄捷運出入口 | [交通部運輸資料流通服務（TDX）](https://tdx.transportdata.tw/) 的 `metro-station-exit`，系統代碼 `TMRT`、`KRTC` | OGDL-Taiwan-1.0 | 2026-12-09 取得 | 臺中 29 個出入口／18 站，高雄 155 個出入口／38 站；高雄輕軌未納入 |
| 桃園捷運站位 | [桃園大眾捷運公司](https://www.tymetro.com.tw/) 官方站出口開放資料 XML | OGDL-Taiwan-1.0 | 2018-12-04 版 | 僅機場線，約 100 公尺站位級精度 |
| 加油站、加氣站 | 台灣中油，資料集 [6065](https://data.gov.tw/dataset/6065)（XML，座標）、[16834](https://data.gov.tw/dataset/16834)（JSON，門牌經門牌檔轉 WGS84），另補 OSM | OGDL-Taiwan-1.0（中油）、ODbL-1.0（OSM） | 2026-12-07 | 加氣站需門牌檔才能地理編碼，無門牌檔的城市收錄 0 站（加油站不受影響）。**非完整名單** |
| YouBike 統一 feed | [YouBike](https://www.youbike.com.tw/) 官方站點資料 | 資產描述標示 OGDL-Taiwan-1.0 | 2026-12-08 | 桃園、臺中、臺南、高雄、新竹市、新竹縣共用；只取站點位置，**不使用即時車輛數** |
| 淹水潛勢第三代（臺北以外八市） | 經濟部水利署，資料集 [25766](https://data.gov.tw/dataset/25766)，自水利署防災資訊網取得各市第三代 SHP | OGDL-Taiwan-1.0 | 第三代；2026-12-09 取得並轉換 | 八市皆已上線（manifest 狀態 available）：收錄 24 小時累積雨量 200／350／500／650 mm 四種情境，深度級距自 0.3 m 起；6 小時與 12 小時情境、0.3 m 以下淺淹殘餘面不收錄。**僅供防救災，不可作土地使用管制判定**。與臺北市的時雨量（mm/h）情境定義不同，不可互比。轉換與評分見 [八市淹水潛勢圖層建置](dev-log/2026-12-09/flood-layers-eight-cities.md) |
| 字型與圖示（執行時外部請求） | Protomaps 官方資產 `protomaps.github.io/basemaps-assets`（glyphs、`sprites/v4/light`） | SIL OFL 1.1、MIT | 執行時載入 | 目前瀏覽器會直接向該網址取字型與 sprite；正式版應自行託管並保留授權 |

## 二、逐城來源

實價登錄一律用 18703，區界一律用 7441，斷層與液化的 WMS 疊圖來自地調中心，底圖一律是 Protomaps `20261206` 的該城裁切。實價登錄原始檔代碼為臺北 `a`、臺中 `b`、基隆 `c`、臺南 `d`、高雄 `e`、新北 `f`、桃園 `h`、新竹縣 `j`、新竹市 `o`。基隆僅提供區域彙總，未提供逐棟成交點位。

| 城市 | 淹水 | 門牌（離線搜尋、逐棟成交座標） | 捷運 | YouBike | 公園 |
| --- | --- | --- | --- | --- | --- |
| 臺北 | 臺北市政府，資料集 [121550](https://data.gov.tw/dataset/121550)「降雨積水模擬圖」，經臺北市資料大平臺取 KML，112 年（2023）更新版，含 78.8／100／130 mm/h 三情境，下載日 2026-12-07；來源不顯示 15 公分以下積水，**僅供防救災，不可作土地使用管制判定** | 臺北市民政局，資料集 [155472](https://data.gov.tw/dataset/155472)，2026-12-02 版 | 臺北大眾捷運，資料集 [128428](https://data.gov.tw/dataset/128428)，280 點 | 臺北市交通局，資料集 [137993](https://data.gov.tw/dataset/137993)，1,826 點 | 臺北市公園路燈工程管理處，資料集 [128366](https://data.gov.tw/dataset/128366)，811 點 |
| 新北 | 水利署第三代，24 小時累積雨量 200／350／500／650 mm 四情境，深度 0.3 m 起，四情境合計淹水面積約 69.49 平方公里（2026-12-09 取得）；僅供防救災，不可作土地使用管制判定 | 新北市民政局，[data.ntpc.gov.tw](https://data.ntpc.gov.tw/api/datasets/d7b568ab-3819-40c8-a6e7-a6b199443101/csv)，版本 2026-12-08 | 128428 依新北邊界裁切，110 點；淡海、安坑輕軌無開放資料，未納入 | 新北市交通局，[data.ntpc.gov.tw](https://data.ntpc.gov.tw/api/datasets/010e5b15-3823-4b20-b401-b1cf000550c5/json)，1,632 站 | 新北市政府，[data.ntpc.gov.tw](https://data.ntpc.gov.tw/api/datasets/5fe3a136-29cc-4695-a17e-6636a32c3342/json)，以門牌地理編碼，收錄 256／1,047 筆（原始資料多為路段型或路口型地址） |
| 桃園 | 水利署第三代，24 小時累積雨量 200／350／500／650 mm 四情境，深度 0.3 m 起，四情境合計淹水面積約 155.167 平方公里（2026-12-09 取得）；僅供防救災，不可作土地使用管制判定 | 桃園市民政局，115 年 10 月月快照，版本 20261209；組裝程式所列的 28619 公開資料集頁回 HTTP 404 | 桃園大眾捷運官方 XML（2018 年版，僅機場線，站位級約 100 m），17 處出入口，標 degraded；綠線未收錄 | YouBike 統一 feed，752 站 | 桃園市政府（埤塘與特色公園，[data.tycg.gov.tw](https://data.tycg.gov.tw/)）精選 55 筆地理編碼並與 OSM 去重合併，669 處 |
| 臺中 | 水利署第三代，24 小時累積雨量 200／350／500／650 mm 四情境，深度 0.3 m 起，四情境合計淹水面積約 147.89 平方公里（2026-12-09 取得）；僅供防救災，不可作土地使用管制判定 | 臺中市政府民政局，資料集 [137998](https://data.gov.tw/dataset/137998)，110 年 2 月版；逐棟門牌命中率 72.71%，未命中不推測位置 | 交通部 TDX（`TMRT`），29 個出入口／18 站 | YouBike 統一 feed，1,860 站 | OSM，740 處 |
| 臺南 | 水利署第三代，24 小時累積雨量 200／350／500／650 mm 四情境，深度 0.3 m 起，四情境合計淹水面積約 638.019 平方公里（2026-12-09 取得）；僅供防救災，不可作土地使用管制判定 | 已採用臺南市政府民政局 114 年門牌檔，資料包內門牌版本 20261209；座標為參考點，資料集編號待確認 | 不適用（無營運捷運，`no-metro-system`） | YouBike 統一 feed，814 站 | 臺南市政府公園清單（2023 年，資料集編號待確認）地理編碼加 OSM，579 處（官方地址約 15% 含門牌號） |
| 高雄 | 水利署第三代，24 小時累積雨量 200／350／500／650 mm 四情境，深度 0.3 m 起，四情境合計淹水面積約 345.396 平方公里（2026-12-09 取得）；僅供防救災，不可作土地使用管制判定 | 高雄市政府，資料集 [177859](https://data.gov.tw/dataset/177859)，115 年 6 月版 | 交通部 TDX（`KRTC`），155 個出入口／38 站，未收錄輕軌 | YouBike 統一 feed，1,528 站 | OSM，595 處（市府官方清單尚未取得） |
| 新竹市 | 水利署第三代，24 小時累積雨量 200／350／500／650 mm 四情境，深度 0.3 m 起，四情境合計淹水面積約 35.369 平方公里（2026-12-09 取得）；僅供防救災，不可作土地使用管制判定 | 新竹市政府，資料集 [157547](https://data.gov.tw/dataset/157547)，三區檔合併，座標為人工參考點 | 不適用 | YouBike 統一 feed（area 09、10 落市內者），210 站 | OSM，178 處 |
| 新竹縣 | 水利署第三代，24 小時累積雨量 200／350／500／650 mm 四情境，深度 0.3 m 起，四情境合計淹水面積約 89.101 平方公里（2026-12-09 取得）；僅供防救災，不可作土地使用管制判定 | 新竹縣政府民政處，資料集 [172380](https://data.gov.tw/dataset/172380) | 不適用 | YouBike 統一 feed，241 站 | OSM，225 處 |
| 基隆 | 水利署第三代，24 小時累積雨量 200／350／500／650 mm 四情境，深度 0.3 m 起，四情境合計淹水面積約 3.295 平方公里（2026-12-09 取得）；僅供防救災，不可作土地使用管制判定 | 尚未取得批次門牌檔，僅有逐筆查詢介面 | 不適用 | 不適用（資料包未收錄，`youbike-not-operating`） | OSM，84 處 |

組裝程式對臺南門牌與公園填了相同的 151937，公開資料集頁回 HTTP 404。兩份原始檔確實分開使用，data.gov.tw 上的正確編號**未查到**（2026-12-13 搜尋僅找到臺南市門牌坐標資料的 [國家高速網路與計算中心鏡像頁](https://scidm.nchc.org.tw/en/dataset/best_wish120044)，說明來自民政局、座標為各戶政事務所人工標示點位僅供參考，鏡像頁當下沒有可下載檔案）。桃園門牌的 28619 同樣回 404，正確編號**未查到**。公開的 /sources 頁已不連結這兩個編號。

### 各城斷層與液化覆蓋（實測於 WMS）

| 城市 | 斷層 | 斷層敏感區 | 液化 |
| --- | --- | --- | --- |
| 臺北 | 可用 | degraded：目前沒有公告山腳斷層的地質敏感區 | 可用 |
| 新北 | 可用 | degraded：同為未公告山腳斷層（覆蓋 0%） | 可用（覆蓋約 77.4%） |
| 桃園 | 可用 | degraded：境內覆蓋 0%（`taoyuan-no-designated-zone`） | 可用 |
| 臺中 | 可用 | 可用（車籠埔，覆蓋約 4.74%） | 可用 |
| 臺南 | 可用 | 可用 | 可用 |
| 高雄 | 可用 | 可用（覆蓋約 0.13%） | 可用 |
| 新竹市 | 可用 | 可用 | 可用 |
| 新竹縣 | 可用 | 可用 | 可用 |
| 基隆 | degraded：WMS 於基隆境內空白，崁腳斷層未描繪（`keelung-kanjiao-fault-not-mapped`），**不代表當地無活動斷層** | 可用 | 可用（覆蓋約 5.92%） |

「可用」表示 manifest 標示 available；未列覆蓋率者，來源紀錄未逐城寫出數值。

### 學區（基隆市以外八縣市）

115 學年度，政府資料開放授權條款第 1 版（OGDL-Taiwan-1.0）。原始檔放在 `data/raw/school/`。雙北資料包自 `data-*-20261223` 起、其他六縣市自同一批次起包含學區。以下表格為雙北的開放資料。

| 資料 | 提供單位與資料集 | 原始檔 |
| --- | --- | --- |
| 臺北市國小學區 | 臺北市政府教育局，[121151](https://data.gov.tw/dataset/121151) | `taipei-elementary.csv` |
| 臺北市國中學區 | 臺北市政府教育局，[121151](https://data.gov.tw/dataset/121151) | `taipei-junior.csv` |
| 新北市國小學區 | 新北市政府教育局，[124829](https://data.gov.tw/dataset/124829) | `newtaipei-elementary.csv` |
| 新北市國中學區 | 新北市政府教育局，[172893](https://data.gov.tw/dataset/172893) | `newtaipei-junior.csv` |

其他六縣市使用教育局（處）發布的 115 學年度公告 PDF。公文依[著作權法第 9 條](https://law.moj.gov.tw/LawClass/LawSingle.aspx?pcode=J0070017&flno=9)不得為著作權之標的，不是開放授權條款。原始檔放在 `data/raw/school/<cityId>/`，先用 `scripts/school-counties/<cityId>-extract.py`（需 pdfplumber，裝在專案外的 venv）轉成 CSV。

| 縣市 | 公告 | 門牌里鄰 | 限制 |
| --- | --- | --- | --- |
| 桃園市 | [各行政區學區一覽表](https://www.tyc.edu.tw/News.aspx?n=5208&sms=11286)（13 區） | 民政局 115 年 10 月 | 楊梅區上湖里 11、16–18 鄰與新竹縣公告不一致，兩邊學校都列出並標需確認 |
| 臺中市 | [國小](https://tc.edu.tw/cms-file/699bb9e2bfbb033281097f8f.pdf)、[國中](https://www.east.taichung.gov.tw/media/1312171/%E6%9C%AC%E5%B8%82115%E5%AD%B8%E5%B9%B4%E5%BA%A6%E5%9C%8B%E6%B0%91%E4%B8%AD%E5%AD%B8%E5%AD%B8%E5%8D%80%E8%A1%A8.pdf) | 資料集 137998（110 年 2 月版） | 之後新編或調整的里鄰可能對不上 |
| 臺南市 | [國小](https://www.tn.edu.tw/wp-content/plugins/download-attachments/includes/download.php?id=17755)、[國中](https://web.tainan.gov.tw/tnwcdo/News_Content.aspx?n=19944&sms=18797&s=8788064) | 民政局 114 年 | 中山、建興國中在中西區列了同一批里，兩校標需確認 |
| 高雄市 | [國小](https://orgws.kcg.gov.tw/001/KcgOrgUploadFiles/223/RelFile/0/70200/0d39cbaa-62e4-4385-b4a3-e3d8e720280c.pdf)、[國中](https://orgws.kcg.gov.tw/001/KcgOrgUploadFiles/223/RelFile/0/63995/aecc9642-2a42-45c8-a01c-22868c56adc8.pdf) | 資料集 177859（115 年 6 月） | 橋頭區國中、小港區部分里因公告寫法標需確認 |
| 新竹市 | [國小](https://www.hc.edu.tw/edub/basic/schoolarea/115ps.pdf)、[國中](https://www.hc.edu.tw/edub/basic/schoolarea/115jh.pdf) | 資料集 157547 | 公告漏列客雅里部分鄰，標無資料 |
| 新竹縣 | [府授教國字第 1150651170C 號](https://serc.hcc.edu.tw/var/file/145/1145/img/796686478.pdf)（學校網站轉載） | 資料集 172380 | 公告漏列的鄰標無資料 |

公告沒列到的里鄰一律標「無資料」，不推測。

以門牌資料的里、鄰對照學區表，公開輸出只有校名、類別、「需確認」標記與學年度，不含里、鄰。以道路或門牌號碼分界者標「需確認」，查不到標「無資料」。僅供參考，設籍不代表一定能入學。

「國小學區」「國中學區」地圖圖層（`school-zones/{elementary,junior}.geojson`）沒有另外的資料來源：用上列學區表與門牌點位推算分區，每個門牌先依里、鄰算出學區，再分給鄰近範圍，離門牌太遠的地方（山區、水域）留白。**分區僅為示意，不是官方界線**；公開輸出只有校名、需確認標記、配色序號與幾何，不含里、鄰、門牌。

## 三、評估後暫不採用

| 資料 | 原因 |
| --- | --- |
| 內政部 152928「查詢鄰避設施」 | 下載到的只有 API 說明，沒有設施清單 |
| 8817 土壤及地下水污染場址 | 需金鑰（`docs/dev-log/2026-12-09/poi-icons-nimby-expansion.md`） |
| 168341 健保署特約醫療院所 | 原因待補（`docs/research/poi-survey.md` 未留逐項紀錄）；醫療改用 OSM |
| 臺北市公車站牌 GetStop.gz | 授權未證實；公車改用 OSM |
| TGOS、測繪成果 | 有償，未採用 |
| 基地台、特種行業、凶宅與輻射屋清冊 | 無合法公開座標資料，於 manifest `excludedCategories` 揭露 |
| 環境部、國土署、矯正署、民航局官方清冊 | 尚未取得，嫌惡設施目前以 OSM 為主 |

## 四、臺北原始檔 SHA-256（重現與核對）

| 檔案 | SHA-256 |
| --- | --- |
| 淹水 78.8 mm/h KML | `57678962de4940b705778958a0bb9702b99613e108164a2daf22e33b8a3cfbea` |
| 淹水 100 mm/h KML | `7371234d7277fe321167f61282ad602cd52012bb2f81c26e8ecdd60c3ac527d7` |
| 淹水 130 mm/h KML | `d3035877420759139b1cbc8f0ab16db795558224e95ca4fc871baef870ba2725` |
| 實價登錄 115S3 | `290dd64e55b81cb7f8011b0433df5b7029ca87a3c77cb4b6d0c503831d2dc6e7` |
| 實價登錄 115S2 | `6b4c148bad106a235dddf214001d605ff9ffa45ac50561f7125c6d7fa795d4da` |
| 實價登錄 115S1 | `8d0bfbaea4fe56d7aa9876b8d587d51d6f69f3419ba1d4e5bab59ec198fe9fe2` |
| 實價登錄 114S4 | `68315c006fa367834eaacf032ceccb22a114fc8798d87b8dac23cf5eb64030ab` |
| 實價登錄 114S3 | `a3b3b51c7cdc9b9790a51a78f232fb3875ca5e1ff2f12a32644109dd4ba962bc` |
| 實價登錄 114S2 | `9562aa1e268bb13698a3118bfaae366edf4499745a637456a953584e5ed2a23c` |
| 實價登錄 114S1 | `c541074f34f4c5ecde81e4926823d664a9eb9d09c2b020ba7179604c88bdeb2a` |
| 實價登錄 113S4 | `4bb63c1858d5bc6f821280a7d7dfa81b6daefa610e5dc47cb7f4fb53e330b913` |
| 實價登錄 113S3 | `87ffdebbeb59c51b1bb9cbaddeeedac27fbecd57e9024e53615b5ae33b80e5e0` |
| 實價登錄 113S2 | `e247d0f20365b790685b5e63a2197d40200e0f436ceb14f3ee88e16ecd095972` |
| 實價登錄 113S1 | `7c010c79421225c5b96bb0607f4d3b40ec99cf51558616589784195519ae7863` |
| 實價登錄 112S4 | `39fe69d8dc89ec905a4427ed3b5abad03e2b0b048fe37257018be67b1bfd6491` |
| 實價登錄 112S3 | `4d9fa7be16bc9aba99e79c0f86ca27b32f46755de04e98e1dd2c8d8297b466c1` |
| 實價登錄 112S2 | `fb02c7ab6969dfbf37c3307037f2b9eb7cb4799d5eab123bfa4d7f335eb38672` |
| 實價登錄 112S1 | `bfce4e0256476e41bdc7245a8b574a0a9aca4f95c6d6d6e0f667a52a678c555e` |
| 實價登錄 111S4 | `506fd6cffffde253223a531d85bd13f36b857bb729941d694a59f57b5f3862bc` |
| 實價登錄 111S3 | `99d8bc596d64222e900bf1e584e2492455a29fca6cae171496ba3ff7c5dbad5e` |
| 實價登錄 111S2 | `5840bb8fdb4872a560f318ae52fa698b8232b734104af4ec34ee6c27e31f1e4f` |
| 實價登錄 111S1 | `5c624f4231b64a1735d405f1d0df44e77987e356ba59422cc7e3d208a4ade375` |
| 實價登錄 110S4 | `092e4a221bd1e85c41c73a42c08e121e74751527f20a4e116fbee942956dc612` |
| 捷運出入口 128428 CSV | `134d8488c240fb23e04535db6a94da73006f890c83617eeedaa9b26c9f120015` |
| YouBike 137993 JSON | `b25a9b6f023669bdc8dc7525d5e841dd18c93109619d4528556fd2cfed4dfcd4` |
| 臺北市公園 128366 JSON | `4302e2c01fb7359846cd1337276ddb690524909b6d8a654d4043aa4ecbdcd5a8` |
| 中油加油站 6065 XML | `9e792fb9eeae6b668c6a1a7e82dc6d41dea37f34b1e1697f3034139609f5d249` |
| 中油加氣站 16834 JSON | `e1f3d89bc479ccfa5596639c607b7b0f2d66d4b9655b8124d2772fe99ba3a6d3` |
| 臺北市門牌位置 20261202 CSV | `d9f15cd5e77e19bd21dea5e87876fc140a48248b68c987ce565806effce42beb` |
| 鄉鎮市區界線 1140318 ZIP | `c5dc6c0f9a8cc1aad6758a0a6fb81b203718b37f42c5aa8e684262ca24a7d9dd` |
| 臺北底圖 z15 PMTiles | `afc02c4eeb79380e6f24f43e9be7f1ce23f5c414b5f88d78b8ba85e094eb06a0` |

其他城市的原始檔雜湊目前沒有逐檔紀錄（**未查到**）。

## 五、公開資料包雜湊

九市公開資料包的 SHA-256 與大小以 [`release.json`](../release.json) 的 `cities[].publicBundle` 為唯一權威值，本文件不重抄。`docs/dev-log/2026-12-09/multi-city-rollout-seven-cities.md` 內的舊雜湊已因嫌惡設施補齊與電塔輕級距重組而過時，**請勿引用**。

2026-12-22 起，八個有逐棟資料的城市改用 `data-<城市>-20261222` Release：內容是同名的 `20261206` 資料包加上成交紀錄的 `layout`，資料期別與 `releaseId` 不變（見 `docs/dev-log/2026-12-22/`）。

2026-12-23 起，臺北市、新北市改用 `data-<城市>-20261223` Release：在 20261222 版上再加逐棟學區（`schools`）與 `school-zones/` 分區圖層。

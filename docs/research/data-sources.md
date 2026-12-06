# 資料來源調查（台北市）

> 調查日期：2026-12-06。標「未證實」代表調查時沒有查到證據，**不是**確定不存在；propose 階段須為這些項目設計替代方案或先做驗證任務，不得當成已知事實寫進規格。
> 原則：只用政府／開放資料與 OpenStreetMap，**不爬 591、房仲或任何他人網站**。

## 一、市場現況（為何做這個專案）

- 安家百科（商業服務）已有淹水、液化、斷層三項報告，初階報告每個帳號免費 5 份。
- 政府各自提供查詢：國家災害防救科技中心災害潛勢地圖、經濟部地調所液化查詢系統、全國土地使用分區查詢。
- 591／永慶／信義／樂居／好房網／住展：環境風險功能未查到證據（不等於沒有）。
- 沒查到整合「風險＋實價＋機能＋學區＋嫌惡設施」的免費產品；缺口在整合與視覺化體驗。

## 二、各圖層資料可得性（台北市）

| 圖層 | 結果 | 格式／授權／更新 | 注意 |
|---|---|---|---|
| 土壤液化 | 台北市在涵蓋範圍（1/25000 初級，高中低三級）。[data.gov.tw 28708](https://data.gov.tw/dataset/28708) | 授權 OGDL-1.0，不定期更新 | 台北項指向 [liquid.net.tw 台北頁](https://www.liquid.net.tw/cgs/public/download-taipei.html)；能否下載 SHP **未證實**。官方註明不可用於個案設計 |
| 活動斷層 | 只有 WMS（PNG），無 WFS／SHP 直載。[WMS GetCapabilities](https://geomap.gsmma.gov.tw/mapguide/mapagent/mapagent.fcgi?SERVICE=WMS&VERSION=1.3.0&REQUEST=GetCapabilities)；圖層含「1/25,000 臺灣活動斷層分布圖(含名稱)_2021」「活動斷層地質敏感區」「初級土壤液化潛勢_2021」 | GetFeatureInfo 支援 application/json；授權 OGDL-1.0（[5976](https://data.gov.tw/dataset/5976)） | 地質敏感區 SHP 列表中**未見山腳斷層**，需另向地調所確認 |
| 淹水潛勢 | 水利署 [25766](https://data.gov.tw/dataset/25766) 為 CSV/JSON/XML API，未列 SHP；第三代情境 24h 350/450/600mm。台北市另有 [降雨積水模擬圖 121550](https://data.gov.tw/dataset/121550)：KML、WGS84，112 年更新版，78.8/100/130 mm/h | OGDL-1.0；北市版每 5 年更新，≤15cm 不顯示 | 水利署版解析度**未證實**；依水災潛勢資料公開辦法僅供防救災，不可作土地使用管制判定；有效期約 5 年 |
| 學區 | 只有文字表：[里鄰學區對照 CSV 121151](https://data.gov.tw/dataset/121151)（115 學年度，每年更新）；無多邊形 | OGDL-1.0 | 需自行用[鄰界圖 SHP 121424](https://data.gov.tw/dataset/121424)（民政局，TWD97，456 里）join 後 dissolve；基本學區與共同學區要分開處理 |
| 土地使用分區 | [使用分區圖 156197](https://data.gov.tw/dataset/156197)：SHP，全市主計與細計各一檔 | OGDL-1.0，每年更新 | 座標系頁面未列 |
| 都市更新／重劃 | [更新地區範圍圖 145801](https://data.gov.tw/dataset/145801) 只有 CSV，是否含幾何**未證實**；[自劃單元 128239](https://data.gov.tw/dataset/128239) 也是 CSV | — | 重劃區**未查到**；市府審議地圖 bim.udd.gov.taipei 能否取向量**未證實** |
| 公園 | [臺北市公園基本資料 128366](https://data.gov.tw/dataset/128366)：JSON，有經緯度與面積，無多邊形；河濱公園 [CSV 143902](https://data.gov.tw/dataset/143902) | — | 多邊形可用使用分區的公園用地，或 OSM `leisure=park`（建議，未驗證） |
| 超商／超市 | 政府[商業登記（便利商店）108388](https://data.gov.tw/dataset/108388) 只有地址無座標；超市量販**未查到** | — | 建議以 OSM 為主 |
| 醫院 | [健保署特約醫事機構名冊 168341](https://data.gov.tw/dataset/168341)，有 API 與 OAS 文件，每日更新 | OGDL-1.0 | 診所的開放範圍與醫院不同，需確認；是否含座標未證實 |
| 捷運出口 | [CSV 含經緯度 128428](https://data.gov.tw/dataset/128428)，免金鑰 | 不定期更新 | — |
| YouBike2.0 | [youbike_immediate.json](https://tcgbusfs.blob.core.windows.net/dotapp/youbike/v2/youbike_immediate.json)，免金鑰，含 lat/lon（[137993](https://data.gov.tw/en/datasets/137993)） | 1 分鐘更新 | 實測回 200 |
| 公車站牌 | [GetStop.gz](https://tcgbusfs.blob.core.windows.net/blobbus/GetStop.gz)，免金鑰，WGS84，含站名、經緯度、routeId | — | 實測回 200；授權條款**未證實** |
| TDX | 需金鑰；訪客每日約 20 次、基礎會員每月約 3000 次、每把金鑰 5 次/分（2024 論壇管理員回覆） | — | 離線一次性抓取即可；金鑰放 GitHub Secrets |
| 嫌惡設施 | 只找到加油站（[台糖 152928](https://data.gov.tw/dataset/152928)）、[中油加氣站 16834](https://data.gov.tw/dataset/16834)、[污染場址 8817](https://data.gov.tw/en/datasets/8817) | OGDL-1.0 | 變電所、殯儀館、焚化爐無統一座標資料，需 OSM 或手動建檔 |
| 海砂屋／高氯／輻射屋 | 無全國逐戶名單；台北市有列管公開，輻射屋為原能會 PDF 清冊（「有污染之虞」） | — | 逐戶地址資料**未證實**，第一版不納入 |
| 日照 | 國土測繪中心有全國三維建物模型，但需申請、限制轉交第三方 | — | 無免費整批下載；第二階段，替代：OSM 建物＋層數、或自行簡化陰影 |

## 三、實價登錄與地址轉座標（核心風險）

- 批次下載：[內政部供應系統](https://plvr.land.moi.gov.tw/DownloadOpenData) 每月 1、11、21 日公布；免費下載需先與內政部簽非專屬私法授權（細節**未證實**，須在實作前確認並留存）。
- 地址揭露：2021/7 實價登錄 2.0 起，新聞稱成屋門牌與地號完整揭露；預售屋開放資料欄位仍是「區段門牌」，另有「建案名稱」。成屋有無「社區名稱」欄位**未證實**。
- 地址轉座標方案（皆有不確定性）：
  - TGOS：2025/4 起改須申請「全國門牌地址定位服務」，需 APPId／APIKey；新額度與條款**未證實**；內政部 2025/1 測繪成果授權原則為有償，商用前須確認。
  - 開源離線：[ronnywang/taiwan-address-lookup](https://github.com/ronnywang/taiwan-address-lookup)（BSD，最後更新 2017，資料授權**未證實**）。
  - OSM／Nominatim：對台灣門牌涵蓋率無量測資料；address-TW 結果未見台北市。
  - 北市門牌點位開放資料集：**未證實**。
- 結論：地址轉座標是專案最大技術風險，propose 階段必須有「先驗證涵蓋率與授權」的任務，並設計降級方案（無法精確轉換者聚合到路段／里）。

## 四、底圖

- Protomaps 每日 build（[downloads](https://docs.protomaps.com/basemaps/downloads)，全球約 120GB，zoom 0–15），可用 `pmtiles extract --bbox` 只切台北；官方不鼓勵 hotlink，建議自存 R2。
- 授權 ODbL 衍生作品，須標示 OpenStreetMap；樣式 BSD-3；分發修改版須改名。自架 R2 不需金鑰；商用許可頁面未明講，**未證實**。

## 五、社群常見查核項目（未納入地圖，僅供後續參考）

漏水壁癌、謄本產權違建、嫌惡設施、噪音西曬、成交價與車位、管委會財務、土地分區與都更重劃、淹水液化、凶宅（無官方完整資料庫）、治安（資料少）。其中嫌惡設施、土地使用分區與都更重劃已納入擴充圖層；「看屋檢查清單頁」Barry 決定不做。

## 六、法律與合規

- 不爬 591／房仲網站：照片文字有著作權、大量爬取後做競爭性服務可能不公平競爭、繞過防爬可能涉刑責。本專案只用政府開放資料與 OSM，連結到各平台但不複製內容。
- 網站必須有免責聲明與各資料來源、授權、更新日期標示（見 `DISCLAIMER.md`）。

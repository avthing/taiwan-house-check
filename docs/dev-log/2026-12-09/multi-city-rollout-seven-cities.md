# 七市擴充實作紀錄（multi-city-rollout 任務 3.1 盤點收官＋七市實作）

日期：2026-12-09
分支：`feat/seven-cities`（本機分支，未 push、未部署、未建立 GitHub Release；公開包由 Barry 自行上傳）
Releases：`taoyuan-20261206`、`taichung-20261206`、`tainan-20261206`、`kaohsiung-20261206`、`hsinchucity-20261206`、`hsinchucounty-20261206`、`keelung-20261206`（與 `taipei-20261206`、`newtaipei-20261206` 並存）

## 作法

比照新北第一期：同一套參數化管線，七市差異收斂在 `scripts/assemble-release-assets.ts` 的 `GENERIC_CITY_DESCRIPTORS`（`assembleGenericCity` 通用組裝＋`buildGenericCityLayers` 共用 manifest 建構）。城市登記於 `src/cityConfig.ts` 與 `release.json` 的 `cities[]`；Worker 路由由 release.json 驅動，不需改 Worker 程式碼。

管線擴充（皆為新增選項，臺北／新北預設行為不變）：

| 檔案 | 新增 |
| --- | --- |
| `scripts/read-taipei-districts.ts` | 七市 COUNTYNAME 常數 |
| `scripts/aggregate-district-prices.ts` | 七市行政區常數；`mergedBoundaryName` 選項（新竹市區界合併為全市單一 feature） |
| `scripts/build-address-index.ts` | 臺南／桃園門牌代碼表（以抽樣座標落點 7441 區界實測推導）、BBOX、臺南欄位標頭別名 |
| `scripts/build-price-points.ts` | 臺南／桃園區名 slug 表 |
| `scripts/build-poi-layers.ts` | YouBike `feed` 格式（官方統一 feed 切分）；捷運 `taoyuan-xml` 模式（桃園捷運官方 XML）與 `skip` 模式；公園 `osm` 與 `geocode-osm-merge` 模式；`addressLookupAvailable`（無門牌檔城市不讀檔、地理編碼回 0 命中） |
| `scripts/build-livability-scores.ts` | `tolerateMissingPoiLayers`（無捷運城市缺 mrt-exits.geojson 時以空集合計分，面向自動重新正規化） |
| `scripts/assemble-release-assets.ts` | `local-<city>`／`public-<city>` 指令 ×7；公開模式先量測實測總量，再以實測 ×1.2（向上取整至 MiB）訂該城 `publicBundleMaxBytes` 驗閘，封裝輸出至 repo 外 `~/workspace/city-bundles/` |

## 各市成果

### 桃園市 `taoyuan-20261206`
- 底圖 49,803,426 bytes → 4 片。區界 13 區；實價 `h` 檔近 4 季有效住宅 10,613 筆。
- 門牌搜尋：1,088,062 列 → 535,101 筆不重複門牌、4,272 條路街段；抽查桃園市政府（桃園區縣府路 1 號）落點 121.300985, 24.993058。
- 逐棟：命中率 99.18%（可解析筆數基準）、8,434 棟，全數評分。
- 捷運：官方 XML（2018 年版、僅機場線）36 筆 → 桃園境內 17 處，manifest 標 `degraded`（站位級精度約 100 m，原因碼 `station-level-precision`）。
- 公園：OSM 為主＋官方精選 55 筆地理編碼同名去重補入 → 669 處。
- YouBike 752 站；公車 3,682；醫療 239；商店 2,141；加油站 257；嫌惡 119。
- 斷層敏感區：桃園境內實測覆蓋 0%，標 `degraded`（原因碼 `taoyuan-no-designated-zone`）。

### 臺中市 `taichung-20261206`
- 底圖 40,013,781 bytes → 3 片。區界 29 區；實價 `b` 檔近 4 季有效住宅 11,250 筆。
- 門牌／逐棟／評分：unavailable（原因碼 `address-data-not-provided`／`missing-price-points-raw`；市府平臺 dataset `18a17747-2e4b-4ccf-b76a-a3a8ab1b36a6` 主機無回應，門牌檔未取得）。
- 捷運：unavailable（原因碼 `mrt-exits-tdx-pending`，待 TDX 金鑰決策；manifest 註明綠線已通車、不代表無捷運服務）。
- 公園：OSM 740 處。YouBike 1,860 站；公車 6,442；醫療 343；商店 2,140；加油站 315；嫌惡 113。
- 斷層敏感區：車籠埔已公告，實測覆蓋約 4.74%，標 `available`。

### 臺南市 `tainan-20261206`
- 底圖 34,830,991 bytes → 3 片。區界 37 區；實價 `d` 檔近 4 季有效住宅 6,133 筆。
- 門牌搜尋：847,103 列 → 644,065 筆不重複門牌、3,473 條路街段；抽查臺南市政府（安平區永華路二段 6 號）落點 120.184747, 22.989657。門牌座標為參考點精度（非測量級），manifest 與本紀錄均已註明。
- 逐棟：命中率 96.21%、4,027 棟，全數評分（無捷運，交通面向以公車＋YouBike 計分，評分載入容忍 mrt 圖層缺檔）。北門、左鎮、南化、龍崎 4 區近 4 季無成交建物、後壁區有均價樣本但無地理編碼建物 → 分數皆為 null，不以 0 分呈現。
- 捷運：不適用（原因碼 `no-metro-system`）。
- 公園：官方清單 526 筆地理編碼＋OSM 同名去重合併 → 579 處（官方地址多為路口型描述，僅約 15% 含門牌號）。
- YouBike 814 站；公車 4,154；醫療 193；商店 1,221；加油站 303；嫌惡 93。

### 高雄市 `kaohsiung-20261206`
- 底圖 68,597,518 bytes → 5 片。區界 38 區；實價 `e` 檔近 4 季有效住宅 10,149 筆。
- 門牌／逐棟／評分：unavailable（data.kcg.gov.tw 無法連線，門牌資料集 177859 未取得；原因碼同臺中）。
- 捷運／輕軌：unavailable（原因碼 `mrt-exits-tdx-pending`；128428 於高雄收錄 0 筆）。
- 公園：OSM 595 處（官方清單同在 data.kcg，未取得）。YouBike 1,528 站；公車 4,170；醫療 233；商店 1,455；加油站 261；嫌惡 79。

### 新竹市 `hsinchucity-20261206`
- 底圖 8,584,710 bytes → 1 片。實價 `o` 檔不分區（鄉鎮市區欄全為「新竹市」、地址不含區名）：區界將東區／北區／香山區合併為全市單一 feature，全市均價 38.32 萬／坪、近 4 季有效住宅 1,566 筆；manifest 明註僅提供全市一筆、不硬切三區。
- 門牌／逐棟／評分：unavailable（門牌 bulk 檔存在性未確認，市府平臺無法連線；原因碼同前）。
- 捷運：不適用。公園：OSM 178 處。YouBike 210 站（官方 feed area 09＋園區 area 10 落市內者）；公車 839；醫療 53；商店 494；加油站 43；嫌惡 18。

### 新竹縣 `hsinchucounty-20261206`
- 底圖 29,192,409 bytes → 2 片。區界 13 鄉鎮市；實價 `j` 檔近 4 季有效住宅 2,060 筆。
- 門牌／逐棟／評分：unavailable（縣府民政處門牌資料集存在但縣府站無法連線；原因碼同前）。
- 捷運：不適用。公園：OSM 225 處。YouBike 241 站；公車 2,088；醫療 51；商店 628；加油站 87；嫌惡 135。

### 基隆市 `keelung-20261206`
- 底圖 7,639,785 bytes → 1 片。區界 7 區；實價 `c` 檔近 4 季有效住宅 1,458 筆（量體僅臺北約 17%，小樣本區均價沿用低樣本標示門檻）。
- 門牌／逐棟／評分：unavailable（基隆無官方門牌 bulk 檔，僅逐筆查詢介面；原因碼 `address-data-not-provided` 並註明）。
- YouBike：不適用（原因碼 `youbike-not-operating`，系統尚未開辦，官方 feed 站點數 0）。
- 捷運：不適用。公園：OSM 84 處。公車、醫療 37、商店 296、加油站 32、嫌惡 17。
- **斷層圖層特別註記**：WMS 斷層圖層於基隆境內實測空白（崁腳斷層未描繪），manifest 標 `degraded`（原因碼 `keelung-kanjiao-fault-not-mapped`），usageNotice 與 coverage.notes 均明載「本圖層未涵蓋崁腳斷層於基隆境內段落，不代表當地無活動斷層」，未沿用臺北文案。液化實測覆蓋約 5.92%。

## 七市共同缺口

1. **淹水潛勢**：七市一律 unavailable，原因碼 `<city>-flood-shp-not-downloaded`（水利署資料集 25766 SHP 未取得）；第三代情境（6h 50–500／12h 100–550／24h 150–600 mm、常用 24h 350／450／600 mm）與 0.3 m 起深度級距圖例文字已比照新北寫入 manifest，待 SHP 到位再接。七市評分皆未計淹水扣分（manifest 已註明）。
2. **門牌檔**：高雄（data.kcg）、臺中（市府平臺）、新竹縣（縣府站）、新竹市（存在性待確認）四市待臺灣端手動下載；基隆無官方 bulk 檔，待替代方案決策（OSM／TGOS／向民政處申請）。四市逐棟與評分因此 unavailable，未以區中心點冒充。
3. **捷運出口**：臺中、高雄待 TDX 金鑰決策；桃園僅站位級精度且資料停在 2018 年（綠線未收錄）。
4. **公園官方清單**：臺中、高雄官方清單未取得（平臺連不上），以 OSM 為主；新竹市官方清單無座標、基隆無官方清單，同以 OSM 為主。
5. **加氣站（LPG）**：無門牌檔城市無法地理編碼，中油加氣站於該等城市收錄 0 站（加油站本體由中油 6065 XML 座標＋OSM 補全，不受影響）。

## 公開包與閘門額度

額度規則：組裝實測總量 × 1.2，向上取整至 MiB，逐城寫入 `release.json` 的 `publicBundleMaxBytes`（未沿用他城數字）。公開包位於 repo 外 `~/workspace/city-bundles/`，`release.json` 的 `publicBundle.url` 已依既有格式預填對應 GitHub Release 下載路徑，待 Barry 上傳。

| 城市 | 組裝實測（bytes） | 閘門額度（bytes） | 公開包（bytes） | SHA-256 |
| --- | ---: | ---: | ---: | --- |
| 桃園 | 107,808,125 | 130,023,424 | 57,224,336 | `d7afcefc431e855c3508d4ba58a62e6f4f92ad7e094e044a076b5aa9b1d3afb8` |
| 臺中 | 45,334,732 | 54,525,952 | 40,695,621 | `9a9c2020339c854cc7e47d8b7c4a74109d6d310769a0ce33afb483db0bf8fb6a` |
| 臺南 | 87,979,617 | 105,906,176 | 42,655,242 | `caeceba5d3fb43c3b4dc109e2686f2bfc7185271fbed093669e635144394317d` |
| 高雄 | 74,188,861 | 89,128,960 | 69,372,930 | `5c1f430b40b330e9026ba6973c9a770c08851dc311014dcf6cfcbbdddd14170e` |
| 新竹市 | 9,332,324 | 11,534,336 | 8,692,461 | `4002c25e9209967842f52746d90b57a8b08543d851e31efd59c8cbe0cedaaadc` |
| 新竹縣 | 32,329,668 | 38,797,312 | 29,770,093 | `6b9659558e582e1ef8d29e326531c02242eda6bfc5b86651d4903b44236ffe59` |
| 基隆 | 8,450,480 | 10,485,760 | 7,770,595 | `a4b8c240ed641b278f19425608c3eacc9930ac5c37180ba95c37194121354b00` |

## 驗證結果

- `npm run typecheck`：通過。
- `npm test`：209/209 全過（原 199 項＋新增 `tests/seven-cities-worker.test.ts` 9 項＋`TaipeiMap.test.tsx` 城市下拉期望更新為 9 城）。
- 每市公開閘門：組裝流程內逐城通過（檔案數：桃園 96、臺中 14、臺南 118、高雄 16、新竹市 12、新竹縣 13、基隆 12），違規 0。
- Worker 冒煙（真實組裝資產，經 vitest 執行一次性冒煙檔後刪除）：預設回臺北、九市 `?city=` 各回該市 manifest、未知城市 503、九市 PMTiles Range 皆 206 且 Content-Range 正確。
- 臺北＋新北回歸：`check:local-output` 通過（臺北 96 檔／68,340,307 bytes、新北 112 檔／139,177,397 bytes，與擴充前一致）；`check:public-output` 對 dist 的 `LOCAL_ONLY_PRESENT` 為既有狀態（clean main 同結果，dist 為本機模式組裝含 local-only，非本次變更造成）。
- 分片重組 SHA-256：七市組裝時逐市 `verifyShardedAsset` 通過；七張底圖另以 `pmtiles verify` 逐檔驗證通過。

## 後續（待 Barry）

1. 將 `~/workspace/city-bundles/*.tar.gz` 上傳至對應 GitHub Release（tag `data-<releaseId>`），push 本分支後由既有 Release 同步機制部署。
2. 臺灣端手動下載清單（淹水 SHP、高雄／臺中／新竹門牌）與三項決策（TDX 金鑰、基隆門牌替代方案、基隆斷層呈現方式——本期已先以 degraded＋註記呈現）仍待處理，見 `data-incoming/research/taiwan-side-download-checklist.md`。

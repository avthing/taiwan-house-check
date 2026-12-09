# 2026-12-09 嫌惡設施補齊＋POI 專屬圖示（feat/poi-icons-nimby）

## 緣起

Barry 指出嫌惡設施資料缺很多（對照 2026-12-08 買房風險缺口研究），要求補齊；同時核准 POI 圖示規劃：每個設施類別用專屬 pictogram，不再只用彩色圓點。

## 第一階段盤點結論

現行 nimby 圖層僅由 Protomaps 底圖 `pois` 圖層 kind 抽取三類（變電所、殯葬、焚化／廢棄物）。實測底圖 kind 清單後確認：

- 底圖 kind 可直接補：`prison`（矯正機關）、`aerodrome`（機場）。
- 底圖 kind 不存在、須改由 OSM 原始資料補：高壓電塔（`power=tower`）、污水處理廠（`man_made=wastewater_plant`）、垃圾掩埋場（`landuse=landfill`）、瓦斯儲槽（`man_made=storage_tank`＋名稱篩選）、納骨塔（名稱篩選）、變電所補漏（`power=substation`，底圖僅有具名工業點，漏很多）。Overpass API 自本機連不上，改用 Geofabrik 全臺 PBF（`data/raw/osm/taiwan-latest.osm.pbf`，2026-12-09 下載，ODbL）以 osmium 離線擷取，全臺共得：電塔 26,590、變電所 738、污水廠 195、納骨塔 85、掩埋場 67、焚化補漏 42、瓦斯槽 13；`power=line` 線段 1,875 條（未納入點位圖層）。
- 不可補（依專案原則揭露於 manifest excludedCategories 與圖例）：基地台（NCC 不開放精確座標）、特種行業（無合法公開清冊）、凶宅／輻射屋正式清冊（無公開座標資料）、土壤污染場址（資料集 8817 需金鑰，既有排除）。
- 寺廟／宮廟：OSM `place_of_worship` 可補（臺北底圖即有約 2,700 筆原始出現），但 `nimby-facilities-expansion` spec 決策 1／2 未拍板（密度與計分爭議、需獨立圖層預設關閉），本次未納入，待 Barry 決策。

## 第二階段補齊（九市，polygon 過濾後實際入庫）

管線：`scripts/build-poi-layers.ts` 新增 `classifyNimbyKind`（prison／aerodrome）＋ `nimby-supplement.geojson` 合併（同子類別 60m 內去重）；擷取產物置於各市 poiRawDir。評分依 spec 決策 1 方案 A：新類別（電塔、污水廠、掩埋場、瓦斯槽、納骨塔、變電所補漏）計入扣分；機場、矯正機關僅呈現不計分（`NIMBY_DISPLAY_ONLY_SUBCATEGORIES`，於 `build-livability-scores.ts` 排除）。

| 城市 | 補齊前 | 補齊後 | 主要新增 |
| --- | --- | --- | --- |
| 臺北 | 146 | 610 | 電塔 409、變電所 39→81、污水 6、納骨塔 2、機場 1 |
| 新北 | 286 | 2,753 | 電塔 2,379、變電所 37→84、矯正機關 4、污水 17、納骨塔 13 |
| 桃園 | 119 | 1,950 | 電塔 1,709、變電所 3→74、機場 3、矯正機關 7、污水 26 |
| 臺中 | 113 | 2,093 | 電塔 1,849、變電所 2→91、機場 6、矯正機關 6 |
| 臺南 | 93 | 2,567 | 電塔 2,356、變電所 0→75、掩埋場 16、污水 15 |
| 高雄 | 79 | 1,759 | 電塔 1,572、變電所 1→68、污水 22、矯正機關 7 |
| 新竹市 | 18 | 137 | 電塔 92、變電所 16、矯正機關 3 |
| 新竹縣 | 135 | 1,143 | 電塔 971、變電所 26 |
| 基隆 | 17 | 448 | 電塔 412、變電所 13、矯正機關 3 |

### 評分影響（獨立重算＋組裝產出對照，未無聲變動）

受影響棟數（扣分級距改變）：臺北 970／6,724（14.4%）、新北 2,507／13,980（17.9%）、桃園 1,407／8,434（16.7%）、臺南 566／4,027（14.1%），全數為扣分增加（新集合為舊集合的超集）。
區平均分最大降幅：新北烏來區 21→13（−8.0）、深坑區 −5.2、五股／汐止 −2.4；臺北南港區 −2.7、文山／萬華 −1.6；桃園大溪 −3.1；臺南山上 −2.8。山區行政區因電塔密度高、建物樣本少，降幅明顯 — 此為納入法定揭露項（高壓電塔）後的真實結果，公式與門檻未改。

### 公開包重組（九市全數更新）

九市公開包皆重組並寫入 `~/workspace/city-bundles/`，`release.json` 的 sha256／bytes 已同步；臺中、臺南、高雄、新竹縣因實測成長，額度依實測 ×1.2 規則調升（臺中 54,525,952→55,574,528；臺南 105,906,176→106,954,752；高雄 89,128,960→90,177,536；新竹縣 38,797,312→39,845,888），其餘五市額度不變。九市公開閘門逐城通過、違規 0。

## 第三階段 POI 專屬圖示

- `src/poiIconSprites.ts`：24 個子類別各有專屬 pictogram（自繪 Canvas 向量路徑：列車、巴士、腳踏車、十字、店面、購物車、市場攤位、樹、葉、旗幟、加油機、氣瓶、閃電（變電所）、電塔、墓碑（殯葬）、火焰（焚化）、垃圾桶（掩埋場）、水滴（污水）、納骨塔建築、儲槽、鐵窗（矯正機關）、飛機），白色圖案＋類別色徽章＋白色 halo，沿用放大尺寸。嫌惡設施因 iconKey 本就逐筆帶入，子類別圖示在所有圖示 zoom 皆可見（優於原訂 z≥16 才分化的要求）。
- `src/TaipeiMap.tsx`：移除 13–15 圓點圖層，symbol 圖示自 zoom 13 起顯示（icon-size 13→1.0、15→1.4、17→1.75）；專注模式與九市切換迴歸測試全過。
- 圖例：`src/layerTypes.ts` 圖例項目帶 iconKey，`src/LayerPanel.tsx` 以與地圖相同的 sprite 圖片（data URL）呈現；嫌惡圖例明列十個子類別與排除揭露（基地台、特種行業未收錄；機場／矯正機關不計分）。

## 驗證

- typecheck 通過；npm test 222/222 全過（原 219＋新增 3：pictogram 全覆蓋、classifyNimbyKind、計分排除清單）。
- check:local-output：九市全過、489 檔、違規 0。
- 雙北回歸（新公開組裝 vs 舊公開資料逐檔 diff）：變動僅限預期檔案 — nimby-facilities.geojson、district-score.geojson、district-price.geojson（僅 scoreTotal／nimbyDeduction 欄位，價格與幾何不變）、price-points/*.geojson（僅 livability 欄位）、manifest.json（僅 nimby 圖層條目）；其餘檔案逐檔一致。
- Worker 冒煙（本機 wrangler dev，dist 含九市資料）：九市 api／manifest 200、PMTiles Range 206、未知城市 503。
- 預覽站 taiwan-house-check-preview 已更新為新 build＋九市資料。

## 已知限制

- OSM 群眾協作資料覆蓋不完整（usageNotice 已明示「缺漏處不代表不存在」），電塔在 OSM 的登錄密度各地不一。
- 高壓輸電線（power=line）僅有点位化的電塔，未做線段圖層。
- 寺廟／宮廟、官方清冊補強（焚化廠／矯正署／殯葬清冊）仍待 spec 決策與後續批次。

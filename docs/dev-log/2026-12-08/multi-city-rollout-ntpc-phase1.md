# 新北市擴充第一期實作紀錄（multi-city-rollout 任務 1.1–1.3、2.1–2.3）

日期：2026-12-08
Release：`newtaipei-20261206`（與 `taipei-20261206` 並存，未部署、未 push）

## 1.1 臺北專屬寫死處盤點（參數化前清單）

| 檔案 | 符號／位置 | 寫死內容 | 參數化方式 |
| --- | --- | --- | --- |
| `scripts/read-taipei-districts.ts` | `readTaipeiDistrictBoundaries` | COUNTYNAME 僅臺北市 | 新增第三參數 `countyNames`（預設臺北） |
| `scripts/aggregate-district-prices.ts` | `TAIPEI_DISTRICTS`、`aggregateTaipeiDistrictPrices`、`generateSeasonalDistrictPriceFiles` | 12 區清單、`a_lvr_land_a.csv` 檔名 | 新增 `districts`、`csvFilename`、`seasonSubdir`、`countyNames` 選項（皆有臺北預設值） |
| `scripts/build-address-index.ts` | `TAIPEI_DISTRICT_CODE_MAP`、`TAIPEI_BBOX`、市府路抽查、中文標頭 | 門牌代碼、範圍框、來源標籤、標頭名 | 新增 options（`districtCodeMap`、`bbox`、`sourceLabel`、`spotCheck`、`headerNames`）；新增 `NEWTAIPEI_DISTRICT_CODE_MAP`、`NEWTAIPEI_BBOX`、`NEWTAIPEI_ADDRESS_HEADER_NAMES` |
| `scripts/build-price-points.ts` | `DISTRICT_SLUG_MAP`、canonical 地址前綴「臺北市」、`loadTaipeiAddressLookup`、`buildDistrictBuildingPoints` | 城市名、slug、代碼表、BBOX | 新增 `cityName`、`districts`、`slugMap`、`lookupOptions`、`csvFilename`、`seasonSubdir`；新增 `NEWTAIPEI_DISTRICT_SLUG_MAP` |
| `scripts/build-poi-layers.ts` | `TAIPEI_BBOX`、`pointInTaipei`、各圖層原始檔格式、加氣站區名 regex、地標抽查 | 範圍框、YouBike／公園格式、來源 | 新增 `PoiLayerCityOptions`（`countyNames`、`bbox`、`cityName`、`districts`、`youbikeFormat`、`parksFormat`、來源標籤、`landmarks` 等） |
| `scripts/build-livability-scores.ts` | `loadLivabilityContext`（淹水檔必備）、`taipei-districts.geojson` 檔名 | 淹水情境、區界檔名 | 新增 `includeFlood`、`boundariesFilename`；無評分建物之行政區 `scoreTotal` 改為 null（不以 0 分冒充） |
| `scripts/assemble-release-assets.ts` | `local` 指令全流程 | 路徑、manifest 文案全寫死臺北 | 新增 `local-newtaipei` 指令，複用同一套參數化管線與 manifest 結構 |
| `worker/index.ts` | `createWorker` | 單一 releaseId | `release.json` 新增 `cities` 陣列；`/api/layers?city=<id|releaseId>` 路由；邏輯 PMTiles 接受任一已設定城市 release |
| `src/TaipeiMap.tsx`、`src/districtCardConfig.ts` | `DEFAULT_MAP_CENTER/ZOOM`、manifest 固定抓 `/api/layers` | 臺北視角 | 新增 `src/cityConfig.ts`（城市設定單一來源）；前端城市切換器，依城市抓 manifest 並以城市中心／縮放重建地圖 |

## 成果總覽

- **底圖**：`pmtiles extract` 自 Protomaps 20261206 每日建置裁切新北框（121.25,24.64,122.04,25.33，z15），產出 56,228,313 bytes、`pmtiles verify` 通過；組裝時切 4 片（每片 14,057,078–14,057,079 bytes，皆 < 26,214,400 上限），重組 SHA-256 驗證通過。
- **行政區與均價**：7441 區界切出 29 區；18703 `f_lvr_land_a.csv` 8 季以臺北同一算法彙總（近 4 季有效住宅 17,623 筆、去年同期 17,317 筆）。
- **門牌搜尋**：原始 1,995,591 列 → 不重複門牌 477,439 筆、2,943 條路街段、64 分檔（最大分檔 502,094 bytes）；抽查點新北市政府（板橋區中山路一段 161 號）落點 121.465654, 25.012154。
- **POI**（詳見下表）。
- **逐棟成交（local-only）**：近 4 季住宅 17,623 筆、可解析 17,620 筆、命中 17,547 筆（命中率 99.59% ≥ 95%，非降級精度）、13,980 棟、單棟最多 55 筆。
- **生活機能評分**：沿用臺北定稿公式與校正門檻；13,980 棟全數評分，29 區平均分輸出公開 `district-score.geojson` 並併入 `district-price.geojson`。淹水扣分因原始檔未取得未計入（manifest 已註明）。坪林、石門、平溪、雙溪 4 區近 4 季無命中建物，`scoreTotal` 為 null（樣本數 0），不以 0 分呈現。
- **淹水**：圖層 `unavailable`，原因碼 `ntpc-flood-shp-not-downloaded`；水利署 25766 第三代情境（6h 50–500mm／12h 100–550mm／24h 150–600mm，常用 24h 350／450／600mm）與圖例文字（0.3m 起級距）已寫入 manifest coverage，待 SHP 到位再接。未以任何其他資料冒充。
- **斷層／液化**：沿用 GSMMA WMS 代理，三圖層名稱與參數未改；新北覆蓋已於盤點階段實測（斷層有圖面、液化約 77.4%、敏感區 0% 與臺北同為未公告山腳斷層，manifest 標 `degraded` 並註明）。

## POI 圖層狀態

| 圖層 | 來源 | 原始筆數 | 收錄 | 狀態 |
| --- | --- | --- | --- | --- |
| 捷運出入口 | 128428 全路網 CSV 依新北多邊形裁切 | 390 | 110（無障礙 57） | 完成（與盤點數字一致；淡海／安坑輕軌無官方開放資料，未納入） |
| YouBike | 新北官方站點 JSON | 1,633 | 1,632 | 完成（1 站經多邊形判定不在新北範圍內） |
| 公車站牌 | 新北底圖 OSM 抽取 | 14,677 | 5,835（去重後） | 完成（比照臺北 OSM 作法，未用盤點時判定不可靠的官方 API 子集） |
| 醫療 | OSM | 1,349 | 555（醫院 43、診所 512） | 完成 |
| 商店／市場 | OSM | 7,013 | 2,952 | 完成 |
| 公園 | 新北公園基本資料＋門牌地理編碼 | 1,047 | 256 | **部分缺口**：原始資料僅 316 筆含門牌號，其餘 519 筆為路段型、212 筆為路口型地址，無門牌可定位；含號者編碼成功率約 81% |
| 加油站／加氣站 | 中油 6065／16834＋OSM 補全 | 2,435 | 224 | 完成 |
| 嫌惡設施 | OSM | 545 | 286 | 完成 |

## 驗證證據

- `npm run typecheck` ✓；`npm test` 189/189 ✓（含新增 `tests/multi-city-worker.test.ts` 5 項；另修正 `tests/ci-workflow.test.ts` 兩項過時斷言——CI 已於 2026-12-08 移除 Actions 部署骨架，測試改為斷言「不部署、不持有憑證」）。
- 臺北回歸（spec 1.2）：以參數化後管線重跑臺北，`taipei-districts.geojson`、獨立階段 `district-price.geojson`、門牌 `roads.json` 與 64 分檔與改版前 cache 預覽 **SHA-256 逐檔一致**；重組裝後統計亦與改版前紀錄一致（6,724 棟、命中率 99.93%、大安區 89.3／士林區 65.4、捷運出口 280）。
- 新北均價獨立重算（Python，獨立實作同一口徑）：板橋區 n=2,143、57.48 萬／坪；淡水區 n=2,015、32.15 萬／坪；烏來區 n=1、19.76 萬／坪——三區筆數與均價與產出逐位一致。
- 門牌抽樣（spec 2.2）：隨機抽 10 筆原始門牌，獨立 TWD97 逆轉換比對分檔座標誤差 0.00 m，且 10/10 落入正確行政區多邊形。
- 閘門：新北公開複本（不含 local-only、price-points 圖層比照公開組裝慣例標 unavailable）通過 `public-output-gate` 預設規則：82 檔、97,311,161 bytes、零違規。新北本機全量 139,177,397 bytes 僅觸發單一違規 `oversized-package-rejected`（預設 100MB 上限）；以程式化呼叫放寬上限至 200MB 後其餘規則全數通過、零違規。**後續事項**：新北 release 體積（底圖 56MB＋搜尋 17MB＋local-only 41.9MB）已逼近／超過原以臺北設計的 100MB 單一目錄上限，公開部署前需依 spec 重新核定每城市額度（本期未改閘門預設值）。
- `check:assets`（整個 dist）✓：211 檔、最大檔 14,057,079 bytes。
- `npm run build` ✓（注意：`vite build` 會清空 `dist/`，本次曾因此清掉 `dist/data`，已重新組裝臺北與新北兩份 release 並重跑閘門確認；後續驗收請依 README 指引用 `vite build --outDir <暫存資料夾>`）。
- Worker 多城市冒煙（以實際 dist 資產注入假 ASSETS 實測）：`/api/layers` 預設回臺北、`?city=newtaipei` 回新北 manifest（淹水 unavailable）、未知城市 503、新北與臺北邏輯 PMTiles Range 皆 206、未知 release 404。

## 已知缺口與後續

1. 淹水 SHP 未取得（水利署防災資訊網機器人防護）：需以瀏覽器人工下載新北 SHP 或改走 gic.wra.gov.tw，取得後另寫新北版情境轉換（不可沿用臺北 KML 轉換器與圖例）。
2. 公園地理編碼率 24.4%（256/1,047）：資料本身多為路口／路段型地址；若要提高覆蓋，需引入路口交點定位或人工校正，非本期範圍。
3. 淡海／安坑輕軌出入口無官方開放資料集，列為預計加入候選。
4. 新北 release 總量 139MB（本機版）超過閘門預設 100MB：公開組裝流程（staging publish）與額度需另案處理；本期未部署、未改 CI／Cloudflare 設定。
5. spec 1.3 的 `planned` 顯示：manifest schema 無 `planned` 狀態，本期以既有 `unavailable`＋reason 呈現「預計加入」（淹水圖層標題與原因已明示），未新增專屬 UI 測試；前端城市切換器為最小實作（頂欄兩顆按鈕），臺北預設路徑與既有測試未受影響。

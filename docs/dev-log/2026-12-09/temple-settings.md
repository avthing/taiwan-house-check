# 寺廟／宮廟納入嫌惡設施（計分可由使用者設定）＋設定頁

日期：2026-12-09。設計經 Barry 於 2026-12-09 17:36 拍板，本次照設計版實作，不更動決策。

## 資料擷取與篩選規則

- 來源：Geofabrik 全臺 OSM PBF 離線擷取（`data/raw/osm/taiwan-latest.osm.pbf`，2026-12-09 下載版），比照高壓電塔的離線作法；工具為 pyosmium，掃描全島 `amenity=place_of_worship` 共 14,730 個物件（node 6,210／way 8,417／relation 103）。
- 納入：religion 標籤屬 taoist、buddhist、chinese_folk、folk、yiguandao、confucian、taiwanese_folk 變體、i_kuan_tao、ancestor、animist 及中日文值（道教／佛教／佛道教等）；religion 未標或無法辨識者，以名稱正規表示式 `[宮廟寺庵壇觀祠]` 判定。
- 排除：religion 屬 christian、muslim、jewish、hindu、sikh、bahai、shinto、scientologist 及天主教／基督教等值者明確排除（教會、清真寺不入庫）。
- 結果：符合者 11,138 筆，同名＋約 50m 網格去重（優先序 way > relation > node；relation 以成員 way 質心定位，103 筆中 78 筆納入）後 11,077 筆。
- 品質查核（程式化全量檢查＋抽樣）：
  - 入庫集合中「被排除宗教」筆數 = 0；名稱含教會／清真寺字樣者 = 0（表面命中皆為佛教會、道教會、佛教堂、媽祖「聖母」廟等正當寺廟）。
  - 知名寺廟查核全數命中：行天宮、大甲鎮瀾宮、北港朝天宮、松山慈祐宮、關渡宮、竹山紫南宮等。
  - 隨機抽 10 筆人工核對，名稱與宗教標籤判定全數正確。
  - 477 筆無名稱（僅宗教標籤判定），建置時以子類別名稱代稱顯示。
- 各市以行政區多邊形裁切＋既有 60m 同子類別去重管線（`build-poi-layers` 的 supplement 合併）入庫，與 basemap 既有設施互斥去重。九市入庫筆數：

| 城市 | 寺廟入庫 | 嫌惡設施總數（入庫後） |
| --- | ---: | ---: |
| 臺北 | 743 | 1,353 |
| 新北 | 1,149 | 3,902 |
| 桃園 | 930 | 2,880 |
| 臺中 | 762 | 2,855 |
| 臺南 | 1,146 | 3,713 |
| 高雄 | 612 | 2,371 |
| 新竹市 | 321 | 458 |
| 新竹縣 | 699 | 1,842 |
| 基隆 | 158 | 606 |
| 合計 | 6,520 | — |

（非寺廟部分與上一版完全一致，已抽驗高雄：舊版 1,759 筆 = 新版 2,371 − 612。）

## 呈現

- 寺廟永遠顯示於地圖（不因設定增減），新增專屬 pictogram（`poiIconSprites.ts` 的 `temple`：雙層燕尾脊屋頂＋雙柱，玫瑰深紅 hexagon 徽章），POI 子類別總數 24 → 25。
- 圖例新增「寺廟／宮廟（計分由設定決定）」，嫌惡圖層說明註明寺廟一律顯示、是否計分由設定頁決定。

## 計分：三組與雙分數預算

- `src/livabilityScore.ts`：寺廟獨立成一組（量測欄位 `measurements.nimby.templeDistanceM`，比照 standardDistanceM／towerDistanceM），級距同電塔輕級距 ≤100m −8／≤300m −4／≤500m −1；三組（標準／電塔／寺廟）合計上限仍為 −15（`nimbyGroupedDeductionWithTemple`）。
- 量測端 `src/locationMeasure.ts`：寺廟以獨立 PoiGrid 量測，不進標準組；整體最近設施取三組最小值。
- 雙分數預算：建置端 `buildLivabilityScore` 同時輸出 `score`（未計寺廟）與 `scoreWithTemple`（計入寺廟）；行政區彙總同步輸出 `scoreTotalWithTemple` 與 `nimbyDeductionWithTemple`（district-score 與 district-price 皆然）。前端切換只換顯示欄位，不重算。
- 前端 `applyTempleNimbyPreference(score, on)`：開啟時以 includeTemple 重組該棟評分物件（總分、nimby 單項、detail 文字與 deduction 回填同步）；舊版量測無 templeDistanceM 時原樣回傳，不假裝有資料。
- 公開輸出閘門白名單新增 `scoreTotalWithTemple`、`nimbyDeductionWithTemple` 兩欄位（區級彙總、無逐棟資訊）。

## 設定頁

- 頁首齒輪按鈕開啟設定 modal（Esc／點背景關閉），第一區塊「評分偏好」，開關「將寺廟／宮廟列入嫌惡設施計分」，預設 OFF；v1 僅此一項。
- 切換即時生效：逐棟分數與 tooltip、建物明細面板、行政區平均分與標記著色同步切換（`TaipeiMap` 的 effectiveDistrictCards 與各評分顯示路徑皆讀同一偏好狀態）。
- 偏好存 localStorage，key 為 `taiwan-house-check.includeTempleNimby`（`src/scoringPreferences.ts`），重新進站沿用。

## 驗收結果

- 測試：`npx tsc --noEmit` 通過；`npx vitest run` 283 passed／5 skipped（新增 14 項：寺廟級距邊界、三組合計上限 −15、雙分數一致性含建置端端到端 temp 目錄產出、量測分組、設定面板切換、評分面板雙分數切換、localStorage 持久化）。
- 預設分數回歸：以組裝前現行公開包為基準，8 市各抽 20 棟（共 160 棟）比對總分與六個單項分數，差異 0；九市建物總數與上一版一致（基隆無逐棟，僅圖層資料，無分數欄位）。
- 開啟計分後受影響棟數（scoreWithTemple ≠ score）：臺北 5,959／6,724、新北 9,933／13,980、桃園 6,014／8,434、臺中 4,146／5,763、臺南 2,742／4,027、高雄 3,499／7,209、新竹市 1,067／1,178、新竹縣 1,399／1,578，合計 34,759／47,893（72.6%）。
- 區平均下降最大前五區：高雄永安區 10.0 → 4.0（−6.0）、高雄旗津區 27.4 → 22.1（−5.3）、臺北大同區 84.4 → 79.4（−5.0）、高雄鹽埕區 60.5 → 55.5（−5.0）、臺北萬華區 73.7 → 68.9（−4.8）。
- public-output-gate 九市逐一通過（ok=true、violations=0）；九市組裝內建閘門亦全數通過。
- 本機驗證：`npm run build:frontend` 成功，vite preview 首頁與主 bundle 皆 HTTP 200；產出 bundle 內含設定標籤、localStorage key 與 scoreWithTemple 邏輯（字串查核）；切換與持久化行為由 jsdom 單元測試以程式化方式驗證（面板總分於兩組分數間正確切換、save/load 往返一致）。
- release.json：九市 publicBundle.sha256／bytes 全數更新（url 未動）；publicBundleMaxBytes 依實測總量 ×1.2 規則更新新北、桃園、臺中、臺南、高雄五市（皆為調升），臺北與新竹市、新竹縣、基隆現行額度已高於新總量 ×1.2，未動。註：臺北舊 sha256／bytes 在本次更新前即與實際 Release 資產不一致（release.json 落後），本次一併校正為新包值。

## 已知限制

- OSM 覆蓋不完整：寺廟收錄以 OSM 社群標記者為限，未標記者（尤其小型宮廟、神壇、土地公廟）可能缺漏；比照既有 usageNotice 的資料完整性揭露，使用者介面已註明資料來源與侷限。
- 篩選以 religion 標籤與名稱關鍵字判定，極少數跨宗教或改名設施可能誤判；477 筆無名稱者以子類別代稱顯示。
- relation 型寺廟以成員 way 質心定位，位置精度約為建物範圍中心，非出入口。
- 基隆無逐棟建物資料，僅提供寺廟圖層，不產生分數欄位（與既有狀態一致）。

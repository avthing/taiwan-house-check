## Why

目前「嫌惡設施」圖層僅收錄加油站／加氣站、變電所、殯儀館與公墓（OSM）及焚化／廢棄物場（OSM），與實際看房時常見的鄰避疑慮清單仍有明顯缺口。使用者盤點 16 類高關注項目（污染與安全疑慮：垃圾場、焚化爐、污水處理廠、工業區、加油站、瓦斯槽、高壓電塔、變電所、基地台、機場；心理與治安／噪音疑慮：殯儀館、墓園、靈骨塔、宮廟、特種行業、監獄），需要依臺灣真實公開資料的可用性與法規邊界，系統性規劃補齊範圍與排除原則。

## What Changes

- 補齊可從政府開放資料（OGDL）或 OpenStreetMap（ODbL）合法且具可信座標取得之嫌惡設施類別：
  - **第一批（官方清冊＋OSM 補強，高可信度）**：焚化廠與垃圾掩埋場（環境部清冊補齊 OSM）、污水處理廠／水資源回收中心、靈骨塔／納骨塔（內政部殯葬資訊／縣市民政局）、機場（民航局＋OSM，並預留航空噪音防制區）、監獄／看守所（法務部矯正署清冊＋OSM）。
  - **第二批（OSM 為主或具密度爭議，預設獨立子開關）**：高壓電塔與高壓輸電線（OSM `power=tower` / `power=line`）、大型儲氣槽／瓦斯分裝場（經濟部能源署＋OSM `man_made=storage_tank`，明確標示不含民營瓦斯行）、登記立案宮廟（內政部／縣市民政局寺廟清冊＋OSM `place_of_worship`，明確標示不含未立案私壇且預設不自動扣分或獨立權重）。
  - **跨 change 連動**：工業區交由獨立 Spectra `land-use-zoning`（土地使用分區多邊形）呈現，不以單點硬塞。
- 明定受法規、資安或名譽風險限制而**不納入**之項目（行動通信基地台、特種行業／八大行業），於圖層說明與文件清楚揭露原因。
- 評估新增嫌惡子類別對環境參考分數扣分規則的影響（分級扣分 vs 僅視覺顯示不扣分）。

## Non-Goals

- 不爬蟲抓取 NCC 非開放基地台查詢網或私自蒐集無授權清單。
- 不以商業登記營業項目代碼推論或貼標籤「特種行業／八大行業」（避免誤傷合法 KTV／餐飲與產生名譽法律風險）。
- 不在本 change 內實作都市計畫土地使用分區多邊形（另立於 `land-use-zoning`）。

## Capabilities

### New Capabilities

- `nimby-official-enrichment`: 整合環境部、內政部殯葬、法務部矯正署、水利／國土署污水廠等官方公開清冊，補強既有 OSM 點位缺漏。
- `nimby-subcategory-controls`: 依嫌惡性質細分圖層／子類別（如能源電力、廢棄物與污水、殯葬、宮廟、機場與矯正機關），讓使用者依個人在意程度獨立開關。

### Modified Capabilities

- `livability-categories-score`: 檢討新增嫌惡類別是否納入 500m 扣分集合，或拆分為「高共識扣分項」與「個人偏好僅顯示項（如宮廟）」。

## Impact

- 管線：`scripts/build-poi-layers.ts`、`scripts/assemble-release-assets.ts`、`scripts/build-livability-scores.ts`、`scripts/public-output-gate.ts`（確認新檔案白名單與城市額度）。
- 前端：`src/layerTypes.ts`（圖例與符號形狀）、`src/TaipeiMap.tsx`（圖層與圖示渲染）、`src/livabilityScore.ts`（給分標準說明同步更新）。
- 文件：`README.md` 與各城市 `manifest.json` 來源授權清單。

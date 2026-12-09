# 2026-12-09 八市淹水潛勢圖層建置（feat/flood-layers）

## 緣起

八市淹水潛勢原列為缺口（manifest reason code `<city>-flood-shp-not-downloaded`）。2026-12-09 自水利署防災資訊網靜態直連取得八市第三代 SHP 全數成功（查證總表見 `data-incoming/research/central-mirror-check.md`），缺口解除，本次完成圖層建置、評分連動與八市公開包重組。臺北為不同資料集（北市府 121550 KML），不動。

## 情境決策（待 Barry 追認）

規格文件無既定決策：新北 PARITY-REPORT 曾建議「比照臺北三情境版式、以 24h 為主軸，常用發行情境 24h 350／450／600mm」，但實際 SHP 檔的 24h 系列為 **200／350／500／650mm**（無 450／600）。採行：

1. **呈現與計分皆採 24h 系列四情境全數收錄**（24h200／350／500／650）。同為官方發行情境，任意刪減最輕或最重者皆屬人為缺口；6h／12h 系列不收錄，避免不同時距情境被誤讀為可互比（risk-layers spec：不同雨量尺度不可互代），原始檔保留於 data-incoming，manifest coverage 已註明排除。
2. **深度級距自 0.3 m 起**（0.3-0.5／0.5-1／1-2／2-3／>3）：官方淹水潛勢圖圖例即自 0.3 m 起標示；SHP 的 0–0.3 m 級距是涵蓋整個模式流域的淺淹殘餘面（臺南 24h200 達 1,858 km²、桃園 850 km²、基隆 130 km²／全市 132 km²），不具建物層級鑑別力，納入將使盆地建物被全面扣分。0–0.3 m 面積於組裝統計另行揭露（見各市組裝 log 與 UPDATE5-REPORT），manifest coverage.excludedCategories 已註明理由。
3. **計分映射**：基礎扣分沿用臺北梯度並延伸一級——24h200 → 8、24h350 → 12、24h500 → 16、24h650 → 20；深度加成沿用既有表（≥30cm +1／≥50 +2／≥100 +3／≥200 +4），只取最嚴峻命中情境、不累加，總扣分上限 −20（既有 `floodDeduction` cap）。理由：與臺北「最嚴峻情境」口徑一致，24h650 為官方最嚴峻情境，觸及自然災害扣分上限屬設計內行為。

## 處理管線（scripts/convert-flood-shp.ts，新檔）

各市 zip 格式差異極大，轉換器逐一因應（皆以實檔驗證）：

- **檔名慣例不一**：`24h200r`（新北／高雄／基隆）、`24Hr200r`（臺中）、`24h200`（臺南）、`24hr200mm`（新竹市／縣）、`ty_24h_200mm`（桃園）→ 以正規化鍵（時距＋雨量）比對。
- **ShapeType 不一**：臺中 24h200／350／500 為 PolygonZ（15），其餘為 Polygon（5）→ 兩者皆支援（Z／M 區段依記錄長度略過）。轉換器另設防呆：有記錄卻轉出 0 多邊形直接報錯（此防呆即攔下臺中首跑的靜默空圖層）。
- **深度級距欄位不一**：`type` 欄位（多數市）、值格式 `0.3m~0.5m`（新竹，欄位名為 Big5 中文）、桃園無 type 欄位以 GRIDCODE 1–6 對照（其 note 欄位文字佐證順序）、臺中 24h650 淺淹級距寫作 `<0.3` → 判定順序：type 欄位 → 任一欄位值格式 → GRIDCODE；級距字串僅做字面正規化（去 m、~ 換 -），數值界限全依原始分級。
- **環方向混雜**：同記錄內 CW／CCW 環混雜（基隆實測），以方向判內外會誤組 → 改以「涵蓋深度」組裝（偶數深度為外環、奇數為洞環，洞環歸入涵蓋它的最小外環），再正規化為 GeoJSON 右手定則。
- 座標 EPSG:3826 → WGS84 沿用專案 `twd97Tm2ToWgs84`，精度小數 6 位（比照臺北 KML 轉換器）。產出欄位比照臺北 flood GeoJSON 契約：scenario／depthLevel／minDepthCm／polygonCount，另 rainfallUnit 為 `'mm'`（臺北為 `'mm/h'`，兩者不混用）。
- 面積交叉驗證：新竹市 24h350 轉換面積 4.381 km² vs DBF 內建面積欄位合計 4.390 km²（差 0.2%）；基隆 24h200 轉出圖形與水利署官方預覽圖比對一致（≥0.3 m 僅港區與河口斑點）。

## 評分連動

- `src/livabilityScore.ts`：`FLOOD_SCENARIO_BASE_DEDUCTION` 新增四個 24h 鍵（加註來源）；新增 `floodScenarioDisplayLabel`（24h 情境顯示「24 小時累積雨量 N mm 情境」，臺北維持「Nmm/h 情境」）；`LIVABILITY_SCORING_RULES` 自然災害條目改寫（刪除「新北市淹水檔尚未取得暫不計分」，載明兩套情境定義與扣分梯度）。
- `scripts/build-livability-scores.ts`：`generateLivabilityScores`／`loadLivabilityContext` 新增 `floodScenarios` 與 `hazardUpdatedAt` 選項（預設行為不變，臺北路徑零影響）。
- `scripts/assemble-release-assets.ts`：新北與 generic 七市在 POI 後、評分前插入第三代轉換步驟；zip 缺檔時自動維持 unavailable（不假裝已取得）；manifest 淹水條目改 available（usageNotice 沿用既備文字、scenarios 附四情境、coverage 依實檔級距與面積填寫）。
- 三市重算（淹水命中棟數／總分變動棟數／區平均最大降幅）：新北 2,031／13,980 棟（14.5%）、八里區 −6.3；桃園 924／8,434 棟（11.0%）、蘆竹區 −3.8；臺南 407／4,027 棟（10.1%）、七股區 −8.8。單棟最大降幅 −20（三市皆有觸及上限者）。桃園 3 棟、臺南 12 棟命中但總分不變（原分已在下限夾限）。

## 驗證

- typecheck 通過；npm test 236/236（基線 227，新增 9：flood-shp 轉換器 7、第三代扣分與標籤 2）。
- 八市公開組裝全數完成、公開閘門違規 0；release.json 八市 bytes／sha256／publicBundleMaxBytes（實測總量 ×1.2）已更新，臺北條目未動、臺北包 sha256 不變（7e11faef…）。
- Worker 冒煙（一次性 vitest 掛真實 staging 資料，驗畢刪除）：九市 manifest 淹水條目皆 available、八市 scenarios 為 24h 四情境、八市 flood-24h350.geojson 可服務且內容有效、基隆 PMTiles Range 回 206、未知城市回 503，共 12/12 通過。
- 新北回歸：新舊包逐檔比對，新增僅 4 個 flood 檔；異動僅 manifest.json、district-score.geojson、district-price.geojson（分數欄位，價格與幾何逐值相同）與 22 區 price-points（livability 欄位）；其餘檔案 sha256 逐一相同。

## 未合併與注意事項

- 本分支在隔離 clone（thc-flood）開發，主 repo 未動；與地址評分功能（主 repo 開發中）共用 `src/livabilityScore.ts`，本分支異動皆為新增鍵與新函式，合併應無衝突。
- 預覽站 taiwan-house-check-preview 已被地址評分分支更新（其 JS 含地址評分 UI），本分支未部署預覽，避免覆蓋對方成果；待兩線合併後再一併更新預覽。
- 上線順序：先將八市新包上傳 GitHub Release（tag data-<releaseId>）換掉舊資產，再把本分支合入 main push（順序同前幾次交付）。

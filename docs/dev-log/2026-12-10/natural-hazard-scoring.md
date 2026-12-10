# 四種自然災害進逐棟評分（feat/natural-hazard-scoring）開發紀錄

日期：2026-12-10。分支 `feat/natural-hazard-scoring`，自 `origin/main` 開出；2026-12-10 約 14:21 PR #12 merge 後，已 rebase 到 `a3f98da`（9 筆提交全數重播、無衝突）。
功能：淹水之外，活動斷層、土壤液化、土石流潛勢溪流、山崩與地滑地質敏感區四種災害補資料進逐棟評分；土石流／敏感區補顯示圖層；條件找房加災害排除與結果明細。

## 決策摘要（Barry 2026-12-10 拍板，照做）

- Q1 範圍：一次做到位，四種災害都補資料進評分（淹水已在評分中）。
- Q2 上限：淹水＋四種災害**共用上限 −20**（合計最多扣 20 分）。
- Q3 級距（分級扣分，數字已追認）：
  - 活動斷層：距斷層線 ≤100m −8／≤300m −4／≤500m −1（不分第一／二類加權，只看距離）
  - 土壤液化：高潛勢 −8／中潛勢 −4／低潛勢 −1（點在面內判斷）
  - 土石流：落在影響範圍面內，Risk 高 −8／中 −4／低 −1（面外不計分）
  - 山崩與地滑地質敏感區：區內 −6／區外 0
  - 淹水：維持現有 −8／−12／−16／−20
- 覆蓋缺口誠實標示：無資料處標「無資料」、不扣分，不可補零假裝量過；土石流無溪流行政區、敏感區範圍外屬「無此風險」，正常 0 分。
- 圖層：斷層、液化已有 WMS 圖層（維持顯示）；土石流、地質敏感區用拉到的資料補上顯示圖層。
- 條件找房災害呈現（2026-12-10 Barry 拍板，原 brief 寫另案處理，現納入本分支）：
  - 表單加「排除災害高風險區」勾選：勾選時排除天災合計扣分達 −8 以上的建物（絕對值 ≥8，如 −8、−12、−20 排除；−4、−1 保留）。
  - 找房結果每處顯示災害扣分明細（選取理由附加，如 `災害扣 16 分（斷層 −8、液化高潛勢 −8）`；液化「無資料」者照實標示，不隱瞞）。
  - 放寬順序（新）：**1. 取消災害排除 → 2. 設施距離 ×2 → 3. 交通距離 ×2 → 4. 預算 ×1.2 → 5. 取消嫌惡排除 → 6. 取消設施勾選**（災害排除最先放掉）。

## 資料來源與版本（四類皆 OGDL 第 1 版，免費免申請免金鑰；硬性義務為顯名聲明）

| 災害 | 來源 | 版本／年度 | 取得方式與狀態 |
|---|---|---|---|
| 活動斷層 | 地質雲 GeoJSON API `geologycloud.tw/api/v1/zh-tw/ActiveFault?all=true` | 2021 年版，36 條、134 段 LineString | 已下載 `fault-2021.geojson`（234,924 bytes） |
| 土壤液化 | ArcGIS 服務 `gis.liquid.net.tw/arcgis/rest/services/P04032/Soil_cgs_2026/MapServer`（第 3 版） | 2026-09-24 公開；臺北／新北／桃園／新竹縣市／宜蘭更新，其餘縣市沿用 2021 年第 2 版圖元 | 已下載 `liquefaction-2026.geojson`（489 features、6.97MB；TYPE HIGH／MED／LOW／NOT＋Yr 2021／2026／null） |
| 土石流 | data.moa.gov.tw J25（影響範圍面）、J23（溪流線） | 114 年度 1,745 條；115 年度 J73（1,753 條）已上架但沙箱抓不到 | **未取得向量檔**（見已知限制）；轉換腳本接受人工放置的 SHP（`data-incoming/hazards/debris-flow/`） |
| 地質敏感區 | data.gov.tw 27744（山崩與地滑類） | 110.7 修正公告；TWD97 | 已下載 8 檔（臺北、新北、基隆、桃園、新竹縣市、臺中、臺南、高雄），轉換後共 55,754 筆 |

上線標示各圖資年度（斷層 2021、液化 110.12 更新、土石流 114 年度、敏感區 110.7 修正公告）；介面標示圖資為 1:25,000 初級精度、非個案鑑定。

## 更正：液化「桃園、基隆無圖資」是錯的

查核報告原稱桃園、基隆無液化圖資，實測為誤判。data.gov.tw 28708 CSV 明列九市皆有；打通的 ArcGIS 第 3 版圖層九市覆蓋已用 8 個樣本點驗證（台北 LOW 2026、板橋 MED 2026、桃園 NOT、新竹市 NOT、台中 LOW 2021、台南 MED 2021、高雄 HIGH 2021、基隆 LOW 2021）。本分支不做「桃園、基隆液化無資料」的特殊處理；落在所有圖元外才是無資料。注意：地質雲 v1 液化 API 已退役（全數 404）、liquid.net.tw 下載頁 404、新查詢系統只有圖片下載，無向量下載；ArcGIS 服務是目前唯一打通的向量管道。

## 實作（9 筆提交，各自可回退）

1. `4049075` 評分公式（`src/livabilityScore.ts`）：`faultDeduction`／`liquefactionDeduction`／`debrisFlowDeduction`／`sensitiveLandslideDeduction`、`hazardDeductionParts`、`totalHazardDeduction`（五項相加後 min(20)，回傳正值 0–20）、`buildHazardDetail`（每種災害一條，寫明扣幾分與距離／等級，無資料誠實標示）、`formatHazardSummary`（找房理由精簡版，封頂時加「已達上限」）；`buildLivabilityScore` 改用 `totalHazardDeduction`；`LIVABILITY_SCORING_RULES` 災害規則更新。
2. `366e197` 量測（`src/locationMeasure.ts`）：`SegmentGrid`（點到斷層線最近距離，0.05° 粗格環狀擴張）、`PolygonValueIndex`（點在面內判斷，bbox 預檢＋射線法，重疊圖元取最嚴重）、`worstHazardLevel`；`measure()` 產出 `faultDistanceM`（有圖資時恆為數字、無圖資為 null）、`liquefactionLevel`／`liquefactionScored`（NOT 圖元＝無潛勢、已量測 0 分；落在所有圖元外＝無資料）、`debrisFlowRisk`／`debrisFlowScored`、`sensitiveLandslide`／`sensitiveScored`、`floodScored`。
3. `cbd15cc` 轉換腳本（`scripts/convert-hazard-layers.ts`，新建）：自帶 Big5 感知 DBF 讀取（UTF-8 先試，含 U+FFFD 時改 `TextDecoder('big5')`）；TWD97 平面 Douglas-Peucker 簡化（預設容差 10m）；敏感區全記錄併為一個 MultiPolygon feature；土石流依 Risk 分組為 high／medium／low 三個 feature（接受 Risk 或 Potential 欄位，正規化高／中／低含「高」／HIGH 等，未知值直接拋錯；`clipBbox` 逐筆過濾——分組後圖元為全國檔，bbox 過濾須在分組前逐筆做）；斷層／液化 GeoJSON 直通（座標 6 位小數、未知 TYPE 拋錯）；`filterGeoJsonByBbox`（圖元 bbox 相交即保留）。
4. `6373ed4` Release 組裝（`scripts/assemble-release-assets.ts`＋`worker/manifest.ts`＋`scripts/build-livability-scores.ts`）：`stageHazardLayers`（原始檔放 `data-incoming/hazards/`：斷層／液化按城市 bbox 裁切、敏感區 SHP 轉換、土石流 SHP 轉換時逐筆 bbox 過濾；缺來源時該檔缺席、manifest 標 unavailable＋reason code，絕不假裝取得；`findFirstShp` 遞迴至多 3 層）；`buildHazardStaticLayerEntry`（土石流／敏感區靜態圖層 available／unavailable 兩態共用）；`active-fault`／`soil-liquefaction` 加 `scoringDataUrl`（manifest schema 新增該欄位，worker 驗證須為同 release 版本化路徑）；新增 `debris-flow`（「土石流潛勢溪流影響範圍」）與 `landslide-sensitive-zone`（「山崩與地滑地質敏感區」）靜態圖層（group `geology`、dataUrl 指向分級檔）；`generateLivabilityScores` 以 `loadHazardGeoJson` 讀 releaseDataDir 根目錄四檔（缺檔視為未提供）；district-score usageNotice 補災害計分說明，並移除已過時的「土壤液化逐棟判定（WMS 圖磚資料未納入逐棟計分）」排除項（改按實際取得狀態列出）；新北 district-score 淹水文字亦修正為依 `floodSummaries` 條件呈現。
5. `aec8dc8` 前端即時評分（`src/locationScore.ts`＋`src/TaipeiMap.tsx:1621`）：`collectLocationMeasureInput` 依 `scoringDataUrl`（斷層、液化）與 `dataUrl`（土石流、敏感區）抓分級 GeoJSON 餵給量測器（抓取失敗／缺檔／格式不符以未提供處理；WMS 圖層無 scoringDataUrl 時不取 dataUrl 當計分檔）；`hazardAvailable`（五種災害任一可用即 true）；`markUnavailableFactors` 重寫——只有**完全沒有**災害資料時才把 hazard 面向標未計分，部分有資料時維持計分（detail 已區分「無資料」與「無風險」）。
6. `146962e` 圖層顯示（`src/overlayLayers.ts`＋`src/layerTypes.ts`）：通用靜態面圖層 sync `syncStaticPolygonLayer`（土石流依 `risk` 以 match 著色：高 `#c62828`／中 `#ef6c00`／低 `#fdd835`，線色對應深色版；敏感區單一填色 `#7b1fa2`、線 `#4a148c`；fill-opacity 取圖層透明度、line-opacity 為 min(1, opacity+0.15)，與淹水層一致）；`OVERLAY_Z_ORDER` 加兩項（淹水之後、區界之前）；dispatch 補 `debris-flow`／`landslide-sensitive-zone`（serviceType static 且有 dataUrl 時）分支；圖例／顯示名稱／面板分類（`resolvePanelGroup` id 備援加 `debris`／`landslide` → hazard）。
7. `24dc37f` 檢視面板（`src/LivabilityScorePanel.tsx`）：移除硬編碼「土壤液化為圖磚資料，無法逐棟計算，未納入計分。」（改由 hazard item 的 `detail` 逐項呈現）；說明文字改為五種自然災害並標示 1:25,000 初級精度、非個案鑑定。
8. `039cb4c` 條件找房（`src/conditionFinder.ts`＋`src/ConditionFinderPanel.tsx`）：`FinderCriteria` 加 `excludeHazard`（預設 false）；`FinderBuilding` 加 optional `hazardDeduction`（0–20 正值，與 nimbyDeduction 同口徑）／`hazardSummary`；`projectFinderBuilding` 由量測分項以 `totalHazardDeduction`／`formatHazardSummary` 重算；`matchesFinderCriteria` 加 `excludeHazard && hazardDeduction >= 8` 排除（undefined 視為 0，舊資料相容）；`relaxFinderCriteria` 把取消災害排除插到第一階；`buildFinderReason` 附加 `hazardSummary`；表單在嫌惡排除區旁加勾選「排除災害高風險區（天災合計扣 8 分以上）」。
9. `7ee76e2` Playwright 冒煙（`e2e/hazard-scoring.spec.ts`，新建）：檢視面板災害明細（儲存分數路徑）、位置評分即時重算（scoringDataUrl／dataUrl 路徑）、土石流／敏感區圖層開關；皆以 page.route 餵合成資料，不依賴 wrangler dev。

## 設計判斷（Muse 的判斷，非 Barry 的決定）

- **高雄敏感區 SHP 的 `.prj` 不可信**：誤標為 `PROJCS["_MI_0",GEOGCS["GCS_WGS_1984"...`（MapInfo 匯出殘留），但 SHP 表頭 bbox X 172,935–254,701、Y 2,503,625–2,596,524 明確為 TWD97 公尺值。已改以**座標量級驗證**取代 `.prj` 檢查：`assertTwd97MeterCoordinates` 要求 X 在 100,000–400,000、Y 在 2,300,000–2,950,000，否則拋錯；TWD67 與 TWD97 量級相同無法區分，須以資料集文件為準（27744、J25／J73 皆為 TWD97）。
- **土石流 clipBbox 逐筆過濾**：轉換器按 Risk 分組後圖元為全國檔，bbox 過濾若在分組後做會整組誤殺；改在分組前逐筆過濾，附 `clippedOutCount` 於 summary。
- **液化 NOT 圖元視為已量測**：落在 NOT（已分析、無潛勢）圖元內為 0 分、已量測；只有落在所有圖元外才是無資料。龍洞海域實測確認無資料路徑（`liquefactionScored=false`）。
- **斷層距離量測不分第一／二類**：只看最近距離，依 Barry 追認。
- **土石流 Risk 欄位實際值以下載到的 SHP 為準**：轉換器接受 Risk 或 Potential 欄位，正規化高／中／低（含「高」／HIGH 等）字樣，未知值直接拋錯（第一次實跑即會揭露）。備援（未經批准，僅記於此）：地質雲 API 有 DebrisFlowTrack／Fan／Deposition 資料集，但無 Risk 欄位，不能直接套用已拍板的分級。

## 本機驗證（2026-12-10，clone 內 `dist/data/`，由主 repo dist 複製，gitignored）

- **組裝實測（九市 staging）**：斷層 features 臺北 1／新北 1／桃園 8／臺中 38／臺南 30／高雄 35／新竹市 4／新竹縣 8／基隆 1；液化 features 臺北 8（1.17MB）／新北 50／桃園 13／臺中 20／臺南 57／高雄 124（2.14MB）／新竹市 13／新竹縣 15／基隆 44；敏感區筆數 臺北 1,274／新北 8,037／桃園 2,074／臺中 11,083／臺南 8,620／高雄 15,693（4.88MB）／新竹 6,231／基隆 742；土石流九市皆 false（無 SHP，預期）。
- **重算分數（四市有逐棟分檔）**：臺北 6,724 棟（含淹水）、新北 13,980、桃園 8,434、臺南 4,027，共 33,165 棟。臺中／高雄／新竹市／新竹縣／基隆五市主 repo dist 內無逐棟分檔，跳過重算、僅 staging。臺南為 bus-primary 城市、缺 `mrt-exits.geojson`，組裝流程本來就用 `tolerateMissingPoiLayers` 容忍（驅動腳本同款處理）。
- **扣分分布**：臺北有扣分 6,302 棟（93.7%）、封頂 20 分者 69 棟；新北有扣分 11,304 棟（80.9%）、封頂 0；桃園有扣分 353 棟（4.2%，多數落於液化 NOT 圖元內、已量測 0 分）；臺南有扣分 3,972 棟（98.6%，液化覆蓋廣）。液化「無資料」者在四市重算中皆為 0——市區建物多落於分析圖元內（含 NOT），海域／山區點才會觸發無資料（見定點抽查）。
- **定點抽查（量測器直測）**：新竹斷層線上 0m → 斷層 −8、總扣 8；東偏約 50m → 最近 20m（斷層線彎曲，最近點非取樣點正東方）、總扣 9；板橋車站液化高潛勢 → −8；臺南 HIGH 面重心液化高潛勢 → −8；烏來山區液化 NOT（已量測 0 分）、敏感區外 → 總扣 0；龍洞海域液化無資料（`liquefactionScored=false`，斷層圖資仍有數字 32,080m）。板橋車站為 HIGH、與研究報告樣本點 MED 2026 不同——同一行政區內不同位置等級不同，等級一律以來源資料為準。
- **一致性抽查**：四市每 37 棟抽 1 棟、共 893 棟，以 `loadLivabilityContext`＋`measureBuilding`＋`buildLivabilityScore` 重算，與寫入分檔的總分比對，**0 mismatch**（建置端與前端同一套量測邏輯）。
- **範例明細**（臺北北投公舘路）：「淹水扣 16 分（130mm/h 情境，0.15m_0.30m）；活動斷層：不扣分（最近斷層線約 2.5 公里，超過 500 公尺）；土壤液化扣 4 分（中潛勢）；土石流：資料未提供，未計分；地質敏感區：不在山崩與地滑敏感區內，不扣分；合計扣 20 分（淹水＋四種災害共用上限 20 分）」。

## 驗收數字（rebase 到 `a3f98da` 後重跑）

- `npm run typecheck` 通過。
- `npm test`：**464 通過／5 略過**（52 檔：51 通過、1 略過）。
- `npm run build:frontend` 通過（chunk size 警告為既有）。
- Playwright 全套：**16/16 通過**（含新增 hazard-scoring 3 項：檢視面板災害明細、位置評分即時重算、圖層開關）。注意兩點既有環境坑：(1) `e2e/screenshots/` 為 gitignored、新 clone 內不存在，visual-baseline 會因 `ENOENT: computed-style.json` 失敗，先 `mkdir -p e2e/screenshots`；(2) 條件找房「點地圖編號點」測試有時序 flaky（重試即過），在乾淨 base `a3f98da` 上同樣會偶發失敗，非本分支引入；另有一輪全套曾因 vite dev server 死亡而 14 敗（`ERR_CONNECTION_REFUSED 5173`），重起 server 後全過。

## 已知限制

- 土石流向量檔已取得（2026-12-10，見下方「土石流收尾」）：J73 115 年度 1,753 條為主、J25 114 年度為對照；Risk 實際四值含「持續觀察」，已歸入 low（Barry 已追認）。
- 土石流 115 年 SHP 已上架（J73，2026-01-13 上架；先前「未上架」的說法作廢）。
- 大規模崩塌 94 處 SHP 未查到；坡地災害潛勢分析圖僅 WMS、無向量。
- 液化 2021 年圖元沿用：ArcGIS 第 3 版中非更新縣市沿用 2021 年第 2 版圖元（Yr=2021 者 163 features）。
- 高雄敏感區 SHP 轉換時以 TWD97 平面 Douglas-Peucker 容差 10m 簡化（1:25,000 精度約 12.5m 內）。
- 主 repo dist 內臺中／高雄／新竹市／新竹縣／基隆五市無逐棟分檔，本機僅能驗四市重算；九市包重建換資產時須以完整組裝流程重跑。
- 環境問題（既有，非本分支引入）：plain `node scripts/assemble-release-assets.ts` 與 `node scripts/build-livability-scores.ts` 在 Node v24.22.1 下皆無法執行，報 `ERR_MODULE_NOT_FOUND`——`src/locationMeasure.ts` 以 extensionless import 引用，Node 型別剝離不解析無副檔名 import；主 repo 同樣失敗。因應做法：以 clone 內 `./node_modules/.bin/esbuild <driver>.ts --bundle --platform=node --format=esm --outfile=/tmp/<name>.mjs` 打包，再以 `node --input-type=module -e "await import('/tmp/<name>.mjs')"` 動態 import 執行（直接 `node /tmp/<name>.mjs` 會誤觸 assemble 腳本的 main guard，因打包後 `import.meta.url` 等於 argv[1]；`-e` 執行時 argv[1] 為空，guard 不觸發）。

## e2e 測試備註（給後續維護者）

- 逐棟標記只在 zoom ≥ 13（叢集）／≥ 14.5（圖示）出現，預設 12.5 看不到；點建物測試先 `setZoom(14)`（叢集模式，單棟以 unclustered 呈現），再等 `queryRenderedFeatures({ layers: ['overlay-price-points-unclustered'] })`。
- mock 的 district index 須給真實 bbox（`bbox: null` 時視口篩選不到任何區，分檔不會載入）。
- 評分模式由 district-score 圖層開關控制，預設關閉；點建物看分數測試須先在圖層面板勾選，顯示名為「評分模式（環境參考分數）」（`getLayerDisplayName` 特判，不吃 manifest title）。
- 儲存分數 mock 的 items 須含完整欄位（`scored: true`、`label` 等），缺 `scored` 會被 `computeLivabilityBreakdown` 當未計分、總分歸零。
- 取消勾選土石流／敏感區圖層是隱藏（`visibility: none`），圖層物件本身保留，斷言須用 `getLayoutProperty(..., 'visibility')` 而非 `getLayer` 為空。
- `getByLabel` 會同時命中 checkbox 與同名前綴的「說明」按鈕（aria-label `…說明`），圖層勾選須用 `getByRole('checkbox', { name })`。
- 圖層 id：土石流為 `overlay-debris-flow-fill`／`-line`，敏感區為 `overlay-landslide-sensitive-zone-fill`／`-line`（非 `overlay-debris-flow`）。

## 未做（收尾待辦，不在本分支）

- Release 九市包尚未重建換資產；CI 的 SHA 驗證預期會因資料未更新而需在資產更換後重跑，合併前須走「重建九市包→換九個 Release 資產→重跑 CI→合併」收尾流程。注意：臺中／高雄／新竹市／新竹縣四市 manifest 仍缺土石流／敏感區條目（完整組裝因門牌地址 CSV 缺失失敗），收尾重建時須在有門牌資料的環境重跑完整組裝、四市 manifest 才會一併產生。
- 雙模式 redesign 第二批（新手模式內容）等本 PR 開出後再做；第一批模式基礎建設已另開 clone `~/workspace/thc-redesign`（`feat/dual-mode-shell`）偷跑。

## 土石流收尾（2026-12-10，分支 feat/debris-flow-data；PR #14 已合併，舊分支不再推）

- SHP 來源：瀏覽器於 data.moa.gov.tw 下載成功（沙箱直連仍失敗：首輪 cloud 1 多次 ERR_TIMED_OUT；換 cloud 2 後下載成功）。J25／J73 為同一圖層「土石流潛勢溪流影響範圍圖」的兩個年度版本：J25＝114 年度 1,745 條（895KB，debris1745_20250114_twd97_UTF8）、J73＝115 年度 1,753 條（902KB，debris1753_20260126_twd97）。檔案放 `data-incoming/hazards/debris-flow/`：J73 六檔在根目錄（檔名加 `J73-` 前綴）、J25 在 `j25-114-reference/` 子目錄作對照。下載檔備份於 `~/workspace/browser_downloads/sess-3733202662/`。
- Risk 實際值（DBF 直讀）：J73 共 1,894 筆——高 504／中 537／低 607／持續觀察 246；J25 共 1,884 筆——高 484／中 545／低 619／持續觀察 236。SHP 皆 Polygon、TWD97。`convertDebrisFlowShpToGeoJson` 全臺轉換（clipBbox 全臺）：recordCount=1894、polygonCount=1921、sourceYear=115 年度；各級多邊形數 高 504／中 538／低 879（低＝607＋持續觀察 246＝853 筆記錄，879 個多邊形，符合每筆至少 1 個多邊形）。
- 「持續觀察」→low：農業部第四級，指風險未達高／中／低分級門檻、需持續監測之溪流；影響範圍面仍存在，故歸入最低級距 low（−1），而非 0 分或剔除；圖層上以「低」（黃）呈現、明細顯示為「低」，與計分一致。Barry 已於 2026-12-10 追認歸入 low，跟低風險同級（PR 描述寫「已追認」，不再寫待追認）。
- findFirstShp 順序問題：管線 `findFirstShp` 的 prefer 邏輯會先取排序在前的 J25（第一輪重跑誤用 J25，recordCount 1884）；J25 移入子目錄後才正確選到 J73。後續若並存多年度 SHP，須注意此順序（本分支未改 prefer 邏輯，留待後續）。
- 重算結果（四市 33,165 棟，與上一輪一致）：臺北 6,724／新北 13,980／桃園 8,434／臺南 4,027。土石流實際扣分建物僅 12 棟：臺北 2 低、新北 6（高 4／中 1／低 1）、桃園 4 低、臺南 0。定點抽查正確：新北分級檔高面重心 −8、中 −4、低 −1、面外 0。有災害扣分建物數臺北 6,302／新北 11,309／桃園 357／臺南 3,972（上一輪 6,302／11,304／353／3,972，新北 +5、桃園 +4 恰為土石流新增且先前無其他災害扣分者，交叉驗證一致）。
- manifest 查證結果：查詢鍵沒錯，是真的缺失——上一輪只跑 staging＋重算（`/tmp/rebuild-all.ts` 驅動，僅呼叫 `stageHazardLayers`＋`generateLivabilityScores`），未重寫 manifest；程式碼本身正確（`buildHazardStaticLayerEntry` 在三處 builders 皆有呼叫）。完整組裝重跑後，5 市 manifest 為 29 層，debris-flow 與 landslide-sensitive-zone 皆 available／static、dataUrl 指向分級檔、notes 標 115 年度（臺北、新北、桃園、臺南、基隆）。其餘 4 市（臺中、高雄、新竹市、新竹縣）manifest 仍為 18 層、缺條目：完整組裝在其門牌地址 CSV 缺失處失敗（ENOENT：taichung-address-110-02.csv 等，主 repo 亦無此檔，屬既有資料缺口、非本分支引入）；四市共用同一 `buildGenericCityLayers`，已由桃園／臺南／基隆的成功組裝驗證該路徑會產出條目，待門牌資料補齊或收尾重建時一併產生。前端影響：缺條目的城市，`syncOverlayLayers` 與 `locationScore`（`staticDataUrlOf`）皆讀不到土石流／敏感區，圖層不顯示、即時評分標無資料——即使分級檔已在 dist 內。
- 測試修正（與本次重建有關）：`tests/location-score-consistency.test.ts` 的 `loadFloodAffectedBuilding` 原以 `hazard.deduction > 0` 挑「受淹水扣分建物」；#14 之後災害扣分可來自四災，完整重建後的臺北首棟扣分建物為純液化扣分（中山區錦州街 50 號，液化高 −8、worstScenario null），致斷言 `worstScenario ∈ manifest 情境` 失敗。改以 `worstScenario !== null` 判定淹水扣分（worstScenario 非空 ⟺ 淹水有扣分），與函式原意一致；此為測試修正，未動評分邏輯。
- 組裝環境備註（本次新增）：(1) 完整組裝須有 `data/`（raw＋cache，約 1.6GB）與 `data-incoming/<city>`，本 clone 原無，改以 symlink 指到主 repo `~/workspace/taiwan-house-check/data` 與 `data-incoming`（hazards 目錄保持本機實目錄）；`data` symlink 於組裝完成後已移除，git 狀態乾淨。(2) esbuild 打包 `assemble-release-assets.ts` 為單一 entry 時，bundle 內 12 個依賴模組的 standalone `main()`＋guard 會搶先執行（aggregate-district-prices 的 main 誤把 argv[2]='local' 當 moiBaseDir）；解法為 patch bundle，清掉 main～main10 的 guard 呼叫、只留組裝的 main11（`/tmp/assemble-full.mjs`，原檔備份 `/tmp/assemble-full.orig.mjs`）。(3) Playwright 預設 port 5173 當時被另一 clone（thc-redesign）的 vite 佔用，改以 repo 內臨時 config `playwright.config.5174.ts` 跑 5174，跑完已刪除。
- 本輪驗收：typecheck 通過；npm test 482 通過／5 略過（487 總數；含新增「持續觀察」歸 low 測試 1 項；一致性測試修正後 5/5）；build:frontend 通過（11.96s，chunk 警告既有）；Playwright hazard-scoring 3/3、條件找房 5/6——唯一失敗為既有不穩的「點地圖編號點」測試（檢視面板為空，mock 地圖時序問題；PR #15 已在乾淨 base 驗證同樣偶發，本輪重跑一次仍失敗，非本分支引入）。

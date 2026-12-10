# 條件找房（feat/condition-finder）開發紀錄

日期：2026-12-10。分支 `feat/condition-finder`，自 `origin/main`（PR #9 已 merge，`060ccbd`）開出。
功能：依使用者條件（預算／交通／附近設施／嫌惡排除／縣市）找出可買的「地點」，輸出地點座標 Top 10，使用者再拿去 591 找房源。

## 十三題共識（Barry 2026-12-10 grill-me 拍板，照做）

1. 核心理念：輸出是「地點／經緯度座標」，不是房源。建物只是定位用的錨點，本站不會有代售房源；介面文字講清楚（面板開頭與結果下方皆有說明）。
2. 條件表單：左側工作區新增第三分頁「條件找房」（`WorkspaceTab` 增 `finder`），內含預算、交通、附近設施、嫌惡排除、搜尋範圍。
3. 預算：單價上限（萬／坪）＋總價上限（萬），各可留空＝不限。價格取建物最近成交（`latest`，缺時取 `latestAny` 特殊交易並標 ※）。
4. 交通：捷運站／公車站距離門檻（公尺），用現有逐棟量測（捷運出入口／公車站距離）。
5. 附近設施：逐項勾選（學校、公園、市場、醫院、診所、藥局、超商），勾了表示該設施須在指定距離內；設施距離單一共用輸入，預設 500m、可調（見下方「設計判斷」）。
6. 嫌惡排除：勾選時排除 500m 內有計分嫌惡設施的地點（以計分扣分 > 0 為準，寺廟是否計入跟隨設定頁偏好）。
7. 搜尋範圍：預設全台九市多選；基隆無逐棟資料，勾選時明確提示、跳過該市。
8. 搜尋邏輯：以現有逐棟建物為錨點，符合全部硬條件者取座標為候選；九市分檔跨市彙整，快取鍵、聚合鍵一律帶 cityId（避開 Phase 0 同名 slug 跨市覆寫問題）。
9. 結果：一次 Top 10，依現有環境評分總分高到低；每地點附一句選取理由（總分、交通分與最近站距離、單價、命中的設施）。
10. 每地點附：經緯度座標（可一鍵複製）、591 連結（該行政區搜尋頁；591 不支援座標直連）。
11. 地圖打點：Top 10 同時標編號點（陶土圓點＋白字編號；已選取改群青）；點清單一列或點地圖編號點，皆飛到該地點、開啟周邊檢視；跨市時先切城市，待新城市 index 就緒再聚焦（pendingFocus，manifest 失敗時放棄、不懸置）。
12. 無結果：不顯示零結果，改顯示放寬後的 Top 10 並說明放寬了什麼；全部放寬仍無結果時誠實顯示空狀態。
13. 效能：九市 48,893 棟全量掃描須在前端可接受時間內完成（見下方實測數字）。

## 設計判斷（Muse 的判斷，非 Barry 的決定）

- **交通捷運／公車雙門檻為 OR**（任一達標即通過）：「交通便利」是單一維度的兩種達成方式；AND 在無捷運城市會因 mrtDistanceM 為 null 而全滅。
- **設施距離為單一共用輸入**（預設 500m），而非每設施各自輸入。
- **設施距離來源**：公園／醫院／診所取逐棟量測的最近距離；學校／市場／藥局／超商無逐棟量測，改以各市 POI GeoJSON 現算（格網索引，見下）。POI subcategory 實測（臺北）：stores（2,217 點）為便利商店／超市／傳統市場；schools（459 點）為學校／幼兒園；pharmacy（364 點）全為藥局。
- **排序**：總分高到低 → 單價低到高 → 建物 id（穩定）。
- **放寬階梯**（依序，首個有結果的階段即停，並說明累計放寬內容；階段編號為「適用階梯中的順序」，不適用的階梯不佔編號）：設施距離 ×2 → 交通距離 ×2 → 預算上限 ×1.2 → 取消嫌惡排除 → 取消設施勾選。
- **載入策略**：每市 manifest＋POI 先行（小檔），分檔以併發 4 串流載入、逐市漸進呈現 Top 10（標註「載入中」）、可取消、工作階段快取（鍵：cityId:releaseId:temple|default）、載入後立即投影為輕量紀錄（丟棄交易陣列與原始 GeoJSON）。
- **條件表單不做 localStorage 持久化**（十三題未要求；列為後續可選）。
- **POI 載入失敗時降級**：該設施條件以無結果計，並在結果區顯示警告（不假裝符合、不靜默忽略）。
- **地圖打點用 GeoJSON source＋circle／symbol 圖層**（非 DOM Marker）：編號由 symbol 圖層 `text-field` 顯示 rank；已選取以 `circle-color` case 表達式改群青。地圖重建（切換城市）時 `mapReadyTick` 變化，effect 重跑、打點重新掛上。
- **DEV 專用 `window.__thcMap`**（`src/mapRuntime.ts`，僅 `import.meta.env.DEV` 時掛載，正式建置不掛載）：供 Playwright 驗證打點 source／圖層存在與座標投影；清理時一併移除。

## 實測數字（2026-12-10）

- **逐棟分檔原始大小**（本機公開包 `~/workspace/city-bundles/*-20261206-public.tar.gz` 未壓縮 GeoJSON）：臺北 21.1MB（12 區，6,724 棟）、新北 43.8MB（29 區）、桃園 26.2MB（13 區）、臺中 18.9MB（29 區）、臺南 13.4MB（37 區）、高雄 23.6MB（38 區）、新竹市 3.9MB（3 區）、新竹縣 5.2MB（13 區）、基隆 0（無分檔）；**八市合計約 156MB**（約 3.2KB／棟；gzip 傳輸估計約 35–45MB）。全台預設搜尋是一次性的重載入，面板進度顯示已載入市數／棟數／MB、可取消、工作階段快取避免重抓。
- **記憶體內比對＋排序 48,893 棟合成掃描：約 7.8ms**（vitest 效能測試實測，見 `tests/condition-finder.test.ts`）。瓶頸在傳輸與 JSON.parse，不在比對邏輯。
- **POI 格網索引最近距離與暴力掃描交叉驗證一致**（誤差 < 1m，見 `tests/condition-finder.test.ts`）。
- **驗收**：
  - `npm run typecheck` 通過。
  - `npm test`：397 passed／5 skipped（402；基線 340＋PR #9 的 16＋本功能 41：引擎 23、載入器 10、面板 8，效能測試計入引擎 23 內）。
  - `npm run build:frontend` 通過（7.93s；chunk > 500kB 警告為既有）。
  - Playwright 全套：12 通過（既有 8＋本功能 `e2e/condition-finder.spec.ts` 4：開表單填條件看到 Top 3＋打點 source／圖層驗證；點結果列飛往開檢視；點地圖編號點開檢視；放寬說明）。

## 已知缺口與待補事項

- **591 行政區 section 編號僅臺北市已實測確認**（`?region=1&section=5` 回「台北市大安區買房」；`/list?region=1&section=5` 回 404 不可用）。Region ID：臺北 1、基隆 2、新北 3、新竹市 4、新竹縣 5、桃園 6、臺中 8、臺南 15、高雄 17。**其他八市的 section ID 未經驗證**（租屋站文字頁不含編號）：實作採臺北用行政區級連結，其餘城市用縣市級連結（`?region=N`）＋連結文字標明行政區（縣市級時加註「（縣市級）」）。補齊方法：以 live browser 逐區點選 591 售屋站行政區選單讀取 section 編號。
- **本地 e2e 只能驗 UI 流程**：本機 clone 無 `dist/data`，vite dev 5173 代理至 wrangler dev 8787 載不到真實資料；冒煙測試以 `page.route` 餵合成資料。真實資料行為以 vitest＋合成 fixture 覆蓋。
- **地圖 style 載入時序**（e2e 除錯發現，正式環境亦同類）：mock 環境空 style 下，`map 'load'` 事件觸發後 `isStyleLoaded()` 仍約 2 秒為 false，期間打點圖層已加入但尚未渲染、點擊無效。應用層無需改動（圖層加入後 style 一載入即渲染）；e2e 點打點前先等 `isStyleLoaded()`＋`queryRenderedFeatures` 有結果。正式環境底圖為 Protomaps，style 載入由底圖 sprite／字形決定，行為相同、時間不同。
- **編號打點重疊**：預設縮放下相鄰建物的打點可能重疊（半徑 14px），點其中一個時 MapLibre 取該點最上層 feature。本輪不處理重疊避讓（e2e 以拉開距離的合成資料覆蓋）；後續可考慮縮放聯動或點擊後列出重疊候選。

## 檔案清單（每步單獨提交）

- `8731f9e` `[FEAT] 條件找房搜尋引擎`：`src/conditionFinder.ts`（條件比對、排序、放寬階梯、選取理由、591 連結、POI 格網索引）＋`tests/condition-finder.test.ts`（23 測試，含 48,893 棟掃描效能）。
- `be99edf` `[FEAT] 條件找房跨市載入器`：`src/conditionFinderData.ts`（manifest／index／分檔串流、併發 4、進度、取消、工作階段快取、POI 索引、放寬搜尋 orchestration）＋`tests/condition-finder-data.test.ts`（10 測試，mock fetch）。
- `90408d8` `[FEAT] 條件找房面板與地圖接線`：`src/ConditionFinderPanel.tsx`＋`src/ConditionFinderPanel.module.css`、`src/Workspace.tsx`（第三分頁）、`src/TaipeiMap.tsx`（搜尋／取消／清除、編號打點同步、跨市 pendingFocus、結果點選飛往開明細）。
- `8e39407` `[TEST] 條件找房面板測試＋Playwright 冒煙測試`：`tests/condition-finder-panel.test.tsx`（8 測試）、`e2e/condition-finder.spec.ts`（4 測試）、`src/mapRuntime.ts`（DEV 專用 `window.__thcMap`）。
- `（本提交）[DOC] 條件找房開發紀錄＋打點圖層清理防禦`：`docs/dev-log/2026-12-10/condition-finder.md`；另修 `src/TaipeiMap.tsx` 打點 effect 的 `removeLayer`／`removeSource` 加 `typeof` 防禦（既有 `TaipeiMap.test.tsx` mock map 只有 `getLayer`、無 `removeLayer`，原寫法使其報錯）。

## 未更動的約束

- 未改評分公式（`src/livabilityScore.ts` 唯讀取用）、`scripts/` 資料管線、`release.json`、`worker/` 路由。
- Finder 狀態放 TaipeiMap 元件狀態，不進 store、不進 URL（符合 Phase 3「選取明細不進 URL」的決定）。
- Commit 格式 `[TAG] 繁體中文描述`，無 AI 署名。數字用 `tabular-nums`。無藍紫漸層／毛玻璃／emoji POI 等 AI 味設計。

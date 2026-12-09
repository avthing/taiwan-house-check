# 2026-12-09 高壓電塔輕級距＋嫌惡分組計算（feat/poi-icons-nimby 續）

## 緣起

嫌惡設施補齊（v2）後，電塔與殯葬等設施同級距扣分，山區行政區平均分降幅明顯（新北烏來 −8.0、深坑 −5.2）。Barry 於 2026-12-09 拍板：**高壓電塔改成較輕的扣分級距**。

## 採行方案（分組計算）

- 標準組（電塔以外的計分設施：加油／加氣站、變電所、殯葬、焚化／廢棄物場、污水處理廠、垃圾掩埋場、瓦斯儲槽／整壓站、納骨塔）：維持 ≤100m −15／≤300m −8／≤500m −3。
- 電塔組（僅 subcategory 為「高壓電塔」者）：新輕級距 ≤100m −8／≤300m −4／≤500m −1。
- 兩組各以該組最近距離查級距，相加後合計以 −15 為上限（沿用既有 cap）。僅呈現不計分的機場、矯正機關維持不計分。

## 實作位置（建置端與前端共用同一路徑）

- `src/livabilityScore.ts`：新增 `nimbyTowerDeduction`（輕級距）、`nimbyGroupedDeduction`（分組合計＋cap）、`nimbyGroupDistances`（量測分組距離取值；舊版未分組量測依最近類別回推）、`NIMBY_TOWER_SUBCATEGORY`、`NIMBY_MAX_DEDUCTION`；`buildLivabilityScore` 改用分組扣分；`LIVABILITY_SCORING_RULES` 嫌惡條目與建物明細 detail 文案同步更新。
- `scripts/build-livability-scores.ts`：計分格網拆為標準組 `nimbyGrid` 與電塔組 `nimbyTowerGrid`；`measureBuilding` 分別量測兩組最近距離，寫入量測新欄位 `standardDistanceM`／`towerDistanceM`（`distanceM`／`nearestName`／`nearestKind` 維持整體最近，供顯示）。
- `docs/spectra/changes/livability-categories-score/design.md`：嫌惡公式條目下增 2026-12-09 修訂註記。
- `tests/livability-score.test.ts`：新增 5 項（電塔輕級距邊界、分組合計與 −15 上限、buildLivabilityScore 兩組疊加／僅電塔／舊量測回推）。

## 重算結果（四市，v2 → v3）

重算前先以未修改程式碼重跑四市，33,165 棟分數與 v2 逐分一致（基線確定性），再套新邏輯重算。

| 城市 | 棟數 | 總分變動棟數 | 回升 | 下降 | 嫌惡扣分變動棟數 |
| --- | ---: | ---: | ---: | ---: | ---: |
| 臺北 | 6,724 | 1,196 | 523 | 673 | 1,196 |
| 新北 | 13,980 | 3,860 | 1,921 | 1,939 | 3,889 |
| 桃園 | 8,434 | 1,651 | 982 | 669 | 1,690 |
| 臺南 | 4,027 | 554 | 274 | 280 | 570 |

- 重點行政區：新北烏來 13.0 → 17.0（+4.0，回升最明顯）；臺北南港 69.4 → 70.3（+0.9）；桃園大溪 25.9 → 26.2（+0.3）；臺南山上 3.3 → 3.3（±0.0，樣本少）；新北深坑 13.4 → 13.1（−0.3）。
- **雙向變動說明（非 bug）**：v2 只看整體最近一座設施；v3 兩組疊加。同時鄰近電塔與標準組設施的建物，v3 扣分可能高於 v2（例：電塔 279m −4＋標準 141m −8＝−12，v2 僅 −8）。深坑平均微降即屬此類組成效果；僅鄰近電塔者則普遍回升。

## 驗證

- typecheck 通過；npm test 227/227 全過（原 222＋新增 5）。
- 全量一致性：33,165 棟逐棟以獨立 Python 實作重算分組公式，與儲存扣分全數一致（0 不符）。
- 獨立抽驗 20 棟（每市 5 棟：僅電塔組、兩組觸及上限、v3 扣分高於 v2、v3 低於 v2、隨機各 1）：以原始 POI GeoJSON 暴力 haversine 重算兩組最近距離，與儲存量測逐棟一致。
- 公開閘門：四市 staging 逐城通過、違規 0；四包重組並更新 `release.json`（臺北 31,734,207 B／新北 65,406,388 B／桃園 57,354,105 B／臺南 42,748,874 B，皆在既有額度內，額度未調整）；其餘五包 sha256 與 release.json 對帳未變。
- 雙北回歸：dist 變動僅限 district-price.geojson、district-score.geojson、price-points/*.geojson（41 檔）；staging 與 dist 逐檔 sha256 一致。
- Worker 冒煙（本機 wrangler dev）：九市 manifest／api 200、未知城市 503、PMTiles Range 206。
- 預覽站 taiwan-house-check-preview 已更新：首頁／雙北 manifest 200、Range 206、烏來區新分數 17 已上線、JS bundle 含輕級距文案。

## 注意事項

- 操作備註：更新預覽時曾誤將 dist/data 搬往 /tmp（tmpfs 僅 512MB）導致搬移中斷；已以 staging 為 ground truth 逐檔 sha256 驗證完整復原（九市檔案清單與內容全數一致）後才繼續。日後備份 dist/data 請放 workspace 檔案系統，勿用 /tmp。
- 正式管線（Release 同步 → Cloudflare build）端到端仍未驗證，等 Barry 換上四包新資產並 push 後才成立（順序：先換資產、再 push）。

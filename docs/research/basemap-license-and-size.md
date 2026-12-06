# 台北市底圖授權與裁切實測

查證與量測日期為 2026-12-06（臺北時間）。Protomaps 底圖可在公開網站免授權費散布，發布時須保留資料來源、授權與歸屬。z15 裁切檔實測 **25.2625 MiB**，超過 Workers Static Assets 的單檔上限。若要保留 z15 的獨立建物輪廓，建議優先驗證 GitHub Pages 單檔託管。若要沿用 Cloudflare Git 整合與同源 API，建議以 z14 單檔驗證。 [Protomaps 資料授權](https://github.com/protomaps/basemaps/blob/main/LICENSE_DATA.md) · [Cloudflare Workers 限制](https://developers.cloudflare.com/workers/platform/limits/) · [GitHub Pages 限制](https://docs.github.com/en/pages/getting-started-with-github-pages/github-pages-limits)

## 來源版本與裁切範圍

- 使用官方每日 build `20261206.pmtiles`，資料結構版本 `4.15.2`，於 `2026-12-06T08:56:24.398Z` 上傳。裁切檔 metadata 的 OSM replication timestamp 為 `2026-12-06T04:00:00Z`，序號 `124749`。前者是發布時間，後者是資料快照時間。上游全檔 140,201,229,764 bytes，索引提供 BLAKE3 `0c8bc00f7a74a74e2b26953f23f7f68ac7fc293a831a1f964eaa476b9a475c8a`。本次只讀索引及必要位元組，全檔雜湊未實測。每日檔可能被輪替，後續發布須保存核可裁切產物及其雜湊。 [每日 build 說明](https://docs.protomaps.com/basemaps/downloads) · [官方 build 索引](https://build-metadata.protomaps.dev/builds.json) · [本次來源檔](https://build.protomaps.com/20261206.pmtiles)
- 範圍採 `121.45,24.95,121.67,25.22`（WGS84，西、南、東、北）。臺北市地政統計列出的西、南、東、北極值分別約為 121.45278°E、24.96167°N、121.65833°E、25.21278°N。外框含少量鄰近區域，裁切選取與外框相交的整張圖磚，邊界處及低縮放圖磚可能含框外資料。 [臺北市地政統計，第 7 頁](https://www-ws.gov.taipei/001/Upload/305/relfile/11487/9413895/c2935313-b1cb-4f65-970e-b96870525b0d.pdf#page=7) · [pmtiles extract 說明](https://docs.protomaps.com/pmtiles/cli#extract)

## 授權與公開標示

| 項目 | 授權及發布做法 |
| --- | --- |
| PMTiles 資料 | Protomaps 將每日底圖列為 ODbL 的產出作品。ODbL 1.0 §3.1 允許免版稅擷取、改作、散布及商用。公開裁切檔保守按 ODbL 衍生資料庫義務處理，於資料 metadata 和下載說明保留原有標示及 ODbL 連結，依 §4.2、§4.4 採相同授權。依 §4.6，提供免費、機器可讀的衍生資料或足以重建全部改動的檔案／方法。採分片時可提供各片、順序、雜湊與重組方式。§4.7 要求保留使用者依授權再利用資料的權利。 [Protomaps 每日底圖](https://docs.protomaps.com/basemaps/downloads) · [ODbL 1.0 條文](https://opendatacommons.org/licenses/odbl/1-0/) |
| OSM 與海岸線 | OSM 與 OSMCoastline 皆為 ODbL。保留 `© OpenStreetMap contributors` 並連到 OSM 版權頁。 [OSM 版權頁](https://www.openstreetmap.org/copyright) · [OSMCoastline 授權](https://osmdata.openstreetmap.de/info/license.html) |
| 其他底圖資料 | Natural Earth 為公有領域。實測檔的 metadata 含 `landcover`（z0–7），Protomaps 說明該層來自 Daylight，衍生自 ESA WorldCover 2020（CC BY 4.0）。散布含該層的檔案時應保留 Daylight 與 ESA／Copernicus 歸屬、授權連結和變更說明。若顯示該層，地圖也提供歸屬。 [Protomaps 資料授權](https://github.com/protomaps/basemaps/blob/main/LICENSE_DATA.md) · [Natural Earth 條款](https://www.naturalearthdata.com/about/terms-of-use/) · [Daylight 資料說明](https://daylightmap.org/2023/10/11/landcover.html) · [ESA WorldCover 標示規範](https://esa-worldcover.org/en/data-access) · [CC BY 4.0](https://creativecommons.org/licenses/by/4.0/) |
| Basemaps 樣式 | 產生樣式的程式碼為 BSD-3-Clause，視覺設計為 CC0。散布程式或打包版本時保留 BSD 版權、條件與免責聲明。台北裁切採本專案名稱，遵循上游對修改版的命名指引。 [Basemaps 授權](https://github.com/protomaps/basemaps/blob/main/LICENSE.md) · [命名指引](https://github.com/protomaps/basemaps#licensing-and-attribution-guidelines) |
| 字型 glyphs | 官方資產庫的 Noto Sans Regular、Medium、Italic PBF 使用 SIL OFL 1.1。可免費隨應用散布，須保留版權與 OFL，改作時遵守保留字型名稱條款。本次未驗證另選的繁中字型及字形覆蓋。 [字型清單](https://github.com/protomaps/basemaps-assets/blob/028c18f713baecad011301ff7a69acc39bcc2ae7/fonts.json) · [OFL 1.1](https://github.com/protomaps/basemaps-assets/blob/028c18f713baecad011301ff7a69acc39bcc2ae7/fonts/OFL.txt) |
| Sprites | 官方資產庫說明 sprites 衍生自 MIT 授權的 Tangram／Mapzen 圖示。散布時附原始 MIT 版權及授權文字。採用非官方或另行加入的圖示時，須逐項驗證其授權。 [Protomaps 資產授權](https://github.com/protomaps/basemaps-assets/tree/028c18f713baecad011301ff7a69acc39bcc2ae7#license) · [上游圖示 MIT 授權](https://github.com/tangrams/icons/blob/master/LICENSE.md) · [官方 MapLibre 資產說明](https://docs.protomaps.com/basemaps/maplibre#assets) |

地圖角落的標示用 [© OpenStreetMap contributors](https://www.openstreetmap.org/copyright)。資料頁可用「底圖資料包含 [OpenStreetMap](https://www.openstreetmap.org/copyright)，依 [Open Database License 1.0](https://opendatacommons.org/licenses/odbl/1-0/) 提供，裁切自 Protomaps `20261206.pmtiles`。」含 `landcover` 的版本另列「© ESA WorldCover project 2020 / Contains modified Copernicus Sentinel data (2020) processed by ESA WorldCover consortium」，附 CC BY 4.0 連結並說明經 Daylight 向量化及本專案選取圖磚。 [OSMF 歸屬指引](https://osmfoundation.org/wiki/Licence/Attribution_Guidelines) · [ESA WorldCover 標示文字](https://esa-worldcover.org/en/data-access#citation) · [Overture 歸屬範例](https://docs.overturemaps.org/attribution/#base)

本結論適用自託管底圖檔。Protomaps 託管 Tile API 另有服務條款。若選用的字型、圖示或圖資授權無法確認，測試用合成底圖，公開版維持可平移縮放的地圖框架並標示底圖未提供。 [Protomaps Tile API 使用政策](https://protomaps.com/api#usage-policy)

## 裁切大小

以官方 go-pmtiles `v1.31.2` Windows x64 執行。ZIP 的 SHA-256 與 GitHub Release 資產的 `digest` 相符，為 `a658baa4d7e55020aef6ca17bd9ff9faa1582671266b36f58c52db0ac8e785a1`。工具放於專案外，裁切檔放於 Git 忽略的 `data/cache/scaffold-and-cicd-1.2/`。 [官方 Release](https://github.com/protomaps/go-pmtiles/releases/tag/v1.31.2) · [Release 雜湊](https://api.github.com/repos/protomaps/go-pmtiles/releases/tags/v1.31.2)

四個估值均以 `pmtiles extract <來源網址> <本機輸出路徑> --bbox=121.45,24.95,121.67,25.22 --maxzoom=<z> --dry-run` 取得。採預設 minzoom 0，逐一讀取來源檔索引，未下載圖磚。表內預估值為 CLI 顯示的十進位 MB，經過四捨五入。CLI 列的請求數是完整裁切的估計值。只實際裁切 z15 一次，限制兩個下載執行緒。 [CLI extract 實作](https://github.com/protomaps/go-pmtiles/blob/v1.31.2/pmtiles/extract.go)

| maxzoom | 選取圖磚 | 預估裁切檔大小 | 實測裁切檔大小 |
| ---: | ---: | ---: | ---: |
| 12 | 42 | 2.7 MB | 未量測 |
| 13 | 90 | 5.1 MB | 未量測 |
| 14 | 244 | 9.6 MB | 未量測 |
| 15 | 832 | 26 MB | 26,489,634 bytes（26.4896 MB，25.2625 MiB） |

z15 使用 `--maxzoom=15 --download-threads=2` 實際裁切。`pmtiles verify` 通過，`pmtiles show --header-json` 確認 MVT、gzip、z0–15 及上述 bounds。裁切檔 SHA-256 為 `afc02c4eeb79380e6f24f43e9be7f1ce23f5c414b5f88d78b8ba85e094eb06a0`。25 MiB 等於 26,214,400 bytes，實測檔超出 275,234 bytes。上游文件指出 z14 及以下的建物輪廓可能合併，z15 提供獨立建物。建議優先保留 z15，作為近看街廓及單棟建物的背景。若第一版以街區和主題圖層為主且保留 Cloudflare 發布，z14 預估約 9.16 MiB，適合先作單檔候選。 [Protomaps 建物圖層說明](https://docs.protomaps.com/basemaps/layers#buildings)

## 免 R2 託管比較

| 方案 | 發布與變更重點 | 容量與風險 |
| --- | --- | --- |
| Workers Static Assets | 可沿用 Cloudflare Git 整合。z14 預估可單檔，z15 可切成兩個小於 25 MiB 的位元組分片，例如 16 MiB 與約 9.26 MiB。以版本清單固定片段順序、長度與雜湊。靜態資產直接遇到 Range 會回全檔 `200`，需把 PMTiles 路徑設為 `run_worker_first`，由 Worker 透過 `env.ASSETS.fetch()` 讀取對應資產，串流該段並回正確的 `206`／`Content-Range` 或 `416`，含跨片請求。 | Free 每個 Worker 版本最多 20,000 個資產，單檔上限 25 MiB。靜態直出免費且不限請求，經 Worker 的 Range 請求逐次計入全帳戶每日 100,000 次，超額回 `429`。資產讀取可能搬運整片才能回小段，須量測單次瀏覽的請求量、CPU 與讀取放大，並以 CI 驗證尺寸、版本與回復。 [靜態資產 Range 與計費](https://developers.cloudflare.com/workers/static-assets/billing-and-limitations/) · [Workers 平台限制](https://developers.cloudflare.com/workers/platform/limits/) |
| GitHub Pages | 公開儲存庫可用 GitHub Free。以 GitHub Actions 將驗證過的單檔、授權說明及版本路徑包入 Pages 發布產物，走 Pages 自己的部署流程。可先驗證只由 Pages 提供底圖、前端和 API 保持 Cloudflare 的跨來源方案。保留不可變 URL，確認 `206`／`416`、CORS 及客戶端所需標頭能否讀取。若改成同源 Pages 前端，須另外調整 API 的網址與 CORS。 | Pages 官方限制為發布站台 1 GB、每月 100 GB 軟頻寬和部署最多 10 分鐘，官方 Pages 產物文件未列 25 MiB 的單檔限制。版控直傳另有網頁上傳 25 MiB、Git 推送 100 MiB 的檔案限制。這個 z15 檔約占站台上限 2.65%，仍須計入其他圖資與保留版本。公開 Pages 樣本已驗證 Range，專案站台及同尺寸檔案待驗證。Pages 有商業交易／商業 SaaS 用途限制。 [專案公開儲存庫](https://github.com/avthing/taiwan-house-check) · [Pages 容量與用途](https://docs.github.com/en/pages/getting-started-with-github-pages/github-pages-limits) · [Pages Actions 發布](https://docs.github.com/en/pages/getting-started-with-github-pages/using-custom-workflows-with-github-pages) · [GitHub 檔案限制](https://docs.github.com/en/repositories/working-with-files/managing-large-files/about-large-files-on-github) |

以官方 [Protomaps GitHub Pages sprite](https://protomaps.github.io/basemaps-assets/sprites/v4/light.png) 實測，`Range: bytes=0-126` 回 `206` 和 `Content-Range: bytes 0-126/16174`，超出範圍回 `416`。樣本有 `Access-Control-Allow-Origin: *`，未見 `Access-Control-Expose-Headers`。跨來源時須在實際 MapLibre／PMTiles 客戶端核對讀取及換版行為。 [Protomaps 跨來源託管說明](https://docs.protomaps.com/pmtiles/cloud-storage)

兩案都應讓 Git 只追蹤小型版本指標、來源、裁切參數及雜湊，並在 CI 以核可來源產生或取得已驗證二進位檔。若每版把 z15 直接提交 Git，單檔約 25.26 MiB 的更新可能持續累積在歷史。預算須包含保留版本，回退也須驗證舊版檔案仍可用。 [GitHub 儲存庫大小建議](https://docs.github.com/en/repositories/working-with-files/managing-large-files/about-large-files-on-github)

選定方案後，需在 Spectra 調整 R2 物件路徑、發行指標、免費預算、資料發布閘門與回復驗收。若採 Pages 託管底圖，2.6 應驗證 GitHub Pages 資料發布與 Cloudflare 應用部署如何綁定同一發行版本。另需確認目前「政府開放資料及 OSM」的來源政策如何涵蓋 Protomaps 隨附的 Natural Earth 與 ESA WorldCover，以及發布閘門如何檢查 OSM `buildings` 層可能包含的公開門牌欄位。本次完成的是來源及尺寸驗證，正式發布須先確認這些條件。

## 決策結果（2026-12-07）

採 Cloudflare Workers 靜態資產託管台北 z15 底圖。實測原檔為 26,489,634 bytes，拆成兩個接近等分的版本化分片，估計各約 12.6 MiB。發布門檻為每個靜態資產嚴格小於 25 MiB（26,214,400 bytes）。Worker 依分片清單處理單片與跨片 Range。

GitHub Actions 先驗證再建置，只有 main 全綠才部署至 Cloudflare。版本由 Git 中的 `release.json` 選擇，回滾使用 `git revert`。GitHub Pages 不採用。

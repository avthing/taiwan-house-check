# 匿名使用統計事件

瀏覽器在同意後向同源的 `POST /api/e` 傳送 JSON，欄位為 `id`、`name`、`props`。匿名 ID 是瀏覽器產生的 UUIDv4，存於 `taiwan-house-check.vid`，從建立時間起滿 90 天後在下一次上報時輪換。拒絕或撤回會清除 ID。事件請求以同源為限，最多 2 KiB。Worker 驗證名稱、欄位、型別與允許值後回 204。沒有 `EVENTS` 綁定的環境仍可驗證，合法請求回 204。

一般瀏覽器使用 `fetch keepalive` 搭配 `credentials: omit`，referrer 只帶站點原點。當瀏覽器停用 Cookie 且位於沒有查詢參數的已知頁面時，優先使用 `sendBeacon`。Beacon 的憑證模式固定會附帶可用的憑證，因此需要這個判斷。 [W3C Beacon 規格](https://www.w3.org/TR/beacon/)

## 事件白名單

| 事件 | 欄位 | 發送時機 |
| --- | --- | --- |
| `page_view` | `page` 為 `intro`、`map`、`sources`、`privacy` | 同意後進到該頁，或在該頁開啟統計 |
| `city_change` | `city` 為地圖支援的縣市 ID | 切換縣市，或進入地圖時已有非預設縣市 |
| `mode_change` | `mode` 為 `novice`、`expert` | 切換模式 |
| `filter_apply` | `surface` 為 `explore`、`finder`、`quick`，其餘見下表 | 修改條件並停留 2 秒，回到全預設不送 |
| `building_open` | `city`、`district`（該縣市的行政區名稱）、`category`（建物分類 ID） | 開啟一棟建物的檢視面板 |
| `location_score_open` | `city` | 位置評分面板開啟 |
| `layer_toggle` | `layerId`（已知圖層 ID）、`on`（布林） | 圖層切換 |
| `source_view` | 無 | 同意後瀏覽資料來源頁 |
| `feedback_submit` | `ok`（布林） | 回饋表單完成或失敗 |
| `layer_error` | `layerId`、`kind` 可為 `load`、`timeout`、`http` | 圖層進入載入失敗狀態。地圖目前只提供載入失敗狀態，本版送 `load` |
| `map_error` | `kind` 可為 `init`、`manifest` | 地圖啟動失敗或無可用圖資清單 |

事件欄位為固定枚舉和級距，層級限於行政區。Worker 只讀 Cloudflare 提供的 `request.cf.country` 並只保留兩碼國家代碼。事件不含 IP、地址搜尋文字、座標、User-Agent 原文或回饋文字。

## 篩選條件

| 介面 | 欄位 | 允許值 |
| --- | --- | --- |
| 探索 `explore` | `totalMin`、`totalMax` | 總價級距 |
| 探索 `explore` | `unitMin`、`unitMax` | 單價級距 |
| 探索 `explore` | `score` | 環境評分下限級距 |
| 探索 `explore` | `post921Only`、`hasManagementOnly` | 布林 |
| 探索 `explore` | `priceBasis`、`priceMin`、`priceMax` | `total` 或 `unit`，兩端各依對應格式分級 |
| 探索 `explore` | `categories`、`nimbyHidden` | 已知建物分類 ID、已知嫌惡設施類別名稱 |
| 找房 `finder`／`quick` | `cities` | 已知縣市 ID |
| 找房 `finder`／`quick` | `totalMax`、`unitMax` | 總價、單價上限級距 |
| 找房 `finder`／`quick` | `mrt`、`bus`、`facilityDistance` | 捷運、公車、設施的距離級距 |
| 找房 `finder`／`quick` | `facilities` | 已知找房設施 ID |
| 找房 `finder`／`quick` | `excludeNimby`、`excludeHazard`、`includeTempleNimby` | 布林 |

- 總價每 500 萬一格，例如 `1500-2000` 表示大於等於 1500 萬且小於 2000 萬，5000 萬以上為 `5000+`。
- 單價每 10 萬／坪一格，例如 `50-60`，100 萬／坪以上為 `100+`。分數下限同樣每 10 分一格。
- 距離（公尺）為 `<=300`、`<=500`、`<=800`、`<=1000` 或 `>1000`，使用第一個符合的門檻。設施與其他枚舉清單先去重並排序，再以逗號串接。
- 選到跨級距前、後端都不傳原始精確篩選值。已知列舉與布林仍使用原值。探索序列化器讀取 `priceFilter`、`searchFilter`、`nimbyDisplayFilter`，找房與快捷從既有 `FinderCriteria` 表單狀態取值。

## Analytics Engine 寫入位置

資料集為 `house_check_events`，Worker 綁定為 `EVENTS`。`index1` 是匿名 ID。

| 欄位 | 值 |
| --- | --- |
| `blob1` | 事件名 |
| `blob2` | `page` |
| `blob3` | `city` |
| `blob4` | `district` |
| `blob5` | `mode` |
| `blob6` | `hostKind`，正式主機 `taiwan-house-check.avthing.workers.dev` 為 `prod`，`localhost` 與 `127.0.0.1` 為 `local`，其餘為 `preview` |
| `blob7` | Cloudflare 提供的兩碼國家代碼 |
| `blob8` | `category` |
| `blob9` | `layerId` |
| `blob10` | `kind` |
| `blob11` | `surface` |
| `blob12`－`blob15` | 依序為 `totalMin`、`totalMax`、`unitMin`、`unitMax` |
| `blob16`－`blob19` | 依序為 `mrt`、`bus`、`facilityDistance`、`facilities` |
| `blob20` | 固定鍵的篩選補充 JSON，依序為 `score`、`priceBasis`、`priceMin`、`priceMax`、`categories`、`nimbyHidden`、`cities`。缺少的鍵會省略 |
| `double1` | 臺灣時間小時，0－23 |
| `double2` | 臺灣時間星期，0 為星期日，6 為星期六 |
| `double3`－`double9` | 依序為 `on`、`ok`、`post921Only`、`hasManagementOnly`、`excludeNimby`、`excludeHazard`、`includeTempleNimby` |

不適用的 blob 為空字串。布林真值寫 1，假值寫 0，未提供寫 −1。正式站資料用 `blob6 = 'prod'` 篩選。Analytics Engine 的原始事件保留三個月。 [Cloudflare Analytics Engine 限制](https://developers.cloudflare.com/analytics/analytics-engine/limits/)

## Cloudflare 上線設定

1. 在 Cloudflare 帳號的 **Web Analytics** 選 **Add a site**，輸入 `taiwan-house-check.avthing.workers.dev`。於 **Manage site** 取得手動安裝的 JS 片段，複製其 `data-cf-beacon` 裡的 `token` 值。如果設定頁提供自動插入選項，選擇手動安裝，交由建置產物插入單一信標。 [Cloudflare Web Analytics 設定](https://developers.cloudflare.com/web-analytics/get-started/)
2. **Workers & Pages → taiwan-house-check → Settings → Build → Build variables and secrets** 新增正式環境變數 `VITE_CF_WA_TOKEN`，值為上一步拿到的公開站點值。變數供 Vite 建置讀取，預覽可留空。未設定時四份 HTML 都沒有信標；有設定時，瀏覽器的匿名操作統計開關不影響流量信標。 [Cloudflare Workers Builds 建置變數](https://developers.cloudflare.com/workers/ci-cd/builds/configuration/#build-variables-and-secrets)
3. Analytics Engine 的綁定隨 GitHub 整合部署。依官方流程，註冊 `analytics_engine_datasets` 綁定後第一次成功寫入即建立資料集，無須先在 Dashboard 建立或另外配置 API token。正式部署後可以在站上同意一次，再查看 `house_check_events` 是否出現。 [Cloudflare Analytics Engine 設定](https://developers.cloudflare.com/analytics/analytics-engine/get-started/)

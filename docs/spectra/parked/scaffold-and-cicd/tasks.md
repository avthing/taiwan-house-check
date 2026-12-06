## 1. 前端與資料基礎

- [ ] 1.1 （估 35 分鐘）建立 Vite、React、TypeScript 與 MapLibre 入口及 Taipei basemap browsing。驗收台北市初始畫面、平移、縮放與型別檢查。
- [ ] 1.2 （估 45 分鐘）驗證台北底圖裁切的來源授權、裁切範圍、樣式歸屬及分發條件。留存來源版本、權利依據與裁切實測體積，無發行授權時記錄替代來源並先使用合成底圖。
- [ ] 1.3 （估 45 分鐘）完成發行指標與物件及 Layer delivery and metadata，建立 Hono、R2、D1 綁定、健康端點及 manifest 回應。用測試驗證 200、503 及來源／授權／日期欄位。
- [ ] 1.4 [after: 1.3] （估 45 分鐘）完成版本化 PMTiles 路由，測試真實 Range 與無效 Range 分別回 206 與 416，並檢查正確 Content-Range。
- [ ] 1.5 [after: 1.1, 1.2, 1.4] （估 40 分鐘）將核可裁切放進 R2 並接到底圖。瀏覽器驗收 OpenStreetMap 歸屬、台北邊界可瀏覽與底圖不可用訊息，留存實際請求。

## 2. 持續整合與發行

- [ ] 2.1 [after: 1.5] （估 45 分鐘）配置 GitHub 發布閘門與 Git-controlled releases，核對 Actions 的建置、型別、測試與資料排程空跑輸出。
- [ ] 2.2 [after: 2.1] （估 35 分鐘）透過 push 驗收 Cloudflare Git 整合。比對相同 commit 的部署紀錄，從公開網址查健康端點、底圖 Range 和 manifest。

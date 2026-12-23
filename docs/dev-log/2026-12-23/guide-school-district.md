# 「學區怎麼查」指南頁

- 新增 `/guides/school-district`，沿用既有指南資料結構、預渲染與 sitemap（11 → 12 筆）。
- 基隆市沒有學區資料，本篇的縣市快捷用 `excludeCityIds` 排除。
- 來源性質分開寫：雙北是政府開放資料，其他六縣市是教育局（處）公告 PDF。

## 驗證
`typecheck`、`build` 通過；桌機 1440×900 與手機 390×844 實點指南頁、圖層按鈕與縣市快捷。
當時唯一失敗的 `school-kaohsiung` 測試是既有的 CRLF 問題，另案修正。

# 高雄學區解析的 CRLF 問題

Windows `core.autocrlf=true` 會把 fixture 簽出成 CRLF，`normalize()` 的正規式只認 `\n`，
兩個里名黏在一起而解析失敗。改成 `\r?\n`，並補 CRLF 與 LF 結果相同的測試。

"""新竹縣 115 學年度學區劃分表 PDF → CSV（學制、鄉鎮市、學校、所屬學區）。

需要 pdfplumber。原始檔放 data/raw/school/hsinchucounty/hsinchucounty-115.pdf：
  python3 scripts/school-counties/hsinchucounty-extract.py
表格靠框線分格，pdftotext 的文字版分不出校名對到哪幾行，所以這裡用 Python。
"""
import csv
import re
from pathlib import Path

import pdfplumber

RAW = Path('data/raw/school/hsinchucounty')


def squash(text):
    return re.sub(r'\s+', '', text or '')


rows, leftovers = [], []
level, town = None, ''
with pdfplumber.open(RAW / 'hsinchucounty-115.pdf') as pdf:
    for page in pdf.pages:
        text = squash(page.extract_text())
        if '國民中學學區劃分表' in text:
            level = 'junior'
        if '國民小學學區劃分表' in text:
            level = 'elementary'
        for table in page.extract_tables():
            for row in table:
                if len(row) == 3 and row[1] == '學校名稱':
                    continue
                if len(row) == 3 and row[1] and row[2]:
                    town = squash(row[0]) or town  # 合併儲存格或跨頁時沿用上一列
                    rows.append([level, town, squash(row[1]), squash(row[2])])
                else:
                    leftovers += [squash(cell) for cell in row if cell]

# 表格內的巢狀框線會多切出片段；每個片段都必須已包含在某一格，否則就是漏抓。
lost = [t for t in leftovers if not any(t in r[3] for r in rows)]
if lost:
    raise SystemExit(f'有內容沒抓進表格：{lost}')

with open(RAW / 'hsinchucounty-115.csv', 'w', newline='', encoding='utf-8') as out:
    writer = csv.writer(out)
    writer.writerow(['level', 'town', 'school', 'area'])
    writer.writerows(rows)
print(len(rows), 'rows')

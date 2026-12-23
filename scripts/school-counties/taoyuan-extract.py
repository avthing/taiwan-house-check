"""桃園市 115 學年度各行政區學區一覽表 PDF → CSV（學制、行政區、學校、學區）。

需要 pdfplumber。13 區公告 PDF 從 https://www.tyc.edu.tw/News.aspx?n=5208&sms=11286 下載，
依下方 DISTRICTS 的檔名放 data/raw/school/taoyuan/，再執行：
  python3 scripts/school-counties/taoyuan-extract.py
表格靠框線分格，pdftotext 的文字版分不出校名對到哪幾行，所以這裡用 Python。
"""
import csv
import re
from pathlib import Path

import pdfplumber

RAW = Path('data/raw/school/taoyuan')
DISTRICTS = {
    'taoyuan': '桃園區', 'zhongli': '中壢區', 'daxi': '大溪區', 'yangmei': '楊梅區', 'luzhu': '蘆竹區',
    'dayuan': '大園區', 'guishan': '龜山區', 'bade': '八德區', 'longtan': '龍潭區', 'pingzhen': '平鎮區',
    'xinwu': '新屋區', 'guanyin': '觀音區', 'fuxing': '復興區',
}


def squash(text):
    return re.sub(r'\s+', '', text or '')


def is_border(obj):
    """框線是細長矩形；網底色塊會讓 pdfplumber 把儲存格切碎，先濾掉。"""
    return obj.get('object_type') != 'rect' or min(obj['width'], obj['height']) < 2.5


rows = []
for slug, district in DISTRICTS.items():
    level = None
    levels = set()
    with pdfplumber.open(RAW / f'{slug}.pdf') as pdf:
        for page in pdf.pages:
            text = squash(page.extract_text())
            titles = re.findall(r'(\d{3})學年度國民(小|中)學學區(?:劃分)?一覽表', text)
            if titles:
                year, kind = titles[0]
                if year != '115':
                    raise SystemExit(f'{slug}.pdf 不是 115 學年度：{year}')
                level = 'elementary' if kind == '小' else 'junior'
                levels.add(level)
            for table in page.filter(is_border).extract_tables():
                for row in table:
                    if len(row) != 4:
                        raise SystemExit(f'{slug}.pdf 欄數不是 4：{row}')
                    _, school, area, _ = (squash(cell) for cell in row)
                    if school == '學校名稱':
                        continue
                    if school and area:
                        rows.append([level, district, school, area])
                    elif area and rows:  # 跨頁的儲存格接回上一列
                        rows[-1][3] += area
                    elif school or area:
                        raise SystemExit(f'{slug}.pdf 有缺欄的列：{row}')
    if levels != {'elementary', 'junior'}:
        raise SystemExit(f'{slug}.pdf 缺少學制：{levels}')

with open(RAW / 'taoyuan-115.csv', 'w', newline='', encoding='utf-8') as out:
    writer = csv.writer(out)
    writer.writerow(['level', 'district', 'school', 'area'])
    writer.writerows(rows)
print(len(rows), 'rows')

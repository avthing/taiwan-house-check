"""高雄市 115 學年度學區公告 PDF → CSV（#65）。只照表格格線抽字，判讀全部在 kaohsiung.ts。

需要 pdfplumber（裝在 venv，不進 repo 相依）。在 repo 根目錄執行：
  python -I scripts/school-counties/kaohsiung-extract.py data/raw/school/kaohsiung
讀 <dir>/{elementary,junior}-115.pdf，寫 <dir>/{elementary,junior}.csv（school,district,text；text 保留換行）。
"""
import csv
import sys
from pathlib import Path

import pdfplumber


def rows(pdf_path, level):
    out = []
    school = district = ''
    with pdfplumber.open(pdf_path) as pdf:
        for page in pdf.pages:
            for table in page.extract_tables():
                for no, name, area, text in table:
                    if name is None and area is None and text is None:
                        continue  # 備註列：整列合併成一格
                    if no and no.startswith('編'):
                        continue  # 表頭
                    school = (name or '').replace('\n', '') or school
                    district = area or district
                    text = (text or '').strip()
                    if not text:
                        continue
                    # 國小表一列就是一校一區，換頁時剩下的半格要接回去；國中表一列是一個段落，不接。
                    if level == 'elementary' and out and not no and not name and not area:
                        out[-1][2] += '\n' + text
                    else:
                        out.append([school, district, text])
    return out


def main():
    root = Path(sys.argv[1])
    for level in ('elementary', 'junior'):
        data = rows(root / f'{level}-115.pdf', level)
        with open(root / f'{level}.csv', 'w', newline='', encoding='utf-8') as f:
            writer = csv.writer(f, lineterminator='\n')
            writer.writerow(['school', 'district', 'text'])
            writer.writerows(data)
        print(level, len(data), 'rows,', len({r[0] for r in data}), 'schools')


if __name__ == '__main__':
    main()

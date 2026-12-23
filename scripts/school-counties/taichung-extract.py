"""臺中市 115 學年度學區表 PDF → CSV（#65）。

公告是直式轉置版面：每欄一校（或一校跨多欄、每欄一個行政區），列依序為
編號、學校名稱、行政區、里鄰、（備註）、校址、電話。

用法（需要 pdfplumber，請裝在暫時的 venv，不列入專案依賴）：
  python -I scripts/school-counties/taichung-extract.py data/raw/school/taichung
讀 <目錄>/{elementary,junior}.pdf，寫同名 .csv（欄位：page,school,district,note,text）。
版面與預期不符就中止，不猜。
"""
import csv
import re
import sys
from pathlib import Path

import pdfplumber


def squash(cell):
    return re.sub(r"\s+", "", cell or "")


def carried(row):
    """合併儲存格在右側各欄是 None：沿用左邊的值。"""
    out, last = [], ""
    for cell in row:
        if cell is not None:
            last = squash(cell)
        out.append(last)
    return out


def rows_of(page_no, table):
    labels = [squash(r[0] if r[0] is not None else r[1]) for r in table]
    end = next((i for i, label in enumerate(labels) if "址" in label), None)
    if labels[0] != "編號" or end is None or end < 4:
        raise SystemExit(f"第 {page_no} 頁版面不符：{labels}")
    schools = carried(table[1])
    districts = carried(table[2])
    for i in range(3, end):
        note = "備" in squash(table[i][1])
        for col in range(2, len(table[i])):
            cell = table[i][col]
            if not squash(cell):
                continue
            # 欄中間再插一列行政區（同一欄換區）。
            if re.fullmatch(r"(?:.\s*)?.\s*區", cell.strip()):
                districts[col] = squash(cell)
                continue
            yield [page_no, schools[col], districts[col], "1" if note else "", cell]


def main(folder):
    for level in ("elementary", "junior"):
        out = []
        with pdfplumber.open(Path(folder, f"{level}.pdf")) as pdf:
            for page_no, page in enumerate(pdf.pages, 1):
                tables = page.find_tables()
                if len(tables) != 1:
                    raise SystemExit(f"{level} 第 {page_no} 頁有 {len(tables)} 個表格")
                x0, top, x1, bottom = tables[0].bbox
                outside = page.filter(
                    lambda o: o["object_type"] != "char"
                    or not (x0 <= o["x0"] <= x1 and top <= o["top"] <= bottom)
                ).extract_text()
                # 表格外只該有頁首（學年度）；其他文字代表有漏收的內容。
                rest = re.sub(r"11[45]學年度(?:國小|國民中學)學區表", "", squash(outside))
                if rest.strip("0123456789-"):
                    print(f"{level} 第 {page_no} 頁表格外文字：{rest}", file=sys.stderr)
                out.extend(rows_of(page_no, tables[0].extract()))
        with open(Path(folder, f"{level}.csv"), "w", encoding="utf-8", newline="") as f:
            writer = csv.writer(f)
            writer.writerow(["page", "school", "district", "note", "text"])
            writer.writerows(out)
        print(level, len(out), "列，", len({r[1] for r in out}), "校")


if __name__ == "__main__":
    main(sys.argv[1])

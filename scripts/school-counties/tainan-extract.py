"""臺南市學區一覽表 PDF → CSV。只把表格儲存格原樣搬出來，里鄰解析在 tainan.ts。

需要 pdfplumber（裝在暫時的 venv 即可）。用法：
    python -I scripts/school-counties/tainan-extract.py data/raw/school/tainan
讀 <目錄>/{elementary,junior}.pdf，寫 <目錄>/{elementary,junior}.csv。
"""
import csv
import pathlib
import sys

import pdfplumber


def extract(source: pathlib.Path, target: pathlib.Path) -> None:
    rows = []
    district = ""
    with pdfplumber.open(source) as pdf:
        for number, page in enumerate(pdf.pages, 1):
            tables = page.find_tables()
            if len(tables) != 1:
                raise SystemExit(f"{source} 第 {number} 頁應有 1 個表格，實得 {len(tables)}")
            for cells in tables[0].extract():
                seq, area, school, basic, shared = [(c or "").strip() for c in cells]
                if seq == "編號":
                    continue
                if seq == "備註":
                    # 備註列橫跨整列，文字在第二格。
                    rows.append([number, seq, "", "", area, ""])
                    continue
                if not (seq.isdigit() and school):
                    raise SystemExit(f"{source} 第 {number} 頁有看不懂的列：{cells}")
                district = area or district  # 區別欄是跨列合併儲存格
                rows.append([number, seq, district, school, basic, shared])
    seqs = [int(r[1]) for r in rows if r[1] != "備註"]
    if seqs != list(range(1, len(seqs) + 1)):
        raise SystemExit(f"{source} 編號不連續：{seqs}")
    with target.open("w", encoding="utf-8", newline="") as out:
        writer = csv.writer(out)
        writer.writerow(["page", "seq", "district", "school", "basic", "shared"])
        writer.writerows(rows)
    print(f"{target}: {len(seqs)} 校")


if __name__ == "__main__":
    folder = pathlib.Path(sys.argv[1])
    for level in ("elementary", "junior"):
        extract(folder / f"{level}.pdf", folder / f"{level}.csv")

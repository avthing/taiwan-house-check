#!/usr/bin/env python3
"""新竹市 115 學年度學區劃分表（PDF）→ data/raw/school/hsinchucity/districts.csv。

需要 pdfplumber（裝在任一 venv，不進專案）。在 repo 根目錄執行：
    python -I scripts/school-counties/hsinchucity-extract.py

文字版面（pdftotext）分不出每一列屬於哪所學校，這裡用表格框線切列、用欄位 x 座標切欄。
輸出欄位：level, school, full（全部里鄰，原文）, village, spec（部分里鄰的一句條件，折行已接回）。
"""
import csv
import re
import sys
from pathlib import Path

import pdfplumber

RAW = Path("data/raw/school/hsinchucity")
# 各檔的欄界 x：校名｜全部里鄰｜里名｜條件｜右框
FILES = {"elementary": ("115ps.pdf", (52, 112, 292, 328, 582)), "junior": ("115jh.pdf", (62, 122, 302, 329, 586))}


def row_lines(page, x0, x1):
    """橫跨校名欄的框線 y 座標（雙線視為一條）。"""
    ys = sorted(e["top"] for e in page.edges if e["orientation"] == "h" and e["x0"] <= x0 + 2 and e["x1"] >= x1 - 2)
    return [y for i, y in enumerate(ys) if i == 0 or y - ys[i - 1] > 3]


def cell(page, x0, x1, top, bottom):
    # 依字元起點分欄：行末的全形標點會壓過框線，用裁切會同時落在兩欄。
    inside = page.filter(lambda o: o.get("object_type") == "char" and x0 <= o["x0"] < x1 and top < o["top"] < bottom)
    lines = inside.extract_text_lines()
    return [(line["top"], re.sub(r"\s+", "", line["text"])) for line in lines]


def rows(level, name, xs):
    with pdfplumber.open(RAW / name) as pdf:
        for page in pdf.pages:
            ys = row_lines(page, xs[0], xs[1])
            for top, bottom in zip(ys, ys[1:]):
                columns = [cell(page, xs[i], xs[i + 1], top, bottom) for i in range(4)]
                school = "".join(t for _, t in columns[0]).replace("★", "")
                if not school.endswith(("小", "中", "中部", "小學")):
                    continue  # 表頭與備註
                full = "".join(t for _, t in columns[1])
                entries = []  # [village, spec]
                labels = list(columns[2])
                village = ""
                for y, text in columns[3]:
                    hit = next((label for label in labels if abs(label[0] - y) < 5), None)
                    if hit:
                        labels.remove(hit)
                        village = hit[1]
                    # 上一句沒寫完（以頓號或半個詞結尾）就接回去。
                    wrapped = entries and not hit and not re.search(r"(鄰|區|者|）|\d)$", entries[-1][1])
                    if wrapped:
                        entries[-1][1] += text
                    else:
                        if not village:
                            sys.exit(f"{name} {school}：條件「{text}」找不到里名")
                        entries.append([village, text])
                if labels:
                    sys.exit(f"{name} {school}：里名沒有對到條件 {[t for _, t in labels]}")
                for village, spec in entries or [["", ""]]:
                    yield [level, school, full, village, spec]


def main():
    out = [row for level, (name, xs) in FILES.items() for row in rows(level, name, xs)]
    with open(RAW / "districts.csv", "w", encoding="utf-8", newline="") as handle:
        writer = csv.writer(handle)
        writer.writerow(["level", "school", "full", "village", "spec"])
        writer.writerows(out)
    print(f"{len(out)} 列 → {RAW / 'districts.csv'}")


main()

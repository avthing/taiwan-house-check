#!/usr/bin/env python3
"""自 Geofabrik 全臺 PBF 擷取轉運站補充檔（2026-12-11 交通分擴大）。

口徑：amenity=bus_station（282 筆）＋ public_transport=station 補漏
（bus=yes 或名稱含「轉運」／「客運站」而 amenity 非 bus_station 者，8 筆；
小港／後壁／新市／林鳳營轉運站靠此補漏，只用 amenity 會漏）。
座標：node 直接取、way 取節點質心、relation 取 outer 成員質心。
輸出為生活設施補充檔格式（kind=amenity、value=bus_station），
供 build-poi-layers 分類進 poi-transfer-stations；明顯誤標與無名點
在 classifyAmenityFeature 剔除（口徑 B），不在此處過濾，保留原始全集。

OSM 登錄不完整：三鶯、鳳山、南港轉運站東站、平實、民生、仁德、善化、
豐原轉運中心等未登錄，介面須標示收錄範圍，缺漏不代表不存在。

用法（需 pyosmium：pip install osmium）：
  python3 scripts/extract-bus-stations-osm.py <taiwan-latest.osm.pbf> <輸出 geojson>
產出後放至 data/raw/poi/2026-12-07/bus-stations-supplement.geojson，
assemble 會 staging 進各市 poi-raw。
授權：OpenStreetMap ODbL-1.0，須顯名 OpenStreetMap contributors。
"""
import json
import sys
import time
from collections import Counter

import osmium

pbf, out = sys.argv[1], sys.argv[2]
t0 = time.time()
features = []
pending = []
counts = Counter()


def is_main(tags):
    name = (tags.get("name") or "").strip()
    if tags.get("amenity") == "bus_station":
        return True
    if tags.get("public_transport") == "station" and (
        tags.get("bus") == "yes" or "轉運" in name or "客運站" in name
    ):
        return True
    return False


def feat(tags, lon, lat):
    name = (tags.get("name") or tags.get("name:zh-Hant") or "").strip()
    return {
        "type": "Feature",
        "properties": {"name": name, "kind": "amenity", "value": "bus_station"},
        "geometry": {"type": "Point", "coordinates": [round(lon, 6), round(lat, 6)]},
    }


fp = (
    osmium.FileProcessor(pbf)
    .with_filter(osmium.filter.TagFilter(("amenity", "bus_station"), ("public_transport", "station")))
    .with_locations()
)
for obj in fp:
    tags = dict(obj.tags)
    if not is_main(tags):
        continue
    otype = {"n": "node", "w": "way", "r": "relation"}[obj.type_str()]
    counts[otype] += 1
    if otype == "node":
        if obj.location.valid():
            features.append(feat(tags, obj.location.lon, obj.location.lat))
    elif otype == "way":
        pts = [(n.location.lon, n.location.lat) for n in obj.nodes if n.location.valid()]
        if pts:
            features.append(feat(tags, sum(p[0] for p in pts) / len(pts), sum(p[1] for p in pts) / len(pts)))
    elif otype == "relation":
        pending.append((tags, [(m.ref, m.role) for m in obj.members if m.type == "w"],
                        [m.ref for m in obj.members if m.type == "n"]))
print("pass1", round(time.time() - t0, 1), dict(counts), "features", len(features), "pending rel", len(pending), flush=True)

if pending:
    wanted_ways = set()
    wanted_nodes = set()
    for _t, wr, nr in pending:
        wanted_ways.update(r for r, _ in wr)
        wanted_nodes.update(nr)
    wc = {}
    nc = {}
    fp3 = (
        osmium.FileProcessor(pbf)
        .with_filter(osmium.filter.EntityFilter(osmium.osm.NODE | osmium.osm.WAY))
        .with_locations()
    )
    for obj in fp3:
        if obj.is_node():
            if obj.id in wanted_nodes and obj.location.valid():
                nc[obj.id] = (obj.location.lon, obj.location.lat)
        elif obj.is_way() and obj.id in wanted_ways:
            pts = [(n.location.lon, n.location.lat) for n in obj.nodes if n.location.valid()]
            if pts:
                wc[obj.id] = (sum(p[0] for p in pts) / len(pts), sum(p[1] for p in pts) / len(pts))
    for tags, wr, nr in pending:
        outer = [wc[r] for r, role in wr if role in ("outer", "") and r in wc]
        pts = outer or [wc[r] for r, _ in wr if r in wc] or [nc[r] for r in nr if r in nc]
        if pts:
            features.append(feat(tags, sum(p[0] for p in pts) / len(pts), sum(p[1] for p in pts) / len(pts)))

doc = {
    "type": "FeatureCollection",
    "metadata": {
        "source": "OpenStreetMap（ODbL-1.0，Geofabrik taiwan-latest.osm.pbf）",
        "extractedAt": "2026-12-11",
        "criteria": "amenity=bus_station + public_transport=station 補漏（bus=yes 或名稱含轉運／客運站）",
    },
    "features": features,
}
with open(out, "w", encoding="utf-8") as fh:
    json.dump(doc, fh, ensure_ascii=False)
print("wrote", out, len(features), "features in", round(time.time() - t0, 1), "s")

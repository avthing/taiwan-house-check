/**
 * 學區圖層（#98）：由門牌點位推算學區分區。
 * 作法：門牌點灌進方格（多數決）→ 向外擴一小段距離 → 清掉碎塊 → 沿格線描出多邊形（切角讓階梯變斜線）。
 * 輸出只有校名、需確認與配色序號，不含里、鄰、門牌。分區為示意，不是官方界線。
 */
import { mkdir, rm, writeFile } from 'node:fs/promises';
import path from 'node:path';
import { validateManifest, type LayerEntry } from '../worker/manifest.ts';
import {
  loadTaipeiAddressLookup,
  resolveBuildingSchools,
  type AddressCoordEntry,
  type AddressLookupOptions,
} from './build-price-points.ts';
import type { SchoolLevel, SchoolMatch, SchoolRule } from '../src/schoolDistrictTypes.ts';

/** 方格邊長（公尺）。 */
const CELL_M = 25;
/** 離最近門牌超過這個距離就留白（山區、水域、大型公園）。 */
const REACH_M = 120;
/** 小於這個格數的碎塊併入鄰區（10 格約 0.6 公頃）。 */
const MIN_CELLS = 10;
/** 被分區包住、小於這個格數的空洞直接補起來（40 格約 2.5 公頃）。 */
const MIN_HOLE_CELLS = 40;
/** 小於這個格數（約 15 公頃）的區塊不放校名（該校名最大的區塊除外）。孤立一戶擴出來就有 70 多格。 */
const MIN_NAME_CELLS = 240;
const PALETTE_SIZE = 8;
const M_PER_DEG_LAT = 110_800;

export type ZonePoint = { lng: number; lat: number; district: string; schools: SchoolMatch[] };

type Position = [number, number];
export type ZoneFeature = {
  type: 'Feature';
  properties:
    | { kind: 'zone'; label: string; freeLabel: string; needsConfirm: boolean; value: number }
    | { kind: 'boundary' }
    | { kind: 'name'; label: string };
  geometry:
    | { type: 'Polygon'; coordinates: Position[][] }
    | { type: 'MultiPolygon'; coordinates: Position[][][] }
    | { type: 'MultiLineString'; coordinates: Position[][] }
    | { type: 'Point'; coordinates: Position };
};
export type ZoneCollection = { type: 'FeatureCollection'; features: ZoneFeature[] };

type Zone = { label: string; freeLabel: string; needsConfirm: boolean };

/** 基本＋共同學區為 label，自由學區另列。 */
export function zoneOf(schools: readonly SchoolMatch[]): Zone {
  const names = (free: boolean) =>
    schools.filter((s) => (s.kind === 'free') === free).map((s) => s.name).sort().join('／');
  return { label: names(false), freeLabel: names(true), needsConfirm: schools.some((s) => s.needsConfirm) };
}

const NEIGHBORS = [[1, 0], [-1, 0], [0, 1], [0, -1]] as const;

/** 單一學制的分區。沒有任何學校的點佔住它的位置（留白），不讓鄰區漫過去。 */
export function buildZoneCollection(points: readonly ZonePoint[]): ZoneCollection {
  if (points.length === 0) return { type: 'FeatureCollection', features: [] };
  let minLng = Infinity, minLat = Infinity, maxLng = -Infinity, maxLat = -Infinity;
  for (const p of points) {
    minLng = Math.min(minLng, p.lng);
    maxLng = Math.max(maxLng, p.lng);
    minLat = Math.min(minLat, p.lat);
    maxLat = Math.max(maxLat, p.lat);
  }
  const dLat = CELL_M / M_PER_DEG_LAT;
  const dLng = CELL_M / (111_320 * Math.cos((((minLat + maxLat) / 2) * Math.PI) / 180));
  const reach = Math.ceil(REACH_M / CELL_M);
  const pad = reach + 2;
  const x0 = minLng - pad * dLng;
  const y0 = minLat - pad * dLat;
  const w = Math.floor((maxLng - x0) / dLng) + pad + 1;
  const h = Math.floor((maxLat - y0) / dLat) + pad + 1;

  // zones[0] 是留白。
  const zones: Zone[] = [{ label: '', freeLabel: '', needsConfirm: false }];
  const zoneIds = new Map<string, number>();
  const votes = new Map<number, Map<number, number>>();
  for (const p of points) {
    const zone = zoneOf(p.schools);
    let id = 0;
    if (zone.label || zone.freeLabel) {
      const key = JSON.stringify(zone);
      id = zoneIds.get(key) ?? 0;
      if (!id) {
        id = zones.push(zone) - 1;
        zoneIds.set(key, id);
      }
    }
    const cell = Math.floor((p.lat - y0) / dLat) * w + Math.floor((p.lng - x0) / dLng);
    const count = votes.get(cell) ?? new Map<number, number>();
    count.set(id, (count.get(id) ?? 0) + 1);
    votes.set(cell, count);
  }

  // 多數決後向外擴到 REACH_M。-1＝尚未指定。
  const grid = new Int32Array(w * h).fill(-1);
  const distance = new Float32Array(w * h).fill(Infinity);
  const offsets: Array<[number, number, number]> = [];
  for (let dy = -reach; dy <= reach; dy += 1) {
    for (let dx = -reach; dx <= reach; dx += 1) {
      const d = Math.hypot(dx, dy) * CELL_M;
      if (d <= REACH_M) offsets.push([dx, dy, d]);
    }
  }
  for (const [cell, count] of votes) {
    const [best] = [...count].reduce((a, b) => (b[1] > a[1] ? b : a));
    for (const [dx, dy, d] of offsets) {
      const other = cell + dy * w + dx;
      if (d < distance[other]!) {
        distance[other] = d;
        grid[other] = best;
      }
    }
  }
  for (let i = 0; i < grid.length; i += 1) if (grid[i] === -1) grid[i] = 0;

  /** 4 連通區塊；key 相同且相鄰者同一塊。 */
  const components = (keyOf: (id: number) => number) => {
    const comp = new Int32Array(w * h).fill(-1);
    const list: Array<{ key: number; cells: number[] }> = [];
    for (let start = 0; start < comp.length; start += 1) {
      if (comp[start] !== -1) continue;
      const key = keyOf(grid[start]!);
      const cells = [start];
      comp[start] = list.length;
      for (let i = 0; i < cells.length; i += 1) {
        const x = cells[i]! % w;
        const y = (cells[i]! - x) / w;
        for (const [dx, dy] of NEIGHBORS) {
          const nx = x + dx, ny = y + dy;
          if (nx < 0 || ny < 0 || nx >= w || ny >= h) continue;
          const n = ny * w + nx;
          if (comp[n] === -1 && keyOf(grid[n]!) === key) {
            comp[n] = list.length;
            cells.push(n);
          }
        }
      }
      list.push({ key, cells });
    }
    return { comp, list };
  };

  // 清碎塊與小空洞：併入接觸邊最長的鄰區。跑兩輪讓併完後仍零碎者再併一次。
  for (let round = 0; round < 2; round += 1) {
    const { list } = components((id) => id);
    for (const { key, cells } of list) {
      if (cells.length >= (key === 0 ? MIN_HOLE_CELLS : MIN_CELLS)) continue;
      const touch = new Map<number, number>();
      for (const c of cells) {
        for (const n of [c - 1, c + 1, c - w, c + w]) {
          const id = grid[n] ?? 0;
          if (id !== key) touch.set(id, (touch.get(id) ?? 0) + 1);
        }
      }
      // 孤立在留白中的碎塊（鄉間少數幾戶）保留；只有單一格才丟掉。
      const filled = [...touch].filter(([id]) => id !== 0);
      if (key !== 0 && !filled.length && cells.length > 1) continue;
      if (!touch.size) continue;
      const [to] = (filled.length ? filled : [...touch]).reduce((a, b) => (b[1] > a[1] ? b : a));
      for (const c of cells) grid[c] = to;
    }
  }

  // ── 描邊 ────────────────────────────────────────────────
  // 格點 (x, y) 編號為 y * (w + 1) + x。
  const vw = w + 1;
  const at = (x: number, y: number) => (x < 0 || y < 0 || x >= w || y >= h ? 0 : grid[y * w + x]!);
  /** 格點周圍四條單位邊中，兩側不同區的條數。2 以外是交會點，不可切掉。 */
  const degree = (v: number) => {
    const x = v % vw, y = (v - x) / vw;
    const a = at(x - 1, y - 1), b = at(x, y - 1), c = at(x - 1, y), d = at(x, y);
    return Number(a !== b) + Number(c !== d) + Number(a !== c) + Number(b !== d);
  };
  const round5 = (n: number) => Math.round(n * 1e5) / 1e5;
  const position = (gx: number, gy: number): Position => [round5(x0 + gx * dLng), round5(y0 + gy * dLat)];

  /** 格點序列 → 座標：每條單位邊取中點，只保留交會點，最後拿掉共線的點。 */
  const trace = (verts: number[], closed: boolean): Position[] => {
    const raw: Array<[number, number]> = [];
    const push = (v: number) => raw.push([v % vw, Math.floor(v / vw)]);
    const edges = closed ? verts.length : verts.length - 1;
    if (!closed) push(verts[0]!);
    for (let i = 0; i < edges; i += 1) {
      const a = verts[i]!, b = verts[(i + 1) % verts.length]!;
      raw.push([((a % vw) + (b % vw)) / 2, (Math.floor(a / vw) + Math.floor(b / vw)) / 2]);
      if (degree(b) !== 2 && (closed || i < edges - 1)) push(b);
    }
    if (!closed) push(verts.at(-1)!);
    const straight = (a: [number, number], b: [number, number], c: [number, number]) =>
      (b[0] - a[0]) * (c[1] - b[1]) === (b[1] - a[1]) * (c[0] - b[0]);
    const kept = raw.filter((p, i) => {
      if (!closed && (i === 0 || i === raw.length - 1)) return true;
      return !straight(raw[(i - 1 + raw.length) % raw.length]!, p, raw[(i + 1) % raw.length]!);
    });
    const out = kept.map(([x, y]) => position(x, y));
    if (closed) out.push(out[0]!);
    return out;
  };

  /** 一個連通區塊的環：外環逆時針、洞順時針（內部永遠在行進方向左側）。 */
  const rings = (cells: number[], comp: Int32Array, self: number): Position[][] => {
    const next = new Map<number, number[]>();
    const edge = (a: number, b: number) => {
      const list = next.get(a);
      if (list) list.push(b);
      else next.set(a, [b]);
    };
    for (const c of cells) {
      const x = c % w, y = (c - x) / w, v = y * vw + x;
      const outside = (nx: number, ny: number) => nx < 0 || ny < 0 || nx >= w || ny >= h || comp[ny * w + nx] !== self;
      if (outside(x, y - 1)) edge(v, v + 1);
      if (outside(x + 1, y)) edge(v + 1, v + vw + 1);
      if (outside(x, y + 1)) edge(v + vw + 1, v + vw);
      if (outside(x - 1, y)) edge(v + vw, v);
    }
    const found: Array<{ area: number; verts: number[] }> = [];
    for (const [start, starts] of next) {
      while (starts.length) {
        const verts = [start];
        let prev = start;
        let cur = starts.pop()!;
        while (cur !== start) {
          verts.push(cur);
          const options = next.get(cur)!;
          // 對角相接處一律右轉，外環與洞才不會串成自我接觸的一個環。
          let pick = 0;
          if (options.length > 1) {
            const right = { [1]: -vw, [vw]: 1, [-1]: vw, [-vw]: -1 }[cur - prev]!;
            pick = Math.max(0, options.indexOf(cur + right));
          }
          prev = cur;
          [cur] = options.splice(pick, 1) as [number];
        }
        let area = 0;
        for (let i = 0; i < verts.length; i += 1) {
          const a = verts[i]!, b = verts[(i + 1) % verts.length]!;
          area += (a % vw) * Math.floor(b / vw) - (b % vw) * Math.floor(a / vw);
        }
        found.push({ area, verts });
      }
    }
    return found.sort((a, b) => b.area - a.area).map((r) => trace(r.verts, true));
  };

  // 校名組合（不分需確認）：配色、交界線與文字都以它為單位。
  const labelIds = new Map<string, number>();
  const labelOf = zones.map((z, id) => {
    if (id === 0) return 0;
    const key = `${z.label}|${z.freeLabel}`;
    if (!labelIds.has(key)) labelIds.set(key, labelIds.size + 1);
    return labelIds.get(key)!;
  });

  // 交界邊與相鄰關係。
  const borders = new Map<number, number[]>();
  const adjacent = Array.from({ length: labelIds.size + 1 }, () => new Set<number>());
  const link = (a: number, b: number) => {
    for (const [from, to] of [[a, b], [b, a]] as const) {
      const list = borders.get(from);
      if (list) list.push(to);
      else borders.set(from, [to]);
    }
  };
  for (let y = 0; y < h - 1; y += 1) {
    for (let x = 0; x < w - 1; x += 1) {
      const a = labelOf[grid[y * w + x]!]!;
      if (!a) continue;
      for (const [b, from, to] of [
        [labelOf[grid[y * w + x + 1]!]!, y * vw + x + 1, (y + 1) * vw + x + 1],
        [labelOf[grid[(y + 1) * w + x]!]!, (y + 1) * vw + x, (y + 1) * vw + x + 1],
      ] as const) {
        if (!b || a === b) continue;
        adjacent[a]!.add(b);
        adjacent[b]!.add(a);
        link(from, to);
      }
    }
  }

  // 貪婪配色：避開鄰居用過的顏色，同分取目前最少用的。
  const color = new Array<number>(labelIds.size + 1).fill(-1);
  const used = new Array<number>(PALETTE_SIZE).fill(0);
  const order = [...color.keys()].slice(1).sort((a, b) => adjacent[b]!.size - adjacent[a]!.size);
  for (const id of order) {
    const clash = new Array<number>(PALETTE_SIZE).fill(0);
    for (const n of adjacent[id]!) if (color[n]! >= 0) clash[color[n]!]! += 1;
    let best = 0;
    for (let c = 1; c < PALETTE_SIZE; c += 1) {
      if (clash[c]! < clash[best]! || (clash[c] === clash[best] && used[c]! < used[best]!)) best = c;
    }
    color[id] = best;
    used[best]! += 1;
  }

  const features: ZoneFeature[] = [];
  const parts = components((id) => id);
  const polygons = new Map<number, Position[][][]>();
  parts.list.forEach(({ key, cells }, index) => {
    if (!key) return;
    const list = polygons.get(key) ?? [];
    list.push(rings(cells, parts.comp, index));
    polygons.set(key, list);
  });
  for (const [id, list] of polygons) {
    features.push({
      type: 'Feature',
      properties: { kind: 'zone', ...zones[id]!, value: color[labelOf[id]!]! },
      geometry: list.length === 1 ? { type: 'Polygon', coordinates: list[0]! } : { type: 'MultiPolygon', coordinates: list },
    });
  }

  // 交界線：從交會點出發串成折線，剩下的是封閉迴圈。
  const lines: Position[][] = [];
  const isEnd = (v: number) => borders.get(v)!.length !== 2 || degree(v) !== 2;
  const take = (a: number, b: number) => {
    borders.get(a)!.splice(borders.get(a)!.indexOf(b), 1);
    borders.get(b)!.splice(borders.get(b)!.indexOf(a), 1);
  };
  const ends = new Set([...borders.keys()].filter(isEnd));
  const walk = (start: number) => {
    while (borders.get(start)!.length) {
      const verts = [start];
      let cur = start;
      do {
        const to = borders.get(cur)![0]!;
        take(cur, to);
        verts.push(to);
        cur = to;
      } while (!ends.has(cur) && cur !== start);
      const loop = cur === start && !ends.has(start);
      if (loop) verts.pop();
      lines.push(trace(verts, loop));
    }
  };
  for (const v of ends) walk(v);
  for (const v of borders.keys()) walk(v);
  if (lines.length) {
    features.push({ type: 'Feature', properties: { kind: 'boundary' }, geometry: { type: 'MultiLineString', coordinates: lines } });
  }

  // 校名位置：區塊內離邊界最遠的格子。大區塊排前面，文字避讓時優先顯示。
  const regions = components((id) => labelOf[id]!);
  const largest = new Map<number, number>();
  for (const { key, cells } of regions.list) largest.set(key, Math.max(largest.get(key) ?? 0, cells.length));
  const named = regions.list
    .map((region, index) => ({ ...region, index }))
    .filter(({ key, cells }) => key && (cells.length >= MIN_NAME_CELLS || cells.length === largest.get(key)))
    .sort((a, b) => b.cells.length - a.cells.length);
  const depth = new Int32Array(w * h);
  for (const { cells, index } of named) {
    let frontier = cells.filter((c) => [c - 1, c + 1, c - w, c + w].some((n) => regions.comp[n] !== index));
    for (const c of frontier) depth[c] = 1;
    let last = frontier;
    for (let d = 2; frontier.length; d += 1) {
      last = frontier;
      const grow: number[] = [];
      for (const c of frontier) {
        for (const n of [c - 1, c + 1, c - w, c + w]) {
          if (regions.comp[n] === index && !depth[n]) {
            depth[n] = d;
            grow.push(n);
          }
        }
      }
      frontier = grow;
    }
    const cell = last[Math.floor(last.length / 2)]!;
    const id = grid[cell]!;
    const label = zones[id]!.label || `${zones[id]!.freeLabel}（自由）`;
    features.push({
      type: 'Feature',
      properties: { kind: 'name', label },
      geometry: { type: 'Point', coordinates: position((cell % w) + 0.5, Math.floor(cell / w) + 0.5) },
    });
  }

  return { type: 'FeatureCollection', features };
}

// ── 一致率（TC-25） ─────────────────────────────────────────

function inRing([x, y]: Position, ring: Position[]): boolean {
  let inside = false;
  for (let i = 0, j = ring.length - 1; i < ring.length; j = i, i += 1) {
    const [xi, yi] = ring[i]!, [xj, yj] = ring[j]!;
    if ((yi > y) !== (yj > y) && x < ((xj - xi) * (y - yi)) / (yj - yi) + xi) inside = !inside;
  }
  return inside;
}

/** 回傳座標落在哪個 zone；留白回 undefined。 */
export function zoneLocator(collection: ZoneCollection) {
  const parts = collection.features.flatMap(({ properties, geometry }) => {
    if (properties.kind !== 'zone') return [];
    const polygons = geometry.type === 'Polygon' ? [geometry.coordinates] : geometry.type === 'MultiPolygon' ? geometry.coordinates : [];
    return polygons.map((rings) => {
      const xs = rings[0]!.map((p) => p[0]), ys = rings[0]!.map((p) => p[1]);
      const box = [xs.reduce((a, b) => Math.min(a, b)), ys.reduce((a, b) => Math.min(a, b)), xs.reduce((a, b) => Math.max(a, b)), ys.reduce((a, b) => Math.max(a, b))] as const;
      return { properties, rings, box };
    });
  });
  return (point: Position) =>
    parts.find(({ rings, box: [x1, y1, x2, y2] }) =>
      point[0] >= x1 && point[0] <= x2 && point[1] >= y1 && point[1] <= y2 &&
      inRing(point, rings[0]!) && !rings.slice(1).some((hole) => inRing(point, hole)))?.properties;
}

export type ZoneAgreement = {
  sampled: number;
  rate: number;
  blank: number;
  byDistrict: Record<string, { sampled: number; rate: number }>;
};

/** 等距抽樣有學區資料的門牌點，比對落點區塊的校名（含自由學區）。 */
export function zoneAgreement(points: readonly ZonePoint[], collection: ZoneCollection, sample = 20_000): ZoneAgreement {
  const locate = zoneLocator(collection);
  const known = points.filter((p) => p.schools.length > 0);
  const step = Math.max(1, known.length / sample);
  const counts = new Map<string, [number, number]>();
  let sampled = 0, hit = 0, blank = 0;
  for (let i = 0; i < known.length; i += step) {
    const p = known[Math.floor(i)]!;
    const want = zoneOf(p.schools);
    const got = locate([p.lng, p.lat]);
    const same = got?.label === want.label && got.freeLabel === want.freeLabel;
    const count = counts.get(p.district) ?? [0, 0];
    count[0] += 1;
    count[1] += Number(same);
    counts.set(p.district, count);
    sampled += 1;
    hit += Number(same);
    blank += Number(!got);
  }
  const rate = (a: number, b: number) => Math.round((a / b) * 10_000) / 100;
  return {
    sampled,
    rate: rate(hit, sampled),
    blank,
    byDistrict: Object.fromEntries([...counts].map(([d, [n, ok]]) => [d, { sampled: n, rate: rate(ok, n) }])),
  };
}

// ── 資料包輸出 ─────────────────────────────────────────────

export type ZoneSource = LayerEntry['sources'][number];

const SCHOOL_SOURCES: ZoneSource[] = [
  ['臺北市政府教育局 臺北市國民中小學學區（資料集 121151）', '121151'],
  ['新北市政府教育局 新北市國民小學學區（資料集 124829）', '124829'],
  ['新北市政府教育局 新北市國民中學學區（資料集 172893）', '172893'],
].map(([sourceName, dataset]) => ({
  sourceName: sourceName!,
  sourceUrl: `https://data.gov.tw/dataset/${dataset}`,
  licenseId: 'OGDL-Taiwan-1.0',
  licenseUrl: 'https://data.gov.tw/license',
  sourceUpdatedAt: null,
  sourceVersion: '115 學年度',
}));

const LEVELS: ReadonlyArray<[SchoolLevel, string]> = [['elementary', '國小學區'], ['junior', '國中學區']];

export function schoolZonePoints(
  exactMap: ReadonlyMap<string, AddressCoordEntry>,
  rules: readonly SchoolRule[],
  year: number,
  cityName: string,
): Record<SchoolLevel, ZonePoint[]> {
  const result: Record<SchoolLevel, ZonePoint[]> = { elementary: [], junior: [] };
  const cache = new Map<string, ReturnType<typeof resolveBuildingSchools>>();
  for (const { lng, lat, canonicalAddress, places } of exactMap.values()) {
    const district = canonicalAddress.slice(cityName.length, cityName.length + 3);
    const key = JSON.stringify([district, ...[...(places ?? [])].map(([v, lins]) => [v, ...lins])]);
    let schools = cache.get(key);
    if (!schools) {
      schools = resolveBuildingSchools(rules, district, places, year);
      cache.set(key, schools);
    }
    for (const [level] of LEVELS) result[level].push({ lng, lat, district, schools: schools[level] });
  }
  return result;
}

export type SchoolZoneOptions = {
  releaseDataDir: string;
  releaseId: string;
  cityName: string;
  doorplatePath: string;
  lookupOptions?: AddressLookupOptions;
  schools: { rules: readonly SchoolRule[]; year: number } | undefined;
  /** 門牌資料來源（與 address-search 圖層相同）。 */
  addressSource: ZoneSource;
};

/** 寫出 school-zones/{elementary,junior}.geojson，回傳 manifest 圖層與一致率；沒有學區表時什麼都不輸出。 */
export async function writeSchoolZones(options: SchoolZoneOptions) {
  const { releaseDataDir, releaseId, cityName, schools } = options;
  const dir = path.join(releaseDataDir, 'school-zones');
  await rm(dir, { recursive: true, force: true });
  const layers: LayerEntry[] = [];
  const stats: Partial<Record<SchoolLevel, { zones: number; polygons: number; names: number; bytes: number; agreement: ZoneAgreement }>> = {};
  if (!schools) return { layers, stats };

  const { exactMap } = await loadTaipeiAddressLookup(path.resolve(options.doorplatePath), options.lookupOptions);
  const points = schoolZonePoints(exactMap, schools.rules, schools.year, cityName);
  await mkdir(dir, { recursive: true });
  for (const [level, title] of LEVELS) {
    const collection = buildZoneCollection(points[level]);
    const text = `${JSON.stringify(collection)}\n`;
    await writeFile(path.join(dir, `${level}.geojson`), text);
    const zones = collection.features.filter((f) => f.properties.kind === 'zone');
    stats[level] = {
      zones: zones.length,
      polygons: zones.reduce((n, f) => n + (f.geometry.type === 'MultiPolygon' ? f.geometry.coordinates.length : 1), 0),
      names: collection.features.filter((f) => f.properties.kind === 'name').length,
      bytes: Buffer.byteLength(text),
      agreement: zoneAgreement(points[level], collection),
    };
    layers.push({
      id: `school-${level}`,
      title,
      group: 'boundary',
      dataUrl: `/data/${releaseId}/school-zones/${level}.geojson`,
      status: 'available',
      reason: null,
      usageNotice: '分區由門牌里鄰推估，僅為示意、非官方界線；設籍不代表一定能入學，請以教育局公告為準。',
      coverage: {
        area: cityName,
        includedCategories: [`${schools.year} 學年度${title}（基本、共同、自由學區）`],
        excludedCategories: ['官方界線', '遠離門牌的山區與水域'],
        notes: `${schools.year} 學年度。`,
      },
      importedAt: '2026-12-23T00:00:00+08:00',
      serviceType: 'static',
      sources: [...SCHOOL_SOURCES, options.addressSource],
    });
  }
  return { layers, stats };
}

/** 把學區圖層寫進既有 manifest（同 id 取代），放在逐棟成交之後。 */
export function upsertZoneLayers(manifest: unknown, layers: readonly LayerEntry[]) {
  const { releaseId, layers: existing } = manifest as { releaseId: string; layers: LayerEntry[] };
  const kept = existing.filter((l) => !layers.some((added) => added.id === l.id));
  const index = kept.findIndex((l) => l.id === 'price-points');
  const at = index < 0 ? kept.length : index;
  const next = { ...(manifest as object), layers: [...kept.slice(0, at), ...layers, ...kept.slice(at)] };
  if (!validateManifest(next, releaseId)) throw new Error('加入學區圖層後的 manifest.json 未通過 validateManifest 驗證。');
  return next;
}

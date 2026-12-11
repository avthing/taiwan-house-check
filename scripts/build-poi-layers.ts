import { createHash } from 'node:crypto';
import { access, mkdir, open, readFile, writeFile } from 'node:fs/promises';
import path from 'node:path';
import { pathToFileURL } from 'node:url';
import { TextDecoder } from 'node:util';
import { gunzipSync } from 'node:zlib';
import { PMTiles } from 'pmtiles';
import { TAIPEI_DISTRICTS, parseCsvRecords } from './aggregate-district-prices.ts';
import { loadTaipeiAddressLookup, lookupExactAddressCoord, parseTransactionAddressToHouseNumber } from './build-price-points.ts';
import type { AddressLookupOptions } from './build-price-points.ts';
import {
  TAIPEI_COUNTY_NAMES,
  pointInRing as ringContainsPoint,
  readTaipeiDistrictBoundaries,
} from './read-taipei-districts.ts';
import type { DistrictBoundary } from './read-taipei-districts.ts';

export type PoiFeature = {
  type: 'Feature';
  properties: {
    id: string;
    name: string;
    subcategory: string;
    iconKey: string;
    source: string;
    updatedAt: string;
  };
  geometry: {
    type: 'Point';
    coordinates: [number, number];
  };
};

export type PoiGeoJson = {
  type: 'FeatureCollection';
  metadata: {
    layerId: string;
    count: number;
    source: string;
    updatedAt: string;
  };
  features: PoiFeature[];
};

export type PoiLayerBuildSummary = {
  layerId: string;
  filename: string;
  rawCount: number;
  taipeiCount: number;
  bytes: number;
  subcategories: Record<string, number>;
};

const TAIPEI_BBOX = { minLng: 121.45, maxLng: 121.67, minLat: 24.95, maxLat: 25.22 };
export const NEWTAIPEI_BBOX = { minLng: 121.25, maxLng: 122.04, minLat: 24.64, maxLat: 25.33 };
export const TAOYUAN_BBOX = { minLng: 120.95, maxLng: 121.51, minLat: 24.56, maxLat: 25.16 };
export const TAICHUNG_BBOX = { minLng: 120.44, maxLng: 121.47, minLat: 23.98, maxLat: 24.46 };
export const TAINAN_BBOX = { minLng: 120.0, maxLng: 120.68, minLat: 22.86, maxLat: 23.44 };
export const KAOHSIUNG_BBOX = { minLng: 120.15, maxLng: 121.07, minLat: 22.44, maxLat: 23.5 };
export const HSINCHU_CITY_BBOX = { minLng: 120.86, maxLng: 121.05, minLat: 24.7, maxLat: 24.87 };
export const HSINCHU_COUNTY_BBOX = { minLng: 120.91, maxLng: 121.43, minLat: 24.41, maxLat: 24.96 };
export const KEELUNG_BBOX = { minLng: 121.6, maxLng: 121.84, minLat: 25.03, maxLat: 25.2 };

export type PoiCityBbox = { minLng: number; maxLng: number; minLat: number; maxLat: number };

function pointInTaipei(
  lng: number,
  lat: number,
  districtPolygons: readonly DistrictBoundary[],
  bbox: PoiCityBbox = TAIPEI_BBOX,
): boolean {
  if (lng < bbox.minLng || lng > bbox.maxLng || lat < bbox.minLat || lat > bbox.maxLat) {
    return false;
  }
  for (const d of districtPolygons) {
    if (lng < d.bbox[0] || lng > d.bbox[2] || lat < d.bbox[1] || lat > d.bbox[3]) continue;
    for (const poly of d.geometry.coordinates) {
      if (poly.length === 0) continue;
      if (!ringContainsPoint([lng, lat], poly[0])) continue;
      let inHole = false;
      for (let h = 1; h < poly.length; h += 1) {
        if (ringContainsPoint([lng, lat], poly[h])) {
          inHole = true;
          break;
        }
      }
      if (!inHole) return true;
    }
  }
  return false;
}

/** 保留設施名稱，移除來源名稱中夾帶的門牌與電話。 */
export function sanitizeFacilityName(raw: string, fallback: string): string {
  const cleaned = raw
    .replace(/\s+/g, ' ')
    .replace(/(?:[臺台]北市|新北市)?[\p{Script=Han}]{1,4}[區鄉鎮][\p{Script=Han}]{1,12}[路街道][\p{Script=Han}\d]{0,12}?\d+號(?:[\p{Script=Han}\d]{0,8}[樓室])?/gu, '')
    .replace(/([路街道](?:[一二三四五六七八九十0-9０-９]+段)?)\s*(?:[0-9０-９]+巷\s*)?(?:[0-9０-９]+弄\s*)?[0-9０-９]+(?:[-－_之][0-9０-９]+)?號(?:之[0-9０-９]+)?(?:[0-9０-９]+樓)?(?:前|旁|[東西南北]側)?/gu, '$1')
    .replace(/(?<![0-9０-９])(?:[0０][9９][0-9０-９]{2}[-－ ]?[0-9０-９]{3}[-－ ]?[0-9０-９]{3}|[0０][2-8２-８][0-9０-９]?[-－ ][0-9０-９]{3,4}[-－ ]?[0-9０-９]{4})(?![0-9０-９])/gu, '')
    .replace(/[()（）]\s*[()（）]/g, '')
    .trim();
  return cleaned || fallback;
}

function makePoiId(layerId: string, name: string, lng: number, lat: number): string {
  return createHash('sha256')
    .update(`${layerId}|${name}|${lng.toFixed(5)}|${lat.toFixed(5)}`)
    .digest('hex')
    .slice(0, 14);
}

/**
 * 底圖 pois 圖層 kind → 嫌惡設施子類別對照（2026-12-09 補齊盤點）：
 * 變電所（kind substation 或 industrial 名稱含變電所）、殯葬（火化場／殯儀館／葬儀社／公墓）、
 * 焚化／廢棄物、矯正機關（prison）、機場（aerodrome）。
 * 高壓電塔、污水處理廠、垃圾掩埋場、瓦斯儲槽、納骨塔不在底圖 pois kind 內，改由 Geofabrik PBF 補充擷取。
 */
export function classifyNimbyKind(kind: string, name: string): { subcategory: string; iconKey: string } | null {
  if (kind === 'substation' || (kind === 'industrial' && name.includes('變電所'))) {
    return { subcategory: '變電所', iconKey: 'substation' };
  }
  if (
    kind === 'crematorium' ||
    kind === 'funeral_hall' ||
    kind === 'funeral_directors' ||
    kind === 'cemetery' ||
    kind === 'grave_yard' ||
    name.includes('殯儀館') ||
    name.includes('火化場')
  ) {
    return { subcategory: '殯葬設施', iconKey: 'funeral' };
  }
  if (kind === 'waste_transfer_station' || kind === 'waste_disposal' || name.includes('焚化')) {
    return { subcategory: '焚化／廢棄物場', iconKey: 'waste' };
  }
  if (kind === 'prison') {
    return { subcategory: '矯正機關', iconKey: 'prison' };
  }
  if (kind === 'aerodrome') {
    return { subcategory: '機場', iconKey: 'airport' };
  }
  return null;
}

/** Geofabrik PBF 生活設施補充擷取的原始屬性（extract-amenities-osm.py 產出，未分類）。 */
export type AmenityRawProps = {
  name?: string;
  kind?: string;
  value?: string;
  access?: string;
  network?: string;
  operator?: string;
  station?: string;
  ref?: string;
};

export type AmenityClassification = {
  layerId: string;
  subcategory: string;
  iconKey: string;
  displayName: string;
};

/** 停車場排除的 access 值（非公眾可停）；未標記者依 OSM 慣例視為公眾可停（判定理由見 dev-log）。 */
export const PARKING_EXCLUDED_ACCESS: ReadonlySet<string> = new Set(['private', 'customers', 'no', 'permit', 'residents']);

/** 停車場是否收錄：access 未標記或公開導向值收錄；private／customers／no／permit／residents 與含「私人」者排除。 */
export function isPublicParking(access: string | undefined): boolean {
  const a = (access ?? '').trim().toLowerCase();
  if (!a) return true;
  if (PARKING_EXCLUDED_ACCESS.has(a)) return false;
  if (a.includes('私人')) return false;
  return true;
}

/**
 * 鐵路車站分類（白名單制）：先排除捷運／輕軌／林業／糖業／觀光台車／主題樂園等非台鐵高鐵系統，
 * 再以 operator／network 判定高鐵或台鐵；兩者皆未標記者不收錄（實測未標記者皆為林鐵／糖鐵／觀光／預定站）。
 */
export function classifyRailStation(props: AmenityRawProps): 'thsr' | 'tra' | null {
  if (props.station === 'subway' || props.station === 'light_rail') return null;
  const text = `${props.network ?? ''} ${props.operator ?? ''}`;
  if (/捷運|輕軌|林業|森林鐵路|糖|台車|纜車|主題樂園|skytrain/i.test(text)) return null;
  if (text.includes('高鐵') || /high speed/i.test(text)) return 'thsr';
  if (
    text.includes('臺鐵') || text.includes('台鐵')
    || text.includes('臺灣鐵路') || text.includes('台灣鐵路')
    || text.includes('鐵路管理') || /\bTRA\b/i.test(text)
  ) return 'tra';
  return null;
}

/**
 * TDX 捷運出入口顯示名稱：臺中捷運的 ExitName 已含站名（如「北屯總站出口1」）直接使用；
 * 高雄捷運的 ExitName 為通用「出入口 N」，改組為「站名＋站出口N」（比照臺北 128428 命名慣例）。
 */
export function tdxExitDisplayName(stationName: string, exitName: string): string {
  const station = stationName.trim();
  const exit = exitName.trim();
  if (station && exit.startsWith(station)) return exit;
  const digits = exit.match(/\d+/)?.[0];
  if (station && digits) return `${station}站出口${digits}`;
  if (station) return `${station}站出入口`;
  return exit || '捷運出入口';
}

/** 交流道顯示名稱：name＋ref（出口編號）；兩者皆缺回傳 null（不收錄）。 */
export function formatInterchangeName(name: string | undefined, ref: string | undefined): string | null {
  const n = (name ?? '').trim();
  const r = (ref ?? '').trim();
  if (!n && !r) return null;
  if (n && r) return `${n}（出口${r}）`;
  if (n) return n;
  return `交流道（出口${r}）`;
}

/** OSM bus_station 明顯誤標清單（2026-12-11 盤點：廟宇／捷運站名／貨運／停車場／機關等非轉運站）。 */
export const TRANSFER_STATION_EXCLUDED_NAMES: ReadonlySet<string> = new Set([
  '行天宮',
  '捷運科技大樓站',
  '捷運大坪林站',
  '國內線貨運站',
  '月眉第二停車場',
  '龍潭區衛生所',
  '中壢區公所',
  '列車總站',
]);

/** 生活設施補充擷取分類：原始 OSM 標籤 → 圖層／子類別／圖示／顯示名稱；不收錄回傳 null。 */
export function classifyAmenityFeature(props: AmenityRawProps): AmenityClassification | null {
  const kind = props.kind ?? '';
  const value = props.value ?? '';
  const rawName = (props.name ?? '').trim();
  const named = (fallback: string) => rawName || fallback;

  if (kind === 'amenity' && value === 'police') {
    return { layerId: 'poi-public-safety', subcategory: '警察局', iconKey: 'police', displayName: named('警察局') };
  }
  if (kind === 'amenity' && value === 'fire_station') {
    return { layerId: 'poi-public-safety', subcategory: '消防局', iconKey: 'fire-station', displayName: named('消防局') };
  }
  if (kind === 'amenity' && value === 'parking') {
    if (!isPublicParking(props.access)) return null;
    return { layerId: 'poi-parking', subcategory: '停車場', iconKey: 'parking', displayName: named('停車場') };
  }
  if (kind === 'railway' && (value === 'station' || value === 'halt')) {
    const rail = classifyRailStation(props);
    if (rail === 'thsr') {
      return { layerId: 'poi-rail-stations', subcategory: '高鐵站', iconKey: 'rail-thsr', displayName: named('高鐵站') };
    }
    if (rail === 'tra') {
      return { layerId: 'poi-rail-stations', subcategory: '台鐵車站', iconKey: 'rail-tra', displayName: named('台鐵車站') };
    }
    return null;
  }
  if (kind === 'amenity' && value === 'bus_station') {
    // 轉運站（2026-12-11 交通分擴大）：OSM amenity=bus_station 站體粒度，
    // 公路客運轉運站與客運總站／場站一併涵蓋；計入交通分加分（與台鐵同級）。
    // 口徑 B（盤點建議）：剔除明顯誤標與無名點，校園／商場總站保留；
    // OSM 登錄不完整（三鶯、鳳山、南港東站等未登錄），介面須標示收錄範圍。
    if (!rawName || TRANSFER_STATION_EXCLUDED_NAMES.has(rawName)) return null;
    return { layerId: 'poi-transfer-stations', subcategory: '轉運站', iconKey: 'transfer-station', displayName: rawName };
  }
  if (kind === 'highway' && value === 'motorway_junction') {
    const displayName = formatInterchangeName(props.name, props.ref);
    if (!displayName) return null;
    return { layerId: 'poi-interchanges', subcategory: '交流道', iconKey: 'interchange', displayName };
  }
  if (kind === 'amenity' && value === 'school') {
    return { layerId: 'poi-schools', subcategory: '學校', iconKey: 'school', displayName: named('學校') };
  }
  if (kind === 'amenity' && value === 'kindergarten') {
    return { layerId: 'poi-schools', subcategory: '幼兒園', iconKey: 'kindergarten', displayName: named('幼兒園') };
  }
  if (kind === 'amenity' && value === 'pharmacy') {
    return { layerId: 'poi-pharmacy', subcategory: '藥局', iconKey: 'pharmacy', displayName: named('藥局') };
  }
  if (kind === 'amenity' && value === 'library') {
    return { layerId: 'poi-library', subcategory: '圖書館', iconKey: 'library', displayName: named('圖書館') };
  }
  if (kind === 'amenity' && value === 'post_office') {
    return { layerId: 'poi-post-office', subcategory: '郵局', iconKey: 'post-office', displayName: named('郵局') };
  }
  if (kind === 'leisure' && value === 'sports_centre') {
    return { layerId: 'poi-sports', subcategory: '運動中心', iconKey: 'sports-centre', displayName: named('運動中心') };
  }
  if (kind === 'leisure' && value === 'fitness_centre') {
    return { layerId: 'poi-sports', subcategory: '健身房', iconKey: 'fitness-centre', displayName: named('健身房') };
  }
  return null;
}

async function fileExists(p: string): Promise<boolean> {
  try {
    await access(p);
    return true;
  } catch {
    return false;
  }
}

/** 依座標格網去重（避免 MVT 相鄰圖磚邊界或重複標記產生重複點位）。 */
function dedupeBySpatialGrid(features: PoiFeature[], cellDeg: number, byName = true): PoiFeature[] {
  const seen = new Set<string>();
  const out: PoiFeature[] = [];
  for (const f of features) {
    const [lng, lat] = f.geometry.coordinates;
    const gx = Math.round(lng / cellDeg);
    const gy = Math.round(lat / cellDeg);
    const key = byName
      ? `${f.properties.iconKey}|${f.properties.name}|${gx}|${gy}`
      : `${f.properties.iconKey}|${gx}|${gy}`;
    if (seen.has(key)) continue;
    seen.add(key);
    out.push(f);
  }
  return out;
}

// --- 精簡內建 MVT (Protobuf) 解碼器：自本機 Protomaps PMTiles 抽取 OSM POI ---
function readVarint(buf: Buffer, pos: number): [number, number] {
  let val = 0;
  let shift = 0;
  while (pos < buf.length) {
    const b = buf[pos++];
    val |= (b & 0x7f) << shift;
    if ((b & 0x80) === 0) break;
    shift += 7;
  }
  return [val, pos];
}

function tilePixelToLngLat(z: number, tx: number, ty: number, fx: number, fy: number): [number, number] {
  const n = 2 ** z;
  const lng = ((tx + fx) / n) * 360 - 180;
  const latRad = Math.atan(Math.sinh(Math.PI * (1 - (2 * (ty + fy)) / n)));
  const lat = (latRad * 180) / Math.PI;
  return [Math.round(lng * 1e6) / 1e6, Math.round(lat * 1e6) / 1e6];
}

type RawMvtPoi = {
  kind: string;
  name: string;
  lng: number;
  lat: number;
};

function decodeMvtPoisFromTile(rawBuf: Buffer, z: number, tx: number, ty: number): RawMvtPoi[] {
  const buf = rawBuf.length >= 2 && rawBuf[0] === 0x1f && rawBuf[1] === 0x8b ? gunzipSync(rawBuf) : rawBuf;
  let pos = 0;
  const out: RawMvtPoi[] = [];
  while (pos < buf.length) {
    const [tag, p1] = readVarint(buf, pos);
    pos = p1;
    const field = tag >> 3;
    const wire = tag & 7;
    if (wire === 2) {
      const [len, p2] = readVarint(buf, pos);
      pos = p2;
      const slice = buf.subarray(pos, pos + len);
      pos += len;
      if (field !== 3) continue;

      let lpos = 0;
      let layerName = '';
      let extent = 4096;
      const keys: string[] = [];
      const vals: (string | number | null)[] = [];
      const feats: Buffer[] = [];

      while (lpos < slice.length) {
        const [lt, lp1] = readVarint(slice, lpos);
        lpos = lp1;
        const lf = lt >> 3;
        const lw = lt & 7;
        if (lw === 2) {
          const [ll, lp2] = readVarint(slice, lpos);
          lpos = lp2;
          const sub = slice.subarray(lpos, lpos + ll);
          lpos += ll;
          if (lf === 1) layerName = sub.toString('utf8');
          else if (lf === 3) keys.push(sub.toString('utf8'));
          else if (lf === 4) {
            let vp = 0;
            let val: string | number | null = null;
            while (vp < sub.length) {
              const [vt, vp1] = readVarint(sub, vp);
              vp = vp1;
              const vf = vt >> 3;
              const vw = vt & 7;
              if (vw === 2) {
                const [vl, vp2] = readVarint(sub, vp);
                vp = vp2;
                if (vf === 1) val = sub.subarray(vp, vp + vl).toString('utf8');
                vp += vl;
              } else if (vw === 0) {
                const [vv, vp2] = readVarint(sub, vp);
                vp = vp2;
                val = vv;
              } else if (vw === 1) vp += 8;
              else if (vw === 5) vp += 4;
            }
            vals.push(val);
          } else if (lf === 2) feats.push(sub);
        } else if (lw === 0) {
          const [lv, lp2] = readVarint(slice, lpos);
          lpos = lp2;
          if (lf === 5) extent = lv;
        } else if (lw === 1) lpos += 8;
        else if (lw === 5) lpos += 4;
      }

      if (layerName !== 'pois') continue;
      for (const fbuf of feats) {
        let fp = 0;
        let geomType = 0;
        const tagsArr: number[] = [];
        const geomArr: number[] = [];
        while (fp < fbuf.length) {
          const [ft, fp1] = readVarint(fbuf, fp);
          fp = fp1;
          const ff = ft >> 3;
          const fw = ft & 7;
          if (fw === 0) {
            const [fv, fp2] = readVarint(fbuf, fp);
            fp = fp2;
            if (ff === 3) geomType = fv;
          } else if (fw === 2) {
            const [fl, fp2] = readVarint(fbuf, fp);
            fp = fp2;
            const fsub = fbuf.subarray(fp, fp + fl);
            fp += fl;
            if (ff === 2) {
              let tp = 0;
              while (tp < fsub.length) {
                const [tv, tp2] = readVarint(fsub, tp);
                tp = tp2;
                tagsArr.push(tv);
              }
            } else if (ff === 4) {
              let gp = 0;
              while (gp < fsub.length) {
                const [gv, gp2] = readVarint(fsub, gp);
                gp = gp2;
                geomArr.push(gv);
              }
            }
          } else if (fw === 1) fp += 8;
          else if (fw === 5) fp += 4;
        }
        if (geomType !== 1 || geomArr.length < 3) continue;
        const props: Record<string, string | number | null> = {};
        for (let i = 0; i + 1 < tagsArr.length; i += 2) {
          props[keys[tagsArr[i]]] = vals[tagsArr[i + 1]];
        }
        const kind = String(props.kind ?? '');
        if (!kind) continue;
        const dx = (geomArr[1] >> 1) ^ -(geomArr[1] & 1);
        const dy = (geomArr[2] >> 1) ^ -(geomArr[2] & 1);
        // 過濾圖磚外緩衝區（避免重複點位超出圖磚範圍）
        if (dx < 0 || dx > extent || dy < 0 || dy > extent) continue;
        const [lng, lat] = tilePixelToLngLat(z, tx, ty, dx / extent, dy / extent);
        const name = String(props['name:zh-Hant'] ?? props.name ?? '').trim();
        out.push({ kind, name, lng, lat });
      }
    } else if (wire === 0) {
      const [, p2] = readVarint(buf, pos);
      pos = p2;
    } else if (wire === 1) pos += 8;
    else if (wire === 5) pos += 4;
  }
  return out;
}

async function extractAllOsmPoisFromPmtiles(pmtilesPath: string, bbox: PoiCityBbox = TAIPEI_BBOX): Promise<RawMvtPoi[]> {
  const fh = await open(pmtilesPath, 'r');
  try {
    const pm = new PMTiles({
      getKey: () => pmtilesPath,
      async getBytes(offset, length) {
        const buf = Buffer.alloc(length);
        const { bytesRead } = await fh.read(buf, 0, length, offset);
        return { data: buf.buffer.slice(buf.byteOffset, buf.byteOffset + bytesRead) };
      },
    });
    const z = 15;
    const lon2x = (lon: number) => Math.floor(((lon + 180) / 360) * (2 ** z));
    const lat2y = (lat: number) => Math.floor(((1 - Math.log(Math.tan((lat * Math.PI) / 180) + 1 / Math.cos((lat * Math.PI) / 180)) / Math.PI) / 2) * (2 ** z));
    const all: RawMvtPoi[] = [];
    for (let x = lon2x(bbox.minLng); x <= lon2x(bbox.maxLng); x += 1) {
      for (let y = lat2y(bbox.maxLat); y <= lat2y(bbox.minLat); y += 1) {
        const tile = await pm.getZxy(z, x, y);
        if (!tile?.data) continue;
        const pts = decodeMvtPoisFromTile(Buffer.from(tile.data), z, x, y);
        for (const p of pts) all.push(p);
      }
    }
    return all;
  } finally {
    await fh.close();
  }
}

function summarizeSubcategories(features: readonly PoiFeature[]): Record<string, number> {
  const counts: Record<string, number> = {};
  for (const f of features) {
    counts[f.properties.subcategory] = (counts[f.properties.subcategory] ?? 0) + 1;
  }
  return counts;
}

export type PoiLayerCityOptions = {
  /** 區界 COUNTYNAME 篩選（預設臺北市）。 */
  countyNames?: readonly string[];
  /** 城市範圍框（預設臺北市底圖框）。 */
  bbox?: PoiCityBbox;
  /** 縣市名（地址解析與正規化用，預設臺北市）。 */
  cityName?: string;
  /** 行政區清單（加氣站地址區名比對用，預設臺北市 12 區）。 */
  districts?: readonly string[];
  /** YouBike 原始檔格式：taipei（137993）、ntpc（新北官方站點 JSON）或 feed（官方統一 feed 切分，lat/lng/name_tw）。 */
  youbikeFormat?: 'taipei' | 'ntpc' | 'feed';
  youbikeFile?: string;
  youbikeSource?: string;
  /**
   * 公園原始檔格式：taipei（128366 含座標）、ntpc-geocode（僅地址，以門牌表地理編碼）、
   * osm（僅底圖 OSM park 點）、geocode-osm-merge（官方清單地理編碼為主、OSM 同名去重後合併補入）。
   */
  parksFormat?: 'taipei' | 'ntpc-geocode' | 'osm' | 'geocode-osm-merge';
  parksFile?: string;
  parksSource?: string;
  /** 捷運出口來源模式：taipei-csv（128428 Big5 CSV，預設）、taoyuan-xml（桃園捷運官方 XML，站位級精度）、tdx-exit（TDX 官方出入口，臺中／高雄出入口級）或 skip（不產出圖層）。 */
  mrtMode?: 'taipei-csv' | 'taoyuan-xml' | 'tdx-exit' | 'skip';
  /** TDX 出入口轉置檔（tdx-exit 模式）：{stationName, exitName, elevator} + Point 座標，置於 poiRawDir。 */
  tdxMetroExitsFile?: string;
  mrtFile?: string;
  /** 是否有門牌查詢表可用（無門牌檔城市傳 false，加氣站與公園地理編碼改以空查詢表回 0 命中，不讀檔）。 */
  addressLookupAvailable?: boolean;
  gasXmlFile?: string;
  lpgFile?: string;
  /** 門牌查詢表參數（加氣站與新北公園地理編碼共用）。 */
  addressLookupOptions?: AddressLookupOptions;
  /** 是否執行臺北地標抽查（新北傳 false）。 */
  landmarks?: boolean;
  /** 嫌惡設施補充擷取檔名（位於 poiRawDir，Geofabrik PBF 擷取產物；缺檔時自動略過）。 */
  nimbySupplementFile?: string;
  /** 生活設施補充擷取檔名（位於 poiRawDir，Geofabrik PBF 擷取產物；缺檔時自動略過）。 */
  amenitiesSupplementFile?: string;
  /** 轉運站補充擷取檔名（位於 poiRawDir，bus_station 擷取產物；缺檔時轉運站圖層缺席並告警）。 */
  busStationsSupplementFile?: string;
};

export async function generateTaipeiPoiLayers(options: {
  poiRawDir: string;
  pmtilesPath: string;
  townShpPath: string;
  townDbfPath: string;
  addressCsvPath: string;
  outputDir: string;
} & PoiLayerCityOptions): Promise<{
  summaries: PoiLayerBuildSummary[];
  landmarks: Array<{ label: string; layerId: string; name: string; lng: number; lat: number }>;
}> {
  const cityName = options.cityName ?? '臺北市';
  const cityDistricts = options.districts ?? TAIPEI_DISTRICTS;
  const districts = await readTaipeiDistrictBoundaries(
    options.townShpPath,
    options.townDbfPath,
    options.countyNames ?? TAIPEI_COUNTY_NAMES,
  );
  const inTaipei = (lng: number, lat: number) => pointInTaipei(lng, lat, districts, options.bbox ?? TAIPEI_BBOX);

  let exactMapPromise: ReturnType<typeof loadTaipeiAddressLookup> | null = null;
  const getExactMap = () => {
    if (!exactMapPromise) {
      exactMapPromise = options.addressLookupAvailable === false
        ? Promise.resolve({
          exactMap: new Map(),
          roadNamesByDistrict: new Map(),
          totalUniqueKeys: 0,
        } as Awaited<ReturnType<typeof loadTaipeiAddressLookup>>)
        : loadTaipeiAddressLookup(options.addressCsvPath, options.addressLookupOptions);
    }
    return exactMapPromise;
  };

  const osmPois = await extractAllOsmPoisFromPmtiles(options.pmtilesPath, options.bbox ?? TAIPEI_BBOX);
  const osmSource = 'OpenStreetMap / Protomaps（ODbL-1.0）';
  const osmDate = '2026-12-06';

  await mkdir(options.outputDir, { recursive: true });
  const summaries: PoiLayerBuildSummary[] = [];
  const generatedMap = new Map<string, PoiFeature[]>();

  async function writeLayer(
    layerId: string,
    filename: string,
    source: string,
    updatedAt: string,
    rawCount: number,
    features: PoiFeature[],
  ) {
    const geojson: PoiGeoJson = {
      type: 'FeatureCollection',
      metadata: { layerId, count: features.length, source, updatedAt },
      features,
    };
    const serialized = JSON.stringify(geojson);
    const bytes = Buffer.byteLength(serialized, 'utf8');
    await writeFile(path.join(options.outputDir, filename), serialized, 'utf8');
    generatedMap.set(layerId, features);
    summaries.push({
      layerId,
      filename,
      rawCount,
      taipeiCount: features.length,
      bytes,
      subcategories: summarizeSubcategories(features),
    });
  }

  // 1. 捷運車站出入口（data.gov.tw 128428，Big5 CSV，WGS84；全路網檔案，依城市多邊形裁切）
  const mrtMode = options.mrtMode ?? 'taipei-csv';
  if (mrtMode === 'taoyuan-xml') {
    // 桃園捷運官方站出口 XML（2018 年版，僅機場線）：座標僅小數 3 位、屬站位級精度（約 100 m），非出口級。
    const xml = await readFile(path.join(options.poiRawDir, options.mrtFile ?? 'tymetro-station-exits.xml'), 'utf8');
    const blocks = [...xml.matchAll(/<StationExit>([\s\S]*?)<\/StationExit>/g)];
    const tagZh = (block: string, tag: string) =>
      block.match(new RegExp(`<${tag}><Zh_tw>([^<]*)</Zh_tw>`))?.[1]?.trim() ?? '';
    const tagVal = (block: string, tag: string) =>
      block.match(new RegExp(`<${tag}>([^<]*)</${tag}>`))?.[1]?.trim() ?? '';
    const feats: PoiFeature[] = [];
    for (const m of blocks) {
      const blk = m[1];
      const lng = Number(tagVal(blk, 'PositionLon'));
      const lat = Number(tagVal(blk, 'PositionLat'));
      if (!Number.isFinite(lng) || !Number.isFinite(lat) || !inTaipei(lng, lat)) continue;
      const station = tagZh(blk, 'StationName');
      const exitName = tagZh(blk, 'ExitName');
      const name = sanitizeFacilityName(`${station}${exitName}`, '捷運出入口');
      const accessible = tagVal(blk, 'Elevator') === 'true';
      feats.push({
        type: 'Feature',
        properties: {
          id: makePoiId('poi-mrt-exits', name, lng, lat),
          name,
          subcategory: accessible ? '捷運無障礙出口' : '捷運出口',
          iconKey: accessible ? 'mrt-accessible' : 'mrt',
          source: '桃園大眾捷運股份有限公司（站出口開放資料 XML，2018 年版）',
          updatedAt: '2018-12-04',
        },
        geometry: { type: 'Point', coordinates: [Math.round(lng * 1e6) / 1e6, Math.round(lat * 1e6) / 1e6] },
      });
    }
    await writeLayer('poi-mrt-exits', 'mrt-exits.geojson', '桃園大眾捷運股份有限公司（站出口開放資料 XML，2018 年版）', '2018-12-04', blocks.length, dedupeBySpatialGrid(feats, 0.00015));
  } else if (mrtMode === 'tdx-exit') {
    // TDX 官方出入口（臺中／高雄出入口級，2026-12-09）：交通部 TDX metro-station-exit 端點撈取後
    // 轉置為 tdx-metro-exits.geojson（{stationName, exitName, elevator, source} + Point）。
    // 營運商範圍資料（非全臺檔案），不做城市多邊形裁切；Elevator=true 標無障礙出口（比照臺北慣例）。
    const tdxPath = path.join(options.poiRawDir, options.tdxMetroExitsFile ?? 'tdx-metro-exits.geojson');
    const feats: PoiFeature[] = [];
    let rawCount = 0;
    let layerSource = '交通部運輸資料流通服務（TDX）';
    if (await fileExists(tdxPath)) {
      const parsed = JSON.parse(await readFile(tdxPath, 'utf8')) as {
        features?: Array<{
          properties?: { stationName?: string; exitName?: string; elevator?: boolean; source?: string };
          geometry?: { coordinates?: [number, number] };
        }>;
      };
      for (const sf of parsed.features ?? []) {
        rawCount += 1;
        const props = sf.properties ?? {};
        const coords = sf.geometry?.coordinates;
        if (!coords) continue;
        const [lng, lat] = coords;
        if (!inTaipei(lng, lat)) continue;
        if (props.source) layerSource = props.source;
        const accessible = props.elevator === true;
        const name = sanitizeFacilityName(tdxExitDisplayName(props.stationName ?? '', props.exitName ?? ''), '捷運出入口');
        feats.push({
          type: 'Feature',
          properties: {
            id: makePoiId('poi-mrt-exits', name, lng, lat),
            name,
            subcategory: accessible ? '捷運無障礙出口' : '捷運出口',
            iconKey: accessible ? 'mrt-accessible' : 'mrt',
            source: layerSource,
            updatedAt: '2026-12-09',
          },
          geometry: { type: 'Point', coordinates: [Math.round(lng * 1e6) / 1e6, Math.round(lat * 1e6) / 1e6] },
        });
      }
    }
    if (feats.length > 0) {
      await writeLayer('poi-mrt-exits', 'mrt-exits.geojson', layerSource, '2026-12-09', rawCount, feats);
    }
  } else if (mrtMode === 'taipei-csv') {
    const rawBuf = await readFile(path.join(options.poiRawDir, options.mrtFile ?? 'mrt-exits-128428.csv'));
    const text = new TextDecoder('big5').decode(rawBuf);
    const rows = parseCsvRecords(text);
    const h = rows[0] ?? [];
    const iName = h.indexOf('出入口名稱');
    const iLon = h.indexOf('經度');
    const iLat = h.indexOf('緯度');
    const iAcc = h.indexOf('是否為無障礙用');
    const feats: PoiFeature[] = [];
    for (let i = 1; i < rows.length; i += 1) {
      const r = rows[i];
      const lng = Number(r[iLon]);
      const lat = Number(r[iLat]);
      if (!Number.isFinite(lng) || !Number.isFinite(lat) || !inTaipei(lng, lat)) continue;
      const name = sanitizeFacilityName(r[iName] ?? '', '捷運出入口');
      const accessible = (r[iAcc] ?? '').trim() === '是';
      feats.push({
        type: 'Feature',
        properties: {
          id: makePoiId('poi-mrt-exits', name, lng, lat),
          name,
          subcategory: accessible ? '捷運無障礙出口' : '捷運出口',
          iconKey: accessible ? 'mrt-accessible' : 'mrt',
          source: '臺北大眾捷運股份有限公司（資料集 128428）',
          updatedAt: '2026-12-07',
        },
        geometry: { type: 'Point', coordinates: [Math.round(lng * 1e6) / 1e6, Math.round(lat * 1e6) / 1e6] },
      });
    }
    await writeLayer('poi-mrt-exits', 'mrt-exits.geojson', '臺北大眾捷運股份有限公司（資料集 128428）', '2026-12-07', Math.max(0, rows.length - 1), feats);
  }

  // 2. YouBike 2.0 站點（JSON，僅取靜態站點位置；臺北 137993／新北官方站點檔兩種格式）
  {
    const youbikeFormat = options.youbikeFormat ?? 'taipei';
    const youbikeSource = options.youbikeSource ?? '臺北市政府交通局（資料集 137993）';
    const rawList = JSON.parse(await readFile(
      path.join(options.poiRawDir, options.youbikeFile ?? (youbikeFormat === 'ntpc' ? 'youbike-ntpc.json' : 'youbike-137993.json')),
      'utf8',
    )) as Array<Record<string, unknown>>;
    const feats: PoiFeature[] = [];
    for (const item of rawList) {
      const lng = Number(youbikeFormat === 'taipei' ? item.longitude : item.lng);
      const lat = Number(youbikeFormat === 'taipei' ? item.latitude : item.lat);
      if (!Number.isFinite(lng) || !Number.isFinite(lat) || !inTaipei(lng, lat)) continue;
      const name = sanitizeFacilityName(
        String(youbikeFormat === 'feed' ? (item.name_tw ?? '') : (item.sna ?? '')).replace(/^YouBike2\.0_/, ''),
        'YouBike 站點',
      );
      let updatedAt = '2026-12-07';
      if (youbikeFormat === 'ntpc') {
        const mday = String(item.mday ?? '');
        updatedAt = /^\d{8}T/.test(mday) ? `${mday.slice(0, 4)}-${mday.slice(4, 6)}-${mday.slice(6, 8)}` : '2026-12-08';
      } else if (youbikeFormat === 'feed') {
        const updated = String(item.updated_at ?? '');
        updatedAt = /^\d{4}-\d{2}-\d{2}/.test(updated) ? updated.slice(0, 10) : '2026-12-08';
      } else if (typeof item.infoDate === 'string' && item.infoDate) {
        updatedAt = item.infoDate;
      }
      feats.push({
        type: 'Feature',
        properties: {
          id: makePoiId('poi-youbike', name, lng, lat),
          name,
          subcategory: 'YouBike 2.0',
          iconKey: 'youbike',
          source: youbikeSource,
          updatedAt,
        },
        geometry: { type: 'Point', coordinates: [Math.round(lng * 1e6) / 1e6, Math.round(lat * 1e6) / 1e6] },
      });
    }
    await writeLayer('poi-youbike', 'youbike.geojson', youbikeSource, '2026-12-07', rawList.length, dedupeBySpatialGrid(feats, 0.00015));
  }

  // 3. 臺北市公車站牌（OSM bus_stop，ODbL-1.0，35m 格網去重）
  {
    const busRaw = osmPois.filter((p) => p.kind === 'bus_stop');
    const feats: PoiFeature[] = [];
    for (const p of busRaw) {
      if (!inTaipei(p.lng, p.lat)) continue;
      const name = sanitizeFacilityName(p.name, '公車站');
      feats.push({
        type: 'Feature',
        properties: {
          id: makePoiId('poi-bus-stops', name, p.lng, p.lat),
          name,
          subcategory: '公車站牌',
          iconKey: 'bus',
          source: osmSource,
          updatedAt: osmDate,
        },
        geometry: { type: 'Point', coordinates: [p.lng, p.lat] },
      });
    }
    await writeLayer('poi-bus-stops', 'bus-stops.geojson', osmSource, osmDate, busRaw.length, dedupeBySpatialGrid(feats, 0.00035));
  }

  // 4. 醫院與診所（OSM hospital / clinic，ODbL-1.0）
  {
    const medRaw = osmPois.filter((p) => p.kind === 'hospital' || p.kind === 'clinic');
    const feats: PoiFeature[] = [];
    for (const p of medRaw) {
      if (!inTaipei(p.lng, p.lat)) continue;
      const isHospital = p.kind === 'hospital' && !p.name.endsWith('診所');
      const name = sanitizeFacilityName(p.name, isHospital ? '醫院' : '診所');
      feats.push({
        type: 'Feature',
        properties: {
          id: makePoiId('poi-medical', name, p.lng, p.lat),
          name,
          subcategory: isHospital ? '醫院' : '診所',
          iconKey: isHospital ? 'hospital' : 'clinic',
          source: osmSource,
          updatedAt: osmDate,
        },
        geometry: { type: 'Point', coordinates: [p.lng, p.lat] },
      });
    }
    await writeLayer('poi-medical', 'medical.geojson', osmSource, osmDate, medRaw.length, dedupeBySpatialGrid(feats, 0.0002));
  }

  // 5. 超商、超市與市場（OSM convenience / supermarket / marketplace，ODbL-1.0）
  {
    const storeRaw = osmPois.filter((p) => p.kind === 'convenience' || p.kind === 'supermarket' || p.kind === 'marketplace');
    const feats: PoiFeature[] = [];
    for (const p of storeRaw) {
      if (!inTaipei(p.lng, p.lat)) continue;
      const sub = p.kind === 'convenience' ? '便利商店' : p.kind === 'supermarket' ? '超市' : '傳統市場';
      const iconKey = p.kind === 'convenience' ? 'convenience' : p.kind === 'supermarket' ? 'supermarket' : 'market';
      const name = sanitizeFacilityName(p.name, sub);
      feats.push({
        type: 'Feature',
        properties: {
          id: makePoiId('poi-stores', name, p.lng, p.lat),
          name,
          subcategory: sub,
          iconKey,
          source: osmSource,
          updatedAt: osmDate,
        },
        geometry: { type: 'Point', coordinates: [p.lng, p.lat] },
      });
    }
    await writeLayer('poi-stores', 'stores.geojson', osmSource, osmDate, storeRaw.length, dedupeBySpatialGrid(feats, 0.00018));
  }

  // 6. 公園（臺北 128366 含座標；新北僅有地址，改以門牌查詢表地理編碼補位）
  {
    const parksFormat = options.parksFormat ?? 'taipei';
    const parksSource = options.parksSource ?? '臺北市政府工務局公園路燈工程管理處（資料集 128366）';
    const feats: PoiFeature[] = [];
    let rawCount = 0;
    if (parksFormat === 'ntpc-geocode' || parksFormat === 'geocode-osm-merge') {
      const parks = JSON.parse(await readFile(
        path.join(options.poiRawDir, options.parksFile ?? 'ntpc-parks.json'),
        'utf8',
      )) as Array<{ name?: string; area?: string; address?: string }>;
      rawCount = parks.length;
      const { exactMap } = await getExactMap();
      for (const item of parks) {
        const district = (item.area ?? '').trim();
        const address = (item.address ?? '').trim();
        if (!district || !address) continue;
        const parsed = parseTransactionAddressToHouseNumber(district, address, cityName);
        if (!parsed.ok) continue;
        const hit = lookupExactAddressCoord(parsed.parsed, exactMap);
        if (!hit || !inTaipei(hit.coord.lng, hit.coord.lat)) continue;
        const name = sanitizeFacilityName(item.name ?? '', '公園');
        feats.push({
          type: 'Feature',
          properties: {
            id: makePoiId('poi-parks', name, hit.coord.lng, hit.coord.lat),
            name,
            subcategory: '公園',
            iconKey: 'park',
            source: parksSource,
            updatedAt: '2026-12-08',
          },
          geometry: { type: 'Point', coordinates: [hit.coord.lng, hit.coord.lat] },
        });
      }
    } else if (parksFormat === 'taipei') {
      const parks = JSON.parse(await readFile(
        path.join(options.poiRawDir, options.parksFile ?? 'taipei-parks-128366.json'),
        'utf8',
      )) as Array<{
        pm_name?: string;
        pm_type?: string;
        pm_Longitude?: string | number;
        pm_Latitude?: string | number;
      }>;
      rawCount = parks.length;
      for (const item of parks) {
        const lng = Number(item.pm_Longitude);
        const lat = Number(item.pm_Latitude);
        if (!Number.isFinite(lng) || !Number.isFinite(lat) || !inTaipei(lng, lat)) continue;
        const name = sanitizeFacilityName(item.pm_name ?? '', '公園');
        const sub = (item.pm_type ?? '').trim() || '公園';
        feats.push({
          type: 'Feature',
          properties: {
            id: makePoiId('poi-parks', name, lng, lat),
            name,
            subcategory: sub,
            iconKey: sub === '綠地' ? 'green-space' : sub === '廣場' ? 'plaza' : 'park',
            source: parksSource,
            updatedAt: '2026-12-07',
          },
          geometry: { type: 'Point', coordinates: [Math.round(lng * 1e6) / 1e6, Math.round(lat * 1e6) / 1e6] },
        });
      }
    }
    if (parksFormat === 'osm' || parksFormat === 'geocode-osm-merge') {
      // OSM park 點（leisure=park）：osm 模式為主來源；geocode-osm-merge 模式以同名去重後補入官方清單未涵蓋者。
      const osmParks = osmPois.filter((p) => p.kind === 'park');
      if (parksFormat === 'osm') rawCount = osmParks.length;
      const knownNames = new Set(feats.map((f) => f.properties.name));
      for (const p of osmParks) {
        if (!inTaipei(p.lng, p.lat)) continue;
        const name = sanitizeFacilityName(p.name, '公園');
        if (parksFormat === 'geocode-osm-merge' && knownNames.has(name)) continue;
        feats.push({
          type: 'Feature',
          properties: {
            id: makePoiId('poi-parks', name, p.lng, p.lat),
            name,
            subcategory: '公園',
            iconKey: 'park',
            source: osmSource,
            updatedAt: osmDate,
          },
          geometry: { type: 'Point', coordinates: [p.lng, p.lat] },
        });
      }
    }
    await writeLayer('poi-parks', 'parks.geojson', parksSource, '2026-12-07', rawCount, dedupeBySpatialGrid(feats, 0.00015));
  }

  // 7. 加油站與加氣站（中油 6065 加油站 + 中油 16834 加氣站門牌定位 + OSM fuel 補全他牌）
  {
    const feats: PoiFeature[] = [];
    let rawTotal = 0;

    // 7a. 中油加油站 6065 XML
    const gasXml = await readFile(path.join(options.poiRawDir, options.gasXmlFile ?? 'cpc-gas-6065.xml'), 'utf8');
    const tables = [...gasXml.matchAll(/<Table>([\s\S]*?)<\/Table>/g)];
    rawTotal += tables.length;
    const tagVal = (block: string, tag: string) => block.match(new RegExp(`<${tag}>([^<]*)</${tag}>`))?.[1]?.trim() ?? '';
    for (const m of tables) {
      const blk = m[1];
      const lng = Number(tagVal(blk, '經度'));
      const lat = Number(tagVal(blk, '緯度'));
      if (!Number.isFinite(lng) || !Number.isFinite(lat) || !inTaipei(lng, lat)) continue;
      const name = sanitizeFacilityName(`中油${tagVal(blk, '站名')}`, '中油加油站');
      feats.push({
        type: 'Feature',
        properties: {
          id: makePoiId('poi-fuel', name, lng, lat),
          name,
          subcategory: '加油站',
          iconKey: 'fuel',
          source: '台灣中油股份有限公司（資料集 6065）',
          updatedAt: '2026-12-07',
        },
        geometry: { type: 'Point', coordinates: [Math.round(lng * 1e6) / 1e6, Math.round(lat * 1e6) / 1e6] },
      });
    }

    // 7b. 中油加氣站 16834 JSON（以門牌表精準轉換座標）
    const lpgList = JSON.parse(await readFile(path.join(options.poiRawDir, options.lpgFile ?? 'cpc-lpg-16834.json'), 'utf8')) as Array<{
      站名?: string;
      地址?: string;
    }>;
    rawTotal += lpgList.length;
    const { exactMap } = await getExactMap();
    for (const item of lpgList) {
      const addr = item.地址 ?? '';
      const district = cityDistricts.find((d) => addr.includes(d));
      if (!district) continue;
      const parsed = parseTransactionAddressToHouseNumber(district, addr, cityName);
      if (!parsed.ok) continue;
      const hit = lookupExactAddressCoord(parsed.parsed, exactMap);
      if (!hit || !inTaipei(hit.coord.lng, hit.coord.lat)) continue;
      const name = sanitizeFacilityName((item.站名 ?? '').replace(/^[A-Z0-9]+/, ''), '中油加氣站');
      feats.push({
        type: 'Feature',
        properties: {
          id: makePoiId('poi-fuel', name, hit.coord.lng, hit.coord.lat),
          name,
          subcategory: '加氣站',
          iconKey: 'lpg',
          source: '台灣中油股份有限公司（資料集 16834，門牌轉 WGS84）',
          updatedAt: '2026-12-07',
        },
        geometry: { type: 'Point', coordinates: [hit.coord.lng, hit.coord.lat] },
      });
    }

    // 7c. OSM fuel 補全他牌加油站（60m 內已有站點則不重複加入）
    const osmFuel = osmPois.filter((p) => p.kind === 'fuel');
    rawTotal += osmFuel.length;
    for (const p of osmFuel) {
      if (!inTaipei(p.lng, p.lat)) continue;
      const tooClose = feats.some((e) => {
        const [elng, elat] = e.geometry.coordinates;
        return Math.abs(elng - p.lng) < 0.0006 && Math.abs(elat - p.lat) < 0.0006;
      });
      if (tooClose) continue;
      const name = sanitizeFacilityName(p.name, '加油站');
      feats.push({
        type: 'Feature',
        properties: {
          id: makePoiId('poi-fuel', name, p.lng, p.lat),
          name,
          subcategory: '加油站',
          iconKey: 'fuel',
          source: osmSource,
          updatedAt: osmDate,
        },
        geometry: { type: 'Point', coordinates: [p.lng, p.lat] },
      });
    }

    await writeLayer('poi-fuel', 'fuel.geojson', '台灣中油（資料集 6065、16834）與 OpenStreetMap', '2026-12-07', rawTotal, feats);
  }

  // 8. 嫌惡設施（OSM，ODbL-1.0）：底圖 kind 抽取 + Geofabrik 全臺 PBF 補充擷取（電塔／變電所／污水廠／掩埋場／瓦斯槽／納骨塔／寺廟宮廟）
  {
    const feats: PoiFeature[] = [];
    let rawCount = 0;
    for (const p of osmPois) {
      const classified = classifyNimbyKind(p.kind, p.name);
      if (!classified) continue;
      rawCount += 1;
      if (!inTaipei(p.lng, p.lat)) continue;
      const name = sanitizeFacilityName(p.name, classified.subcategory);
      feats.push({
        type: 'Feature',
        properties: {
          id: makePoiId('poi-nimby-facilities', name, p.lng, p.lat),
          name,
          subcategory: classified.subcategory,
          iconKey: classified.iconKey,
          source: osmSource,
          updatedAt: osmDate,
        },
        geometry: { type: 'Point', coordinates: [p.lng, p.lat] },
      });
    }
    // 8b. 補充擷取（nimby-supplement.geojson）：底圖 pois 圖層未收錄的 OSM 標籤
    //（power=tower／power=substation／man_made=wastewater_plant／landuse=landfill／瓦斯儲槽／納骨塔／
    // amenity=place_of_worship 篩選後的寺廟宮廟），
    //由 Geofabrik 全臺 PBF 離線擷取後依城市 bbox 切分放入 poiRawDir；與底圖同子類別且 60m 內已有點位者不重複加入。
    const supplementPath = path.join(options.poiRawDir, options.nimbySupplementFile ?? 'nimby-supplement.geojson');
    if (await fileExists(supplementPath)) {
      const supplement = JSON.parse(await readFile(supplementPath, 'utf8')) as {
        features?: Array<{
          properties?: { name?: string; subcategory?: string; iconKey?: string };
          geometry?: { coordinates?: [number, number] };
        }>;
      };
      const supplementSource = 'OpenStreetMap（ODbL-1.0，Geofabrik 全臺擷取）';
      for (const sf of supplement.features ?? []) {
        const coords = sf.geometry?.coordinates;
        const sub = sf.properties?.subcategory ?? '';
        const iconKey = sf.properties?.iconKey ?? '';
        if (!coords || !sub || !iconKey) continue;
        rawCount += 1;
        const [lng, lat] = coords;
        if (!inTaipei(lng, lat)) continue;
        const tooClose = feats.some((e) => e.properties.subcategory === sub
          && Math.abs(e.geometry.coordinates[0] - lng) < 0.0006
          && Math.abs(e.geometry.coordinates[1] - lat) < 0.00055);
        if (tooClose) continue;
        const name = sanitizeFacilityName(sf.properties?.name ?? '', sub);
        feats.push({
          type: 'Feature',
          properties: {
            id: makePoiId('poi-nimby-facilities', name, lng, lat),
            name,
            subcategory: sub,
            iconKey,
            source: supplementSource,
            updatedAt: '2026-12-09',
          },
          geometry: { type: 'Point', coordinates: [lng, lat] },
        });
      }
    }
    await writeLayer('poi-nimby-facilities', 'nimby-facilities.geojson', osmSource, osmDate, rawCount, dedupeBySpatialGrid(feats, 0.0003));
  }

  // 9. 生活設施補充（amenities-supplement.geojson，Geofabrik PBF 擷取，2026-12-09）：
  // 警察／消防、停車場、台鐵／高鐵站、轉運站、交流道、學校／幼兒園、藥局、圖書館、郵局、運動中心／健身房。
  // 多數只呈現不計分；台鐵／高鐵／轉運站供交通分加分量測（2026-12-11 六運具全計入，見 build-livability-scores）。
  // 注意：此檔缺失時下列九個圖層整批缺席（其中學校 poi-schools 與藥局 poi-pharmacy 為條件找房
  // 的設施條件，缺失時找房會顯示「圖層載入失敗」）；2026-12-10 九市重建即因此漏掉學校圖層。
  // 缺失時必須在組裝 log 大聲告警，不可靜默略過。
  const AMENITY_LAYER_FILES: ReadonlyArray<readonly [string, string]> = [
    ['poi-public-safety', 'public-safety.geojson'],
    ['poi-parking', 'parking.geojson'],
    ['poi-rail-stations', 'rail-stations.geojson'],
    ['poi-transfer-stations', 'transfer-stations.geojson'],
    ['poi-interchanges', 'interchanges.geojson'],
    ['poi-schools', 'schools.geojson'],
    ['poi-pharmacy', 'pharmacy.geojson'],
    ['poi-library', 'library.geojson'],
    ['poi-post-office', 'post-office.geojson'],
    ['poi-sports', 'sports.geojson'],
  ];
  {
    const amenitiesPath = path.join(options.poiRawDir, options.amenitiesSupplementFile ?? 'amenities-supplement.geojson');
    const busStationsPath = path.join(options.poiRawDir, options.busStationsSupplementFile ?? 'bus-stations-supplement.geojson');
    const hasBusStations = await fileExists(busStationsPath);
    if (!hasBusStations) {
      console.warn(
        `[POI] 缺少轉運站補充檔 ${busStationsPath}：poi-transfer-stations 圖層將缺席，交通分轉運站加分無量測。請以 scripts/extract-bus-stations-osm.py 自 Geofabrik PBF 擷取後放入 poiRawDir。`,
      );
    }
    if (await fileExists(amenitiesPath)) {
      const supplement = JSON.parse(await readFile(amenitiesPath, 'utf8')) as {
        features?: Array<{ properties?: AmenityRawProps; geometry?: { coordinates?: [number, number] } }>;
      };
      if (hasBusStations) {
        const busStations = JSON.parse(await readFile(busStationsPath, 'utf8')) as typeof supplement;
        supplement.features = [...(supplement.features ?? []), ...(busStations.features ?? [])];
      }
      const supplementSource = 'OpenStreetMap（ODbL-1.0，Geofabrik 全臺擷取）';
      const byLayer = new Map<string, PoiFeature[]>();
      const rawByLayer = new Map<string, number>();
      for (const sf of supplement.features ?? []) {
        const coords = sf.geometry?.coordinates;
        if (!coords) continue;
        const classified = classifyAmenityFeature(sf.properties ?? {});
        if (!classified) continue;
        rawByLayer.set(classified.layerId, (rawByLayer.get(classified.layerId) ?? 0) + 1);
        const [lng, lat] = coords;
        if (!inTaipei(lng, lat)) continue;
        const name = sanitizeFacilityName(classified.displayName, classified.subcategory);
        const list = byLayer.get(classified.layerId) ?? [];
        list.push({
          type: 'Feature',
          properties: {
            id: makePoiId(classified.layerId, name, lng, lat),
            name,
            subcategory: classified.subcategory,
            iconKey: classified.iconKey,
            source: supplementSource,
            updatedAt: '2026-12-09',
          },
          geometry: { type: 'Point', coordinates: [Math.round(lng * 1e6) / 1e6, Math.round(lat * 1e6) / 1e6] },
        });
        byLayer.set(classified.layerId, list);
      }
      for (const [layerId, filename] of AMENITY_LAYER_FILES) {
        const feats = byLayer.get(layerId) ?? [];
        if (feats.length === 0) continue;
        // 停車場同名（多為未命名 fallback）密集分布，改以座標格網去重避免同格多點重疊
        const deduped = layerId === 'poi-parking'
          ? dedupeBySpatialGrid(feats, 0.0003, false)
          : layerId === 'poi-transfer-stations'
            // 同站多物件（way＋relation／多月台 node）同名 300m 格網合併顯示
            ? dedupeBySpatialGrid(feats, 0.003)
            : dedupeBySpatialGrid(feats, 0.0003);
        await writeLayer(layerId, filename, supplementSource, '2026-12-09', rawByLayer.get(layerId) ?? 0, deduped);
      }
    } else {
      console.warn(
        `[POI] 缺少生活設施補充檔 ${amenitiesPath}：以下圖層將標為 unavailable（不寫檔）：${AMENITY_LAYER_FILES.map(([id]) => id).join('、')}。其中學校（poi-schools）與藥局（poi-pharmacy）為條件找房的設施條件，缺失時找房會顯示「圖層載入失敗」。請以 extract-amenities-osm.py 自 Geofabrik PBF 重新擷取，或自既有複本補齊。`,
      );
    }
  }

  // 抽查 4 個已知臺北市地標座標吻合度（新北不執行）
  const landmarks: Array<{ label: string; layerId: string; name: string; lng: number; lat: number }> = [];
  if (options.landmarks === false) {
    return { summaries, landmarks };
  }
  const pickLandmark = (label: string, layerId: string, matchFn: (f: PoiFeature) => boolean) => {
    const found = (generatedMap.get(layerId) ?? []).find(matchFn);
    if (found) {
      landmarks.push({
        label,
        layerId,
        name: found.properties.name,
        lng: found.geometry.coordinates[0],
        lat: found.geometry.coordinates[1],
      });
    }
  };
  pickLandmark('台北車站捷運出口', 'poi-mrt-exits', (f) => f.properties.name.includes('台北車站'));
  pickLandmark('臺大醫院', 'poi-medical', (f) => f.properties.name.includes('臺大醫院') || f.properties.name.includes('台大醫院'));
  pickLandmark('大安森林公園', 'poi-parks', (f) => f.properties.name.includes('大安森林公園'));
  pickLandmark('中油加油站（中崙站）', 'poi-fuel', (f) => f.properties.name.includes('中崙'));
  pickLandmark('北投焚化爐', 'poi-nimby-facilities', (f) => f.properties.name.includes('北投焚化'));

  return { summaries, landmarks };
}

async function main() {
  const releaseRaw = JSON.parse(await readFile(path.resolve('release.json'), 'utf8')) as { releaseId?: string | null };
  const releaseId = releaseRaw.releaseId ?? 'taipei-20261206';
  const result = await generateTaipeiPoiLayers({
    poiRawDir: path.resolve('data/raw/poi/2026-12-07'),
    pmtilesPath: path.resolve('data/cache/scaffold-and-cicd-1.2/taipei-20261206-z15.pmtiles'),
    townShpPath: path.resolve('data/raw/boundaries/7441/extracted/TOWN_MOI_1140318.shp'),
    townDbfPath: path.resolve('data/raw/boundaries/7441/extracted/TOWN_MOI_1140318.dbf'),
    addressCsvPath: path.resolve('data/raw/address/155472/address-155472.csv'),
    outputDir: path.resolve('dist', 'data', releaseId, 'poi'),
  });
  console.log(JSON.stringify(result, null, 2));
}

if (process.argv[1] && import.meta.url === pathToFileURL(path.resolve(process.argv[1])).href) {
  await main();
}

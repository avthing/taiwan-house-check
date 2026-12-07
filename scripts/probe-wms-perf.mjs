/**
 * 本機 WMS 圖磚載入效能與 Cache API 命中量測腳本（對齊 512px 切片與 24 小時快取）。
 * 用法：node scripts/probe-wms-perf.mjs [proxyBaseUrl]
 */

const PROXY = process.argv[2] ?? 'http://127.0.0.1:8787/api/wms/gsmma';
const ORIGIN = 20_037_508.342789244;

function tile3857(z, x, y) {
  const n = 2 ** z;
  const size = (2 * ORIGIN) / n;
  const minx = -ORIGIN + x * size;
  const maxy = ORIGIN - y * size;
  return [minx, maxy - size, minx + size, maxy];
}

function lonlat2tile(lon, lat, z) {
  const n = 2 ** z;
  const x = Math.floor(((lon + 180) / 360) * n);
  const r = (lat * Math.PI) / 180;
  const y = Math.floor(((1 - Math.log(Math.tan(r) + 1 / Math.cos(r)) / Math.PI) / 2) * n);
  return [x, y];
}

function proxyUrl(layer, z, x, y, size) {
  const [a, b, c, d] = tile3857(z, x, y);
  return `${PROXY}?SERVICE=WMS&VERSION=1.3.0&REQUEST=GetMap&LAYERS=${layer}&STYLES=&CRS=EPSG:3857&BBOX=${a},${b},${c},${d}&WIDTH=${size}&HEIGHT=${size}&FORMAT=image/png&TRANSPARENT=TRUE`;
}

async function timed(url) {
  const t = performance.now();
  const r = await fetch(url);
  const buf = await r.arrayBuffer();
  return {
    ms: performance.now() - t,
    status: r.status,
    bytes: buf.byteLength,
    cacheHeader: r.headers.get('X-Wms-Cache') ?? 'NONE',
    cacheControl: r.headers.get('Cache-Control') ?? '',
  };
}

async function pool(urls, concurrency) {
  const out = new Array(urls.length);
  let i = 0;
  await Promise.all(
    Array.from({ length: concurrency }, async () => {
      while (i < urls.length) {
        const k = i++;
        out[k] = await timed(urls[k]);
      }
    }),
  );
  return out;
}

function summarize(results) {
  const ms = results.map((r) => r.ms).sort((a, b) => a - b);
  const avg = ms.reduce((s, v) => s + v, 0) / ms.length;
  const hits = results.filter((r) => r.cacheHeader === 'HIT').length;
  const misses = results.filter((r) => r.cacheHeader === 'MISS').length;
  const non200 = results.filter((r) => r.status !== 200).length;
  return {
    count: results.length,
    avgMs: Math.round(avg),
    medianMs: Math.round(ms[ms.length >> 1]),
    maxMs: Math.round(ms[ms.length - 1]),
    hits,
    misses,
    non200,
    cacheControl: results[0]?.cacheControl ?? '',
  };
}

const faultLayer = 'WMS/25K_Geomap_fault_2021';

// 512px 切片 6 張（涵蓋台北市 zoom 10 等效範圍，對應 256px z11 的 24 張）
const [x10, y10] = lonlat2tile(121.545, 25.04, 10);
const grid512 = [];
for (let dx = -2; dx < 1; dx++) {
  for (let dy = -1; dy < 1; dy++) {
    grid512.push([10, x10 + dx, y10 + dy]);
  }
}
const urls512 = grid512.map(([z, x, y]) => proxyUrl(faultLayer, z, x, y, 512));

let t0 = performance.now();
const firstRun = await pool(urls512, 6);
const firstTotalMs = Math.round(performance.now() - t0);

t0 = performance.now();
const secondRun = await pool(urls512, 6);
const secondTotalMs = Math.round(performance.now() - t0);

// 驗證台中車籠埔敏感區有實質圖面（遠大於台北 350 bytes 空白圖）
const sensLayer = 'WMS/Sensitive_area_fault';
const [tx, ty] = lonlat2tile(120.75, 24.15, 11);
const [bx, by] = lonlat2tile(121.545, 25.04, 11);
const taipeiSens = await timed(proxyUrl(sensLayer, 11, bx, by, 512));
const taichungSens = await timed(proxyUrl(sensLayer, 11, tx, ty, 512));

console.log(JSON.stringify({
  proxy: PROXY,
  tileSize: 512,
  firstRun: { totalMs: firstTotalMs, ...summarize(firstRun) },
  secondRun: { totalMs: secondTotalMs, ...summarize(secondRun) },
  sensitiveZoneCheck: {
    taipei512: { status: taipeiSens.status, bytes: taipeiSens.bytes },
    taichungChelungpu512: { status: taichungSens.status, bytes: taichungSens.bytes },
  },
}, null, 2));

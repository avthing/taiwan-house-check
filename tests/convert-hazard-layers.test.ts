import { describe, expect, it } from 'vitest';
import {
  convertDebrisFlowShpToGeoJson,
  convertFaultGeoJson,
  convertLiquefactionGeoJson,
  convertSensitiveShpToGeoJson,
  filterGeoJsonByBbox,
  normalizeDebrisFlowRisk,
  parseDbfHazard,
  simplifyRingDouglasPeucker,
} from '../scripts/convert-hazard-layers';

// ---------------------------------------------------------------------------
// 合成 Shapefile / DBF 建構（結構同 tests/flood-shp.test.ts；座標為 TWD97 TM2 公尺）。
// ---------------------------------------------------------------------------

type Ring = [number, number][];

function buildShp(records: { rings: Ring[] }[]): Buffer {
  const recordBuffers: Buffer[] = [];
  records.forEach((record, i) => {
    const parts: number[] = [];
    const points: Ring = [];
    for (const ring of record.rings) {
      parts.push(points.length);
      points.push(...ring);
    }
    const xs = points.map((p) => p[0]);
    const ys = points.map((p) => p[1]);
    const contentLength = 4 + 32 + 4 + 4 + parts.length * 4 + points.length * 16;
    const buf = Buffer.alloc(8 + contentLength);
    buf.writeInt32BE(i + 1, 0);
    buf.writeInt32BE(contentLength / 2, 4);
    let o = 8;
    buf.writeInt32LE(5, o); o += 4;
    buf.writeDoubleLE(Math.min(...xs), o); buf.writeDoubleLE(Math.min(...ys), o + 8);
    buf.writeDoubleLE(Math.max(...xs), o + 16); buf.writeDoubleLE(Math.max(...ys), o + 24); o += 32;
    buf.writeInt32LE(parts.length, o); o += 4;
    buf.writeInt32LE(points.length, o); o += 4;
    for (const start of parts) { buf.writeInt32LE(start, o); o += 4; }
    for (const [x, y] of points) { buf.writeDoubleLE(x, o); buf.writeDoubleLE(y, o + 8); o += 16; }
    recordBuffers.push(buf);
  });
  const body = Buffer.concat(recordBuffers);
  const header = Buffer.alloc(100);
  header.writeInt32BE(9994, 0);
  header.writeInt32BE((100 + body.length) / 2, 24);
  header.writeInt32LE(1000, 28);
  header.writeInt32LE(5, 32);
  return Buffer.concat([header, body]);
}

function buildDbf(fields: { name: string; length: number }[], rows: Record<string, Buffer>[]): Buffer {
  const headerLength = 32 + fields.length * 32 + 1;
  const recordLength = 1 + fields.reduce((sum, f) => sum + f.length, 0);
  const header = Buffer.alloc(headerLength);
  header[0] = 0x03;
  header.writeUInt32LE(rows.length, 4);
  header.writeUInt16LE(headerLength, 8);
  header.writeUInt16LE(recordLength, 10);
  fields.forEach((field, i) => {
    const off = 32 + i * 32;
    header.write(field.name, off, 11, 'ascii');
    header[off + 11] = 0x43;
    header[off + 16] = field.length;
  });
  header[headerLength - 1] = 0x0d;
  const recordBuffers = rows.map((row) => {
    const buf = Buffer.alloc(recordLength);
    buf[0] = 0x20;
    let pos = 1;
    for (const field of fields) {
      const value = row[field.name] ?? Buffer.alloc(0);
      value.copy(buf, pos, 0, Math.min(value.length, field.length));
      pos += field.length;
    }
    return buf;
  });
  return Buffer.concat([header, ...recordBuffers, Buffer.from([0x1a])]);
}

function textBuf(text: string): Buffer {
  return Buffer.from(text, 'utf8');
}

/** 臺北一帶 TWD97 順時針正方形環（100m 邊長）。 */
function cwSquare(x: number, y: number, size: number): Ring {
  return [[x, y], [x, y + size], [x + size, y + size], [x + size, y], [x, y]];
}

describe('土石流 Risk 等級正規化', () => {
  it('Risk／Potential 欄位：高／中／低（中文、含後綴、英文）', () => {
    expect(normalizeDebrisFlowRisk({ Risk: '高' })).toBe('high');
    expect(normalizeDebrisFlowRisk({ Risk: '高風險' })).toBe('high');
    expect(normalizeDebrisFlowRisk({ Risk: 'HIGH' })).toBe('high');
    expect(normalizeDebrisFlowRisk({ Risk: '中' })).toBe('medium');
    expect(normalizeDebrisFlowRisk({ Risk: '中風險' })).toBe('medium');
    expect(normalizeDebrisFlowRisk({ Risk: 'MEDIUM' })).toBe('medium');
    expect(normalizeDebrisFlowRisk({ Risk: '低' })).toBe('low');
    expect(normalizeDebrisFlowRisk({ Risk: '低風險' })).toBe('low');
    expect(normalizeDebrisFlowRisk({ Risk: 'Low' })).toBe('low');
    expect(normalizeDebrisFlowRisk({ Potential: '高' })).toBe('high');
  });

  it('未識別的值直接拋錯，不靜默歸類', () => {
    expect(() => normalizeDebrisFlowRisk({ Risk: 'A' })).toThrow('無法判定土石流 Risk 等級');
    expect(() => normalizeDebrisFlowRisk({})).toThrow('無法判定土石流 Risk 等級');
  });

  it('實測第四值「持續觀察」（J25／J73 皆有）歸入最低級距 low', () => {
    expect(normalizeDebrisFlowRisk({ Risk: '持續觀察' })).toBe('low');
  });
});

describe('DBF Big5 解碼', () => {
  it('Risk 欄位 Big5 位元組（高＝B0AA、中＝A4A4、低＝A743）正確解碼', () => {
    const dbf = buildDbf(
      [{ name: 'Risk', length: 10 }],
      [
        { Risk: Buffer.from([0xb0, 0xaa]) },
        { Risk: Buffer.from([0xa4, 0xa4]) },
        { Risk: Buffer.from([0xa7, 0x43]) },
      ],
    );
    const rows = parseDbfHazard(dbf);
    expect(rows.map((r) => r.Risk)).toEqual(['高', '中', '低']);
    expect(rows.map((r) => normalizeDebrisFlowRisk(r))).toEqual(['high', 'medium', 'low']);
  });

  it('UTF-8 值不受 Big5 備援影響', () => {
    const dbf = buildDbf(
      [{ name: 'Risk', length: 10 }],
      [{ Risk: textBuf('高風險') }],
    );
    expect(parseDbfHazard(dbf)[0].Risk).toBe('高風險');
  });
});

describe('地質敏感區 SHP 轉換', () => {
  it('多筆記錄合併為單一 MultiPolygon，座標轉為 WGS84', () => {
    const shp = buildShp([
      { rings: [cwSquare(300000, 2770000, 100)] },
      { rings: [cwSquare(300500, 2770500, 200)] },
    ]);
    const dbf = buildDbf([{ name: 'ID', length: 5 }], [{ ID: textBuf('1') }, { ID: textBuf('2') }]);
    const { geojson, summary } = convertSensitiveShpToGeoJson(shp, dbf, { toleranceM: 0 });
    expect(summary.recordCount).toBe(2);
    expect(summary.polygonCount).toBe(2);
    expect(geojson.features).toHaveLength(1);
    expect(geojson.features[0].geometry.type).toBe('MultiPolygon');
    const coords = geojson.features[0].geometry.coordinates as number[][][][];
    const [lng, lat] = coords[0][0][0];
    expect(lng).toBeGreaterThan(121);
    expect(lng).toBeLessThan(122);
    expect(lat).toBeGreaterThan(24.9);
    expect(lat).toBeLessThan(25.2);
    expect(geojson.metadata.sourceYear).toBe('110.7 修正公告');
  });

  it('SHP／DBF 筆數不一致時拋錯', () => {
    const shp = buildShp([{ rings: [cwSquare(300000, 2770000, 100)] }]);
    const dbf = buildDbf([{ name: 'ID', length: 5 }], [{ ID: textBuf('1') }, { ID: textBuf('2') }]);
    expect(() => convertSensitiveShpToGeoJson(shp, dbf)).toThrow('記錄數');
  });

  it('經緯度量級座標拒絕轉換（.prj 誤標時以座標量級把關）', () => {
    const shp = buildShp([{ rings: [cwSquare(121.5, 25.0, 0.01)] }]);
    const dbf = buildDbf([{ name: 'ID', length: 5 }], [{ ID: textBuf('1') }]);
    expect(() => convertSensitiveShpToGeoJson(shp, dbf)).toThrow('非 TWD97 公尺值');
  });
});

describe('土石流 SHP 轉換', () => {
  it('依 Risk 分組為三個圖元（Big5 欄位亦可）', () => {
    const shp = buildShp([
      { rings: [cwSquare(300000, 2770000, 100)] },
      { rings: [cwSquare(300500, 2770500, 100)] },
      { rings: [cwSquare(301000, 2771000, 100)] },
    ]);
    const dbf = buildDbf(
      [{ name: 'Risk', length: 10 }],
      [
        { Risk: Buffer.from([0xb0, 0xaa]) },
        { Risk: Buffer.from([0xa4, 0xa4]) },
        { Risk: Buffer.from([0xa7, 0x43]) },
      ],
    );
    const { geojson, summary } = convertDebrisFlowShpToGeoJson(shp, dbf, { toleranceM: 0 });
    expect(summary.recordCount).toBe(3);
    expect(summary.polygonCount).toBe(3);
    expect(geojson.features.map((f) => f.properties.risk)).toEqual(['high', 'medium', 'low']);
  });

  it('clipBbox 逐筆過濾：只保留頂點落入縣市框的溪流', () => {
    const shp = buildShp([
      { rings: [cwSquare(300000, 2770000, 100)] },
      { rings: [cwSquare(350000, 2600000, 100)] },
    ]);
    const dbf = buildDbf(
      [{ name: 'Risk', length: 10 }],
      [{ Risk: textBuf('高') }, { Risk: textBuf('低') }],
    );
    const { geojson, summary } = convertDebrisFlowShpToGeoJson(shp, dbf, {
      toleranceM: 0,
      clipBbox: [121.4, 24.9, 121.7, 25.3],
    });
    expect(summary.recordCount).toBe(2);
    expect(summary.clippedOutCount).toBe(1);
    expect(summary.polygonCount).toBe(1);
    expect(geojson.features).toHaveLength(1);
    expect(geojson.features[0].properties.risk).toBe('high');
  });
});

describe('斷層 GeoJSON 正規化', () => {
  it('只保留線幾何，座標四捨五入至 6 位小數', () => {
    const { geojson, featureCount, skippedCount } = convertFaultGeoJson({
      features: [
        { properties: { Name: '車籠埔斷層', Type: '第一類' }, geometry: { type: 'LineString', coordinates: [[121.123456789, 25.0123456789], [121.2, 25.1]] } },
        { properties: {}, geometry: { type: 'Point', coordinates: [121.5, 25.0] } },
      ],
    });
    expect(featureCount).toBe(1);
    expect(skippedCount).toBe(1);
    expect(geojson.features[0].properties).toEqual({ name: '車籠埔斷層', type: '第一類' });
    expect(geojson.features[0].geometry.coordinates).toEqual([[121.123457, 25.012346], [121.2, 25.1]]);
    expect(geojson.metadata.sourceYear).toBe('2021 年版');
  });

  it('非 WGS84 座標（如 3857 公尺值）拒絕轉換', () => {
    expect(() => convertFaultGeoJson({
      features: [{ properties: {}, geometry: { type: 'LineString', coordinates: [[13450000, 2900000], [13451000, 2900100]] } }],
    })).toThrow('超出臺灣經緯度範圍');
  });
});

describe('土壤液化 GeoJSON 正規化', () => {
  it('TYPE＋Yr 對應 level＋year', () => {
    const { geojson, featureCount } = convertLiquefactionGeoJson({
      features: [
        { properties: { TYPE: 'HIGH', Yr: '2026' }, geometry: { type: 'Polygon', coordinates: [[[121.5, 25.0], [121.51, 25.0], [121.51, 25.01], [121.5, 25.01], [121.5, 25.0]]] } },
        { properties: { TYPE: 'NOT', Yr: null }, geometry: { type: 'Polygon', coordinates: [[[121.6, 25.0], [121.61, 25.0], [121.61, 25.01], [121.6, 25.01], [121.6, 25.0]]] } },
        { properties: { TYPE: 'LOW', Yr: '2021' }, geometry: { type: 'Polygon', coordinates: [[[121.7, 25.0], [121.71, 25.0], [121.71, 25.01], [121.7, 25.01], [121.7, 25.0]]] } },
      ],
    });
    expect(featureCount).toBe(3);
    expect(geojson.features.map((f) => f.properties)).toEqual([
      { level: 'high', year: '2026' },
      { level: 'none', year: null },
      { level: 'low', year: '2021' },
    ]);
  });

  it('未預期的 TYPE 直接拋錯', () => {
    expect(() => convertLiquefactionGeoJson({
      features: [{ properties: { TYPE: 'UNKNOWN', Yr: '2026' }, geometry: { type: 'Polygon', coordinates: [[[121.5, 25.0], [121.51, 25.0], [121.51, 25.01], [121.5, 25.01], [121.5, 25.0]]] } }],
    })).toThrow('格式未預期');
  });
});

describe('全臺檔 bbox 裁切', () => {
  it('只保留與縣市 bbox 相交的圖元', () => {
    const clipped = filterGeoJsonByBbox(
      {
        type: 'FeatureCollection',
        metadata: {},
        features: [
          { type: 'Feature', properties: { level: 'high' }, geometry: { type: 'Polygon', coordinates: [[[121.5, 25.0], [121.51, 25.0], [121.51, 25.01], [121.5, 25.01], [121.5, 25.0]]] } },
          { type: 'Feature', properties: { level: 'low' }, geometry: { type: 'Polygon', coordinates: [[[120.1, 22.6], [120.11, 22.6], [120.11, 22.61], [120.1, 22.61], [120.1, 22.6]]] } },
        ],
      },
      [121.4, 24.9, 121.6, 25.1],
    );
    expect(clipped.features).toHaveLength(1);
    expect(clipped.features[0].properties.level).toBe('high');
    expect(clipped.metadata.clippedFeatureCount).toBe(1);
  });
});

describe('Douglas-Peucker 環簡化', () => {
  it('直線密集點壓縮，轉角保留', () => {
    const ring: [number, number][] = [
      [0, 0], [10, 0], [20, 0], [30, 0], [40, 0], [40, 40], [0, 40], [0, 0],
    ];
    const simplified = simplifyRingDouglasPeucker(ring, 5);
    expect(simplified).toEqual([[0, 0], [40, 0], [40, 40], [0, 40], [0, 0]]);
  });

  it('容差 0 時原樣回傳', () => {
    const ring: [number, number][] = [[0, 0], [10, 0], [20, 0], [20, 20], [0, 20], [0, 0]];
    expect(simplifyRingDouglasPeucker(ring, 0)).toEqual(ring);
  });
});

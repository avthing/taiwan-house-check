import { describe, expect, it } from 'vitest';
import {
  convertFloodShpToGeoJson,
  normalizeGen3DepthClass,
  resolveGen3DepthClass,
  scenarioKeyOf,
} from '../scripts/convert-flood-shp';

// ---------------------------------------------------------------------------
// 合成 Shapefile / DBF 建構（僅供測試）：座標為 TWD97 TM2（公尺）。
// ---------------------------------------------------------------------------

type Ring = [number, number][];

function buildShp(records: { rings: Ring[] }[], shapeType: 5 | 15 = 5): Buffer {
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
    const zBytes = shapeType === 15 ? 16 + points.length * 8 + 16 + points.length * 8 : 0;
    const contentLength = 4 + 32 + 4 + 4 + parts.length * 4 + points.length * 16 + zBytes;
    const buf = Buffer.alloc(8 + contentLength);
    buf.writeInt32BE(i + 1, 0);
    buf.writeInt32BE(contentLength / 2, 4);
    let o = 8;
    buf.writeInt32LE(shapeType, o); o += 4;
    buf.writeDoubleLE(Math.min(...xs), o); buf.writeDoubleLE(Math.min(...ys), o + 8);
    buf.writeDoubleLE(Math.max(...xs), o + 16); buf.writeDoubleLE(Math.max(...ys), o + 24); o += 32;
    buf.writeInt32LE(parts.length, o); o += 4;
    buf.writeInt32LE(points.length, o); o += 4;
    for (const start of parts) { buf.writeInt32LE(start, o); o += 4; }
    for (const [x, y] of points) { buf.writeDoubleLE(x, o); buf.writeDoubleLE(y, o + 8); o += 16; }
    // PolygonZ 的 Z／M 區段（值全 0）位於點位之後，轉換器應依記錄長度略過
    recordBuffers.push(buf);
  });
  const body = Buffer.concat(recordBuffers);
  const header = Buffer.alloc(100);
  header.writeInt32BE(9994, 0);
  header.writeInt32BE((100 + body.length) / 2, 24);
  header.writeInt32LE(1000, 28);
  header.writeInt32LE(shapeType, 32);
  return Buffer.concat([header, body]);
}

function buildDbf(fields: { name: string; length: number }[], rows: Record<string, string>[]): Buffer {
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
    header[off + 11] = 0x43; // 'C'
    header[off + 16] = field.length;
  });
  header[headerLength - 1] = 0x0d;
  const recordBuffers = rows.map((row) => {
    const buf = Buffer.alloc(recordLength);
    buf[0] = 0x20;
    let pos = 1;
    for (const field of fields) {
      const value = (row[field.name] ?? '').padEnd(field.length, ' ').slice(0, field.length);
      buf.write(value, pos, field.length, 'utf8');
      pos += field.length;
    }
    return buf;
  });
  return Buffer.concat([header, ...recordBuffers, Buffer.from([0x1a])]);
}

/** 順時針（負面積）正方形環。 */
function cwSquare(x: number, y: number, size: number): Ring {
  return [[x, y], [x, y + size], [x + size, y + size], [x + size, y], [x, y]];
}

/** 逆時針（正面積）正方形環。 */
function ccwSquare(x: number, y: number, size: number): Ring {
  return [[x, y], [x + size, y], [x + size, y + size], [x, y + size], [x, y]];
}

function signedArea(ring: readonly (readonly number[])[]): number {
  let area = 0;
  for (let i = 0; i < ring.length - 1; i += 1) {
    area += ring[i][0] * ring[i + 1][1] - ring[i + 1][0] * ring[i][1];
  }
  return area / 2;
}

describe('第三代淹水深度級距正規化', () => {
  it('各縣市字串格式正規化為標準級距', () => {
    expect(normalizeGen3DepthClass('0.3-0.5')).toBe('0.3-0.5');
    expect(normalizeGen3DepthClass('0.3m~0.5m')).toBe('0.3-0.5');
    expect(normalizeGen3DepthClass('0.5m~1m')).toBe('0.5-1');
    expect(normalizeGen3DepthClass('>3m')).toBe('>3');
    expect(normalizeGen3DepthClass('>3')).toBe('>3');
    expect(normalizeGen3DepthClass(' 1-2 ')).toBe('1-2');
    expect(normalizeGen3DepthClass('0-0.3')).toBe('0-0.3');
    expect(normalizeGen3DepthClass('<0.3')).toBe('0-0.3');
    expect(normalizeGen3DepthClass('說明文字')).toBeNull();
    expect(normalizeGen3DepthClass('350')).toBeNull();
  });

  it('級距判定：type 欄位優先，其次值格式，最後 GRIDCODE', () => {
    expect(resolveGen3DepthClass({ type: '0.5-1', GRIDCODE: '2' })).toBe('0.5-1');
    expect(resolveGen3DepthClass({ '亂碼欄位': '0.3m~0.5m', A: '123' })).toBe('0.3-0.5');
    expect(resolveGen3DepthClass({ GRIDCODE: '6', note: '本圖為定量降水模擬' })).toBe('>3');
    expect(() => resolveGen3DepthClass({ foo: 'bar' })).toThrow();
  });

  it('情境檔名正規化鍵涵蓋各縣市慣例', () => {
    expect(scenarioKeyOf('24h200r')).toBe('24h200');
    expect(scenarioKeyOf('24Hr350r')).toBe('24h350');
    expect(scenarioKeyOf('24h500')).toBe('24h500');
    expect(scenarioKeyOf('24hr650mm')).toBe('24h650');
    expect(scenarioKeyOf('ty_24h_200mm')).toBe('24h200');
    expect(scenarioKeyOf('06hr150mm')).toBe('6h150');
    expect(scenarioKeyOf('something-else')).toBeNull();
  });
});

describe('convertFloodShpToGeoJson', () => {
  it('混合環方向以涵蓋關係組裝、洞環正確扣除、0–0.3 m 級距不收錄', () => {
    // 記錄 1（0.3-0.5）：外環以逆時針給定、洞環也以逆時針給定（方向慣例混雜的實檔情境），
    // 另有一獨立順時針小格。涵蓋組裝應得到 2 個多邊形、淨面積 (1000² − 100²) + 40²。
    const shp = buildShp([
      { rings: [ccwSquare(300000, 2770000, 1000), ccwSquare(300450, 2770450, 100), cwSquare(305000, 2775000, 40)] },
      { rings: [cwSquare(300000, 2770000, 40)] },
      { rings: [cwSquare(310000, 2780000, 40)] },
    ]);
    const dbf = buildDbf(
      [{ name: 'GRIDCODE', length: 4 }, { name: 'type', length: 8 }],
      [
        { GRIDCODE: '2', type: '0.3-0.5' },
        { GRIDCODE: '1', type: '0-0.3' },
        { GRIDCODE: '3', type: '0.5-1' },
      ],
    );

    const result = convertFloodShpToGeoJson(shp, dbf, '24h350');
    expect(result.recordCount).toBe(3);
    expect(result.depthLevels).toEqual(['0.3-0.5', '0.5-1']);
    expect(result.excludedShallowAreaKm2).toBeCloseTo(0.0016, 3);
    // (1000000 − 10000 + 1600 + 1600) m² = 0.9932 km²
    expect(result.floodedAreaKm2).toBeCloseTo(0.993, 2);

    const shallow = result.geojson.features.find((f) => f.properties.depthLevel === '0.3-0.5');
    expect(shallow).toBeDefined();
    expect(shallow!.properties).toMatchObject({ scenario: '24h350', rainfallUnit: 'mm', depthUnit: 'm', minDepthCm: 30, polygonCount: 2 });
    // TWD97 (300000, 2770000) 約為 lng 121.496、lat 25.037
    const outer = shallow!.geometry.coordinates[0][0];
    expect(outer[0][0]).toBeGreaterThan(121.49);
    expect(outer[0][0]).toBeLessThan(121.51);
    expect(outer[0][1]).toBeGreaterThan(25.03);
    expect(outer[0][1]).toBeLessThan(25.05);
    // GeoJSON 右手定則：外環正面積、洞環負面積
    expect(signedArea(outer)).toBeGreaterThan(0);
    expect(shallow!.geometry.coordinates[0]).toHaveLength(2);
    expect(signedArea(shallow!.geometry.coordinates[0][1])).toBeLessThan(0);
  });

  it('無 type 欄位時以 GRIDCODE 判定級距（桃園格式）', () => {
    const shp = buildShp([{ rings: [cwSquare(300000, 2770000, 40)] }]);
    const dbf = buildDbf(
      [{ name: 'GRIDCODE', length: 4 }, { name: 'note', length: 16 }],
      [{ GRIDCODE: '4', note: 'rainfall scenario' }],
    );
    const result = convertFloodShpToGeoJson(shp, dbf, '24h200');
    expect(result.depthLevels).toEqual(['1-2']);
    expect(result.geojson.features[0].properties.minDepthCm).toBe(100);
  });

  it('PolygonZ（ShapeType 15）檔案可正常轉換（臺中格式）', () => {
    const shp = buildShp([{ rings: [cwSquare(300000, 2770000, 40)] }], 15);
    const dbf = buildDbf([{ name: 'type', length: 8 }], [{ type: '0.3-0.5' }]);
    const result = convertFloodShpToGeoJson(shp, dbf, '24h200');
    expect(result.polygonCount).toBe(1);
    expect(result.floodedAreaKm2).toBeCloseTo(0.0016, 3);
    expect(result.depthLevels).toEqual(['0.3-0.5']);
  });

  it('級距欄位名為非 ASCII 時以值格式判定（新竹格式）', () => {
    const shp = buildShp([{ rings: [cwSquare(300000, 2770000, 40)] }]);
    const dbf = buildDbf(
      [{ name: 'depth', length: 10 }, { name: 'A', length: 16 }],
      [{ depth: '2m~3m', A: '1600' }],
    );
    const result = convertFloodShpToGeoJson(shp, dbf, '24h500');
    expect(result.depthLevels).toEqual(['2-3']);
    expect(result.geojson.features[0].properties.minDepthCm).toBe(200);
  });
});

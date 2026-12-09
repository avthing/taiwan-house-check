import { describe, expect, it } from 'vitest';
import {
  FOCUS_RADII_M,
  buildFocusCirclesGeoJson,
  countFacilitiesWithinRadii,
  extractPointCoordinates,
  geodesicCircleCoordinates,
  haversineMeters,
} from '../src/focusMode';
import type { LngLat } from '../src/focusMode';

const CENTER: LngLat = [121.545, 25.042];

describe('haversineMeters', () => {
  it('同點距離為 0', () => {
    expect(haversineMeters(CENTER, CENTER)).toBe(0);
  });

  it('緯度 0.001° 約 111.2 公尺、經度在臺北緯度 0.001° 約 100.8 公尺', () => {
    const north = haversineMeters(CENTER, [CENTER[0], CENTER[1] + 0.001]);
    expect(north).toBeGreaterThan(110);
    expect(north).toBeLessThan(112.5);
    const east = haversineMeters(CENTER, [CENTER[0] + 0.001, CENTER[1]]);
    expect(east).toBeGreaterThan(99.5);
    expect(east).toBeLessThan(102);
  });
});

describe('geodesicCircleCoordinates', () => {
  it('產生封閉環且環上各點到中心距離皆等於半徑（地理距離，非經緯度直畫）', () => {
    const ring = geodesicCircleCoordinates(CENTER, 1000);
    expect(ring).toHaveLength(129);
    expect(ring[0][0]).toBeCloseTo(ring[128][0], 10);
    expect(ring[0][1]).toBeCloseTo(ring[128][1], 10);
    for (const idx of [0, 16, 32, 48, 64, 80, 96, 112]) {
      const d = haversineMeters(CENTER, ring[idx]);
      expect(d).toBeGreaterThan(995);
      expect(d).toBeLessThan(1005);
    }
    // 東側點的經度位移應明顯大於北側點的緯度位移（cos(lat) 修正），證明不是用經緯度等距直畫
    const northShift = Math.abs(ring[0][1] - CENTER[1]);
    const eastShift = Math.abs(ring[32][0] - CENTER[0]);
    expect(eastShift).toBeGreaterThan(northShift * 1.05);
  });
});

describe('buildFocusCirclesGeoJson', () => {
  it('包含 500／1000／1500m 三個環（大圈在前）與三個距離標籤點', () => {
    const fc = buildFocusCirclesGeoJson(CENTER);
    const rings = fc.features.filter((f) => f.properties.kind === 'ring');
    const labels = fc.features.filter((f) => f.properties.kind === 'label');
    expect(rings.map((f) => f.properties.radiusM)).toEqual([1500, 1000, 500]);
    expect(labels.map((f) => f.properties.label)).toEqual(['500m', '1000m', '1500m']);
    // 標籤點位於對應圓的正北邊，距離約等於半徑
    for (const label of labels) {
      if (label.geometry.type !== 'Point') throw new Error('label 應為 Point');
      const d = haversineMeters(CENTER, label.geometry.coordinates);
      expect(Math.abs(d - label.properties.radiusM)).toBeLessThan(2);
      expect(label.geometry.coordinates[1]).toBeGreaterThan(CENTER[1]);
    }
    expect(FOCUS_RADII_M).toEqual([500, 1000, 1500]);
  });
});

describe('countFacilitiesWithinRadii', () => {
  it('以累計制計算 500／1000／1500m 內的點數', () => {
    // 以經度偏移在臺北緯度換算：0.003°≈302m、0.008°≈806m、0.012°≈1209m、0.02°≈2015m
    const points: LngLat[] = [
      [CENTER[0] + 0.003, CENTER[1]],
      [CENTER[0] + 0.008, CENTER[1]],
      [CENTER[0] + 0.012, CENTER[1]],
      [CENTER[0] + 0.02, CENTER[1]],
    ];
    expect(countFacilitiesWithinRadii(CENTER, points)).toEqual([1, 2, 3]);
  });

  it('無點位時全為 0', () => {
    expect(countFacilitiesWithinRadii(CENTER, [])).toEqual([0, 0, 0]);
  });
});

describe('extractPointCoordinates', () => {
  it('只擷取合法 Point 座標，忽略其他幾何與壞資料', () => {
    const data = {
      type: 'FeatureCollection',
      features: [
        { type: 'Feature', geometry: { type: 'Point', coordinates: [121.5, 25.0] }, properties: {} },
        { type: 'Feature', geometry: { type: 'LineString', coordinates: [[121.5, 25.0]] }, properties: {} },
        { type: 'Feature', geometry: { type: 'Point', coordinates: ['x', null] }, properties: {} },
        { type: 'Feature', geometry: null, properties: {} },
      ],
    };
    expect(extractPointCoordinates(data)).toEqual([[121.5, 25.0]]);
    expect(extractPointCoordinates(null)).toEqual([]);
    expect(extractPointCoordinates({})).toEqual([]);
  });
});

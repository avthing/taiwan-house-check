import { describe, expect, it } from 'vitest';
import {
  createLocationMeasurer,
  findDistrictAtPoint,
  haversineMeters,
} from '../src/locationMeasure';
import type { LocationMeasureInput, PoiLayerData } from '../src/locationMeasure';
import { buildLivabilityScore } from '../src/livabilityScore';

const CENTER: [number, number] = [121.5, 25.0];

/** 在中心點東方約 distM 公尺處產生座標（以模組自身距離函式反推，誤差 < 1m）。 */
function eastOf(center: [number, number], distM: number): [number, number] {
  let lng = center[0];
  // 以二分搜尋找經度位移（緯度 25° 附近每 0.001° 經度 ≈ 100.8m）
  let lo = 0;
  let hi = 0.05;
  for (let i = 0; i < 40; i += 1) {
    const mid = (lo + hi) / 2;
    if (haversineMeters(center[0], center[1], center[0] + mid, center[1]) < distM) lo = mid;
    else hi = mid;
  }
  lng = center[0] + (lo + hi) / 2;
  return [lng, center[1]];
}

function layer(points: PoiLayerData['points'], updatedAt: string | null = '2026-12-06'): PoiLayerData {
  return { points, updatedAt };
}

function baseInput(overrides: Partial<LocationMeasureInput> = {}): LocationMeasureInput {
  return {
    mrt: layer([]),
    bus: layer([]),
    stores: layer([]),
    medical: layer([]),
    parks: layer([]),
    fuel: layer([]),
    nimbyFacilities: layer([]),
    floodScenarios: [],
    includeFlood: false,
    hazardUpdatedAt: null,
    ...overrides,
  };
}

describe('任意位置量測（src/locationMeasure）', () => {
  it('最近距離與半徑計數：同點距離 0、500m 內商店計數正確', () => {
    const storeNear = eastOf(CENTER, 200);
    const storeFar = eastOf(CENTER, 700);
    const measurer = createLocationMeasurer(baseInput({
      mrt: layer([{ name: '測試站出口', subcategory: '捷運出口', lng: CENTER[0], lat: CENTER[1] }]),
      stores: layer([
        { name: '商店A', subcategory: '便利商店', lng: storeNear[0], lat: storeNear[1] },
        { name: '商店B', subcategory: '便利商店', lng: storeFar[0], lat: storeFar[1] },
        { name: '商店C', subcategory: '超市', lng: CENTER[0], lat: CENTER[1] },
      ]),
    }));
    const m = measurer.measure(CENTER[0], CENTER[1]);
    expect(m.transit.mrtDistanceM).toBe(0);
    expect(m.transit.mrtNearestName).toBe('測試站出口');
    expect(m.living.storeCount500).toBe(2);
    expect(m.living.nearestDistanceM).toBe(0);
  });

  it('醫療：醫院與診所分開量測，最近者決定 nearestKind', () => {
    const hospitalAt = eastOf(CENTER, 1000);
    const clinicAt = eastOf(CENTER, 400);
    const measurer = createLocationMeasurer(baseInput({
      medical: layer([
        { name: '大醫院', subcategory: '醫院', lng: hospitalAt[0], lat: hospitalAt[1] },
        { name: '小診所', subcategory: '診所', lng: clinicAt[0], lat: clinicAt[1] },
      ]),
    }));
    const m = measurer.measure(CENTER[0], CENTER[1]);
    expect(m.medical.nearestKind).toBe('clinic');
    expect(m.medical.hospitalDistanceM).toBeGreaterThan(990);
    expect(m.medical.hospitalDistanceM).toBeLessThan(1010);
    expect(m.medical.clinicDistanceM).toBeGreaterThan(390);
    expect(m.medical.clinicDistanceM).toBeLessThan(410);
  });

  it('嫌惡分組：電塔入輕級距組、變電所入標準組、加油站併入標準組', () => {
    const towerAt = eastOf(CENTER, 50);
    const substationAt = eastOf(CENTER, 200);
    const fuelAt = eastOf(CENTER, 450);
    const measurer = createLocationMeasurer(baseInput({
      nimbyFacilities: layer([
        { name: '電塔甲', subcategory: '高壓電塔', lng: towerAt[0], lat: towerAt[1] },
        { name: '變電所甲', subcategory: '變電所', lng: substationAt[0], lat: substationAt[1] },
      ]),
      fuel: layer([
        { name: '加油站甲', subcategory: '加油站', lng: fuelAt[0], lat: fuelAt[1] },
      ]),
    }));
    const m = measurer.measure(CENTER[0], CENTER[1]);
    expect(m.nimby.nearestKind).toBe('高壓電塔');
    expect(m.nimby.towerDistanceM).toBeGreaterThan(40);
    expect(m.nimby.towerDistanceM).toBeLessThan(60);
    expect(m.nimby.standardDistanceM).toBeGreaterThan(190);
    expect(m.nimby.standardDistanceM).toBeLessThan(210);
    // 分組扣分：電塔 50m → −8；標準組 200m → −8；合計 −16 以 −15 為上限
    const score = buildLivabilityScore(m, measurer.updatedAt);
    const nimbyItem = score.items.find((i) => i.key === 'nimby');
    expect(nimbyItem?.points).toBe(-15);
  });

  it('嫌惡：機場與矯正機關僅呈現不計分，不進任一計分組', () => {
    const airportAt = eastOf(CENTER, 30);
    const substationAt = eastOf(CENTER, 200);
    const measurer = createLocationMeasurer(baseInput({
      nimbyFacilities: layer([
        { name: '機場', subcategory: '機場', lng: airportAt[0], lat: airportAt[1] },
        { name: '變電所甲', subcategory: '變電所', lng: substationAt[0], lat: substationAt[1] },
      ]),
    }));
    const m = measurer.measure(CENTER[0], CENTER[1]);
    expect(m.nimby.nearestKind).toBe('變電所');
    expect(m.nimby.standardDistanceM).toBeGreaterThan(190);
    expect(m.nimby.towerDistanceM).toBeNull();
  });

  it('淹水：點落情境多邊形內回報該情境與深度，取最嚴重一筆', () => {
    const square: [number, number][][][] = [[
      [
        [121.49, 24.99], [121.51, 24.99], [121.51, 25.01], [121.49, 25.01], [121.49, 24.99],
      ],
    ]];
    const measurer = createLocationMeasurer(baseInput({
      includeFlood: true,
      hazardUpdatedAt: '2023-12-31',
      floodScenarios: [
        {
          scenarioKey: '78.8mm',
          geojson: {
            features: [{
              properties: { depthLevel: '0.15m_0.30m', minDepthCm: 15 },
              geometry: { type: 'MultiPolygon', coordinates: square },
            }],
          },
        },
        {
          scenarioKey: '100mm',
          geojson: {
            features: [{
              properties: { depthLevel: '0.30m_0.50m', minDepthCm: 30 },
              geometry: { type: 'MultiPolygon', coordinates: square },
            }],
          },
        },
      ],
    }));
    const inside = measurer.measure(CENTER[0], CENTER[1]);
    expect(inside.hazard.worstScenario).toBe('100mm');
    expect(inside.hazard.minDepthCm).toBe(30);
    const outside = measurer.measure(121.6, 25.1);
    expect(outside.hazard.worstScenario).toBeNull();
    expect(outside.hazard.deduction).toBe(0);
  });

  it('無捷運圖層時交通量測為 null（公式自動不計分）', () => {
    const measurer = createLocationMeasurer(baseInput());
    const m = measurer.measure(CENTER[0], CENTER[1]);
    expect(m.transit.mrtDistanceM).toBeNull();
    const score = buildLivabilityScore(m, measurer.updatedAt);
    const transitItem = score.items.find((i) => i.key === 'transit');
    expect(transitItem?.scored).toBe(false);
    expect(transitItem?.points).toBeNull();
  });
});

describe('行政區涵蓋檢查（findDistrictAtPoint）', () => {
  const boundary = {
    features: [{
      properties: { district: '大安區' },
      geometry: {
        type: 'Polygon',
        coordinates: [[
          [121.49, 24.99], [121.51, 24.99], [121.51, 25.01], [121.49, 25.01], [121.49, 24.99],
        ]],
      },
    }],
  };

  it('範圍內回傳區名、範圍外回傳 null', () => {
    expect(findDistrictAtPoint(boundary, 121.5, 25.0)).toBe('大安區');
    expect(findDistrictAtPoint(boundary, 121.6, 25.1)).toBeNull();
  });
});

import { describe, expect, it } from 'vitest';
import {
  buildHazardDetail,
  buildLivabilityScore,
  debrisFlowDeduction,
  faultDeduction,
  formatHazardSummary,
  hazardDeductionParts,
  liquefactionDeduction,
  sensitiveLandslideDeduction,
  totalHazardDeduction,
} from '../src/livabilityScore';
import type { LivabilityMeasurements } from '../src/livabilityScore';
import { createLocationMeasurer, haversineMeters } from '../src/locationMeasure';
import type { LocationMeasureInput } from '../src/locationMeasure';

function hazardMeasurements(
  overrides: Partial<LivabilityMeasurements['hazard']> = {},
): LivabilityMeasurements['hazard'] {
  return {
    worstScenario: null,
    depthLevel: null,
    minDepthCm: null,
    deduction: 0,
    floodScored: true,
    faultDistanceM: 5000,
    liquefactionLevel: 'none',
    liquefactionScored: true,
    debrisFlowRisk: null,
    debrisFlowScored: true,
    sensitiveLandslide: false,
    sensitiveScored: true,
    ...overrides,
  };
}

function sampleMeasurements(
  hazard: Partial<LivabilityMeasurements['hazard']> = {},
): LivabilityMeasurements {
  return {
    transit: { mrtNearestName: null, mrtDistanceM: 300, busNearestName: null, busDistanceM: null, busBonus: 0 },
    living: { storeCount500: 20, nearestName: null, nearestDistanceM: null },
    medical: { nearestName: null, nearestKind: null, nearestDistanceM: null, hospitalDistanceM: null, clinicDistanceM: null },
    park: { nearestName: null, nearestDistanceM: null, count800: 0 },
    hazard: hazardMeasurements(hazard),
    nimby: { nearestName: null, nearestKind: null, distanceM: null, deduction: 0 },
  };
}

describe('自然災害級距（2026-12-10 Barry 拍板）', () => {
  it('活動斷層：100／300／500m 邊界值', () => {
    expect(faultDeduction(100)).toBe(8);
    expect(faultDeduction(101)).toBe(4);
    expect(faultDeduction(300)).toBe(4);
    expect(faultDeduction(301)).toBe(1);
    expect(faultDeduction(500)).toBe(1);
    expect(faultDeduction(501)).toBe(0);
    expect(faultDeduction(0)).toBe(8);
    expect(faultDeduction(null)).toBe(0);
    expect(faultDeduction(undefined)).toBe(0);
  });

  it('土壤液化：高中低三級與無潛勢', () => {
    expect(liquefactionDeduction('high')).toBe(8);
    expect(liquefactionDeduction('medium')).toBe(4);
    expect(liquefactionDeduction('low')).toBe(1);
    expect(liquefactionDeduction('none')).toBe(0);
    expect(liquefactionDeduction(null)).toBe(0);
    expect(liquefactionDeduction(undefined)).toBe(0);
  });

  it('土石流：Risk 高中低三級與面外', () => {
    expect(debrisFlowDeduction('high')).toBe(8);
    expect(debrisFlowDeduction('medium')).toBe(4);
    expect(debrisFlowDeduction('low')).toBe(1);
    expect(debrisFlowDeduction(null)).toBe(0);
    expect(debrisFlowDeduction(undefined)).toBe(0);
  });

  it('地質敏感區：區內 −6、區外 0', () => {
    expect(sensitiveLandslideDeduction(true)).toBe(6);
    expect(sensitiveLandslideDeduction(false)).toBe(0);
    expect(sensitiveLandslideDeduction(undefined)).toBe(0);
  });

  it('共用上限 −20：淹水 −20＋斷層 −8 合計仍為 −20', () => {
    const h = hazardMeasurements({
      worstScenario: '24h650',
      minDepthCm: 30,
      faultDistanceM: 50,
    });
    expect(hazardDeductionParts(h).flood).toBe(20);
    expect(hazardDeductionParts(h).fault).toBe(8);
    expect(totalHazardDeduction(h)).toBe(20);
  });

  it('共用上限 −20：五項合計 38 分封頂為 20', () => {
    const h = hazardMeasurements({
      worstScenario: '24h350',
      minDepthCm: 30,
      faultDistanceM: 80,
      liquefactionLevel: 'high',
      debrisFlowRisk: 'high',
      sensitiveLandslide: true,
    });
    expect(hazardDeductionParts(h)).toEqual({ flood: 13, fault: 8, liquefaction: 8, debrisFlow: 8, sensitive: 6 });
    expect(totalHazardDeduction(h)).toBe(20);
  });

  it('未達上限時五項相加（淹水 9＋斷層 4＝13）', () => {
    const h = hazardMeasurements({
      worstScenario: '24h200',
      minDepthCm: 30,
      faultDistanceM: 250,
    });
    expect(totalHazardDeduction(h)).toBe(13);
  });

  it('舊版量測（缺新欄位）僅淹水計分，與舊行為一致', () => {
    const h: LivabilityMeasurements['hazard'] = {
      worstScenario: '100mm',
      depthLevel: '0.3-0.5',
      minDepthCm: 30,
      deduction: 13,
      liquefactionScored: false,
    };
    expect(totalHazardDeduction(h)).toBe(13);
  });
});

describe('自然災害扣分明細', () => {
  it('逐項列出扣分與距離／等級', () => {
    const detail = buildHazardDetail(hazardMeasurements({
      worstScenario: '24h350',
      depthLevel: '0.5-1',
      minDepthCm: 50,
      faultDistanceM: 210,
      liquefactionLevel: 'high',
      debrisFlowRisk: 'medium',
      sensitiveLandslide: true,
    }));
    expect(detail).toContain('淹水扣 14 分');
    expect(detail).toContain('活動斷層扣 4 分（最近斷層線約 210 公尺）');
    expect(detail).toContain('土壤液化扣 8 分（高潛勢）');
    expect(detail).toContain('土石流扣 4 分（中風險，落在影響範圍內）');
    expect(detail).toContain('地質敏感區：位於山崩與地滑敏感區內，扣 6 分');
    expect(detail).toContain('合計扣 20 分');
    expect(detail).toContain('原始合計 36 分');
  });

  it('無資料者誠實標示，不補零假裝量過', () => {
    const detail = buildHazardDetail(hazardMeasurements({
      liquefactionLevel: null,
      liquefactionScored: false,
      debrisFlowScored: false,
      sensitiveScored: false,
      faultDistanceM: null,
      floodScored: false,
    }));
    expect(detail).toContain('淹水：資料未提供，未計分');
    expect(detail).toContain('活動斷層：資料未提供，未計分');
    expect(detail).toContain('土壤液化：無資料');
    expect(detail).toContain('土石流：資料未提供，未計分');
    expect(detail).toContain('地質敏感區：資料未提供，未計分');
    expect(detail).not.toContain('合計扣');
  });

  it('無風險者標示不扣分（非無資料）', () => {
    const detail = buildHazardDetail(hazardMeasurements({}));
    expect(detail).toContain('淹水：不在淹水模擬範圍內，不扣分');
    expect(detail).toContain('活動斷層：不扣分');
    expect(detail).toContain('土壤液化：無潛勢，不扣分');
    expect(detail).toContain('土石流：不在影響範圍內，不扣分');
    expect(detail).toContain('地質敏感區：不在山崩與地滑敏感區內，不扣分');
  });
});

describe('buildLivabilityScore：災害面向', () => {
  it('災害扣分進總分（斷層 −8＋液化 −8＝−16）', () => {
    const score = buildLivabilityScore(sampleMeasurements({
      faultDistanceM: 90,
      liquefactionLevel: 'high',
    }), {});
    const hazard = score.items.find((i) => i.key === 'hazard');
    expect(hazard?.points).toBe(-16);
    expect(hazard?.detail).toContain('活動斷層扣 8 分');
    expect(hazard?.detail).toContain('土壤液化扣 8 分（高潛勢）');
  });

  it('災害扣分封頂 −20，總分不低於 0', () => {
    const score = buildLivabilityScore(sampleMeasurements({
      worstScenario: '24h650',
      minDepthCm: 30,
      faultDistanceM: 50,
      liquefactionLevel: 'high',
    }), {});
    const hazard = score.items.find((i) => i.key === 'hazard');
    expect(hazard?.points).toBe(-20);
    expect(score.score).toBeGreaterThanOrEqual(0);
  });
});

describe('條件找房災害摘要', () => {  it('有扣分時列出各項（淹水、斷層、液化）', () => {
    const summary = formatHazardSummary(hazardMeasurements({
      worstScenario: '24h200',
      minDepthCm: 30,
      faultDistanceM: 250,
      liquefactionLevel: 'medium',
    }));
    expect(summary).toBe('災害扣 17 分（淹水 −9、斷層 −4、液化中潛勢 −4）');
  });

  it('封頂時標示已達上限', () => {
    const summary = formatHazardSummary(hazardMeasurements({
      worstScenario: '24h650',
      minDepthCm: 30,
      faultDistanceM: 50,
    }));
    expect(summary).toContain('災害扣 20 分');
    expect(summary).toContain('已達上限');
  });

  it('無扣分且液化無資料時只標示無資料', () => {
    const summary = formatHazardSummary(hazardMeasurements({
      liquefactionLevel: null,
      liquefactionScored: false,
    }));
    expect(summary).toBe('液化無資料');
  });

  it('無扣分且資料齊全時回傳 null', () => {
    expect(formatHazardSummary(hazardMeasurements({}))).toBeNull();
  });
});

describe('自然災害量測（src/locationMeasure）', () => {
  const CENTER: [number, number] = [121.5, 25.0];

  function eastOf(center: [number, number], distM: number): [number, number] {
    let lo = 0;
    let hi = 0.05;
    for (let i = 0; i < 40; i += 1) {
      const mid = (lo + hi) / 2;
      if (haversineMeters(center[0], center[1], center[0] + mid, center[1]) < distM) lo = mid;
      else hi = mid;
    }
    return [center[0] + (lo + hi) / 2, center[1]];
  }

  function square(lng: number, lat: number, halfDeg: number): number[][][] {
    const ring: number[][] = [
      [lng - halfDeg, lat - halfDeg],
      [lng + halfDeg, lat - halfDeg],
      [lng + halfDeg, lat + halfDeg],
      [lng - halfDeg, lat + halfDeg],
      [lng - halfDeg, lat - halfDeg],
    ];
    return [ring];
  }

  function hazardInput(overrides: Partial<LocationMeasureInput> = {}): LocationMeasureInput {
    return {
      mrt: { points: [], updatedAt: null },
      bus: { points: [], updatedAt: null },
      stores: { points: [], updatedAt: null },
      medical: { points: [], updatedAt: null },
      parks: { points: [], updatedAt: null },
      fuel: { points: [], updatedAt: null },
      nimbyFacilities: { points: [], updatedAt: null },
      floodScenarios: [],
      includeFlood: false,
      hazardUpdatedAt: null,
      ...overrides,
    };
  }

  it('斷層：點到線距離分級（100m 內 −8、300m 內 −4、500m 內 −1）', () => {
    const measurer = createLocationMeasurer(hazardInput({
      faultLines: {
        features: [{
          geometry: { type: 'LineString', coordinates: [[121.5, 24.99], [121.5, 25.01]] },
        }],
      },
    }));
    const at = (distM: number) => {
      const [lng, lat] = eastOf(CENTER, distM);
      return measurer.measure(lng, lat).hazard;
    };
    expect(at(80).faultDistanceM).toBeGreaterThanOrEqual(79);
    expect(at(80).faultDistanceM).toBeLessThanOrEqual(81);
    expect(at(80).deduction).toBe(8);
    expect(at(250).deduction).toBe(4);
    expect(at(450).deduction).toBe(1);
    expect(at(800).deduction).toBe(0);
    expect(at(800).faultDistanceM).toBeGreaterThanOrEqual(799);
  });

  it('液化：點在面內取等級；重疊圖元取最嚴重；面外為無資料', () => {
    const measurer = createLocationMeasurer(hazardInput({
      liquefaction: {
        features: [
          { properties: { level: 'medium' }, geometry: { type: 'Polygon', coordinates: square(121.5, 25.0, 0.004) } },
          { properties: { level: 'high' }, geometry: { type: 'Polygon', coordinates: square(121.5, 25.0, 0.001) } },
          { properties: { level: 'none' }, geometry: { type: 'Polygon', coordinates: square(121.52, 25.0, 0.002) } },
        ],
      },
    }));
    const center = measurer.measure(121.5, 25.0).hazard;
    expect(center.liquefactionLevel).toBe('high');
    expect(center.liquefactionScored).toBe(true);
    expect(center.deduction).toBe(8);
    const mediumOnly = measurer.measure(121.503, 25.0).hazard;
    expect(mediumOnly.liquefactionLevel).toBe('medium');
    expect(mediumOnly.deduction).toBe(4);
    const noneArea = measurer.measure(121.52, 25.0).hazard;
    expect(noneArea.liquefactionLevel).toBe('none');
    expect(noneArea.liquefactionScored).toBe(true);
    expect(noneArea.deduction).toBe(0);
    const outside = measurer.measure(121.55, 25.0).hazard;
    expect(outside.liquefactionLevel).toBeNull();
    expect(outside.liquefactionScored).toBe(false);
    expect(outside.deduction).toBe(0);
  });

  it('土石流與敏感區：面內計分、面外 0 分但視為已量測', () => {
    const measurer = createLocationMeasurer(hazardInput({
      debrisFlow: {
        features: [
          { properties: { risk: 'low' }, geometry: { type: 'Polygon', coordinates: square(121.5, 25.0, 0.002) } },
        ],
      },
      sensitive: {
        features: [
          { geometry: { type: 'Polygon', coordinates: square(121.5, 25.0, 0.002) } },
        ],
      },
    }));
    const inside = measurer.measure(121.5, 25.0).hazard;
    expect(inside.debrisFlowRisk).toBe('low');
    expect(inside.debrisFlowScored).toBe(true);
    expect(inside.sensitiveLandslide).toBe(true);
    expect(inside.sensitiveScored).toBe(true);
    expect(inside.deduction).toBe(7); // 土石流低 −1＋敏感區 −6
    const outside = measurer.measure(121.55, 25.0).hazard;
    expect(outside.debrisFlowRisk).toBeNull();
    expect(outside.debrisFlowScored).toBe(true);
    expect(outside.sensitiveLandslide).toBe(false);
    expect(outside.sensitiveScored).toBe(true);
    expect(outside.deduction).toBe(0);
  });

  it('圖資未提供時各項標示無資料、扣分 0', () => {
    const m = createLocationMeasurer(hazardInput({})).measure(121.5, 25.0).hazard;
    expect(m.faultDistanceM).toBeNull();
    expect(m.liquefactionLevel).toBeNull();
    expect(m.liquefactionScored).toBe(false);
    expect(m.debrisFlowScored).toBe(false);
    expect(m.sensitiveScored).toBe(false);
    expect(m.deduction).toBe(0);
    const score = buildLivabilityScore(
      {
        transit: { mrtNearestName: null, mrtDistanceM: null, busNearestName: null, busDistanceM: null, busBonus: 0 },
        living: { storeCount500: 0, nearestName: null, nearestDistanceM: null },
        medical: { nearestName: null, nearestKind: null, nearestDistanceM: null, hospitalDistanceM: null, clinicDistanceM: null },
        park: { nearestName: null, nearestDistanceM: null, count800: 0 },
        hazard: m,
        nimby: { nearestName: null, nearestKind: null, distanceM: null, deduction: 0 },
      },
      {},
    );
    expect(score.items.find((i) => i.key === 'hazard')?.detail).toContain('無資料');
  });

  it('量測與公式共用上限：淹水＋斷層＋液化合計封頂 20', () => {
    const measurer = createLocationMeasurer(hazardInput({
      includeFlood: true,
      floodScenarios: [{
        scenarioKey: '24h650',
        geojson: {
          features: [{
            properties: { depthLevel: '1-2', minDepthCm: 100 },
            geometry: { type: 'Polygon', coordinates: square(121.5, 25.0, 0.004) },
          }],
        },
      }],
      faultLines: {
        features: [{
          geometry: { type: 'LineString', coordinates: [[121.5, 24.99], [121.5, 25.01]] },
        }],
      },
      liquefaction: {
        features: [
          { properties: { level: 'high' }, geometry: { type: 'Polygon', coordinates: square(121.5, 25.0, 0.004) } },
        ],
      },
    }));
    const [lng, lat] = eastOf(CENTER, 80);
    const m = measurer.measure(lng, lat).hazard;
    expect(m.worstScenario).toBe('24h650');
    expect(m.deduction).toBe(20); // 淹水 20＋斷層 8＋液化 8＝36，封頂 20
  });
});

import { describe, expect, it } from 'vitest';
import {
  buildLivabilityScore,
  busPrimaryTransitPoints,
  railStationBonus,
  transitPoints,
} from '../src/livabilityScore';
import type { LivabilityMeasurements } from '../src/livabilityScore';
import { createLocationMeasurer } from '../src/locationMeasure';
import type { PoiLayerData } from '../src/locationMeasure';

function sampleMeasurements(transit: LivabilityMeasurements['transit']): LivabilityMeasurements {
  return {
    transit,
    living: { storeCount500: 12, nearestName: '全家便利商店', nearestDistanceM: 60 },
    medical: { nearestName: '某診所', nearestKind: 'clinic', nearestDistanceM: 300, hospitalDistanceM: 1200, clinicDistanceM: 300 },
    park: { nearestName: '敦安公園', nearestDistanceM: 200, count800: 9 },
    hazard: { worstScenario: null, depthLevel: null, minDepthCm: null, deduction: 0, liquefactionScored: false },
    nimby: { nearestName: null, nearestKind: null, distanceM: null, deduction: 0 },
  };
}

const UPDATED = { transit: '2026-12-09', living: null, medical: null, park: null, hazard: null, nimby: null };
const layer = (points: Array<{ name: string; lng: number; lat: number }>): PoiLayerData => ({
  points: points.map((p) => ({ name: p.name, subcategory: '', lng: p.lng, lat: p.lat })),
  updatedAt: '2026-12-09',
});
const EMPTY = layer([]);

describe('交通分缺陷修復：站位先頂＋公車備援（2026-12-09）', () => {
  it('任一運具量測存在即可計分（2026-12-11 擴大）：mrt 為 null 時主分 0＋公車加分', () => {
    expect(transitPoints(null, 50)).toEqual({ points: 10, busBonus: 10 });
    expect(transitPoints(null, null)).toEqual({ points: null, busBonus: 0 });
    expect(transitPoints(250, 80)).toEqual({ points: 100, busBonus: 10 });
    expect(transitPoints(2000, null).points).toBe(0);
  });

  it('台鐵加分級距：≤500m +10、≤1000m +5、超過 0', () => {
    expect(railStationBonus(500)).toBe(10);
    expect(railStationBonus(501)).toBe(5);
    expect(railStationBonus(1000)).toBe(5);
    expect(railStationBonus(1001)).toBe(0);
    expect(railStationBonus(null)).toBe(0);
  });

  it('公車主分衰減：≤100m 滿分、線性至 1000m 歸零，台鐵加分後上限 100', () => {
    expect(busPrimaryTransitPoints(100, null).points).toBe(100);
    expect(busPrimaryTransitPoints(550, null).points).toBe(50);
    expect(busPrimaryTransitPoints(1000, null).points).toBe(0);
    expect(busPrimaryTransitPoints(1500, null).points).toBe(0);
    // 公車 95 分（145m）＋台鐵 +10 → 夾在 100
    expect(busPrimaryTransitPoints(145, 300)).toEqual({ points: 100, railBonus: 10 });
    // 公車遠＋台鐵近：仍有計分（台鐵加分獨立成立）
    expect(busPrimaryTransitPoints(2000, 400)).toEqual({ points: 10, railBonus: 10 });
    // 兩者皆無量測 → 未計分
    expect(busPrimaryTransitPoints(null, null)).toEqual({ points: null, railBonus: 0 });
  });

  it('buildLivabilityScore 公車備援：交通計分、detail 寫明公車距離與台鐵加分來源', () => {
    const score = buildLivabilityScore(sampleMeasurements({
      mrtNearestName: null,
      mrtDistanceM: null,
      busNearestName: '文化中心站',
      busDistanceM: 550,
      busBonus: 0,
      busPrimary: true,
      railNearestName: '臺南',
      railDistanceM: 480,
      railBonus: 0,
    }), UPDATED);
    const transit = score.items.find((i) => i.key === 'transit');
    expect(transit?.scored).toBe(true);
    expect(transit?.points).toBe(60); // 公車 50 + 台鐵 10
    expect(transit?.nearest).toBe('文化中心站');
    expect(transit?.distanceM).toBe(550);
    expect(transit?.detail).toContain('最近公車站距離 550 公尺');
    expect(transit?.detail).toContain('台鐵站「臺南」 480 公尺內，加 10 分');
  });

  it('buildLivabilityScore TDX 出入口級：公式同出口級、detail 寫明「最近捷運出入口」（TDX）', () => {
    const tdx = buildLivabilityScore(sampleMeasurements({
      mrtNearestName: '市政府站出口2',
      mrtDistanceM: 250,
      mrtMeasureKind: 'tdx-exit',
      busNearestName: '市政府站',
      busDistanceM: 80,
      busBonus: 0,
    }), UPDATED);
    const exit = buildLivabilityScore(sampleMeasurements({
      mrtNearestName: '捷運忠孝復興站',
      mrtDistanceM: 250,
      busNearestName: '仁愛敦化路口',
      busDistanceM: 80,
      busBonus: 0,
    }), UPDATED);
    const tdxTransit = tdx.items.find((i) => i.key === 'transit');
    const exitTransit = exit.items.find((i) => i.key === 'transit');
    // 同距離同公式 → 同分；僅 detail 來源標示不同
    expect(tdxTransit?.points).toBe(exitTransit?.points);
    expect(tdx.score).toBe(exit.score);
    expect(tdxTransit?.detail).toContain('最近捷運出入口「市政府站出口2」約 250 公尺');
    expect(tdxTransit?.detail).toContain('TDX 出入口級量測');
    expect(exitTransit?.detail).not.toContain('TDX');
  });

  it('buildLivabilityScore 出口級（預設）：nearest 為捷運、detail 含主分與加分', () => {
    const score = buildLivabilityScore(sampleMeasurements({
      mrtNearestName: '捷運忠孝復興站',
      mrtDistanceM: 250,
      busNearestName: '仁愛敦化路口',
      busDistanceM: 80,
      busBonus: 0,
    }), UPDATED);
    const transit = score.items.find((i) => i.key === 'transit');
    expect(transit?.nearest).toBe('捷運忠孝復興站');
    expect(transit?.distanceM).toBe(250);
    expect(transit?.detail).toBe('最近捷運出入口「捷運忠孝復興站」約 250 公尺；公車站 80 公尺內，加 10 分');
  });

  it('量測器 bus-primary 模式：量到公車與台鐵距離並標記模式；預設模式不帶新欄位', () => {
    const baseInput = {
      mrt: EMPTY,
      bus: layer([{ name: '公車站甲', lng: 121.5, lat: 25.05 }]),
      stores: EMPTY,
      medical: EMPTY,
      parks: EMPTY,
      fuel: EMPTY,
      nimbyFacilities: EMPTY,
      floodScenarios: [],
      includeFlood: false,
      hazardUpdatedAt: null,
    };
    const busPrimary = createLocationMeasurer({
      ...baseInput,
      railStations: layer([{ name: '台鐵站甲', lng: 121.501, lat: 25.05 }]),
      transitMode: 'bus-primary',
    });
    const m1 = busPrimary.measure(121.5, 25.05);
    expect(m1.transit.busPrimary).toBe(true);
    expect(m1.transit.busDistanceM).toBe(0);
    expect(m1.transit.railNearestName).toBe('台鐵站甲');
    expect(m1.transit.railDistanceM).toBeGreaterThan(50);
    expect(m1.transit.railDistanceM).toBeLessThan(150);

    const tdxMode = createLocationMeasurer({ ...baseInput, transitMode: 'mrt-tdx-exit' });
    const m2 = tdxMode.measure(121.5, 25.05);
    expect(m2.transit.mrtMeasureKind).toBe('tdx-exit');
    expect(m2.transit.busPrimary).toBeUndefined();

    const exitMode = createLocationMeasurer(baseInput);
    const m3 = exitMode.measure(121.5, 25.05);
    expect(m3.transit.mrtMeasureKind).toBeUndefined();
    expect(m3.transit.busPrimary).toBeUndefined();
    expect(m3.transit.railDistanceM).toBeNull(); // 2026-12-11 六運具全模式量測，無點位為 null
  });
});

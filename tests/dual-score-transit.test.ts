import { describe, expect, it } from 'vitest';
import {
  buildLivabilityScore,
  hsrStationBonus,
  primaryScoreTotal,
  railStationBonus,
  resolveScoreView,
  transferStationBonus,
  transitBonuses,
  transitFactorPoints,
  youbikeStationBonus,
} from '../src/livabilityScore';
import type { LivabilityMeasurements } from '../src/livabilityScore';
import {
  CITY_SCORE_THRESHOLDS,
  NATIONAL_SCORE_THRESHOLDS,
  SCORE_THRESHOLD_VERSION,
  getCityScoreThresholds,
} from '../src/scoreThresholds';
import { compareFinderBuildings, projectFinderBuilding } from '../src/conditionFinder';
import type { FinderBuilding } from '../src/conditionFinder';
import { classifyAmenityFeature } from '../scripts/build-poi-layers';

function measurements(
  transit: Partial<LivabilityMeasurements['transit']> = {},
): LivabilityMeasurements {
  return {
    transit: {
      mrtNearestName: '捷運站',
      mrtDistanceM: 400,
      busNearestName: '公車站',
      busDistanceM: 150,
      busBonus: 5,
      ...transit,
    },
    living: { storeCount500: 10, nearestName: '全家', nearestDistanceM: 120 },
    medical: {
      nearestName: '醫院',
      nearestKind: 'hospital',
      nearestDistanceM: 800,
      hospitalDistanceM: 800,
      clinicDistanceM: 300,
    },
    park: { nearestName: '公園', nearestDistanceM: 250, count800: 5 },
    hazard: { worstScenario: null, depthLevel: null, minDepthCm: null, deduction: 0, liquefactionScored: false },
    nimby: {
      nearestName: null,
      nearestKind: null,
      distanceM: null,
      standardDistanceM: null,
      towerDistanceM: null,
      templeDistanceM: null,
      deduction: 0,
    },
  };
}

describe('交通分擴大級距（2026-12-11 Barry 拍板）', () => {
  it('台鐵／轉運站 ≤500m +10、≤1000m +5', () => {
    expect(railStationBonus(500)).toBe(10);
    expect(railStationBonus(501)).toBe(5);
    expect(railStationBonus(1000)).toBe(5);
    expect(railStationBonus(1001)).toBe(0);
    expect(transferStationBonus(300)).toBe(10);
    expect(transferStationBonus(800)).toBe(5);
    expect(transferStationBonus(null)).toBe(0);
  });

  it('高鐵 ≤500m +5、≤1000m +2（介於台鐵與單車之間）', () => {
    expect(hsrStationBonus(500)).toBe(5);
    expect(hsrStationBonus(1000)).toBe(2);
    expect(hsrStationBonus(1001)).toBe(0);
  });

  it('YouBike ≤300m +5、≤500m +2', () => {
    expect(youbikeStationBonus(300)).toBe(5);
    expect(youbikeStationBonus(500)).toBe(2);
    expect(youbikeStationBonus(501)).toBe(0);
  });

  it('六運具加分疊加封頂 100；bus-primary 公車不重複加分', () => {
    const m = measurements({
      mrtDistanceM: 100,
      busDistanceM: 50,
      railDistanceM: 100,
      transferDistanceM: 100,
      hsrDistanceM: 100,
      youbikeDistanceM: 100,
    });
    expect(transitBonuses(m.transit).total).toBe(10 + 10 + 10 + 5 + 5);
    expect(transitFactorPoints(m.transit).points).toBe(100);
    const busPrimary = measurements({ busPrimary: true, busDistanceM: 50, railDistanceM: 100 });
    expect(transitBonuses(busPrimary.transit).bus).toBe(0);
    expect(transitFactorPoints(busPrimary.transit).points).toBe(100);
  });

  it('任一運具量測存在即可計分；全無才未計分', () => {
    const onlyYoubike = measurements({
      mrtDistanceM: null,
      busDistanceM: null,
      youbikeDistanceM: 200,
    });
    expect(transitFactorPoints(onlyYoubike.transit).points).toBe(5);
    const none = measurements({ mrtDistanceM: null, busDistanceM: null });
    expect(transitFactorPoints(none.transit).points).toBeNull();
  });

  it('轉運站 OSM 分類：amenity=bus_station 進 poi-transfer-stations', () => {
    expect(classifyAmenityFeature({ kind: 'amenity', value: 'bus_station', name: '臺北轉運站' })).toEqual({
      layerId: 'poi-transfer-stations',
      subcategory: '轉運站',
      iconKey: 'transfer-station',
      displayName: '臺北轉運站',
    });
  });
});

describe('雙分數門檻表與顯示解析', () => {
  it('臺北門檻＝全國門檻；基隆無縣市分數；其餘七市有校正表', () => {
    expect(getCityScoreThresholds('taipei')).toBe(NATIONAL_SCORE_THRESHOLDS);
    expect(getCityScoreThresholds('keelung')).toBeNull();
    expect(Object.keys(CITY_SCORE_THRESHOLDS).sort()).toEqual([
      'hsinchucity',
      'hsinchucounty',
      'kaohsiung',
      'newtaipei',
      'taichung',
      'tainan',
      'taoyuan',
    ]);
  });

  it('家數級距切點嚴格遞增、0 家固定 0 分、末級 Infinity', () => {
    for (const entry of Object.values(CITY_SCORE_THRESHOLDS)) {
      for (const bands of [entry.thresholds.livingBands, entry.thresholds.parkCountBands]) {
        expect(bands[0]).toEqual({ maxCount: 0, points: 0 });
        expect(bands[bands.length - 1].maxCount).toBe(Number.POSITIVE_INFINITY);
        for (let i = 1; i < bands.length; i += 1) {
          expect(bands[i].maxCount).toBeGreaterThan(bands[i - 1].maxCount);
        }
      }
      expect(entry.sampleCount).toBeGreaterThan(0);
    }
  });

  it('新包（版本相符）主顯示縣市分數；舊包 fallback 全國；基隆全國', () => {
    const fresh = buildLivabilityScore(measurements(), {}, undefined, {
      thresholdVersion: SCORE_THRESHOLD_VERSION,
    });
    const view = resolveScoreView(fresh, { cityId: 'newtaipei' });
    expect(view.primaryKind).toBe('local');
    expect(view.localTotal).not.toBeNull();
    expect(view.fallbackReason).toBeNull();

    const old = buildLivabilityScore(measurements(), {});
    const oldView = resolveScoreView(old, { cityId: 'newtaipei' });
    expect(oldView.primaryKind).toBe('national');
    expect(oldView.fallbackReason).toBe('bundle-outdated');
    expect(oldView.localTotal).toBeNull();

    const keelungView = resolveScoreView(fresh, { cityId: 'keelung' });
    expect(keelungView.primaryKind).toBe('national');
    expect(keelungView.fallbackReason).toBe('no-local-score');
  });

  it('臺北雙分數恆等', () => {
    const fresh = buildLivabilityScore(measurements(), {}, undefined, {
      thresholdVersion: SCORE_THRESHOLD_VERSION,
    });
    const view = resolveScoreView(fresh, { cityId: 'taipei' });
    expect(view.primaryKind).toBe('local');
    expect(view.localTotal).toBe(view.nationalTotal);
  });

  it('primaryScoreTotal：縣市為主、舊包 fallback 全國', () => {
    const fresh = buildLivabilityScore(measurements(), {}, undefined, {
      thresholdVersion: SCORE_THRESHOLD_VERSION,
    });
    const old = buildLivabilityScore(measurements(), {});
    expect(primaryScoreTotal(fresh, { cityId: 'newtaipei' })).toBe(
      resolveScoreView(fresh, { cityId: 'newtaipei' }).localTotal,
    );
    expect(primaryScoreTotal(old, { cityId: 'newtaipei' })).toBe(old.score);
  });
});

describe('找房雙分數排序', () => {
  function building(overrides: Partial<FinderBuilding>): FinderBuilding {
    return {
      id: 'b',
      cityId: 'newtaipei',
      cityName: '新北市',
      district: '板橋區',
      districtSlug: 'banqiao',
      lng: 121.46,
      lat: 25.01,
      address: 'addr',
      unitPrice: 50,
      totalPrice: 1500,
      priceIsSpecial: false,
      score: 80,
      scoreLocal: 80,
      scoreNational: 60,
      transitPoints: 90,
      mrtDistanceM: 400,
      mrtNearestName: '站',
      busDistanceM: 150,
      busNearestName: '站牌',
      parkDistanceM: 250,
      hospitalDistanceM: 800,
      clinicDistanceM: 300,
      storeDistanceM: 120,
      nimbyDeduction: 0,
      hasLivability: true,
      ...overrides,
    };
  }

  it('單市以縣市分數、跨市以全國分數排序', () => {
    const a = building({ id: 'a', score: 90, scoreLocal: 90, scoreNational: 50 });
    const b = building({ id: 'b', score: 70, scoreLocal: 70, scoreNational: 85 });
    expect(compareFinderBuildings(a, b, 'local')).toBeLessThan(0);
    expect(compareFinderBuildings(a, b, 'national')).toBeGreaterThan(0);
  });

  it('投影同時帶縣市與全國分數（版本相符才有縣市分數）', () => {
    const base = {
      id: 'x',
      cityId: 'newtaipei',
      cityName: '新北市',
      district: '板橋區',
      districtSlug: 'banqiao',
      lng: 121.46,
      lat: 25.01,
      address: 'addr',
      latest: { unitPriceWan: 50, totalPriceWan: 1500 },
      latestAny: null,
    };
    const fresh = projectFinderBuilding(
      {
        ...base,
        livability: {
          score: 60,
          thresholdVersion: SCORE_THRESHOLD_VERSION,
          measurements: measurements(),
          items: [{ key: 'transit', points: 90 }],
        },
      },
      false,
    );
    expect(fresh.scoreLocal).not.toBeNull();
    expect(fresh.score).toBe(fresh.scoreLocal);
    expect(fresh.scoreNational).not.toBeNull();

    const old = projectFinderBuilding(
      {
        ...base,
        livability: {
          score: 60,
          measurements: measurements(),
          items: [{ key: 'transit', points: 90 }],
        },
      },
      false,
    );
    expect(old.scoreLocal).toBeNull();
    expect(old.score).toBe(old.scoreNational);
  });
});

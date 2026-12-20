import { describe, expect, it } from 'vitest';
import type { BuildingPointFeature } from '../src/buildingPointsTypes';
import { applyBuildingFilters } from '../src/buildingFilters';
import {
  embeddedFacilityDistanceM,
  hasLivabilityConditions,
  isEmbeddedFacilityId,
  livabilityFactsFromMeasurements,
  matchesLivabilityConditions,
} from '../src/livabilityConditions';
import type { LivabilityConditions, LivabilityFacts } from '../src/livabilityConditions';
import type { LivabilityMeasurements } from '../src/livabilityScore';
import { createDefaultSearchFilter, isSearchFilterActive } from '../src/searchFilter';

function measurements(over: {
  mrt?: number | null;
  bus?: number | null;
  park?: number | null;
  hospital?: number | null;
  clinic?: number | null;
  nimbyStandard?: number | null;
  nimbyTemple?: number | null;
  faultM?: number | null;
} = {}): LivabilityMeasurements {
  const pick = <T,>(v: T | null | undefined, fallback: T | null): T | null => (v === undefined ? fallback : v);
  return {
    transit: {
      mrtNearestName: '捷運站', mrtDistanceM: pick(over.mrt, 400),
      busNearestName: '公車站', busDistanceM: pick(over.bus, 150), busBonus: 0,
    },
    living: { storeCount500: 10, nearestName: '全家', nearestDistanceM: 120 },
    medical: {
      nearestName: '醫院', nearestKind: 'hospital', nearestDistanceM: 800,
      hospitalDistanceM: pick(over.hospital, 800), clinicDistanceM: pick(over.clinic, 300),
    },
    park: { nearestName: '公園', nearestDistanceM: pick(over.park, 250), count800: 5 },
    hazard: {
      worstScenario: null, depthLevel: null, minDepthCm: null, deduction: 0, liquefactionScored: false,
      faultDistanceM: pick(over.faultM, null),
    },
    nimby: {
      nearestName: null, nearestKind: null, distanceM: null,
      standardDistanceM: pick(over.nimbyStandard, null),
      towerDistanceM: null,
      templeDistanceM: pick(over.nimbyTemple, null),
      deduction: 0,
    },
  };
}

function facts(over: Partial<LivabilityFacts> = {}): LivabilityFacts {
  return {
    mrtDistanceM: 400, busDistanceM: 150, parkDistanceM: 250, hospitalDistanceM: 800, clinicDistanceM: 300,
    nimbyDeduction: 0, hazardDeduction: 0,
    ...over,
  };
}

function conditions(over: Partial<LivabilityConditions> = {}): LivabilityConditions {
  return { mrtMaxM: null, busMaxM: null, facilities: [], facilityDistanceM: 500, excludeNimby: false, excludeHazard: false, ...over };
}

const lookup = (f: LivabilityFacts) => (id: 'park' | 'hospital' | 'clinic') => embeddedFacilityDistanceM(f, id);

describe('matchesLivabilityConditions', () => {
  it('沒有任何條件時一律符合，且不算啟用', () => {
    expect(hasLivabilityConditions(conditions())).toBe(false);
    expect(matchesLivabilityConditions(facts({ mrtDistanceM: null, busDistanceM: null }), conditions(), lookup(facts()))).toBe(true);
  });

  it('只設捷運：距離邊界含端點，超過或缺資料不符合', () => {
    const c = conditions({ mrtMaxM: 400 });
    expect(matchesLivabilityConditions(facts({ mrtDistanceM: 400 }), c, lookup(facts()))).toBe(true);
    expect(matchesLivabilityConditions(facts({ mrtDistanceM: 401 }), c, lookup(facts()))).toBe(false);
    expect(matchesLivabilityConditions(facts({ mrtDistanceM: null }), c, lookup(facts()))).toBe(false);
  });

  it('捷運與公車都設時任一達標即可（OR）；兩者都不達標才不符合', () => {
    const c = conditions({ mrtMaxM: 300, busMaxM: 200 });
    expect(matchesLivabilityConditions(facts({ mrtDistanceM: 900, busDistanceM: 150 }), c, lookup(facts()))).toBe(true);
    expect(matchesLivabilityConditions(facts({ mrtDistanceM: 250, busDistanceM: 900 }), c, lookup(facts()))).toBe(true);
    expect(matchesLivabilityConditions(facts({ mrtDistanceM: 900, busDistanceM: 900 }), c, lookup(facts()))).toBe(false);
  });

  it('附近要有：每一項都要在設施距離內（AND），缺資料不符合', () => {
    const c = conditions({ facilities: ['park', 'hospital'], facilityDistanceM: 500 });
    expect(matchesLivabilityConditions(facts({ hospitalDistanceM: 450 }), c, lookup(facts({ hospitalDistanceM: 450 })))).toBe(true);
    expect(matchesLivabilityConditions(facts(), c, lookup(facts()))).toBe(false);
    const noPark = facts({ parkDistanceM: null, hospitalDistanceM: 100 });
    expect(matchesLivabilityConditions(noPark, c, lookup(noPark))).toBe(false);
  });

  it('避開嫌惡：任何扣分都排除；避開災害：合計扣 8 分以上才排除（7 分保留）', () => {
    expect(matchesLivabilityConditions(facts({ nimbyDeduction: 1 }), conditions({ excludeNimby: true }), lookup(facts()))).toBe(false);
    expect(matchesLivabilityConditions(facts({ nimbyDeduction: 0 }), conditions({ excludeNimby: true }), lookup(facts()))).toBe(true);
    expect(matchesLivabilityConditions(facts({ hazardDeduction: 8 }), conditions({ excludeHazard: true }), lookup(facts()))).toBe(false);
    expect(matchesLivabilityConditions(facts({ hazardDeduction: 7 }), conditions({ excludeHazard: true }), lookup(facts()))).toBe(true);
    // 沒勾選時不論扣分都符合
    expect(matchesLivabilityConditions(facts({ nimbyDeduction: 9, hazardDeduction: 20 }), conditions(), lookup(facts()))).toBe(true);
  });

  it('isEmbeddedFacilityId 只認公園、醫院、診所', () => {
    expect(['park', 'hospital', 'clinic'].every(isEmbeddedFacilityId)).toBe(true);
    expect(isEmbeddedFacilityId('school')).toBe(false);
    expect(isEmbeddedFacilityId(1)).toBe(false);
  });
});

describe('livabilityFactsFromMeasurements', () => {
  it('取出距離與扣分；寺廟計分開關影響嫌惡扣分', () => {
    const m = measurements({ nimbyTemple: 80 });
    expect(livabilityFactsFromMeasurements(m, false)).toMatchObject({
      mrtDistanceM: 400, busDistanceM: 150, parkDistanceM: 250, hospitalDistanceM: 800, clinicDistanceM: 300,
      nimbyDeduction: 0, hazardDeduction: 0,
    });
    expect(livabilityFactsFromMeasurements(m, true).nimbyDeduction).toBe(8);
  });

  it('斷層 100 公尺內天災扣 8 分', () => {
    expect(livabilityFactsFromMeasurements(measurements({ faultM: 80 }), false).hazardDeduction).toBe(8);
  });
});

function feature(id: string, m: LivabilityMeasurements | null): BuildingPointFeature {
  return {
    type: 'Feature',
    geometry: { type: 'Point', coordinates: [121.5, 25.05] },
    properties: {
      id, address: `測試路${id}號`, district: '大安區', count: 1, nonSpecialCount: 1, avgUnitPriceWan: 60,
      buildingType: '住宅大樓', buildingCategory: 'highrise', totalFloors: 12, hasElevator: true,
      hasManagementOrg: null, builtYearMonth: '10503', ageYears: 10, ageTier: '10to20',
      latest: { date: '2026-06-01', unitPriceWan: 60, totalPriceWan: 1800 },
      latestAny: { date: '2026-06-01', unitPriceWan: 60, totalPriceWan: 1800, special: false },
      livability: m ? { score: 70, measurements: m, items: [] } as unknown as BuildingPointFeature['properties']['livability'] : undefined,
      transactions: [{
        date: '2026-06-01', floor: '5樓', totalFloors: 12, buildingType: '住宅大樓', buildingCategory: 'highrise',
        hasElevator: true, builtYearMonth: '10503', totalPriceWan: 1800, unitPriceWan: 60, areaPing: 30, ageYears: 10,
        hasParking: false, parkingType: null, special: false,
      }],
    },
  };
}

describe('地圖即時篩選套用環境條件', () => {
  const features = [
    feature('near-mrt', measurements({ mrt: 200, park: 100 })),
    feature('far', measurements({ mrt: 900, bus: 900, park: 900 })),
    feature('temple', measurements({ mrt: 200, nimbyTemple: 80 })),
    feature('fault', measurements({ mrt: 200, faultM: 80 })),
    feature('no-data', null),
  ];
  const ids = (filter: ReturnType<typeof createDefaultSearchFilter>, includeTempleNimby = false) =>
    applyBuildingFilters(features, filter, { includeTempleNimby }).filteredFeatures.map((f) => f.properties.id);

  it('預設不啟用，所有棟（含無量測）都保留', () => {
    expect(isSearchFilterActive(createDefaultSearchFilter())).toBe(false);
    expect(ids(createDefaultSearchFilter())).toHaveLength(5);
  });

  it('捷運 300 公尺內：留下近的，無量測資料的棟不符合', () => {
    const filter = { ...createDefaultSearchFilter(), mrtMaxM: 300 };
    expect(isSearchFilterActive(filter)).toBe(true);
    expect(ids(filter)).toEqual(['near-mrt', 'temple', 'fault']);
  });

  it('附近要有公園（500 公尺內）', () => {
    expect(ids({ ...createDefaultSearchFilter(), facilities: ['park'] })).toEqual(['near-mrt', 'temple', 'fault']);
    // 距離放寬到 1000 公尺後，原本太遠的棟也符合
    expect(ids({ ...createDefaultSearchFilter(), facilities: ['park'], facilityDistanceM: 1000 })).toEqual(['near-mrt', 'far', 'temple', 'fault']);
  });

  it('避開嫌惡設施：寺廟是否列入計分跟隨設定', () => {
    const filter = { ...createDefaultSearchFilter(), excludeNimby: true };
    expect(ids(filter, false)).toEqual(['near-mrt', 'far', 'temple', 'fault']);
    expect(ids(filter, true)).toEqual(['near-mrt', 'far', 'fault']);
  });

  it('避開災害高風險區與其他條件取交集', () => {
    expect(ids({ ...createDefaultSearchFilter(), excludeHazard: true })).toEqual(['near-mrt', 'far', 'temple']);
    expect(ids({ ...createDefaultSearchFilter(), excludeHazard: true, mrtMaxM: 300 })).toEqual(['near-mrt', 'temple']);
  });
});

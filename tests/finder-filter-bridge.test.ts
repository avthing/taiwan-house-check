import { describe, expect, it } from 'vitest';
import { createDefaultFinderCriteria, matchesFinderCriteria } from '../src/conditionFinder';
import type { FinderBuilding, FinderPoiIndexes } from '../src/conditionFinder';
import { applyFinderCriteriaToSearchFilter, finderCriteriaFromSearchFilter } from '../src/finderFilterBridge';
import { createDefaultSearchFilter } from '../src/searchFilter';
import type { BuildingSearchFilterState } from '../src/searchFilter';

const EMPTY_POI: FinderPoiIndexes = new Map();

function building(over: Partial<FinderBuilding> = {}): FinderBuilding {
  return {
    id: 'b1', cityId: 'taipei', cityName: '臺北市', district: '大安區', districtSlug: 'daan',
    lng: 121.5, lat: 25.04, address: 'addr', builtYearMonth: '10503', ageYears: 10,
    unitPrice: 80, totalPrice: 2600, priceIsSpecial: false, score: 75, transitPoints: 90,
    mrtDistanceM: 400, mrtNearestName: '忠孝復興', busDistanceM: 150, busNearestName: '公車站',
    parkDistanceM: 250, hospitalDistanceM: 800, clinicDistanceM: 300, storeDistanceM: 120,
    nimbyDeduction: 0, hasLivability: true, buildingCategory: 'highrise', hasManagementOrg: true,
    ...over,
  };
}

describe('finderCriteriaFromSearchFilter／applyFinderCriteriaToSearchFilter', () => {
  it('預設篩選導出的條件等於不限（只有縣市與寺廟偏好）', () => {
    const criteria = finderCriteriaFromSearchFilter(createDefaultSearchFilter(), ['taipei'], false);
    expect(criteria).toMatchObject({
      cities: ['taipei'], unitPriceMax: null, totalPriceMax: null, mrtMaxM: null, busMaxM: null,
      facilities: [], facilityDistanceM: 500, excludeNimby: false, excludeHazard: false,
      post921: false, newSeismic: false, includeTempleNimby: false,
    });
  });

  it('篩選的每個欄位都帶到條件裡', () => {
    const filter = {
      ...createDefaultSearchFilter(),
      unitMin: 50, unitMax: 90, totalMin: 1000, totalMax: 3000, minScore: 70,
      categories: ['highrise' as const], hasManagementOnly: true,
      mrtMaxM: 500, busMaxM: 200, facilities: ['park' as const], facilityDistanceM: 800,
      ageMin: 5, ageMax: 20, post921Only: true, newSeismic: true, excludeNimby: true, excludeHazard: true,
    };
    const criteria = finderCriteriaFromSearchFilter(filter, ['taipei', 'newtaipei'], true);
    expect(criteria).toMatchObject({
      cities: ['taipei', 'newtaipei'], unitPriceMin: 50, unitPriceMax: 90, totalPriceMin: 1000, totalPriceMax: 3000,
      minScore: 70, categories: ['highrise'], hasManagementOnly: true, mrtMaxM: 500, busMaxM: 200,
      facilities: ['park'], facilityDistanceM: 800, ageMin: 5, ageMax: 20, post921: true, newSeismic: true,
      excludeNimby: true, excludeHazard: true, includeTempleNimby: true,
    });
  });

  it('表單修改只覆寫表單有的欄位；價格下限、評分、類型、管理組織維持原值', () => {
    const filter = {
      ...createDefaultSearchFilter(),
      unitMin: 50, totalMin: 1000, minScore: 70, categories: ['apartment' as const], hasManagementOnly: true,
    };
    const next = applyFinderCriteriaToSearchFilter(filter, {
      ...finderCriteriaFromSearchFilter(filter, ['taipei'], false),
      unitPriceMax: 80, mrtMaxM: 300, facilities: ['hospital'], excludeHazard: true, post921: true,
    });
    expect(next).toMatchObject({
      unitMin: 50, totalMin: 1000, minScore: 70, categories: ['apartment'], hasManagementOnly: true,
      unitMax: 80, mrtMaxM: 300, facilities: ['hospital'], excludeHazard: true, post921Only: true,
    });
  });

  it('周邊資料型設施不進統一篩選', () => {
    const next = applyFinderCriteriaToSearchFilter(createDefaultSearchFilter(), {
      ...createDefaultFinderCriteria(), cities: ['taipei'], facilities: ['school', 'park', 'market'],
    });
    expect(next.facilities).toEqual(['park']);
  });

  it('來回轉換不改變條件', () => {
    const filter = { ...createDefaultSearchFilter(), totalMax: 2500, mrtMaxM: 500, facilities: ['clinic' as const], ageMax: 30 };
    const round = applyFinderCriteriaToSearchFilter(filter, finderCriteriaFromSearchFilter(filter, ['taipei'], false));
    expect(round).toEqual(filter);
  });
});

describe('條件找房套用統一篩選的條件', () => {
  const criteria = (patch: Partial<BuildingSearchFilterState>) =>
    finderCriteriaFromSearchFilter({ ...createDefaultSearchFilter(), ...patch }, ['taipei'], false);

  it('價格上下限都以最近一筆成交比對，缺價格的棟不符合', () => {
    expect(matchesFinderCriteria(building(), criteria({ unitMin: 70, unitMax: 90 }), EMPTY_POI)).toBe(true);
    expect(matchesFinderCriteria(building(), criteria({ unitMin: 85 }), EMPTY_POI)).toBe(false);
    expect(matchesFinderCriteria(building(), criteria({ totalMin: 2700 }), EMPTY_POI)).toBe(false);
    expect(matchesFinderCriteria(building({ unitPrice: null }), criteria({ unitMin: 10 }), EMPTY_POI)).toBe(false);
  });

  it('評分下限、房屋類型、有管理組織', () => {
    expect(matchesFinderCriteria(building(), criteria({ minScore: 75 }), EMPTY_POI)).toBe(true);
    expect(matchesFinderCriteria(building(), criteria({ minScore: 76 }), EMPTY_POI)).toBe(false);
    expect(matchesFinderCriteria(building(), criteria({ categories: ['apartment'] }), EMPTY_POI)).toBe(false);
    expect(matchesFinderCriteria(building({ buildingCategory: undefined }), criteria({ categories: ['other'] }), EMPTY_POI)).toBe(true);
    expect(matchesFinderCriteria(building({ hasManagementOrg: false }), criteria({ hasManagementOnly: true }), EMPTY_POI)).toBe(false);
    expect(matchesFinderCriteria(building(), criteria({ hasManagementOnly: true }), EMPTY_POI)).toBe(true);
  });

  it('環境條件與地圖共用同一份判斷（捷運／公車 OR、設施 AND）', () => {
    expect(matchesFinderCriteria(building({ mrtDistanceM: 900 }), criteria({ mrtMaxM: 300, busMaxM: 200 }), EMPTY_POI)).toBe(true);
    expect(matchesFinderCriteria(building({ mrtDistanceM: 900, busDistanceM: 900 }), criteria({ mrtMaxM: 300, busMaxM: 200 }), EMPTY_POI)).toBe(false);
    expect(matchesFinderCriteria(building(), criteria({ facilities: ['park', 'clinic'] }), EMPTY_POI)).toBe(true);
    expect(matchesFinderCriteria(building({ hazardDeduction: 8 }), criteria({ excludeHazard: true }), EMPTY_POI)).toBe(false);
  });
});

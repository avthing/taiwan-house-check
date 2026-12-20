import { describe, expect, it } from 'vitest';
import type { BuildingCategory, BuildingPointFeature } from '../src/buildingPointsTypes';
import { applyBuildingFilters, recomputeFilteredDistrictCards } from '../src/buildingFilters';
import type { DistrictCardData } from '../src/districtCardConfig';
import { buildLivabilityScore, primaryScoreTotal } from '../src/livabilityScore';
import type { LivabilityMeasurements } from '../src/livabilityScore';
import type { BuildingSearchFilterState } from '../src/searchFilter';
import {
  applyBuildingSearchFilter,
  createDefaultSearchFilter,
  hasPriceCondition,
  isSearchFilterActive,
  matchesSearchPrice,
} from '../src/searchFilter';
import { SCORE_THRESHOLD_VERSION } from '../src/scoreThresholds';

const NO_TEMPLE = { includeTempleNimby: false };

function noFilters(): BuildingSearchFilterState {
  return createDefaultSearchFilter();
}

function measurements(): LivabilityMeasurements {
  return {
    transit: { mrtNearestName: '捷運站', mrtDistanceM: 400, busNearestName: '公車站', busDistanceM: 150, busBonus: 5 },
    living: { storeCount500: 10, nearestName: '全家', nearestDistanceM: 120 },
    medical: { nearestName: '醫院', nearestKind: 'hospital', nearestDistanceM: 800, hospitalDistanceM: 800, clinicDistanceM: 300 },
    park: { nearestName: '公園', nearestDistanceM: 250, count800: 5 },
    hazard: { worstScenario: null, depthLevel: null, minDepthCm: null, deduction: 0, liquefactionScored: false },
    nimby: {
      nearestName: null, nearestKind: null, distanceM: null, standardDistanceM: null,
      towerDistanceM: null, templeDistanceM: null, deduction: 0,
    },
  };
}

function makeFeature(o: {
  id: string;
  district?: string;
  category?: BuildingCategory;
  builtYearMonth?: string | null;
  /** 資料包屋齡；未給時 民國 105 年（10503）= 10 年、其餘 = 45 年。 */
  ageYears?: number;
  hasManagementOrg?: boolean | null;
  livability?: BuildingPointFeature['properties']['livability'];
  txs?: Array<{ unit: number; total: number; area?: number; special?: boolean }>;
}): BuildingPointFeature {
  const txs = o.txs ?? [{ unit: 60, total: 1800 }];
  const category = o.category ?? 'highrise';
  const nonSpecial = txs.filter((t) => !t.special);
  return {
    type: 'Feature',
    geometry: { type: 'Point', coordinates: [121.5, 25.05] },
    properties: {
      id: o.id,
      address: `測試路${o.id}號`,
      district: o.district ?? '大安區',
      count: txs.length,
      nonSpecialCount: nonSpecial.length,
      avgUnitPriceWan: nonSpecial[0]?.unit ?? null,
      buildingType: '住宅大樓',
      buildingCategory: category,
      totalFloors: 12,
      hasElevator: true,
      hasManagementOrg: o.hasManagementOrg === undefined ? null : o.hasManagementOrg,
      builtYearMonth: o.builtYearMonth === undefined ? '10503' : o.builtYearMonth,
      ageYears: o.ageYears ?? (o.builtYearMonth === undefined || o.builtYearMonth === '10503' ? 10 : 45),
      ageTier: '10to20',
      latest: nonSpecial[0] ? { date: '2026-06-01', unitPriceWan: nonSpecial[0].unit, totalPriceWan: nonSpecial[0].total } : null,
      latestAny: { date: '2026-06-01', unitPriceWan: txs[0].unit, totalPriceWan: txs[0].total, special: Boolean(txs[0].special) },
      livability: o.livability,
      transactions: txs.map((t, i) => ({
        date: `2026-0${6 - i}-01`,
        floor: '5樓',
        totalFloors: 12,
        buildingType: '住宅大樓',
        buildingCategory: category,
        hasElevator: true,
        builtYearMonth: '10503',
        totalPriceWan: t.total,
        unitPriceWan: t.unit,
        areaPing: t.area ?? 30,
        ageYears: 10,
        hasParking: false,
        parkingType: null,
        special: Boolean(t.special),
      })),
    },
  };
}

describe('權狀坪數', () => {
  const tx = makeFeature({ id: 'a' }).properties.transactions[0];

  it('只設坪數也會啟用，單邊與雙邊都含端點', () => {
    for (const bounds of [{ areaMin: 20 }, { areaMax: 20 }, { areaMin: 20, areaMax: 30 }]) {
      const filter = { ...noFilters(), ...bounds };
      expect(isSearchFilterActive(filter)).toBe(true);
      expect(hasPriceCondition(filter)).toBe(true);
      expect(matchesSearchPrice({ ...tx, areaPing: 20 }, filter)).toBe(true);
      expect(matchesSearchPrice({ ...tx, areaPing: 19.99 }, filter)).toBe(bounds.areaMin == null);
      expect(matchesSearchPrice({ ...tx, areaPing: 30 }, filter)).toBe(bounds.areaMax !== 20);
      expect(matchesSearchPrice({ ...tx, areaPing: 30.01 }, filter)).toBe(bounds.areaMax == null);
    }
  });

  it('缺坪數只在限制坪數時排除', () => {
    const missing = { ...tx, areaPing: null };
    expect(matchesSearchPrice(missing, noFilters())).toBe(true);
    expect(matchesSearchPrice(missing, { ...noFilters(), areaMin: 0 })).toBe(false);
    expect(matchesSearchPrice(missing, { ...noFilters(), areaMax: 30 })).toBe(false);
  });
});

describe('applyBuildingFilters：單一篩選管線', () => {
  const features = [
    makeFeature({ id: 'new-cheap', builtYearMonth: '10503', category: 'highrise', txs: [{ unit: 60, total: 1800 }] }),
    makeFeature({ id: 'old-cheap', builtYearMonth: '07001', category: 'apartment', txs: [{ unit: 55, total: 1500 }] }),
    makeFeature({ id: 'new-pricey', builtYearMonth: '10503', category: 'highrise', txs: [{ unit: 110, total: 4200 }] }),
  ];

  it('無任何條件：回傳全部特徵，棟數與交易數等於輸入', () => {
    const res = applyBuildingFilters(features, noFilters(), NO_TEMPLE);
    expect(res.filteredFeatures.map((f) => f.properties.id)).toEqual(['new-cheap', 'old-cheap', 'new-pricey']);
    expect(res.matchedBuildingCount).toBe(3);
    expect(res.matchedTransactionCount).toBe(3);
    expect(res.categoryBuildingCounts).toMatchObject({ highrise: 2, apartment: 1 });
    expect(res.excludedUnknownAgeCount).toBe(0);
    expect(isSearchFilterActive(noFilters())).toBe(false);
  });

  it('只有金額（總價上限）：只留範圍內的棟與交易', () => {
    const filter = { ...noFilters(), totalMax: 2000 };
    const res = applyBuildingFilters(features, filter, NO_TEMPLE);
    expect(res.filteredFeatures.map((f) => f.properties.id)).toEqual(['new-cheap', 'old-cheap']);
    expect(res.matchedBuildingCount).toBe(2);
    expect(res.matchedTransactionCount).toBe(2);
    expect(isSearchFilterActive(filter)).toBe(true);
  });

  it('只有搜尋面板條件（屋齡）：與 applyBuildingSearchFilter 結果相同', () => {
    const search = { ...createDefaultSearchFilter(), ageMax: 15 };
    const res = applyBuildingFilters(features, search, NO_TEMPLE);
    const direct = applyBuildingSearchFilter(features, search, NO_TEMPLE);
    expect(res.filteredFeatures).toEqual(direct.filteredFeatures);
    expect(res.excludedUnknownAgeCount).toBe(direct.excludedUnknownAgeCount);
    expect(res.filteredFeatures.map((f) => f.properties.id)).toEqual(['new-cheap', 'new-pricey']);
    expect(isSearchFilterActive(search)).toBe(true);
  });

  it('金額＋屋齡＋房屋類型同時：取交集，房屋類型棟數仍以篩選前母體計', () => {
    const search = { ...createDefaultSearchFilter(), totalMax: 2000, categories: ['highrise' as const], ageMax: 15 };
    const res = applyBuildingFilters(features, search, NO_TEMPLE);
    expect(res.filteredFeatures.map((f) => f.properties.id)).toEqual(['new-cheap']);
    expect(res.matchedBuildingCount).toBe(1);
    expect(res.categoryBuildingCounts).toMatchObject({ highrise: 2, apartment: 1 });
  });

  it('兩處金額（總價＋單價）同時：交易層級 AND，count／latest 以兩者皆符合的交易重算', () => {
    const mixed = makeFeature({
      id: 'mixed',
      txs: [
        { unit: 90, total: 1600 }, // 總價符合、單價超出
        { unit: 55, total: 1900 }, // 兩者皆符合
        { unit: 50, total: 3000 }, // 單價符合、總價超出
      ],
    });
    const search = { ...createDefaultSearchFilter(), totalMax: 2000, unitMax: 60 };
    const res = applyBuildingFilters([mixed], search, NO_TEMPLE);
    expect(res.matchedBuildingCount).toBe(1);
    expect(res.matchedTransactionCount).toBe(1);
    expect(res.filteredFeatures[0].properties.count).toBe(1);
    expect(res.filteredFeatures[0].properties.latest?.unitPriceWan).toBe(55);
  });

  it('評分下限：傳 cityId 用縣市門檻、不傳退回全國門檻（兩者結果不同）', () => {
    const livability = buildLivabilityScore(measurements(), {}, undefined, { thresholdVersion: SCORE_THRESHOLD_VERSION });
    const national = primaryScoreTotal(livability, { cityId: undefined });
    const local = primaryScoreTotal(livability, { cityId: 'newtaipei' });
    expect(local).not.toBe(national); // 前提：樣本在兩種門檻下分數不同，否則測不出口徑差異
    const high = Math.max(national, local);
    const low = Math.min(national, local);
    const scored = makeFeature({ id: 'scored', livability });
    const minScore = Math.floor((high + low) / 2) + 1; // 介於兩者之間，只有較高的口徑能通過
    const search = { ...createDefaultSearchFilter(), minScore };
    const withCity = applyBuildingFilters([scored], search, { includeTempleNimby: false, cityId: 'newtaipei' });
    const withoutCity = applyBuildingFilters([scored], search, NO_TEMPLE);
    expect(withCity.matchedBuildingCount).toBe(local >= minScore ? 1 : 0);
    expect(withoutCity.matchedBuildingCount).toBe(national >= minScore ? 1 : 0);
    // 兩種口徑對同一棟、同一門檻得出不同結論，證明 TaipeiMap 兩處必須傳同樣的 cityId
    expect(withCity.matchedBuildingCount).not.toBe(withoutCity.matchedBuildingCount);
  });

  it('房屋類型：只留選中類型；空陣列＝啟用但沒有符合的棟', () => {
    const onlyApartment = applyBuildingFilters(features, { ...noFilters(), categories: ['apartment'] }, NO_TEMPLE);
    expect(onlyApartment.filteredFeatures.map((f) => f.properties.id)).toEqual(['old-cheap']);
    expect(onlyApartment.categoryBuildingCounts).toMatchObject({ highrise: 2, apartment: 1 });
    const none = applyBuildingFilters(features, { ...noFilters(), categories: [] }, NO_TEMPLE);
    expect(none.matchedBuildingCount).toBe(0);
    expect(isSearchFilterActive({ ...noFilters(), categories: [] })).toBe(true);
  });

  it('matchesSearchPrice：單價與總價皆含端點，null 為不限', () => {
    const tx = makeFeature({ id: 't', txs: [{ unit: 60, total: 2000 }] }).properties.transactions[0];
    const base = noFilters();
    expect(matchesSearchPrice(tx, base)).toBe(true);
    expect(matchesSearchPrice(tx, { ...base, unitMin: 60, unitMax: 60 })).toBe(true);
    expect(matchesSearchPrice(tx, { ...base, unitMax: 59 })).toBe(false);
    expect(matchesSearchPrice(tx, { ...base, totalMin: 2000, totalMax: 2000 })).toBe(true);
    expect(matchesSearchPrice(tx, { ...base, totalMin: 2001 })).toBe(false);
  });
});

describe('recomputeFilteredDistrictCards：行政區卡片隨全部條件重算', () => {
  const baseCards = [
    {
      district: '大安區', avgPricePerPing: 1_100_000, avgPriceWanPerPing: 110, sampleCount: 900, lowSample: false,
      priorAvgPricePerPing: 1_000_000, priorAvgPriceWanPerPing: 100, priorSampleCount: 800, yoyChangePct: 10,
      period: '2025 Q4～2026 Q3', priorPeriod: '2024 Q4～2025 Q3', unit: '萬元／坪',
      labelLng: 121.54, labelLat: 25.03, bbox: [121.5, 25.0, 121.6, 25.1],
    },
    {
      district: '萬華區', avgPricePerPing: 680_000, avgPriceWanPerPing: 68, sampleCount: 500, lowSample: false,
      priorAvgPricePerPing: 650_000, priorAvgPriceWanPerPing: 65, priorSampleCount: 480, yoyChangePct: 4.6,
      period: '2025 Q4～2026 Q3', priorPeriod: '2024 Q4～2025 Q3', unit: '萬元／坪',
      labelLng: 121.5, labelLat: 25.03, bbox: [121.48, 25.0, 121.52, 25.05],
    },
  ] as unknown as DistrictCardData[];

  const features = [
    makeFeature({ id: 'd-new', district: '大安區', builtYearMonth: '10503', txs: [{ unit: 80, total: 2200 }, { unit: 100, total: 2600 }] }),
    makeFeature({ id: 'd-old', district: '大安區', builtYearMonth: '07001', txs: [{ unit: 40, total: 1200 }] }),
    makeFeature({ id: 'w-old', district: '萬華區', builtYearMonth: '07001', txs: [{ unit: 50, total: 1500 }] }),
  ];

  function recompute(filters: BuildingSearchFilterState) {
    const { filteredFeatures } = applyBuildingFilters(features, filters, NO_TEMPLE);
    return recomputeFilteredDistrictCards(baseCards, filteredFeatures, filters);
  }

  it('同筆交易須符合坪數、總價和單價，逐棟及行政區只重算符合的交易', () => {
    const split = [{ unit: 60, total: 2400, area: 40 }, { unit: 90, total: 2700, area: 30 }];
    const input = [
      makeFeature({ id: '分別符合', txs: split }),
      makeFeature({ id: '同時符合', txs: [...split, { unit: 95, total: 2375, area: 25 },
        { unit: 80, total: 2000, area: 25 }, { unit: 70, total: 2100, area: 30 }] }),
    ];
    const filter = { ...noFilters(), areaMin: 20, areaMax: 30, totalMax: 2500, unitMax: 90 };
    const result = applyBuildingFilters(input, filter, NO_TEMPLE);
    expect(result).toMatchObject({ matchedBuildingCount: 1, matchedTransactionCount: 2 });
    expect(result.filteredFeatures[0].properties).toMatchObject({ id: '同時符合', count: 2, avgUnitPriceWan: 75 });
    expect(recomputeFilteredDistrictCards(baseCards, result.filteredFeatures, filter)[0])
      .toMatchObject({ sampleCount: 2, avgPriceWanPerPing: 75 });
  });

  it('無條件：回傳原卡片', () => {
    const cards = recompute(noFilters());
    expect(cards).toEqual(baseCards);
  });

  it('屋齡（棟層級）條件：卡片只算符合的棟，不符的行政區樣本為 0', () => {
    const cards = recompute({ ...createDefaultSearchFilter(), ageMax: 15 });
    expect(cards[0].isFiltered).toBe(true);
    expect(cards[0].sampleCount).toBe(2);
    expect(cards[0].avgPriceWanPerPing).toBe(90);
    expect(cards[0].yoyChangePct).toBeNull();
    expect(cards[1].isFiltered).toBe(true);
    expect(cards[1].sampleCount).toBe(0);
    expect(cards[1].avgPriceWanPerPing).toBeNull();
  });

  it('金額條件：只算範圍內交易（與既有行為相同）', () => {
    const cards = recompute({ ...noFilters(), totalMin: 2000, totalMax: 3000 });
    expect(cards[0].sampleCount).toBe(2);
    expect(cards[0].avgPriceWanPerPing).toBe(90);
    expect(cards[0].lowSample).toBe(true);
  });

  it('金額＋屋齡同時：兩者皆符合的交易才計入', () => {
    const cards = recompute({ ...createDefaultSearchFilter(), totalMax: 2400, ageMax: 15 });
    expect(cards[0].sampleCount).toBe(1);
    expect(cards[0].avgPriceWanPerPing).toBe(80);
  });
});

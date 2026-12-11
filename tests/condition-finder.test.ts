import { describe, expect, it } from 'vitest';
import {
  FINDER_FACILITY_MAP,
  PoiGridIndex,
  buildFinderReason,
  buildSale591Url,
  createDefaultFinderCriteria,
  isSale591DistrictLevel,
  matchedFinderFacilities,
  matchesFinderCriteria,
  projectFinderBuilding,
  relaxFinderCriteria,
  searchWithRelaxation,
  topFinderBuildings,
  validateFinderCriteria,
  formatFinderCoordinates,
} from '../src/conditionFinder';
import type { FinderBuilding, FinderCriteria, FinderPoiIndexes } from '../src/conditionFinder';
import type { LivabilityMeasurements } from '../src/livabilityScore';

function makeMeasurements(overrides: Partial<LivabilityMeasurements> = {}): LivabilityMeasurements {
  return {
    transit: {
      mrtNearestName: '忠孝復興',
      mrtDistanceM: 400,
      busNearestName: '公車站',
      busDistanceM: 150,
      busBonus: 5,
    },
    living: { storeCount500: 20, nearestName: '全家', nearestDistanceM: 120 },
    medical: {
      nearestName: '醫院',
      nearestKind: 'hospital',
      nearestDistanceM: 800,
      hospitalDistanceM: 800,
      clinicDistanceM: 300,
    },
    park: { nearestName: '公園', nearestDistanceM: 250, count800: 12 },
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
    ...overrides,
  };
}

function makeBuilding(overrides: Partial<FinderBuilding> = {}): FinderBuilding {
  return {
    id: 'b1',
    cityId: 'taipei',
    cityName: '臺北市',
    district: '大安區',
    districtSlug: 'daan',
    lng: 121.5435,
    lat: 25.042,
    address: '臺北市大安區復興南路二段151巷30弄23號',
    unitPrice: 80,
    totalPrice: 2600,
    priceIsSpecial: false,
    score: 75,
    transitPoints: 90,
    mrtDistanceM: 400,
    mrtNearestName: '忠孝復興',
    busDistanceM: 150,
    busNearestName: '公車站',
    parkDistanceM: 250,
    hospitalDistanceM: 800,
    clinicDistanceM: 300,
    storeDistanceM: 120,
    nimbyDeduction: 0,
    hasLivability: true,
    ...overrides,
  };
}

function makeCriteria(overrides: Partial<FinderCriteria> = {}): FinderCriteria {
  return { ...createDefaultFinderCriteria(), cities: ['taipei'], ...overrides };
}

const EMPTY_POI: FinderPoiIndexes = new Map();

describe('validateFinderCriteria', () => {
  it('未勾縣市時回傳錯誤', () => {
    expect(validateFinderCriteria(createDefaultFinderCriteria())).toBe('請至少勾選一個縣市。');
  });

  it('上限為負數時回傳錯誤', () => {
    expect(validateFinderCriteria(makeCriteria({ unitPriceMax: -1 }))).toContain('單價上限');
    expect(validateFinderCriteria(makeCriteria({ totalPriceMax: 0 }))).toContain('總價上限');
    expect(validateFinderCriteria(makeCriteria({ mrtMaxM: -5 }))).toContain('捷運距離');
    expect(validateFinderCriteria(makeCriteria({ facilityDistanceM: 0 }))).toContain('設施距離');
  });

  it('合法條件回傳 null', () => {
    expect(validateFinderCriteria(makeCriteria({ unitPriceMax: 80, totalPriceMax: 3000, mrtMaxM: 500 }))).toBeNull();
  });
});

describe('projectFinderBuilding', () => {
  it('價格取 latest，缺時取 latestAny 並標特殊', () => {
    const base = {
      id: 'x',
      cityId: 'taipei',
      cityName: '臺北市',
      district: '大安區',
      districtSlug: 'daan',
      lng: 121.5,
      lat: 25.0,
      address: 'addr',
    };
    const withLatest = projectFinderBuilding(
      { ...base, latest: { unitPriceWan: 80, totalPriceWan: 2600 }, latestAny: { unitPriceWan: 70, totalPriceWan: 2000 }, livability: undefined },
      false,
    );
    expect(withLatest.unitPrice).toBe(80);
    expect(withLatest.priceIsSpecial).toBe(false);
    expect(withLatest.score).toBeNull();

    const specialOnly = projectFinderBuilding(
      { ...base, latest: null, latestAny: { unitPriceWan: 70, totalPriceWan: 2000 }, livability: undefined },
      false,
    );
    expect(specialOnly.unitPrice).toBe(70);
    expect(specialOnly.priceIsSpecial).toBe(true);
  });

  it('分數跟隨寺廟偏好版本；嫌惡扣分以分組公式重算', () => {
    const livability = {
      score: 75,
      scoreWithTemple: 70,
      measurements: makeMeasurements({
        nimby: {
          nearestName: '變電所',
          nearestKind: '變電所',
          distanceM: 200,
          standardDistanceM: 200,
          towerDistanceM: null,
          templeDistanceM: 150,
          deduction: 8,
        },
      }),
      items: [{ key: 'transit', points: 90 }],
    };
    const def = projectFinderBuilding(
      {
        id: 'x', cityId: 'taipei', cityName: '臺北市', district: '大安區', districtSlug: 'daan',
        lng: 121.5, lat: 25.0, address: 'addr',
        latest: { unitPriceWan: 80, totalPriceWan: 2600 }, latestAny: null, livability,
      },
      false,
    );
    expect(def.score).toBe(81); // 由量測即時重算（雙分數後不再信任預算欄位）
    expect(def.scoreNational).toBe(81);
    expect(def.nimbyDeduction).toBe(8);
    const withTemple = projectFinderBuilding(
      {
        id: 'x', cityId: 'taipei', cityName: '臺北市', district: '大安區', districtSlug: 'daan',
        lng: 121.5, lat: 25.0, address: 'addr',
        latest: { unitPriceWan: 80, totalPriceWan: 2600 }, latestAny: null, livability,
      },
      true,
    );
    expect(withTemple.score).toBe(77);
    // 標準組 200m −8 ＋ 寺廟組 150m −4 ＝ −12
    expect(withTemple.nimbyDeduction).toBe(12);
  });

  it('天災合計扣分與摘要由量測分項重算（共用上限 −20；液化無資料照實標示）', () => {
    const livability = {
      score: 75,
      measurements: makeMeasurements({
        hazard: {
          worstScenario: null, depthLevel: null, minDepthCm: null, deduction: 0,
          floodScored: true, faultDistanceM: 50,
          liquefactionLevel: 'high', liquefactionScored: true,
          debrisFlowRisk: null, debrisFlowScored: true,
          sensitiveLandslide: false, sensitiveScored: true,
        },
      }),
      items: [{ key: 'transit', points: 90 }],
    };
    const projected = projectFinderBuilding(
      {
        id: 'x', cityId: 'taipei', cityName: '臺北市', district: '大安區', districtSlug: 'daan',
        lng: 121.5, lat: 25.0, address: 'addr',
        latest: { unitPriceWan: 80, totalPriceWan: 2600 }, latestAny: null, livability,
      },
      false,
    );
    // 斷層 50m −8 ＋ 液化高 −8 ＝ 16
    expect(projected.hazardDeduction).toBe(16);
    expect(projected.hazardSummary).toContain('災害扣 16 分');
    expect(projected.hazardSummary).toContain('斷層 −8');
    expect(projected.hazardSummary).toContain('液化高潛勢 −8');

    // 液化未量測、其餘無扣分：摘要為「液化無資料」，不隱瞞
    const noLiq = projectFinderBuilding(
      {
        id: 'x', cityId: 'taipei', cityName: '臺北市', district: '大安區', districtSlug: 'daan',
        lng: 121.5, lat: 25.0, address: 'addr',
        latest: { unitPriceWan: 80, totalPriceWan: 2600 }, latestAny: null,
        livability: {
          score: 75,
          measurements: makeMeasurements(),
          items: [{ key: 'transit', points: 90 }],
        },
      },
      false,
    );
    expect(noLiq.hazardDeduction).toBe(0);
    expect(noLiq.hazardSummary).toBe('液化無資料');
  });
});

describe('matchesFinderCriteria', () => {
  it('預算上限：單價與總價皆須符合', () => {
    const c = makeCriteria({ unitPriceMax: 80, totalPriceMax: 2600 });
    expect(matchesFinderCriteria(makeBuilding(), c, EMPTY_POI)).toBe(true);
    expect(matchesFinderCriteria(makeBuilding({ unitPrice: 80.1 }), c, EMPTY_POI)).toBe(false);
    expect(matchesFinderCriteria(makeBuilding({ totalPrice: 2601 }), c, EMPTY_POI)).toBe(false);
    expect(matchesFinderCriteria(makeBuilding({ unitPrice: null }), c, EMPTY_POI)).toBe(false);
  });

  it('交通：捷運與公車皆填時為 OR，任一達標即可', () => {
    const c = makeCriteria({ mrtMaxM: 500, busMaxM: 300 });
    expect(matchesFinderCriteria(makeBuilding(), c, EMPTY_POI)).toBe(true);
    // 捷運太遠但公車近 → 仍符合
    expect(matchesFinderCriteria(makeBuilding({ mrtDistanceM: 900 }), c, EMPTY_POI)).toBe(true);
    // 公車太遠但捷運近 → 仍符合
    expect(matchesFinderCriteria(makeBuilding({ busDistanceM: 900 }), c, EMPTY_POI)).toBe(true);
    // 兩者皆太遠 → 不符合
    expect(matchesFinderCriteria(makeBuilding({ mrtDistanceM: 900, busDistanceM: 900 }), c, EMPTY_POI)).toBe(false);
  });

  it('無捷運城市（捷運距離 null）設捷運門檻時不命中', () => {
    const c = makeCriteria({ mrtMaxM: 500 });
    expect(matchesFinderCriteria(makeBuilding({ cityId: 'tainan', mrtDistanceM: null }), c, EMPTY_POI)).toBe(false);
    // 同一棟改以公車門檻即可命中
    expect(matchesFinderCriteria(makeBuilding({ cityId: 'tainan', mrtDistanceM: null }), makeCriteria({ busMaxM: 300 }), EMPTY_POI)).toBe(true);
  });

  it('內嵌設施：公園／醫院／診所依量測距離判定', () => {
    expect(matchesFinderCriteria(makeBuilding(), makeCriteria({ facilities: ['park'] }), EMPTY_POI)).toBe(true);
    expect(matchesFinderCriteria(makeBuilding({ parkDistanceM: 600 }), makeCriteria({ facilities: ['park'] }), EMPTY_POI)).toBe(false);
    expect(matchesFinderCriteria(makeBuilding(), makeCriteria({ facilities: ['hospital'] }), EMPTY_POI)).toBe(false);
    expect(matchesFinderCriteria(makeBuilding({ hospitalDistanceM: 400 }), makeCriteria({ facilities: ['hospital'] }), EMPTY_POI)).toBe(true);
    expect(matchesFinderCriteria(makeBuilding(), makeCriteria({ facilities: ['clinic'] }), EMPTY_POI)).toBe(true);
  });

  it('POI 設施：學校／市場／藥局／超商以格網最近距離判定', () => {
    const poi: FinderPoiIndexes = new Map([
      ['taipei', new Map([
        ['school', new PoiGridIndex([[121.544, 25.0425]])],
        ['market', new PoiGridIndex([[121.56, 25.06]])],
        ['pharmacy', new PoiGridIndex([[121.5435, 25.042]])],
        ['store', new PoiGridIndex([[121.5435, 25.042]])],
      ])],
    ]);
    const b = makeBuilding();
    expect(matchesFinderCriteria(b, makeCriteria({ facilities: ['school'] }), poi)).toBe(true);
    expect(matchesFinderCriteria(b, makeCriteria({ facilities: ['pharmacy'] }), poi)).toBe(true);
    expect(matchesFinderCriteria(b, makeCriteria({ facilities: ['store'] }), poi)).toBe(true);
    // 市場在約 2km 外，500m 門檻不命中
    expect(matchesFinderCriteria(b, makeCriteria({ facilities: ['market'] }), poi)).toBe(false);
    // POI 未載入時不命中（不假裝符合）
    expect(matchesFinderCriteria(b, makeCriteria({ facilities: ['school'] }), EMPTY_POI)).toBe(false);
  });

  it('嫌惡排除：扣分 > 0 即排除', () => {
    expect(matchesFinderCriteria(makeBuilding(), makeCriteria({ excludeNimby: true }), EMPTY_POI)).toBe(true);
    expect(matchesFinderCriteria(makeBuilding({ nimbyDeduction: 8 }), makeCriteria({ excludeNimby: true }), EMPTY_POI)).toBe(false);
  });

  it('災害排除：合計扣分 ≥8 排除、−4／−1 保留、舊資料缺欄位視為 0', () => {
    const c = makeCriteria({ excludeHazard: true });
    expect(matchesFinderCriteria(makeBuilding({ hazardDeduction: 8 }), c, EMPTY_POI)).toBe(false);
    expect(matchesFinderCriteria(makeBuilding({ hazardDeduction: 20 }), c, EMPTY_POI)).toBe(false);
    expect(matchesFinderCriteria(makeBuilding({ hazardDeduction: 7 }), c, EMPTY_POI)).toBe(true);
    expect(matchesFinderCriteria(makeBuilding({ hazardDeduction: 4 }), c, EMPTY_POI)).toBe(true);
    expect(matchesFinderCriteria(makeBuilding({ hazardDeduction: 0 }), c, EMPTY_POI)).toBe(true);
    // 舊資料缺 hazardDeduction 欄位（undefined）視為 0，不排除
    const legacy = makeBuilding();
    delete (legacy as Partial<FinderBuilding>).hazardDeduction;
    expect(matchesFinderCriteria(legacy, c, EMPTY_POI)).toBe(true);
    // 未勾選排除時，扣 20 分亦保留
    expect(matchesFinderCriteria(makeBuilding({ hazardDeduction: 20 }), makeCriteria(), EMPTY_POI)).toBe(true);
  });

  it('無評分資料的建物不列入', () => {
    expect(matchesFinderCriteria(makeBuilding({ hasLivability: false, score: null }), makeCriteria(), EMPTY_POI)).toBe(false);
  });
});

describe('PoiGridIndex', () => {
  it('最近距離與暴力掃描一致（含空集合回傳 null）', () => {
    const points: [number, number][] = [
      [121.54, 25.04],
      [121.55, 25.05],
      [121.5, 25.0],
      [121.6, 25.1],
    ];
    const index = new PoiGridIndex(points);
    // 最近點 [121.54, 25.04] 約 417m：300m 門檻內無點、500m 門檻內有點
    expect(index.nearestDistanceM([121.5435, 25.042], 300)).toBeNull();
    expect(index.nearestDistanceM([121.5435, 25.042], 500)).toBeCloseTo(416.9, 0);
    const found = index.nearestDistanceM([121.5435, 25.042], 5000);
    expect(found).not.toBeNull();
    // 與暴力法交叉驗證
    const brute = Math.min(
      ...points.map(([lng, lat]) => {
        const dLat = (lat - 25.042) * Math.PI / 180;
        const dLng = (lng - 121.5435) * Math.PI / 180;
        const h = Math.sin(dLat / 2) ** 2 + Math.cos(25.042 * Math.PI / 180) * Math.cos(lat * Math.PI / 180) * Math.sin(dLng / 2) ** 2;
        return 2 * 6_371_008.8 * Math.asin(Math.min(1, Math.sqrt(h)));
      }),
    );
    expect(found as number).toBeCloseTo(brute, 0);
    expect(new PoiGridIndex([]).nearestDistanceM([121.5, 25.0], 1000)).toBeNull();
  });
});

describe('topFinderBuildings', () => {
  it('總分高到低、同分單價低到高、只取 Top 10', () => {
    const buildings = Array.from({ length: 15 }, (_, i) => makeBuilding({
      id: `b${i}`,
      score: 60 + (i % 3),
      unitPrice: 100 - i,
    }));
    const results = topFinderBuildings(buildings, makeCriteria(), EMPTY_POI, 10);
    expect(results).toHaveLength(10);
    expect(results[0].score).toBe(62);
    // 同分 62 者之中單價最低者在前
    const topScore = results.filter((r) => r.score === 62);
    expect(topScore[0].unitPrice as number).toBeLessThan(topScore[topScore.length - 1].unitPrice as number);
  });
});

describe('relaxFinderCriteria / searchWithRelaxation', () => {
  it('階梯順序：設施 → 交通 → 預算 → 嫌惡 → 設施取消', () => {
    const stages = relaxFinderCriteria(makeCriteria({
      facilities: ['park'],
      mrtMaxM: 500,
      unitPriceMax: 50,
      excludeNimby: true,
    }));
    expect(stages.map((s) => s.stage)).toEqual([0, 1, 2, 3, 4, 5]);
    expect(stages[1].criteria.facilityDistanceM).toBe(1000);
    expect(stages[2].criteria.mrtMaxM).toBe(1000);
    expect(stages[3].criteria.unitPriceMax).toBe(60);
    expect(stages[4].criteria.excludeNimby).toBe(false);
    expect(stages[5].criteria.facilities).toEqual([]);
    expect(stages[1].relaxedDescription).toContain('設施距離放寬至 1000 公尺');
    expect(stages[3].relaxedDescription).toContain('單價上限放寬至 60 萬／坪');
  });

  it('災害排除最先放掉：勾選時第一階即取消災害排除', () => {
    const stages = relaxFinderCriteria(makeCriteria({
      facilities: ['park'],
      mrtMaxM: 500,
      unitPriceMax: 50,
      excludeNimby: true,
      excludeHazard: true,
    }));
    expect(stages.map((s) => s.stage)).toEqual([0, 1, 2, 3, 4, 5, 6]);
    expect(stages[1].criteria.excludeHazard).toBe(false);
    expect(stages[1].relaxedDescription).toContain('取消排除災害高風險區');
    expect(stages[2].criteria.facilityDistanceM).toBe(1000);
    expect(stages[5].criteria.excludeNimby).toBe(false);
    expect(stages[6].criteria.facilities).toEqual([]);
  });

  it('災害排除放寬後有結果：stage 1 命中並回報放寬說明', () => {
    const buildings = [makeBuilding({ hazardDeduction: 8 })];
    const found = searchWithRelaxation(
      buildings,
      makeCriteria({ excludeHazard: true }),
      EMPTY_POI,
    );
    expect(found.stage).toBe(1);
    expect(found.results).toHaveLength(1);
    expect(found.relaxedDescription).toContain('取消排除災害高風險區');
  });

  it('零結果時放寬到有結果的階段並回報說明；全放寬仍無結果回傳 stage -1', () => {
    const buildings = [makeBuilding({ parkDistanceM: 900, mrtDistanceM: 400, unitPrice: 80 })];
    const found = searchWithRelaxation(
      buildings,
      makeCriteria({ facilities: ['park'], mrtMaxM: 500, unitPriceMax: 100 }),
      EMPTY_POI,
    );
    expect(found.stage).toBe(1);
    expect(found.results).toHaveLength(1);
    expect(found.relaxedDescription).toContain('設施距離放寬至 1000 公尺');

    const none = searchWithRelaxation(
      buildings,
      makeCriteria({ facilities: ['park'], mrtMaxM: 100, unitPriceMax: 10 }),
      EMPTY_POI,
    );
    // 設施放寬到 1000m 後仍有單價 10 萬上限擋住；預算放寬到 12 萬仍擋住；
    // 最後取消設施後，單價上限仍為 12 萬，依然零結果
    expect(none.stage).toBe(-1);
    expect(none.results).toHaveLength(0);
  });
});

describe('buildFinderReason / matchedFinderFacilities', () => {
  it('理由包含總分、交通、單價與命中的設施', () => {
    const b = makeBuilding();
    const reason = buildFinderReason(b, makeCriteria({ facilities: ['park'] }), matchedFinderFacilities(b, makeCriteria({ facilities: ['park'] }), EMPTY_POI));
    expect(reason).toContain('總分 75 分');
    expect(reason).toContain('交通 90 分');
    expect(reason).toContain('捷運 忠孝復興約 400 公尺');
    expect(reason).toContain('單價 80.0 萬／坪');
    expect(reason).toContain('附近有公園');
  });

  it('理由附加災害扣分明細；液化無資料時照實標示', () => {
    const b = makeBuilding({ hazardDeduction: 16, hazardSummary: '災害扣 16 分（斷層 −8、液化高潛勢 −8）' });
    const reason = buildFinderReason(b, makeCriteria(), []);
    expect(reason).toContain('災害扣 16 分（斷層 −8、液化高潛勢 −8）');
    const noLiq = makeBuilding({ hazardDeduction: 0, hazardSummary: '液化無資料' });
    expect(buildFinderReason(noLiq, makeCriteria(), [])).toContain('液化無資料');
    // 無摘要時不附加災害段落
    expect(buildFinderReason(makeBuilding({ hazardSummary: null }), makeCriteria(), [])).not.toContain('災害');
  });
});

describe('591 連結', () => {
  it('臺北市行政區連結精確到 section', () => {
    expect(buildSale591Url('taipei', '大安區')).toBe('https://sale.591.com.tw/?region=1&section=5');
    expect(buildSale591Url('taipei', '文山區')).toBe('https://sale.591.com.tw/?region=1&section=12');
    expect(isSale591DistrictLevel('taipei', '大安區')).toBe(true);
  });

  it('其他縣市暫以縣市級連結（section 未經確認不亂填）', () => {
    expect(buildSale591Url('newtaipei', '板橋區')).toBe('https://sale.591.com.tw/?region=3');
    expect(buildSale591Url('taichung', '北屯區')).toBe('https://sale.591.com.tw/?region=8');
    expect(buildSale591Url('kaohsiung', '左營區')).toBe('https://sale.591.com.tw/?region=17');
    expect(buildSale591Url('tainan', '永康區')).toBe('https://sale.591.com.tw/?region=15');
    expect(buildSale591Url('taoyuan', '桃園區')).toBe('https://sale.591.com.tw/?region=6');
    expect(buildSale591Url('hsinchucity', '東區')).toBe('https://sale.591.com.tw/?region=4');
    expect(buildSale591Url('hsinchucounty', '竹北市')).toBe('https://sale.591.com.tw/?region=5');
    expect(isSale591DistrictLevel('newtaipei', '板橋區')).toBe(false);
  });

  it('未知城市回傳 591 首頁', () => {
    expect(buildSale591Url('unknown', '某區')).toBe('https://sale.591.com.tw/');
  });
});

describe('formatFinderCoordinates', () => {
  it('經緯度取 4 位小數、緯度在前', () => {
    expect(formatFinderCoordinates(121.54351, 25.04204)).toBe('25.0420, 121.5435');
  });
});

describe('效能：48,893 棟全量掃描', () => {
  it('比對＋排序應在 2 秒內完成（合成資料，量級同正式站 8 市總量）', () => {
    const buildings: FinderBuilding[] = [];
    for (let i = 0; i < 48893; i += 1) {
      buildings.push(makeBuilding({
        id: `b${i}`,
        cityId: ['taipei', 'newtaipei', 'taoyuan', 'taichung', 'tainan', 'kaohsiung', 'hsinchucity', 'hsinchucounty'][i % 8],
        score: 30 + (i % 70),
        unitPrice: 20 + (i % 120),
        totalPrice: 800 + (i % 5000),
        mrtDistanceM: (i % 3000) + 50,
        busDistanceM: (i % 800) + 20,
        parkDistanceM: (i % 1500) + 10,
      }));
    }
    const criteria = makeCriteria({ unitPriceMax: 60, totalPriceMax: 3000, mrtMaxM: 800, facilities: ['park'] });
    const t0 = performance.now();
    const results = topFinderBuildings(buildings, criteria, EMPTY_POI, 10);
    const ms = performance.now() - t0;
    expect(results.length).toBeLessThanOrEqual(10);
    expect(results.length).toBeGreaterThan(0);
    // 實測數字記於開發紀錄；門檻放寬以免 CI 機器波動誤殺
    expect(ms).toBeLessThan(2000);
  });
});

describe('FINDER_FACILITY_MAP', () => {
  it('七種設施皆有中文標籤與來源定義', () => {
    for (const id of ['school', 'park', 'market', 'hospital', 'clinic', 'pharmacy', 'store'] as const) {
      expect(FINDER_FACILITY_MAP[id].label).toBeTruthy();
      expect(['embedded', 'poi']).toContain(FINDER_FACILITY_MAP[id].source);
    }
  });
});

import { describe, expect, it } from 'vitest';
import {
  DEFAULT_LIVABILITY_WEIGHTS,
  buildFactorReason,
  buildHazardContributingReasons,
  buildHazardSubLines,
  buildHazardZeroReason,
  buildLivabilityScore,
  buildNimbyReason,
  computeLivabilityTotal,
  floodDeduction,
  floodScenarioDisplayLabel,
  linearDecayPoints,
  livingPoints,
  medicalPoints,
  nimbyDeduction,
  nimbyGroupedDeduction,
  nimbyTowerDeduction,
  parkCountPoints,
  parkPoints,
  transitPoints,
} from '../src/livabilityScore';
import type { LivabilityItem, LivabilityMeasurements } from '../src/livabilityScore';

describe('生活機能評分公式（livability-categories-score 3.2）', () => {
  it('線性衰減：門檻內滿分、門檻外 0 分、中點線性', () => {
    expect(linearDecayPoints(300, 300, 2000)).toBe(100);
    expect(linearDecayPoints(100, 300, 2000)).toBe(100);
    expect(linearDecayPoints(2000, 300, 2000)).toBe(0);
    expect(linearDecayPoints(2500, 300, 2000)).toBe(0);
    expect(linearDecayPoints(1150, 300, 2000)).toBeCloseTo(50, 5);
  });

  it('交通：捷運衰減＋公車小加分，上限 100', () => {
    expect(transitPoints(300, null).points).toBe(100);
    expect(transitPoints(2000, null).points).toBe(0);
    expect(transitPoints(2000, 50).points).toBe(10);
    expect(transitPoints(2000, 250).points).toBe(5);
    expect(transitPoints(2000, 400).points).toBe(0);
    expect(transitPoints(100, 50).points).toBe(100);
    expect(transitPoints(null, 50).points).toBe(10); // 2026-12-11：任一運具量測存在即可計分（主分 0＋公車加分）
    expect(transitPoints(null, null).points).toBeNull();
  });

  it('生活機能：校正後家數級距曲線', () => {
    expect(livingPoints(0)).toBe(0);
    expect(livingPoints(3)).toBe(20);
    expect(livingPoints(6)).toBe(40);
    expect(livingPoints(11)).toBe(60);
    expect(livingPoints(19)).toBe(78);
    expect(livingPoints(26)).toBe(92);
    expect(livingPoints(40)).toBe(100);
  });

  it('醫療：醫院完整計分、診所 85% 折算，取高者', () => {
    expect(medicalPoints(500, null)).toBe(100);
    expect(medicalPoints(null, 500)).toBeCloseTo(85, 5);
    // 醫院 3000m 歸零時，診所 500m 的 85 分勝出
    expect(medicalPoints(3000, 500)).toBeCloseTo(85, 5);
    // 醫院 1000m（80 分）勝過診所 500m（85 分）以外的情況：診所 2000m 僅 34 分
    expect(medicalPoints(1000, 2000)).toBeCloseTo(80, 5);
    expect(medicalPoints(null, null)).toBeNull();
  });

  it('公園：距離（校正門檻 150→1000m）與家數級距各半', () => {
    expect(parkCountPoints(0)).toBe(0);
    expect(parkCountPoints(6)).toBe(45);
    expect(parkCountPoints(13)).toBe(82);
    expect(parkCountPoints(25)).toBe(100);
    expect(parkPoints(150, 0)).toBe(50);
    expect(parkPoints(1000, 0)).toBe(0);
    expect(parkPoints(null, 5)).toBeNull();
  });

  it('淹水扣分：情境基礎分＋深度加扣，上限 20，不累加由組裝層取最大', () => {
    expect(floodDeduction(null, null)).toBe(0);
    expect(floodDeduction('78.8mm', 15)).toBe(8);
    expect(floodDeduction('100mm', 30)).toBe(13);
    expect(floodDeduction('130mm', 50)).toBe(18);
    expect(floodDeduction('130mm', 200)).toBe(20);
    expect(floodDeduction('130mm', 250)).toBe(20);
  });

  it('淹水扣分（第三代 24h 情境）：沿用同一梯度延伸至 24h650，上限仍為 20', () => {
    expect(floodDeduction('24h200', 30)).toBe(9);
    expect(floodDeduction('24h350', 30)).toBe(13);
    expect(floodDeduction('24h500', 100)).toBe(19);
    expect(floodDeduction('24h650', 30)).toBe(20);
    expect(floodDeduction('24h650', 300)).toBe(20);
  });

  it('淹水情境標籤：第三代與臺北時雨量口徑分開呈現', () => {
    expect(floodScenarioDisplayLabel('24h350')).toBe('24 小時累積雨量 350 mm 情境');
    expect(floodScenarioDisplayLabel('24h650')).toBe('24 小時累積雨量 650 mm 情境');
    expect(floodScenarioDisplayLabel('130mm')).toBe('130mm/h 情境');
    expect(floodScenarioDisplayLabel('78.8mm')).toBe('78.8mm/h 情境');
  });

  it('嫌惡設施扣分：500m 緩衝內分級', () => {
    expect(nimbyDeduction(100)).toBe(15);
    expect(nimbyDeduction(101)).toBe(8);
    expect(nimbyDeduction(300)).toBe(8);
    expect(nimbyDeduction(301)).toBe(3);
    expect(nimbyDeduction(500)).toBe(3);
    expect(nimbyDeduction(501)).toBe(0);
    expect(nimbyDeduction(null)).toBe(0);
  });

  it('高壓電塔輕級距：≤100m −8、≤300m −4、≤500m −1（2026-12-09 Barry 拍板）', () => {
    expect(nimbyTowerDeduction(100)).toBe(8);
    expect(nimbyTowerDeduction(101)).toBe(4);
    expect(nimbyTowerDeduction(300)).toBe(4);
    expect(nimbyTowerDeduction(301)).toBe(1);
    expect(nimbyTowerDeduction(500)).toBe(1);
    expect(nimbyTowerDeduction(501)).toBe(0);
    expect(nimbyTowerDeduction(null)).toBe(0);
  });

  it('嫌惡分組計算：兩組各查級距相加，合計上限 −15', () => {
    // 只有標準組
    expect(nimbyGroupedDeduction(450, null)).toBe(3);
    // 只有電塔組
    expect(nimbyGroupedDeduction(null, 80)).toBe(8);
    // 兩組都有：標準 200m（−8）＋電塔 200m（−4）＝−12
    expect(nimbyGroupedDeduction(200, 200)).toBe(12);
    // 兩組都有：標準 450m（−3）＋電塔 450m（−1）＝−4
    expect(nimbyGroupedDeduction(450, 450)).toBe(4);
    // 兩組皆貼近：標準 −15＋電塔 −8＝−23 → 以 −15 為上限
    expect(nimbyGroupedDeduction(50, 50)).toBe(15);
    // 兩組皆無資料／超出緩衝
    expect(nimbyGroupedDeduction(null, null)).toBe(0);
    expect(nimbyGroupedDeduction(900, 900)).toBe(0);
  });
});

function makeItem(partial: Partial<LivabilityItem> & { key: LivabilityItem['key'] }): LivabilityItem {
  return {
    label: partial.key,
    nearest: null,
    distanceM: null,
    points: null,
    scored: false,
    detail: null,
    updatedAt: null,
    ...partial,
  };
}

describe('總分計算：正規化、扣分與夾限', () => {
  it('四面向皆計分時為加權平均扣扣分', () => {
    const items = [
      makeItem({ key: 'transit', points: 100, scored: true }),
      makeItem({ key: 'living', points: 80, scored: true }),
      makeItem({ key: 'medical', points: 60, scored: true }),
      makeItem({ key: 'park', points: 40, scored: true }),
      makeItem({ key: 'hazard', points: -8, scored: true }),
      makeItem({ key: 'nimby', points: -3, scored: true }),
    ];
    // (100*30 + 80*25 + 60*15 + 40*10) / 80 = 78.75 → 79 - 11 = 68
    expect(computeLivabilityTotal(items, DEFAULT_LIVABILITY_WEIGHTS)).toBe(68);
  });

  it('未計分面向排除並重新正規化權重（不以 0 分硬算）', () => {
    const items = [
      makeItem({ key: 'transit', points: 90, scored: true }),
      makeItem({ key: 'living', points: 70, scored: true }),
      makeItem({ key: 'medical', points: null, scored: false }),
      makeItem({ key: 'park', points: null, scored: false }),
      makeItem({ key: 'hazard', points: 0, scored: true }),
      makeItem({ key: 'nimby', points: 0, scored: true }),
    ];
    // (90*30 + 70*25) / 55 = 80.9 → 81
    expect(computeLivabilityTotal(items, DEFAULT_LIVABILITY_WEIGHTS)).toBe(81);
  });

  it('總分夾在 0–100', () => {
    const low = [
      makeItem({ key: 'transit', points: 0, scored: true }),
      makeItem({ key: 'living', points: 0, scored: true }),
      makeItem({ key: 'medical', points: 0, scored: true }),
      makeItem({ key: 'park', points: 0, scored: true }),
      makeItem({ key: 'hazard', points: -20, scored: true }),
      makeItem({ key: 'nimby', points: -15, scored: true }),
    ];
    expect(computeLivabilityTotal(low, DEFAULT_LIVABILITY_WEIGHTS)).toBe(0);
    const high = [
      makeItem({ key: 'transit', points: 100, scored: true }),
      makeItem({ key: 'living', points: 100, scored: true }),
      makeItem({ key: 'medical', points: 100, scored: true }),
      makeItem({ key: 'park', points: 100, scored: true }),
      makeItem({ key: 'hazard', points: 0, scored: true }),
      makeItem({ key: 'nimby', points: 0, scored: true }),
    ];
    expect(computeLivabilityTotal(high, DEFAULT_LIVABILITY_WEIGHTS)).toBe(100);
  });

  it('自訂權重即時影響總分', () => {
    const items = [
      makeItem({ key: 'transit', points: 100, scored: true }),
      makeItem({ key: 'living', points: 0, scored: true }),
      makeItem({ key: 'medical', points: 0, scored: true }),
      makeItem({ key: 'park', points: 0, scored: true }),
      makeItem({ key: 'hazard', points: 0, scored: true }),
      makeItem({ key: 'nimby', points: 0, scored: true }),
    ];
    expect(computeLivabilityTotal(items, { transit: 60, living: 0, medical: 0, park: 0 })).toBe(100);
    expect(computeLivabilityTotal(items, { transit: 0, living: 60, medical: 0, park: 0 })).toBe(0);
  });
});

function sampleMeasurements(): LivabilityMeasurements {
  return {
    transit: { mrtNearestName: '捷運忠孝復興站', mrtDistanceM: 250, busNearestName: '仁愛敦化路口', busDistanceM: 80, busBonus: 10 },
    living: { storeCount500: 12, nearestName: '全家便利商店', nearestDistanceM: 60 },
    medical: { nearestName: '某診所', nearestKind: 'clinic', nearestDistanceM: 300, hospitalDistanceM: 1200, clinicDistanceM: 300 },
    park: { nearestName: '敦安公園', nearestDistanceM: 200, count800: 9 },
    hazard: { worstScenario: null, depthLevel: null, minDepthCm: null, deduction: 0, liquefactionScored: false },
    nimby: { nearestName: '中油加油站', nearestKind: '加油站', distanceM: 450, deduction: 3 },
  };
}

describe('buildLivabilityScore 組裝評分物件', () => {
  it('產出六個面向、契約形狀與總分', () => {
    const score = buildLivabilityScore(sampleMeasurements(), { transit: '2026-12-07' });
    expect(score.items).toHaveLength(6);
    expect(score.items.map((i) => i.key)).toEqual(['transit', 'living', 'medical', 'park', 'hazard', 'nimby']);
    const transit = score.items.find((i) => i.key === 'transit');
    expect(transit?.points).toBe(100); // 250m 滿分＋公車加分上限 100
    expect(transit?.nearest).toBe('捷運忠孝復興站');
    expect(transit?.updatedAt).toBe('2026-12-07');
    const nimby = score.items.find((i) => i.key === 'nimby');
    expect(nimby?.points).toBe(-3); // 450m → -3
    const hazard = score.items.find((i) => i.key === 'hazard');
    expect(hazard?.points).toBe(0);
    expect(hazard?.detail).toContain('土壤液化：無資料');
    expect(score.score).toBe(computeLivabilityTotal(score.items, score.weights));
    expect(score.score).toBeGreaterThan(0);
    expect(score.score).toBeLessThanOrEqual(100);
  });

  it('嫌惡分組：同時鄰近電塔與標準組設施時分開計算並套上限', () => {
    const m = sampleMeasurements();
    // 最近為電塔 80m（輕級距 −8），標準組最近 250m（−8）→ 合計 −16 以 −15 為上限
    m.nimby = {
      nearestName: '高壓電塔',
      nearestKind: '高壓電塔',
      distanceM: 80,
      standardDistanceM: 250,
      towerDistanceM: 80,
      deduction: 15,
    };
    const score = buildLivabilityScore(m, {});
    const nimby = score.items.find((i) => i.key === 'nimby');
    expect(nimby?.points).toBe(-15);
  });

  it('嫌惡分組：只有電塔在緩衝內時只扣輕級距', () => {
    const m = sampleMeasurements();
    m.nimby = {
      nearestName: '高壓電塔',
      nearestKind: '高壓電塔',
      distanceM: 200,
      standardDistanceM: 1200,
      towerDistanceM: 200,
      deduction: 4,
    };
    const score = buildLivabilityScore(m, {});
    const nimby = score.items.find((i) => i.key === 'nimby');
    expect(nimby?.points).toBe(-4); // 電塔 200m 輕級距 −4；標準組 1200m 不扣分
  });

  it('嫌惡分組：舊版量測（未分組）依最近類別回推 — 最近為電塔走輕級距、為加油站走標準級距', () => {
    const towerOnly = sampleMeasurements();
    towerOnly.nimby = { nearestName: '高壓電塔', nearestKind: '高壓電塔', distanceM: 200, deduction: 4 };
    expect(buildLivabilityScore(towerOnly, {}).items.find((i) => i.key === 'nimby')?.points).toBe(-4);
    const standardOnly = sampleMeasurements(); // 預設最近為加油站 450m
    expect(buildLivabilityScore(standardOnly, {}).items.find((i) => i.key === 'nimby')?.points).toBe(-3);
  });

  it('無醫療資料時醫療面向未計分且不拉低總分', () => {
    const m = sampleMeasurements();
    m.medical = { nearestName: null, nearestKind: null, nearestDistanceM: null, hospitalDistanceM: null, clinicDistanceM: null };
    const score = buildLivabilityScore(m, {});
    const medical = score.items.find((i) => i.key === 'medical');
    expect(medical?.scored).toBe(false);
    expect(medical?.points).toBeNull();
    const withoutMedical = buildLivabilityScore(sampleMeasurements(), {});
    expect(score.score).toBeGreaterThan(0);
    expect(Number.isFinite(score.score)).toBe(true);
    expect(withoutMedical.score).toBeGreaterThan(0);
  });
});

describe('一行原因（檢視面板文字重寫，2026-12-10 八題共識 Q1／Q4）', () => {
  it('加分面向：只陳述量測事實，不重述計分規則', () => {
    const m = sampleMeasurements();
    expect(buildFactorReason('transit', m)).toBe('最近捷運出入口「捷運忠孝復興站」約 250 公尺；公車站 80 公尺內，加 10 分');
    expect(buildFactorReason('living', m)).toBe('500 公尺內超商／超市／市場共 12 家');
    expect(buildFactorReason('medical', m)).toBe('最近診所「某診所」約 300 公尺');
    expect(buildFactorReason('park', m)).toBe('最近公園「敦安公園」約 200 公尺；800 公尺內共 9 處');
  });

  it('交通：無捷運城市以公車為主分，台鐵加分如實附註', () => {
    const m = sampleMeasurements();
    m.transit = {
      mrtNearestName: null,
      mrtDistanceM: null,
      busNearestName: '崇善東路口',
      busDistanceM: 120,
      busBonus: 0,
      busPrimary: true,
      railNearestName: '臺南車站',
      railDistanceM: 800,
    };
    expect(buildFactorReason('transit', m)).toBe('最近公車站約 120 公尺；台鐵站「臺南車站」 800 公尺內，加 5 分');
  });

  it('災害子項：有扣分各列一行；0 分合併成一句（決策 Q4 範例：液化扣分、其餘皆無影響）', () => {
    const hazard: LivabilityMeasurements['hazard'] = {
      worstScenario: null,
      depthLevel: null,
      minDepthCm: null,
      deduction: 4,
      floodScored: true,
      faultDistanceM: 1200,
      liquefactionLevel: 'medium',
      liquefactionScored: true,
      debrisFlowRisk: null,
      debrisFlowScored: true,
      sensitiveLandslide: false,
      sensitiveScored: true,
    };
    const lines = buildHazardSubLines(hazard);
    expect(lines.find((l) => l.id === 'liquefaction')).toEqual({
      id: 'liquefaction',
      label: '土壤液化',
      deduction: 4,
      reason: '中潛勢',
      noData: false,
    });
    expect(lines.find((l) => l.id === 'flood')?.reason).toBe('不在淹水模擬範圍內');
    expect(lines.find((l) => l.id === 'fault')?.reason).toBe('最近斷層線約 1.2 公里，超過 500 公尺');
    expect(buildHazardZeroReason(lines)).toBe('淹水、活動斷層、土石流、地質敏感區皆無影響');
    expect(buildHazardContributingReasons(hazard)).toBe('土壤液化：中潛勢');
  });

  it('災害子項：無資料如實標示、不補零；合併行註明無資料', () => {
    const hazard: LivabilityMeasurements['hazard'] = {
      worstScenario: '24h650',
      depthLevel: null,
      minDepthCm: null,
      deduction: 20,
      liquefactionScored: false,
    };
    const lines = buildHazardSubLines(hazard);
    expect(lines.find((l) => l.id === 'flood')?.deduction).toBe(20);
    expect(lines.find((l) => l.id === 'liquefaction')?.noData).toBe(true);
    expect(lines.find((l) => l.id === 'fault')?.noData).toBe(true);
    expect(buildHazardZeroReason(lines)).toBeNull();
  });

  it('災害共用上限：原始合計超過 20 時子項照列、總扣分封頂 20', () => {
    const hazard: LivabilityMeasurements['hazard'] = {
      worstScenario: '24h650',
      depthLevel: null,
      minDepthCm: 250,
      deduction: 20,
      faultDistanceM: 50,
      liquefactionLevel: 'high',
      liquefactionScored: true,
      debrisFlowRisk: 'high',
      debrisFlowScored: true,
      sensitiveLandslide: true,
      sensitiveScored: true,
    };
    const lines = buildHazardSubLines(hazard);
    const rawSum = lines.reduce((sum, l) => sum + l.deduction, 0);
    expect(rawSum).toBeGreaterThan(20);
    expect(lines.find((l) => l.id === 'flood')?.deduction).toBe(20);
    expect(lines.find((l) => l.id === 'fault')?.deduction).toBe(8);
  });

  it('嫌惡原因：單組報設施名、多組報各組距離、0 分報不扣分原因、寺廟預設不列入附註', () => {
    const m = sampleMeasurements();
    expect(buildNimbyReason(m.nimby, false)).toBe('最近加油站約 450 公尺');
    m.nimby = {
      nearestName: '高壓電塔',
      nearestKind: '高壓電塔',
      distanceM: 80,
      standardDistanceM: 250,
      towerDistanceM: 80,
      deduction: 15,
    };
    expect(buildNimbyReason(m.nimby, false)).toBe('標準組最近約 250 公尺、高壓電塔最近約 80 公尺');
    m.nimby = {
      nearestName: '測試宮',
      nearestKind: '寺廟／宮廟',
      distanceM: 80,
      standardDistanceM: null,
      towerDistanceM: null,
      templeDistanceM: 80,
      deduction: 0,
    };
    expect(buildNimbyReason(m.nimby, false)).toBe('最近寺廟／宮廟約 80 公尺，預設不列入計分');
    expect(buildNimbyReason(m.nimby, true)).toBe('最近寺廟／宮廟約 80 公尺');
    m.nimby = { nearestName: '測試機場', nearestKind: '機場', distanceM: 300, deduction: 0 };
    expect(buildNimbyReason(m.nimby, false)).toBe('最近機場約 300 公尺，僅呈現不扣分');
    // 舊版量測回推亦不得把機場算進標準組：總分層級嫌惡扣分須為 0（回歸）
    expect(buildLivabilityScore(m, {}).items.find((i) => i.key === 'nimby')?.points).toBe(0);
    m.nimby = { nearestName: null, nearestKind: null, distanceM: null, deduction: 0 };
    expect(buildNimbyReason(m.nimby, false)).toBeNull();
  });
});

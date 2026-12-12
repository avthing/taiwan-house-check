import { describe, expect, it } from 'vitest';
import { buildVerdictSummary, selectVerdictFactors } from '../src/verdictCardLogic';
import type { LivabilityItem, LivabilityWeights } from '../src/livabilityScore';

const WEIGHTS: LivabilityWeights = { transit: 30, living: 25, medical: 15, park: 10 };

function item(
  key: LivabilityItem['key'],
  label: string,
  points: number | null,
  scored = true,
): LivabilityItem {
  return { key, label, nearest: null, distanceM: null, points, scored, detail: null, updatedAt: null };
}

function fullItems(): LivabilityItem[] {
  return [
    item('transit', '交通', 100),
    item('living', '生活機能', 80),
    item('medical', '醫療', 60),
    item('park', '公園', 40),
    item('hazard', '自然災害', -20),
    item('nimby', '嫌惡設施', -8),
  ];
}

describe('selectVerdictFactors', () => {
  it('取加權貢獻絕對值最大的三項（交通 37.5、生活 25、災害 −20）', () => {
    const factors = selectVerdictFactors(fullItems(), WEIGHTS);
    expect(factors.map((f) => f.key)).toEqual(['transit', 'living', 'hazard']);
    expect(factors[0].kind).toBe('positive');
    expect(factors[0].contribution).toBeCloseTo(37.5, 5);
    expect(factors[1].contribution).toBeCloseTo(25, 5);
    expect(factors[2]).toMatchObject({ kind: 'deduction', contribution: -20 });
  });

  it('災害扣分夠大時入選（只有災害與嫌惡扣分、加分很低時）', () => {
    const items = [
      item('transit', '交通', 10),
      item('living', '生活機能', 20),
      item('medical', '醫療', 0),
      item('park', '公園', 0),
      item('hazard', '自然災害', -20),
      item('nimby', '嫌惡設施', -15),
    ];
    const factors = selectVerdictFactors(items, WEIGHTS);
    expect(factors.map((f) => f.key)).toEqual(['hazard', 'nimby', 'living']);
    expect(factors[0].contribution).toBe(-20);
    expect(factors[1].contribution).toBe(-15);
  });

  it('未計分面向不入選', () => {
    const items = fullItems();
    items[0] = item('transit', '交通', null, false);
    const factors = selectVerdictFactors(items, WEIGHTS);
    expect(factors.some((f) => f.key === 'transit')).toBe(false);
    // 未計分交通排除後權重重正規化：生活 80×25/50=40、災害 −20、醫療 60×15/50=18
    expect(factors.map((f) => f.key)).toEqual(['living', 'hazard', 'medical']);
  });

  it('扣 0 分的面向不佔名額', () => {
    const items = [
      item('transit', '交通', 90),
      item('living', '生活機能', 70),
      item('medical', '醫療', 50),
      item('park', '公園', 30),
      item('hazard', '自然災害', 0),
      item('nimby', '嫌惡設施', 0),
    ];
    const factors = selectVerdictFactors(items, WEIGHTS);
    expect(factors.map((f) => f.key)).toEqual(['transit', 'living', 'medical']);
    expect(factors.every((f) => f.kind === 'positive')).toBe(true);
  });

  it('全部 0 分時補位仍顯示三項（0 貢獻）', () => {
    const items = [
      item('transit', '交通', 0),
      item('living', '生活機能', 0),
      item('medical', '醫療', 0),
      item('park', '公園', 0),
      item('hazard', '自然災害', 0),
      item('nimby', '嫌惡設施', 0),
    ];
    const factors = selectVerdictFactors(items, WEIGHTS);
    expect(factors).toHaveLength(3);
    expect(factors.every((f) => f.contribution === 0)).toBe(true);
  });

  it('同值時扣分優先', () => {
    // 權重全 25：交通 80→20、災害 −20，絕對值同為 20，災害在前。
    const weights: LivabilityWeights = { transit: 25, living: 25, medical: 25, park: 25 };
    const items = [
      item('transit', '交通', 80),
      item('living', '生活機能', 0),
      item('medical', '醫療', 0),
      item('park', '公園', 0),
      item('hazard', '自然災害', -20),
      item('nimby', '嫌惡設施', 0),
    ];
    const factors = selectVerdictFactors(items, weights);
    expect(factors[0].key).toBe('hazard');
    expect(factors[1].key).toBe('transit');
  });
});

describe('buildVerdictSummary', () => {
  it('有加分又有扣分時兩句並列', () => {
    const factors = selectVerdictFactors(fullItems(), WEIGHTS);
    expect(buildVerdictSummary(factors)).toBe('交通最加分，自然災害扣最多');
  });

  it('無扣分時先講無明顯扣分', () => {
    const items = [
      item('transit', '交通', 90),
      item('living', '生活機能', 70),
      item('medical', '醫療', 50),
      item('park', '公園', 30),
      item('hazard', '自然災害', 0),
      item('nimby', '嫌惡設施', 0),
    ];
    expect(buildVerdictSummary(selectVerdictFactors(items, WEIGHTS))).toBe('無明顯扣分，交通最加分');
  });

  it('無因素時回傳 null', () => {
    expect(buildVerdictSummary([])).toBeNull();
  });
});

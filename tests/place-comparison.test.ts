import { describe, expect, it, vi } from 'vitest';
import { collectLocationMeasureInput, createLocationScorer } from '../src/locationScore';
import type { BuildingLivabilityScore } from '../src/livabilityScore';
import {
  addComparisonPlace, clearComparisonForCityChange, COMPARISON_CITY_NOTICE, EMPTY_COMPARISON,
  encodeComparisonCoordinates, omitComparisonFromUrl, removeComparisonPlace, swapComparisonPlaces,
} from '../src/placeComparison';
import type { ComparisonPlace } from '../src/placeComparison';
import { buildComparisonModel, scoreComparisonPlace } from '../src/placeComparisonScore';

const first: ComparisonPlace = { lng: 121.545, lat: 25.042, source: 'building' };
const second: ComparisonPlace = { lng: 121.55, lat: 25.041, source: 'locate' };
const third: ComparisonPlace = { lng: 121.56, lat: 25.04, source: 'point' };

const collection = await collectLocationMeasureInput([], async () => ({}));
const scorer = createLocationScorer(collection);

function score(total: number, points: (number | null)[]): BuildingLivabilityScore {
  const raw = scorer.scoreAt(first.lng, first.lat);
  return { ...raw, score: total, items: raw.items.map((item, index) => ({
    ...item, points: points[index], scored: points[index] !== null,
  })) };
}

describe('兩地點選取', () => {
  it('依序加入 A／B，拒絕第三點、重複點與其他縣市', () => {
    expect(addComparisonPlace(EMPTY_COMPARISON, { lng: 120.67, lat: 24.15 }, 'taipei')).toBe(EMPTY_COMPARISON);
    const withA = addComparisonPlace(EMPTY_COMPARISON, first, 'taipei');
    expect(withA).toEqual({ A: first, B: null });
    expect(addComparisonPlace(withA, { ...first, lng: first.lng + 0.00001 }, 'taipei')).toBe(withA);
    const full = addComparisonPlace(withA, second, 'taipei');
    expect(full).toEqual({ A: first, B: second });
    expect(addComparisonPlace(full, third, 'taipei')).toBe(full);
  });

  it('保留另一點、補空位、對調及清空提示', () => {
    const withB = removeComparisonPlace({ A: first, B: second }, 'A');
    expect(withB).toEqual({ A: null, B: second });
    const filled = addComparisonPlace(withB, third, 'taipei');
    expect(swapComparisonPlaces(filled)).toEqual({ A: second, B: third });
    expect(clearComparisonForCityChange(filled)).toEqual({
      comparisonPlaces: EMPTY_COMPARISON, comparisonOpen: false, comparisonNotice: COMPARISON_CITY_NOTICE,
    });
  });

  it('建立公開回饋時去除比較座標並保留其他地圖參數', () => {
    expect(omitComparisonFromUrl('https://example.com/map?v=1&cmpA=121.545,25.042&mode=expert&cmpB=121.55,25.041'))
      .toBe('https://example.com/map?v=1&mode=expert');
  });
});

describe('比較模型', () => {
  it('輸出規格的 3.2 分差距、六列順序、較高者以及差距最大的三列', () => {
    const model = buildComparisonModel({
      A: score(72.4, [80, 70, 55, 40, -5, 0]),
      B: score(69.2, [60, 68, 30, 38, -20, -2]),
    });
    expect(model.totalText).toBe('A 高 3.2 分');
    expect(model.total.higher).toBe('A');
    expect(model.factors.map(({ key }) => key)).toEqual(['transit', 'living', 'medical', 'park', 'hazard', 'nimby']);
    expect(model.factors.map(({ higher }) => higher)).toEqual(['A', 'A', 'A', 'A', 'A', 'A']);
    expect(model.topFactors.map(({ key }) => key)).toEqual(['medical', 'transit', 'hazard']);
  });

  it('平手與未評分均無較高者，同差依固定順序', () => {
    const model = buildComparisonModel({
      A: score(72.4, [80, null, 30, 40, -5, -4]),
      B: score(72.4, [80, 68, 20, 30, -15, -14]),
    });
    expect(model.totalText).toBe('兩者相同');
    expect(model.total.higher).toBeNull();
    expect(model.factors[0].higher).toBeNull();
    expect(model.factors[1]).toMatchObject({ values: { A: null, B: 68 }, higher: null });
    expect(model.topFactors.map(({ key }) => key)).toEqual(['medical', 'park', 'hazard']);
  });

  it('建物及自由點呼叫同一個位置評分器，使用相同權重並保留未計分', () => {
    const scoreAt = vi.fn(scorer.scoreAt);
    const options = { cityId: 'taipei', weights: { transit: 20, living: 20, medical: 30, park: 30 } };
    const building = scoreComparisonPlace(first, { ...scorer, scoreAt }, options);
    const point = scoreComparisonPlace({ ...first, source: 'point' }, { ...scorer, scoreAt }, options);
    expect(scoreAt.mock.calls).toEqual(Array(2).fill([first.lng, first.lat, options.weights]));
    expect(building.score).toEqual(point.score);
    expect(point.score.items.find((item) => item.key === 'hazard')).toMatchObject({ scored: false, points: null });
  });
});

it('加入當下的座標和網址重整後完全相同，分數才不會變', () => {
  const clicked = { lng: 121.543512345678, lat: 25.042087654321 };
  const held = addComparisonPlace(EMPTY_COMPARISON, clicked, 'taipei').A!;
  const [lng, lat] = encodeComparisonCoordinates(held).split(',').map(Number);
  expect({ lng, lat }).toEqual({ lng: held.lng, lat: held.lat });
  expect(Math.abs(held.lat - clicked.lat)).toBeLessThan(0.000001);
});

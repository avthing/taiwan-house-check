import { formatDistanceShort, resolveScoreView } from './livabilityScore';
import type { BuildingLivabilityScore, LivabilityFactorKey } from './livabilityScore';
import { markUnavailableFactors } from './locationScore';
import type { LocationScorer } from './locationScore';
import { COMPARISON_SLOTS } from './placeComparison';
import type { ComparisonPlace, ComparisonSlot } from './placeComparison';

const FACTORS = [
  ['transit', '交通'],
  ['living', '生活'],
  ['medical', '醫療'],
  ['park', '公園'],
  ['hazard', '災害'],
  ['nimby', '嫌惡'],
] as const satisfies ReadonlyArray<readonly [LivabilityFactorKey, string]>;

type ComparisonRow = {
  key: 'total' | LivabilityFactorKey;
  label: string;
  values: Record<ComparisonSlot, number | null>;
  details: Record<ComparisonSlot, string | null>;
  difference: number | null;
  higher: ComparisonSlot | null;
};

export function buildComparisonModel(
  scores: Record<ComparisonSlot, BuildingLivabilityScore | null>,
) {
  function makeRow(key: ComparisonRow['key'], label: string): ComparisonRow {
    const values: ComparisonRow['values'] = { A: null, B: null };
    const details: ComparisonRow['details'] = { A: null, B: null };
    for (const slot of COMPARISON_SLOTS) {
      const score = scores[slot];
      if (key === 'total') {
        values[slot] = score?.score ?? null;
      } else {
        const item = score?.items.find((item) => item.key === key);
        if (!item) continue;
        if (item.scored) values[slot] = item.points;
        const distance = formatDistanceShort(item.distanceM);
        if (distance) details[slot] = [item.nearest, distance].filter(Boolean).join(' ');
        if (key === 'hazard' && item.scored) {
          const faultDistance = formatDistanceShort(score?.measurements.hazard.faultDistanceM ?? null);
          if (faultDistance) details[slot] = `離斷層 ${faultDistance}`;
        }
      }
      if (values[slot] !== null) values[slot] = Number(values[slot].toFixed(1));
    }
    const { A, B } = values;
    const difference = A === null || B === null ? null : Number(Math.abs(A - B).toFixed(1));
    const higher = A === null || B === null || A === B ? null : A > B ? 'A' : 'B';
    return { key, label, values, details, difference, higher };
  }

  const total = makeRow('total', '總分');
  const factors = FACTORS.map(([key, label]) => makeRow(key, label));
  const totalText = total.difference === null ? null
    : total.higher ? `${total.higher} 高 ${total.difference.toFixed(1)} 分` : '兩者相同';
  const topFactors = factors
    .filter((row) => row.difference !== null)
    .sort((a, b) => (b.difference ?? 0) - (a.difference ?? 0))
    .slice(0, 3);
  return { total, totalText, factors, topFactors };
}

export function scoreComparisonPlace(
  place: ComparisonPlace,
  scorer: LocationScorer,
  options: Parameters<typeof resolveScoreView>[1],
) {
  const raw = scorer.scoreAt(place.lng, place.lat, options.weights);
  const view = resolveScoreView(raw, options);
  const score = markUnavailableFactors(view.primary, scorer);
  const detail = place.buildingScore ? resolveScoreView(place.buildingScore, options).primary : null;
  return {
    score,
    differsFromDetail: detail !== null && score.score.toFixed(1) !== detail.score.toFixed(1),
  };
}

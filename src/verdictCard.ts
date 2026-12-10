import { computeLivabilityBreakdown } from './livabilityScore';
import type { LivabilityFactorKey, LivabilityItem, LivabilityWeights } from './livabilityScore';

/**
 * 結論卡動態三項（雙模式第二批，2026-12-10 六題共識 Q3）。
 *
 * 取法：以 computeLivabilityBreakdown 算出的「對總分貢獻」排序——
 * 加分面向取加權貢獻（已含權重正規化），扣分面向取扣分絕對值；
 * 取絕對值最大的三項。災害扣分夠大時自然入選（例如淹水＋斷層合計 −20），
 * 未計分面向不入選；扣 0 分的面向不佔名額，除非前三名湊不滿三項才補位。
 */

export type VerdictFactorKind = 'positive' | 'deduction';

export type VerdictFactor = {
  key: LivabilityFactorKey;
  label: string;
  kind: VerdictFactorKind;
  /** 對總分的貢獻（加分為正、扣分為負，一位小數）。 */
  contribution: number;
  /** 該面向的說明文字（來自 LivabilityItem.detail，卡片上不展開、僅備用）。 */
  detail: string | null;
};

function byImpact(a: VerdictFactor, b: VerdictFactor): number {
  const byAbs = Math.abs(b.contribution) - Math.abs(a.contribution);
  if (byAbs !== 0) return byAbs;
  // 同值時扣分優先（風險先提醒），再按 key 字母序求穩定。
  if (a.kind !== b.kind) return a.kind === 'deduction' ? -1 : 1;
  return a.key.localeCompare(b.key);
}

/** 從逐項評分取動態三項（預設 3 項；候選不足時有多少取多少，0 貢獻面向補位）。 */
export function selectVerdictFactors(
  items: readonly LivabilityItem[],
  weights: LivabilityWeights,
  count = 3,
): VerdictFactor[] {
  const breakdown = computeLivabilityBreakdown(items, weights);
  const picked: VerdictFactor[] = [];
  for (const { item, weightedContribution } of breakdown.positive) {
    if (!item.scored || weightedContribution === null || weightedContribution === 0) continue;
    picked.push({
      key: item.key,
      label: item.label,
      kind: 'positive',
      contribution: weightedContribution,
      detail: item.detail,
    });
  }
  for (const { item, deduction } of breakdown.deductions) {
    if (!item.scored || deduction === null || deduction <= 0) continue;
    picked.push({
      key: item.key,
      label: item.label,
      kind: 'deduction',
      contribution: -deduction,
      detail: item.detail,
    });
  }
  picked.sort(byImpact);
  const top = picked.slice(0, count);
  if (top.length < count) {
    // 補位：0 貢獻的已計分面向（全部 0 分時卡片仍有內容可看）。
    const rest: VerdictFactor[] = [];
    for (const { item, weightedContribution } of breakdown.positive) {
      if (!item.scored || weightedContribution === null || weightedContribution !== 0) continue;
      if (top.some((f) => f.key === item.key)) continue;
      rest.push({ key: item.key, label: item.label, kind: 'positive', contribution: 0, detail: item.detail });
    }
    for (const { item, deduction } of breakdown.deductions) {
      if (!item.scored || deduction === null || deduction !== 0) continue;
      if (top.some((f) => f.key === item.key)) continue;
      rest.push({ key: item.key, label: item.label, kind: 'deduction', contribution: 0, detail: item.detail });
    }
    rest.sort((a, b) => a.key.localeCompare(b.key));
    top.push(...rest.slice(0, count - top.length));
  }
  return top;
}

/**
 * 結論卡一句話摘要（只陳述資料，不做買賣判斷）：
 * 有加分又有扣分時「交通最加分，自然災害扣最多」；只有加分時「無明顯扣分，交通最加分」；
 * 只有扣分時「自然災害扣最多」；無任何因素時回傳 null。
 */
export function buildVerdictSummary(factors: readonly VerdictFactor[]): string | null {
  if (factors.length === 0) return null;
  const best = factors.filter((f) => f.kind === 'positive' && f.contribution > 0).sort(byImpact)[0];
  const worst = factors.filter((f) => f.kind === 'deduction' && f.contribution < 0).sort(byImpact)[0];
  const parts: string[] = [];
  if (best) parts.push(`${best.label}最加分`);
  if (worst) parts.push(`${worst.label}扣最多`);
  if (parts.length === 0) return null;
  return best && !worst ? `無明顯扣分，${parts[0]}` : parts.join('，');
}

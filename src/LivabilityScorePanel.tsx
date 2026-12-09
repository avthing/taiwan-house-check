import { useMemo, useState } from 'react';
import {
  LIVABILITY_LOW_SCORE_EXPLANATIONS,
  LIVABILITY_SCORING_RULES,
  applyTempleNimbyPreference,
  computeLivabilityBreakdown,
} from './livabilityScore';
import type {
  BuildingLivabilityScore,
  LivabilityFactorKey,
  LivabilityItem,
  LivabilityWeights,
} from './livabilityScore';

const WEIGHT_FIELDS: readonly { key: keyof LivabilityWeights; label: string }[] = [
  { key: 'transit', label: '交通' },
  { key: 'living', label: '生活機能' },
  { key: 'medical', label: '醫療' },
  { key: 'park', label: '公園' },
];

function formatDistance(distanceM: number | null): string {
  if (distanceM === null || !Number.isFinite(distanceM)) return '—';
  if (distanceM < 1000) return `${Math.round(distanceM)} 公尺`;
  return `${(distanceM / 1000).toFixed(2)} 公里`;
}

function formatScoreNum(value: number): string {
  return String(Math.round(value * 10) / 10);
}

function formatPositivePoints(points: number | null, scored: boolean): string {
  if (!scored || points === null) return '未計分';
  return `${formatScoreNum(points)} 分`;
}

function formatDeductionPoints(deduction: number | null, scored: boolean): string {
  if (!scored || deduction === null) return '未計分';
  if (deduction > 0) return `扣 ${formatScoreNum(deduction)} 分`;
  return '扣 0 分（無扣分）';
}

/**
 * 建物環境參考分數面板（livability-categories-score 任務 3.3）。
 * 顯示總分、得分細項與扣分細項，可展開看最近設施、距離與計分說明；
 * 權重可由使用者調整（僅加分四面向），調整後以共用公式即時重算總分與各面向加權貢獻。
 * 分數一律標示「參考分數」，文案不涉及房價預測或適居結論。
 */
export function LivabilityScorePanel({
  score: rawScore,
  includeTempleNimby = false,
}: {
  score: BuildingLivabilityScore;
  /** 使用者設定：寺廟／宮廟列入嫌惡計分時，以同一組量測重組分數顯示（預設不列入）。 */
  includeTempleNimby?: boolean;
}) {
  const score = useMemo(
    () => applyTempleNimbyPreference(rawScore, includeTempleNimby),
    [rawScore, includeTempleNimby],
  );
  const [weights, setWeights] = useState<LivabilityWeights>({ ...score.weights });
  const [expandedKey, setExpandedKey] = useState<LivabilityFactorKey | null>(null);

  const breakdown = useMemo(() => computeLivabilityBreakdown(score.items, weights), [score.items, weights]);
  const total = breakdown.total;
  const weightsChanged = WEIGHT_FIELDS.some((f) => weights[f.key] !== score.weights[f.key]);

  const updatedDates = useMemo(() => {
    const dates = new Map<string, string>();
    for (const item of score.items) {
      if (item.updatedAt) dates.set(item.key, item.updatedAt);
    }
    return [...dates.entries()];
  }, [score.items]);

  function handleWeightChange(key: keyof LivabilityWeights, value: number) {
    setWeights((prev) => ({ ...prev, [key]: value }));
  }

  function renderItemDetail(item: LivabilityItem) {
    return (
      <div className="livability-item-detail">
        {item.scored ? (
          <>
            <p>
              最近設施：{item.nearest ?? '—'}
              {item.distanceM !== null ? `（距離 ${formatDistance(item.distanceM)}）` : ''}
            </p>
            {item.detail && <p>{item.detail}</p>}
            {item.key === 'hazard' && (
              <p>土壤液化為圖磚資料，無法逐棟計算，未納入計分。</p>
            )}
          </>
        ) : (
          <p>此面向缺少可用資料，未計分，也不列入總分計算。</p>
        )}
        {item.updatedAt && <p className="livability-item-date">資料更新日期：{item.updatedAt}</p>}
      </div>
    );
  }

  return (
    <section className="livability-panel" aria-label="環境參考分數">
      <header className="livability-header">
        <div className="livability-title-wrap">
          <h3 className="livability-title">環境參考分數</h3>
          <span className="livability-badge">參考分數</span>
        </div>
        <strong className="livability-total" data-testid="livability-total">{total}</strong>
      </header>
      <p className="livability-summary" data-testid="livability-summary">
        加權得分 <strong>{formatScoreNum(breakdown.baseScore)}</strong>
        {' − '}
        總扣分 <strong className={breakdown.totalDeduction > 0 ? 'is-deduction' : ''}>{formatScoreNum(breakdown.totalDeduction)}</strong>
        {' ＝ '}
        總分 <strong>{total}</strong>
      </p>
      <p className="livability-note">
        依建物周邊設施距離與淹水模擬範圍計算，僅供環境概覽參考，不是房價預測，也不是適居與否的結論。
        公式：交通、生活機能、醫療、公園四面向加權平均（未計分面向不列入），再扣自然災害與嫌惡設施扣分，總分介於 0–100。
      </p>
      <details className="scoring-guide-details is-in-panel">
        <summary className="scoring-guide-summary">
          查看給分標準（為何附近有超商分數仍偏低？）
        </summary>
        <div className="scoring-guide-body">
          <ul className="scoring-guide-list">
            {LIVABILITY_SCORING_RULES.map((entry) => (
              <li key={entry.label}>
                <strong>{entry.label}：</strong>{entry.rule}
              </li>
            ))}
          </ul>
          <div className="scoring-guide-faq-title">為何附近明明有超商，分數卻偏低？</div>
          <ul className="scoring-guide-list">
            {LIVABILITY_LOW_SCORE_EXPLANATIONS.map((text) => (
              <li key={text}>{text}</li>
            ))}
          </ul>
        </div>
      </details>

      <div className="livability-weights" aria-label="權重調整">
        <span className="livability-weights-label">
          權重調整{weightsChanged ? '（已自訂）' : '（預設）'}
        </span>
        {WEIGHT_FIELDS.map((field) => (
          <label key={field.key} className="livability-weight-row">
            <span className="livability-weight-name">{field.label}</span>
            <input
              type="range"
              min={0}
              max={60}
              step={5}
              value={weights[field.key]}
              aria-label={`${field.label}權重`}
              onChange={(ev) => handleWeightChange(field.key, Number(ev.target.value))}
            />
            <span className="livability-weight-value">{weights[field.key]}%</span>
          </label>
        ))}
        {weightsChanged && (
          <button type="button" className="livability-weight-reset" onClick={() => setWeights({ ...score.weights })}>
            回復預設權重
          </button>
        )}
      </div>

      <div className="livability-group" aria-label="得分項目">
        <p className="livability-group-title">
          得分細項（加權小計 {formatScoreNum(breakdown.baseScore)} 分）
        </p>
        <ul className="livability-items">
          {breakdown.positive.map(({ item, normalizedWeightPct, weightedContribution }) => {
            const expanded = expandedKey === item.key;
            return (
              <li key={item.key} className="livability-item">
                <button
                  type="button"
                  className="livability-item-head"
                  aria-expanded={expanded}
                  onClick={() => setExpandedKey(expanded ? null : item.key)}
                >
                  <span className="livability-item-label">{item.label}</span>
                  {item.scored && weightedContribution !== null && (
                    <span className="livability-item-contrib">
                      權重 {formatScoreNum(normalizedWeightPct)}% → +{formatScoreNum(weightedContribution)}
                    </span>
                  )}
                  <span className={`livability-item-points${item.scored ? ' is-positive' : ' is-unscored'}`}>
                    {formatPositivePoints(item.points, item.scored)}
                  </span>
                  <span className="livability-item-toggle" aria-hidden="true">{expanded ? '收合' : '展開'}</span>
                </button>
                {expanded && renderItemDetail(item)}
              </li>
            );
          })}
        </ul>
      </div>

      <div className="livability-group" aria-label="扣分項目">
        <p className="livability-group-title is-deduction">
          扣分細項（合計扣 {formatScoreNum(breakdown.totalDeduction)} 分）
        </p>
        <ul className="livability-items">
          {breakdown.deductions.map(({ item, deduction }) => {
            const expanded = expandedKey === item.key;
            const hasDed = item.scored && deduction !== null && deduction > 0;
            return (
              <li key={item.key} className="livability-item">
                <button
                  type="button"
                  className="livability-item-head"
                  aria-expanded={expanded}
                  onClick={() => setExpandedKey(expanded ? null : item.key)}
                >
                  <span className="livability-item-label">{item.label}</span>
                  <span
                    className={`livability-item-points${!item.scored ? ' is-unscored' : hasDed ? ' is-deduction' : ' is-zero-deduction'}`}
                  >
                    {formatDeductionPoints(deduction, item.scored)}
                  </span>
                  <span className="livability-item-toggle" aria-hidden="true">{expanded ? '收合' : '展開'}</span>
                </button>
                {expanded && renderItemDetail(item)}
              </li>
            );
          })}
        </ul>
      </div>

      {updatedDates.length > 0 && (
        <p className="livability-footer">
          資料更新日期：{updatedDates.map(([key, date]) => `${score.items.find((i) => i.key === key)?.label ?? key} ${date}`).join('、')}
        </p>
      )}
    </section>
  );
}

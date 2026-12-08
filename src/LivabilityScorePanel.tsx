import { useMemo, useState } from 'react';
import {
  computeLivabilityTotal,
} from './livabilityScore';
import type {
  BuildingLivabilityScore,
  LivabilityFactorKey,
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

function formatPoints(points: number | null, scored: boolean): string {
  if (!scored || points === null) return '未計分';
  if (points < 0) return `扣 ${Math.abs(points)} 分`;
  return `${Math.round(points * 10) / 10} 分`;
}

/**
 * 建物環境參考分數面板（livability-categories-score 任務 3.3）。
 * 顯示總分與各面向分數，可展開看最近設施、距離與計分說明；
 * 權重可由使用者調整（僅加分四面向），調整後以共用公式即時重算總分。
 * 分數一律標示「參考分數」，文案不涉及房價預測或適居結論。
 */
export function LivabilityScorePanel({ score }: { score: BuildingLivabilityScore }) {
  const [weights, setWeights] = useState<LivabilityWeights>({ ...score.weights });
  const [expandedKey, setExpandedKey] = useState<LivabilityFactorKey | null>(null);

  const total = useMemo(() => computeLivabilityTotal(score.items, weights), [score.items, weights]);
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

  return (
    <section className="livability-panel" aria-label="環境參考分數">
      <header className="livability-header">
        <div className="livability-title-wrap">
          <h3 className="livability-title">環境參考分數</h3>
          <span className="livability-badge">參考分數</span>
        </div>
        <strong className="livability-total" data-testid="livability-total">{total}</strong>
      </header>
      <p className="livability-note">
        依建物周邊設施距離與淹水模擬範圍計算，僅供環境概覽參考，不是房價預測，也不是適居與否的結論。
        公式：交通、生活機能、醫療、公園四面向加權平均（未計分面向不列入），再扣自然災害與嫌惡設施扣分，總分介於 0–100。
      </p>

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

      <ul className="livability-items">
        {score.items.map((item) => {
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
                <span className={`livability-item-points${item.scored ? '' : ' is-unscored'}`}>
                  {formatPoints(item.points, item.scored)}
                </span>
                <span className="livability-item-toggle" aria-hidden="true">{expanded ? '收合' : '展開'}</span>
              </button>
              {expanded && (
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
              )}
            </li>
          );
        })}
      </ul>

      {updatedDates.length > 0 && (
        <p className="livability-footer">
          資料更新日期：{updatedDates.map(([key, date]) => `${score.items.find((i) => i.key === key)?.label ?? key} ${date}`).join('、')}
        </p>
      )}
    </section>
  );
}

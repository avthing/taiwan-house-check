import { useMemo, useState } from 'react';
import styles from './LivabilityScorePanel.module.css';
import { ScoreNumber } from './motion/ScoreNumber';
import {
  HAZARD_MAX_DEDUCTION,
  buildFactorReason,
  buildHazardSubLines,
  buildHazardZeroReason,
  buildNimbyReason,
  computeLivabilityBreakdown,
  hazardDeductionParts,
  nimbyGroupDistances,
  resolveScoreView,
} from './livabilityScore';
import type {
  BuildingLivabilityScore,
  LivabilityFactorKey,
  LivabilityItem,
  LivabilityWeights,
} from './livabilityScore';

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
  return '扣 0 分';
}

/**
 * 建物環境參考分數面板（livability-categories-score 任務 3.3；2026-12-10 檢視面板文字重寫）。
 * 每個因素一行說完（分數＋一句話原因），方法論說明與權重滑桿已移出面板：
 * 給分標準與常見疑問集中在設定頁「評分方式」，權重滑桿在設定頁「評分偏好」。
 * 點「展開」只顯示原始數據（最近設施距離、家數、加權貢獻、資料日期），不顯示方法論文字。
 * 分數一律標示「參考分數」，文案不涉及房價預測或適居結論。
 */
export function LivabilityScorePanel({
  score: rawScore,
  includeTempleNimby = false,
  weights: weightsProp,
  cityId,
  showNationalScore = false,
}: {
  score: BuildingLivabilityScore;
  /** 使用者設定：寺廟／宮廟列入嫌惡計分時，以同一組量測重組分數顯示（預設不列入）。 */
  includeTempleNimby?: boolean;
  /** 四面向權重（設定頁偏好；未傳時用建物預設權重）。 */
  weights?: LivabilityWeights;
  /** 所屬城市 id（縣市分數門檻解析；未傳或基隆時顯示全國分數並標明口徑）。 */
  cityId?: string | null;
  /** 設定開關：同時顯示全國分數（預設關閉，只顯示縣市分數）。 */
  showNationalScore?: boolean;
}) {
  const weights = weightsProp ?? rawScore.weights;
  // 雙分數：預設主顯示縣市分數；基隆／舊資料包 fallback 全國分數並標示。
  const view = useMemo(
    () => resolveScoreView(rawScore, { cityId, includeTemple: includeTempleNimby, weights }),
    [rawScore, cityId, includeTempleNimby, weights],
  );
  const score = view.primary;
  const [expandedKey, setExpandedKey] = useState<LivabilityFactorKey | null>(null);

  const breakdown = useMemo(() => computeLivabilityBreakdown(score.items, weights), [score.items, weights]);
  const total = breakdown.total;

  const updatedDates = useMemo(() => {
    const dates = new Map<string, string>();
    for (const item of score.items) {
      if (item.updatedAt) dates.set(item.key, item.updatedAt);
    }
    return [...dates.entries()];
  }, [score.items]);

  // 自然災害五子項：有扣分各列一行、0 分合併成一句、無資料如實標示（見 livabilityScore.ts）。
  const hazardItem = breakdown.deductions.find((d) => d.item.key === 'hazard');
  const hazardParts = hazardDeductionParts(score.measurements.hazard);
  const hazardRawSum = hazardParts.flood + hazardParts.fault + hazardParts.liquefaction
    + hazardParts.debrisFlow + hazardParts.sensitive;
  const hazardLines = buildHazardSubLines(score.measurements.hazard);
  const hazardContributing = hazardItem?.item.scored
    ? hazardLines.filter((line) => !line.noData && line.deduction > 0)
    : [];
  const hazardZeroReason = hazardItem?.item.scored ? buildHazardZeroReason(hazardLines) : null;
  const hazardNoDataLabels = hazardItem?.item.scored
    ? hazardLines.filter((line) => line.noData).map((line) => line.label)
    : [];
  const hazardMergedRow = hazardItem?.item.scored
    ? hazardContributing.length > 0
      ? hazardZeroReason !== null
        ? { label: '其他災害', pointsText: '0 分', reason: hazardZeroReason }
        : hazardNoDataLabels.length > 0
          ? { label: '其他災害', pointsText: '未計分', reason: `${hazardNoDataLabels.join('、')}無資料` }
          : null
      : hazardZeroReason !== null
        ? { label: '自然災害', pointsText: '0 分', reason: hazardZeroReason }
        : hazardNoDataLabels.length > 0
          ? { label: '自然災害', pointsText: '未計分', reason: `${hazardNoDataLabels.join('、')}無資料` }
          : null
    : null;

  const nimbyDeduction = breakdown.deductions.find((d) => d.item.key === 'nimby');
  const nimbyReason = nimbyDeduction
    ? buildNimbyReason(score.measurements.nimby, includeTempleNimby)
    : null;

  function renderItemDetail(
    item: LivabilityItem,
    normalizedWeightPct: number,
    weightedContribution: number | null,
  ) {
    return (
      <div className={styles.livabilityItemDetail}>
        {item.scored ? (
          <>
            <p>
              最近設施：{item.nearest ?? '—'}
              {item.distanceM !== null ? `（距離 ${formatDistance(item.distanceM)}）` : ''}
            </p>
            {weightedContribution !== null && (
              <p>權重 {formatScoreNum(normalizedWeightPct)}% → 加權貢獻 +{formatScoreNum(weightedContribution)}</p>
            )}
          </>
        ) : (
          <p>此面向缺少可用資料，未計分，也不列入總分計算。</p>
        )}
        {item.updatedAt && <p className={styles.livabilityItemDate}>資料更新日期：{item.updatedAt}</p>}
      </div>
    );
  }

  function renderNimbyDetail(item: LivabilityItem) {
    const groups = nimbyGroupDistances(score.measurements.nimby);
    const groupLines: string[] = [];
    if (groups.standardDistanceM !== null) groupLines.push(`標準組最近約 ${formatDistance(groups.standardDistanceM)}`);
    if (groups.towerDistanceM !== null) groupLines.push(`高壓電塔最近約 ${formatDistance(groups.towerDistanceM)}`);
    if (groups.templeDistanceM !== null) {
      groupLines.push(`寺廟／宮廟最近約 ${formatDistance(groups.templeDistanceM)}${includeTempleNimby ? '（已列入計分）' : '（預設不列入計分）'}`);
    }
    return (
      <div className={styles.livabilityItemDetail}>
        {item.scored ? (
          <>
            <p>
              最近設施：{item.nearest ?? '—'}
              {item.distanceM !== null ? `（距離 ${formatDistance(item.distanceM)}）` : ''}
            </p>
            {groupLines.length > 0 && <p>{groupLines.join('；')}</p>}
          </>
        ) : (
          <p>此面向缺少可用資料，未計分，也不列入總分計算。</p>
        )}
        {item.updatedAt && <p className={styles.livabilityItemDate}>資料更新日期：{item.updatedAt}</p>}
      </div>
    );
  }

  return (
    <section className={styles.livabilityPanel} aria-label="環境參考分數">
      <header className={styles.livabilityHeader}>
        <div className={styles.livabilityTitleWrap}>
          <h3 className={styles.livabilityTitle}>環境參考分數</h3>
          <span className={styles.livabilityBadge}>參考分數</span>
        </div>
        <ScoreNumber className={styles.livabilityTotal} data-testid="livability-total" value={total} selection={rawScore} />
      </header>
      <p className={styles.livabilityNote} data-testid="livability-score-kind">
        {view.primaryKind === 'local'
          ? <>縣市分數（該市內相對位置）{showNationalScore && <> · 全國分數 <strong>{view.nationalTotal}</strong>（跨市可比）</>}</>
          : view.fallbackReason === 'bundle-outdated'
            ? '全國分數（資料包更新後顯示縣市分數）'
            : '全國分數（此城市無縣市分數）'}
      </p>
      <p className={styles.livabilitySummary} data-testid="livability-summary">
        加權得分 <strong>{formatScoreNum(breakdown.baseScore)}</strong>
        {' − '}
        總扣分 <strong className={breakdown.totalDeduction > 0 ? styles.isDeduction : ''}>{formatScoreNum(breakdown.totalDeduction)}</strong>
        {' ＝ '}
        總分 <strong>{total}</strong>
      </p>
      <p className={styles.livabilityNote}>僅供環境參考，不含價格資訊。</p>

      <div className={styles.livabilityGroup} aria-label="得分項目">
        <p className={styles.livabilityGroupTitle}>
          得分細項（加權小計 {formatScoreNum(breakdown.baseScore)} 分）
        </p>
        <ul className={styles.livabilityItems}>
          {breakdown.positive.map(({ item, normalizedWeightPct, weightedContribution }) => {
            const expanded = expandedKey === item.key;
            const reason = buildFactorReason(item.key, score.measurements);
            return (
              <li key={item.key} className={styles.livabilityItem}>
                <button
                  type="button"
                  className={styles.livabilityItemHead}
                  aria-expanded={expanded}
                  onClick={() => setExpandedKey(expanded ? null : item.key)}
                >
                  <span className={styles.livabilityItemLabel}>{item.label}</span>
                  <span className={`${styles.livabilityItemPoints}${item.scored ? ` ${styles.isPositive}` : ` ${styles.isUnscored}`}`}>
                    {formatPositivePoints(item.points, item.scored)}
                  </span>
                  <span className={styles.livabilityItemToggle} aria-hidden="true">{expanded ? '收合' : '展開'}</span>
                  {reason && <span className={styles.livabilityItemReason}>{reason}</span>}
                </button>
                {expanded && renderItemDetail(item, normalizedWeightPct, weightedContribution)}
              </li>
            );
          })}
        </ul>
      </div>

      <div className={styles.livabilityGroup} aria-label="扣分項目">
        <p className={`${styles.livabilityGroupTitle} ${styles.isDeduction}`}>
          扣分細項（合計扣 {formatScoreNum(breakdown.totalDeduction)} 分）
          {hazardRawSum > HAZARD_MAX_DEDUCTION
            ? `（災害原始合計 ${hazardRawSum} 分，已達上限 20 分）`
            : ''}
        </p>
        <ul className={styles.livabilityItems}>
          {hazardItem && !hazardItem.item.scored && (
            <li className={styles.livabilityItem}>
              <div className={styles.livabilityItemLine}>
                <span className={styles.livabilityItemLabel}>自然災害</span>
                <span className={`${styles.livabilityItemPoints} ${styles.isUnscored}`}>未計分</span>
              </div>
            </li>
          )}
          {hazardContributing.map((line) => (
            <li key={line.id} className={styles.livabilityItem}>
              <div className={styles.livabilityItemLine}>
                <span className={styles.livabilityItemLabel}>{line.label}</span>
                <span className={`${styles.livabilityItemPoints} ${styles.isDeduction}`}>
                  扣 {formatScoreNum(line.deduction)} 分
                </span>
                <span className={styles.livabilityItemReason}>{line.reason}</span>
              </div>
            </li>
          ))}
          {hazardMergedRow && (
            <li className={styles.livabilityItem}>
              <div className={styles.livabilityItemLine}>
                <span className={styles.livabilityItemLabel}>{hazardMergedRow.label}</span>
                <span className={`${styles.livabilityItemPoints} ${styles.isZeroDeduction}`}>
                  {hazardMergedRow.pointsText}
                </span>
                <span className={styles.livabilityItemReason}>{hazardMergedRow.reason}</span>
              </div>
            </li>
          )}
          {nimbyDeduction && (
            <li key={nimbyDeduction.item.key} className={styles.livabilityItem}>
              <button
                type="button"
                className={styles.livabilityItemHead}
                aria-expanded={expandedKey === 'nimby'}
                onClick={() => setExpandedKey(expandedKey === 'nimby' ? null : 'nimby')}
              >
                <span className={styles.livabilityItemLabel}>{nimbyDeduction.item.label}</span>
                <span
                  className={`${styles.livabilityItemPoints}${!nimbyDeduction.item.scored ? ` ${styles.isUnscored}` : nimbyDeduction.deduction !== null && nimbyDeduction.deduction > 0 ? ` ${styles.isDeduction}` : ` ${styles.isZeroDeduction}`}`}
                >
                  {formatDeductionPoints(nimbyDeduction.deduction, nimbyDeduction.item.scored)}
                </span>
                <span className={styles.livabilityItemToggle} aria-hidden="true">{expandedKey === 'nimby' ? '收合' : '展開'}</span>
                {nimbyReason && <span className={styles.livabilityItemReason}>{nimbyReason}</span>}
              </button>
              {expandedKey === 'nimby' && renderNimbyDetail(nimbyDeduction.item)}
            </li>
          )}
        </ul>
      </div>

      {updatedDates.length > 0 && (
        <p className={styles.livabilityFooter}>
          資料更新日期：{updatedDates.map(([key, date]) => `${score.items.find((i) => i.key === key)?.label ?? key} ${date}`).join('、')}
        </p>
      )}
    </section>
  );
}

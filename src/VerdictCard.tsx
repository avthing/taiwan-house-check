import { useMemo, useState } from 'react';
import type { ReactNode } from 'react';
import { escapePriority, useEscapeLayer } from './escapeLayers';
import styles from './VerdictCard.module.css';
import poiStyles from './PoiRadiusChart.module.css';
import { ScoreNumber } from './motion/ScoreNumber';
import { usePanelEntrance } from './motion/usePanelEntrance';
import {
  buildFactorReason,
  buildHazardContributingReasons,
  buildNimbyReason,
  computeLivabilityBreakdown,
  resolveScoreView,
} from './livabilityScore';
import type { BuildingLivabilityScore, LivabilityFactorKey, LivabilityWeights } from './livabilityScore';
import { buildVerdictSummary, selectVerdictFactors } from './verdictCardLogic';
import type { VerdictFactor } from './verdictCardLogic';
import type { BuildingPointProperties } from './buildingPointsTypes';

/**
 * 結論卡（雙模式第二批，2026-12-10 六題共識 Q2／Q3／Q4）：
 * 新手模式點房子先看到的結論——大數字總分、動態三項（加減分最大者）、
 * 每項一條橫條、線性圖示代替文字；完整成交明細與分數面板收在
 * 「查看完整明細」裡，資料一樣不少。
 * 圖示為 1.5px 線性 SVG（A 方向測繪圖紙風），不用 emoji。
 */

function VerdictIcon({ factorKey }: { factorKey: LivabilityFactorKey }) {
  const common = {
    width: 16,
    height: 16,
    viewBox: '0 0 24 24',
    fill: 'none',
    stroke: 'currentColor',
    strokeWidth: 1.5,
    strokeLinecap: 'round' as const,
    strokeLinejoin: 'round' as const,
    'aria-hidden': true,
  };
  switch (factorKey) {
    case 'transit':
      return (
        <svg {...common}>
          <rect x="5" y="3" width="14" height="13" rx="2" />
          <path d="M5 10h14M9 20l1.5-4M15 20l-1.5-4" />
          <circle cx="9" cy="13.5" r="0.5" fill="currentColor" />
          <circle cx="15" cy="13.5" r="0.5" fill="currentColor" />
        </svg>
      );
    case 'living':
      return (
        <svg {...common}>
          <path d="M4 9l1-4h14l1 4M4 9v11h16V9M4 9a2.5 2.5 0 0 0 5 0 2.5 2.5 0 0 0 5 0 2.5 2.5 0 0 0 5 0M10 20v-6h4v6" />
        </svg>
      );
    case 'medical':
      return (
        <svg {...common}>
          <circle cx="12" cy="12" r="9" />
          <path d="M12 8v8M8 12h8" />
        </svg>
      );
    case 'park':
      return (
        <svg {...common}>
          <path d="M12 3l5 7h-3l4 6H6l4-6H7l5-7zM12 16v5" />
        </svg>
      );
    case 'hazard':
      return (
        <svg {...common}>
          <path d="M12 3l10 17H2L12 3zM12 10v4M12 17.5v.5" />
        </svg>
      );
    case 'nimby':
      return (
        <svg {...common}>
          <circle cx="12" cy="12" r="9" />
          <path d="M6 6l12 12" />
        </svg>
      );
  }
}

function formatContribution(value: number): string {
  const rounded = Math.round(value * 10) / 10;
  return `${rounded > 0 ? '+' : ''}${rounded}`;
}

export type VerdictCardProps = {
  building: BuildingPointProperties;
  /** 使用者設定：寺廟／宮廟列入嫌惡計分時，以同一組量測重組分數顯示。 */
  includeTempleNimby?: boolean;
  /** 四面向權重（設定頁偏好；未傳時用建物預設權重，與評分面板一致）。 */
  weights?: LivabilityWeights;
  /** 所屬城市 id（縣市分數門檻解析）。 */
  cityId?: string | null;
  /** 設定開關：同時顯示全國分數（預設關閉）。 */
  showNationalScore?: boolean;
  onClose: () => void;
  /** 完整明細（成交明細＋分數面板），收在「查看完整明細」展開區。 */
  children?: ReactNode;
  comparisonAction?: ReactNode;
};

export function VerdictCard({ building, includeTempleNimby = false, weights: weightsProp, cityId, showNationalScore = false, onClose, children, comparisonAction }: VerdictCardProps) {
  const panelRef = usePanelEntrance(building.id);
  const [detailsOpen, setDetailsOpen] = useState(false);
  useEscapeLayer(escapePriority.inspector, true, onClose);
  const score: BuildingLivabilityScore | null = building.livability ?? null;
  const weights = weightsProp ?? score?.weights;
  const view = useMemo(
    () => (score && weights
      ? resolveScoreView(score, { cityId, includeTemple: includeTempleNimby, weights })
      : null),
    [score, cityId, includeTempleNimby, weights],
  );
  const adjusted = view?.primary ?? null;
  const factors = useMemo(
    () => (adjusted && weights ? selectVerdictFactors(adjusted.items, weights) : []),
    [adjusted, weights],
  );
  const total = useMemo(
    () => (adjusted && weights ? computeLivabilityBreakdown(adjusted.items, weights).total : null),
    [adjusted, weights],
  );
  const summary = useMemo(() => buildVerdictSummary(factors), [factors]);
  const maxAbs = factors.reduce((max, f) => Math.max(max, Math.abs(f.contribution)), 0);

  /** 前三項一句話原因（檢視面板重寫，2026-12-10 八題共識 Q1／Q3）：只陳述量測事實。 */
  function factorReason(factor: VerdictFactor): string | null {
    if (!adjusted) return null;
    if (factor.kind === 'deduction' && factor.key === 'hazard') {
      return buildHazardContributingReasons(adjusted.measurements.hazard);
    }
    if (factor.kind === 'deduction' && factor.key === 'nimby') {
      return buildNimbyReason(adjusted.measurements.nimby, includeTempleNimby);
    }
    return buildFactorReason(factor.key, adjusted.measurements);
  }

  return (
    <section ref={panelRef} className={`${styles.verdictCard} ${poiStyles.verdictScroll}`} aria-label={`${building.address} 結論`}>
      <header className={styles.verdictHeader}>
        <h2 className={styles.verdictAddress}>{building.address}</h2>
        <button type="button" className={styles.verdictClose} aria-label="關閉結論卡" onClick={onClose}>
          ×
        </button>
      </header>

      {comparisonAction}
      {adjusted && total !== null ? (
        <>
          <div className={styles.verdictTotalRow}>
            <ScoreNumber className={styles.verdictTotal} data-testid="verdict-total" value={total} selection={building.id} />
            <div className={styles.verdictTotalMeta}>
              <span className={styles.verdictTotalLabel}>
                環境參考分數（{view?.primaryKind === 'local' ? '縣市分數' : '全國分數'}
                {view?.primaryKind === 'local' && showNationalScore ? ` · 全國 ${view.nationalTotal}` : ''}）
              </span>
              <span className={styles.verdictBadge}>參考分數</span>
            </div>
          </div>
          {summary && <p className={styles.verdictSummary} data-testid="verdict-summary">{summary}</p>}
          <ul className={styles.verdictFactors} aria-label="影響總分最大的三項">
            {factors.map((factor) => {
              const reason = factorReason(factor);
              return (
                <li key={factor.key} className={styles.verdictFactor}>
                  <span className={`${styles.verdictIcon}${factor.kind === 'deduction' ? ` ${styles.isDeduction}` : ''}`}>
                    <VerdictIcon factorKey={factor.key} />
                  </span>
                  <span className={styles.verdictFactorLabel}>{factor.label}</span>
                  <span className={styles.verdictBarTrack} aria-hidden="true">
                    <span
                      className={`${styles.verdictBarFill}${factor.kind === 'deduction' ? ` ${styles.isDeduction}` : ''}`}
                      style={{ width: `${maxAbs > 0 ? (Math.abs(factor.contribution) / maxAbs) * 100 : 0}%` }}
                    />
                  </span>
                  <span
                    className={`${styles.verdictFactorValue}${factor.kind === 'deduction' ? ` ${styles.isDeduction}` : ''}`}
                    data-testid={`verdict-factor-${factor.key}`}
                  >
                    {formatContribution(factor.contribution)}
                  </span>
                  {reason && <span className={styles.verdictFactorReason}>{reason}</span>}
                </li>
              );
            })}
          </ul>
          <p className={styles.verdictNote}>
            僅供環境參考，不含價格資訊。
          </p>
        </>
      ) : (
        <p className={styles.verdictNoScore}>這棟建物目前沒有環境分數可顯示，可直接看下方成交明細。</p>
      )}

      <button
        type="button"
        className={styles.verdictDetailsToggle}
        aria-expanded={detailsOpen}
        onClick={() => setDetailsOpen((prev) => !prev)}
      >
        {detailsOpen ? '收合完整明細' : '查看完整明細'}
      </button>
      {detailsOpen && (
        <div className={`${styles.verdictDetails} disclosure-enter`}>
          <div style={{ minWidth: 0 }}>{children}</div>
        </div>
      )}
    </section>
  );
}

import { useMemo, useState } from 'react';
import type { ReactNode } from 'react';
import styles from './VerdictCard.module.css';
import {
  applyTempleNimbyPreference,
  computeLivabilityBreakdown,
} from './livabilityScore';
import type { BuildingLivabilityScore, LivabilityFactorKey } from './livabilityScore';
import { buildVerdictSummary, selectVerdictFactors } from './verdictCard';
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
  onClose: () => void;
  /** 完整明細（成交明細＋分數面板），收在「查看完整明細」展開區。 */
  children?: ReactNode;
};

export function VerdictCard({ building, includeTempleNimby = false, onClose, children }: VerdictCardProps) {
  const [detailsOpen, setDetailsOpen] = useState(false);
  const score: BuildingLivabilityScore | null = building.livability ?? null;
  const adjusted = useMemo(
    () => (score ? applyTempleNimbyPreference(score, includeTempleNimby) : null),
    [score, includeTempleNimby],
  );
  const factors = useMemo(
    () => (adjusted ? selectVerdictFactors(adjusted.items, adjusted.weights) : []),
    [adjusted],
  );
  const total = useMemo(
    () => (adjusted ? computeLivabilityBreakdown(adjusted.items, adjusted.weights).total : null),
    [adjusted],
  );
  const summary = useMemo(() => buildVerdictSummary(factors), [factors]);
  const maxAbs = factors.reduce((max, f) => Math.max(max, Math.abs(f.contribution)), 0);

  return (
    <section className={styles.verdictCard} aria-label={`${building.address} 結論`}>
      <header className={styles.verdictHeader}>
        <h2 className={styles.verdictAddress}>{building.address}</h2>
        <button type="button" className={styles.verdictClose} aria-label="關閉結論卡" onClick={onClose}>
          ×
        </button>
      </header>

      {adjusted && total !== null ? (
        <>
          <div className={styles.verdictTotalRow}>
            <strong className={styles.verdictTotal} data-testid="verdict-total">{total}</strong>
            <div className={styles.verdictTotalMeta}>
              <span className={styles.verdictTotalLabel}>環境參考分數</span>
              <span className={styles.verdictBadge}>參考分數</span>
            </div>
          </div>
          {summary && <p className={styles.verdictSummary} data-testid="verdict-summary">{summary}</p>}
          <ul className={styles.verdictFactors} aria-label="影響總分最大的三項">
            {factors.map((factor) => (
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
              </li>
            ))}
          </ul>
          <p className={styles.verdictNote}>
            總分 0–100，僅供環境概覽參考，不是房價預測，也不是適居與否的結論。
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
      {detailsOpen && <div className={styles.verdictDetails}>{children}</div>}
    </section>
  );
}

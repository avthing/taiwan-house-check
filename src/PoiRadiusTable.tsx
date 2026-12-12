import { useState } from 'react';
import type { CSSProperties } from 'react';
import { FOCUS_RADII_M } from './focusMode';
import type { PoiRadiusSummary } from './focusMode';
import type { UiMode } from './modePreference';
import { buildPoiRadiusChart, poiSegmentWidths } from './poiRadiusChartLogic';
import type { PoiChartScale, PoiRadiusChartData } from './poiRadiusChartLogic';
import styles from './PoiRadiusChart.module.css';

export type PoiRadiusTableProps = {
  /** 專注模式圈內設施統計（undefined＝不顯示此區塊；null＝計算中；陣列＝結果）。 */
  poiSummary?: PoiRadiusSummary[] | null;
  /** 新手顯示速覽，專家顯示分段長條。未傳時視為專家。 */
  mode?: UiMode;
};

const RING_LABELS = ['500m 內', '500–1000m', '1000–1500m'];
const SCALE_OPTIONS = [
  { value: 'row', label: '各自（看分布）' },
  { value: 'all', label: '統一（比多寡）' },
] as const;

function SegmentedBars({ chart }: { chart: PoiRadiusChartData }) {
  const [scale, setScale] = useState<PoiChartScale>('row');

  return (
    <section className={styles.chart} aria-label="分段長條">
      <div className={styles.legend} aria-label="距離分段圖例">
        {RING_LABELS.map((label, i) => (
          <span key={label}><i aria-hidden="true" className={styles.swatch} data-ring={i} />{label}</span>
        ))}
        <span className={styles.caution}>
          <span className={styles.cautionSwatches} aria-hidden="true">
            {RING_LABELS.map((label, i) => <i key={label} className={styles.swatch} data-ring={i} />)}
          </span>
          需留意類
        </span>
      </div>
      <div className={styles.scale} role="group" aria-label="長條比例尺">
        <span>長條比例尺</span>
        {SCALE_OPTIONS.map(({ value, label }) => (
          <button key={value} type="button" aria-pressed={scale === value} onClick={() => setScale(value)}>
            {label}
          </button>
        ))}
      </div>
      <p className={styles.note}>數字依序為 500／1000／1500 公尺內的累計數量。「各自」尺度每列滿格至少 5 個。</p>
      {chart.groups.map(({ title, rows }) => (
        <section key={title} className={rows[0].caution ? styles.caution : undefined}>
          <h3 className={styles.groupTitle}>{title}</h3>
          <ul className={styles.rows}>
            {rows.map((row) => (
              <li key={row.layerId} className={styles.row}>
                <div className={styles.rowTop}>
                  <span className={styles.rowName}>{row.title}</span>
                  <span className={styles.counts}>
                    {FOCUS_RADII_M.map((radius, i) => (
                      <span key={radius}>
                        {i > 0 && <span aria-hidden="true"> · </span>}
                        <span className={styles.srOnly}>{radius}m 內 </span>
                        <strong>{row.totals[i]}</strong>
                      </span>
                    ))}
                  </span>
                </div>
                {row.far > 0 && (
                  <div
                    className={styles.bar}
                    role="img"
                    aria-label={`${row.title}：${FOCUS_RADII_M.map((radius, i) => `${radius} 公尺內 ${row.totals[i]}`).join('，')}`}
                  >
                    {poiSegmentWidths(row, scale, chart.maximum).map((width, i) => (
                      <span
                        key={FOCUS_RADII_M[i]}
                        className={styles.segment}
                        data-ring={i}
                        style={{ '--segment-width': `${width}%` } as CSSProperties}
                      />
                    ))}
                  </div>
                )}
                {row.note && <p className={row.positive ? styles.positive : styles.note}>{row.note}</p>}
              </li>
            ))}
          </ul>
        </section>
      ))}
    </section>
  );
}

function NoviceOverview({ overview }: { overview: PoiRadiusChartData['overview'] }) {
  const { nearby, farther, caution, headline } = overview;
  return (
    <div className={styles.chart}>
      <p className={styles.lead}>
        <span>步行約 6 分鐘（500 公尺）內</span>
        <strong>{headline}</strong>
      </p>
      {nearby.length > 0 && (
        <section>
          <h3>500 公尺內有的設施</h3>
          <ul className={styles.chips}>
            {nearby.map((row) => (
              <li key={row.layerId}>
                <strong>{row.near}</strong>
                <span>{row.title}</span>
                <span className={styles.note}>1500m 內共 {row.far}</span>
              </li>
            ))}
          </ul>
        </section>
      )}
      {farther.length > 0 && (
        <section className={styles.absent}>
          <h3>500 公尺內沒有</h3>
          <ul>
            {farther.map((row) => (
              <li key={row.layerId}>
                {row.title}{row.far > 0 && <span className={styles.note}>（1500m 內 {row.far}）</span>}
              </li>
            ))}
          </ul>
          <p className={styles.note}>括號內是擴大到 1500 公尺的數量，沒有括號代表 1500 公尺內也沒有。</p>
        </section>
      )}
      {caution.length > 0 && (
        <section className={`${styles.cautionBlock} ${styles.caution}`}>
          <h3>需要留意</h3>
          <ul className={styles.rows}>
            {caution.map((row) => (
              <li key={row.layerId}>
                <strong>{row.layerId === 'poi-nimby-facilities' ? '嫌惡設施' : row.title}</strong>
                {'：'}
                {row.positive
                  ? <span className={styles.positive}>✓ 500m 內沒有</span>
                  : <>500m 內 <strong>{row.near}</strong></>}
              </li>
            ))}
          </ul>
        </section>
      )}
    </div>
  );
}

/** 建物明細與位置評分共用的周邊設施圖表。 */
export function PoiRadiusTable({ poiSummary, mode = 'expert' }: PoiRadiusTableProps) {
  const chart = buildPoiRadiusChart(poiSummary);
  if (chart.status === 'hidden') return null;

  return (
    <div className={styles.root} aria-label="周邊設施距離統計">
      <details key={mode} className={styles.disclosure}>
        <summary>{mode === 'novice' ? '周邊設施新手速覽' : '周邊設施（直線距離）'}</summary>
        {chart.status === 'loading' && <p className={styles.note}>設施數量計算中…</p>}
        {chart.status === 'empty' && <p className={styles.note}>此城市未提供設施點位圖層</p>}
        {chart.status === 'ready' && (
          <>
            {mode === 'novice' ? <NoviceOverview overview={chart.overview} /> : <SegmentedBars chart={chart} />}
            {chart.missing.length > 0 && (
              <p className={`${styles.note} ${styles.missing}`}>此城市尚未提供：{chart.missing.join('、')} 的資料</p>
            )}
          </>
        )}
      </details>
    </div>
  );
}

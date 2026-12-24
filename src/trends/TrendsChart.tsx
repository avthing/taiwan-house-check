import { useEffect, useRef, useState } from 'react';
import type { KeyboardEvent, PointerEvent } from 'react';
import { formatQuarter, formatWan } from './trendsData';
import type { TrendSeries } from './trendsData';
import styles from './Trends.module.css';

export type NamedSeries = TrendSeries & { name: string };

const LEFT = 48;
const RIGHT = 8;
const PRICE_HEIGHT = 260;
const COUNT_HEIGHT = 150;
const TOP = 20;
const BOTTOM = 24;

export const seriesColor = (index: number) => `var(--chart-series-${index + 1})`;

/** 取整齊的刻度（1／2／5 × 10^n），涵蓋 [min, max]。 */
export function niceTicks(min: number, max: number, count = 4): number[] {
  const span = max - min || Math.abs(max) || 1;
  const rough = span / count;
  const base = 10 ** Math.floor(Math.log10(rough));
  const step = base * ([1, 2, 5, 10].find((m) => m * base >= rough) as number);
  const start = Math.floor(min / step) * step;
  const end = Math.ceil(max / step) * step;
  return Array.from({ length: Math.round((end - start) / step) + 1 }, (_, i) => +(start + i * step).toFixed(6));
}

export function TrendsChart({ quarters, incompleteQuarter, series }: {
  quarters: string[];
  incompleteQuarter: string;
  series: NamedSeries[];
}) {
  const ref = useRef<HTMLDivElement>(null);
  const [width, setWidth] = useState(720);
  const [active, setActive] = useState<number | null>(null);

  useEffect(() => {
    const node = ref.current;
    if (!node) return;
    const measure = () => { if (node.clientWidth) setWidth(node.clientWidth); };
    measure();
    if (typeof ResizeObserver === 'undefined') return;
    const observer = new ResizeObserver(measure);
    observer.observe(node);
    return () => observer.disconnect();
  }, []);

  const band = (width - LEFT - RIGHT) / Math.max(quarters.length, 1);
  const x = (i: number) => LEFT + band * (i + 0.5);
  const prices = series.flatMap((s) => s.median.filter((v): v is number => v != null)).map((v) => v / 10000);
  const priceTicks = prices.length ? niceTicks(Math.min(...prices), Math.max(...prices)) : [0, 1];
  const countTicks = niceTicks(0, Math.max(1, ...series.flatMap((s) => s.count)), 3);
  const yPrice = (v: number) => {
    const min = priceTicks[0];
    const max = priceTicks[priceTicks.length - 1];
    return PRICE_HEIGHT - BOTTOM - ((v - min) / (max - min || 1)) * (PRICE_HEIGHT - TOP - BOTTOM);
  };
  const yCount = (v: number) =>
    COUNT_HEIGHT - BOTTOM - (v / countTicks[countTicks.length - 1]) * (COUNT_HEIGHT - TOP - BOTTOM);

  const incomplete = quarters.indexOf(incompleteQuarter);
  const labelEvery = Math.max(1, Math.ceil(56 / band));
  const barSlot = (band * 0.8) / series.length;
  const barWidth = Math.max(1, Math.min(barSlot - 2, 20));

  function pick(event: PointerEvent<HTMLDivElement>) {
    const offset = event.clientX - event.currentTarget.getBoundingClientRect().left - LEFT;
    setActive(Math.min(quarters.length - 1, Math.max(0, Math.floor(offset / band))));
  }

  function onKeyDown(event: KeyboardEvent<HTMLDivElement>) {
    if (event.key === 'Escape') return setActive(null);
    if (event.key !== 'ArrowLeft' && event.key !== 'ArrowRight') return;
    event.preventDefault();
    const step = event.key === 'ArrowLeft' ? -1 : 1;
    setActive((prev) => Math.min(quarters.length - 1, Math.max(0, (prev ?? quarters.length) + step)));
  }

  function frame(height: number, ticks: number[], y: (v: number) => number, label: string, children: React.ReactNode) {
    return (
      <svg className={styles.svg} width={width} height={height} viewBox={`0 0 ${width} ${height}`} role="img" aria-label={label}>
        {incomplete >= 0 && (
          <>
            <rect className={styles.incompleteBand} x={LEFT + band * incomplete} y={TOP} width={band} height={height - TOP - BOTTOM} />
            <text className={styles.tick} x={width - RIGHT} y={12} textAnchor="end">未完整</text>
          </>
        )}
        {ticks.map((tick) => (
          <g key={tick}>
            <line className={styles.grid} x1={LEFT} x2={width - RIGHT} y1={y(tick)} y2={y(tick)} />
            <text className={styles.tick} x={LEFT - 6} y={y(tick) + 4} textAnchor="end">{tick.toLocaleString('zh-TW')}</text>
          </g>
        ))}
        {quarters.map((quarter, i) => (quarters.length - 1 - i) % labelEvery === 0 && (
          <text key={quarter} className={styles.tick} x={Math.min(x(i), width - 24)} y={height - 6} textAnchor="middle">{quarter}</text>
        ))}
        {active != null && <line className={styles.crosshair} x1={x(active)} x2={x(active)} y1={TOP} y2={height - BOTTOM} />}
        {children}
      </svg>
    );
  }

  return (
    <div
      ref={ref}
      className={styles.chart}
      tabIndex={0}
      aria-label="走勢圖，用左右方向鍵逐季查看"
      onPointerMove={pick}
      onPointerDown={pick}
      onPointerLeave={(event) => { if (event.pointerType === 'mouse') setActive(null); }}
      onBlur={() => setActive(null)}
      onKeyDown={onKeyDown}
    >
      <h3 className={styles.chartTitle}>單價中位數（萬／坪）</h3>
      {prices.length === 0 && <p className={styles.muted}>這段期間每一季的成交樣本都不足，不列價格。</p>}
      {prices.length > 0 && frame(PRICE_HEIGHT, priceTicks, yPrice, '逐季單價中位數折線圖，數值見下方表格', series.map((s, si) => (
        <g key={s.name} style={{ color: seriesColor(si) }}>
          {s.median.map((value, i) => {
            const next = s.median[i + 1];
            return value != null && next != null && (
              <line key={i} className={styles.line} x1={x(i)} y1={yPrice(value / 10000)} x2={x(i + 1)} y2={yPrice(next / 10000)}
                strokeDasharray={i + 1 === incomplete ? '4 4' : undefined} />
            );
          })}
          {s.median.map((value, i) => value != null && (
            <circle key={i} className={i === incomplete ? styles.hollowPoint : styles.point} cx={x(i)} cy={yPrice(value / 10000)}
              r={active === i ? 5 : Math.min(4, Math.max(2.5, band / 4))} />
          ))}
        </g>
      )))}
      <h3 className={styles.chartTitle}>成交筆數</h3>
      {frame(COUNT_HEIGHT, countTicks, yCount, '逐季成交筆數長條圖，數值見下方表格', series.map((s, si) => (
        <g key={s.name} style={{ color: seriesColor(si) }}>
          {s.count.map((value, i) => (
            <rect key={i} fill="currentColor" opacity={i === incomplete ? 0.45 : 1}
              x={x(i) - (barSlot * series.length) / 2 + barSlot * si + (barSlot - barWidth) / 2}
              y={yCount(value)} width={barWidth} height={yCount(0) - yCount(value)} rx={Math.min(2, barWidth / 2)} />
          ))}
        </g>
      )))}
      {active != null && (
        <div className={styles.tooltip} role="status" style={x(active) > width / 2 ? { right: width - x(active) + 8 } : { left: x(active) + 8 }}>
          <strong>{formatQuarter(quarters[active])}{active === incomplete ? '（未完整）' : ''}</strong>
          {series.map((s, si) => (
            <span key={s.name} className={styles.tooltipRow}>
              <span className={styles.swatch} style={{ background: seriesColor(si) }} />
              {s.name}　{s.median[active] == null ? '樣本不足' : `${formatWan(s.median[active] as number)} 萬／坪`}
              ・{s.count[active].toLocaleString('zh-TW')} 筆
            </span>
          ))}
        </div>
      )}
    </div>
  );
}

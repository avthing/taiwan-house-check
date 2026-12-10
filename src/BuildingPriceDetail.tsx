import { useEffect, useRef } from 'react';
import {
  AGE_TIER_MAP,
  BUILDING_CATEGORY_MAP,
  formatBuiltYearMonth,
  formatElevatorLabel,
  formatFloorWithTotal,
} from './buildingPointsTypes';
import type { BuildingPointProperties } from './buildingPointsTypes';

import { isPriceRangeActive, matchesPriceRange } from './priceFilter';
import type { PriceFilterState } from './priceFilter';
import { LivabilityScorePanel } from './LivabilityScorePanel';
import { FOCUS_RADII_M } from './focusMode';
import type { PoiRadiusSummary } from './focusMode';
import headerStyles from './BuildingPriceDetailHeader.module.css';

export type BuildingPriceDetailProps = {
  building: BuildingPointProperties | null;
  period?: string | null;
  priceFilter?: PriceFilterState | null;
  showScore?: boolean;
  /** 使用者設定：寺廟／宮廟是否列入嫌惡設施計分（傳給評分面板切換顯示分數）。 */
  includeTempleNimby?: boolean;
  /** 專注模式圈內設施統計（undefined＝不顯示此區塊；null＝計算中；陣列＝各 POI 類別累計數量）。 */
  poiSummary?: PoiRadiusSummary[] | null;
  onClose: () => void;
};

/** 逐棟成交明細面板（桌面為地圖浮動面板，窄螢幕為底部面板；標題區先呈現建物摘要再接逐筆表格）。 */
export function BuildingPriceDetail({ building, period, priceFilter, showScore = true, includeTempleNimby = false, poiSummary, onClose }: BuildingPriceDetailProps) {
  const closeBtnRef = useRef<HTMLButtonElement>(null);

  useEffect(() => {
    if (!building) return;
    function onKeyDown(ev: KeyboardEvent) {
      if (ev.key === 'Escape') {
        ev.stopPropagation();
        onClose();
      }
    }
    window.addEventListener('keydown', onKeyDown, true);
    return () => window.removeEventListener('keydown', onKeyDown, true);
  }, [building, onClose]);

  useEffect(() => {
    if (building) {
      closeBtnRef.current?.focus();
    }
  }, [building?.id]);

  if (!building) return null;

  const sortedTransactions = [...building.transactions].sort((a, b) =>
    b.date.localeCompare(a.date) || b.unitPriceWan - a.unitPriceWan,
  );
  const rangeFilterActive = Boolean(priceFilter && isPriceRangeActive(priceFilter));
  const matchingTransactions = rangeFilterActive && priceFilter
    ? sortedTransactions.filter((t) => matchesPriceRange(t, priceFilter))
    : sortedTransactions;
  const nonSpecial = matchingTransactions.filter((t) => !t.special);
  const avgUnitPrice = nonSpecial.length > 0
    ? Math.round((nonSpecial.reduce((sum, t) => sum + t.unitPriceWan, 0) / nonSpecial.length) * 100) / 100
    : null;
  const latestNonSpecial = nonSpecial[0] ?? null;
  const latestMatchingAny = matchingTransactions[0] ?? sortedTransactions[0] ?? null;

  const catInfo = BUILDING_CATEGORY_MAP[building.buildingCategory ?? 'other'] ?? BUILDING_CATEGORY_MAP.other;
  const ageInfo = AGE_TIER_MAP[building.ageTier ?? 'unknown'] ?? AGE_TIER_MAP.unknown;
  const elevatorText = formatElevatorLabel(building.hasElevator ?? null);
  const totalFloorsText = building.totalFloors !== null ? `${building.totalFloors} 層` : '未知';
  const builtYmText = formatBuiltYearMonth(building.builtYearMonth ?? null);

  return (
    <section
      className="building-detail-panel"
      role="dialog"
      aria-modal="false"
      aria-label={`${building.address} 成交明細`}
      data-building-id={building.id}
    >
      <div className="building-detail-handle" aria-hidden="true" />
      <header className={headerStyles.header} data-theme="survey-a">
        <div className={headerStyles.titleWrap}>
          <h2 className={headerStyles.title}>{building.address}</h2>
          <p className={headerStyles.subtitle}>
            <span>{period ?? '近 4 季'} 住宅成屋</span>
            <span className={headerStyles.pill}>
              {rangeFilterActive
                ? `符合 ${matchingTransactions.length}／共 ${sortedTransactions.length} 筆`
                : `共 ${sortedTransactions.length} 筆`}
            </span>
            <span className={`${headerStyles.pill} ${headerStyles.pillLocal}`}>實價登錄彙總</span>
          </p>
        </div>
        <button
          ref={closeBtnRef}
          type="button"
          className={headerStyles.close}
          aria-label="關閉成交明細"
          onClick={onClose}
        >
          關閉
        </button>
      </header>

      <div className="building-detail-body">
        <div className="building-detail-summary-grid" aria-label="建物基本與價格摘要">
        <div className="bldg-stat-card">
          <span className="bldg-stat-label">
            {rangeFilterActive ? '符合條件均價（非特殊）' : '近 4 季均價（非特殊）'}
          </span>
          <strong className="bldg-stat-value">
            {avgUnitPrice !== null ? `${avgUnitPrice.toFixed(2)} 萬／坪` : '僅特殊交易'}
          </strong>
        </div>
        <div className="bldg-stat-card">
          <span className="bldg-stat-label">最近成交{latestNonSpecial ? '（非特殊）' : '（特殊交易）'}</span>
          <strong className="bldg-stat-value">
            {latestNonSpecial
              ? `${latestNonSpecial.unitPriceWan.toFixed(1)} 萬／坪（${Math.round(latestNonSpecial.totalPriceWan).toLocaleString('zh-TW')} 萬）`
              : latestMatchingAny
                ? `※${latestMatchingAny.unitPriceWan.toFixed(1)} 萬／坪（${Math.round(latestMatchingAny.totalPriceWan).toLocaleString('zh-TW')} 萬）`
                : '無資料'}
          </strong>
          <span className="bldg-stat-sub">
            {latestNonSpecial?.date ?? latestMatchingAny?.date ?? ''}
            {!latestNonSpecial && latestMatchingAny ? ' · 可能偏離市價' : ''}
          </span>
        </div>
        <div className="bldg-stat-card">
          <span className="bldg-stat-label">屋齡</span>
          <strong className="bldg-stat-value">
            <span
              className={`bldg-age-tag is-age-${ageInfo.id}`}
              style={{
                borderColor: ageInfo.border,
                backgroundColor: ageInfo.bg,
                color: ageInfo.text,
              }}
            >
              {building.ageYears !== null ? `${building.ageYears.toFixed(1)} 年` : '未知'}
              {ageInfo.id === 'over30' ? '（老屋）' : ageInfo.id === 'under10' ? '（新屋）' : ''}
            </span>
          </strong>
          <span className="bldg-stat-sub">完工 {builtYmText}</span>
        </div>
        <div className="bldg-stat-card">
          <span className="bldg-stat-label">型態／樓層／電梯</span>
          <strong className="bldg-stat-value bldg-type-inline">
            <svg viewBox="0 0 16 16" width="14" height="14" aria-hidden="true" className="bldg-summary-icon">
              <path d={catInfo.svgPath} fill="currentColor" />
            </svg>
            <span>{catInfo.shortLabel}</span>
          </strong>
          <span className="bldg-stat-sub">{totalFloorsText} · {elevatorText}</span>
        </div>
      </div>

      {poiSummary !== undefined && (
        <div className="building-detail-poi-summary" aria-label="周邊設施距離統計">
          <h3 className="building-detail-poi-title">周邊設施（直線距離）</h3>
          {poiSummary === null ? (
            <p className="building-detail-poi-note">設施數量計算中…</p>
          ) : poiSummary.length === 0 ? (
            <p className="building-detail-poi-note">此城市未提供設施點位圖層</p>
          ) : (
            <ul className="building-detail-poi-list">
              {poiSummary.map((item) => (
                <li key={item.layerId} className="building-detail-poi-row">
                  <span className="building-detail-poi-name">{item.title}</span>
                  <span className="building-detail-poi-counts">
                    {FOCUS_RADII_M.map((radius, i) => (
                      <span key={radius} className="building-detail-poi-count">
                        {radius}m 內 <strong>{item.counts[i] ?? 0}</strong>
                      </span>
                    ))}
                  </span>
                </li>
              ))}
            </ul>
          )}
        </div>
      )}

      {showScore && building.livability && <LivabilityScorePanel score={building.livability} includeTempleNimby={includeTempleNimby} />}

      <div className="building-detail-table-wrap" tabIndex={0} aria-label="成交明細表格捲動區">
        <table className="building-detail-table">
          <thead>
            <tr>
              <th scope="col">交易日</th>
              <th scope="col">樓層</th>
              <th scope="col">型態</th>
              <th scope="col">電梯</th>
              <th scope="col" className="is-num">總價（萬）</th>
              <th scope="col" className="is-num">單價（萬／坪）</th>
              <th scope="col" className="is-num">建坪</th>
              <th scope="col" className="is-num">屋齡</th>
              <th scope="col">車位</th>
              <th scope="col">交易性質</th>
            </tr>
          </thead>
          <tbody>
            {sortedTransactions.map((tx, idx) => {
              const outOfRange = Boolean(rangeFilterActive && priceFilter && !matchesPriceRange(tx, priceFilter));
              const rowClass = [
                tx.special ? 'is-special-row' : '',
                outOfRange ? 'is-filtered-out' : '',
              ].filter(Boolean).join(' ') || undefined;
              return (
              <tr key={`${tx.date}-${tx.floor}-${tx.totalPriceWan}-${idx}`} className={rowClass}>
                <td className="is-nowrap is-num">{tx.date}</td>
                <td className="is-nowrap">{formatFloorWithTotal(tx.floor, tx.totalFloors)}</td>
                <td className="is-nowrap" title={tx.buildingType}>
                  {BUILDING_CATEGORY_MAP[tx.buildingCategory ?? 'other']?.shortLabel ?? tx.buildingType}
                </td>
                <td className="is-nowrap">{tx.hasElevator === true ? '有' : tx.hasElevator === false ? '無' : '—'}</td>
                <td className="is-num is-strong">{tx.totalPriceWan.toLocaleString('zh-TW', { maximumFractionDigits: 1 })}</td>
                <td className="is-num is-strong">{tx.unitPriceWan.toFixed(1)}</td>
                <td className="is-num is-nowrap">{tx.areaPing !== null ? `${tx.areaPing.toFixed(1)} 坪` : '—'}</td>
                <td className="is-num is-nowrap">{tx.ageYears !== null ? `${tx.ageYears.toFixed(1)} 年` : '—'}</td>
                <td className="is-nowrap">{tx.hasParking ? (tx.parkingType ?? '含車位') : '無'}</td>
                <td>
                  <span className="tx-nature-cell">
                    {outOfRange && (
                      <span className="tx-out-of-range-badge">不在篩選範圍</span>
                    )}
                    {tx.special && (
                      <span className="tx-special-badge">特殊交易，可能偏離市價</span>
                    )}
                    {tx.tags?.map((tag) => (
                      <span key={tag} className="tx-info-tag">{tag}</span>
                    ))}
                    {!outOfRange && !tx.special && (!tx.tags || tx.tags.length === 0) && (
                      <span className="tx-normal-tag">一般</span>
                    )}
                  </span>
                </td>
              </tr>
              );
            })}
          </tbody>
        </table>
      </div>
      </div>

      <footer className="building-detail-footer">
        <span className="building-detail-summary">
          {rangeFilterActive ? (
            <>符合 <strong>{matchingTransactions.length}</strong>／共 <strong>{sortedTransactions.length}</strong> 筆成交</>
          ) : (
            <>共 <strong>{sortedTransactions.length}</strong> 筆成交</>
          )}
          {avgUnitPrice !== null ? (
            <>
              {' · '}非特殊交易 <strong>{nonSpecial.length}</strong> 筆平均單價{' '}
              <strong>{avgUnitPrice.toFixed(2)}</strong> 萬／坪
            </>
          ) : (
            <> · 皆為特殊交易，不計入一般均價</>
          )}
        </span>
        <span className="building-detail-disclaimer">按 Esc 關閉 · 資料僅供參考</span>
      </footer>
    </section>
  );
}

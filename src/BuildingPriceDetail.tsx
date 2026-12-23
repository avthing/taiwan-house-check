import { useEffect, useRef } from 'react';
import type { ReactNode } from 'react';
import { escapePriority, useEscapeLayer } from './escapeLayers';
import {
  AGE_TIER_MAP,
  BUILDING_CATEGORY_MAP,
  formatBuiltYearMonth,
  formatElevatorLabel,
  formatFloorWithTotal,
} from './buildingPointsTypes';
import type { BuildingPointProperties } from './buildingPointsTypes';
import type { BuildingSchools, SchoolKind } from './schoolDistrictTypes';

import { hasPriceCondition, matchesSearchPrice } from './searchFilter';
import type { BuildingSearchFilterState } from './searchFilter';
import { LivabilityScorePanel } from './LivabilityScorePanel';
import type { LivabilityWeights } from './livabilityScore';
import type { UiMode } from './modePreference';
import type { LngLat, PoiRadiusSummary } from './focusMode';
import { shadeMapUrl, streetViewUrl } from './streetView';
import { PoiRadiusTable } from './PoiRadiusTable';
import headerStyles from './BuildingPriceDetailHeader.module.css';
import styles from './BuildingDetail.module.css';
import { usePanelEntrance } from './motion/usePanelEntrance';

export type BuildingPriceDetailProps = {
  building: BuildingPointProperties | null;
  coordinates?: LngLat | null;
  period?: string | null;
  /** 篩選中的單價／總價／坪數範圍：不在範圍內的交易會被淡化、不計入符合筆數。 */
  searchFilter?: BuildingSearchFilterState | null;
  showScore?: boolean;
  /** 使用者設定：寺廟／宮廟是否列入嫌惡設施計分（傳給評分面板切換顯示分數）。 */
  includeTempleNimby?: boolean;
  /** 四面向權重（設定頁偏好；未傳時用建物預設權重）。 */
  weights?: LivabilityWeights;
  /** 所屬城市 id（縣市分數門檻解析）。 */
  cityId?: string | null;
  /** 設定開關：同時顯示全國分數（預設關閉）。 */
  showNationalScore?: boolean;
  /** 專注模式圈內設施統計（undefined＝不顯示此區塊；null＝計算中；陣列＝各 POI 類別累計數量）。 */
  poiSummary?: PoiRadiusSummary[] | null;
  /** 介面模式：新手不顯示「最近設施」表，專家預設收合；未傳時視為專家。 */
  mode?: UiMode;
  comparisonAction?: ReactNode;
  onClose: () => void;
};

const SCHOOL_KIND_LABEL: Record<SchoolKind, string> = { basic: '', shared: '共同學區', free: '自由學區' };

function SchoolDistricts({ schools }: { schools: BuildingSchools }) {
  return (
    <section className={styles.schoolBlock} aria-label="學區">
      <h3 className={styles.schoolTitle}>學區（{schools.year} 學年度）</h3>
      <dl className={styles.schoolList}>
        {([['國小學區', schools.elementary], ['國中學區', schools.junior]] as const).map(([label, matches]) => (
          <div key={label} className={styles.schoolRow}>
            <dt>{label}</dt>
            <dd>
              {matches.length === 0 ? '無資料' : matches.map((school) => (
                <span key={school.name} className={styles.txNatureCell}>
                  {school.name}
                  {school.kind !== 'basic' && <span className={styles.txInfoTag}>{SCHOOL_KIND_LABEL[school.kind]}</span>}
                  {school.needsConfirm && <span className={styles.txSpecialBadge}>需確認</span>}
                </span>
              ))}
            </dd>
          </div>
        ))}
      </dl>
      <p className={styles.schoolNote}>僅供參考，設籍不代表一定能入學。</p>
    </section>
  );
}

const COMMITTEE_SOURCES: ReadonlyArray<readonly [string, string]> = [
  ['臺北市', '臺北市政府「公寓大廈組織報備查詢」'],
  ['新北市', '新北市政府「公寓大廈管理組織報備清冊」'],
  ['新竹市', '新竹市政府「公寓大廈管理組織報備清冊」'],
];

/** 管委會報備名稱去掉組織字尾當社區名（「雲天社區管理委員會」→「雲天」）；剩不到 2 個字就不再去。 */
export function communityName(committeeName: string): string {
  let name = committeeName;
  for (let suffix = /(管理委員會|管委會)$/; ; suffix = /(公寓大廈|社區|住戶)$/) {
    const next = name.replace(suffix, '');
    if (next === name || [...next].length < 2) return name;
    name = next;
  }
}

function CommitteeName({ name, address }: { name: string; address: string }) {
  const source = COMMITTEE_SOURCES.find(([city]) => address.startsWith(city))?.[1];
  return (
    <section className={styles.schoolBlock} aria-label="社區名稱">
      <h3 className={styles.schoolTitle}>社區名稱</h3>
      <p className={styles.committeeName}>{communityName(name)}</p>
      <p className={styles.schoolNote}>取自管委會報備名稱，可能與建案廣告名稱不同。</p>
      {source && <p className={styles.schoolNote}>資料來源：{source}。僅報備地址完全相符者顯示。</p>}
    </section>
  );
}

/** 逐棟成交明細面板（桌面為地圖浮動面板，窄螢幕為底部面板；標題區先呈現建物摘要再接逐筆表格）。 */
export function BuildingPriceDetail({ building, coordinates, period, searchFilter, showScore = true, includeTempleNimby = false, weights, cityId, showNationalScore = false, poiSummary, mode = 'expert', comparisonAction, onClose }: BuildingPriceDetailProps) {
  const closeBtnRef = useRef<HTMLButtonElement>(null);
  const panelRef = usePanelEntrance(mode === 'expert' ? building?.id : undefined);

  // 新手模式由外層結論卡管理 ESC，展開明細後仍是同一層。
  useEscapeLayer(escapePriority.inspector, Boolean(building) && mode === 'expert', onClose);

  useEffect(() => {
    if (building) {
      closeBtnRef.current?.focus();
    }
  }, [building?.id]);

  if (!building) return null;

  const streetViewHref = streetViewUrl(coordinates);
  const sortedTransactions = [...building.transactions].sort((a, b) =>
    b.date.localeCompare(a.date) || b.unitPriceWan - a.unitPriceWan,
  );
  const rangeFilterActive = Boolean(searchFilter && hasPriceCondition(searchFilter));
  const matchingTransactions = rangeFilterActive && searchFilter
    ? sortedTransactions.filter((t) => matchesSearchPrice(t, searchFilter))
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
      ref={panelRef}
      className={styles.buildingDetailPanel}
      role="dialog"
      aria-modal="false"
      aria-label={`${building.address} 成交明細`}
      data-building-id={building.id}
    >
      <div className={styles.buildingDetailHandle} aria-hidden="true" />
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
          {streetViewHref && (
            <p className={headerStyles.subtitle}>
              <a
                className={headerStyles.streetView}
                href={streetViewHref}
                target="_blank"
                rel="noopener noreferrer"
                aria-label="看街景：在新分頁開啟 Google 街景（座標為建物錨點，畫面可能偏幾棟）"
              >
                看街景 ↗
              </a>
              <a
                className={headerStyles.streetView}
                href={shadeMapUrl(coordinates)!}
                target="_blank"
                rel="noopener noreferrer"
                aria-label="看日照：在新分頁開啟 ShadeMap 陰影模擬（當天上午 9 點，非本站資料）"
              >
                看日照 ↗
              </a>
              <span className={headerStyles.streetViewNote}>座標為建物錨點，畫面可能偏幾棟。</span>
            </p>
          )}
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
      {comparisonAction}

      <div className={styles.buildingDetailBody}>
        <div className={styles.buildingDetailSummaryGrid} aria-label="建物基本與價格摘要">
        <div className={styles.bldgStatCard}>
          <span className={styles.bldgStatLabel}>
            {rangeFilterActive ? '符合條件均價（非特殊）' : '近 4 季均價（非特殊）'}
          </span>
          <strong className={styles.bldgStatValue}>
            {avgUnitPrice !== null ? `${avgUnitPrice.toFixed(2)} 萬／坪` : '僅特殊交易'}
          </strong>
        </div>
        <div className={styles.bldgStatCard}>
          <span className={styles.bldgStatLabel}>最近成交{latestNonSpecial ? '（非特殊）' : '（特殊交易）'}</span>
          <strong className={styles.bldgStatValue}>
            {latestNonSpecial
              ? `${latestNonSpecial.unitPriceWan.toFixed(1)} 萬／坪（${Math.round(latestNonSpecial.totalPriceWan).toLocaleString('zh-TW')} 萬）`
              : latestMatchingAny
                ? `※${latestMatchingAny.unitPriceWan.toFixed(1)} 萬／坪（${Math.round(latestMatchingAny.totalPriceWan).toLocaleString('zh-TW')} 萬）`
                : '無資料'}
          </strong>
          <span className={styles.bldgStatSub}>
            {latestNonSpecial?.date ?? latestMatchingAny?.date ?? ''}
            {!latestNonSpecial && latestMatchingAny ? ' · 可能偏離市價' : ''}
          </span>
        </div>
        <div className={styles.bldgStatCard}>
          <span className={styles.bldgStatLabel}>屋齡</span>
          <strong className={styles.bldgStatValue}>
            <span
              className={`${styles.bldgAgeTag}${ageInfo.id === 'over30' ? ` ${styles.isAgeOver30}` : ageInfo.id === 'unknown' ? ` ${styles.isAgeUnknown}` : ''}`}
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
          <span className={styles.bldgStatSub}>完工 {builtYmText}</span>
        </div>
        <div className={styles.bldgStatCard}>
          <span className={styles.bldgStatLabel}>型態／樓層／電梯</span>
          <strong className={`${styles.bldgStatValue} ${styles.bldgTypeInline}`}>
            <svg viewBox="0 0 16 16" width="14" height="14" aria-hidden="true" className={styles.bldgSummaryIcon}>
              <path d={catInfo.svgPath} fill="currentColor" />
            </svg>
            <span>{catInfo.shortLabel}</span>
          </strong>
          <span className={styles.bldgStatSub}>{totalFloorsText} · {elevatorText}</span>
        </div>
      </div>

      {building.schools && <SchoolDistricts schools={building.schools} />}

      {building.committeeName && <CommitteeName name={building.committeeName} address={building.address} />}

      {poiSummary !== undefined && (
        <PoiRadiusTable poiSummary={poiSummary} mode={mode} />
      )}

      {showScore && building.livability && <LivabilityScorePanel score={building.livability} includeTempleNimby={includeTempleNimby} weights={weights} cityId={cityId} showNationalScore={showNationalScore} />}

      <div className={styles.buildingDetailTableWrap} tabIndex={0} aria-label="成交明細表格捲動區">
        <table className={styles.buildingDetailTable}>
          <thead>
            <tr>
              <th scope="col">交易日</th>
              <th scope="col">樓層</th>
              <th scope="col">型態</th>
              <th scope="col">電梯</th>
              <th scope="col" className={styles.isNum}>總價（萬）</th>
              <th scope="col" className={styles.isNum}>單價（萬／坪）</th>
              <th scope="col" className={styles.isNum}>建坪</th>
              <th scope="col">格局</th>
              <th scope="col" className={styles.isNum}>屋齡</th>
              <th scope="col">車位</th>
              <th scope="col">交易性質</th>
            </tr>
          </thead>
          <tbody>
            {sortedTransactions.map((tx, idx) => {
              const outOfRange = Boolean(rangeFilterActive && searchFilter && !matchesSearchPrice(tx, searchFilter));
              const rowClass = [
                tx.special ? styles.isSpecialRow : '',
                outOfRange ? styles.isFilteredOut : '',
              ].filter(Boolean).join(' ') || undefined;
              return (
              <tr key={`${tx.date}-${tx.floor}-${tx.totalPriceWan}-${idx}`} className={rowClass}>
                <td className="is-nowrap is-num">{tx.date}</td>
                <td className={styles.isNowrap}>{formatFloorWithTotal(tx.floor, tx.totalFloors)}</td>
                <td className={styles.isNowrap} title={tx.buildingType}>
                  {BUILDING_CATEGORY_MAP[tx.buildingCategory ?? 'other']?.shortLabel ?? tx.buildingType}
                </td>
                <td className={styles.isNowrap}>{tx.hasElevator === true ? '有' : tx.hasElevator === false ? '無' : '—'}</td>
                <td className={`${styles.isNum} ${styles.isStrong}`}>{tx.totalPriceWan.toLocaleString('zh-TW', { maximumFractionDigits: 1 })}</td>
                <td className={`${styles.isNum} ${styles.isStrong}`}>{tx.unitPriceWan.toFixed(1)}</td>
                <td className={`${styles.isNum} ${styles.isNowrap}`}>{tx.areaPing !== null ? `${tx.areaPing.toFixed(1)} 坪` : '—'}</td>
                <td className={styles.isNowrap}>{tx.layout ? `${tx.layout.rooms} 房 ${tx.layout.halls} 廳 ${tx.layout.baths} 衛` : '—'}</td>
                <td className={`${styles.isNum} ${styles.isNowrap}`}>{tx.ageYears !== null ? `${tx.ageYears.toFixed(1)} 年` : '—'}</td>
                <td className={styles.isNowrap}>{tx.hasParking ? (tx.parkingType ?? '含車位') : '無'}</td>
                <td>
                  <span className={styles.txNatureCell}>
                    {outOfRange && (
                      <span className={styles.txOutOfRangeBadge}>不在篩選範圍</span>
                    )}
                    {tx.special && (
                      <span className={styles.txSpecialBadge}>特殊交易，可能偏離市價</span>
                    )}
                    {tx.tags?.map((tag) => (
                      <span key={tag} className={styles.txInfoTag}>{tag}</span>
                    ))}
                    {!outOfRange && !tx.special && (!tx.tags || tx.tags.length === 0) && (
                      <span className={styles.txNormalTag}>一般</span>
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

      <footer className={styles.buildingDetailFooter}>
        <span className={styles.buildingDetailSummary}>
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
        <span className={styles.buildingDetailDisclaimer}>按 Esc 關閉 · 資料僅供參考</span>
      </footer>
    </section>
  );
}

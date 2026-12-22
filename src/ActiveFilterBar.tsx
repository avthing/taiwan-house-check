import styles from './ActiveFilterBar.module.css';
import { BUILDING_CATEGORY_MAP } from './buildingPointsTypes';
import { ALL_BUILDING_CATEGORIES, formatPriceRangeLabel, formatRangeLabel, isCategoryFilterActive } from './priceFilter';
import { formatUnknownAgeNotice, hasBuildingAgeCondition, readAgeSelection, SEISMIC_OPTIONS } from './buildingAgeFilter';
import { createDefaultSearchFilter, isSearchFilterActive, searchFilterAgeCriteria } from './searchFilter';
import { roomLabel } from './searchFilter';
import { EMBEDDED_FACILITY_LABELS } from './livabilityConditions';
import type { BuildingSearchFilterState } from './searchFilter';

export type ActiveFilterBarProps = {
  filter: BuildingSearchFilterState;
  matchedBuildingCount: number;
  matchedTransactionCount: number;
  loadingAllDistricts: boolean;
  onChange: (next: BuildingSearchFilterState) => void;
  excludedUnknownAgeCount?: number;
  onClearAll?: () => void;
};

/** 地圖上方常駐的「目前篩選」浮動標籤列（抽屜收合時亦可見，4d）。 */
export function ActiveFilterBar({
  filter,
  matchedBuildingCount,
  matchedTransactionCount,
  loadingAllDistricts,
  onChange,
  excludedUnknownAgeCount = 0,
  onClearAll,
}: ActiveFilterBarProps) {
  const totalLabel = formatPriceRangeLabel({ basis: 'total', minPrice: filter.totalMin, maxPrice: filter.totalMax, categories: [] });
  const unitLabel = formatPriceRangeLabel({ basis: 'unit', minPrice: filter.unitMin, maxPrice: filter.unitMax, categories: [] });
  const areaLabel = formatRangeLabel('權狀', '坪', filter.areaMin, filter.areaMax);
  const catActive = isCategoryFilterActive(filter);
  const ageActive = hasBuildingAgeCondition(searchFilterAgeCriteria(filter));
  if (!isSearchFilterActive(filter)) return null;

  const catLabels = filter.categories.map((c) => BUILDING_CATEGORY_MAP[c]?.shortLabel ?? c);
  const isEmpty = !loadingAllDistricts && matchedBuildingCount === 0;
  const { ageMin, ageMax, post921Only, newSeismic } = filter;
  const removeBound = (key: 'ageMin' | 'ageMax') => {
    const range = readAgeSelection({ ageMin, ageMax, [key]: null, ageRangeCustom: true });
    onChange({ ...filter, ...range, ageRangeCustom: range.ageRangeCustom });
  };
  const chips: { label: string; aria: string; remove: () => void }[] = [];
  if (totalLabel) {
    chips.push({ label: totalLabel, aria: `移除金額篩選：${totalLabel}`, remove: () => onChange({ ...filter, totalMin: null, totalMax: null }) });
  }
  if (unitLabel) {
    chips.push({ label: unitLabel, aria: `移除金額篩選：${unitLabel}`, remove: () => onChange({ ...filter, unitMin: null, unitMax: null }) });
  }
  if (areaLabel) {
    chips.push({ label: areaLabel, aria: `移除篩選：${areaLabel}`, remove: () => onChange({ ...filter, areaMin: null, areaMax: null }) });
  }
  if (filter.rooms.length > 0) {
    const label = `近一年有 ${filter.rooms.map(roomLabel).join('、')} 成交`;
    chips.push({ label, aria: `移除篩選：${label}`, remove: () => onChange({ ...filter, rooms: [] }) });
  }
  if (catActive) {
    chips.push({
      label: catLabels.length > 0 ? catLabels.join(' ') : '未選型態',
      aria: `移除房屋類型篩選：${catLabels.length > 0 ? catLabels.join('、') : '未選任何型態'}`,
      remove: () => onChange({ ...filter, categories: [...ALL_BUILDING_CATEGORIES] }),
    });
  }
  const ageChip = (label: string, remove: () => void) => chips.push({ label, aria: `移除篩選：${label}`, remove });
  if (ageMin != null) ageChip(`屋齡 ${ageMin} 年以上`, () => removeBound('ageMin'));
  if (ageMax != null) ageChip(`屋齡 ${ageMax} 年內`, () => removeBound('ageMax'));
  if (post921Only) ageChip(SEISMIC_OPTIONS[0].label, () => onChange({ ...filter, post921Only: false }));
  if (newSeismic) ageChip(SEISMIC_OPTIONS[1].label, () => onChange({ ...filter, newSeismic: false }));
  const chip = (label: string, remove: () => void) => chips.push({ label, aria: `移除篩選：${label}`, remove });
  if (filter.minScore !== null) chip(`環境評分 ≥ ${filter.minScore} 分`, () => onChange({ ...filter, minScore: null }));
  if (filter.hasManagementOnly) chip('有管理組織', () => onChange({ ...filter, hasManagementOnly: false }));
  if (filter.mrtMaxM !== null) chip(`捷運 ${filter.mrtMaxM} 公尺內`, () => onChange({ ...filter, mrtMaxM: null }));
  if (filter.busMaxM !== null) chip(`公車 ${filter.busMaxM} 公尺內`, () => onChange({ ...filter, busMaxM: null }));
  for (const facility of filter.facilities) {
    chip(
      `${EMBEDDED_FACILITY_LABELS[facility]} ${filter.facilityDistanceM} 公尺內`,
      () => onChange({ ...filter, facilities: filter.facilities.filter((id) => id !== facility) }),
    );
  }
  if (filter.excludeNimby) chip('避開嫌惡設施', () => onChange({ ...filter, excludeNimby: false }));
  if (filter.excludeHazard) chip('避開災害高風險區', () => onChange({ ...filter, excludeHazard: false }));

  return (
    <div
      className={`${styles.activeFilterBar}${isEmpty ? ` ${styles.isEmpty}` : ''}`}
      role="region"
      aria-label="目前篩選條件"
    >
      <div className={styles.activeFilterChips}>
        {chips.map(({ label, aria, remove }) => (
          <button key={label} type="button" className={styles.filterChip} aria-label={aria} onClick={remove}>
            <span>{label}</span>
            <span className={styles.filterChipX} aria-hidden="true">✕</span>
          </button>
        ))}

        <span className={styles.filterMatchSummary}>
          {loadingAllDistricts
            ? '計算中…'
            : `符合 ${matchedBuildingCount.toLocaleString('zh-TW')} 棟／${matchedTransactionCount.toLocaleString('zh-TW')} 筆`}
        </span>

        <button
          type="button"
          className={styles.filterClearAllBtn}
          onClick={onClearAll ?? (() => onChange(createDefaultSearchFilter()))}
        >
          清除全部
        </button>
      </div>

      {ageActive && !loadingAllDistricts && (
        <p className={styles.unknownAgeNotice} role="status">{formatUnknownAgeNotice(excludedUnknownAgeCount)}</p>
      )}

      {isEmpty && (
        <p className={styles.filterEmptyWarning} role="status">
          目前篩選條件下沒有符合的成交，請放寬條件
        </p>
      )}
    </div>
  );
}

import styles from './ActiveFilterBar.module.css';
import { BUILDING_CATEGORY_MAP } from './buildingPointsTypes';
import {
  ALL_BUILDING_CATEGORIES,
  createDefaultPriceFilter,
  formatPriceRangeLabel,
  isCategoryFilterActive,
  isPriceFilterActive,
} from './priceFilter';
import type { PriceFilterState } from './priceFilter';
import { formatUnknownAgeNotice, hasBuildingAgeCondition, readAgeSelection, SEISMIC_OPTIONS } from './buildingAgeFilter';
import { searchFilterAgeCriteria } from './searchFilter';
import type { BuildingSearchFilterState } from './searchFilter';

export type ActiveFilterBarProps = {
  filter: PriceFilterState;
  matchedBuildingCount: number;
  matchedTransactionCount: number;
  loadingAllDistricts: boolean;
  onChange: (next: PriceFilterState) => void;
  searchFilter?: BuildingSearchFilterState;
  excludedUnknownAgeCount?: number;
  onSearchFilterChange?: (next: BuildingSearchFilterState) => void;
  onClearAll?: () => void;
};

/** 地圖上方常駐的「目前篩選」浮動標籤列（抽屜收合時亦可見，4d）。 */
export function ActiveFilterBar({
  filter,
  matchedBuildingCount,
  matchedTransactionCount,
  loadingAllDistricts,
  onChange,
  searchFilter,
  excludedUnknownAgeCount = 0,
  onSearchFilterChange,
  onClearAll,
}: ActiveFilterBarProps) {
  const ageActive = searchFilter !== undefined && hasBuildingAgeCondition(searchFilterAgeCriteria(searchFilter));
  if (!isPriceFilterActive(filter) && !ageActive) return null;

  const priceLabel = formatPriceRangeLabel(filter);
  const catActive = isCategoryFilterActive(filter);
  const catLabels = filter.categories.map((c) => BUILDING_CATEGORY_MAP[c]?.shortLabel ?? c);
  const isEmpty = !loadingAllDistricts && matchedBuildingCount === 0;
  const ageChips: { label: string; remove: () => void }[] = [];
  if (searchFilter) {
    const { ageMin, ageMax, post921Only, newSeismic } = searchFilter;
    const removeBound = (key: 'ageMin' | 'ageMax') => {
      const range = readAgeSelection({ ageMin, ageMax, [key]: null, ageRangeCustom: true });
      onSearchFilterChange?.({ ...searchFilter, ...range, ageRangeCustom: range.ageRangeCustom });
    };
    if (ageMin != null) ageChips.push({ label: `屋齡 ${ageMin} 年以上`, remove: () => removeBound('ageMin') });
    if (ageMax != null) ageChips.push({ label: `屋齡 ${ageMax} 年內`, remove: () => removeBound('ageMax') });
    if (post921Only) ageChips.push({ label: SEISMIC_OPTIONS[0].label, remove: () => onSearchFilterChange?.({ ...searchFilter, post921Only: false }) });
    if (newSeismic) ageChips.push({ label: SEISMIC_OPTIONS[1].label, remove: () => onSearchFilterChange?.({ ...searchFilter, newSeismic: false }) });
  }

  return (
    <div
      className={`${styles.activeFilterBar}${isEmpty ? ` ${styles.isEmpty}` : ''}`}
      role="region"
      aria-label="目前篩選條件"
    >
      <div className={styles.activeFilterChips}>
        {priceLabel && (
          <button
            type="button"
            className={styles.filterChip}
            aria-label={`移除金額篩選：${priceLabel}`}
            onClick={() => onChange({ ...filter, minPrice: null, maxPrice: null })}
          >
            <span>{priceLabel}</span>
            <span className={styles.filterChipX} aria-hidden="true">✕</span>
          </button>
        )}

        {catActive && (
          <button
            type="button"
            className={styles.filterChip}
            aria-label={`移除房屋類型篩選：${catLabels.length > 0 ? catLabels.join('、') : '未選任何型態'}`}
            onClick={() => onChange({ ...filter, categories: [...ALL_BUILDING_CATEGORIES] })}
          >
            <span>{catLabels.length > 0 ? catLabels.join(' ') : '未選型態'}</span>
            <span className={styles.filterChipX} aria-hidden="true">✕</span>
          </button>
        )}

        {ageChips.map(({ label, remove }) => (
          <button key={label} type="button" className={styles.filterChip} aria-label={`移除篩選：${label}`} onClick={remove}>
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
          onClick={onClearAll ?? (() => onChange(createDefaultPriceFilter()))}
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

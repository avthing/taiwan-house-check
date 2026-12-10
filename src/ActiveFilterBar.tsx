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

export type ActiveFilterBarProps = {
  filter: PriceFilterState;
  matchedBuildingCount: number;
  matchedTransactionCount: number;
  loadingAllDistricts: boolean;
  onChange: (next: PriceFilterState) => void;
};

/** 地圖上方常駐的「目前篩選」浮動標籤列（抽屜收合時亦可見，4d）。 */
export function ActiveFilterBar({
  filter,
  matchedBuildingCount,
  matchedTransactionCount,
  loadingAllDistricts,
  onChange,
}: ActiveFilterBarProps) {
  if (!isPriceFilterActive(filter)) return null;

  const priceLabel = formatPriceRangeLabel(filter);
  const catActive = isCategoryFilterActive(filter);
  const catLabels = filter.categories.map((c) => BUILDING_CATEGORY_MAP[c]?.shortLabel ?? c);
  const isEmpty = !loadingAllDistricts && matchedBuildingCount === 0;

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

        <span className={styles.filterMatchSummary}>
          {loadingAllDistricts
            ? '計算中…'
            : `符合 ${matchedBuildingCount.toLocaleString('zh-TW')} 棟／${matchedTransactionCount.toLocaleString('zh-TW')} 筆`}
        </span>

        <button
          type="button"
          className={styles.filterClearAllBtn}
          onClick={() => onChange(createDefaultPriceFilter())}
        >
          清除全部
        </button>
      </div>

      {isEmpty && (
        <p className={styles.filterEmptyWarning} role="status">
          目前篩選條件下沒有符合的成交，請放寬條件
        </p>
      )}
    </div>
  );
}

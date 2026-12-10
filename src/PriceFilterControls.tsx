import { useState } from 'react';
import styles from './PriceFilterControls.module.css';
import { BUILDING_CATEGORY_LIST } from './buildingPointsTypes';
import type { BuildingCategory } from './buildingPointsTypes';
import {
  ALL_BUILDING_CATEGORIES,
  PRICE_SLIDER_BOUNDS,
  TOTAL_PRICE_PRESETS,
  UNIT_PRICE_PRESETS,
  createDefaultPriceFilter,
  isPriceFilterActive,
  validatePriceRange,
} from './priceFilter';
import type { PriceFilterBasis, PriceFilterState } from './priceFilter';

export type PriceFilterControlsProps = {
  filter: PriceFilterState;
  categoryCounts: Readonly<Record<BuildingCategory, number>>;
  loadingAllDistricts?: boolean;
  tabIndex?: number;
  onChange: (next: PriceFilterState) => void;
};

/** 嵌於「逐棟成交」圖層項目內的金額範圍與房屋類型篩選控制項（4d）。 */
export function PriceFilterControls({
  filter,
  categoryCounts,
  loadingAllDistricts = false,
  tabIndex,
  onChange,
}: PriceFilterControlsProps) {
  const [validationError, setValidationError] = useState<string | null>(null);
  const bounds = PRICE_SLIDER_BOUNDS[filter.basis];
  const presets = filter.basis === 'total' ? TOTAL_PRICE_PRESETS : UNIT_PRICE_PRESETS;
  const active = isPriceFilterActive(filter);

  const sliderMinVal = filter.minPrice ?? bounds.min;
  const sliderMaxVal = filter.maxPrice ?? bounds.max;
  const minPct = Math.min(100, Math.max(0, ((sliderMinVal - bounds.min) / (bounds.max - bounds.min)) * 100));
  const maxPct = Math.min(100, Math.max(0, ((sliderMaxVal - bounds.min) / (bounds.max - bounds.min)) * 100));

  function handleBasisChange(nextBasis: PriceFilterBasis) {
    if (nextBasis === filter.basis) return;
    setValidationError(null);
    onChange({
      ...filter,
      basis: nextBasis,
      minPrice: null,
      maxPrice: null,
    });
  }

  function applyRange(minVal: number | null, maxVal: number | null) {
    const err = validatePriceRange(minVal, maxVal);
    if (err) {
      setValidationError(err);
      return;
    }
    setValidationError(null);
    onChange({ ...filter, minPrice: minVal, maxPrice: maxVal });
  }

  function handleMinInputChange(raw: string) {
    if (raw.trim() === '') {
      applyRange(null, filter.maxPrice);
      return;
    }
    const parsed = Number(raw);
    if (!Number.isFinite(parsed) || parsed < 0) {
      setValidationError('請輸入 0 以上的有效數字。');
      return;
    }
    if (filter.maxPrice !== null && parsed > filter.maxPrice) {
      setValidationError('最低金額不可大於最高金額。');
      return;
    }
    applyRange(parsed, filter.maxPrice);
  }

  function handleMaxInputChange(raw: string) {
    if (raw.trim() === '') {
      applyRange(filter.minPrice, null);
      return;
    }
    const parsed = Number(raw);
    if (!Number.isFinite(parsed) || parsed < 0) {
      setValidationError('請輸入 0 以上的有效數字。');
      return;
    }
    if (filter.minPrice !== null && parsed < filter.minPrice) {
      setValidationError('最高金額不可小於最低金額。');
      return;
    }
    applyRange(filter.minPrice, parsed);
  }

  function handleSliderMinChange(val: number) {
    const clamped = filter.maxPrice !== null ? Math.min(val, filter.maxPrice) : val;
    setValidationError(null);
    onChange({
      ...filter,
      minPrice: clamped <= bounds.min ? null : clamped,
    });
  }

  function handleSliderMaxChange(val: number) {
    const clamped = filter.minPrice !== null ? Math.max(val, filter.minPrice) : val;
    setValidationError(null);
    onChange({
      ...filter,
      maxPrice: clamped >= bounds.max ? null : clamped,
    });
  }

  function toggleCategory(cat: BuildingCategory) {
    const set = new Set(filter.categories);
    if (set.has(cat)) set.delete(cat);
    else set.add(cat);
    const ordered = ALL_BUILDING_CATEGORIES.filter((c) => set.has(c));
    onChange({ ...filter, categories: ordered });
  }

  function handleReset() {
    setValidationError(null);
    onChange(createDefaultPriceFilter());
  }

  const selectedSet = new Set(filter.categories);

  return (
    <div className={styles.priceFilterBox} aria-label="金額範圍與房屋類型篩選">
      <div className={styles.priceFilterHeader}>
        <span className={styles.priceFilterTitle}>條件篩選</span>
        {active && (
          <button
            type="button"
            className={styles.priceFilterResetBtn}
            tabIndex={tabIndex}
            onClick={handleReset}
          >
            重設篩選
          </button>
        )}
      </div>

      {/* 1. 金額基準切換：總價｜單價 */}
      <div className={styles.filterRow}>
        <span className={styles.filterSublabel}>金額基準：</span>
        <div className="layer-mode-group" role="radiogroup" aria-label="篩選金額基準">
          <button
            type="button"
            role="radio"
            aria-checked={filter.basis === 'total'}
            className={`layer-mode-btn${filter.basis === 'total' ? ' is-active' : ''}`}
            tabIndex={tabIndex}
            onClick={() => handleBasisChange('total')}
          >
            總價
          </button>
          <button
            type="button"
            role="radio"
            aria-checked={filter.basis === 'unit'}
            className={`layer-mode-btn${filter.basis === 'unit' ? ' is-active' : ''}`}
            tabIndex={tabIndex}
            onClick={() => handleBasisChange('unit')}
          >
            單價
          </button>
        </div>
      </div>

      {/* 2. 快速選項 */}
      <div className={styles.filterPresets} role="group" aria-label="快速金額範圍">
        {presets.map((preset) => {
          const isSelected = filter.minPrice === preset.minPrice && filter.maxPrice === preset.maxPrice;
          return (
            <button
              key={preset.id}
              type="button"
              className={`${styles.filterPresetBtn}${isSelected ? ` ${styles.isActive}` : ''}`}
              aria-pressed={isSelected}
              tabIndex={tabIndex}
              onClick={() => {
                if (isSelected) applyRange(null, null);
                else applyRange(preset.minPrice, preset.maxPrice);
              }}
            >
              {preset.label}
            </button>
          );
        })}
      </div>

      {/* 3. 雙把手範圍滑桿 */}
      <div className={styles.dualSliderWrap}>
        <div className={styles.dualSliderTrack} aria-hidden="true">
          <div
            className={styles.dualSliderFill}
            style={{ left: `${minPct}%`, width: `${Math.max(0, maxPct - minPct)}%` }}
          />
        </div>
        <input
          type="range"
          role="slider"
          className={styles.dualSliderInput}
          aria-label={`最低${filter.basis === 'total' ? '總價（萬元）' : '單價（萬元每坪）'}`}
          aria-valuemin={bounds.min}
          aria-valuemax={bounds.max}
          aria-valuenow={sliderMinVal}
          min={bounds.min}
          max={bounds.max}
          step={bounds.step}
          value={Math.min(bounds.max, sliderMinVal)}
          tabIndex={tabIndex}
          onChange={(e) => handleSliderMinChange(Number(e.target.value))}
        />
        <input
          type="range"
          role="slider"
          className={styles.dualSliderInput}
          aria-label={`最高${filter.basis === 'total' ? '總價（萬元）' : '單價（萬元每坪）'}`}
          aria-valuemin={bounds.min}
          aria-valuemax={bounds.max}
          aria-valuenow={sliderMaxVal}
          min={bounds.min}
          max={bounds.max}
          step={bounds.step}
          value={Math.min(bounds.max, sliderMaxVal)}
          tabIndex={tabIndex}
          onChange={(e) => handleSliderMaxChange(Number(e.target.value))}
        />
      </div>

      {/* 4. 最小／最大數字輸入＋上限不限 */}
      <div className={styles.filterNumInputs}>
        <label className={styles.filterNumField}>
          <span>最低</span>
          <input
            type="number"
            inputMode="numeric"
            min={0}
            step={bounds.step}
            placeholder="0"
            value={filter.minPrice ?? ''}
            aria-label={`輸入最低${filter.basis === 'total' ? '總價' : '單價'}`}
            tabIndex={tabIndex}
            onChange={(e) => handleMinInputChange(e.target.value)}
          />
        </label>
        <span className={styles.filterNumSep} aria-hidden="true">～</span>
        <label className={styles.filterNumField}>
          <span>最高</span>
          <input
            type="number"
            inputMode="numeric"
            min={0}
            step={bounds.step}
            placeholder="不限"
            value={filter.maxPrice ?? ''}
            aria-label={`輸入最高${filter.basis === 'total' ? '總價' : '單價'}`}
            tabIndex={tabIndex}
            onChange={(e) => handleMaxInputChange(e.target.value)}
          />
        </label>
        <span className={styles.filterNumUnit}>{bounds.unit}</span>
      </div>

      <label className={styles.filterUnlimitedCheck}>
        <input
          type="checkbox"
          checked={filter.maxPrice === null}
          tabIndex={tabIndex}
          onChange={(e) => {
            if (e.target.checked) applyRange(filter.minPrice, null);
            else applyRange(filter.minPrice, filter.basis === 'total' ? 3000 : 105);
          }}
        />
        <span>上限不限</span>
      </label>

      {validationError && (
        <p className={styles.filterErrorMsg} role="alert">{validationError}</p>
      )}

      {/* 5. 房屋類型多選（附型態 SVG 與目前資料棟數） */}
      <div className={styles.filterCategories} role="group" aria-label="房屋類型多選">
        <div className={styles.filterSublabel}>房屋類型（棟層級）：</div>
        <div className={styles.filterCategoryGrid}>
          {BUILDING_CATEGORY_LIST.map((cat) => {
            const checked = selectedSet.has(cat.id);
            const count = categoryCounts[cat.id] ?? 0;
            return (
              <label key={cat.id} className={`${styles.filterCatOption}${checked ? ` ${styles.isChecked}` : ''}`}>
                <input
                  type="checkbox"
                  checked={checked}
                  tabIndex={tabIndex}
                  onChange={() => toggleCategory(cat.id)}
                />
                <svg viewBox="0 0 16 16" width="12" height="12" aria-hidden="true" className={styles.filterCatSvg}>
                  <path d={cat.svgPath} fill="currentColor" />
                </svg>
                <span className={styles.filterCatName}>{cat.shortLabel}</span>
                <span className={styles.filterCatCount}>({count.toLocaleString('zh-TW')})</span>
              </label>
            );
          })}
        </div>
      </div>

      {loadingAllDistricts && (
        <p className={styles.filterLoadingNote} role="status">正在載入臺北市 12 區資料以重算篩選統計…</p>
      )}
    </div>
  );
}

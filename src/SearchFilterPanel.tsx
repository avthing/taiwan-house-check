import { useEffect, useRef, useState } from 'react';
import { PRICE_SLIDER_BOUNDS } from './priceFilter';
import { validateSearchFilter } from './searchFilter';
import type { BuildingSearchFilterState } from './searchFilter';

export type SearchFilterPanelProps = {
  open: boolean;
  cityName: string;
  /** 目前城市是否有逐棟成交資料（基隆無逐棟資料時為 false，篩選區塊停用並顯示說明）。 */
  pricePointsAvailable: boolean;
  /** 地址搜尋區塊（既有離線門牌搜尋元件，由 TaipeiMap 以 slot 傳入）。 */
  addressSearchSlot?: React.ReactNode;
  filter: BuildingSearchFilterState;
  matchedBuildingCount: number;
  totalBuildingCount: number;
  loadingAllDistricts?: boolean;
  onFilterChange: (next: BuildingSearchFilterState) => void;
  /** 清除全部篩選（含圖層面板內的金額／類型篩選，一併回到預設）。 */
  onClearAll: () => void;
  /** 是否無任何篩選可清除（面板與圖層面板篩選皆未啟用時停用清除鈕）。 */
  clearDisabled?: boolean;
  onClose: () => void;
};

type RangeKeys = 'unit' | 'total';

const RANGE_META: Record<RangeKeys, { label: string; unit: string; minKey: 'unitMin' | 'totalMin'; maxKey: 'unitMax' | 'totalMax' }> = {
  unit: { label: '單價', unit: '萬／坪', minKey: 'unitMin', maxKey: 'unitMax' },
  total: { label: '總價', unit: '萬', minKey: 'totalMin', maxKey: 'totalMax' },
};

function RangeControl({
  rangeKey,
  filter,
  disabled,
  onChange,
  onError,
}: {
  rangeKey: RangeKeys;
  filter: BuildingSearchFilterState;
  disabled: boolean;
  onChange: (next: BuildingSearchFilterState) => void;
  onError: (message: string | null) => void;
}) {
  const meta = RANGE_META[rangeKey];
  const bounds = PRICE_SLIDER_BOUNDS[rangeKey];
  const minVal = filter[meta.minKey];
  const maxVal = filter[meta.maxKey];

  function apply(nextMin: number | null, nextMax: number | null) {
    const next = { ...filter, [meta.minKey]: nextMin, [meta.maxKey]: nextMax };
    const err = validateSearchFilter(next);
    if (err) {
      onError(err);
      return;
    }
    onError(null);
    onChange(next);
  }

  function handleInput(which: 'min' | 'max', raw: string) {
    if (raw.trim() === '') {
      apply(which === 'min' ? null : minVal, which === 'max' ? null : maxVal);
      return;
    }
    const parsed = Number(raw);
    if (!Number.isFinite(parsed) || parsed < 0) {
      onError('請輸入 0 以上的有效數字。');
      return;
    }
    apply(which === 'min' ? parsed : minVal, which === 'max' ? parsed : maxVal);
  }

  return (
    <div className="search-filter-range">
      <div className="search-filter-range-head">
        <span className="search-filter-range-label">{meta.label}（{meta.unit}）</span>
      </div>
      <div className="search-filter-range-inputs">
        <input
          type="number"
          inputMode="numeric"
          min={0}
          aria-label={`${meta.label}下限`}
          placeholder="不限"
          disabled={disabled}
          value={minVal ?? ''}
          onChange={(e) => handleInput('min', e.target.value)}
        />
        <span aria-hidden="true">–</span>
        <input
          type="number"
          inputMode="numeric"
          min={0}
          aria-label={`${meta.label}上限`}
          placeholder="不限"
          disabled={disabled}
          value={maxVal ?? ''}
          onChange={(e) => handleInput('max', e.target.value)}
        />
      </div>
      <div className="search-filter-range-sliders">
        <input
          type="range"
          aria-label={`${meta.label}下限滑桿`}
          min={bounds.min}
          max={bounds.max}
          step={bounds.step}
          disabled={disabled}
          value={minVal ?? bounds.min}
          onChange={(e) => {
            const v = Number(e.target.value);
            apply(v <= bounds.min ? null : v, maxVal !== null && v > maxVal ? v : maxVal);
          }}
        />
        <input
          type="range"
          aria-label={`${meta.label}上限滑桿`}
          min={bounds.min}
          max={bounds.max}
          step={bounds.step}
          disabled={disabled}
          value={maxVal ?? bounds.max}
          onChange={(e) => {
            const v = Number(e.target.value);
            apply(minVal !== null && v < minVal ? v : minVal, v >= bounds.max ? null : v);
          }}
        />
      </div>
    </div>
  );
}

/**
 * 左側「搜尋與篩選」面板：地址搜尋＋房價（單價／總價 AND）＋環境評分下限＋建物條件。
 * 篩選作用於逐棟成交圖層；行政區圖層不套用。基隆無逐棟資料時篩選區塊停用。
 */
export function SearchFilterPanel({
  open,
  cityName,
  pricePointsAvailable,
  addressSearchSlot,
  filter,
  matchedBuildingCount,
  totalBuildingCount,
  loadingAllDistricts = false,
  onFilterChange,
  onClearAll,
  clearDisabled = false,
  onClose,
}: SearchFilterPanelProps) {
  const [validationError, setValidationError] = useState<string | null>(null);
  const panelRef = useRef<HTMLElement>(null);

  useEffect(() => {
    const el = panelRef.current;
    if (!el) return;
    if (open) el.removeAttribute('inert');
    else el.setAttribute('inert', '');
  }, [open ]);

  useEffect(() => {
    if (!open) return;
    function onKeyDown(e: KeyboardEvent) {
      if (e.key === 'Escape') onClose();
    }
    window.addEventListener('keydown', onKeyDown);
    return () => window.removeEventListener('keydown', onKeyDown);
  }, [open, onClose]);

  function handleScoreChange(raw: number | null) {
    const next = { ...filter, minScore: raw === null || raw <= 0 ? null : Math.min(100, raw) };
    const err = validateSearchFilter(next);
    if (err) {
      setValidationError(err);
      return;
    }
    setValidationError(null);
    onFilterChange(next);
  }

  return (
    <aside
      ref={panelRef}
      className={`search-filter-panel${open ? ' is-open' : ' is-closed'}`}
      aria-label="搜尋與篩選"
      aria-hidden={!open}
    >
      <div className="search-filter-panel-header">
        <h2 className="search-filter-panel-title">搜尋與篩選</h2>
        <button type="button" className="drawer-close-btn" aria-label="關閉搜尋與篩選" onClick={onClose}>
          關閉
        </button>
      </div>

      <div className="search-filter-panel-body">
        <section className="search-filter-section" aria-label="地址搜尋">
          <h3 className="search-filter-section-title">地址搜尋</h3>
          {addressSearchSlot}
        </section>

        {!pricePointsAvailable && (
          <p className="search-filter-unavailable" role="note">
            {cityName}目前無逐棟成交資料，房價／評分／建物條件篩選停用；地址搜尋依該市門牌資料提供情形為準。
          </p>
        )}

        <fieldset className="search-filter-fieldset" disabled={!pricePointsAvailable}>
          <section className="search-filter-section" aria-label="房價篩選">
            <h3 className="search-filter-section-title">房價</h3>
            <RangeControl rangeKey="unit" filter={filter} disabled={!pricePointsAvailable} onChange={onFilterChange} onError={setValidationError} />
            <RangeControl rangeKey="total" filter={filter} disabled={!pricePointsAvailable} onChange={onFilterChange} onError={setValidationError} />
            <p className="search-filter-hint">單價與總價同時生效（兩者皆符合才顯示）。</p>
          </section>

          <section className="search-filter-section" aria-label="環境評分篩選">
            <h3 className="search-filter-section-title">環境評分</h3>
            <div className="search-filter-range">
              <div className="search-filter-range-head">
                <span className="search-filter-range-label">總分下限</span>
                <span className="search-filter-score-value">{filter.minScore !== null ? `≥ ${filter.minScore} 分` : '不限'}</span>
              </div>
              <div className="search-filter-range-sliders">
                <input
                  type="range"
                  aria-label="評分下限滑桿"
                  min={0}
                  max={100}
                  step={1}
                  disabled={!pricePointsAvailable}
                  value={filter.minScore ?? 0}
                  onChange={(e) => handleScoreChange(Number(e.target.value))}
                />
              </div>
              <p className="search-filter-hint">以目前顯示中的分數版本篩選（跟隨設定頁的寺廟計分開關）。</p>
            </div>
          </section>

          <section className="search-filter-section" aria-label="建物條件篩選">
            <h3 className="search-filter-section-title">建物條件</h3>
            <label className="search-filter-check">
              <input
                type="checkbox"
                checked={filter.post921Only}
                disabled={!pricePointsAvailable}
                onChange={(e) => onFilterChange({ ...filter, post921Only: e.target.checked })}
              />
              <span>921 後建築（建築完成年月在 1999 年 9 月 21 日之後）</span>
            </label>
            <label className="search-filter-check">
              <input
                type="checkbox"
                checked={filter.hasManagementOnly}
                disabled={!pricePointsAvailable}
                onChange={(e) => onFilterChange({ ...filter, hasManagementOnly: e.target.checked })}
              />
              <span>有管理組織</span>
            </label>
          </section>
        </fieldset>

        {validationError && (
          <p className="search-filter-error" role="alert">{validationError}</p>
        )}
      </div>

      <div className="search-filter-panel-footer">
        <p className="search-filter-count" aria-live="polite">
          {pricePointsAvailable
            ? (loadingAllDistricts ? '資料載入中…' : `顯示 ${matchedBuildingCount.toLocaleString('zh-TW')}／${totalBuildingCount.toLocaleString('zh-TW')} 棟`)
            : '無逐棟資料'}
        </p>
        <button
          type="button"
          className="search-filter-clear-btn"
          disabled={clearDisabled}
          onClick={() => {
            setValidationError(null);
            onClearAll();
          }}
        >
          清除全部篩選
        </button>
      </div>
    </aside>
  );
}

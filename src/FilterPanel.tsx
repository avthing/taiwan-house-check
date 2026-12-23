import { useEffect, useId, useState } from 'react';
import type { ChangeEvent, KeyboardEvent, ReactNode } from 'react';
import styles from './FilterPanel.module.css';
import { BUILDING_CATEGORY_LIST } from './buildingPointsTypes';
import { CITY_CONFIGS } from './cityConfig';
import { validateFinderCriteria } from './conditionFinder';
import type { FinderCriteria, FinderResultItem } from './conditionFinder';
import type { FinderLoadProgress, FinderSearchOutcome } from './conditionFinderData';
import {
  AGE_PRESETS,
  MAX_AGE_BOUND,
  SEISMIC_OPTIONS,
  matchesAgeRangePreset,
  validateAgeRange,
} from './buildingAgeFilter';
import { escapePriority, useEscapeLayer } from './escapeLayers';
import { FinderResults } from './FinderResults';
import type { FinderStatus } from './FinderResults';
import { FINDER_FACILITY_LIST } from './livabilityConditions';
import { MultiSelect } from './MultiSelect';
import { ROOM_OPTIONS, roomLabel } from './searchFilter';
import type { UiMode } from './modePreference';
import {
  ALL_BUILDING_CATEGORIES,
  AREA_PRESETS,
  PRICE_SLIDER_BOUNDS,
  TOTAL_PRICE_PRESETS,
  UNIT_PRICE_PRESETS,
  isCategoryFilterActive,
} from './priceFilter';
import type { PriceQuickPreset } from './priceFilter';
import { validateSearchFilter } from './searchFilter';
import type { BuildingSearchFilterState } from './searchFilter';

export type FilterPanelProps = {
  mode: UiMode;
  cityName: string;
  /** 目前城市是否有逐棟成交資料（基隆沒有時，條件區停用並顯示說明）。 */
  pricePointsAvailable: boolean;
  /** 有勾幾房但載入的資料沒有格局欄位（舊資料包）。 */
  layoutMissing?: boolean;
  /** 周邊地點資料載入中或失敗的提示。 */
  facilityNotice?: string | null;
  filter: BuildingSearchFilterState;
  onFilterChange: (next: BuildingSearchFilterState) => void;
  onClearAll: () => void;
  clearDisabled: boolean;
  matchedBuildingCount: number;
  totalBuildingCount: number;
  loadingAllDistricts?: boolean;
  /** 搜尋範圍（只影響「推薦前 10 名」，不影響地圖）。 */
  finderCities: string[];
  onFinderCitiesChange: (next: string[]) => void;
  /** 由篩選導出的推薦條件。 */
  criteria: FinderCriteria;
  /** 產生目前結果的那組條件（與 criteria 不同表示結果是舊條件算的）。 */
  status: FinderStatus;
  progress: FinderLoadProgress | null;
  results: FinderResultItem[];
  outcome: FinderSearchOutcome | null;
  error: string | null;
  selectedRank: number | null;
  onSearch: (criteria: FinderCriteria) => void;
  onCancel: () => void;
  onClearResults: () => void;
  onSelectResult: (item: FinderResultItem) => void;
};

const MRT_OPTIONS = [300, 500, 800, 1000];
const BUS_OPTIONS = [100, 300, 500];
const SCORE_OPTIONS = [60, 70, 80];
const FACILITY_DISTANCE_OPTIONS = [300, 500, 800, 1000];

const CITY_OPTIONS = CITY_CONFIGS.map((city) => ({
  value: city.id,
  label: city.name,
  hint: city.id === 'keelung' ? '無逐棟資料' : undefined,
}));
const CATEGORY_OPTIONS = BUILDING_CATEGORY_LIST.map((c) => ({ value: c.id, label: c.shortLabel }));
const ROOM_SELECT_OPTIONS = ROOM_OPTIONS.map((n) => ({ value: String(n), label: roomLabel(n) }));
const FACILITY_OPTIONS = FINDER_FACILITY_LIST.map(({ id, label }) => ({ value: id, label }));

/** 數字下拉：固定選項，外加「目前值不在固定選項內」（來自網址或舊存檔）的那一項。 */
function numberOptions(fixed: readonly number[], current: number | null, format: (n: number) => string) {
  const values = current !== null && !fixed.includes(current) ? [...fixed, current].sort((a, b) => a - b) : fixed;
  return values.map((n) => ({ value: String(n), label: format(n) }));
}

function Row({ label, htmlFor, infoButton, children }: { label: string; htmlFor?: string; infoButton?: ReactNode; children: ReactNode }) {
  return (
    <div className={styles.row}>
      <div className={styles.rowLabel}>
        <label htmlFor={htmlFor}>{label}</label>
        {infoButton}
      </div>
      <div className={styles.rowControl}>{children}</div>
    </div>
  );
}

/** 區塊標題＋「ⓘ」：說明文字預設收起，有人點開才出現（Esc 先關說明）。 */
function SectionTitle({ title, info }: { title: string; info: string }) {
  const [infoOpen, setInfoOpen] = useState(false);
  const infoId = useId();
  useEscapeLayer(escapePriority.popover, infoOpen, () => setInfoOpen(false));
  return (
    <>
      <div className={styles.titleRow}>
        <h3 className={styles.sectionTitle}>{title}</h3>
        <button
          type="button"
          className={styles.infoBtn}
          aria-label={`說明：${title}`}
          aria-expanded={infoOpen}
          aria-controls={infoOpen ? infoId : undefined}
          onClick={() => setInfoOpen((v) => !v)}
        >
          ⓘ
        </button>
      </div>
      {infoOpen && <p id={infoId} className={styles.infoText}>{info}</p>}
    </>
  );
}

function useRowInfo(label: string, info?: string) {
  const [infoOpen, setInfoOpen] = useState(false);
  const infoId = useId();
  useEscapeLayer(escapePriority.popover, infoOpen, () => setInfoOpen(false));
  const button = info && (
    <button
      type="button"
      className={styles.infoBtn}
      aria-label={`說明：${label}`}
      aria-expanded={infoOpen}
      aria-controls={infoOpen ? infoId : undefined}
      onClick={() => setInfoOpen((v) => !v)}
    >
      ⓘ
    </button>
  );
  const text = info && infoOpen && <p id={infoId} className={styles.infoText}>{info}</p>;
  return { button, text };
}

function Switch({ label, checked, onChange, info, disabled }: {
  label: string;
  checked: boolean;
  onChange: (next: boolean) => void;
  /** 說明文字：收在「ⓘ」裡，點開才看到。 */
  info?: string;
  disabled?: boolean;
}) {
  const { button, text } = useRowInfo(label, info);
  return (
    <div className={styles.switchBlock}>
      <div className={styles.switchRow}>
        <label className={styles.switchLabel}>
          <input
            type="checkbox"
            role="switch"
            checked={checked}
            disabled={disabled}
            onChange={(e) => onChange(e.target.checked)}
          />
          <span>{label}</span>
        </label>
        {button}
      </div>
      {text}
    </div>
  );
}

type RangeKeys = {
  minKey: 'unitMin' | 'totalMin' | 'areaMin';
  maxKey: 'unitMax' | 'totalMax' | 'areaMax';
  label: string;
  unit: string;
  info?: string;
  bounds: { min: number; max: number; step: number };
  presets: readonly PriceQuickPreset[];
};

const RANGE_META: Record<'total' | 'unit' | 'area', RangeKeys> = {
  total: { minKey: 'totalMin', maxKey: 'totalMax', label: '總價', unit: '萬', bounds: PRICE_SLIDER_BOUNDS.total, presets: TOTAL_PRICE_PRESETS },
  unit: { minKey: 'unitMin', maxKey: 'unitMax', label: '單價', unit: '萬／坪', bounds: PRICE_SLIDER_BOUNDS.unit, presets: UNIT_PRICE_PRESETS },
  area: {
    minKey: 'areaMin', maxKey: 'areaMax', label: '權狀坪數', unit: '坪', bounds: { min: 0, max: 100, step: 1 }, presets: AREA_PRESETS,
    info: '來自實價登錄的建物移轉總面積，含公設，約等於權狀坪數；有車位的交易可能含車位面積，僅供參考。',
  },
};

/**
 * 上下限輸入的草稿：打字途中只留字串，離開欄位或按 Enter 才驗證套用，
 * 否則「上限 2000」打到第一個「2」就會因小於下限被擋掉。兩邊草稿一起驗證，才能整組換範圍。
 */
function useRangeDraft(min: number | null, max: number | null, commit: (min: number | null, max: number | null) => boolean) {
  const [draft, setDraft] = useState<{ min?: string; max?: string }>({});
  // 套用值從別處改變（快選、滑桿、清除全部）時丟掉草稿。
  useEffect(() => setDraft({}), [min, max]);

  const parse = (raw: string | undefined, current: number | null) =>
    raw === undefined ? current : raw.trim() === '' ? null : Number(raw);

  function flush() {
    if (draft.min === undefined && draft.max === undefined) return;
    if (commit(parse(draft.min, min), parse(draft.max, max))) setDraft({});
  }

  return {
    reset: () => setDraft({}),
    inputProps: (side: 'min' | 'max') => ({
      value: draft[side] ?? (side === 'min' ? min : max) ?? '',
      onChange: (e: ChangeEvent<HTMLInputElement>) => {
        const raw = e.target.value;
        setDraft((d) => ({ ...d, [side]: raw }));
      },
      onBlur: flush,
      onKeyDown: (e: KeyboardEvent) => {
        if (e.key === 'Enter') flush();
      },
    }),
  };
}

/** 一個範圍條件：下拉選快選，選「自訂」（專家一律）顯示上下限輸入與滑桿。 */
function PriceRow({ rangeKey, filter, expert, disabled, onChange, onError }: {
  rangeKey: keyof typeof RANGE_META;
  filter: BuildingSearchFilterState;
  expert: boolean;
  disabled: boolean;
  onChange: (next: BuildingSearchFilterState) => void;
  onError: (message: string | null) => void;
}) {
  const meta = RANGE_META[rangeKey];
  const { button, text } = useRowInfo(meta.label, meta.info);
  const selectId = useId();
  const [forceCustom, setForceCustom] = useState(false);
  const min = filter[meta.minKey];
  const max = filter[meta.maxKey];
  const matched = meta.presets.find((p) => p.minPrice === min && p.maxPrice === max);
  const value = min === null && max === null ? (forceCustom ? 'custom' : '') : matched && !forceCustom ? matched.id : 'custom';
  const showInputs = expert || value === 'custom';
  const inputStep = rangeKey === 'area' ? 'any' : undefined;

  function apply(nextMin: number | null, nextMax: number | null) {
    const next = { ...filter, [meta.minKey]: nextMin, [meta.maxKey]: nextMax };
    const err = validateSearchFilter(next);
    onError(err);
    if (!err) onChange(next);
    return !err;
  }

  const draft = useRangeDraft(min, max, (nextMin, nextMax) => {
    if ([nextMin, nextMax].some((n) => n !== null && !(Number.isFinite(n) && n >= 0))) {
      onError('請輸入 0 以上的有效數字。');
      return false;
    }
    return apply(nextMin, nextMax);
  });

  function handleSelect(raw: string) {
    onError(null);
    draft.reset();
    if (raw === '') {
      setForceCustom(false);
      apply(null, null);
    } else if (raw === 'custom') {
      setForceCustom(true);
    } else {
      setForceCustom(false);
      const preset = meta.presets.find((p) => p.id === raw);
      if (preset) apply(preset.minPrice, preset.maxPrice);
    }
  }

  return (
    <>
      <Row label={meta.label} htmlFor={selectId} infoButton={button}>
        <select id={selectId} className={styles.select} value={value} disabled={disabled} onChange={(e) => handleSelect(e.target.value)}>
          <option value="">不限</option>
          {meta.presets.map((p) => <option key={p.id} value={p.id}>{p.label}</option>)}
          <option value="custom">自訂…</option>
        </select>
      </Row>
      {text}
      {showInputs && (
        <div className={styles.rangeBlock}>
          <div className={styles.rangeInputs}>
            <input type="number" inputMode="numeric" min={0} step={inputStep} placeholder="不限" aria-label={`${meta.label}下限`} disabled={disabled}
              {...draft.inputProps('min')} />
            <span aria-hidden="true">–</span>
            <input type="number" inputMode="numeric" min={0} step={inputStep} placeholder="不限" aria-label={`${meta.label}上限`} disabled={disabled}
              {...draft.inputProps('max')} />
            <span className={styles.unit}>{meta.unit}</span>
          </div>
          {expert && (
            <div className={styles.sliders}>
              <input type="range" aria-label={`${meta.label}下限滑桿`} min={meta.bounds.min} max={meta.bounds.max} step={meta.bounds.step}
                disabled={disabled} value={min ?? meta.bounds.min}
                onChange={(e) => { const v = Number(e.target.value); apply(v <= meta.bounds.min ? null : v, max !== null && v > max ? v : max); }} />
              <input type="range" aria-label={`${meta.label}上限滑桿`} min={meta.bounds.min} max={meta.bounds.max} step={meta.bounds.step}
                disabled={disabled} value={max ?? meta.bounds.max}
                onChange={(e) => { const v = Number(e.target.value); apply(min !== null && v < min ? v : min, v >= meta.bounds.max ? null : v); }} />
            </div>
          )}
        </div>
      )}
    </>
  );
}

function AgeRow({ filter, expert, disabled, onChange, onError }: {
  filter: BuildingSearchFilterState;
  expert: boolean;
  disabled: boolean;
  onChange: (next: BuildingSearchFilterState) => void;
  onError: (message: string | null) => void;
}) {
  const selectId = useId();
  const [forceCustom, setForceCustom] = useState(false);
  const { ageMin, ageMax } = filter;
  const presetIndex = AGE_PRESETS.findIndex((p) => matchesAgeRangePreset(filter, p));
  const none = ageMin === null && ageMax === null;
  const value = none
    ? (forceCustom ? 'custom' : '')
    : presetIndex >= 0 && !filter.ageRangeCustom && !forceCustom ? `a${presetIndex}` : 'custom';
  const showInputs = expert || value === 'custom';

  const draft = useRangeDraft(ageMin, ageMax, (nextMin, nextMax) => {
    const finite = (n: number | null) => (n !== null && Number.isFinite(n) ? n : null);
    const range = { ageMin: finite(nextMin), ageMax: finite(nextMax) };
    const message = validateAgeRange(range);
    onError(message);
    if (!message) {
      onChange({ ...filter, ...range, ageRangeCustom: AGE_PRESETS.some((p) => matchesAgeRangePreset(range, p)) || undefined });
    }
    return !message;
  });

  function handleSelect(raw: string) {
    onError(null);
    draft.reset();
    if (raw === '') {
      setForceCustom(false);
      onChange({ ...filter, ageMin: null, ageMax: null, ageRangeCustom: undefined });
    } else if (raw === 'custom') {
      setForceCustom(true);
    } else {
      setForceCustom(false);
      const preset = AGE_PRESETS[Number(raw.slice(1))];
      onChange({ ...filter, ageMin: preset.ageMin, ageMax: preset.ageMax, ageRangeCustom: undefined });
    }
  }

  return (
    <>
      <Row label="屋齡" htmlFor={selectId}>
        <select id={selectId} className={styles.select} value={value} disabled={disabled} onChange={(e) => handleSelect(e.target.value)}>
          <option value="">不限</option>
          {AGE_PRESETS.map((p, i) => <option key={p.label} value={`a${i}`}>{p.label}</option>)}
          <option value="custom">自訂…</option>
        </select>
      </Row>
      {showInputs && (
        <div className={styles.rangeBlock}>
          <div className={styles.rangeInputs} role="group" aria-label="屋齡範圍（年）">
            <input type="number" inputMode="numeric" min={0} max={MAX_AGE_BOUND} step={1} placeholder="不限" aria-label="最小屋齡（年）"
              disabled={disabled} {...draft.inputProps('min')} />
            <span aria-hidden="true">–</span>
            <input type="number" inputMode="numeric" min={0} max={MAX_AGE_BOUND} step={1} placeholder="不限" aria-label="最大屋齡（年）"
              disabled={disabled} {...draft.inputProps('max')} />
            <span className={styles.unit}>年</span>
          </div>
        </div>
      )}
      {SEISMIC_OPTIONS.map(({ key, label, description }) => {
        const checked = key === 'post921' ? filter.post921Only : filter.newSeismic;
        return (
          <Switch
            key={key}
            label={label}
            checked={checked}
            disabled={disabled}
            info={description}
            onChange={(next) => onChange({ ...filter, ...(key === 'post921' ? { post921Only: next } : { newSeismic: next }) })}
          />
        );
      })}
    </>
  );
}

/**
 * 左側「篩選條件」面板（版本 B：每個條件一列的下拉與開關）。
 * 所有條件是同一份 searchFilter，改了地圖立刻套用；搜尋範圍只影響「推薦前 10 名」。
 * 新手與專家條件相同，專家多自訂範圍輸入與滑桿，「更多條件」一律展開。
 */
export function FilterPanel({
  mode,
  cityName,
  pricePointsAvailable,

  layoutMissing = false,

  facilityNotice,
  filter,
  onFilterChange,
  onClearAll,
  clearDisabled,
  matchedBuildingCount,
  totalBuildingCount,
  loadingAllDistricts = false,
  finderCities,
  onFinderCitiesChange,
  criteria,
  status,
  progress,
  results,
  outcome,
  error,
  selectedRank,
  onSearch,
  onCancel,
  onClearResults,
  onSelectResult,
}: FilterPanelProps) {
  const expert = mode === 'expert';
  const [moreOpen, setMoreOpen] = useState(false);
  const [validationError, setValidationError] = useState<string | null>(null);
  const [formError, setFormError] = useState<string | null>(null);
  const scoreId = useId();
  const mrtId = useId();
  const busId = useId();
  const distId = useId();
  const loading = status === 'loading';
  const disabled = !pricePointsAvailable;
  const showMore = expert || moreOpen;
  const categoryActive = isCategoryFilterActive(filter);

  function patch(next: Partial<BuildingSearchFilterState>) {
    const merged = { ...filter, ...next };
    const err = validateSearchFilter(merged);
    setValidationError(err);
    if (!err) onFilterChange(merged);
  }

  function handleSearch() {
    const problem = validateFinderCriteria(criteria);
    setFormError(problem);
    if (!problem) onSearch(criteria);
  }

  const distanceSelect = (id: string, label: string, options: readonly number[], current: number | null, onValue: (n: number | null) => void) => (
    <select id={id} className={styles.select} value={current === null ? '' : String(current)} disabled={disabled}
      onChange={(e) => onValue(e.target.value === '' ? null : Number(e.target.value))}>
      <option value="">不限</option>
      {numberOptions(options, current, (n) => `${n.toLocaleString('zh-TW')} 公尺內`).map((o) => (
        <option key={o.value} value={o.value}>{o.label}</option>
      ))}
    </select>
  );

  return (
    <div className={styles.pane} role="region" aria-label="篩選條件">
      <div className={styles.paneBody}>
        {!expert && (
          <p className={styles.hint}>選好你在意的條件，地圖立刻跟著篩；再按「推薦前 10 名」找出可買的地點，拿座標去 591 找房源。</p>
        )}
        {!pricePointsAvailable && (
          <p className={styles.unavailable} role="note">
            {cityName === '基隆市'
              ? `${cityName}目前無逐棟成交資料，條件篩選停用；地址搜尋依該市門牌資料提供情形為準。`
              : `${cityName}的逐棟成交資料尚未載入，條件篩選暫時停用；若網路中斷，恢復後請按重試。`}
          </p>
        )}

        <fieldset className={styles.fieldset} disabled={disabled}>
          <section className={styles.section} aria-label="常用條件">
            <h3 className={styles.sectionTitle}>常用</h3>
            <PriceRow rangeKey="total" filter={filter} expert={expert} disabled={disabled} onChange={onFilterChange} onError={setValidationError} />
            <PriceRow rangeKey="unit" filter={filter} expert={expert} disabled={disabled} onChange={onFilterChange} onError={setValidationError} />
            <PriceRow rangeKey="area" filter={filter} expert={expert} disabled={disabled} onChange={onFilterChange} onError={setValidationError} />
            <Row label="幾房">
              <MultiSelect
                label="幾房"
                options={ROOM_SELECT_OPTIONS}
                selected={filter.rooms.map(String)}
                onChange={(next) => patch({ rooms: next.map(Number) })}
                disabled={disabled}
              />
            </Row>
            <p className={styles.hint}>看的是近一年成交紀錄，不代表現在有房在賣。</p>
            {layoutMissing && <p className={styles.unavailable} role="note">此縣市資料尚無格局，無法依幾房篩選。</p>}
            <AgeRow filter={filter} expert={expert} disabled={disabled} onChange={onFilterChange} onError={setValidationError} />
          </section>

          {!expert && (
            <button type="button" className={styles.moreBtn} aria-expanded={moreOpen} onClick={() => setMoreOpen((v) => !v)}>
              {moreOpen ? '收合更多條件 ▴' : '更多條件 ▾'}
            </button>
          )}

          {showMore && (
            <section className={styles.section} aria-label="更多條件">
              <h3 className={styles.sectionTitle}>更多條件</h3>
              <Row label="房屋類型">
                <MultiSelect
                  label="房屋類型"
                  options={CATEGORY_OPTIONS}
                  selected={categoryActive ? filter.categories : []}
                  onChange={(next) => patch({ categories: next.length === 0 ? [...ALL_BUILDING_CATEGORIES] : (next as BuildingSearchFilterState['categories']) })}
                  disabled={disabled}
                />
              </Row>
              <Switch
                label="有管理組織"
                checked={filter.hasManagementOnly}
                disabled={disabled}
                info="資料來源是實價登錄的「有無管理組織」欄位：該棟任一筆成交填「有」就算有（有管理委員會或管理負責人）。不代表有警衛，也不代表管理品質。"
                onChange={(next) => patch({ hasManagementOnly: next })}
              />
              <Row label="環境評分" htmlFor={scoreId}>
                <select id={scoreId} className={styles.select} value={filter.minScore === null ? '' : String(filter.minScore)} disabled={disabled}
                  onChange={(e) => patch({ minScore: e.target.value === '' ? null : Number(e.target.value) })}>
                  <option value="">不限</option>
                  {numberOptions(SCORE_OPTIONS, filter.minScore, (n) => `≥ ${n} 分`).map((o) => (
                    <option key={o.value} value={o.value}>{o.label}</option>
                  ))}
                </select>
              </Row>
              {expert && (
                <div className={styles.sliders}>
                  <input type="range" aria-label="評分下限滑桿" min={0} max={100} step={1} disabled={disabled}
                    value={filter.minScore ?? 0} onChange={(e) => patch({ minScore: Number(e.target.value) <= 0 ? null : Number(e.target.value) })} />
                </div>
              )}
              <Row label="捷運站" htmlFor={mrtId}>
                {distanceSelect(mrtId, '捷運站距離', MRT_OPTIONS, filter.mrtMaxM, (n) => patch({ mrtMaxM: n }))}
              </Row>
              <Row label="公車站" htmlFor={busId}>
                {distanceSelect(busId, '公車站距離', BUS_OPTIONS, filter.busMaxM, (n) => patch({ busMaxM: n }))}
              </Row>
              <p className={styles.hint}>捷運與公車兩項都設時，任一達標就算交通便利。</p>
              <Row label="附近要有">
                <MultiSelect
                  label="附近要有"
                  options={FACILITY_OPTIONS}
                  selected={filter.facilities}
                  onChange={(next) => patch({ facilities: next as BuildingSearchFilterState['facilities'] })}
                  disabled={disabled}
                />
              </Row>
              {facilityNotice && <p className={styles.hint} role="status">{facilityNotice}</p>}
              {filter.facilities.length > 0 && (
                <Row label="設施距離" htmlFor={distId}>
                  <select id={distId} className={styles.select} value={String(filter.facilityDistanceM)} disabled={disabled}
                    onChange={(e) => patch({ facilityDistanceM: Number(e.target.value) })}>
                    {numberOptions(FACILITY_DISTANCE_OPTIONS, filter.facilityDistanceM, (n) => `${n.toLocaleString('zh-TW')} 公尺內`).map((o) => (
                      <option key={o.value} value={o.value}>{o.label}</option>
                    ))}
                  </select>
                </Row>
              )}
              <Switch label="避開嫌惡設施" checked={filter.excludeNimby} disabled={disabled}
                info="排除 500 公尺內有計分嫌惡設施的地點（與環境評分的嫌惡扣分同口徑，寺廟是否列入跟隨設定頁）。"
                onChange={(next) => patch({ excludeNimby: next })} />
              <Switch label="避開災害高風險區" checked={filter.excludeHazard} disabled={disabled}
                info="排除天災合計扣 8 分以上的地點（淹水、斷層、土壤液化、土石流、地質敏感區合計）。"
                onChange={(next) => patch({ excludeHazard: next })} />
            </section>
          )}
        </fieldset>

        {validationError && <p className={styles.error} role="alert">{validationError}</p>}

        <section className={styles.section} aria-label="推薦前 10 名">
          <SectionTitle title="推薦前 10 名" info="依上面的條件找出可買的「地點」，價格依最近一筆成交；再拿座標去 591 找房源。推薦的建物只是定位用的錨點，非待售物件。" />
          <Row label="搜尋範圍">
            <MultiSelect
              label="搜尋範圍"
              options={CITY_OPTIONS}
              selected={finderCities}
              onChange={onFinderCitiesChange}
              minSelected={1}
              disabled={loading}
            />
          </Row>
          {formError && <p className={styles.error} role="alert">{formError}</p>}
          {error && <p className={styles.error} role="alert">{error}</p>}
          <div className={styles.actionRow}>
            {loading ? (
              <button type="button" className={styles.cancelBtn} onClick={onCancel}>取消搜尋</button>
            ) : (
              <button type="button" className={styles.searchBtn} onClick={handleSearch}>推薦前 10 名（依最近一筆成交）</button>
            )}
            {(status !== 'idle' || results.length > 0) && (
              <button type="button" className={styles.clearBtn} onClick={onClearResults} disabled={loading}>清除結果</button>
            )}
          </div>
        </section>

        <FinderResults status={status} progress={progress} results={results} outcome={outcome} selectedRank={selectedRank} onSelectResult={onSelectResult} />
      </div>

      <div className={styles.paneFooter}>
        <p className={styles.count} aria-live="polite">
          {pricePointsAvailable
            ? (loadingAllDistricts ? '資料載入中…' : `顯示 ${matchedBuildingCount.toLocaleString('zh-TW')}／${totalBuildingCount.toLocaleString('zh-TW')} 棟`)
            : '無逐棟資料'}
        </p>
        <button type="button" className={styles.clearAllBtn} disabled={clearDisabled} onClick={() => { setValidationError(null); onClearAll(); }}>
          清除全部篩選
        </button>
      </div>
    </div>
  );
}

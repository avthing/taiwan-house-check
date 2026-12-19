import { useId, useState } from 'react';
import styles from './FinderQuick.module.css';
import { CITY_CONFIGS } from './cityConfig';
import {
  FINDER_FACILITY_LIST,
  validateFinderCriteria,
} from './conditionFinder';
import type { FinderCriteria, FinderFacilityId, FinderResultItem } from './conditionFinder';
import type { FinderLoadProgress, FinderSearchOutcome } from './conditionFinderData';
import { FinderLoadingVisual, FinderResultList, FinderResultRow } from './motion/FinderMotion';
import type { FinderStatus } from './ConditionFinderPanel';
import {
  AGE_PRESETS,
  MAX_AGE_BOUND,
  SEISMIC_OPTIONS,
  formatBuildingAge,
  formatUnknownAgeNotice,
  matchesAgeRangePreset,
  toggleAgePreset,
  validateAgeRange,
} from './buildingAgeFilter';
import type { AgeRange, AgeSelection, BuildingAgeCriteria } from './buildingAgeFilter';

/**
 * 找房快捷（雙模式第二批，2026-12-10 六題共識 Q2）：
 * 新手模式工作區頂部，提供預算、交通、附近設施與屋齡快捷條件。
 * 填完直接給 Top 10。沿用現有條件找房引擎與同一份 criteria state，
 * 完整表單（九市勾選、排除條件、591 連結）在「進階」裡的條件找房分頁。
 * 縣市未勾時快捷搜尋預設搜全部九市（基隆無逐棟資料，引擎會跳過並提示）。
 */

// 學校、市場要查周邊資料，尚不支援即時篩選（條件已併入統一篩選），暫時從快捷拿掉；
// 之後與藥局、超商一起以即時篩選的形式回來。
const QUICK_FACILITIES: readonly FinderFacilityId[] = ['park', 'hospital'];
const ALL_CITY_IDS = CITY_CONFIGS.map((city) => city.id);

const MRT_OPTIONS: readonly { value: number | null; label: string }[] = [
  { value: null, label: '不限' },
  { value: 300, label: '300 公尺內' },
  { value: 500, label: '500 公尺內' },
  { value: 1000, label: '1000 公尺內' },
];

const BUS_OPTIONS: readonly { value: number | null; label: string }[] = [
  { value: null, label: '不限' },
  { value: 100, label: '100 公尺內' },
  { value: 300, label: '300 公尺內' },
  { value: 500, label: '500 公尺內' },
];

function parseOptionalNumber(value: string): number | null {
  const trimmed = value.trim();
  if (trimmed === '') return null;
  const parsed = Number(trimmed);
  return Number.isFinite(parsed) ? parsed : null;
}

type AgeControlValue = AgeSelection & Pick<BuildingAgeCriteria, 'post921' | 'newSeismic'>;

/** 快捷、探索與完整表單共用屋齡選項與說明。 */
export function BuildingAgeControls({ value, onChange, quick = false, customRange = false }: {
  value: AgeControlValue;
  onChange: (patch: Partial<AgeControlValue>) => void;
  quick?: boolean;
  customRange?: boolean;
}) {
  const hintId = useId();
  const [error, setError] = useState<string | null>(null);

  function changeBound(key: keyof AgeRange, raw: string) {
    const range = { ageMin: value.ageMin, ageMax: value.ageMax, [key]: parseOptionalNumber(raw) };
    const message = validateAgeRange(range);
    setError(message);
    if (!message) onChange({
      ...range,
      ageRangeCustom: AGE_PRESETS.some((preset) => matchesAgeRangePreset(range, preset)) || undefined,
    });
  }

  return (
    <div className={styles.ageControls}>
      <div className={styles.ageChips} role="group" aria-label="屋齡快選">
        {AGE_PRESETS.map((preset) => (
          <button
            key={preset.label}
            type="button"
            className={styles.ageChip}
            aria-pressed={!value.ageRangeCustom && matchesAgeRangePreset(value, preset)}
            onClick={() => {
              setError(null);
              onChange(toggleAgePreset(value, preset));
            }}
          >{preset.label}</button>
        ))}
      </div>
      {customRange && (
        <div className={styles.ageBounds} role="group" aria-label="屋齡範圍（年）">
          {([{ key: 'ageMin', label: '最小屋齡' }, { key: 'ageMax', label: '最大屋齡' }] as const).map(({ key, label }) => (
            <label key={key}>
              <span>{label}（年）</span>
              <input
                type="number"
                inputMode="numeric"
                min={0}
                max={MAX_AGE_BOUND}
                step={1}
                placeholder="不限"
                value={value[key] ?? ''}
                onChange={(e) => changeBound(key, e.target.value)}
                onBlur={() => setError(null)}
              />
            </label>
          ))}
        </div>
      )}
      {error && <p className={styles.ageError} role="alert">{error}</p>}
      <div className={quick ? styles.ageChips : styles.ageControls} role="group" aria-label="完工時間">
        {SEISMIC_OPTIONS.map(({ key, label }) => quick ? (
          <button
            key={key}
            type="button"
            className={styles.ageChip}
            aria-pressed={value[key]}
            aria-describedby={`${hintId}-${key}`}
            onClick={() => onChange({ [key]: !value[key] })}
          >{label}</button>
        ) : (
          <label key={key} className={styles.seismicCheck}>
            <input
              type="checkbox"
              checked={value[key]}
              aria-describedby={`${hintId}-${key}`}
              onChange={(e) => onChange({ [key]: e.target.checked })}
            />
            <span>{label}</span>
          </label>
        ))}
      </div>
      <details className={styles.ageDetails}>
        <summary>完工時間怎麼分？</summary>
        {SEISMIC_OPTIONS.map(({ key, label, description }) => (
          <p key={key} id={`${hintId}-${key}`}><strong>{label}</strong>。{description}</p>
        ))}
      </details>
    </div>
  );
}

export type FinderQuickProps = {
  criteria: FinderCriteria;
  onCriteriaChange: (next: FinderCriteria) => void;
  status: FinderStatus;
  progress: FinderLoadProgress | null;
  results: FinderResultItem[];
  outcome: FinderSearchOutcome | null;
  error: string | null;
  selectedRank: number | null;
  onSearch: (criteria: FinderCriteria) => void;
  onCancel: () => void;
  onClear: () => void;
  onSelectResult: (item: FinderResultItem) => void;
  /** 開啟「進階」並切到條件找房分頁（去完整表單）。 */
  onOpenFullFinder: () => void;
};

export function FinderQuick({
  criteria,
  onCriteriaChange,
  status,
  progress,
  results,
  outcome,
  error,
  selectedRank,
  onSearch,
  onCancel,
  onClear,
  onSelectResult,
  onOpenFullFinder,
}: FinderQuickProps) {
  const [formError, setFormError] = useState<string | null>(null);
  const loading = status === 'loading';

  function handleSearchClick() {
    const effective: FinderCriteria =
      criteria.cities.length === 0 ? { ...criteria, cities: [...ALL_CITY_IDS] } : criteria;
    const validationError = validateFinderCriteria(effective);
    if (validationError) {
      setFormError(validationError);
      return;
    }
    setFormError(null);
    if (criteria.cities.length === 0) onCriteriaChange(effective);
    onSearch(effective);
  }

  function toggleFacility(facilityId: FinderFacilityId) {
    const facilities = criteria.facilities.includes(facilityId)
      ? criteria.facilities.filter((id) => id !== facilityId)
      : [...criteria.facilities, facilityId];
    onCriteriaChange({ ...criteria, facilities });
  }

  return (
    <section className={styles.quickFinder} aria-label="找房快捷">
      <h2 className={styles.quickTitle}>找房快捷</h2>
      <p className={styles.quickIntro}>選好你在意的條件，找出可買的地點，再拿座標去 591 找房源。</p>

      <fieldset className={styles.quickFieldset} disabled={loading}>
        <div className={styles.quickQuestion}>
          <span className={styles.quickQuestionLabel}>預算多少？</span>
          <label className={styles.quickFieldRow}>
            <span>總價上限</span>
            <span className={styles.inputSuffix}>
              <input
                type="number"
                inputMode="decimal"
                min={0}
                step="1"
                className={styles.numberInput}
                value={criteria.totalPriceMax ?? ''}
                onChange={(e) =>
                  onCriteriaChange({ ...criteria, totalPriceMax: parseOptionalNumber(e.target.value) })
                }
                aria-label="找房快捷總價上限（萬）"
              />
              萬
            </span>
          </label>
          <label className={styles.quickFieldRow}>
            <span>單價上限</span>
            <span className={styles.inputSuffix}>
              <input
                type="number"
                inputMode="decimal"
                min={0}
                step="0.1"
                className={styles.numberInput}
                value={criteria.unitPriceMax ?? ''}
                onChange={(e) =>
                  onCriteriaChange({ ...criteria, unitPriceMax: parseOptionalNumber(e.target.value) })
                }
                aria-label="找房快捷單價上限（萬／坪）"
              />
              萬／坪
            </span>
          </label>
        </div>

        <div className={styles.quickQuestion}>
          <span className={styles.quickQuestionLabel}>交通要多近？</span>
          <label className={styles.quickFieldRow}>
            <span>捷運站</span>
            <select
              className={styles.selectInput}
              value={criteria.mrtMaxM ?? ''}
              onChange={(e) =>
                onCriteriaChange({
                  ...criteria,
                  mrtMaxM: e.target.value === '' ? null : Number(e.target.value),
                })
              }
              aria-label="找房快捷捷運站距離上限"
            >
              {MRT_OPTIONS.map((option) => (
                <option key={option.label} value={option.value ?? ''}>
                  {option.label}
                </option>
              ))}
            </select>
          </label>
          <label className={styles.quickFieldRow}>
            <span>公車站</span>
            <select
              className={styles.selectInput}
              value={criteria.busMaxM ?? ''}
              onChange={(e) =>
                onCriteriaChange({
                  ...criteria,
                  busMaxM: e.target.value === '' ? null : Number(e.target.value),
                })
              }
              aria-label="找房快捷公車站距離上限"
            >
              {BUS_OPTIONS.map((option) => (
                <option key={option.label} value={option.value ?? ''}>
                  {option.label}
                </option>
              ))}
            </select>
          </label>
        </div>

        <div className={styles.quickQuestion}>
          <span className={styles.quickQuestionLabel}>附近要有什麼？</span>
          <div className={styles.facilityChips}>
            {QUICK_FACILITIES.map((facilityId) => {
              const facility = FINDER_FACILITY_LIST.find((f) => f.id === facilityId);
              if (!facility) return null;
              const checked = criteria.facilities.includes(facilityId);
              return (
                <label
                  key={facilityId}
                  className={`${styles.facilityChip}${checked ? ` ${styles.isChecked}` : ''}`}
                >
                  <input
                    type="checkbox"
                    checked={checked}
                    onChange={() => toggleFacility(facilityId)}
                    aria-label={`附近要有${facility.label}`}
                  />
                  <span>{facility.label}</span>
                </label>
              );
            })}
          </div>
        </div>
        <div className={styles.quickQuestion}>
          <span className={styles.quickQuestionLabel}>屋齡想要幾年？</span>
          <BuildingAgeControls quick value={criteria} onChange={(patch) => onCriteriaChange({ ...criteria, ...patch })} />
        </div>
      </fieldset>

      {formError && (
        <p className={styles.errorText} role="alert">
          {formError}
        </p>
      )}
      {error && (
        <p className={styles.errorText} role="alert">
          {error}
        </p>
      )}

      <div className={styles.actionRow}>
        {loading ? (
          <button type="button" className={styles.cancelBtn} onClick={onCancel}>
            取消搜尋
          </button>
        ) : (
          <button type="button" className={styles.searchBtn} onClick={handleSearchClick}>
            找地點
          </button>
        )}
        <button type="button" className={styles.moreBtn} onClick={onOpenFullFinder} disabled={loading}>
          更多條件
        </button>
        {results.length > 0 && (
          <button type="button" className={styles.clearBtn} onClick={onClear} disabled={loading}>
            清除結果
          </button>
        )}
      </div>

      {loading && (
        <FinderLoadingVisual loaded={progress?.loadedCities} total={progress?.totalCities}>
          {progress && (
            <p className={styles.progressText} role="status" aria-live="polite">
              正在比對… 已載入 {progress.loadedCities}／{progress.totalCities} 市
            </p>
          )}
        </FinderLoadingVisual>
      )}
      {outcome?.keelungNotice && (
        <p className={styles.noticeText} role="note">
          {outcome.keelungNotice}
        </p>
      )}
      {outcome && outcome.excludedUnknownAgeCount > 0 && (
        <p className={styles.noticeText} role="note">{formatUnknownAgeNotice(outcome.excludedUnknownAgeCount)}</p>
      )}

      {status === 'done' && results.length === 0 && (
        <p className={styles.emptyText} role="status">
          找不到符合的地點，試著提高預算或放寬交通、設施條件。
        </p>
      )}

      {results.length > 0 && (
        <section className={styles.resultsSection} aria-label="推薦地點">
          <h3 className={styles.resultsTitle}>Top {results.length} 推薦地點</h3>
          {outcome && outcome.stage > 0 && outcome.relaxedDescription && (
            <p className={styles.relaxedText} role="note">
              依你原本的條件找不到地點，以下是{outcome.relaxedDescription}後的前 {results.length} 名。
            </p>
          )}
          <FinderResultList className={styles.resultList}>
            {results.map((item, index) => (
              <FinderResultRow key={item.building.id} index={index}>
                <button
                  type="button"
                  className={`${styles.resultBtn}${selectedRank === item.rank ? ` ${styles.isSelected}` : ''}`}
                  onClick={() => onSelectResult(item)}
                  aria-label={`第 ${item.rank} 名：${item.building.cityName}${item.building.district}，飛到地點並開啟周邊檢視`}
                >
                  <span className={styles.resultRank} aria-hidden="true">
                    {item.rank}
                  </span>
                  <span className={styles.resultMain}>
                    <span className={styles.resultPlace}>
                      {item.building.cityName}
                      {item.building.district} · {item.building.scoreLocal != null ? '縣市總分' : '總分'} {item.building.score ?? '—'} 分
                    </span>
                    <span className={styles.resultAddress}>{item.building.address}</span>
                    <span className={styles.resultPlace}>{formatBuildingAge(item.building)}</span>
                  </span>
                </button>
              </FinderResultRow>
            ))}
          </FinderResultList>
          <p className={styles.hint}>點任一地點可飛到該處並開啟結論卡；座標是建物錨點位置，非待售物件。</p>
        </section>
      )}
    </section>
  );
}

import { useState } from 'react';
import styles from './ConditionFinderPanel.module.css';
import { CITY_CONFIGS } from './cityConfig';
import {
  FINDER_FACILITY_LIST,
  validateFinderCriteria,
} from './conditionFinder';
import type {
  FinderCriteria,
  FinderFacilityId,
  FinderResultItem,
} from './conditionFinder';
import type { FinderLoadProgress, FinderSearchOutcome } from './conditionFinderData';
import { FinderLoadingVisual, FinderResultList, FinderResultRow } from './motion/FinderMotion';
import { BuildingAgeControls } from './FinderQuick';
import { isEmbeddedFacilityId } from './livabilityConditions';
import { formatBuildingAge, formatUnknownAgeNotice } from './buildingAgeFilter';

export type FinderStatus = 'idle' | 'loading' | 'done' | 'error';

export type ConditionFinderPanelProps = {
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
  customAgeRange?: boolean;
};

function parseOptionalNumber(value: string): number | null {
  const trimmed = value.trim();
  if (trimmed === '') return null;
  const parsed = Number(trimmed);
  return Number.isFinite(parsed) ? parsed : null;
}

function formatBytes(bytes: number): string {
  if (bytes < 1024 * 1024) return `${Math.round(bytes / 1024)} KB`;
  return `${(bytes / 1024 / 1024).toFixed(1)} MB`;
}

/** 條件找房面板（左側工作區「條件找房」分頁）。 */
export function ConditionFinderPanel({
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
  customAgeRange = true,
}: ConditionFinderPanelProps) {
  const [formError, setFormError] = useState<string | null>(null);
  const [copiedRank, setCopiedRank] = useState<number | null>(null);
  const loading = status === 'loading';

  function handleSearchClick() {
    const validationError = validateFinderCriteria(criteria);
    if (validationError) {
      setFormError(validationError);
      return;
    }
    setFormError(null);
    onSearch(criteria);
  }

  function toggleCity(cityId: string) {
    const cities = criteria.cities.includes(cityId)
      ? criteria.cities.filter((id) => id !== cityId)
      : [...criteria.cities, cityId];
    onCriteriaChange({ ...criteria, cities });
  }

  function toggleFacility(facilityId: FinderFacilityId) {
    const facilities = criteria.facilities.includes(facilityId)
      ? criteria.facilities.filter((id) => id !== facilityId)
      : [...criteria.facilities, facilityId];
    onCriteriaChange({ ...criteria, facilities });
  }

  async function handleCopyCoordinates(item: FinderResultItem) {
    try {
      await navigator.clipboard.writeText(item.coordinates);
    } catch {
      // clipboard API 不可用時（非安全上下文）改用選取備援：仍標示已複製請使用者手動選取
      const textarea = document.createElement('textarea');
      textarea.value = item.coordinates;
      document.body.appendChild(textarea);
      textarea.select();
      document.execCommand('copy');
      document.body.removeChild(textarea);
    }
    setCopiedRank(item.rank);
    window.setTimeout(() => setCopiedRank((prev) => (prev === item.rank ? null : prev)), 1500);
  }

  return (
    <div className={styles.finderPane}>
      <div className={styles.finderHeader}>
        <h2 className={styles.finderTitle}>條件找房</h2>
        <p className={styles.finderIntro}>
          依你的條件找出可買的「地點」，再拿座標去 591 找房源。
          推薦的建物只是定位用的錨點，非待售物件。
        </p>
      </div>

      <div className={styles.finderBody}>
        <fieldset className={styles.finderFieldset} disabled={loading}>
          <section className={styles.finderSection} aria-label="搜尋範圍">
            <h3 className={styles.finderSectionTitle}>搜尋範圍</h3>
            <div className={styles.cityGrid}>
              {CITY_CONFIGS.map((city) => (
                <label key={city.id} className={styles.checkRow}>
                  <input
                    type="checkbox"
                    checked={criteria.cities.includes(city.id)}
                    onChange={() => toggleCity(city.id)}
                  />
                  <span>{city.name}</span>
                  {city.id === 'keelung' && <span className={styles.cityNote}>無逐棟資料</span>}
                </label>
              ))}
            </div>
          </section>

          <section className={styles.finderSection} aria-label="預算">
            <h3 className={styles.finderSectionTitle}>預算（留空＝不限）</h3>
            <label className={styles.fieldRow}>
              <span>單價上限</span>
              <span className={styles.inputSuffix}>
                <input
                  type="number"
                  inputMode="decimal"
                  min={0}
                  step="0.1"
                  className={styles.numberInput}
                  value={criteria.unitPriceMax ?? ''}
                  onChange={(e) => onCriteriaChange({ ...criteria, unitPriceMax: parseOptionalNumber(e.target.value) })}
                  aria-label="單價上限（萬／坪）"
                />
                萬／坪
              </span>
            </label>
            <label className={styles.fieldRow}>
              <span>總價上限</span>
              <span className={styles.inputSuffix}>
                <input
                  type="number"
                  inputMode="decimal"
                  min={0}
                  step="1"
                  className={styles.numberInput}
                  value={criteria.totalPriceMax ?? ''}
                  onChange={(e) => onCriteriaChange({ ...criteria, totalPriceMax: parseOptionalNumber(e.target.value) })}
                  aria-label="總價上限（萬）"
                />
                萬
              </span>
            </label>
          </section>

          <section className={styles.finderSection} aria-label="交通便利">
            <h3 className={styles.finderSectionTitle}>交通便利（留空＝不限）</h3>
            <label className={styles.fieldRow}>
              <span>捷運站</span>
              <span className={styles.inputSuffix}>
                <input
                  type="number"
                  inputMode="numeric"
                  min={0}
                  step="50"
                  className={styles.numberInput}
                  value={criteria.mrtMaxM ?? ''}
                  onChange={(e) => onCriteriaChange({ ...criteria, mrtMaxM: parseOptionalNumber(e.target.value) })}
                  aria-label="捷運站距離上限（公尺）"
                />
                公尺內
              </span>
            </label>
            <label className={styles.fieldRow}>
              <span>公車站</span>
              <span className={styles.inputSuffix}>
                <input
                  type="number"
                  inputMode="numeric"
                  min={0}
                  step="50"
                  className={styles.numberInput}
                  value={criteria.busMaxM ?? ''}
                  onChange={(e) => onCriteriaChange({ ...criteria, busMaxM: parseOptionalNumber(e.target.value) })}
                  aria-label="公車站距離上限（公尺）"
                />
                公尺內
              </span>
            </label>
            <p className={styles.hint}>捷運與公車兩項皆填時，任一達標就算交通便利。</p>
          </section>

          <section className={styles.finderSection} aria-label="附近設施">
            <h3 className={styles.finderSectionTitle}>附近要有什麼</h3>
            <label className={styles.fieldRow}>
              <span>設施距離</span>
              <span className={styles.inputSuffix}>
                <input
                  type="number"
                  inputMode="numeric"
                  min={1}
                  step="50"
                  className={styles.numberInput}
                  value={criteria.facilityDistanceM}
                  onChange={(e) => {
                    const parsed = parseOptionalNumber(e.target.value);
                    if (parsed !== null) onCriteriaChange({ ...criteria, facilityDistanceM: parsed });
                  }}
                  aria-label="設施距離（公尺）"
                />
                公尺內
              </span>
            </label>
            <div className={styles.facilityGrid}>
              {FINDER_FACILITY_LIST.filter((facility) => isEmbeddedFacilityId(facility.id)).map((facility) => (
                <label key={facility.id} className={styles.checkRow}>
                  <input
                    type="checkbox"
                    checked={criteria.facilities.includes(facility.id)}
                    onChange={() => toggleFacility(facility.id)}
                  />
                  <span>{facility.label}</span>
                </label>
              ))}
            </div>
          </section>

          <section className={styles.finderSection} aria-label="建物條件篩選">
            <h3 className={styles.finderSectionTitle}>建物條件</h3>
            <BuildingAgeControls
              value={criteria}
              customRange={customAgeRange}
              onChange={(patch) => onCriteriaChange({ ...criteria, ...patch })}
            />
          </section>

          <section className={styles.finderSection} aria-label="嫌惡排除">
            <label className={styles.checkRow}>
              <input
                type="checkbox"
                checked={criteria.excludeNimby}
                onChange={(e) => onCriteriaChange({ ...criteria, excludeNimby: e.target.checked })}
              />
              <span>排除 500m 內有嫌惡設施（計分項目）的地點</span>
            </label>
            <label className={styles.checkRow}>
              <input
                type="checkbox"
                checked={criteria.excludeHazard}
                onChange={(e) => onCriteriaChange({ ...criteria, excludeHazard: e.target.checked })}
              />
              <span>排除災害高風險區（天災合計扣 8 分以上）</span>
            </label>
          </section>
        </fieldset>

        {formError && (
          <p className={styles.errorText} role="alert">{formError}</p>
        )}
        {error && (
          <p className={styles.errorText} role="alert">{error}</p>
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
          {(status !== 'idle' || results.length > 0) && (
            <button type="button" className={styles.clearBtn} onClick={onClear} disabled={loading}>
              清除結果
            </button>
          )}
        </div>

        {loading && (
          <FinderLoadingVisual loaded={progress?.loadedCities} total={progress?.totalCities}>
            {progress && (
              <div className={styles.progressBox} role="status" aria-live="polite">
                <p className={styles.progressText}>
                  載入中：已完成 {progress.loadedCities}／{progress.totalCities} 市
                  {progress.currentCityName ? `（${progress.currentCityName}）` : ''}
                  ，共 {progress.loadedBuildings.toLocaleString('zh-TW')} 棟
                  {progress.loadedBytes > 0 ? `（${formatBytes(progress.loadedBytes)}）` : ''}
                </p>
                <p className={styles.hint}>
                  全台搜尋需載入各市逐棟資料，首次較久；同一工作階段內第二次搜尋不再重抓。
                </p>
              </div>
            )}
          </FinderLoadingVisual>
        )}

        {outcome?.keelungNotice && (
          <p className={styles.noticeText} role="note">{outcome.keelungNotice}</p>
        )}
        {outcome && outcome.excludedUnknownAgeCount > 0 && (
          <p className={styles.noticeText} role="note">{formatUnknownAgeNotice(outcome.excludedUnknownAgeCount)}</p>
        )}
        {outcome?.poiWarnings.map((warning) => (
          <p key={warning} className={styles.noticeText} role="note">{warning}</p>
        ))}

        {status === 'done' && outcome && outcome.stage === -1 && (
          <div className={styles.emptyBox} role="status">
            <p>條件放寬後仍找不到符合的地點。</p>
            <p>試著提高預算上限、放寬交通或設施距離，或減少設施勾選。</p>
          </div>
        )}

        {results.length > 0 && (
          <section className={styles.resultsSection} aria-label="推薦地點">
            <h3 className={styles.finderSectionTitle}>
              Top {results.length} 推薦地點
              {loading && <span className={styles.loadingTag}>載入中，陸續更新</span>}
            </h3>
            {outcome && outcome.stage > 0 && outcome.relaxedDescription && (
              <p className={styles.relaxedText} role="note">
                依你原本的條件找不到地點，以下是{outcome.relaxedDescription}後的前 {results.length} 名。
              </p>
            )}
            {outcome && (
              <p className={styles.resultMeta}>
                共比對 {outcome.searchedBuildings.toLocaleString('zh-TW')} 棟（{outcome.searchedCities} 市）
              </p>
            )}
            <FinderResultList className={styles.resultList}>
              {results.map((item, index) => (
                <FinderResultRow key={item.building.id} index={index} className={styles.resultItem}>
                  <button
                    type="button"
                    className={`${styles.resultBtn}${selectedRank === item.rank ? ` ${styles.isSelected}` : ''}`}
                    onClick={() => onSelectResult(item)}
                    aria-label={`第 ${item.rank} 名：${item.building.cityName}${item.building.district}，飛到地點並開啟周邊檢視`}
                  >
                    <span className={styles.resultRank} aria-hidden="true">{item.rank}</span>
                    <span className={styles.resultMain}>
                      <span className={styles.resultPlace}>
                        {item.building.cityName}{item.building.district} · {item.building.scoreLocal != null ? '縣市總分' : '總分'} {item.building.score ?? '—'} 分{item.building.scoreLocal != null && item.building.scoreNational != null ? `（全國 ${item.building.scoreNational}）` : ''}
                      </span>
                      <span className={styles.resultAddress}>{item.building.address}</span>
                      <span className={styles.resultMeta}>{formatBuildingAge(item.building)}</span>
                      <span className={styles.resultReason}>{item.reason}</span>
                      {item.building.priceIsSpecial && (
                        <span className={styles.resultNote}>※ 價格為特殊交易（最新一筆非一般交易）</span>
                      )}
                    </span>
                  </button>
                  <span className={styles.resultActions}>
                    <button
                      type="button"
                      className={styles.copyBtn}
                      onClick={() => void handleCopyCoordinates(item)}
                      aria-label={`複製第 ${item.rank} 名座標`}
                    >
                      {copiedRank === item.rank ? '已複製' : `複製座標 ${item.coordinates}`}
                    </button>
                    <a
                      className={styles.sale591Link}
                      href={item.sale591Url}
                      target="_blank"
                      rel="noreferrer"
                    >
                      591 看{item.building.district}房源
                      {!item.sale591DistrictLevel && '（縣市級）'}
                    </a>
                  </span>
                </FinderResultRow>
              ))}
            </FinderResultList>
            <p className={styles.hint}>
              點任一地點可飛到該處並開啟周邊檢視；座標是建物錨點位置，非待售物件。
            </p>
          </section>
        )}
      </div>
    </div>
  );
}

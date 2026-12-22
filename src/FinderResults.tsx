import { useState } from 'react';
import styles from './FinderResults.module.css';
import type { FinderResultItem } from './conditionFinder';
import type { FinderLoadProgress, FinderSearchOutcome } from './conditionFinderData';
import { FinderLoadingVisual, FinderResultList, FinderResultRow } from './motion/FinderMotion';
import { formatBuildingAge, formatUnknownAgeNotice } from './buildingAgeFilter';

export type FinderStatus = 'idle' | 'loading' | 'done' | 'error';

export type FinderResultsProps = {
  status: FinderStatus;
  progress: FinderLoadProgress | null;
  results: FinderResultItem[];
  outcome: FinderSearchOutcome | null;
  selectedRank: number | null;
  onSelectResult: (item: FinderResultItem) => void;
};

function formatBytes(bytes: number): string {
  if (bytes < 1024 * 1024) return `${Math.round(bytes / 1024)} KB`;
  return `${(bytes / 1024 / 1024).toFixed(1)} MB`;
}

/** 「推薦前 10 名」的載入進度、提示與結果列表（條件在篩選面板設定，這裡只顯示結果）。 */
export function FinderResults({ status, progress, results, outcome, selectedRank, onSelectResult }: FinderResultsProps) {
  const [copiedRank, setCopiedRank] = useState<number | null>(null);
  const loading = status === 'loading';

  async function handleCopyCoordinates(item: FinderResultItem) {
    try {
      await navigator.clipboard.writeText(item.coordinates);
    } catch {
      // clipboard API 不可用時（非安全上下文）改用選取備援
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
    <>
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
                跨市搜尋需載入各市逐棟資料，首次較久；同一工作階段內第二次搜尋不再重抓。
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
      {outcome && [...outcome.incompleteWarnings, ...outcome.poiWarnings].map((warning) => (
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
                  <a className={styles.sale591Link} href={item.sale591Url} target="_blank" rel="noreferrer">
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
    </>
  );
}

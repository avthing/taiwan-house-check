import { FOCUS_RADII_M } from './focusMode';
import type { PoiRadiusSummary } from './focusMode';
import type { UiMode } from './modePreference';
import styles from './BuildingDetail.module.css';

export type PoiRadiusTableProps = {
  /** 專注模式圈內設施統計（undefined＝不顯示此區塊；null＝計算中；陣列＝結果）。 */
  poiSummary?: PoiRadiusSummary[] | null;
  /**
   * 介面模式（檢視面板重寫，2026-12-10 八題共識 Q8）：
   * 新手模式不顯示此表；專家模式保留、預設收合。未傳時視為專家（既有行為）。
   */
  mode?: UiMode;
};

/**
 * 「最近設施」表（500m／1000m／1500m 內家數），建物明細與位置評分共用。
 * 原兩處重複的 markup 合一：行為一致——新手不顯示、專家預設收合（details）。
 */
export function PoiRadiusTable({ poiSummary, mode = 'expert' }: PoiRadiusTableProps) {
  if (poiSummary === undefined || mode === 'novice') return null;
  return (
    <div className={styles.buildingDetailPoiSummary} aria-label="周邊設施距離統計">
      <details className={styles.buildingDetailPoiDetails}>
        <summary className={styles.buildingDetailPoiTitle}>周邊設施（直線距離）</summary>
        {poiSummary === null ? (
          <p className={styles.buildingDetailPoiNote}>設施數量計算中…</p>
        ) : poiSummary.length === 0 ? (
          <p className={styles.buildingDetailPoiNote}>此城市未提供設施點位圖層</p>
        ) : (
          <ul className={styles.buildingDetailPoiList}>
            {poiSummary.map((item) => (
              <li key={item.layerId} className={styles.buildingDetailPoiRow}>
                <span className={styles.buildingDetailPoiName}>{item.title}</span>
                <span className={styles.buildingDetailPoiCounts}>
                  {FOCUS_RADII_M.map((radius, i) => (
                    <span key={radius} className={styles.buildingDetailPoiCount}>
                      {radius}m 內 <strong>{item.counts[i] ?? 0}</strong>
                    </span>
                  ))}
                </span>
              </li>
            ))}
          </ul>
        )}
      </details>
    </div>
  );
}

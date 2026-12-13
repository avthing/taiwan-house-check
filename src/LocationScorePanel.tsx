import { useEffect, useRef } from 'react';
import type { ReactNode } from 'react';
import { escapePriority, useEscapeLayer } from './escapeLayers';
import type { PoiRadiusSummary } from './focusMode';
import type { BuildingLivabilityScore, LivabilityWeights } from './livabilityScore';
import { LivabilityScorePanel } from './LivabilityScorePanel';
import type { UiMode } from './modePreference';
import { PoiRadiusTable } from './PoiRadiusTable';
import styles from './BuildingDetail.module.css';
import locStyles from './LocationScorePanel.module.css';
import { unscoredFactorNotes } from './locationScore';
import { usePanelEntrance } from './motion/usePanelEntrance';
import type { ComparisonSource } from './placeComparison';

export type LocationScorePoint = {
  lng: number;
  lat: number;
  /** 來源標籤（門牌搜尋帶入的地址；地圖點選為 null）。 */
  label: string | null;
  source?: Exclude<ComparisonSource, 'building'>;
};

export type LocationScoreStatus = 'loading' | 'ready' | 'outside' | 'error';

export type LocationScorePanelProps = {
  point: LocationScorePoint | null;
  /** 涵蓋檢查命中的行政區（未判定或不在範圍內為 null）。 */
  district: string | null;
  status: LocationScoreStatus;
  score: BuildingLivabilityScore | null;
  /** 使用者設定：寺廟／宮廟是否列入嫌惡設施計分（傳給評分面板切換顯示分數）。 */
  includeTempleNimby?: boolean;
  /** 四面向權重（設定頁偏好；未傳時用建物預設權重）。 */
  weights?: LivabilityWeights;
  /** 所屬城市 id（縣市分數門檻解析；基隆即時點位顯示全國分數並標明口徑）。 */
  cityId?: string | null;
  /** 設定開關：同時顯示全國分數（預設關閉）。 */
  showNationalScore?: boolean;
  /** 專注模式圈內設施統計（undefined＝不顯示；null＝計算中；陣列＝結果）。 */
  poiSummary?: PoiRadiusSummary[] | null;
  /** 介面模式：新手不顯示「最近設施」表，專家預設收合；未傳時視為專家。 */
  mode?: UiMode;
  comparisonAction?: ReactNode;
  onClose: () => void;
};

/**
 * 地址環境評分面板：任意地址／地圖任意點的即時環境分數。
 * 與建物明細面板並列但不顯示任何價格或成交資訊，並明確標示無成交紀錄；
 * 關閉與 Esc 行為與專注模式一致（關閉即清除評分點與距離圈，不留半套狀態）。
 */
export function LocationScorePanel({ point, district, status, score, includeTempleNimby = false, weights, cityId, showNationalScore = false, poiSummary, mode = 'expert', comparisonAction, onClose }: LocationScorePanelProps) {
  const closeBtnRef = useRef<HTMLButtonElement>(null);
  const panelRef = usePanelEntrance(point ? `${point.lng},${point.lat}` : undefined);

  useEscapeLayer(escapePriority.inspector, Boolean(point), onClose);

  useEffect(() => {
    if (point) {
      closeBtnRef.current?.focus();
    }
  }, [point?.lng, point?.lat]);

  if (!point) return null;

  const notes = status === 'ready' && score ? unscoredFactorNotes(score) : [];

  return (
    <section
      ref={panelRef}
      className={styles.buildingDetailPanel}
      role="dialog"
      aria-modal="false"
      aria-label="位置環境評分"
      data-location-score-panel="true"
    >
      <div className={styles.buildingDetailHandle} aria-hidden="true" />
      <header className={styles.buildingDetailHeader}>
        <div className={styles.buildingDetailTitleWrap}>
          <h2 className={styles.buildingDetailTitle}>{point.label ?? '自選位置'}</h2>
          <p className={styles.buildingDetailSubtitle}>
            {district && <span>{district}</span>}
            <span>
              座標 {point.lat.toFixed(5)}° N，{point.lng.toFixed(5)}° E
            </span>
            <span className={styles.buildingDetailPill}>位置評分</span>
          </p>
        </div>
        <button
          ref={closeBtnRef}
          type="button"
          className={styles.buildingDetailClose}
          aria-label="關閉位置評分"
          onClick={onClose}
        >
          關閉
        </button>
      </header>

      {comparisonAction}
      <div className={styles.buildingDetailBody}>
        <p className={locStyles.locationScoreNotice} data-testid="location-score-notice" role="note">
          僅環境評分，不含價格資訊。
        </p>

        {status === 'outside' && (
          <p className={`${locStyles.locationScoreState} ${locStyles.isOutside}`} role="alert">
            此點不在目前城市的資料涵蓋範圍內，無法計算環境分數。請在城市範圍內重新點選，或切換到該點所屬城市。
          </p>
        )}
        {status === 'error' && (
          <p className={`${locStyles.locationScoreState} ${locStyles.isError}`} role="alert">
            評分資料載入失敗，請稍後重試。
          </p>
        )}
        {status === 'loading' && (
          <p className={locStyles.locationScoreState} role="status">
            環境分數計算中…
          </p>
        )}

        {status === 'ready' && score && (
          <>
            {notes.length > 0 && (
              <div className={locStyles.locationScoreUnscored} aria-label="未計入因子">
                <h3 className={locStyles.locationScoreUnscoredTitle}>未計入因子</h3>
                <ul className={locStyles.locationScoreUnscoredList}>
                  {notes.map((note) => (
                    <li key={note}>{note}</li>
                  ))}
                </ul>
              </div>
            )}

            {poiSummary !== undefined && (
              <PoiRadiusTable poiSummary={poiSummary} mode={mode} />
            )}

            <LivabilityScorePanel score={score} includeTempleNimby={includeTempleNimby} weights={weights} cityId={cityId} showNationalScore={showNationalScore} />
          </>
        )}
      </div>

      <footer className={styles.buildingDetailFooter}>
        <span className={styles.buildingDetailSummary}>環境評分與逐棟建物使用同一套量測與公式，同一位置分數一致。</span>
        <span className={styles.buildingDetailDisclaimer}>按 Esc 關閉 · 資料僅供參考</span>
      </footer>
    </section>
  );
}

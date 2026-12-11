import { useEffect, useRef } from 'react';
import styles from './SettingsPanel.module.css';
import guideStyles from './ScoringGuide.module.css';
import {
  DEFAULT_LIVABILITY_WEIGHTS,
  LIVABILITY_LOW_SCORE_EXPLANATIONS,
  LIVABILITY_SCORING_RULES,
} from './livabilityScore';
import type { LivabilityWeights } from './livabilityScore';

const WEIGHT_FIELDS: readonly { key: keyof LivabilityWeights; label: string }[] = [
  { key: 'transit', label: '交通' },
  { key: 'living', label: '生活機能' },
  { key: 'medical', label: '醫療' },
  { key: 'park', label: '公園' },
];

export type SettingsPanelProps = {
  open: boolean;
  /** 寺廟／宮廟是否列入嫌惡設施計分（預設 false）。 */
  includeTempleNimby: boolean;
  onIncludeTempleNimbyChange: (next: boolean) => void;
  /** 同時顯示全國分數（預設 false，只顯示縣市分數）。 */
  showNationalScore?: boolean;
  onShowNationalScoreChange?: (next: boolean) => void;
  /** 環境參考分數四面向權重（未傳時用預設權重）。 */
  livabilityWeights?: LivabilityWeights;
  onLivabilityWeightsChange?: (next: LivabilityWeights) => void;
  onClose: () => void;
};

/**
 * 設定面板（2026-12-09 新增）：頁首齒輪按鈕開啟的 modal。
 * 「評分偏好」區：寺廟／宮廟計分開關＋四面向權重滑桿（2026-12-10 檢視面板重寫，
 * 權重滑桿自檢視面板移入此處，與寺廟開關放一起；面板上不再留滑桿）。
 * 「評分方式」區：給分標準與常見疑問的唯一去處（面板內不再重複出現）。
 * 開關與滑桿切換即時生效，並存 localStorage。
 */
export function SettingsPanel({
  open,
  includeTempleNimby,
  onIncludeTempleNimbyChange,
  showNationalScore = false,
  onShowNationalScoreChange = () => {},
  livabilityWeights = DEFAULT_LIVABILITY_WEIGHTS,
  onLivabilityWeightsChange = () => {},
  onClose,
}: SettingsPanelProps) {
  const closeBtnRef = useRef<HTMLButtonElement>(null);

  useEffect(() => {
    if (!open) return;
    closeBtnRef.current?.focus();
    function onKeyDown(ev: KeyboardEvent) {
      if (ev.key === 'Escape') {
        ev.stopPropagation();
        onClose();
      }
    }
    window.addEventListener('keydown', onKeyDown, true);
    return () => window.removeEventListener('keydown', onKeyDown, true);
  }, [open, onClose]);

  if (!open) return null;

  const weightsChanged = WEIGHT_FIELDS.some((f) => livabilityWeights[f.key] !== DEFAULT_LIVABILITY_WEIGHTS[f.key]);

  return (
    <div
      className={styles.settingsBackdrop}
      role="presentation"
      onClick={(ev) => {
        if (ev.target === ev.currentTarget) onClose();
      }}
    >
      <div className={styles.settingsPanel} role="dialog" aria-modal="true" aria-label="設定">
        <header className={styles.settingsHeader}>
          <h2 className={styles.settingsTitle}>設定</h2>
          <button
            type="button"
            className={styles.settingsClose}
            aria-label="關閉設定"
            onClick={onClose}
            ref={closeBtnRef}
          >
            ✕
          </button>
        </header>

        <section className={styles.settingsSection} aria-label="評分偏好">
          <h3 className={styles.settingsSectionTitle}>評分偏好</h3>
          <label className={styles.settingsToggleRow}>
            <span className={styles.settingsToggleText}>
              <span className={styles.settingsToggleLabel}>將寺廟／宮廟列入嫌惡設施計分</span>
              <span className={styles.settingsToggleDesc}>
                寺廟／宮廟一律顯示於地圖上，預設不列入扣分。開啟後比照高壓電塔輕級距扣分
                （≤100m −8、≤300m −4、≤500m −1），與其他嫌惡設施合計上限 −15；
                逐棟分數與行政區平均分會即時切換，設定會記在這台裝置上。
              </span>
            </span>
            <input
              type="checkbox"
              className={styles.settingsToggleInput}
              role="switch"
              aria-label="將寺廟／宮廟列入嫌惡設施計分"
              checked={includeTempleNimby}
              onChange={(ev) => onIncludeTempleNimbyChange(ev.target.checked)}
            />
          </label>

          <label className={styles.settingsToggleRow}>
            <span className={styles.settingsToggleText}>
              <span className={styles.settingsToggleLabel}>同時顯示全國分數</span>
              <span className={styles.settingsToggleDesc}>
                預設顯示縣市分數（門檻依該市分布校正，反映市內相對位置）。
                開啟後一併顯示全國分數（全國統一門檻，可跨市比較）；
                排序、篩選、找房仍以縣市分數為主，跨市找房排序用全國分數。
              </span>
            </span>
            <input
              type="checkbox"
              className={styles.settingsToggleInput}
              role="switch"
              aria-label="同時顯示全國分數"
              checked={showNationalScore}
              onChange={(ev) => onShowNationalScoreChange(ev.target.checked)}
            />
          </label>

          <div className={styles.settingsWeights} aria-label="權重調整">
            <p className={styles.settingsWeightsLabel}>
              權重調整{weightsChanged ? '（已自訂）' : '（預設）'}
            </p>
            {WEIGHT_FIELDS.map((field) => (
              <label key={field.key} className={styles.settingsWeightRow}>
                <span>{field.label}</span>
                <input
                  type="range"
                  min={0}
                  max={60}
                  step={5}
                  value={livabilityWeights[field.key]}
                  aria-label={`${field.label}權重`}
                  onChange={(ev) => onLivabilityWeightsChange({
                    ...livabilityWeights,
                    [field.key]: Number(ev.target.value),
                  })}
                />
                <span className={styles.settingsWeightValue}>{livabilityWeights[field.key]}%</span>
              </label>
            ))}
            {weightsChanged && (
              <button
                type="button"
                className={styles.settingsWeightReset}
                onClick={() => onLivabilityWeightsChange({ ...DEFAULT_LIVABILITY_WEIGHTS })}
              >
                回復預設權重
              </button>
            )}
          </div>
        </section>

        <section className={styles.settingsSection} aria-label="評分方式">
          <h3 className={styles.settingsSectionTitle}>評分方式</h3>
          <div className={guideStyles.scoringGuideBody}>
            <p className={guideStyles.scoringGuideLead}>
              總分＝四項加分加權平均 − 災害扣分 − 嫌惡扣分（0–100）；預設顯示縣市分數，行政區卡片為該區近 4 季成交建物之平均。
            </p>
            <ul className={guideStyles.scoringGuideList}>
              {LIVABILITY_SCORING_RULES.map((entry) => (
                <li key={entry.label}>
                  <strong>{entry.label}：</strong>{entry.rule}
                </li>
              ))}
            </ul>
            <div className={guideStyles.scoringGuideFaqTitle}>為何附近明明有超商，分數卻偏低？</div>
            <ul className={guideStyles.scoringGuideList}>
              {LIVABILITY_LOW_SCORE_EXPLANATIONS.map((text) => (
                <li key={text}>{text}</li>
              ))}
            </ul>
          </div>
        </section>
      </div>
    </div>
  );
}

import { useEffect, useRef } from 'react';
import styles from './SettingsPanel.module.css';

export type SettingsPanelProps = {
  open: boolean;
  /** 寺廟／宮廟是否列入嫌惡設施計分（預設 false）。 */
  includeTempleNimby: boolean;
  onIncludeTempleNimbyChange: (next: boolean) => void;
  onClose: () => void;
};

/**
 * 設定面板（2026-12-09 新增）：頁首齒輪按鈕開啟的 modal。
 * v1 僅「評分偏好」一區一項 — 寺廟／宮廟計分開關；之後的偏好往此面板新增區塊，不另開入口。
 * 開關切換即時生效（逐棟分數、建物明細、行政區平均分同步換成預算的另一組分數），並存 localStorage。
 */
export function SettingsPanel({ open, includeTempleNimby, onIncludeTempleNimbyChange, onClose }: SettingsPanelProps) {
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
        </section>
      </div>
    </div>
  );
}

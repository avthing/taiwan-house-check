import styles from './NimbyFilterControls.module.css';
import {
  NIMBY_SUBCATEGORIES,
  applyNimbyDisplayPreset,
  toggleNimbySubcategory,
} from './nimbyDisplayFilter';
import type { NimbyDisplayFilterState } from './nimbyDisplayFilter';

export type NimbyFilterControlsProps = {
  filter: NimbyDisplayFilterState;
  tabIndex?: number;
  onChange: (next: NimbyDisplayFilterState) => void;
};

/**
 * 嫌惡設施子類別顯示勾選（嵌於圖層面板的嫌惡設施項目內）。
 * 純顯示篩選：不影響評分（面板內有明示小字）。
 */
export function NimbyFilterControls({ filter, tabIndex, onChange }: NimbyFilterControlsProps) {
  const hidden = new Set(filter.hidden);
  return (
    <div className={styles.nimbyFilterControls} aria-label="嫌惡設施子類別顯示篩選">
      <div className={styles.nimbyFilterPresets} role="group" aria-label="顯示篩選快捷">
        <button
          type="button"
          className={styles.nimbyFilterPresetBtn}
          tabIndex={tabIndex}
          onClick={() => onChange(applyNimbyDisplayPreset('all'))}
        >
          全部
        </button>
        <button
          type="button"
          className={styles.nimbyFilterPresetBtn}
          tabIndex={tabIndex}
          onClick={() => onChange(applyNimbyDisplayPreset('scored'))}
        >
          只看計分項目
        </button>
        <button
          type="button"
          className={styles.nimbyFilterPresetBtn}
          tabIndex={tabIndex}
          onClick={() => onChange(applyNimbyDisplayPreset('none'))}
        >
          清空
        </button>
      </div>
      <div className={styles.nimbyFilterList}>
        {NIMBY_SUBCATEGORIES.map((subcategory) => (
          <label key={subcategory} className={styles.nimbyFilterItem}>
            <input
              type="checkbox"
              checked={!hidden.has(subcategory)}
              tabIndex={tabIndex}
              onChange={() => onChange(toggleNimbySubcategory(filter, subcategory))}
            />
            <span>{subcategory}</span>
          </label>
        ))}
      </div>
      <p className={styles.nimbyFilterNote}>顯示篩選不影響評分</p>
    </div>
  );
}

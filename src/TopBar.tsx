import type { ReactNode } from 'react';
import { CITY_CONFIGS } from './cityConfig';
import type { UiMode } from './modePreference';
import styles from './TopBar.module.css';

export type TopBarProps = {
  cityId: string;
  onCityChange: (cityId: string) => void;
  onOpenSettings: () => void;
  /** 地址搜尋插槽（放頂部指令列中央，/ 快捷鍵由 AddressSearch 提供）。 */
  addressSearchSlot: ReactNode;
  /** 介面模式與切換（雙模式第一批）：新手簡潔版／專家完整版。 */
  mode: UiMode;
  onModeChange: (mode: UiMode) => void;
};

/** 頂部指令列（Phase 4，依 ui-draft）：品牌＋地址搜尋＋城市切換＋模式切換＋設定。 */
export function TopBar({ cityId, onCityChange, onOpenSettings, addressSearchSlot, mode, onModeChange }: TopBarProps) {
  return (
    <header className={styles.topBar}>
      <h1 className={styles.brand}>台灣買房環境查詢地圖</h1>
      <div className={styles.searchSlot}>{addressSearchSlot}</div>
      <div className={styles.citySwitcher}>
        <select
          className={styles.citySwitcherSelect}
          aria-label="切換城市"
          value={cityId}
          onChange={(ev) => onCityChange(ev.target.value)}
        >
          {CITY_CONFIGS.map((city) => (
            <option key={city.id} value={city.id}>
              {city.name}
            </option>
          ))}
        </select>
      </div>
      <div className={styles.modeSwitch} role="group" aria-label="切換模式">
        <button
          type="button"
          className={styles.modeBtn}
          aria-label="新手模式"
          aria-pressed={mode === 'novice'}
          onClick={() => onModeChange('novice')}
        >
          新手
        </button>
        <button
          type="button"
          className={styles.modeBtn}
          aria-label="專家模式"
          aria-pressed={mode === 'expert'}
          onClick={() => onModeChange('expert')}
        >
          專家
        </button>
      </div>
      <button
        type="button"
        className={styles.gearBtn}
        aria-label="設定"
        title="設定"
        onClick={onOpenSettings}
      >
        <svg viewBox="0 0 24 24" width="20" height="20" aria-hidden="true" focusable="false">
          <path
            fill="currentColor"
            d="M19.14 12.94c.04-.3.06-.61.06-.94s-.02-.64-.07-.94l2.03-1.58a.49.49 0 0 0 .12-.61l-1.92-3.32a.488.488 0 0 0-.59-.22l-2.39.96c-.5-.38-1.03-.7-1.62-.94l-.36-2.54a.484.484 0 0 0-.48-.41h-3.84c-.24 0-.43.17-.47.41l-.36 2.54c-.59.24-1.13.57-1.62.94l-2.39-.96c-.22-.08-.47 0-.59.22L2.74 8.87c-.12.21-.08.47.12.61l2.03 1.58c-.05.3-.09.63-.09.94s.02.64.07.94l-2.03 1.58a.49.49 0 0 0-.12.61l1.92 3.32c.12.22.37.29.59.22l2.39-.96c.5.38 1.03.7 1.62.94l.36 2.54c.05.24.24.41.48.41h3.84c.24 0 .44-.17.47-.41l.36-2.54c.59-.24 1.13-.56 1.62-.94l2.39.96c.22.08.47 0 .59-.22l1.92-3.32c.12-.22.07-.47-.12-.61l-2.01-1.58ZM12 15.6a3.6 3.6 0 1 1 0-7.2 3.6 3.6 0 0 1 0 7.2Z"
          />
        </svg>
      </button>
    </header>
  );
}

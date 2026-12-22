import { useEffect, useRef, useState } from 'react';
import type { KeyboardEvent, ReactNode } from 'react';
import { CITY_CONFIGS } from './cityConfig';
import { escapePriority, useEscapeLayer } from './escapeLayers';
import type { UiMode } from './modePreference';
import styles from './TopBar.module.css';

export type TopBarProps = {
  cityId: string;
  onCityChange: (cityId: string) => void;
  onOpenSettings: () => void;
  /** 開啟意見回饋表單（新手／專家模式都顯示）。 */
  onOpenFeedback: () => void;
  /** 開啟問號互動引導（新手／專家模式都顯示，點了才開始）。 */
  onOpenGuide: () => void;
  /** 地址搜尋插槽（放頂部指令列中央，/ 快捷鍵由 AddressSearch 提供）。 */
  addressSearchSlot: ReactNode;
  /** 介面模式與切換（雙模式第一批）：新手簡潔版／專家完整版。 */
  mode: UiMode;
  onModeChange: (mode: UiMode) => void;
};

const MENU_LINKS = [
  { href: '/intro', label: '網站介紹' },
  { href: '/sources', label: '資料來源' },
  { href: '/privacy', label: '隱私聲明' },
];

/** 低頻項目收進「更多」：方向鍵移動、Enter 選取、Esc／點外面／焦點移出即關閉。 */
function MoreMenu({ onOpenGuide }: { onOpenGuide: () => void }) {
  const [open, setOpen] = useState(false);
  const rootRef = useRef<HTMLDivElement>(null);
  const buttonRef = useRef<HTMLButtonElement>(null);
  const menuRef = useRef<HTMLDivElement>(null);
  const items = () => [...(menuRef.current?.querySelectorAll<HTMLElement>('[role="menuitem"]') ?? [])];

  useEscapeLayer(escapePriority.popover, open, () => {
    setOpen(false);
    buttonRef.current?.focus();
  });

  useEffect(() => {
    if (!open) return;
    items()[0]?.focus();
    const onPointerDown = (event: PointerEvent) => {
      if (!rootRef.current?.contains(event.target as Node)) setOpen(false);
    };
    document.addEventListener('pointerdown', onPointerDown);
    return () => document.removeEventListener('pointerdown', onPointerDown);
  }, [open]);

  function handleKeyDown(event: KeyboardEvent) {
    const list = items();
    const index = list.indexOf(document.activeElement as HTMLElement);
    const next = {
      ArrowDown: (index + 1) % list.length,
      ArrowUp: (index - 1 + list.length) % list.length,
      Home: 0,
      End: list.length - 1,
    }[event.key];
    if (next === undefined) return;
    event.preventDefault();
    list[next]?.focus();
  }

  return (
    <div
      className={styles.moreWrap}
      ref={rootRef}
      onBlur={(event) => {
        if (event.relatedTarget && !rootRef.current?.contains(event.relatedTarget as Node)) setOpen(false);
      }}
    >
      <button
        ref={buttonRef}
        type="button"
        className={styles.moreBtn}
        aria-haspopup="menu"
        aria-expanded={open}
        onClick={() => setOpen((value) => !value)}
      >
        更多 <span aria-hidden="true">▾</span>
      </button>
      {open && (
        <div ref={menuRef} className={styles.menu} role="menu" aria-label="更多" onKeyDown={handleKeyDown}>
          <button
            type="button"
            role="menuitem"
            tabIndex={-1}
            className={styles.menuItem}
            onClick={() => {
              setOpen(false);
              onOpenGuide();
            }}
          >
            使用說明
          </button>
          {MENU_LINKS.map((link) => (
            <a key={link.href} role="menuitem" tabIndex={-1} className={styles.menuItem} href={link.href}>
              {link.label}
            </a>
          ))}
        </div>
      )}
    </div>
  );
}

/** 頂部指令列（Phase 4，依 ui-draft）：品牌＋地址搜尋＋城市切換＋模式切換＋回饋＋設定。 */
export function TopBar({ cityId, onCityChange, onOpenSettings, onOpenFeedback, onOpenGuide, addressSearchSlot, mode, onModeChange }: TopBarProps) {
  return (
    <header className={styles.topBar}>
      <h1 className={styles.brand}>
        <a className={styles.brandLink} href="/intro" aria-label="回網站介紹頁" title="回網站介紹頁">
          台灣買房環境查詢地圖
        </a>
      </h1>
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
        className={styles.feedbackBtn}
        aria-label="意見回饋"
        title="意見回饋"
        onClick={onOpenFeedback}
      >
        <svg viewBox="0 0 24 24" width="16" height="16" aria-hidden="true" focusable="false">
          <path
            fill="none"
            stroke="currentColor"
            strokeWidth="1.8"
            strokeLinejoin="round"
            d="M4 5.5A1.5 1.5 0 0 1 5.5 4h13A1.5 1.5 0 0 1 20 5.5v9A1.5 1.5 0 0 1 18.5 16H9l-5 4.5v-15Z"
          />
        </svg>
        回饋
      </button>
      <MoreMenu onOpenGuide={onOpenGuide} />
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

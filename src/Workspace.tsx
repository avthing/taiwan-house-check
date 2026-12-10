import { useEffect, useRef } from 'react';
import type { ReactNode } from 'react';
import styles from './Workspace.module.css';
import type { UiMode } from './modePreference';

export type WorkspaceTab = 'explore' | 'layers' | 'finder';

export type WorkspaceProps = {
  open: boolean;
  tab: WorkspaceTab;
  onTabChange: (tab: WorkspaceTab) => void;
  onOpenChange: (open: boolean) => void;
  /** 探索篩選頁（SearchFilterPanel）。 */
  exploreSlot: ReactNode;
  /** 全部圖層頁（LayerPanel）。 */
  layersSlot: ReactNode;
  /** 條件找房頁（ConditionFinderPanel）。 */
  finderSlot: ReactNode;
  /**
   * 介面模式（雙模式第二批）：novice 時工作區頂部放找房快捷，
   * 圖層開關與篩選面板收進「進階」按鈕；expert（預設）維持原有三個分頁。
   */
  mode?: UiMode;
  /** 新手模式找房快捷（僅 novice 傳入）。 */
  quickSlot?: ReactNode;
  /** 新手模式「進階」展開狀態（僅 novice 有效；預設收合）。 */
  advancedOpen?: boolean;
  onAdvancedOpenChange?: (open: boolean) => void;
};

/**
 * 左側單一工作區（Phase 4，依 ui-draft）：頂部分頁切換探索篩選／全部圖層／條件找房。
 * 導覽做成可切換結構：日後若改回左側 rail，只要換掉 tabs 區塊即可。
 */
export function Workspace({
  open,
  tab,
  onTabChange,
  onOpenChange,
  exploreSlot,
  layersSlot,
  finderSlot,
  mode = 'expert',
  quickSlot,
  advancedOpen = false,
  onAdvancedOpenChange,
}: WorkspaceProps) {
  const asideRef = useRef<HTMLElement>(null);
  const isNovice = mode === 'novice';

  // 收合時透過 inert 禁止工作區內任何元素被 Tab 聚焦
  useEffect(() => {
    const el = asideRef.current;
    if (!el) return;
    if (open) el.removeAttribute('inert');
    else el.setAttribute('inert', '');
  }, [open ]);

  // 按下 Escape 關閉工作區（成交明細開啟時由明細面板先攔截）
  useEffect(() => {
    if (!open) return;
    function onKeyDown(e: KeyboardEvent) {
      if (e.key === 'Escape') onOpenChange(false);
    }
    window.addEventListener('keydown', onKeyDown);
    return () => window.removeEventListener('keydown', onKeyDown);
  }, [open, onOpenChange]);

  return (
    <aside
      ref={asideRef}
      className={`${styles.workspace}${open ? '' : ` ${styles.isClosed}`}`}
      aria-label="工作區"
    >
      {isNovice && (
        <>
          <div className={`${styles.noviceQuick}${advancedOpen ? ` ${styles.isAdvancedOpen}` : ''}`}>
            {quickSlot}
          </div>
          <div className={styles.noviceAdvancedRow}>
            <button
              type="button"
              className={styles.advancedBtn}
              aria-expanded={advancedOpen}
              onClick={() => onAdvancedOpenChange?.(!advancedOpen)}
            >
              進階 {advancedOpen ? '▴' : '▾'}
            </button>
            <button
              type="button"
              className={styles.collapseBtn}
              aria-label="收合工作區"
              onClick={() => onOpenChange(false)}
            >
              ‹
            </button>
          </div>
        </>
      )}
      {(!isNovice || advancedOpen) && (
        <>
          <div className={styles.workspaceHeader}>
            <div className={styles.tabs} role="tablist" aria-label="工作區分頁">
              <button
                type="button"
                role="tab"
                aria-selected={tab === 'explore'}
                className={`${styles.tabBtn}${tab === 'explore' ? ` ${styles.isActive}` : ''}`}
                onClick={() => onTabChange('explore')}
              >
                探索篩選
              </button>
              <button
                type="button"
                role="tab"
                aria-selected={tab === 'layers'}
                className={`${styles.tabBtn}${tab === 'layers' ? ` ${styles.isActive}` : ''}`}
                onClick={() => onTabChange('layers')}
              >
                全部圖層
              </button>
              <button
                type="button"
                role="tab"
                aria-selected={tab === 'finder'}
                className={`${styles.tabBtn}${tab === 'finder' ? ` ${styles.isActive}` : ''}`}
                onClick={() => onTabChange('finder')}
              >
                條件找房
              </button>
            </div>
            <button
              type="button"
              className={styles.collapseBtn}
              aria-label="收合工作區"
              onClick={() => onOpenChange(false)}
            >
              ‹
            </button>
          </div>
          <div className={styles.workspaceBody}>
            {tab === 'explore' ? exploreSlot : tab === 'layers' ? layersSlot : finderSlot}
          </div>
        </>
      )}
    </aside>
  );
}

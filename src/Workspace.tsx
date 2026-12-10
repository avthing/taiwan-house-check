import { useEffect, useRef } from 'react';
import type { ReactNode } from 'react';
import styles from './Workspace.module.css';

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
};

/**
 * 左側單一工作區（Phase 4，依 ui-draft）：頂部分頁切換探索篩選／全部圖層／條件找房。
 * 導覽做成可切換結構：日後若改回左側 rail，只要換掉 tabs 區塊即可。
 */
export function Workspace({ open, tab, onTabChange, onOpenChange, exploreSlot, layersSlot, finderSlot }: WorkspaceProps) {
  const asideRef = useRef<HTMLElement>(null);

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
    </aside>
  );
}

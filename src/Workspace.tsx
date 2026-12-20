import { useEffect, useRef } from 'react';
import type { ReactNode } from 'react';
import { escapePriority, useEscapeLayer } from './escapeLayers';
import styles from './Workspace.module.css';

export type WorkspaceTab = 'filters' | 'layers';

export type WorkspaceProps = {
  open: boolean;
  tab: WorkspaceTab;
  onTabChange: (tab: WorkspaceTab) => void;
  onOpenChange: (open: boolean) => void;
  /** 篩選條件頁（FilterPanel：條件、搜尋範圍與推薦前 10 名，新手與專家同一份）。 */
  filtersSlot: ReactNode;
  /** 全部圖層頁（LayerPanel）。 */
  layersSlot: ReactNode;
};

/**
 * 左側單一工作區（Phase 4，依 ui-draft）：頂部分頁切換篩選條件／全部圖層，新手與專家相同。
 * 導覽做成可切換結構：日後若改回左側 rail，只要換掉 tabs 區塊即可。
 */
export function Workspace({
  open,
  tab,
  onTabChange,
  onOpenChange,
  filtersSlot,
  layersSlot,
}: WorkspaceProps) {
  const asideRef = useRef<HTMLElement>(null);

  // 收合時透過 inert 禁止工作區內任何元素被 Tab 聚焦
  useEffect(() => {
    const el = asideRef.current;
    if (!el) return;
    if (open) el.removeAttribute('inert');
    else el.setAttribute('inert', '');
  }, [open]);

  useEscapeLayer(escapePriority.workspace, open, () => onOpenChange(false));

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
            aria-selected={tab === 'filters'}
            className={`${styles.tabBtn}${tab === 'filters' ? ` ${styles.isActive}` : ''}`}
            onClick={() => onTabChange('filters')}
          >
            篩選條件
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
        {tab === 'filters' ? filtersSlot : layersSlot}
      </div>
    </aside>
  );
}

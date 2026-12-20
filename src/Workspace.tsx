import { useEffect, useLayoutEffect, useRef } from 'react';
import type { ReactNode } from 'react';
import { escapePriority, useEscapeLayer } from './escapeLayers';
import styles from './Workspace.module.css';
import type { UiMode } from './modePreference';
import { prefersReducedMotion } from './motion/reducedMotion';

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
  /**
   * 介面模式：novice 時篩選條件直接放在工作區頂部（沒有分頁），
   * 只有全部圖層收進「進階」按鈕；expert（預設）用「篩選條件／全部圖層」兩個分頁。
   */
  mode?: UiMode;
  /** 新手模式「進階」展開狀態（僅 novice 有效；預設收合）。 */
  advancedOpen?: boolean;
  onAdvancedOpenChange?: (open: boolean) => void;
};

function scrollToAdvanced(workspace: HTMLElement, row: HTMLElement, toggle: HTMLButtonElement) {
  toggle.focus({ preventScroll: true });
  if (prefersReducedMotion()) workspace.scrollTop = row.offsetTop;
  else workspace.scrollTo({ top: row.offsetTop, behavior: 'smooth' });
}

/**
 * 左側單一工作區（Phase 4，依 ui-draft）：專家頂部分頁切換篩選條件／全部圖層；新手篩選條件置頂、進階只展開全部圖層。
 * 導覽做成可切換結構：日後若改回左側 rail，只要換掉 tabs 區塊即可。
 */
export function Workspace({
  open,
  tab,
  onTabChange,
  onOpenChange,
  filtersSlot,
  layersSlot,
  mode = 'expert',
  advancedOpen = false,
  onAdvancedOpenChange,
}: WorkspaceProps) {
  const asideRef = useRef<HTMLElement>(null);
  const quickRef = useRef<HTMLDivElement>(null);
  const advancedToggleRef = useRef<HTMLButtonElement>(null);
  const advancedRowRef = useRef<HTMLDivElement>(null);
  const previousAdvancedOpen = useRef(advancedOpen);
  const isNovice = mode === 'novice';
  const noviceExpanded = isNovice && advancedOpen;

  // 收合時透過 inert 禁止工作區內任何元素被 Tab 聚焦
  useEffect(() => {
    const el = asideRef.current;
    if (!el) return;
    if (open) el.removeAttribute('inert');
    else el.setAttribute('inert', '');
  }, [open]);

  useEscapeLayer(escapePriority.workspace, open, () => onOpenChange(false));

  useLayoutEffect(() => {
    const changed = previousAdvancedOpen.current !== advancedOpen;
    previousAdvancedOpen.current = advancedOpen;
    const workspace = asideRef.current;
    const toggle = advancedToggleRef.current;
    const row = advancedRowRef.current;
    if (!changed || !isNovice || !open || !workspace || !toggle) return;

    // 展開與收合會替換按鈕，將焦點移到對應的新按鈕，讓鍵盤仍能繼續操作。
    if (advancedOpen) {
      if (row) scrollToAdvanced(workspace, row, toggle);
    } else {
      toggle.focus({ preventScroll: true });
      workspace.scrollTop = 0;
      if (quickRef.current) quickRef.current.scrollTop = 0;
    }
  }, [advancedOpen, isNovice, open]);

  return (
    <aside
      ref={asideRef}
      className={`${styles.workspace}${open ? '' : ` ${styles.isClosed}`}${noviceExpanded ? ` ${styles.noviceExpanded}` : ''}`}
      aria-label="工作區"
      data-novice-advanced={noviceExpanded || undefined}
    >
      {isNovice && <div ref={quickRef} className={styles.noviceQuick}>{filtersSlot}</div>}
      {isNovice && !advancedOpen && (
        <div className={styles.noviceAdvancedRow}>
          <button
            ref={advancedToggleRef}
            type="button"
            className={styles.advancedBtn}
            aria-expanded={false}
            onClick={() => onAdvancedOpenChange?.(true)}
          >
            進階 ▾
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
      )}
      {noviceExpanded && (
        <div ref={advancedRowRef} className={styles.advancedHeadingRow}>
          <button
            ref={advancedToggleRef}
            type="button"
            className={styles.advancedHeading}
            aria-expanded={true}
            onClick={() => onAdvancedOpenChange?.(false)}
          >
            <span>全部圖層</span>
            <span>收合 <span aria-hidden="true">▴</span></span>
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
      )}
      {noviceExpanded && <div className={styles.workspaceBody}>{layersSlot}</div>}
      {!isNovice && (
        <>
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
        </>
      )}
    </aside>
  );
}

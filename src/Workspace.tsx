import { useEffect, useLayoutEffect, useRef } from 'react';
import type { ReactNode } from 'react';
import { escapePriority, useEscapeLayer } from './escapeLayers';
import styles from './Workspace.module.css';
import type { UiMode } from './modePreference';
import { prefersReducedMotion } from './motion/reducedMotion';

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
  /** 新手模式找房快捷，可用回呼開啟並捲到條件找房。 */
  quickSlot?: (showFullFinder: () => void) => ReactNode;
  /** 新手模式「進階」展開狀態（僅 novice 有效；預設收合）。 */
  advancedOpen?: boolean;
  onAdvancedOpenChange?: (open: boolean) => void;
};

function scrollToAdvanced(workspace: HTMLElement, heading: HTMLButtonElement) {
  heading.focus({ preventScroll: true });
  if (prefersReducedMotion()) workspace.scrollTop = heading.offsetTop;
  else workspace.scrollTo({ top: heading.offsetTop, behavior: 'smooth' });
}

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
  const quickRef = useRef<HTMLDivElement>(null);
  const advancedToggleRef = useRef<HTMLButtonElement>(null);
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
    if (!changed || !isNovice || !open || !workspace || !toggle) return;

    // 展開與收合會替換按鈕，將焦點移到對應的新按鈕，讓鍵盤仍能繼續操作。
    if (advancedOpen) {
      scrollToAdvanced(workspace, toggle);
    } else {
      toggle.focus({ preventScroll: true });
      workspace.scrollTop = 0;
      if (quickRef.current) quickRef.current.scrollTop = 0;
    }
  }, [advancedOpen, isNovice, open]);

  function showFullFinder() {
    onAdvancedOpenChange?.(true);
    onTabChange('finder');
    const workspace = asideRef.current;
    const heading = advancedToggleRef.current;
    if (noviceExpanded && workspace && heading) scrollToAdvanced(workspace, heading);
  }

  function selectTab(next: WorkspaceTab) {
    const workspace = asideRef.current;
    const heading = advancedToggleRef.current;
    if (noviceExpanded && next !== tab && workspace && heading) {
      // 若已捲入分頁內容，切換時回到分頁開頭，同時讓分頁列留在可見位置。
      workspace.scrollTop = Math.min(workspace.scrollTop, heading.offsetTop + heading.offsetHeight);
    }
    onTabChange(next);
  }

  return (
    <aside
      ref={asideRef}
      className={`${styles.workspace}${open ? '' : ` ${styles.isClosed}`}${noviceExpanded ? ` ${styles.noviceExpanded}` : ''}`}
      aria-label="工作區"
      data-novice-advanced={noviceExpanded || undefined}
    >
      {isNovice && <div ref={quickRef} className={styles.noviceQuick}>{quickSlot?.(showFullFinder)}</div>}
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
        <button
          ref={advancedToggleRef}
          type="button"
          className={styles.advancedHeading}
          aria-expanded={true}
          onClick={() => onAdvancedOpenChange?.(false)}
        >
          <span>進階篩選</span>
          <span>收合 <span aria-hidden="true">▴</span></span>
        </button>
      )}
      {(!isNovice || advancedOpen) && (
        <>
          <div className={`${styles.workspaceHeader}${noviceExpanded ? ` ${styles.stickyTabs}` : ''}`}>
            <div className={styles.tabs} role="tablist" aria-label="工作區分頁">
              <button
                type="button"
                role="tab"
                aria-selected={tab === 'explore'}
                className={`${styles.tabBtn}${tab === 'explore' ? ` ${styles.isActive}` : ''}`}
                onClick={() => selectTab('explore')}
              >
                探索篩選
              </button>
              <button
                type="button"
                role="tab"
                aria-selected={tab === 'layers'}
                className={`${styles.tabBtn}${tab === 'layers' ? ` ${styles.isActive}` : ''}`}
                onClick={() => selectTab('layers')}
              >
                全部圖層
              </button>
              <button
                type="button"
                role="tab"
                aria-selected={tab === 'finder'}
                className={`${styles.tabBtn}${tab === 'finder' ? ` ${styles.isActive}` : ''}`}
                onClick={() => selectTab('finder')}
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

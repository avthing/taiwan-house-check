import { useEffect, useRef } from 'react';
import type { ReactNode } from 'react';
import styles from './Inspector.module.css';
import {
  INSPECTOR_WIDTH_MOBILE_BREAKPOINT,
  clampInspectorWidth,
} from './inspectorWidth';

export type InspectorProps = {
  /** 是否展開（有選取建物或位置評分點時為 true）。 */
  open: boolean;
  /** 目前寬度（px，TaipeiMap 持有；預設 380、範圍 320～640）。 */
  width: number;
  /** 拖曳中即時呼叫（已夾住）；TaipeiMap 於此同步改寬並 map.resize。 */
  onWidthChange: (width: number) => void;
  /** 放開滑鼠／鍵盤調整後呼叫（TaipeiMap 於此寫回 localStorage）。 */
  onWidthCommit: (width: number) => void;
  children: ReactNode;
};

/** 鍵盤調整步進（方向鍵一次 16px；左鍵加寬、右鍵縮窄，與左緣拖曳同向）。 */
const KEYBOARD_STEP = 16;

/**
 * 右側檢視面板（Phase 4，依 ui-draft）：選取才展開，承載成交明細／位置評分。
 * 2026-12-10 Barry 拍板：左緣可拖曳調整寬度（320～640px，預設 380px），
 * 拖曳時地圖即時重排；行動版（≤899px，底部面板）不給拖。
 */
export function Inspector({ open, width, onWidthChange, onWidthCommit, children }: InspectorProps) {
  const asideRef = useRef<HTMLElement>(null);
  const widthRef = useRef(width);
  widthRef.current = width;
  const dragRef = useRef<{ startX: number; startWidth: number } | null>(null);

  // 收合時透過 inert 禁止檢視面板內任何元素被 Tab 聚焦
  useEffect(() => {
    const el = asideRef.current;
    if (!el) return;
    if (open) el.removeAttribute('inert');
    else el.setAttribute('inert', '');
  }, [open]);

  function startDrag(e: React.PointerEvent<HTMLDivElement>) {
    if (typeof window !== 'undefined' && window.innerWidth < INSPECTOR_WIDTH_MOBILE_BREAKPOINT) return;
    if (e.button !== undefined && e.button !== 0) return;
    e.preventDefault();
    dragRef.current = { startX: e.clientX, startWidth: widthRef.current };
    const onMove = (ev: PointerEvent) => {
      const drag = dragRef.current;
      if (!drag) return;
      // 左緣把手：往左拖（clientX 變小）加寬，往右拖縮窄。
      onWidthChange(clampInspectorWidth(drag.startWidth + (drag.startX - ev.clientX)));
    };
    const onUp = () => {
      dragRef.current = null;
      window.removeEventListener('pointermove', onMove);
      window.removeEventListener('pointerup', onUp);
      window.removeEventListener('pointercancel', onUp);
      onWidthCommit(widthRef.current);
    };
    window.addEventListener('pointermove', onMove);
    window.addEventListener('pointerup', onUp);
    window.addEventListener('pointercancel', onUp);
  }

  function onHandleKeyDown(e: React.KeyboardEvent<HTMLDivElement>) {
    if (e.key !== 'ArrowLeft' && e.key !== 'ArrowRight') return;
    e.preventDefault();
    const next = clampInspectorWidth(widthRef.current + (e.key === 'ArrowLeft' ? KEYBOARD_STEP : -KEYBOARD_STEP));
    onWidthChange(next);
    onWidthCommit(next);
  }

  return (
    <aside
      ref={asideRef}
      className={`${styles.inspector}${open ? '' : ` ${styles.isClosed}`}`}
      aria-label="檢視面板"
    >
      <div
        role="separator"
        aria-orientation="vertical"
        aria-label="拖曳調整檢視面板寬度"
        aria-valuenow={width}
        aria-valuemin={320}
        aria-valuemax={640}
        tabIndex={0}
        className={styles.resizeHandle}
        onPointerDown={startDrag}
        onKeyDown={onHandleKeyDown}
      />
      {children}
    </aside>
  );
}

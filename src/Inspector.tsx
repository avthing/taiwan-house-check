import { useEffect, useRef } from 'react';
import type { ReactNode } from 'react';
import styles from './Inspector.module.css';

export type InspectorProps = {
  /** 是否展開（有選取建物或位置評分點時為 true）。 */
  open: boolean;
  children: ReactNode;
};

/** 右側檢視面板（Phase 4，依 ui-draft）：選取才展開，承載成交明細／位置評分。 */
export function Inspector({ open, children }: InspectorProps) {
  const asideRef = useRef<HTMLElement>(null);

  // 收合時透過 inert 禁止檢視面板內任何元素被 Tab 聚焦
  useEffect(() => {
    const el = asideRef.current;
    if (!el) return;
    if (open) el.removeAttribute('inert');
    else el.setAttribute('inert', '');
  }, [open ]);

  return (
    <aside
      ref={asideRef}
      className={`${styles.inspector}${open ? '' : ` ${styles.isClosed}`}`}
      aria-label="檢視面板"
    >
      {children}
    </aside>
  );
}

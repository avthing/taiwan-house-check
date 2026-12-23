import { useLayoutEffect, useRef, type ReactNode, type RefObject } from 'react';
import styles from './ModalDialog.module.css';

const FOCUSABLE = 'a[href], button, input, select, textarea, summary, [tabindex]';

/** 掛載即開啟的 modal：背景不可聚焦、Tab 在視窗內循環、卸載後焦點回到原按鈕。Esc 由 escapeLayers 處理。 */
export function ModalDialog({ label, className, initialFocus, onBackdropClick, children }: {
  label: string;
  className: string;
  initialFocus: RefObject<HTMLElement | null>;
  onBackdropClick: () => void;
  children: ReactNode;
}) {
  const dialog = useRef<HTMLDialogElement>(null);

  useLayoutEffect(() => {
    const previous = document.activeElement;
    const modal = dialog.current!;
    if (modal.showModal) modal.showModal();
    else modal.open = true;
    initialFocus.current?.focus();
    return () => {
      modal.close?.();
      if (previous instanceof HTMLElement) previous.focus();
    };
  }, [initialFocus]);

  function focusEdge(last: boolean) {
    const items = [...dialog.current!.querySelectorAll<HTMLElement>(FOCUSABLE)]
      .filter((el) => el.tabIndex >= 0 && !el.matches(':disabled') && !el.dataset.edge);
    if (last) items.reverse();
    // 收合區塊內的元素 focus 不進去，往下一個試。
    items.some((el) => {
      el.focus();
      return document.activeElement === el;
    });
  }

  return (
    <dialog
      ref={dialog}
      className={`${styles.dialog} ${className}`}
      role="dialog"
      aria-modal="true"
      aria-label={label}
      onClick={(event) => {
        if (event.target === event.currentTarget) onBackdropClick();
      }}
    >
      <span className={styles.edge} data-edge="start" tabIndex={0} onFocus={() => focusEdge(true)} />
      {children}
      <span className={styles.edge} data-edge="end" tabIndex={0} onFocus={() => focusEdge(false)} />
    </dialog>
  );
}

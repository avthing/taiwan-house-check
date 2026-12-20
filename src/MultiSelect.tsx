import { useEffect, useId, useRef, useState } from 'react';
import { escapePriority, useEscapeLayer } from './escapeLayers';
import styles from './MultiSelect.module.css';

export type MultiSelectOption = { value: string; label: string; hint?: string };

export type MultiSelectProps = {
  /** 按鈕的無障礙名稱（同時是清單的群組名稱）。 */
  label: string;
  options: readonly MultiSelectOption[];
  selected: readonly string[];
  onChange: (next: string[]) => void;
  /** 一個都沒選時按鈕上顯示的字（預設「不限」）。 */
  emptyLabel?: string;
  /** 至少要保留幾個（搜尋範圍至少要有一個縣市）。 */
  minSelected?: number;
  disabled?: boolean;
};

/**
 * 可複選的下拉：按鈕開關，點外面或 Esc 關閉（Esc 只關它，不關工作區）。
 * 選項保持原本的排列順序，不依點選順序。
 */
export function MultiSelect({
  label,
  options,
  selected,
  onChange,
  emptyLabel = '不限',
  minSelected = 0,
  disabled = false,
}: MultiSelectProps) {
  const [open, setOpen] = useState(false);
  const rootRef = useRef<HTMLDivElement>(null);
  const buttonRef = useRef<HTMLButtonElement>(null);
  const listId = useId();

  useEscapeLayer(escapePriority.popover, open, () => {
    setOpen(false);
    buttonRef.current?.focus();
  });

  useEffect(() => {
    if (!open) return;
    const onPointerDown = (event: PointerEvent) => {
      if (rootRef.current && !rootRef.current.contains(event.target as Node)) setOpen(false);
    };
    document.addEventListener('pointerdown', onPointerDown);
    return () => document.removeEventListener('pointerdown', onPointerDown);
  }, [open]);

  const chosen = options.filter((option) => selected.includes(option.value));
  const summary = chosen.length === 0
    ? emptyLabel
    : chosen.length <= 2
      ? chosen.map((option) => option.label).join('、')
      : `${chosen[0].label} 等 ${chosen.length} 項`;

  function toggle(value: string) {
    const on = selected.includes(value);
    if (on && selected.length <= minSelected) return;
    const next = on ? selected.filter((v) => v !== value) : [...selected, value];
    onChange(options.map((o) => o.value).filter((v) => next.includes(v)));
  }

  return (
    <div className={styles.multiSelect} ref={rootRef}>
      <button
        ref={buttonRef}
        type="button"
        className={styles.trigger}
        aria-label={`${label}：${summary}`}
        aria-haspopup="true"
        aria-expanded={open}
        aria-controls={open ? listId : undefined}
        disabled={disabled}
        onClick={() => setOpen((v) => !v)}
      >
        <span className={styles.summary}>{summary}</span>
        <span aria-hidden="true">{open ? '▴' : '▾'}</span>
      </button>
      {open && (
        <div id={listId} className={styles.popover} role="group" aria-label={label}>
          {options.map((option) => {
            const on = selected.includes(option.value);
            return (
              <label key={option.value} className={styles.option}>
                <input
                  type="checkbox"
                  checked={on}
                  disabled={on && selected.length <= minSelected}
                  onChange={() => toggle(option.value)}
                />
                <span>{option.label}</span>
                {option.hint && <span className={styles.hint}>{option.hint}</span>}
              </label>
            );
          })}
          {minSelected === 0 && selected.length > 0 && (
            <button type="button" className={styles.clear} onClick={() => onChange([])}>清除選取</button>
          )}
        </div>
      )}
    </div>
  );
}

// @vitest-environment jsdom
// #121：設定與回饋視窗的焦點留在視窗內，Esc 關閉後回到原按鈕。
import { act, useState } from 'react';
import { createRoot, type Root } from 'react-dom/client';
import { afterEach, beforeEach, describe, expect, it } from 'vitest';
import { FeedbackPanel } from '../src/FeedbackPanel';
import { SettingsPanel } from '../src/SettingsPanel';

(globalThis as { IS_REACT_ACT_ENVIRONMENT?: boolean }).IS_REACT_ACT_ENVIRONMENT = true;

let container: HTMLDivElement;
let root: Root;
let rerender: () => void;

beforeEach(() => {
  container = document.createElement('div');
  document.body.append(container);
  root = createRoot(container);
});
afterEach(() => {
  act(() => root.unmount());
  container.remove();
});

function Host({ kind }: { kind: 'settings' | 'feedback' }) {
  const [open, setOpen] = useState(false);
  const [, setTick] = useState(0);
  rerender = () => setTick((n) => n + 1);
  const close = () => setOpen(false); // 每次重繪都是新函式，與 TaipeiMap 相同
  return (
    <>
      <button id="trigger" onClick={() => setOpen(true)}>開啟</button>
      {kind === 'settings' ? (
        <SettingsPanel open={open} includeTempleNimby={false} onIncludeTempleNimbyChange={() => {}} onClose={close} />
      ) : (
        <FeedbackPanel open={open} onClose={close} getPageInfo={() => ({}) as never} />
      )}
    </>
  );
}

describe.each(['settings', 'feedback'] as const)('%s 視窗焦點', (kind) => {
  it('Tab 到頭尾會繞回視窗內，重繪不搶焦點，Esc 後回到原按鈕', () => {
    act(() => root.render(<Host kind={kind} />));
    const trigger = container.querySelector<HTMLButtonElement>('#trigger')!;
    trigger.focus();
    act(() => trigger.click());

    const dialog = container.querySelector('dialog')!;
    const inDialog = () => dialog.contains(document.activeElement) && !(document.activeElement as HTMLElement).dataset.edge;
    expect(inDialog()).toBe(true);

    for (const edge of ['start', 'end']) {
      act(() => dialog.querySelector<HTMLElement>(`[data-edge="${edge}"]`)!.focus());
      expect(inDialog()).toBe(true);
    }

    const focused = document.activeElement;
    act(() => rerender());
    expect(document.activeElement).toBe(focused);

    act(() => { window.dispatchEvent(new KeyboardEvent('keydown', { key: 'Escape', bubbles: true })); });
    expect(container.querySelector('dialog')).toBeNull();
    expect(document.activeElement).toBe(trigger);
  });
});

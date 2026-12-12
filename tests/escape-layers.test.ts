// @vitest-environment jsdom

import { expect, it, vi } from 'vitest';
import { escapePriority, handleEscapeKey } from '../src/escapeLayers';

function openLayer(priority: number) {
  let open = true;
  return {
    priority,
    isOpen: () => open,
    close: vi.fn(() => { open = false; }),
  };
}

function keyDown(init: KeyboardEventInit = {}) {
  return new KeyboardEvent('keydown', { key: 'Escape', cancelable: true, ...init });
}

it('每次 ESC 只關閉一個開啟的層，依序處理彈窗、檢視面板、搜尋建議與工作區', () => {
  const workspace = openLayer(escapePriority.workspace);
  const address = openLayer(escapePriority.addressSearch);
  const inspector = openLayer(escapePriority.inspector);
  const settings = openLayer(escapePriority.settings);
  const feedback = openLayer(escapePriority.feedback);
  const layers = [address, settings, workspace, feedback, inspector];

  for (const [index, layer] of [feedback, settings, inspector, address, workspace].entries()) {
    const event = keyDown();
    const stopPropagation = vi.spyOn(event, 'stopPropagation');
    handleEscapeKey(event, layers);
    expect(layer.close).toHaveBeenCalledTimes(1);
    expect(layers.filter((entry) => entry.isOpen())).toHaveLength(layers.length - index - 1);
    expect(event.defaultPrevented).toBe(true);
    expect(stopPropagation).toHaveBeenCalledOnce();
  }
});

it('輸入法組字中按 ESC 時不攔截也不關閉面板', () => {
  const layer = openLayer(escapePriority.inspector);
  const event = keyDown({ isComposing: true });
  const stopPropagation = vi.spyOn(event, 'stopPropagation');
  handleEscapeKey(event, [layer]);
  expect(layer.close).not.toHaveBeenCalled();
  expect(event.defaultPrevented).toBe(false);
  expect(stopPropagation).not.toHaveBeenCalled();
});

it('沒有開啟的層時不攔截 ESC', () => {
  const close = vi.fn();
  const event = keyDown();
  const stopPropagation = vi.spyOn(event, 'stopPropagation');
  handleEscapeKey(event, [{ priority: escapePriority.workspace, isOpen: () => false, close }]);
  expect(close).not.toHaveBeenCalled();
  expect(event.defaultPrevented).toBe(false);
  expect(stopPropagation).not.toHaveBeenCalled();
});

it('持續按住 ESC 時不會連續關閉層級，其他按鍵也不受影響', () => {
  const layer = openLayer(escapePriority.workspace);
  const repeated = keyDown({ repeat: true });
  const other = keyDown({ key: 'Enter' });
  handleEscapeKey(repeated, [layer]);
  handleEscapeKey(other, [layer]);
  expect(layer.close).not.toHaveBeenCalled();
  expect(repeated.defaultPrevented).toBe(true);
  expect(other.defaultPrevented).toBe(false);
});

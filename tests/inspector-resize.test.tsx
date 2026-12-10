// @vitest-environment jsdom

import { act } from 'react';
import { createRoot } from 'react-dom/client';
import type { Root } from 'react-dom/client';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { useState } from 'react';
import { Inspector } from '../src/Inspector';

describe('檢視面板左緣拖曳（2026-12-10 Barry 拍板）', () => {
  let host: HTMLDivElement;
  let root: Root;

  beforeEach(() => {
    vi.stubGlobal('IS_REACT_ACT_ENVIRONMENT', true);
    host = document.createElement('div');
    document.body.append(host);
    root = createRoot(host);
  });

  afterEach(async () => {
    await act(() => root.unmount());
    host.remove();
    vi.clearAllMocks();
    vi.unstubAllGlobals();
  });

  function renderInspector(onCommit: (w: number) => void = () => {}) {
    function Wrapper() {
      const [width, setWidth] = useState(380);
      return (
        <Inspector open width={width} onWidthChange={setWidth} onWidthCommit={onCommit}>
          <div>內容</div>
        </Inspector>
      );
    }
    return act(async () => {
      root.render(<Wrapper />);
    });
  }

  function handle() {
    return host.querySelector('[aria-label="拖曳調整檢視面板寬度"]') as HTMLDivElement;
  }

  it('往左拖 100px 加寬到 480px，放開後 commit 回報最終寬度', async () => {
    const onCommit = vi.fn();
    await renderInspector(onCommit);
    const el = handle();
    expect(el).not.toBeNull();
    expect(el.getAttribute('aria-valuenow')).toBe('380');

    await act(async () => {
      el.dispatchEvent(new MouseEvent('pointerdown', { bubbles: true, clientX: 500, button: 0 }));
    });
    await act(async () => {
      window.dispatchEvent(new MouseEvent('pointermove', { clientX: 400 }));
    });
    expect(handle().getAttribute('aria-valuenow')).toBe('480');
    await act(async () => {
      window.dispatchEvent(new MouseEvent('pointerup', {}));
    });
    expect(onCommit).toHaveBeenCalledWith(480);
  });

  it('往右拖超過上限與下限時夾在 320～640px', async () => {
    await renderInspector();
    const el = handle();
    await act(async () => {
      el.dispatchEvent(new MouseEvent('pointerdown', { bubbles: true, clientX: 500, button: 0 }));
    });
    await act(async () => {
      window.dispatchEvent(new MouseEvent('pointermove', { clientX: 100 }));
    });
    expect(handle().getAttribute('aria-valuenow')).toBe('640');
    await act(async () => {
      window.dispatchEvent(new MouseEvent('pointerup', {}));
    });

    await act(async () => {
      handle().dispatchEvent(new MouseEvent('pointerdown', { bubbles: true, clientX: 500, button: 0 }));
    });
    await act(async () => {
      window.dispatchEvent(new MouseEvent('pointermove', { clientX: 900 }));
    });
    expect(handle().getAttribute('aria-valuenow')).toBe('320');
    await act(async () => {
      window.dispatchEvent(new MouseEvent('pointerup', {}));
    });
  });

  it('鍵盤方向鍵調整寬度：左鍵 +16、右鍵 −16，並立即 commit', async () => {
    const onCommit = vi.fn();
    await renderInspector(onCommit);
    await act(async () => {
      handle().dispatchEvent(new KeyboardEvent('keydown', { key: 'ArrowLeft', bubbles: true }));
    });
    expect(handle().getAttribute('aria-valuenow')).toBe('396');
    expect(onCommit).toHaveBeenCalledWith(396);
    await act(async () => {
      handle().dispatchEvent(new KeyboardEvent('keydown', { key: 'ArrowRight', bubbles: true }));
    });
    expect(handle().getAttribute('aria-valuenow')).toBe('380');
  });

  it('行動版寬度（<900px）不給拖：pointerdown 不改變寬度', async () => {
    const original = window.innerWidth;
    Object.defineProperty(window, 'innerWidth', { configurable: true, value: 800 });
    try {
      const onCommit = vi.fn();
      await renderInspector(onCommit);
      await act(async () => {
        handle().dispatchEvent(new MouseEvent('pointerdown', { bubbles: true, clientX: 500, button: 0 }));
      });
      await act(async () => {
        window.dispatchEvent(new MouseEvent('pointermove', { clientX: 300 }));
      });
      expect(handle().getAttribute('aria-valuenow')).toBe('380');
      expect(onCommit).not.toHaveBeenCalled();
    } finally {
      Object.defineProperty(window, 'innerWidth', { configurable: true, value: original });
    }
  });
});

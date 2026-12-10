// @vitest-environment jsdom

import { act } from 'react';
import type { ReactNode } from 'react';
import { createRoot } from 'react-dom/client';
import type { Root } from 'react-dom/client';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { ErrorBoundary } from '../src/ErrorBoundary';

let host: HTMLDivElement;
let root: Root;

beforeEach(() => {
  vi.stubGlobal('IS_REACT_ACT_ENVIRONMENT', true);
  vi.spyOn(console, 'error').mockImplementation(() => {});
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

function Boom(): ReactNode {
  throw new Error('測試用爆炸');
}

describe('ErrorBoundary', () => {
  it('子樹拋錯時顯示錯誤卡、不讓整頁空白', async () => {
    await act(async () => {
      root.render(
        <ErrorBoundary>
          <Boom />
        </ErrorBoundary>,
      );
    });
    expect(host.querySelector('[role="alert"]')).not.toBeNull();
    expect(host.textContent).toContain('地圖發生錯誤');
    expect(host.textContent).toContain('重新整理頁面');
    expect(host.querySelector('button')?.textContent).toContain('重新整理頁面');
  });

  it('子樹正常時原樣渲染', async () => {
    await act(async () => {
      root.render(
        <ErrorBoundary>
          <p>正常內容</p>
        </ErrorBoundary>,
      );
    });
    expect(host.textContent).toContain('正常內容');
    expect(host.querySelector('[role="alert"]')).toBeNull();
  });
});

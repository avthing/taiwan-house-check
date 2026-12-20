// @vitest-environment jsdom

import { readFileSync } from 'node:fs';
import { act, useState } from 'react';
import { createRoot } from 'react-dom/client';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { Workspace } from '../src/Workspace';
import type { WorkspaceTab } from '../src/Workspace';
import workspaceStyles from '../src/Workspace.module.css';
import filterStyles from '../src/FilterPanel.module.css';

let host: HTMLDivElement;
let root: ReturnType<typeof createRoot>;
let panelStyles: HTMLStyleElement;

// 讓 jsdom 讀取實際溢出與黏貼規則；真正的可捲動高度由瀏覽器量測。
function loadStyles(file: string, module: Record<string, string>) {
  return readFileSync(`src/${file}.module.css`, 'utf8')
    .replace(/\.([A-Za-z]\w*)/g, (_, name: string) => `.${module[name] ?? name}`);
}

beforeEach(() => {
  vi.stubGlobal('IS_REACT_ACT_ENVIRONMENT', true);
  host = document.createElement('div');
  document.body.append(host);
  root = createRoot(host);
  panelStyles = document.createElement('style');
  panelStyles.textContent = [loadStyles('Workspace', workspaceStyles), loadStyles('FilterPanel', filterStyles)].join('\n');
  document.head.append(panelStyles);
});

afterEach(() => {
  act(() => root.unmount());
  host.remove();
  panelStyles.remove();
  vi.unstubAllGlobals();
});

function renderWorkspace(initialTab: WorkspaceTab = 'filters') {
  function Harness() {
    const [open, setOpen] = useState(true);
    const [tab, setTab] = useState(initialTab);
    return (
      <Workspace open={open} onOpenChange={setOpen} tab={tab} onTabChange={setTab}
        filtersSlot={<section>
          <div className={filterStyles.paneBody}>篩選內容</div>
          <footer className={filterStyles.paneFooter}>顯示 3／3 棟</footer>
        </section>}
        layersSlot={<section>圖層內容</section>}
      />
    );
  }
  act(() => root.render(<Harness />));
  return host.querySelector<HTMLElement>('aside[aria-label="工作區"]')!;
}

describe('工作區：篩選條件與全部圖層兩個分頁（新手與專家相同）', () => {
  it('分頁列與內容兩層，沒有「進階」按鈕，條件區自己捲動、底欄黏在底部', () => {
    const workspace = renderWorkspace();
    expect(workspace.className).toBe(workspaceStyles.workspace);
    expect([...workspace.children].map((child) => child.className)).toEqual([
      workspaceStyles.workspaceHeader, workspaceStyles.workspaceBody,
    ]);
    const tabs = [...workspace.querySelectorAll('[role="tab"]')].map((tab) => tab.textContent?.trim());
    expect(tabs).toEqual(['篩選條件', '全部圖層']);
    expect(workspace.firstElementChild?.querySelector('[aria-label="收合工作區"]')).not.toBeNull();
    expect(workspace.querySelector('button[aria-expanded]')).toBeNull();
    expect(workspace.textContent).not.toContain('進階');
    expect(getComputedStyle(workspace.querySelector(`.${filterStyles.paneBody}`)!).overflowY).toBe('auto');
    expect(getComputedStyle(workspace.querySelector('footer')!).position).toBe('sticky');
  });

  it('點分頁切換內容，被選取的分頁標示 aria-selected', () => {
    const workspace = renderWorkspace();
    expect(workspace.textContent).toContain('篩選內容');
    expect(workspace.textContent).not.toContain('圖層內容');
    act(() => workspace.querySelectorAll<HTMLButtonElement>('[role="tab"]')[1].click());
    expect(workspace.textContent).toContain('圖層內容');
    expect(workspace.textContent).not.toContain('篩選內容');
    expect(workspace.querySelector('[role="tab"][aria-selected="true"]')?.textContent?.trim()).toBe('全部圖層');
  });

  it('收合工作區後禁止 Tab 聚焦（inert）', () => {
    const workspace = renderWorkspace();
    act(() => workspace.querySelector<HTMLButtonElement>('[aria-label="收合工作區"]')!.click());
    expect(workspace.hasAttribute('inert')).toBe(true);
  });
});

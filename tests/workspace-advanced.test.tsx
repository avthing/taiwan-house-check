// @vitest-environment jsdom

import { readFileSync } from 'node:fs';
import { act, useState } from 'react';
import { createRoot } from 'react-dom/client';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { Workspace } from '../src/Workspace';
import type { WorkspaceProps, WorkspaceTab } from '../src/Workspace';
import workspaceStyles from '../src/Workspace.module.css';
import filterStyles from '../src/FilterPanel.module.css';
import layerStyles from '../src/LayerPanel.module.css';

let host: HTMLDivElement;
let root: ReturnType<typeof createRoot>;
let panelStyles: HTMLStyleElement;

// 讓 jsdom 讀取實際溢出與黏貼規則；真正的可捲動高度由瀏覽器量測。
function loadStyles(file: string, module: Record<string, string>) {
  return readFileSync(`src/${file}.module.css`, 'utf8')
    .replaceAll(':global([data-novice-advanced])', '[data-novice-advanced]')
    .replace(/\.([A-Za-z]\w*)/g, (_, name: string) => `.${module[name] ?? name}`);
}

beforeEach(() => {
  vi.stubGlobal('IS_REACT_ACT_ENVIRONMENT', true);
  vi.stubGlobal('matchMedia', vi.fn(() => ({ matches: true })));
  host = document.createElement('div');
  document.body.append(host);
  root = createRoot(host);
  panelStyles = document.createElement('style');
  panelStyles.textContent = [
    loadStyles('Workspace', workspaceStyles),
    loadStyles('FilterPanel', filterStyles),
    loadStyles('LayerPanel', layerStyles),
  ].join('\n');
  document.head.append(panelStyles);
});

afterEach(() => {
  act(() => root.unmount());
  host.remove();
  panelStyles.remove();
  vi.restoreAllMocks();
  vi.unstubAllGlobals();
});

function renderWorkspace({ mode = 'novice', initialAdvanced = false, initialTab = 'filters' }: {
  mode?: WorkspaceProps['mode'];
  initialAdvanced?: boolean;
  initialTab?: WorkspaceTab;
} = {}) {
  function Harness() {
    const [advancedOpen, setAdvancedOpen] = useState(initialAdvanced);
    const [open, setOpen] = useState(true);
    const [tab, setTab] = useState(initialTab);
    return (
      <Workspace mode={mode} open={open} onOpenChange={setOpen} tab={tab} onTabChange={setTab}
        advancedOpen={advancedOpen} onAdvancedOpenChange={setAdvancedOpen}
        filtersSlot={<section>
          <div className={filterStyles.paneBody}>篩選內容</div>
          <footer className={filterStyles.paneFooter}>顯示 3／3 棟</footer>
        </section>}
        layersSlot={<section className={layerStyles.layersPane}>圖層內容</section>}
      />
    );
  }
  act(() => root.render(<Harness />));
  return host.querySelector<HTMLElement>('aside[aria-label="工作區"]')!;
}

function click(element: HTMLElement) {
  act(() => element.click());
}

describe('新手工作區：篩選條件置頂、進階只展開全部圖層', () => {
  it('收合時沒有分頁，篩選條件在最上面，進階按鈕與收合工作區並排', () => {
    const workspace = renderWorkspace();
    expect(workspace.querySelector('[role="tablist"]')).toBeNull();
    expect(workspace.firstElementChild?.textContent).toContain('篩選內容');
    expect(getComputedStyle(workspace.firstElementChild!).overflowY).toBe('auto');
    expect(workspace.querySelector('button[aria-expanded="false"]')?.textContent).toContain('進階');
    expect(workspace.querySelector('[aria-label="收合工作區"]')).not.toBeNull();
    expect(workspace.textContent).not.toContain('圖層內容');
  });

  it('展開後篩選條件仍在上方，下方是全部圖層，DOM 只有工作區的溢出允許捲動', () => {
    const workspace = renderWorkspace({ initialAdvanced: true });
    expect(workspace.querySelector('[role="tablist"]')).toBeNull();
    expect(workspace.textContent).toContain('篩選內容');
    expect(workspace.textContent).toContain('圖層內容');
    const scrollContainers = [workspace, ...workspace.querySelectorAll<HTMLElement>('*')]
      .filter((element) => /^(auto|scroll)$/.test(getComputedStyle(element).overflowY));
    expect(scrollContainers).toEqual([workspace]);

    const row = workspace.querySelector<HTMLElement>(`.${workspaceStyles.advancedHeadingRow}`)!;
    expect(getComputedStyle(row).position).toBe('sticky');
    expect(row.querySelector('[aria-label="收合工作區"]')?.textContent?.trim()).toBe('‹');
    const footer = workspace.querySelector('footer')!;
    expect(getComputedStyle(footer).position).toBe('sticky');
    expect(getComputedStyle(footer).bottom).toBe('0px');
  });

  it('展開後改用標題列收合，減少動態時直接定位，收合後回到快捷頂端和展開按鈕', () => {
    vi.spyOn(HTMLElement.prototype, 'offsetTop', 'get').mockReturnValue(600);
    const workspace = renderWorkspace();
    const closedToggle = workspace.querySelector<HTMLButtonElement>('button[aria-expanded="false"]')!;

    click(closedToggle);
    const expandedToggle = workspace.querySelector<HTMLButtonElement>('button[aria-expanded="true"]')!;
    expect(expandedToggle.textContent).toContain('全部圖層');
    expect(expandedToggle.textContent).toContain('收合');
    expect(workspace.querySelector('button[aria-expanded="false"]')).toBeNull();
    expect(workspace.querySelectorAll('[aria-label="收合工作區"]')).toHaveLength(1);
    expect(document.activeElement).toBe(expandedToggle);
    expect(workspace.scrollTop).toBe(600);

    click(expandedToggle);
    expect(workspace.hasAttribute('data-novice-advanced')).toBe(false);
    expect(workspace.scrollTop).toBe(0);
    expect(document.activeElement).toBe(workspace.querySelector('button[aria-expanded="false"]'));
  });

  it('一般動態偏好用平滑捲動；展開後仍能收合工作區', () => {
    vi.stubGlobal('matchMedia', vi.fn(() => ({ matches: false })));
    vi.spyOn(HTMLElement.prototype, 'offsetTop', 'get').mockReturnValue(600);
    const workspace = renderWorkspace();
    const scrollTo = vi.fn();
    Object.defineProperty(workspace, 'scrollTo', { value: scrollTo });

    click(workspace.querySelector<HTMLButtonElement>('button[aria-expanded="false"]')!);
    expect(scrollTo).toHaveBeenCalledWith({ top: 600, behavior: 'smooth' });
    click(workspace.querySelector<HTMLButtonElement>('[aria-label="收合工作區"]')!);
    expect(workspace.hasAttribute('inert')).toBe(true);
  });
});

describe('專家工作區：篩選條件與全部圖層兩個分頁', () => {
  it('分頁列與內容兩層，條件區自己捲動', () => {
    const workspace = renderWorkspace({ mode: 'expert', initialAdvanced: true });
    expect(workspace.className).toBe(workspaceStyles.workspace);
    expect([...workspace.children].map((child) => child.className)).toEqual([
      workspaceStyles.workspaceHeader, workspaceStyles.workspaceBody,
    ]);
    const tabs = [...workspace.querySelectorAll('[role="tab"]')].map((tab) => tab.textContent?.trim());
    expect(tabs).toEqual(['篩選條件', '全部圖層']);
    expect(workspace.firstElementChild?.querySelector('[aria-label="收合工作區"]')).not.toBeNull();
    expect(workspace.querySelector('button[aria-expanded]')).toBeNull();
    expect(getComputedStyle(workspace.querySelector(`.${filterStyles.paneBody}`)!).overflowY).toBe('auto');
  });

  it('點分頁切換內容', () => {
    const workspace = renderWorkspace({ mode: 'expert' });
    expect(workspace.textContent).toContain('篩選內容');
    click(workspace.querySelectorAll<HTMLButtonElement>('[role="tab"]')[1]);
    expect(workspace.textContent).toContain('圖層內容');
    expect(workspace.querySelector('[role="tab"][aria-selected="true"]')?.textContent?.trim()).toBe('全部圖層');
  });
});

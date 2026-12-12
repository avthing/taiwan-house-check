// @vitest-environment jsdom

import { readFileSync } from 'node:fs';
import { act, useState } from 'react';
import { createRoot } from 'react-dom/client';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { Workspace } from '../src/Workspace';
import type { WorkspaceProps, WorkspaceTab } from '../src/Workspace';
import workspaceStyles from '../src/Workspace.module.css';
import searchStyles from '../src/SearchFilterPanel.module.css';
import layerStyles from '../src/LayerPanel.module.css';
import finderStyles from '../src/ConditionFinderPanel.module.css';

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
    loadStyles('SearchFilterPanel', searchStyles),
    loadStyles('LayerPanel', layerStyles),
    loadStyles('ConditionFinderPanel', finderStyles),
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

function renderWorkspace({ mode = 'novice', initialAdvanced = false, initialTab = 'explore' }: {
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
        quickSlot={(showFullFinder) => <section><button type="button" onClick={showFullFinder}>更多條件</button></section>}
        exploreSlot={<section>
          <div className={searchStyles.searchFilterPaneBody}>探索內容</div>
          <footer className={searchStyles.searchFilterPaneFooter}>顯示 3／3 棟</footer>
        </section>}
        layersSlot={<section className={layerStyles.layersPane}>圖層內容</section>}
        finderSlot={<section><div className={finderStyles.finderBody}>找房內容</div></section>}
      />
    );
  }
  act(() => root.render(<Harness />));
  return host.querySelector<HTMLElement>('aside[aria-label="工作區"]')!;
}

function click(element: HTMLElement) {
  act(() => element.click());
}

describe('新手進階工作區', () => {
  it.each(['explore', 'layers', 'finder'] as const)('展開 %s 分頁後，DOM 只有工作區的溢出允許捲動', (initialTab) => {
    const workspace = renderWorkspace({ initialAdvanced: true, initialTab });
    const scrollContainers = [workspace, ...workspace.querySelectorAll<HTMLElement>('*')]
      .filter((element) => /^(auto|scroll)$/.test(getComputedStyle(element).overflowY));
    expect(scrollContainers).toEqual([workspace]);

    const tabs = workspace.querySelector('[role="tablist"]')?.parentElement;
    expect(tabs?.classList.contains(workspaceStyles.stickyTabs)).toBe(true);
    expect(getComputedStyle(tabs!).position).toBe('sticky');
    expect(tabs?.querySelector('[aria-label="收合工作區"]')?.textContent?.trim()).toBe('‹');
    if (initialTab === 'explore') {
      const footer = workspace.querySelector('footer')!;
      expect(getComputedStyle(footer).position).toBe('sticky');
      expect(getComputedStyle(footer).bottom).toBe('0px');
    }
  });

  it('展開後改用標題列收合，減少動態時直接定位，收合後回到快捷頂端和展開按鈕', () => {
    vi.spyOn(HTMLElement.prototype, 'offsetTop', 'get').mockReturnValue(600);
    const workspace = renderWorkspace();
    const closedToggle = workspace.querySelector<HTMLButtonElement>('button[aria-expanded="false"]')!;
    expect(workspace.querySelector('[role="tablist"]')).toBeNull();
    expect(getComputedStyle(workspace.firstElementChild!).overflowY).toBe('auto');
    expect(workspace.querySelector('[aria-label="收合工作區"]')).not.toBeNull();

    click(closedToggle);
    const expandedToggle = workspace.querySelector<HTMLButtonElement>('button[aria-expanded="true"]')!;
    expect(expandedToggle.textContent).toContain('進階篩選');
    expect(expandedToggle.textContent).toContain('收合');
    expect(workspace.querySelector('button[aria-expanded="false"]')).toBeNull();
    expect(workspace.querySelectorAll('[aria-label="收合工作區"]')).toHaveLength(1);
    expect(document.activeElement).toBe(expandedToggle);
    expect(workspace.scrollTop).toBe(600);

    click(expandedToggle);
    expect(workspace.hasAttribute('data-novice-advanced')).toBe(false);
    expect(workspace.querySelector('[role="tablist"]')).toBeNull();
    expect(workspace.scrollTop).toBe(0);
    expect(document.activeElement).toBe(workspace.querySelector('button[aria-expanded="false"]'));
  });

  it('一般動態偏好用平滑捲動，切換已捲動的分頁時回到分頁開頭', () => {
    vi.stubGlobal('matchMedia', vi.fn(() => ({ matches: false })));
    vi.spyOn(HTMLElement.prototype, 'offsetTop', 'get').mockReturnValue(600);
    vi.spyOn(HTMLElement.prototype, 'offsetHeight', 'get').mockReturnValue(40);
    const workspace = renderWorkspace();
    const scrollTo = vi.fn();
    Object.defineProperty(workspace, 'scrollTo', { value: scrollTo });

    click(workspace.querySelector<HTMLButtonElement>('button[aria-expanded="false"]')!);
    expect(scrollTo).toHaveBeenCalledWith({ top: 600, behavior: 'smooth' });
    workspace.scrollTop = 900;
    click(workspace.querySelectorAll<HTMLButtonElement>('[role="tab"]')[1]);
    expect(workspace.scrollTop).toBe(640);
    expect(workspace.textContent).toContain('圖層內容');

    click(workspace.querySelector<HTMLButtonElement>('[aria-label="收合工作區"]')!);
    expect(workspace.hasAttribute('inert')).toBe(true);
  });

  it('已展開並捲回快捷區時，更多條件會切到條件找房並定位到進階標題', () => {
    vi.spyOn(HTMLElement.prototype, 'offsetTop', 'get').mockReturnValue(600);
    const workspace = renderWorkspace({ initialAdvanced: true });
    const more = workspace.firstElementChild!.querySelector('button')!;
    click(more);
    expect(workspace.scrollTop).toBe(600);
    expect(workspace.querySelector('[role="tab"][aria-selected="true"]')?.textContent?.trim()).toBe('條件找房');

    workspace.scrollTop = 0;
    click(more);
    expect(workspace.scrollTop).toBe(600);
  });

  it('專家仍只有原本分頁列和內容兩層，頁面使用原本的捲動方式', () => {
    const workspace = renderWorkspace({ mode: 'expert', initialAdvanced: true });
    expect(workspace.className).toBe(workspaceStyles.workspace);
    expect([...workspace.children].map((child) => child.className)).toEqual([
      workspaceStyles.workspaceHeader, workspaceStyles.workspaceBody,
    ]);
    expect(workspace.firstElementChild?.querySelectorAll('[role="tab"]')).toHaveLength(3);
    expect(workspace.firstElementChild?.querySelector('[aria-label="收合工作區"]')).not.toBeNull();
    expect(workspace.querySelector('button[aria-expanded]')).toBeNull();
    expect(getComputedStyle(workspace.querySelector(`.${searchStyles.searchFilterPaneBody}`)!).overflowY).toBe('auto');
    expect(getComputedStyle(workspace.querySelector('footer')!).position).not.toBe('sticky');
  });
});

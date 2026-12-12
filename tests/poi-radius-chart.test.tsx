// @vitest-environment jsdom

import { readFileSync } from 'node:fs';
import { act } from 'react';
import { createRoot } from 'react-dom/client';
import type { Root } from 'react-dom/client';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { PoiRadiusTable } from '../src/PoiRadiusTable';
import type { PoiRadiusSummary } from '../src/focusMode';
import type { UiMode } from '../src/modePreference';

const SUMMARY = [
  { layerId: 'poi-mrt-exits', title: '臺北捷運出入口', counts: [1, 3, 4] },
  { layerId: 'poi-stores', title: '超商、超市與市場', counts: [0, 4, 10] },
  { layerId: 'poi-rail-stations', title: '火車站與高鐵站', counts: [0, 0, 0] },
  { layerId: 'poi-nimby-facilities', title: '變電所、殯葬與廢棄物設施', counts: [0, 0, 1] },
  { layerId: 'poi-fuel', title: '加油站與加氣站', counts: [1, 1, 1] },
];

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
  vi.unstubAllGlobals();
});

async function renderChart(poiSummary: PoiRadiusSummary[] | null | undefined, mode?: UiMode) {
  await act(() => root.render(<PoiRadiusTable poiSummary={poiSummary} mode={mode} />));
}

describe('周邊設施圖表元件', () => {
  it('新手展開速覽，看到附近、較遠與需留意清單，缺資料僅列註記', async () => {
    await renderChart(SUMMARY, 'novice');
    const details = host.querySelector('details')!;
    expect(details.open).toBe(false);
    expect(details.querySelector('summary')?.textContent).toBe('周邊設施新手速覽');
    details.querySelector('summary')?.click();
    expect(details.open).toBe(true);
    expect(details.textContent).toContain('3 類生活設施中，1 類 500 公尺內就有，2 類要走遠一點');
    expect(details.textContent).toContain('步行約 6 分鐘（500 公尺）內');
    expect(details.textContent).toContain('臺北捷運出入口1500m 內共 4');
    expect(details.textContent).toContain('超商、超市與市場（1500m 內 10）');
    expect([...details.querySelectorAll('li')].some((li) => li.textContent === '火車站與高鐵站')).toBe(true);
    expect(details.textContent).toContain('嫌惡設施：✓ 500m 內沒有');
    expect(details.textContent).toContain('加油站與加氣站：500m 內 1');
    expect(details.textContent).toMatch(/此城市尚未提供：YouBike 2.0 站點、.+ 的資料/);
    expect(details.querySelector('[role="img"]')).toBeNull();
    expect(details.querySelector('[aria-label="長條比例尺"]')).toBeNull();
  });

  it('專家預設收合，並列三個累計數值，長條提供完整 aria-label', async () => {
    await renderChart(SUMMARY);
    const details = host.querySelector('details')!;
    expect(details.open).toBe(false);
    expect(details.querySelector('summary')?.textContent).toBe('周邊設施（直線距離）');
    details.querySelector('summary')?.click();
    expect(details.open).toBe(true);
    const bar = details.querySelector('[role="img"]')!;
    expect(bar.getAttribute('aria-label')).toBe('臺北捷運出入口：500 公尺內 1，1000 公尺內 3，1500 公尺內 4');
    expect(bar.closest('li')?.textContent).toContain('500m 內 1 · 1000m 內 3 · 1500m 內 4');
    expect(details.textContent).toContain('500–1000m');
    expect(details.textContent).toContain('1000–1500m');
    expect(details.textContent).toContain('需留意類');
    expect(details.textContent).toContain('500m 內沒有，1000m 內才有');
    const zeroRow = [...details.querySelectorAll('li')].find((li) => li.textContent?.includes('火車站與高鐵站'))!;
    expect(zeroRow.textContent).toContain('1500 公尺內沒有');
    expect(zeroRow.querySelector('[role="img"]')).toBeNull();
  });

  it('尺度按鈕更新選取狀態和長條寬度，保留三個累計數字', async () => {
    await renderChart(SUMMARY, 'expert');
    const individual = host.querySelector<HTMLButtonElement>('button[aria-pressed="true"]')!;
    const unified = host.querySelector<HTMLButtonElement>('button[aria-pressed="false"]')!;
    const bar = host.querySelector('[role="img"]')!;
    const segment = bar.firstElementChild as HTMLElement;
    expect(individual.textContent).toBe('各自（看分布）');
    expect(unified.textContent).toBe('統一（比多寡）');
    expect(segment.style.getPropertyValue('--segment-width')).toBe('20%');

    await act(() => unified.click());
    expect(unified.getAttribute('aria-pressed')).toBe('true');
    expect(segment.style.getPropertyValue('--segment-width')).toBe('10%');
    expect(bar.getAttribute('aria-label')).toBe('臺北捷運出入口：500 公尺內 1，1000 公尺內 3，1500 公尺內 4');
    await act(() => individual.click());
    expect(individual.getAttribute('aria-pressed')).toBe('true');
    expect(segment.style.getPropertyValue('--segment-width')).toBe('20%');
  });

  it('寬度直接使用最終值，只有允許動態時才從 0 開始過渡', async () => {
    await renderChart(SUMMARY, 'expert');
    const css = readFileSync('src/PoiRadiusChart.module.css', 'utf8');
    const segment = host.querySelector<HTMLElement>('[role="img"] [data-ring="0"]')!;
    expect(segment.style.getPropertyValue('--segment-width')).toBe('20%');
    expect(css).toMatch(/\.segment\s*\{\s*width: var\(--segment-width\);\s*\}/);
    expect(css).toMatch(/@media \(prefers-reduced-motion: no-preference\)\s*\{\s*\.segment\s*\{\s*transition: width var\(--duration-enter\) var\(--ease-out\);\s*\}\s*@starting-style\s*\{\s*\.segment\s*\{\s*width: 0;/);
    expect(css.match(/\btransition:/g)).toHaveLength(1);
  });

  it.each(['novice', 'expert'] as const)('%s 沿用未提供、計算中與空結果的語意', async (mode) => {
    await renderChart(undefined, mode);
    expect(host.childElementCount).toBe(0);
    await renderChart(null, mode);
    expect(host.textContent).toContain('設施數量計算中…');
    expect(host.textContent).not.toContain('此城市尚未提供');
    await renderChart([], mode);
    expect(host.textContent).toContain('此城市未提供設施點位圖層');
    expect(host.querySelector('[role="img"]')).toBeNull();
    expect(host.textContent).not.toContain('設施數量計算中…');
  });
});

// @vitest-environment jsdom

import { act, useState } from 'react';
import { createRoot, type Root } from 'react-dom/client';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { AddressSearch } from '../src/AddressSearch';
import { FilterPanel } from '../src/FilterPanel';
import { finderCriteriaFromSearchFilter } from '../src/finderFilterBridge';
import { createDefaultSearchFilter, type BuildingSearchFilterState } from '../src/searchFilter';

let host: HTMLDivElement;
let root: Root;
let current: BuildingSearchFilterState;

beforeEach(() => {
  vi.stubGlobal('IS_REACT_ACT_ENVIRONMENT', true);
  host = document.createElement('div');
  document.body.append(host);
  root = createRoot(host);
});

afterEach(() => {
  act(() => root.unmount());
  host.remove();
  vi.useRealTimers();
  vi.unstubAllGlobals();
});

function Panel({ initial }: { initial: BuildingSearchFilterState }) {
  const [filter, setFilter] = useState(initial);
  current = filter;
  const noop = () => {};
  return (
    <FilterPanel mode="expert" cityName="臺北市" pricePointsAvailable filter={filter} onFilterChange={setFilter}
      onClearAll={() => setFilter(createDefaultSearchFilter())} clearDisabled={false} matchedBuildingCount={0}
      totalBuildingCount={0} finderCities={['taipei']} onFinderCitiesChange={noop}
      criteria={finderCriteriaFromSearchFilter(filter, ['taipei'], false)} status="idle" progress={null} results={[]}
      outcome={null} error={null} selectedRank={null} onSearch={noop} onCancel={noop} onClearResults={noop} onSelectResult={noop} />
  );
}

const input = (label: string) => host.querySelector<HTMLInputElement>(`input[aria-label="${label}"]`)!;

function setValue(field: HTMLInputElement, value: string) {
  act(() => {
    Object.getOwnPropertyDescriptor(HTMLInputElement.prototype, 'value')!.set!.call(field, value);
    field.dispatchEvent(new Event('input', { bubbles: true }));
  });
}

/** 像真人一樣逐字輸入，最後離開欄位。 */
function typeAndLeave(label: string, text: string) {
  const field = input(label);
  act(() => field.focus());
  setValue(field, ''); // 全選後重打
  for (const ch of text) setValue(field, field.value + ch);
  act(() => field.blur());
}

const alertText = () => host.querySelector('[role="alert"]')?.textContent ?? null;

describe('#116 自訂範圍的上限可以逐字輸入', () => {
  const cases = [
    ['總價下限', '總價上限', 'totalMin', 'totalMax', 800, 2000],
    ['單價下限', '單價上限', 'unitMin', 'unitMax', 60, 100],
    ['權狀坪數下限', '權狀坪數上限', 'areaMin', 'areaMax', 25, 100],
    ['最小屋齡（年）', '最大屋齡（年）', 'ageMin', 'ageMax', 10, 30],
  ] as const;

  it.each(cases)('%s／%s', (minLabel, maxLabel, minKey, maxKey, min, max) => {
    act(() => root.render(<Panel initial={createDefaultSearchFilter()} />));
    typeAndLeave(minLabel, String(min));
    typeAndLeave(maxLabel, String(max));
    expect(input(maxLabel).value).toBe(String(max));
    expect(current).toMatchObject({ [minKey]: min, [maxKey]: max });
    expect(alertText()).toBeNull();
  });

  it('按 Enter 就套用；輸入途中不套用、不報錯', () => {
    act(() => root.render(<Panel initial={{ ...createDefaultSearchFilter(), totalMin: 800 }} />));
    setValue(input('總價上限'), '2');
    expect(alertText()).toBeNull();
    expect(current.totalMax).toBeNull();
    setValue(input('總價上限'), '2000');
    act(() => input('總價上限').dispatchEvent(new KeyboardEvent('keydown', { key: 'Enter', bubbles: true })));
    expect(current.totalMax).toBe(2000);
  });

  it('整組往上換：先改下限暫時顛倒，改完上限就一起套用', () => {
    act(() => root.render(<Panel initial={{ ...createDefaultSearchFilter(), totalMin: 100, totalMax: 500 }} />));
    typeAndLeave('總價下限', '800');
    expect(alertText()).toContain('總價');
    expect(input('總價下限').value).toBe('800');
    typeAndLeave('總價上限', '2000');
    expect(current).toMatchObject({ totalMin: 800, totalMax: 2000 });
    expect(alertText()).toBeNull();
  });

  it('清除全部篩選會丟掉沒套用成功的草稿', () => {
    act(() => root.render(<Panel initial={{ ...createDefaultSearchFilter(), totalMin: 800 }} />));
    typeAndLeave('總價上限', '5');
    act(() => [...host.querySelectorAll('button')].find((b) => b.textContent === '清除全部篩選')!.click());
    expect(input('總價上限').value).toBe('');
    expect(input('總價下限').value).toBe('');
  });
});

describe('#117 選過候選後貼上新地址', () => {
  it('候選文字與輸入相同時，下一次輸入仍會重新搜尋', async () => {
    const roads = [
      { id: 'r1', d: '信義區', r: '市府路', k: '市府路', s: 's01', lng: 121.564, lat: 25.037, n: 1 },
      { id: 'r2', d: '大安區', r: '忠孝東路四段', k: '忠孝東路4段', s: 's02', lng: 121.55, lat: 25.041, n: 1 },
    ];
    vi.stubGlobal('fetch', vi.fn(async (url: string) => ({
      ok: true,
      json: async () => (url.endsWith('roads.json') ? { roads } : { r1: [['1號', 121.563, 25.037]] }),
    })));
    vi.useFakeTimers();
    const settle = () => act(async () => { await vi.advanceTimersByTimeAsync(200); });
    act(() => root.render(<AddressSearch roadsIndexUrl="/a/roads.json" onSelectCandidate={() => {}} />));
    await settle();
    const field = host.querySelector<HTMLInputElement>('input[type="search"]')!;
    const labels = () => [...host.querySelectorAll('[role="option"]')].map((o) => o.textContent);

    act(() => field.focus());
    setValue(field, '臺北市信義區市府路1號');
    await settle();
    expect(labels()[0]).toContain('臺北市信義區市府路1號');
    act(() => field.dispatchEvent(new KeyboardEvent('keydown', { key: 'Enter', bubbles: true })));

    setValue(field, '忠孝東路四段');
    await settle();
    expect(labels()[0]).toContain('忠孝東路四段');
  });
});

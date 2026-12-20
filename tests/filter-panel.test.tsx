// @vitest-environment jsdom

import { act } from 'react';
import { createRoot, type Root } from 'react-dom/client';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { FilterPanel, type FilterPanelProps } from '../src/FilterPanel';
import { finderCriteriaFromSearchFilter } from '../src/finderFilterBridge';
import { createDefaultSearchFilter, type BuildingSearchFilterState } from '../src/searchFilter';

let host: HTMLDivElement;
let root: Root;

beforeEach(() => {
  vi.stubGlobal('IS_REACT_ACT_ENVIRONMENT', true);
  host = document.createElement('div');
  document.body.append(host);
  root = createRoot(host);
});

afterEach(() => {
  act(() => root.unmount());
  host.remove();
  vi.unstubAllGlobals();
});

function makeProps(over: Partial<FilterPanelProps> = {}): FilterPanelProps {
  const filter = over.filter ?? createDefaultSearchFilter();
  const finderCities = over.finderCities ?? ['taipei'];
  return {
    mode: 'novice',
    cityName: '臺北市',
    pricePointsAvailable: true,
    filter,
    onFilterChange: vi.fn(),
    onClearAll: vi.fn(),
    clearDisabled: false,
    matchedBuildingCount: 12,
    totalBuildingCount: 30,
    finderCities,
    onFinderCitiesChange: vi.fn(),
    criteria: finderCriteriaFromSearchFilter(filter, finderCities, false),
    searchedCriteria: null,
    status: 'idle',
    progress: null,
    results: [],
    outcome: null,
    error: null,
    selectedRank: null,
    onSearch: vi.fn(),
    onCancel: vi.fn(),
    onClearResults: vi.fn(),
    onSelectResult: vi.fn(),
    ...over,
  };
}

function render(over: Partial<FilterPanelProps> = {}) {
  const props = makeProps(over);
  act(() => root.render(<FilterPanel {...props} />));
  return props;
}

function click(el: Element) {
  act(() => (el as HTMLElement).click());
}

function buttonByText(text: string) {
  const match = [...host.querySelectorAll('button')].find((b) => b.textContent === text);
  if (!match) throw new Error(`找不到按鈕：${text}`);
  return match;
}

function selectFor(label: string): HTMLSelectElement {
  const id = [...host.querySelectorAll('label')].find((l) => l.textContent === label)?.getAttribute('for');
  const select = id ? host.querySelector<HTMLSelectElement>(`select[id="${id}"]`) : null;
  if (!select) throw new Error(`找不到下拉：${label}`);
  return select;
}

function choose(label: string, optionText: string) {
  const select = selectFor(label);
  const option = [...select.options].find((o) => o.textContent === optionText);
  if (!option) throw new Error(`找不到選項：${label}／${optionText}`);
  act(() => {
    select.value = option.value;
    select.dispatchEvent(new Event('change', { bubbles: true }));
  });
}

function typeInto(ariaLabel: string, value: string) {
  const field = host.querySelector<HTMLInputElement>(`input[aria-label="${ariaLabel}"]`);
  if (!field) throw new Error(`找不到輸入欄：${ariaLabel}`);
  act(() => {
    Object.getOwnPropertyDescriptor(HTMLInputElement.prototype, 'value')!.set!.call(field, value);
    field.dispatchEvent(new Event('input', { bubbles: true }));
  });
}

function lastFilter(props: FilterPanelProps): BuildingSearchFilterState {
  const calls = vi.mocked(props.onFilterChange).mock.calls;
  return calls[calls.length - 1][0];
}

function escape() {
  act(() => {
    window.dispatchEvent(new KeyboardEvent('keydown', { key: 'Escape', cancelable: true }));
  });
}

describe('版面：新手與專家', () => {
  it('新手：常用條件在上，更多條件預設收合，按開才看到；專家一律展開', () => {
    render({ mode: 'novice' });
    expect(host.querySelector('h2')?.textContent).toBe('篩選條件');
    expect(host.textContent).toContain('總價');
    expect(host.textContent).toContain('屋齡');
    expect(host.textContent).not.toContain('環境評分');
    const more = buttonByText('更多條件 ▾');
    expect(more.getAttribute('aria-expanded')).toBe('false');
    click(more);
    for (const label of ['房屋類型', '有管理組織', '環境評分', '捷運站', '公車站', '附近要有', '避開嫌惡設施', '避開災害高風險區']) {
      expect(host.textContent).toContain(label);
    }
    expect(host.textContent).not.toContain('學校');
    expect(host.textContent).not.toContain('幾房');

    act(() => root.render(<FilterPanel {...makeProps({ mode: 'expert' })} />));
    expect(host.querySelector('h2')).toBeNull();
    expect(host.textContent).toContain('環境評分');
    expect(host.querySelector('input[aria-label="總價下限滑桿"]')).not.toBeNull();
    expect(host.querySelector('input[aria-label="評分下限滑桿"]')).not.toBeNull();
  });

  it('新手沒有滑桿與自訂範圍輸入，選「自訂…」才出現上下限輸入', () => {
    render({ mode: 'novice' });
    expect(host.querySelector('input[aria-label="總價下限"]')).toBeNull();
    expect(host.querySelector('input[type="range"]')).toBeNull();
    choose('總價', '自訂…');
    expect(host.querySelector('input[aria-label="總價下限"]')).not.toBeNull();
    expect(host.querySelector('input[type="range"]')).toBeNull();
  });

  it('沒有逐棟資料時條件停用並說明', () => {
    render({ pricePointsAvailable: false, cityName: '基隆市' });
    expect(host.querySelector('[role="note"]')?.textContent).toContain('基隆市目前無逐棟成交資料');
    expect(host.querySelector('fieldset')?.disabled).toBe(true);
    expect(host.querySelector('[aria-live="polite"]')?.textContent).toBe('無逐棟資料');
  });
});

describe('金額、屋齡與完工', () => {
  it('快選與「不限」寫回同一份篩選', () => {
    const props = render();
    choose('總價', '2,000–3,000 萬');
    expect(lastFilter(props)).toMatchObject({ totalMin: 2000, totalMax: 3000 });
    choose('單價', '≤55 萬');
    expect(lastFilter(props)).toMatchObject({ unitMin: null, unitMax: 55 });

    const withTotal = { ...createDefaultSearchFilter(), totalMin: 2000, totalMax: 3000 };
    act(() => root.render(<FilterPanel {...makeProps({ filter: withTotal })} />));
    expect(selectFor('總價').selectedOptions[0].textContent).toBe('2,000–3,000 萬');
    const props2 = makeProps({ filter: withTotal });
    act(() => root.render(<FilterPanel {...props2} />));
    choose('總價', '不限');
    expect(lastFilter(props2)).toMatchObject({ totalMin: null, totalMax: null });
  });

  it('專家輸入上下限；下限大於上限顯示錯誤、不寫回', () => {
    const props = render({ mode: 'expert' });
    typeInto('總價上限', '3000');
    expect(lastFilter(props).totalMax).toBe(3000);
    const calls = vi.mocked(props.onFilterChange).mock.calls.length;
    const filter = { ...createDefaultSearchFilter(), totalMax: 3000 };
    const props2 = makeProps({ mode: 'expert', filter });
    act(() => root.render(<FilterPanel {...props2} />));
    typeInto('總價下限', '5000');
    expect(host.querySelector('[role="alert"]')).not.toBeNull();
    expect(vi.mocked(props2.onFilterChange).mock.calls.length).toBe(0);
    expect(calls).toBe(1);
  });

  it('屋齡快選與兩個完工開關（說明收在 ⓘ）', () => {
    const props = render();
    choose('屋齡', '新成屋 5 年內');
    expect(lastFilter(props)).toMatchObject({ ageMin: null, ageMax: 5 });
    const sw = host.querySelector<HTMLInputElement>('input[role="switch"]')!;
    click(sw);
    expect(lastFilter(props).post921Only).toBe(true);
    expect(host.textContent).not.toContain('1999 年 9 月');
    click(host.querySelector('button[aria-label="說明：921 後完工"]')!);
    expect(host.textContent).toContain('1999 年 9 月');
  });
});

describe('更多條件', () => {
  function openMore(over: Partial<FilterPanelProps> = {}) {
    const props = render(over);
    click(buttonByText('更多條件 ▾'));
    return props;
  }

  it('房屋類型複選：全選視為不限，勾掉其他會只留指定類型', () => {
    const props = openMore();
    const trigger = host.querySelector<HTMLButtonElement>('button[aria-label^="房屋類型："]')!;
    expect(trigger.getAttribute('aria-label')).toBe('房屋類型：不限');
    click(trigger);
    const boxes = [...host.querySelectorAll<HTMLInputElement>('[role="group"][aria-label="房屋類型"] input')];
    click(boxes[0]);
    expect(lastFilter(props).categories).toHaveLength(1);
  });

  it('環境評分、捷運、公車下拉寫回對應欄位；固定選項外的網址值會多出一項', () => {
    const props = openMore();
    choose('環境評分', '≥ 70 分');
    expect(lastFilter(props).minScore).toBe(70);
    choose('捷運站', '300 公尺內');
    expect(lastFilter(props).mrtMaxM).toBe(300);
    choose('公車站', '100 公尺內');
    expect(lastFilter(props).busMaxM).toBe(100);

    const odd = { ...createDefaultSearchFilter(), mrtMaxM: 200 };
    act(() => root.render(<FilterPanel {...makeProps({ filter: odd })} />));
    expect(selectFor('捷運站').selectedOptions[0].textContent).toBe('200 公尺內');
  });

  it('附近要有只有公園、醫院、診所；勾了才出現設施距離', () => {
    const props = openMore();
    expect(host.textContent).not.toContain('設施距離');
    click(host.querySelector<HTMLButtonElement>('button[aria-label^="附近要有："]')!);
    const labels = [...host.querySelectorAll('[role="group"][aria-label="附近要有"] label')].map((l) => l.textContent);
    expect(labels).toEqual(['公園', '醫院', '診所']);
    click(host.querySelector('[role="group"][aria-label="附近要有"] input')!);
    expect(lastFilter(props).facilities).toEqual(['park']);

    const withFacility = { ...createDefaultSearchFilter(), facilities: ['park' as const] };
    const props2 = makeProps({ filter: withFacility, mode: 'expert' });
    act(() => root.render(<FilterPanel {...props2} />));
    choose('設施距離', '800 公尺內');
    expect(lastFilter(props2).facilityDistanceM).toBe(800);
  });

  it('有管理組織、避開嫌惡、避開災害三個開關', () => {
    const props = openMore();
    const toggle = (name: string) => {
      const input = [...host.querySelectorAll('label')].find((l) => l.textContent === name)!.querySelector('input')!;
      click(input);
    };
    toggle('有管理組織');
    expect(lastFilter(props).hasManagementOnly).toBe(true);
    toggle('避開嫌惡設施');
    expect(lastFilter(props).excludeNimby).toBe(true);
    toggle('避開災害高風險區');
    expect(lastFilter(props).excludeHazard).toBe(true);
    click(host.querySelector('button[aria-label="說明：有管理組織"]')!);
    expect(host.textContent).toContain('不代表有警衛');
  });
});

describe('搜尋範圍與推薦前 10 名', () => {
  it('複選下拉：至少保留一個縣市，選項依原本順序回傳', () => {
    const props = render({ finderCities: ['taipei'] });
    const trigger = host.querySelector<HTMLButtonElement>('button[aria-label^="搜尋範圍："]')!;
    expect(trigger.getAttribute('aria-label')).toBe('搜尋範圍：臺北市');
    click(trigger);
    const boxes = [...host.querySelectorAll<HTMLInputElement>('[role="group"][aria-label="搜尋範圍"] input')];
    expect(boxes).toHaveLength(9);
    expect(boxes.filter((b) => b.checked)).toHaveLength(1);
    expect(boxes.find((b) => b.checked)!.disabled).toBe(true);
    expect(host.textContent).toContain('無逐棟資料');
    click(boxes.find((b) => !b.checked && b.parentElement?.textContent?.startsWith('新北市'))!);
    expect(vi.mocked(props.onFinderCitiesChange).mock.calls[0][0]).toEqual(['taipei', 'newtaipei']);
  });

  it('Esc 先關下拉，不連帶關掉其他東西；點外面也會關', () => {
    render();
    const trigger = host.querySelector<HTMLButtonElement>('button[aria-label^="搜尋範圍："]')!;
    click(trigger);
    expect(host.querySelector('[role="group"][aria-label="搜尋範圍"]')).not.toBeNull();
    escape();
    expect(host.querySelector('[role="group"][aria-label="搜尋範圍"]')).toBeNull();
    expect(document.activeElement).toBe(trigger);

    click(trigger);
    act(() => document.body.dispatchEvent(new Event('pointerdown', { bubbles: true })));
    expect(host.querySelector('[role="group"][aria-label="搜尋範圍"]')).toBeNull();
  });

  it('按「推薦前 10 名」送出由篩選導出的條件；搜尋中改成取消', () => {
    const filter = { ...createDefaultSearchFilter(), totalMax: 3000, mrtMaxM: 500 };
    const props = render({ filter, finderCities: ['taipei', 'newtaipei'] });
    click(buttonByText('推薦前 10 名（依最近一筆成交）'));
    expect(props.onSearch).toHaveBeenCalledWith(expect.objectContaining({
      cities: ['taipei', 'newtaipei'], totalPriceMax: 3000, mrtMaxM: 500,
    }));

    const loading = makeProps({ status: 'loading' });
    act(() => root.render(<FilterPanel {...loading} />));
    click(buttonByText('取消搜尋'));
    expect(loading.onCancel).toHaveBeenCalled();
    expect([...host.querySelectorAll('button')].some((b) => b.textContent?.startsWith('推薦前 10 名'))).toBe(false);
  });

  it('條件已改變但結果還是舊的，顯示提醒；條件相同則不顯示', () => {
    const searched = finderCriteriaFromSearchFilter(createDefaultSearchFilter(), ['taipei'], false);
    const changed = { ...createDefaultSearchFilter(), totalMax: 2000 };
    const item = {
      rank: 1, reason: '', coordinates: '25.0,121.5', sale591Url: 'https://example.test', sale591DistrictLevel: true,
      building: { id: 'b1', cityName: '臺北市', district: '大安區', address: '測試路1號', score: 80, priceIsSpecial: false },
    } as never;
    const base = { status: 'done' as const, results: [item] };
    act(() => root.render(<FilterPanel {...makeProps({ ...base, searchedCriteria: searched, filter: changed })} />));
    expect(host.textContent).toContain('下方結果是依先前條件算的');
    act(() => root.render(<FilterPanel {...makeProps({ ...base, searchedCriteria: searched })} />));
    expect(host.textContent).not.toContain('下方結果是依先前條件算的');
  });

  it('底欄顯示符合棟數，「清除全部篩選」呼叫回呼；沒有條件時停用', () => {
    const props = render({ clearDisabled: false });
    expect(host.querySelector('[aria-live="polite"]')?.textContent).toBe('顯示 12／30 棟');
    click(buttonByText('清除全部篩選'));
    expect(props.onClearAll).toHaveBeenCalled();
    act(() => root.render(<FilterPanel {...makeProps({ clearDisabled: true })} />));
    expect(buttonByText('清除全部篩選').disabled).toBe(true);
  });
});

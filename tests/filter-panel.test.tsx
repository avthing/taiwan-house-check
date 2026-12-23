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
    // 文字欄位按 Enter 才套用；滑桿不受影響。
    field.dispatchEvent(new KeyboardEvent('keydown', { key: 'Enter', bubbles: true }));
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
    expect(host.textContent).toContain('地圖立刻跟著篩');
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
    expect(host.textContent).toContain('幾房');

    act(() => root.render(<FilterPanel {...makeProps({ mode: 'expert' })} />));
    expect(host.textContent).not.toContain('地圖立刻跟著篩');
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

describe('權狀坪數', () => {
  it('新手的五組快選寫回上下限，重新載入能辨識，不限會清空', () => {
    let props = render({ mode: 'novice' });
    const presets = [
      ['≤20 坪', null, 20], ['20–30 坪', 20, 30], ['30–40 坪', 30, 40],
      ['40–60 坪', 40, 60], ['≥60 坪', 60, null],
    ] as const;
    expect([...selectFor('權狀坪數').options].map((o) => o.textContent))
      .toEqual(['不限', ...presets.map(([label]) => label), '自訂…']);
    for (const [label, areaMin, areaMax] of presets) {
      choose('權狀坪數', label);
      const filter = lastFilter(props);
      expect(filter).toMatchObject({ areaMin, areaMax });
      props = render({ mode: 'novice', filter });
      expect(selectFor('權狀坪數').selectedOptions[0].textContent).toBe(label);
    }
    choose('權狀坪數', '不限');
    expect(lastFilter(props)).toMatchObject({ areaMin: null, areaMax: null });
  });

  it('新手自訂才出現輸入欄，說明預設收起且 Esc 可先關', () => {
    const props = render({ mode: 'novice' });
    const button = host.querySelector('[aria-label="說明：權狀坪數"]')!;
    expect(host.textContent).not.toContain('含公設');
    click(button);
    expect(host.textContent).toContain('含公設');
    expect(host.textContent).toContain('僅供參考');
    escape();
    expect(host.textContent).not.toContain('含公設');
    expect(host.querySelector('input[aria-label^="權狀坪數"]')).toBeNull();
    choose('權狀坪數', '自訂…');
    typeInto('權狀坪數下限', '20.5');
    expect(lastFilter(props).areaMin).toBe(20.5);
    expect(host.querySelector<HTMLInputElement>('input[aria-label="權狀坪數下限"]')?.step).toBe('any');
    typeInto('權狀坪數上限', '35');
    expect(lastFilter(props).areaMax).toBe(35);
    expect(host.querySelector('input[type="range"]')).toBeNull();
  });

  it('專家直接輸入或拖動雙滑桿，上下限顛倒時提示且不寫回', () => {
    const props = render({ mode: 'expert', filter: { ...createDefaultSearchFilter(), areaMax: 30 } });
    typeInto('權狀坪數下限', '31');
    expect(host.querySelector('[role="alert"]')?.textContent).toContain('權狀坪數');
    expect(props.onFilterChange).not.toHaveBeenCalled();
    typeInto('權狀坪數上限', '35');
    expect(lastFilter(props).areaMax).toBe(35);
    for (const bound of ['下限', '上限']) {
      const name = `權狀坪數${bound}滑桿`;
      expect(host.querySelector(`input[aria-label="${name}"]`)).toMatchObject({ type: 'range', min: '0', max: '100', step: '1' });
      typeInto(name, '22');
      expect(lastFilter(props)[bound === '下限' ? 'areaMin' : 'areaMax']).toBe(22);
    }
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

  it('附近要有列出七種設施；勾了才出現設施距離', () => {
    const props = openMore();
    expect(host.textContent).not.toContain('設施距離');
    click(host.querySelector<HTMLButtonElement>('button[aria-label^="附近要有："]')!);
    const labels = [...host.querySelectorAll('[role="group"][aria-label="附近要有"] label')].map((l) => l.textContent);
    expect(labels).toEqual(['學校', '公園', '市場', '醫院', '診所', '藥局', '超商']);
    click(host.querySelector('[role="group"][aria-label="附近要有"] input')!);
    expect(lastFilter(props).facilities).toEqual(['school']);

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

  it('推薦的說明收在標題旁的 ⓘ：預設不顯示，點開才出現，Esc 先關說明', () => {
    render();
    expect(host.textContent).not.toContain('非待售物件');
    const info = host.querySelector<HTMLButtonElement>('button[aria-label="說明：推薦前 10 名"]')!;
    expect(info.getAttribute('aria-expanded')).toBe('false');
    click(info);
    expect(info.getAttribute('aria-expanded')).toBe('true');
    expect(host.textContent).toContain('推薦的建物只是定位用的錨點，非待售物件');
    expect(host.textContent).toContain('價格依最近一筆成交');
    escape();
    expect(host.textContent).not.toContain('非待售物件');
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

  it('底欄顯示符合棟數，「清除全部篩選」呼叫回呼；沒有條件時停用', () => {
    const props = render({ clearDisabled: false });
    expect(host.querySelector('[aria-live="polite"]')?.textContent).toBe('顯示 12／30 棟');
    click(buttonByText('清除全部篩選'));
    expect(props.onClearAll).toHaveBeenCalled();
    act(() => root.render(<FilterPanel {...makeProps({ clearDisabled: true })} />));
    expect(buttonByText('清除全部篩選').disabled).toBe(true);
  });
});

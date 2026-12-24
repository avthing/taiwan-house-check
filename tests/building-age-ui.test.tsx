// @vitest-environment jsdom

import { act, useState } from 'react';
import { createRoot } from 'react-dom/client';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { ActiveFilterBar } from '../src/ActiveFilterBar';
import { FilterPanel } from '../src/FilterPanel';
import type { UiMode } from '../src/modePreference';
import type { BuildingPointFeature } from '../src/buildingPointsTypes';
import { projectFinderBuilding, searchWithRelaxation } from '../src/conditionFinder';
import type { FinderCriteria } from '../src/conditionFinder';
import { finderCriteriaFromSearchFilter } from '../src/finderFilterBridge';
import { applyBuildingSearchFilter, createDefaultSearchFilter } from '../src/searchFilter';

const samples = [
  { id: 'old', builtYearMonth: '08810', ageYears: 26 },
  { id: 'previous', builtYearMonth: '09112', ageYears: 23 },
  { id: 'generation', builtYearMonth: '09201', ageYears: 23 },
  { id: 'young', builtYearMonth: '11001', ageYears: 5 },
  { id: 'unknown', builtYearMonth: null, ageYears: 2 },
];

const features = samples.map((sample): BuildingPointFeature => ({
  type: 'Feature', geometry: { type: 'Point', coordinates: [121.5, 25] },
  properties: {
    ...sample, address: '測試用建物', district: '大安區', count: 1, nonSpecialCount: 1, avgUnitPriceWan: null,
    buildingType: '住宅大樓', buildingCategory: 'highrise', totalFloors: 12, hasElevator: true,
    ageTier: 'unknown', latest: null, transactions: [],
  },
}));

const buildings = samples.map((sample) => ({
  ...projectFinderBuilding({
    ...sample, cityId: 'taipei', cityName: '臺北市', district: '大安區', districtSlug: 'daan',
    lng: 121.5, lat: 25, address: '測試用建物', latest: null, latestAny: null, livability: undefined,
  }, false),
  hasLivability: true, score: 80,
}));

let host: HTMLDivElement;
let root: ReturnType<typeof createRoot>;

beforeEach(() => {
  host = document.createElement('div');
  document.body.append(host);
  root = createRoot(host);
});

afterEach(() => {
  act(() => root.unmount());
  host.remove();
});

function button(scope: Element, label: string): HTMLButtonElement {
  const match = [...scope.querySelectorAll('button')].find((b) => (b.getAttribute('aria-label') ?? b.textContent) === label);
  if (!match) throw new Error(`找不到按鈕：${label}`);
  return match;
}

function click(element: HTMLElement) {
  act(() => element.click());
}

function check(scope: Element, label: string) {
  const control = [...scope.querySelectorAll('label')].find((row) => row.textContent === label)?.querySelector('input');
  if (!control) throw new Error(`找不到勾選欄：${label}`);
  click(control);
}

function input(scope: Element, label: string, value: string) {
  const field = scope.querySelector<HTMLInputElement>(`input[aria-label="${label}"]`);
  if (!field) throw new Error(`找不到輸入欄：${label}`);
  act(() => {
    Object.getOwnPropertyDescriptor(HTMLInputElement.prototype, 'value')!.set!.call(field, value);
    field.dispatchEvent(new Event('input', { bubbles: true }));
    field.dispatchEvent(new KeyboardEvent('keydown', { key: 'Enter', bubbles: true }));
  });
}

function selectByLabel(scope: Element, label: string, text: string) {
  const id = [...scope.querySelectorAll('label')].find((row) => row.textContent === label)?.getAttribute('for');
  const select = id ? scope.querySelector<HTMLSelectElement>(`select[id="${id}"]`) : null;
  const option = select && [...select.options].find((o) => o.textContent === text);
  if (!select || !option) throw new Error(`找不到下拉：${label}／${text}`);
  act(() => {
    select.value = option.value;
    select.dispatchEvent(new Event('change', { bubbles: true }));
  });
}

describe('屋齡篩選（版本 B 面板）', () => {
  function render(mode: UiMode) {
    const onSearch = vi.fn<(criteria: FinderCriteria) => void>();
    function Harness() {
      const [filter, changeFilter] = useState(createDefaultSearchFilter);
      const match = applyBuildingSearchFilter(features, filter, { includeTempleNimby: false });
      const result = match.filteredFeatures.map((f) => f.properties.id).join(',');
      const criteria = finderCriteriaFromSearchFilter(filter, ['taipei'], false);

      return <>
        <div id="panel" data-results={result} data-excluded={match.excludedUnknownAgeCount}>
          <FilterPanel mode={mode} cityName="臺北市" pricePointsAvailable filter={filter} onFilterChange={changeFilter}
            onClearAll={() => changeFilter(createDefaultSearchFilter())} clearDisabled={false}
            matchedBuildingCount={match.matchedBuildingCount} totalBuildingCount={features.length}
            finderCities={['taipei']} onFinderCitiesChange={vi.fn()} criteria={criteria}
            status="idle" progress={null} results={[]} outcome={null} error={null} selectedRank={null}
            onSearch={onSearch} onCancel={vi.fn()} onClearResults={vi.fn()} onSelectResult={vi.fn()} />
        </div>
        <ActiveFilterBar filter={filter} onChange={changeFilter}
          matchedBuildingCount={match.matchedBuildingCount} matchedTransactionCount={match.matchedTransactionCount}
          excludedUnknownAgeCount={match.excludedUnknownAgeCount} loadingAllDistricts={false}
          onClearAll={() => changeFilter(createDefaultSearchFilter())} />
      </>;
    }
    act(() => root.render(<Harness />));
    return {
      panel: host.querySelector<HTMLElement>('#panel')!,
      bar: () => host.querySelector('[aria-label="目前篩選條件"]')!,
      onSearch,
    };
  }

  it.each(['novice', 'expert'] as const)('%s 模式：地圖結果與推薦搜尋用同一組屋齡條件', (mode) => {
    const { panel, onSearch } = render(mode);
    selectByLabel(panel, '屋齡', '新成屋 5 年內');
    for (const option of ['921 後完工', '新耐震規範世代（推估）']) check(panel, option);
    expect(panel.dataset.results).toBe('young');
    expect(panel.dataset.excluded).toBe('1');
    click(button(panel, '推薦前 10 名（依最近一筆成交）'));
    const result = searchWithRelaxation(buildings, onSearch.mock.calls[0][0], new Map());
    expect(result.results.map(({ id }) => id)).toEqual(['young']);
    expect(result.excludedUnknownAgeCount).toBe(1);
  });

  it('專家自訂範圍會讓快選回到自訂，篩選列可單獨移除上下限與兩個完工條件', () => {
    const { panel, bar } = render('expert');
    const select = () => {
      const id = [...panel.querySelectorAll('label')].find((row) => row.textContent === '屋齡')!.getAttribute('for')!;
      return panel.querySelector<HTMLSelectElement>(`select[id="${id}"]`)!;
    };
    selectByLabel(panel, '屋齡', '10 年內');
    expect(select().selectedOptions[0].textContent).toBe('10 年內');
    selectByLabel(panel, '屋齡', '不限');
    expect(bar()).toBeNull();
    input(panel, '最大屋齡（年）', '10');
    expect(select().selectedOptions[0].textContent).toBe('自訂…');
    input(panel, '最小屋齡（年）', '3');
    input(panel, '最小屋齡（年）', '11');
    expect(panel.querySelector('[role="alert"]')?.textContent).toContain('不可大於');
    check(panel, '921 後完工');
    check(panel, '新耐震規範世代（推估）');
    expect(bar().textContent).toContain('另有 1 棟不知道屋齡，沒有列入。預售屋不在資料內。');
    const labels = ['屋齡 3 年以上', '屋齡 10 年內', '921 後完工', '新耐震規範世代（推估）'];
    for (const [index, label] of labels.entries()) {
      click(button(bar(), `移除篩選：${label}`));
      expect(bar()?.querySelectorAll('button[aria-label^="移除篩選"]').length ?? 0).toBe(3 - index);
    }
    expect(bar()).toBeNull();
    expect(panel.dataset.excluded).toBe('0');
  });
});

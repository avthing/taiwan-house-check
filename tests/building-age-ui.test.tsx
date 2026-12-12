// @vitest-environment jsdom

import { act, useState } from 'react';
import { createRoot } from 'react-dom/client';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { ActiveFilterBar } from '../src/ActiveFilterBar';
import { ConditionFinderPanel } from '../src/ConditionFinderPanel';
import { FinderQuick } from '../src/FinderQuick';
import { SearchFilterPanel } from '../src/SearchFilterPanel';
import type { BuildingPointFeature } from '../src/buildingPointsTypes';
import { createDefaultFinderCriteria, projectFinderBuilding, searchWithRelaxation } from '../src/conditionFinder';
import type { FinderCriteria } from '../src/conditionFinder';
import { createDefaultPriceFilter } from '../src/priceFilter';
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
  const field = [...scope.querySelectorAll('label')].find((row) => row.textContent === label)?.querySelector('input');
  if (!field) throw new Error(`找不到輸入欄：${label}`);
  act(() => {
    Object.getOwnPropertyDescriptor(HTMLInputElement.prototype, 'value')!.set!.call(field, value);
    field.dispatchEvent(new Event('input', { bubbles: true }));
  });
}

describe('三處屋齡篩選', () => {
  function render() {
    const onQuick = vi.fn<(criteria: FinderCriteria) => void>();
    const onFull = vi.fn<(criteria: FinderCriteria) => void>();
    const finderProps = {
      results: [], status: 'idle' as const, outcome: null, progress: null, selectedRank: null, error: null,
      onCancel: vi.fn(), onClear: vi.fn(), onSelectResult: vi.fn(),
    };
    function Harness() {
      const [filter, changeFilter] = useState(createDefaultSearchFilter);
      const [quick, changeQuick] = useState(() => ({ ...createDefaultFinderCriteria(), cities: ['taipei'] }));
      const [full, changeFull] = useState(() => ({ ...createDefaultFinderCriteria(), cities: ['taipei'] }));
      const match = applyBuildingSearchFilter(features, filter, { includeTempleNimby: false });
      const result = match.filteredFeatures.map((f) => f.properties.id).join(',');

      return <>
        <div id="explore" data-results={result} data-excluded={match.excludedUnknownAgeCount}>
          <SearchFilterPanel cityName="臺北市" pricePointsAvailable filter={filter} onFilterChange={changeFilter}
            matchedBuildingCount={match.matchedBuildingCount} totalBuildingCount={features.length}
            onClearAll={() => changeFilter(createDefaultSearchFilter())} />
        </div>
        <ActiveFilterBar filter={createDefaultPriceFilter()} searchFilter={filter} onSearchFilterChange={changeFilter}
          matchedBuildingCount={match.matchedBuildingCount} matchedTransactionCount={match.matchedTransactionCount}
          excludedUnknownAgeCount={match.excludedUnknownAgeCount} loadingAllDistricts={false} onChange={vi.fn()}
          onClearAll={() => changeFilter(createDefaultSearchFilter())} />
        <FinderQuick {...finderProps} criteria={quick} onCriteriaChange={changeQuick} onSearch={onQuick} onOpenFullFinder={vi.fn()} />
        <div id="full"><ConditionFinderPanel {...finderProps} criteria={full} onCriteriaChange={changeFull} onSearch={onFull} /></div>
      </>;
    }
    act(() => root.render(<Harness />));
    return {
      explore: host.querySelector<HTMLElement>('#explore')!,
      bar: () => host.querySelector('[aria-label="目前篩選條件"]')!,
      quick: host.querySelector('[aria-label="找房快捷"]')!, full: host.querySelector('#full')!, onQuick, onFull,
    };
  }

  it('從三處操作相同條件，結果與排除棟數一致', () => {
    const { explore, quick, full, onQuick, onFull } = render();
    for (const scope of [explore, quick, full]) {
      click(button(scope, '新成屋 5 年內'));
      expect(button(scope, '新成屋 5 年內').getAttribute('aria-pressed')).toBe('true');
    }
    for (const option of ['921 後完工', '新耐震規範世代（推估）']) {
      check(explore, option);
      check(full, option);
      click(button(quick, option));
    }
    click(button(quick, '找地點'));
    click(button(full, '找地點'));
    expect(explore.dataset.results).toBe('young');
    expect(explore.dataset.excluded).toBe('1');
    for (const handler of [onQuick, onFull]) {
      const result = searchWithRelaxation(buildings, handler.mock.calls[0][0], new Map());
      expect(result.results.map(({ id }) => id)).toEqual(['young']);
      expect(result.excludedUnknownAgeCount).toBe(1);
    }
  });

  it('探索自訂取消快選高亮，篩選列可單獨移除上下限與兩個完工條件', () => {
    const { explore, bar } = render();
    const five = button(explore, '新成屋 5 年內');
    const ten = button(explore, '10 年內');
    click(five);
    click(ten);
    expect(five.getAttribute('aria-pressed')).toBe('false');
    expect(ten.getAttribute('aria-pressed')).toBe('true');
    click(ten);
    expect(bar()).toBeNull();
    input(explore, '最大屋齡（年）', '10');
    expect(ten.getAttribute('aria-pressed')).toBe('false');
    input(explore, '最小屋齡（年）', '3');
    input(explore, '最小屋齡（年）', '11');
    expect(explore.querySelector('[role="alert"]')?.textContent).toContain('不可大於');
    check(explore, '921 後完工');
    check(explore, '新耐震規範世代（推估）');
    expect(bar().textContent).toContain('另有 1 棟不知道屋齡，沒有列入。預售屋不在資料內。');
    const labels = ['屋齡 3 年以上', '屋齡 10 年內', '921 後完工', '新耐震規範世代（推估）'];
    for (const [index, label] of labels.entries()) {
      click(button(bar(), `移除篩選：${label}`));
      expect(bar()?.querySelectorAll('button[aria-label^="移除篩選"]').length ?? 0).toBe(3 - index);
    }
    expect(bar()).toBeNull();
    expect(explore.dataset.excluded).toBe('0');
  });
});

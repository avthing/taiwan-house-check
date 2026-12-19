// @vitest-environment jsdom

import { act } from 'react';
import { createRoot } from 'react-dom/client';
import type { Root } from 'react-dom/client';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import type { Mock } from 'vitest';
import { FinderQuick } from '../src/FinderQuick';
import { createDefaultFinderCriteria } from '../src/conditionFinder';
import type { FinderCriteria, FinderResultItem } from '../src/conditionFinder';
import type { FinderLoadProgress } from '../src/conditionFinderData';
import type { FinderStatus } from '../src/ConditionFinderPanel';

let container: HTMLDivElement;
let root: Root;

beforeEach(() => {
  container = document.createElement('div');
  document.body.appendChild(container);
  root = createRoot(container);
});

afterEach(() => {
  act(() => {
    root.unmount();
  });
  container.remove();
});

function resultItem(rank: number): FinderResultItem {
  return {
    building: {
      id: `bldg-${rank}`,
      address: '臺北市大同區錦西街 46 號',
      cityName: '臺北市',
      district: '大同區',
      score: 90,
    } as FinderResultItem['building'],
    rank,
    reason: '交通方便',
    matchedFacilities: [],
    sale591Url: 'https://sale.591.com.tw/',
    sale591DistrictLevel: true,
    coordinates: '121.519, 25.0602',
  };
}

function renderQuick(overrides: Partial<{
  criteria: FinderCriteria;
  status: FinderStatus;
  progress: FinderLoadProgress | null;
  results: FinderResultItem[];
  onSearch: Mock;
  onCriteriaChange: Mock;
  onSelectResult: Mock;
}> = {}) {
  const handlers = {
    criteria: createDefaultFinderCriteria(),
    onCriteriaChange: vi.fn(),
    status: 'idle' as FinderStatus,
    progress: null,
    results: [],
    outcome: null,
    error: null,
    selectedRank: null,
    onSearch: vi.fn(),
    onCancel: vi.fn(),
    onClear: vi.fn(),
    onSelectResult: vi.fn(),
    onOpenFullFinder: vi.fn(),
    ...overrides,
  };
  act(() => {
    root.render(<FinderQuick {...handlers} />);
  });
  return handlers;
}

describe('FinderQuick', () => {
  it('顯示四組快捷條件與找地點按鈕，屋齡只提供快選', () => {
    renderQuick();
    expect(container.textContent).toContain('找房快捷');
    expect(container.textContent).toContain('預算多少？');
    expect(container.textContent).toContain('交通要多近？');
    expect(container.textContent).toContain('附近要有什麼？');
    expect(container.textContent).toContain('屋齡想要幾年？');
    expect([...container.querySelectorAll('button')].some((b) => b.textContent === '找地點')).toBe(true);
    expect(container.querySelector('[aria-label="屋齡範圍（年）"]')).toBeNull();
  });

  it('縣市未勾時搜尋預設搜全部九市，並同步回 criteria', () => {
    const handlers = renderQuick();
    const searchBtn = [...container.querySelectorAll('button')].find((b) => b.textContent === '找地點');
    act(() => {
      searchBtn!.dispatchEvent(new MouseEvent('click', { bubbles: true }));
    });
    expect(handlers.onSearch).toHaveBeenCalledTimes(1);
    const searched = handlers.onSearch.mock.calls[0][0] as FinderCriteria;
    expect(searched.cities).toHaveLength(9);
    expect(searched.cities).toContain('taipei');
    expect(searched.cities).toContain('keelung');
    expect(handlers.onCriteriaChange).toHaveBeenCalledWith(
      expect.objectContaining({ cities: searched.cities }),
    );
  });

  it('設施勾選會更新 criteria', () => {
    const handlers = renderQuick();
    const parkBox = container.querySelector('input[aria-label="附近要有公園"]') as HTMLInputElement;
    act(() => {
      parkBox.dispatchEvent(new MouseEvent('click', { bubbles: true }));
    });
    expect(handlers.onCriteriaChange).toHaveBeenCalledWith(
      expect.objectContaining({ facilities: ['park'] }),
    );
  });

  it('周邊資料型設施（學校、市場）暫不在快捷內', () => {
    renderQuick();
    expect(container.querySelector('input[aria-label="附近要有學校"]')).toBeNull();
    expect(container.querySelector('input[aria-label="附近要有市場"]')).toBeNull();
  });

  it('結果清單點選會呼叫 onSelectResult', () => {
    const handlers = renderQuick({ status: 'done', results: [resultItem(1), resultItem(2)] });
    expect(container.textContent).toContain('Top 2 推薦地點');
    const firstBtn = container.querySelector('button[aria-label^="第 1 名"]') as HTMLButtonElement;
    act(() => {
      firstBtn.dispatchEvent(new MouseEvent('click', { bubbles: true }));
    });
    expect(handlers.onSelectResult).toHaveBeenCalledTimes(1);
    expect((handlers.onSelectResult.mock.calls[0][0] as FinderResultItem).rank).toBe(1);
  });

  it('搜尋中顯示取消搜尋', () => {
    renderQuick({ status: 'loading', progress: { loadedCities: 2, totalCities: 9, loadedDistricts: 5, totalDistricts: 20, loadedBuildings: 1000, loadedBytes: 0, currentCityName: '臺北市', doneCityIds: [], skippedCityNames: [] } });
    expect(container.textContent).toContain('取消搜尋');
    expect(container.textContent).toContain('正在比對');
  });

  it('「更多條件」呼叫 onOpenFullFinder', () => {
    const handlers = renderQuick();
    const moreBtn = [...container.querySelectorAll('button')].find((b) => b.textContent === '更多條件');
    act(() => {
      moreBtn!.dispatchEvent(new MouseEvent('click', { bubbles: true }));
    });
    expect(handlers.onOpenFullFinder).toHaveBeenCalledTimes(1);
  });
});

// @vitest-environment jsdom

import { act } from 'react';
import { createRoot } from 'react-dom/client';
import type { Root } from 'react-dom/client';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { ConditionFinderPanel } from '../src/ConditionFinderPanel';
import { createDefaultFinderCriteria } from '../src/conditionFinder';
import type { FinderCriteria, FinderResultItem } from '../src/conditionFinder';
import type { FinderSearchOutcome } from '../src/conditionFinderData';
import { FINDER_STATE_STORAGE_KEY, readSavedFinderState, saveFinderState } from '../src/conditionFinderData';
import { CITY_CONFIGS } from '../src/cityConfig';

function setInputValue(input: HTMLInputElement, value: string) {
  const setter = Object.getOwnPropertyDescriptor(window.HTMLInputElement.prototype, 'value')?.set;
  if (setter) setter.call(input, value);
  else input.value = value;
  input.dispatchEvent(new Event('input', { bubbles: true }));
}

function makeResult(rank: number, id: string, district: string, cityId: string, cityName: string, score: number): FinderResultItem {
  return {
    building: {
      id,
      cityId,
      cityName,
      district,
      districtSlug: 'daan',
      lng: 121.5435,
      lat: 25.042,
      address: `${cityName}${district}測試路1號`,
      unitPrice: 80,
      totalPrice: 2600,
      priceIsSpecial: false,
      score,
      transitPoints: 90,
      mrtDistanceM: 400,
      mrtNearestName: '捷運站',
      busDistanceM: 150,
      busNearestName: '公車站',
      parkDistanceM: 250,
      hospitalDistanceM: 800,
      clinicDistanceM: 300,
      storeDistanceM: 120,
      nimbyDeduction: 0,
      hasLivability: true,
    },
    rank,
    reason: `總分 ${score} 分 · 交通 90 分（捷運 捷運站約 400 公尺） · 單價 80.0 萬／坪`,
    matchedFacilities: [],
    sale591Url: 'https://sale.591.com.tw/?region=1&section=5',
    sale591DistrictLevel: true,
    coordinates: '25.0420, 121.5435',
  };
}

function makeOutcome(overrides: Partial<FinderSearchOutcome> = {}): FinderSearchOutcome {
  return {
    results: [],
    stage: 0,
    relaxedDescription: '',
    searchedBuildings: 100,
    excludedUnknownAgeCount: 0,
    searchedCities: 2,
    keelungNotice: null,
    poiWarnings: [],
    ...overrides,
  };
}

describe('ConditionFinderPanel', () => {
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
    window.localStorage.removeItem(FINDER_STATE_STORAGE_KEY);
    vi.restoreAllMocks();
  });

  function renderPanel(props: Omit<Partial<React.ComponentProps<typeof ConditionFinderPanel>>, 'criteria'> & { criteria?: Partial<FinderCriteria> } = {}) {
    const criteria: FinderCriteria = {
      ...createDefaultFinderCriteria(),
      cities: CITY_CONFIGS.map((c) => c.id),
      ...(props.criteria ?? {}),
    };
    const onSearch = props.onSearch ?? vi.fn();
    const onCriteriaChange = props.onCriteriaChange ?? vi.fn();
    act(() => {
      root.render(
        <ConditionFinderPanel
          criteria={criteria}
          onCriteriaChange={onCriteriaChange}
          status={props.status ?? 'idle'}
          progress={props.progress ?? null}
          results={props.results ?? []}
          outcome={props.outcome ?? null}
          error={props.error ?? null}
          selectedRank={props.selectedRank ?? null}
          onSearch={onSearch}
          onCancel={props.onCancel ?? vi.fn()}
          onClear={props.onClear ?? vi.fn()}
          onSelectResult={props.onSelectResult ?? vi.fn()}
        />,
      );
    });
    return { criteria, onSearch, onCriteriaChange };
  }

  function queryButton(label: string): HTMLButtonElement {
    const btn = [...container.querySelectorAll('button')].find((b) => b.textContent?.includes(label));
    if (!btn) throw new Error(`找不到按鈕：${label}`);
    return btn as HTMLButtonElement;
  }

  it('條件找房 v2 舊狀態載入時補預設並保留舊結果，新條件可再次儲存及還原', () => {
    const legacyResult = makeResult(1, 'legacy', '大安區', 'taipei', '臺北市', 90);
    const { ageMin, ageMax, post921, newSeismic, ...oldCriteria } = createDefaultFinderCriteria();
    const { excludedUnknownAgeCount, ...oldOutcome } = makeOutcome({ results: [legacyResult] });
    window.localStorage.setItem(FINDER_STATE_STORAGE_KEY, JSON.stringify({
      criteria: { ...oldCriteria, cities: ['taipei'], unitPriceMax: 80 }, outcome: oldOutcome,
    }));
    const restored = readSavedFinderState();
    expect(restored?.criteria).toMatchObject({ ageMin, ageMax, post921, newSeismic, unitPriceMax: 80 });
    expect(restored?.outcome).toMatchObject({ results: [legacyResult], excludedUnknownAgeCount });
    renderPanel({ criteria: restored!.criteria, results: restored!.outcome.results });
    expect(container.textContent).toContain('屋齡不明');

    const updated = {
      criteria: { ...restored!.criteria, ageMax: 5, ageRangeCustom: true, post921: true, newSeismic: true },
      outcome: { ...restored!.outcome, excludedUnknownAgeCount: 1 },
    };
    saveFinderState(updated);
    expect(readSavedFinderState()).toEqual(updated);

    const emptySearch = { ...updated, outcome: { ...updated.outcome, stage: -1, results: [] } };
    saveFinderState(emptySearch);
    expect(readSavedFinderState()).toEqual(emptySearch);
  });

  it('表單呈現九市多選、預算、交通、設施與嫌惡排除，基隆標註無逐棟資料', () => {
    renderPanel();
    const checkboxes = container.querySelectorAll('input[type="checkbox"]');
    // 9 市＋3 設施（公園、醫院、診所；周邊資料型設施待即時篩選支援）＋2 排除條件＋2 個完工時間條件
    expect(checkboxes.length).toBe(16);
    expect(container.textContent).not.toContain('學校');
    expect(container.textContent).toContain('無逐棟資料');
    expect(container.textContent).toContain('建物只是定位用的錨點，非待售物件');
    expect(container.textContent).toContain('排除災害高風險區（天災合計扣 8 分以上）');
    expect(queryButton('找地點')).toBeTruthy();
  });

  it('未勾縣市時按搜尋顯示表單錯誤，不呼叫 onSearch', () => {
    const { onSearch } = renderPanel({ criteria: { cities: [] } });
    act(() => {
      queryButton('找地點').click();
    });
    expect(container.textContent).toContain('請至少勾選一個縣市');
    expect(onSearch).not.toHaveBeenCalled();
  });

  it('填單價上限後按搜尋，以該條件呼叫 onSearch', () => {
    const { onSearch, onCriteriaChange } = renderPanel();
    const unitInput = container.querySelector('input[aria-label="單價上限（萬／坪）"]') as HTMLInputElement;
    act(() => {
      setInputValue(unitInput, '60');
    });
    expect(onCriteriaChange).toHaveBeenCalledWith(expect.objectContaining({ unitPriceMax: 60 }));
    // 以更新後的條件重新渲染再搜尋
    const updated = { ...createDefaultFinderCriteria(), cities: CITY_CONFIGS.map((c) => c.id), unitPriceMax: 60 };
    renderPanel({ criteria: updated, onSearch });
    act(() => {
      queryButton('找地點').click();
    });
    expect(onSearch).toHaveBeenCalledWith(expect.objectContaining({ unitPriceMax: 60 }));
  });

  it('載入中顯示進度與取消按鈕', () => {
    renderPanel({
      status: 'loading',
      progress: {
        loadedCities: 1,
        totalCities: 9,
        loadedDistricts: 12,
        totalDistricts: 174,
        loadedBuildings: 6724,
        loadedBytes: 21_100_000,
        currentCityName: '新北市',
        doneCityIds: ['taipei'],
        skippedCityNames: [],
      },
    });
    expect(container.textContent).toContain('已完成 1／9 市');
    expect(container.textContent).toContain('6,724 棟');
    expect(queryButton('取消搜尋')).toBeTruthy();
  });

  it('結果清單：編號、地址、理由、座標複製、591 連結；點列呼叫 onSelectResult', async () => {
    const onSelectResult = vi.fn();
    const results = [makeResult(1, 't1', '大安區', 'taipei', '臺北市', 82), makeResult(2, 't2', '大安區', 'taipei', '臺北市', 70)];
    renderPanel({ status: 'done', results, outcome: makeOutcome({ results, searchedBuildings: 6724, searchedCities: 1 }), onSelectResult });
    expect(container.textContent).toContain('Top 2 推薦地點');
    expect(container.textContent).toContain('總分 82 分');
    expect(container.textContent).toContain('25.0420, 121.5435');
    const link = container.querySelector('a[href="https://sale.591.com.tw/?region=1&section=5"]');
    expect(link).not.toBeNull();
    expect(link?.textContent).toContain('591 看大安區房源');
    expect(container.textContent).toContain('共比對 6,724 棟（1 市）');

    const writeText = vi.fn().mockResolvedValue(undefined);
    Object.defineProperty(navigator, 'clipboard', { value: { writeText }, configurable: true });
    const copyBtn = queryButton('複製座標');
    await act(async () => {
      copyBtn.click();
    });
    expect(writeText).toHaveBeenCalledWith('25.0420, 121.5435');
    expect(container.textContent).toContain('已複製');

    const rowBtn = container.querySelector('button[aria-label*="第 1 名"]') as HTMLButtonElement;
    act(() => {
      rowBtn.click();
    });
    expect(onSelectResult).toHaveBeenCalledWith(expect.objectContaining({ rank: 1 }));
  });

  it('放寬後顯示放寬說明；基隆提示與 POI 警告一併顯示', () => {
    const results = [makeResult(1, 't1', '大安區', 'taipei', '臺北市', 82)];
    renderPanel({
      status: 'done',
      results,
      outcome: makeOutcome({
        results,
        stage: 2,
        relaxedDescription: '捷運距離放寬至 800 公尺',
        keelungNotice: '基隆市目前無逐棟成交資料，本次搜尋未納入基隆市。',
        poiWarnings: ['學校圖層載入失敗，該條件改以無結果計'],
      }),
    });
    expect(container.textContent).toContain('捷運距離放寬至 800 公尺後的前 1 名');
    expect(container.textContent).toContain('基隆市目前無逐棟成交資料');
    expect(container.textContent).toContain('學校圖層載入失敗');
  });

  it('全部放寬仍零結果時顯示誠實空狀態，不硬湊', () => {
    renderPanel({ status: 'done', results: [], outcome: makeOutcome({ stage: -1, searchedBuildings: 48893, searchedCities: 8 }) });
    expect(container.textContent).toContain('條件放寬後仍找不到符合的地點');
  });

  it('搜尋失敗顯示錯誤訊息', () => {
    renderPanel({ status: 'error', error: '搜尋失敗，請檢查網路後再試一次。' });
    expect(container.textContent).toContain('搜尋失敗，請檢查網路後再試一次。');
  });
});

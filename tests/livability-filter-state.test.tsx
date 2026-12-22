// @vitest-environment jsdom

import { act } from 'react';
import { createRoot } from 'react-dom/client';
import type { Root } from 'react-dom/client';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { ActiveFilterBar } from '../src/ActiveFilterBar';
import { createDefaultNimbyDisplayFilter } from '../src/nimbyDisplayFilter';
import {
  SEARCH_FILTER_STORAGE_KEY,
  createDefaultSearchFilter,
  loadSearchFilterFromStorage,
  saveSearchFilterToStorage,
  validateSearchFilter,
} from '../src/searchFilter';
import type { BuildingSearchFilterState } from '../src/searchFilter';
import { createMapStore } from '../src/store/mapStore';
import { decodeUrlSearch, encodeUrlState } from '../src/store/urlCodec';
import type { UrlShareState } from '../src/store/urlCodec';
import { MAP_URL_PARAMS } from '../worker/index';

function shareState(searchFilter = createDefaultSearchFilter()): UrlShareState {
  return {
    cityId: 'taipei',
    camera: { lng: 121.545, lat: 25.042, zoom: 12.5 },
    mode: 'novice',
    enabledLayerIds: new Set(['district-boundary', 'district-price', 'price-points']),
    showPriceFill: false,
    priceDisplayMode: 'unit',
    opacities: {},
    selectedScenarios: {},
    nimbyDisplayFilter: createDefaultNimbyDisplayFilter(),
    searchFilter,
    includeTempleNimby: false,
    showNationalScore: false,
  };
}
const DEFAULTS = { defaultOpacities: {}, defaultScenarios: {} };

describe('權狀坪數的狀態與網址', () => {
  it('上下限顛倒、負數或非有限數字會標明權狀坪數', () => {
    for (const bounds of [{ areaMin: 30, areaMax: 20 }, { areaMin: -1 }, { areaMax: NaN }]) {
      expect(validateSearchFilter({ ...createDefaultSearchFilter(), ...bounds })).toContain('權狀坪數');
    }
  });

  it('舊存檔預設不限，保留合法坪數，捨棄非數字', () => {
    const load = (data: object) => loadSearchFilterFromStorage({
      getItem: (key) => key === SEARCH_FILTER_STORAGE_KEY ? JSON.stringify(data) : null,
    });
    expect(load({ unitMax: 75 })).toMatchObject({ areaMin: null, areaMax: null, unitMax: 75 });
    expect(load({ areaMin: 20.5, areaMax: 35 })).toMatchObject({ areaMin: 20.5, areaMax: 35 });
    expect(load({ areaMin: '25', areaMax: 35 })).toMatchObject({ areaMin: null, areaMax: 35 });
  });

  it('只有坪數也能編解碼，空白端點不輸出，非法值比照單價整組丟棄', () => {
    const filter = { ...createDefaultSearchFilter(), areaMin: 20.5, areaMax: 30 };
    const encoded = encodeUrlState(shareState(filter), DEFAULTS);
    expect(encoded).toContain('sfAreaMin=20.5');
    expect(encoded).toContain('sfAreaMax=30');
    expect(decodeUrlSearch('?' + encoded).searchFilter).toEqual(filter);
    expect(encodeUrlState(shareState({ ...filter, areaMin: null }), DEFAULTS)).not.toContain('sfAreaMin');
    expect(decodeUrlSearch('?sfAreaMin=25').searchFilter?.areaMin).toBe(25);
    expect(decodeUrlSearch('?sfAreaMax=30').searchFilter?.areaMax).toBe(30);
    for (const key of ['sfAreaMin', 'sfAreaMax', 'sfUnitMin']) {
      for (const bad of ['abc', '-1']) {
        expect(decodeUrlSearch(`?sfTotalMax=3000&${key}=${bad}`).searchFilter).toBeUndefined();
      }
    }
  });
});

describe('環境條件的網址', () => {
  it('預設不輸出任何環境參數', () => {
    expect(encodeUrlState(shareState(), DEFAULTS)).toBe('');
  });

  it('完整編碼與解碼往返一致', () => {
    const filter = {
      ...createDefaultSearchFilter(),
      mrtMaxM: 500, busMaxM: 200, facilities: ['park' as const, 'clinic' as const], facilityDistanceM: 800,
      excludeNimby: true, excludeHazard: true,
    };
    const encoded = encodeUrlState(shareState(filter), DEFAULTS);
    expect(encoded).toContain('sfMrt=500');
    expect(encoded).toContain('sfBus=200');
    expect(encoded).toContain('sfFac=park,clinic');
    expect(encoded).toContain('sfFacDist=800');
    expect(encoded).toContain('sfNimby=1');
    expect(encoded).toContain('sfHaz=1');
    expect(decodeUrlSearch(`?${encoded}`).searchFilter).toEqual(filter);
  });

  it('設施距離是預設值或沒有勾設施時不寫入網址', () => {
    const withDefaultDistance = encodeUrlState(shareState({ ...createDefaultSearchFilter(), facilities: ['park'] }), DEFAULTS);
    expect(withDefaultDistance).toContain('sfFac=park');
    expect(withDefaultDistance).not.toContain('sfFacDist');
    const noFacilities = encodeUrlState(shareState({ ...createDefaultSearchFilter(), facilityDistanceM: 900, mrtMaxM: 300 }), DEFAULTS);
    expect(noFacilities).not.toContain('sfFacDist');
  });

  it('不認得的設施丟掉、認得的保留', () => {
    expect(decodeUrlSearch('?v=1&sfFac=park,school,hospital,unknown').searchFilter?.facilities).toEqual(['school', 'park', 'hospital']);
    expect(decodeUrlSearch('?v=1&sfFac=school').searchFilter?.facilities).toEqual(['school']);
  });

  it('非法或為 0 的距離整組丟棄，不拋錯', () => {
    expect(decodeUrlSearch('?v=1&sfMrt=abc').searchFilter).toBeUndefined();
    expect(decodeUrlSearch('?v=1&sfMrt=0').searchFilter).toBeUndefined();
    expect(decodeUrlSearch('?v=1&sfBus=-5&sfScore=70').searchFilter).toBeUndefined();
    expect(decodeUrlSearch('?v=1&sfFacDist=0&sfFac=park').searchFilter).toBeUndefined();
    expect(decodeUrlSearch('?v=1&sfMrt=999999').searchFilter).toBeUndefined();
  });

  it('只有環境旗標也會被解碼', () => {
    expect(decodeUrlSearch('?v=1&sfNimby=1').searchFilter).toEqual({ ...createDefaultSearchFilter(), excludeNimby: true });
    expect(decodeUrlSearch('?v=1&sfHaz=1').searchFilter).toEqual({ ...createDefaultSearchFilter(), excludeHazard: true });
  });

  it('新網址進入 store，並被視為篩選啟用', () => {
    const state = createMapStore('?v=1&sfMrt=300&sfFac=park').getState();
    expect(state.searchFilter).toMatchObject({ mrtMaxM: 300, facilities: ['park'] });
  });

  it('Worker 的地圖參數清單涵蓋所有新參數', () => {
    for (const key of ['sfMrt', 'sfBus', 'sfFac', 'sfFacDist', 'sfNimby', 'sfHaz']) {
      expect(MAP_URL_PARAMS).toContain(key);
    }
  });
});

describe('環境條件的本機儲存與驗證', () => {
  function storageWith(value: unknown) {
    return { getItem: (key: string) => (key === SEARCH_FILTER_STORAGE_KEY ? JSON.stringify(value) : null) };
  }

  it('往返保存', () => {
    const filter = { ...createDefaultSearchFilter(), mrtMaxM: 400, facilities: ['hospital' as const], facilityDistanceM: 700, excludeHazard: true };
    const store = new Map<string, string>();
    saveSearchFilterToStorage(filter, { setItem: (k, v) => void store.set(k, v) });
    expect(loadSearchFilterFromStorage({ getItem: (k) => store.get(k) ?? null })).toEqual(filter);
  });

  it('舊存檔沒有環境欄位時補預設值', () => {
    const loaded = loadSearchFilterFromStorage(storageWith({ totalMax: 2500, categories: ['highrise'] }));
    expect(loaded).toMatchObject({
      totalMax: 2500, mrtMaxM: null, busMaxM: null, facilities: [], facilityDistanceM: 500, excludeNimby: false, excludeHazard: false,
    });
  });

  it('壞值不拋錯：距離 0／負數、未知設施', () => {
    const loaded = loadSearchFilterFromStorage(storageWith({
      categories: ['highrise'], mrtMaxM: 0, busMaxM: -1, facilities: ['bar', 'park'], facilityDistanceM: 0, excludeNimby: 'yes',
    }));
    expect(loaded).toMatchObject({ mrtMaxM: null, busMaxM: null, facilities: ['park'], facilityDistanceM: 500, excludeNimby: false });
  });

  it('validateSearchFilter 檢查距離需大於 0', () => {
    expect(validateSearchFilter({ ...createDefaultSearchFilter(), mrtMaxM: 0 })).toContain('捷運距離');
    expect(validateSearchFilter({ ...createDefaultSearchFilter(), busMaxM: -3 })).toContain('公車距離');
    expect(validateSearchFilter({ ...createDefaultSearchFilter(), facilityDistanceM: 0 })).toContain('設施距離');
    expect(validateSearchFilter({ ...createDefaultSearchFilter(), mrtMaxM: 500 })).toBeNull();
  });
});

describe('ActiveFilterBar 環境條件標籤', () => {
  let host: HTMLDivElement;
  let root: Root;
  beforeEach(() => {
    vi.stubGlobal('IS_REACT_ACT_ENVIRONMENT', true);
    host = document.createElement('div');
    document.body.appendChild(host);
    root = createRoot(host);
  });
  afterEach(() => {
    act(() => root.unmount());
    host.remove();
    vi.unstubAllGlobals();
  });

  const full: BuildingSearchFilterState = {
    ...createDefaultSearchFilter(),
    minScore: 70, hasManagementOnly: true, mrtMaxM: 500, busMaxM: 200, facilities: ['park' as const, 'hospital' as const],
    facilityDistanceM: 800, excludeNimby: true, excludeHazard: true,
  };

  async function render(filter: BuildingSearchFilterState = full, onChange = vi.fn()) {
    await act(async () => {
      root.render(
        <ActiveFilterBar filter={filter} matchedBuildingCount={12} matchedTransactionCount={20} loadingAllDistricts={false} onChange={onChange} />,
      );
    });
    return onChange;
  }
  const chipButton = (label: string) =>
    host.querySelector<HTMLButtonElement>(`button[aria-label="移除篩選：${label}"]`)!;

  it.each([[20, 30, '20–30'], [null, 20, '≤20'], [60, null, '≥60']] as const)(
    '權狀標籤 %s 至 %s 只清除坪數', async (areaMin, areaMax, label) => {
      const onChange = await render({ ...full, areaMin, areaMax });
      const button = chipButton(`權狀 ${label} 坪`);
      expect(button.textContent).toContain(`權狀 ${label} 坪`);
      act(() => button.click());
      expect(onChange).toHaveBeenCalledWith(full);
    },
  );

  it('每個條件一枚標籤', async () => {
    await render();
    for (const label of [
      '環境評分 ≥ 70 分', '有管理組織', '捷運 500 公尺內', '公車 200 公尺內',
      '公園 800 公尺內', '醫院 800 公尺內', '避開嫌惡設施', '避開災害高風險區',
    ]) {
      expect(chipButton(label), label).toBeTruthy();
    }
  });

  it('只有環境條件時也會顯示標籤列；沒有任何條件時不顯示', async () => {
    await render({ ...createDefaultSearchFilter(), excludeHazard: true });
    expect(host.textContent).toContain('避開災害高風險區');
    await render(createDefaultSearchFilter());
    expect(host.querySelector('[role="region"]')).toBeNull();
  });

  it('點標籤只移除該條件', async () => {
    const onChange = await render();
    await act(async () => { chipButton('公園 800 公尺內').click(); });
    expect(onChange).toHaveBeenLastCalledWith({ ...full, facilities: ['hospital'] });
    await act(async () => { chipButton('捷運 500 公尺內').click(); });
    expect(onChange).toHaveBeenLastCalledWith({ ...full, mrtMaxM: null });
    await act(async () => { chipButton('避開嫌惡設施').click(); });
    expect(onChange).toHaveBeenLastCalledWith({ ...full, excludeNimby: false });
    await act(async () => { chipButton('環境評分 ≥ 70 分').click(); });
    expect(onChange).toHaveBeenLastCalledWith({ ...full, minScore: null });
    await act(async () => { chipButton('有管理組織').click(); });
    expect(onChange).toHaveBeenLastCalledWith({ ...full, hasManagementOnly: false });
  });
});

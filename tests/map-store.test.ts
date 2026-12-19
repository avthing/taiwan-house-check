// @vitest-environment jsdom

import { beforeEach, describe, expect, it } from 'vitest';
import { createMapStore } from '../src/store/mapStore';
import type { LayerEntry } from '../src/layerTypes';
import { PRICE_FILTER_STORAGE_KEY } from '../src/priceFilter';
import { SEARCH_FILTER_STORAGE_KEY } from '../src/searchFilter';
import { MODE_STORAGE_KEY } from '../src/modePreference';

function fakeLayer(overrides: Partial<LayerEntry> & { id: string }): LayerEntry {
  return {
    dataUrl: `/data/x/${overrides.id}.geojson`,
    status: 'available',
    reason: null,
    usageNotice: '測試',
    coverage: { area: '測試', includedCategories: [], excludedCategories: [], notes: null },
    importedAt: null,
    serviceType: 'static',
    sources: [],
    ...overrides,
  } as unknown as LayerEntry;
}

beforeEach(() => {
  window.localStorage.clear();
  window.history.replaceState(null, '', '/');
});

describe('桌機比較狀態', () => {
  it('從網址還原兩點，城市變更後清空並提示，可再由歷史狀態還原', () => {
    const search = '?cmpA=121.5450,25.0420&cmpB=121.5500,25.0420';
    const store = createMapStore(search);
    expect(store.getState().comparisonOpen).toBe(true);
    store.getState().setCity('taichung');
    expect(store.getState()).toMatchObject({
      comparisonOpen: false, comparisonPlaces: { A: null, B: null }, comparisonNotice: '切換縣市，已清空比較地點。',
    });
    store.getState().applyUrlState({ cityId: 'taipei', comparisonPlaces: {
      A: { lng: 121.545, lat: 25.042 }, B: { lng: 121.55, lat: 25.042 },
    } }, { resetMissing: true });
    expect(store.getState()).toMatchObject({ comparisonOpen: true, comparisonNotice: null });
  });

  it('略過非法值、保留有效點與提示，覆蓋相同座標時保留本機定位來源', () => {
    const store = createMapStore('?cmpA=broken&cmpB=121.5500,25.0420');
    const locate = { lng: 121.54501, lat: 25.042, source: 'locate' } as const;
    expect(store.getState()).toMatchObject({
      comparisonOpen: false, comparisonPlaces: { A: null, B: { lng: 121.55, lat: 25.042 } },
      comparisonNotice: '已略過格式錯誤或不在目前縣市的比較地點。',
    });
    expect(store.getState().addComparison(locate)).toBe(true);
    store.getState().applyUrlState({ comparisonPlaces: { A: { lng: 121.545, lat: 25.042 }, B: null } });
    expect(store.getState().comparisonPlaces).toEqual({ A: locate, B: null });
  });
});

describe('createMapStore 初始狀態', () => {
  it('無 URL 時以預設值建立（台北、預設視角、預設三圖層）', () => {
    const store = createMapStore('');
    const s = store.getState();
    expect(s.cityId).toBe('taipei');
    expect(s.camera).toEqual({ lng: 121.545, lat: 25.042, zoom: 12.5 });
    expect([...s.enabledLayerIds].sort()).toEqual(['district-boundary', 'district-price', 'price-points']);
    expect(s.layersFromUrl).toBe(false);
    expect(s.restoreSeq).toBe(0);
  });

  it('URL 明確值優先於預設值（城市、視角、圖層、寺廟開關）', () => {
    const store = createMapStore('?v=1&city=taichung&c=120.8,24.2,13&layers=district-boundary,flood-potential&temple=1');
    const s = store.getState();
    expect(s.cityId).toBe('taichung');
    expect(s.camera).toEqual({ lng: 120.8, lat: 24.2, zoom: 13 });
    expect([...s.enabledLayerIds].sort()).toEqual(['district-boundary', 'flood-potential']);
    expect(s.layersFromUrl).toBe(true);
    expect(s.includeTempleNimby).toBe(true);
    expect(s.restoreSeq).toBe(1);
  });

  it('URL 篩選優先於 localStorage 舊值', () => {
    window.localStorage.setItem(
      PRICE_FILTER_STORAGE_KEY,
      JSON.stringify({ basis: 'total', minPrice: 1000, maxPrice: 2000, categories: ['highrise'] }),
    );
    const store = createMapStore('?v=1&pfMin=3000&pfMax=5000');
    const s = store.getState();
    expect(s.searchFilter.totalMin).toBe(3000);
    expect(s.searchFilter.totalMax).toBe(5000);
    expect(s.searchFilter.categories).toHaveLength(5);
    expect('priceFilter' in s).toBe(false);
  });

  it('新網址 sfCats 與 sf* 直接進同一份篩選', () => {
    const s = createMapStore('?v=1&sfTotalMax=2500&sfCats=highrise,midrise').getState();
    expect(s.searchFilter.totalMax).toBe(2500);
    expect(s.searchFilter.categories).toEqual(['highrise', 'midrise']);
  });

  it('無 URL 篩選時沿用 localStorage', () => {
    window.localStorage.setItem(
      PRICE_FILTER_STORAGE_KEY,
      JSON.stringify({ basis: 'total', minPrice: 1000, maxPrice: 2000, categories: ['highrise'] }),
    );
    const store = createMapStore('');
    expect(store.getState().searchFilter.totalMin).toBe(1000);
    expect(store.getState().searchFilter.categories).toEqual(['highrise']);
  });

  it('新舊 localStorage 並存：新鍵已有類型時不再讀舊鍵', () => {
    window.localStorage.setItem(PRICE_FILTER_STORAGE_KEY, JSON.stringify({ basis: 'total', minPrice: 1000, maxPrice: 2000, categories: ['highrise'] }));
    window.localStorage.setItem(SEARCH_FILTER_STORAGE_KEY, JSON.stringify({ unitMax: 80, categories: ['apartment'] }));
    const s = createMapStore('').getState();
    expect(s.searchFilter.unitMax).toBe(80);
    expect(s.searchFilter.totalMin).toBeNull();
    expect(s.searchFilter.categories).toEqual(['apartment']);
  });

  it('模式：無 URL、無紀錄時預設新手', () => {
    expect(createMapStore('').getState().mode).toBe('novice');
  });

  it('模式：localStorage 有專家紀錄時沿用', () => {
    window.localStorage.setItem(MODE_STORAGE_KEY, 'expert');
    expect(createMapStore('').getState().mode).toBe('expert');
  });

  it('模式：URL 明確值優先於 localStorage', () => {
    window.localStorage.setItem(MODE_STORAGE_KEY, 'novice');
    expect(createMapStore('?v=1&mode=expert').getState().mode).toBe('expert');
    window.localStorage.setItem(MODE_STORAGE_KEY, 'expert');
    expect(createMapStore('?v=1&mode=novice').getState().mode).toBe('novice');
  });

  it('模式：URL 非法值忽略，退回 localStorage', () => {
    window.localStorage.setItem(MODE_STORAGE_KEY, 'expert');
    expect(createMapStore('?v=1&mode=boss').getState().mode).toBe('expert');
  });
});

describe('setCity / setCamera', () => {
  it('切換城市時視角重設為該城市預設', () => {
    const store = createMapStore('');
    store.getState().setCity('kaohsiung');
    const s = store.getState();
    expect(s.cityId).toBe('kaohsiung');
    expect(s.camera).toEqual({ lng: 120.35, lat: 22.95, zoom: 10.5 });
  });

  it('未知城市忽略', () => {
    const store = createMapStore('');
    store.getState().setCity('nowhere');
    expect(store.getState().cityId).toBe('taipei');
  });

  it('setCamera 忽略非法值、相同值不產生新狀態', () => {
    const store = createMapStore('');
    const before = store.getState();
    store.getState().setCamera({ lng: Number.NaN, lat: 25, zoom: 12 });
    expect(store.getState()).toBe(before);
    store.getState().setCamera({ lng: 121.545, lat: 25.042, zoom: 12.5 });
    expect(store.getState()).toBe(before);
  });
});

describe('setMode / applyUrlState 模式', () => {
  it('setMode 切換模式並寫入 localStorage，相同值不產生新狀態', () => {
    const store = createMapStore('');
    expect(store.getState().mode).toBe('novice');
    store.getState().setMode('expert');
    expect(store.getState().mode).toBe('expert');
    expect(window.localStorage.getItem(MODE_STORAGE_KEY)).toBe('expert');
    const before = store.getState();
    store.getState().setMode('expert');
    expect(store.getState()).toBe(before);
    store.getState().setMode('novice');
    expect(store.getState().mode).toBe('novice');
    expect(window.localStorage.getItem(MODE_STORAGE_KEY)).toBe('novice');
  });

  it('applyUrlState 套用 URL 的模式', () => {
    const store = createMapStore('');
    store.getState().setMode('expert');
    store.getState().applyUrlState({ mode: 'novice' });
    expect(store.getState().mode).toBe('novice');
  });

  it('applyUrlState 無 resetMissing 時缺席的模式不變', () => {
    const store = createMapStore('');
    store.getState().setMode('expert');
    store.getState().applyUrlState({});
    expect(store.getState().mode).toBe('expert');
  });

  it('applyUrlState resetMissing 時缺席的模式重設為新手（預設值）', () => {
    const store = createMapStore('');
    store.getState().setMode('expert');
    store.getState().applyUrlState({}, { resetMissing: true });
    expect(store.getState().mode).toBe('novice');
  });
});

describe('applyManifestLayerDefaults', () => {
  const layers = [
    fakeLayer({ id: 'district-boundary' }),
    fakeLayer({ id: 'district-price' }),
    fakeLayer({ id: 'price-points' }),
    fakeLayer({ id: 'flood-potential', scenarios: [{ id: 's200', label: '200mm', unit: 'mm', dataUrl: '/x' }, { id: 's500', label: '500mm', unit: 'mm', dataUrl: '/y' }] }),
    fakeLayer({ id: 'poi-schools' }),
  ];

  it('無 URL 圖層時重算預設（現行行為）：只開三個預設圖層', () => {
    const store = createMapStore('');
    store.getState().toggleLayer('flood-potential');
    expect(store.getState().enabledLayerIds.has('flood-potential')).toBe(true);
    store.getState().applyManifestLayerDefaults(layers);
    expect([...store.getState().enabledLayerIds].sort()).toEqual(['district-boundary', 'district-price', 'price-points']);
    expect(store.getState().defaultOpacities['district-price']).toBe(0.35);
    expect(store.getState().defaultScenarios['flood-potential']).toBe('s200');
  });

  it('有 URL 圖層時與可用圖層取交集（分享設定不被 manifest 預設覆蓋）', () => {
    const store = createMapStore('?v=1&layers=district-boundary,flood-potential,poi-unknown');
    store.getState().applyManifestLayerDefaults(layers);
    expect([...store.getState().enabledLayerIds].sort()).toEqual(['district-boundary', 'flood-potential']);
  });

  it('情境現值只保留 manifest 確實提供的 id，其餘退回預設', () => {
    const store = createMapStore('?v=1&sc=flood-potential:s999');
    store.getState().applyManifestLayerDefaults(layers);
    expect(store.getState().selectedScenarios['flood-potential']).toBe('s200');
    store.getState().setScenario('flood-potential', 's500');
    store.getState().applyManifestLayerDefaults(layers);
    expect(store.getState().selectedScenarios['flood-potential']).toBe('s500');
  });

  it('透明度現值優先於 manifest 預設', () => {
    const store = createMapStore('?v=1&op=flood-potential:0.5');
    store.getState().applyManifestLayerDefaults(layers);
    expect(store.getState().opacities['flood-potential']).toBe(0.5);
    expect(store.getState().opacities['district-price']).toBe(0.35);
  });
});

describe('applyUrlState（popstate）', () => {
  it('缺席欄位重設為預設，城市與視角變化遞增 restoreSeq', () => {
    const store = createMapStore('?v=1&city=taichung&layers=district-boundary,flood-potential&fill=1');
    store.getState().applyManifestLayerDefaults([
      fakeLayer({ id: 'district-boundary' }),
      fakeLayer({ id: 'district-price' }),
      fakeLayer({ id: 'price-points' }),
      fakeLayer({ id: 'flood-potential' }),
    ]);
    const beforeSeq = store.getState().restoreSeq;
    // 模擬返回到另一城市的歷史紀錄：圖層與 fill 重設，城市改為台南。
    store.getState().applyUrlState({ cityId: 'tainan' }, { resetMissing: true });
    const s = store.getState();
    expect([...s.enabledLayerIds].sort()).toEqual(['district-boundary', 'district-price', 'price-points']);
    expect(s.cityId).toBe('tainan');
    expect(s.showPriceFill).toBe(false);
    expect(s.restoreSeq).toBeGreaterThan(beforeSeq);
  });

  it('resetMissing 為 false 時缺席欄位沿用現值', () => {
    const store = createMapStore('');
    store.getState().setShowPriceFill(true);
    store.getState().applyUrlState({ cityId: 'tainan' });
    expect(store.getState().showPriceFill).toBe(true);
    expect(store.getState().cityId).toBe('tainan');
  });
});

describe('篩選 setter 寫回 localStorage', () => {
  it('setSearchFilter 同步寫入 storage（含房屋類型），且不再寫舊的 priceFilter 鍵', () => {
    const store = createMapStore('');
    store.getState().setSearchFilter({ ...store.getState().searchFilter, unitMin: 55, unitMax: 90, categories: ['highrise'] });
    const raw = window.localStorage.getItem(SEARCH_FILTER_STORAGE_KEY);
    expect(JSON.parse(raw!)).toMatchObject({ unitMin: 55, unitMax: 90, categories: ['highrise'] });
    expect(window.localStorage.getItem(PRICE_FILTER_STORAGE_KEY)).toBeNull();
  });

  it('setOpacity 拒絕越界值', () => {
    const store = createMapStore('');
    store.getState().setOpacity('flood-potential', 1.5);
    expect(store.getState().opacities['flood-potential']).toBeUndefined();
  });
});

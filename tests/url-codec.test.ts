// @vitest-environment jsdom

import { describe, expect, it } from 'vitest';
import { decodeUrlSearch, encodeUrlState } from '../src/store/urlCodec';
import type { UrlShareState } from '../src/store/urlCodec';
import { createDefaultNimbyDisplayFilter } from '../src/nimbyDisplayFilter';
import { createDefaultSearchFilter } from '../src/searchFilter';

function defaultState(): UrlShareState {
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
    searchFilter: createDefaultSearchFilter(),
    includeTempleNimby: false,
    showNationalScore: false,
  };
}

const EMPTY_DEFAULTS = { defaultOpacities: {}, defaultScenarios: {} };

describe('比較地點網址', () => {
  it('六位小數往返，省略標籤、來源與分數', () => {
    const state = defaultState();
    state.comparisonPlaces = {
      A: { lng: 121.54512, lat: 25.04203, label: '地點名稱', source: 'locate' },
      B: { lng: 121.55209, lat: 25.04198, source: 'building' },
    };
    const query = encodeUrlState(state, EMPTY_DEFAULTS);
    expect(query).toBe('v=1&cmpA=121.545120,25.042030&cmpB=121.552090,25.041980');
    expect(decodeUrlSearch(query).comparisonPlaces).toEqual({
      A: { lng: 121.54512, lat: 25.04203 }, B: { lng: 121.55209, lat: 25.04198 },
    });
  });

  it('舊的四位小數分享連結仍可解開', () => {
    expect(decodeUrlSearch('?v=1&cmpA=121.5451,25.0420').comparisonPlaces?.A).toEqual({ lng: 121.5451, lat: 25.042 });
  });

  it.each(['121.54,', '121.54,25.04,2', '180.01,90', '121.54,1e2', '120.67,24.15'])('略過不合法座標 %s 並保留同縣市的另一點', (invalid) => {
    const params = new URLSearchParams({ v: '1', cmpA: invalid, cmpB: '121.5460,25.0400' });
    expect(decodeUrlSearch(params.toString())).toMatchObject({
      invalidComparison: true, comparisonPlaces: { A: null, B: { lng: 121.546, lat: 25.04 } },
    });
  });

  it('依網址的城市驗證，並略過相同精度的重複點', () => {
    expect(decodeUrlSearch('?city=taichung&cmpA=120.67,24.15&cmpB=120.67001,24.15001')).toMatchObject({
      invalidComparison: true, comparisonPlaces: { A: { lng: 120.67, lat: 24.15 }, B: null },
    });
  });
});

describe('encodeUrlState', () => {
  it('全部預設時編碼為空字串（裸路徑）', () => {
    expect(encodeUrlState(defaultState(), EMPTY_DEFAULTS)).toBe('');
  });

  it('城市與視角：非預設城市寫入 city，非預設視角寫入 c', () => {
    const state = defaultState();
    state.cityId = 'taichung';
    state.camera = { lng: 120.72, lat: 24.16, zoom: 11 };
    const encoded = encodeUrlState(state, EMPTY_DEFAULTS);
    expect(encoded).toContain('city=taichung');
    // 台中預設視角即為該座標，c 應省略。
    expect(encoded).not.toContain('c=');
  });

  it('視角偏離城市預設時寫入 c（四捨五入到 4／4／1 位）', () => {
    const state = defaultState();
    state.camera = { lng: 121.54555, lat: 25.04244, zoom: 12.54 };
    expect(encodeUrlState(state, EMPTY_DEFAULTS)).toContain('c=121.5456,25.0424,12.5');
  });

  it('圖層集合與預設不同時寫入 layers（排序後）', () => {
    const state = defaultState();
    state.enabledLayerIds = new Set(['price-points', 'flood-potential', 'district-price']);
    expect(encodeUrlState(state, EMPTY_DEFAULTS)).toContain(
      'layers=district-price,flood-potential,price-points',
    );
  });

  it('透明度與情境只寫入與 manifest 預設不同的項目', () => {
    const state = defaultState();
    state.opacities = { 'district-price': 0.35, 'flood-potential': 0.5 };
    state.selectedScenarios = { 'flood-potential': 's500' };
    const encoded = encodeUrlState(state, {
      defaultOpacities: { 'district-price': 0.35, 'flood-potential': 0.72 },
      defaultScenarios: { 'flood-potential': 's200' },
    });
    expect(encoded).toContain('op=flood-potential:0.5');
    expect(encoded).not.toContain('district-price');
    expect(encoded).toContain('sc=flood-potential:s500');
  });

  it('嫌惡顯示：預設（只看計分項目）不編碼；全部顯示編為空值 nimby=，解碼還原', () => {
    const state = defaultState();
    expect(encodeUrlState(state, EMPTY_DEFAULTS)).not.toContain('nimby');

    state.nimbyDisplayFilter = { hidden: [] };
    const encoded = encodeUrlState(state, EMPTY_DEFAULTS);
    expect(encoded).toContain('nimby=');
    expect(decodeUrlSearch(`?${encoded}`).nimbyDisplayFilter).toEqual({ hidden: [] });
  });

  it('模式：專家寫入 mode=expert，新手（預設）不編碼', () => {
    const state = defaultState();
    expect(encodeUrlState(state, EMPTY_DEFAULTS)).not.toContain('mode=');
    state.mode = 'expert';
    expect(encodeUrlState(state, EMPTY_DEFAULTS)).toContain('mode=expert');
  });

  it('價格與搜尋篩選、嫌惡顯示、寺廟開關完整編碼', () => {
    const state = defaultState();
    state.searchFilter = {
      ...createDefaultSearchFilter(), totalMin: 1000, totalMax: 3000, categories: ['highrise', 'apartment'], minScore: 70, post921Only: true,
    };
    state.nimbyDisplayFilter = { hidden: ['變電所', '機場'] };
    state.includeTempleNimby = true;
    state.showNationalScore = true;
    const encoded = encodeUrlState(state, EMPTY_DEFAULTS);
    expect(encoded).toContain('sfTotalMin=1000');
    expect(encoded).toContain('sfTotalMax=3000');
    expect(encoded).toContain('sfCats=highrise,apartment');
    expect(encoded).not.toMatch(/(^|&)pf/); // 新連結只寫 sf*，pf* 僅供舊連結解碼
    expect(encoded).toContain('sfScore=70');
    expect(encoded).toContain('sf921=1');
    expect(encoded).toContain('nimby=');
    expect(encoded).toContain('temple=1');
    expect(encoded).toContain('national=1');
    expect(decodeUrlSearch(`?${encoded}`).showNationalScore).toBe(true);
    expect(decodeUrlSearch('?v=1&national=0').showNationalScore).toBe(false);
  });
});

describe('decodeUrlSearch', () => {
  it('幾房寫進 sfRooms，預設不寫，不合法值丟棄', () => {
    const state = defaultState();
    expect(encodeUrlState(state, EMPTY_DEFAULTS)).not.toContain('sfRooms');
    state.searchFilter = { ...state.searchFilter, rooms: [2, 4] };
    const encoded = encodeUrlState(state, EMPTY_DEFAULTS);
    expect(new URLSearchParams(encoded).get('sfRooms')).toBe('2,4');
    expect(decodeUrlSearch(encoded).searchFilter).toEqual(state.searchFilter);
    expect(decodeUrlSearch('?sfRooms=0,9,x,3').searchFilter?.rooms).toEqual([3]);
  });

  it('屋齡、完成時間與手填狀態可分享，只有 sf921 的舊網址仍可還原', () => {
    const state = defaultState();
    state.searchFilter = { ...state.searchFilter, ageMin: 0, ageMax: 60, post921Only: true, newSeismic: true };
    const encoded = encodeUrlState(state, EMPTY_DEFAULTS);
    expect(new URLSearchParams(encoded).get('sfAgeMin')).toBe('0');
    expect(new URLSearchParams(encoded).get('sfAgeMax')).toBe('60');
    expect(new URLSearchParams(encoded).get('sfSeis')).toBe('1');
    expect(decodeUrlSearch(encoded).searchFilter).toEqual(state.searchFilter);

    state.searchFilter = { ...state.searchFilter, ageMin: null, ageMax: 5, ageRangeCustom: true };
    expect(decodeUrlSearch(encodeUrlState(state, EMPTY_DEFAULTS)).searchFilter).toEqual(state.searchFilter);
    expect(decodeUrlSearch('?sf921=1').searchFilter).toEqual({ ...createDefaultSearchFilter(), post921Only: true });
    expect(decodeUrlSearch('?sf921=1&sfAgeMin=2.5&sfAgeMax=61&sfSeis=2').searchFilter)
      .toEqual({ ...createDefaultSearchFilter(), post921Only: true });
    expect(decodeUrlSearch('?sfAgeMin=20&sfAgeMax=5&sfSeis=1').searchFilter)
      .toEqual({ ...createDefaultSearchFilter(), newSeismic: true });
  });

  it('空字串與未知版本回傳空物件', () => {
    expect(decodeUrlSearch('')).toEqual({});
    expect(decodeUrlSearch('?v=99&city=taichung')).toEqual({});
  });

  it('完整網址 round-trip 還原', () => {
    const state = defaultState();
    state.cityId = 'kaohsiung';
    state.camera = { lng: 120.35, lat: 22.95, zoom: 10.5 };
    state.enabledLayerIds = new Set(['district-boundary', 'flood-potential']);
    state.showPriceFill = true;
    state.searchFilter = {
      ...createDefaultSearchFilter(), unitMin: 55, unitMax: 90, categories: ['highrise'], minScore: 70, hasManagementOnly: true,
    };
    state.nimbyDisplayFilter = { hidden: ['寺廟／宮廟'] };
    const encoded = encodeUrlState(state, EMPTY_DEFAULTS);
    const decoded = decodeUrlSearch(`?${encoded}`);
    expect(decoded.cityId).toBe('kaohsiung');
    // 高雄預設視角即為該座標，c 省略，decode 無 camera。
    expect(decoded.camera).toBeUndefined();
    expect(decoded.enabledLayerIds).toEqual(['district-boundary', 'flood-potential']);
    expect(decoded.showPriceFill).toBe(true);
    expect(decoded.searchFilter).toEqual(state.searchFilter);
    expect(decoded.searchFilter?.minScore).toBe(70);
    expect(decoded.searchFilter?.hasManagementOnly).toBe(true);
    expect(decoded.nimbyDisplayFilter).toEqual({ hidden: ['寺廟／宮廟'] });
  });

  it('視角 round-trip：偏離預設的視角編解碼一致', () => {
    const state = defaultState();
    state.camera = { lng: 121.6, lat: 25.05, zoom: 14 };
    const decoded = decodeUrlSearch(`?${encodeUrlState(state, EMPTY_DEFAULTS)}`);
    expect(decoded.camera).toEqual({ lng: 121.6, lat: 25.05, zoom: 14 });
  });

  it('模式 round-trip：專家編解碼一致，新手不編碼', () => {
    const state = defaultState();
    state.mode = 'expert';
    const decoded = decodeUrlSearch(`?${encodeUrlState(state, EMPTY_DEFAULTS)}`);
    expect(decoded.mode).toBe('expert');
    expect(decodeUrlSearch(`?${encodeUrlState(defaultState(), EMPTY_DEFAULTS)}`).mode).toBeUndefined();
  });

  it('未知模式值一律丟棄', () => {
    expect(decodeUrlSearch('?v=1&mode=boss').mode).toBeUndefined();
    expect(decodeUrlSearch('?v=1&mode=').mode).toBeUndefined();
    expect(decodeUrlSearch('?v=1&mode=expert').mode).toBe('expert');
    expect(decodeUrlSearch('?v=1&mode=novice').mode).toBe('novice');
  });

  it('未知城市、越界數字、未知類別一律丟棄', () => {
    const decoded = decodeUrlSearch('?v=1&city=nowhere&c=999,999,99&pfCats=highrise,unknown-cat');
    expect(decoded.cityId).toBeUndefined();
    expect(decoded.camera).toBeUndefined();
    // pfCats 含未知類別時只保留已知者。
    expect(decoded.searchFilter?.categories).toEqual(['highrise']);
    expect(decoded.searchFilter?.totalMin).toBeNull();
    // 數字非法時整組 pf 丟棄。
    expect(decodeUrlSearch('?v=1&pfMin=-5').searchFilter).toBeUndefined();
    // 新參數 sfCats 同樣只保留已知類別；全是未知值時視為不限。
    expect(decodeUrlSearch('?v=1&sfCats=highrise,unknown-cat').searchFilter?.categories).toEqual(['highrise']);
    expect(decodeUrlSearch('?v=1&sfCats=nope').searchFilter?.categories).toHaveLength(5);
  });

  it('範圍不合法的篩選整組丟棄', () => {
    const decoded = decodeUrlSearch('?v=1&pfMin=3000&pfMax=1000&sfScore=150');
    expect(decoded.searchFilter).toBeUndefined();
  });

  describe('舊分享連結 pf*（金額與房屋類型已併入 searchFilter）', () => {
    it('總價範圍與類型轉成 sfTotal*／categories', () => {
      const sf = decodeUrlSearch('?v=1&pfMin=2000&pfMax=3000&pfCats=highrise,apartment').searchFilter;
      expect(sf).toEqual({ ...createDefaultSearchFilter(), totalMin: 2000, totalMax: 3000, categories: ['highrise', 'apartment'] });
    });

    it('pfBasis=unit 轉成單價上下限', () => {
      const sf = decodeUrlSearch('?v=1&pfBasis=unit&pfMin=55&pfMax=90').searchFilter;
      expect(sf).toEqual({ ...createDefaultSearchFilter(), unitMin: 55, unitMax: 90 });
    });

    it('pf* 與 sf* 同基準時取交集（與合併前兩者同時生效的結果相同）', () => {
      const sf = decodeUrlSearch('?v=1&pfMin=2000&pfMax=3000&sfTotalMin=2500&sfTotalMax=4000&sfScore=60').searchFilter;
      expect(sf).toMatchObject({ totalMin: 2500, totalMax: 3000, minScore: 60 });
    });

    it('交集後最小值大於最大值：捨棄舊金額範圍，其餘條件保留', () => {
      const sf = decodeUrlSearch('?v=1&pfMin=2000&pfMax=2200&sfTotalMin=3000&sfTotalMax=4000&pfCats=highrise').searchFilter;
      expect(sf).toMatchObject({ totalMin: 3000, totalMax: 4000, categories: ['highrise'] });
    });

    it('sfCats 優先於 pfCats；pf* 非法整組丟棄但 sf* 照常', () => {
      expect(decodeUrlSearch('?v=1&pfCats=highrise&sfCats=apartment').searchFilter?.categories).toEqual(['apartment']);
      const sf = decodeUrlSearch('?v=1&pfMin=abc&sfScore=70').searchFilter;
      expect(sf).toEqual({ ...createDefaultSearchFilter(), minScore: 70 });
    });

    it('舊網址解碼後重新編碼只輸出 sf*，再解碼結果一致', () => {
      const decoded = decodeUrlSearch('?v=1&pfMin=2000&pfMax=3000&pfCats=highrise').searchFilter!;
      const state = defaultState();
      state.searchFilter = decoded;
      const encoded = encodeUrlState(state, EMPTY_DEFAULTS);
      expect(encoded).not.toMatch(/(^|&)pf/);
      expect(decodeUrlSearch('?' + encoded).searchFilter).toEqual(decoded);
    });
  });

  it('透明度越界值丟棄、合法值保留', () => {
    const decoded = decodeUrlSearch('?v=1&op=flood-potential:1.5,district-price:0.35');
    expect(decoded.opacities).toEqual({ 'district-price': 0.35 });
  });
});

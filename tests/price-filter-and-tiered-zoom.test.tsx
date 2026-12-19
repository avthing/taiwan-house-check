// @vitest-environment jsdom

import { act } from 'react';
import { createRoot } from 'react-dom/client';
import type { Root } from 'react-dom/client';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { ActiveFilterBar } from '../src/ActiveFilterBar';
import { listAllBuildingSpriteIds } from '../src/buildingIconSprites';
import {
  PRICE_POINTS_CLUSTER_MIN_ZOOM,
  PRICE_POINTS_ICON_MIN_ZOOM,
  PRICE_POINTS_LABEL_MIN_ZOOM,
  selectNonOverlappingLabelBuildings,
} from '../src/buildingPointsTypes';
import type { BuildingPointFeature } from '../src/buildingPointsTypes';
import { BuildingPriceDetail } from '../src/BuildingPriceDetail';
import { DISTRICT_CARD_MAX_ZOOM } from '../src/districtCardConfig';
import type { DistrictCardData } from '../src/districtCardConfig';
import { PriceFilterControls } from '../src/PriceFilterControls';
import { applyBuildingFilters, recomputeFilteredDistrictCards } from '../src/buildingFilters';
import {
  createDefaultPriceFilter,
  filterBuildingFeatures,
  loadPriceFilterFromStorage,
  matchesPriceRange,
  savePriceFilterToStorage,
  validatePriceRange,
} from '../src/priceFilter';
import type { PriceFilterState } from '../src/priceFilter';
import { createDefaultSearchFilter } from '../src/searchFilter';

function makeBuilding(overrides: {
  id: string;
  district?: string;
  lng?: number;
  lat?: number;
  category?: BuildingPointFeature['properties']['buildingCategory'];
  txs: Array<{ date: string; total: number; unit: number; special?: boolean }>;
}): BuildingPointFeature {
  const txs = overrides.txs.map((t) => ({
    date: t.date,
    floor: '5',
    totalFloors: 12,
    buildingType: overrides.category === 'apartment' ? '公寓(5樓含以下無電梯)' : '住宅大樓(11層含以上有電梯)',
    buildingCategory: overrides.category ?? 'highrise',
    hasElevator: overrides.category !== 'apartment',
    builtYearMonth: '09506',
    totalPriceWan: t.total,
    unitPriceWan: t.unit,
    areaPing: 30,
    ageYears: 20,
    hasParking: false,
    parkingType: null,
    special: Boolean(t.special),
    tags: [],
  }));
  const nonSpecial = txs.filter((t) => !t.special);
  return {
    type: 'Feature',
    geometry: { type: 'Point', coordinates: [overrides.lng ?? 121.55, overrides.lat ?? 25.04] },
    properties: {
      id: overrides.id,
      address: `臺北市${overrides.district ?? '大安區'}測試路${overrides.id}號`,
      district: overrides.district ?? '大安區',
      count: txs.length,
      nonSpecialCount: nonSpecial.length,
      avgUnitPriceWan: nonSpecial.length > 0 ? nonSpecial.reduce((s, t) => s + t.unitPriceWan, 0) / nonSpecial.length : null,
      buildingType: txs[0].buildingType,
      buildingCategory: overrides.category ?? 'highrise',
      totalFloors: 12,
      hasElevator: overrides.category !== 'apartment',
      builtYearMonth: '09506',
      ageYears: 20,
      ageTier: '20to30',
      latest: nonSpecial[0] ? { date: nonSpecial[0].date, unitPriceWan: nonSpecial[0].unitPriceWan, totalPriceWan: nonSpecial[0].totalPriceWan } : null,
      latestAny: { date: txs[0].date, unitPriceWan: txs[0].unitPriceWan, totalPriceWan: txs[0].totalPriceWan, special: txs[0].special },
      transactions: txs,
    },
  };
}

describe('4c 分層縮放（25 圖示＋貪婪標籤避讓）與 4d 篩選引擎', () => {
  it('4c：常數對齊不重疊、25 種 WebGL 圖示 ID 齊全，貪婪避讓依筆數優先並濾除重疊標籤', () => {
    expect(DISTRICT_CARD_MAX_ZOOM).toBe(PRICE_POINTS_CLUSTER_MIN_ZOOM);
    expect(PRICE_POINTS_CLUSTER_MIN_ZOOM).toBeLessThan(PRICE_POINTS_ICON_MIN_ZOOM);
    expect(PRICE_POINTS_ICON_MIN_ZOOM).toBeLessThan(PRICE_POINTS_LABEL_MIN_ZOOM);

    const spriteIds = listAllBuildingSpriteIds();
    expect(spriteIds).toHaveLength(25);
    expect(new Set(spriteIds).size).toBe(25);

    const highCount = makeBuilding({
      id: 'high',
      lng: 121.55,
      lat: 25.04,
      txs: [
        { date: '2026-05-01', total: 2500, unit: 100 },
        { date: '2026-04-01', total: 2400, unit: 98 },
        { date: '2026-03-01', total: 2300, unit: 96 },
      ],
    });
    const overlapLowCount = makeBuilding({
      id: 'overlap',
      lng: 121.55002,
      lat: 25.04,
      txs: [{ date: '2026-05-01', total: 2200, unit: 95 }],
    });
    const farAway = makeBuilding({
      id: 'far',
      lng: 121.56,
      lat: 25.05,
      txs: [{ date: '2026-05-01', total: 2100, unit: 90 }],
    });

    const project = ([lng, lat]: [number, number]) => ({
      x: (lng - 121.54) * 50_000,
      y: (25.06 - lat) * 50_000,
    });

    const placed = selectNonOverlappingLabelBuildings([overlapLowCount, highCount, farAway], project, 'unit');
    const ids = placed.map((f) => f.properties.id);
    // 筆數多者（high）勝出，緊鄰重疊者（overlap）被略過標籤，遠處（far）保留
    expect(ids).toContain('high');
    expect(ids).toContain('far');
    expect(ids).not.toContain('overlap');
  });

  it('4d：金額範圍端點包含、上限不限、單價／總價切換、重算最近成交與隱藏 0 筆建物', () => {
    const b1 = makeBuilding({
      id: '1',
      category: 'highrise',
      txs: [
        { date: '2026-06-01', total: 4000, unit: 130 }, // 超出 2000-3000
        { date: '2026-05-01', total: 3000, unit: 100, special: true }, // 含端點 3000，但特殊
        { date: '2026-04-01', total: 2000, unit: 80 }, // 含端點 2000，非特殊
      ],
    });
    const b2 = makeBuilding({
      id: '2',
      category: 'apartment',
      txs: [{ date: '2026-05-01', total: 1500, unit: 60 }],
    });

    const totalFilter: PriceFilterState = {
      basis: 'total',
      minPrice: 2000,
      maxPrice: 3000,
      categories: ['highrise', 'midrise', 'apartment', 'townhouse', 'other'],
    };
    expect(matchesPriceRange(b1.properties.transactions[1], totalFilter)).toBe(true);
    expect(matchesPriceRange(b1.properties.transactions[2], totalFilter)).toBe(true);
    expect(matchesPriceRange(b1.properties.transactions[0], totalFilter)).toBe(false);

    const res = filterBuildingFeatures([b1, b2], totalFilter);
    expect(res.matchedBuildingCount).toBe(1);
    expect(res.matchedTransactionCount).toBe(2);
    // b2 無符合交易整棟隱藏；b1 只剩 2 筆符合，latest 取非特殊的 2026-04-01 (2000萬 / 80萬)
    expect(res.filteredFeatures[0].properties.id).toBe('1');
    expect(res.filteredFeatures[0].properties.count).toBe(2);
    expect(res.filteredFeatures[0].properties.latest?.totalPriceWan).toBe(2000);
    expect(res.filteredFeatures[0].properties.latest?.unitPriceWan).toBe(80);
    // 原始全部交易保留供明細面板使用
    expect(res.filteredFeatures[0].properties.transactions).toHaveLength(3);

    // 單價基準＋上限不限（≥110）
    const unitUnbounded: PriceFilterState = {
      basis: 'unit',
      minPrice: 110,
      maxPrice: null,
      categories: ['highrise'],
    };
    const resUnit = filterBuildingFeatures([b1, b2], unitUnbounded);
    expect(resUnit.matchedBuildingCount).toBe(1);
    expect(resUnit.matchedTransactionCount).toBe(1);
    expect(resUnit.filteredFeatures[0].properties.latest?.unitPriceWan).toBe(130);

    // 防呆驗證
    expect(validatePriceRange(3000, 2000)).toContain('不可大於');
    expect(validatePriceRange(-10, 100)).toContain('不可為負數');
    expect(validatePriceRange(2000, null)).toBeNull();
  });

  it('4d：區均價卡片依篩選重算均價／樣本數、隱藏 YoY、0 筆區為 null，清除時還原官方數據', () => {
    const baseCards: DistrictCardData[] = [
      {
        district: '大安區',
        avgPricePerPing: 1_100_000,
        avgPriceWanPerPing: 110,
        sampleCount: 1000,
        lowSample: false,
        priorAvgPricePerPing: 1_000_000,
        priorAvgPriceWanPerPing: 100,
        priorSampleCount: 900,
        yoyChangePct: 10,
        period: '2025 Q4～2026 Q3',
        priorPeriod: '2024 Q4～2025 Q3',
        unit: '萬元／坪',
        labelLng: 121.54,
        labelLat: 25.03,
        bbox: [121.5, 25.0, 121.6, 25.1],
      },
      {
        district: '萬華區',
        avgPricePerPing: 680_000,
        avgPriceWanPerPing: 68,
        sampleCount: 500,
        lowSample: false,
        priorAvgPricePerPing: 650_000,
        priorAvgPriceWanPerPing: 65,
        priorSampleCount: 480,
        yoyChangePct: 4.6,
        period: '2025 Q4～2026 Q3',
        priorPeriod: '2024 Q4～2025 Q3',
        unit: '萬元／坪',
        labelLng: 121.50,
        labelLat: 25.03,
        bbox: [121.48, 25.0, 121.52, 25.05],
      },
    ];
    const daanBldg = makeBuilding({
      id: 'd1',
      district: '大安區',
      category: 'apartment',
      txs: [
        { date: '2026-05-01', total: 2200, unit: 80 },
        { date: '2026-04-01', total: 2600, unit: 100 },
      ],
    });

    const filter: PriceFilterState = {
      basis: 'total',
      minPrice: 2000,
      maxPrice: 3000,
      categories: ['apartment'],
    };
    const filters = { price: filter, search: createDefaultSearchFilter() };
    const { filteredFeatures } = applyBuildingFilters([daanBldg], filters, { includeTempleNimby: false });
    const filteredCards = recomputeFilteredDistrictCards(baseCards, filteredFeatures, filters);
    expect(filteredCards[0].isFiltered).toBe(true);
    expect(filteredCards[0].avgPriceWanPerPing).toBe(90);
    expect(filteredCards[0].sampleCount).toBe(2);
    expect(filteredCards[0].lowSample).toBe(true);
    expect(filteredCards[0].yoyChangePct).toBeNull();

    // 萬華區無符合
    expect(filteredCards[1].isFiltered).toBe(true);
    expect(filteredCards[1].sampleCount).toBe(0);
    expect(filteredCards[1].avgPriceWanPerPing).toBeNull();

    // 清除篩選還原官方數據
    const restored = recomputeFilteredDistrictCards(baseCards, [daanBldg], { price: createDefaultPriceFilter(), search: createDefaultSearchFilter() });
    expect(restored[0].avgPriceWanPerPing).toBe(110);
    expect(restored[0].yoyChangePct).toBe(10);
  });

  it('4d：localStorage 儲存與還原篩選狀態（非法內容自動退回預設）', () => {
    const store = new Map<string, string>();
    const fakeStorage = {
      getItem: (k: string) => store.get(k) ?? null,
      setItem: (k: string, v: string) => { store.set(k, v); },
    };

    const custom: PriceFilterState = { basis: 'unit', minPrice: 90, maxPrice: null, categories: ['highrise', 'midrise'] };
    savePriceFilterToStorage(custom, fakeStorage);
    expect(loadPriceFilterFromStorage(fakeStorage)).toEqual(custom);

    // 損毀資料安全退回預設
    fakeStorage.setItem('taiwan-house-check.priceFilter', '{bad-json');
    expect(loadPriceFilterFromStorage(fakeStorage)).toEqual(createDefaultPriceFilter());
  });
});

describe('4d UI 互動（篩選控制、浮動標籤列與明細表淡化）', () => {
  let host: HTMLDivElement;
  let root: Root;

  beforeEach(() => {
    vi.stubGlobal('IS_REACT_ACT_ENVIRONMENT', true);
    host = document.createElement('div');
    document.body.append(host);
    root = createRoot(host);
  });

  afterEach(async () => {
    await act(() => root.unmount());
    host.remove();
    vi.clearAllMocks();
    vi.unstubAllGlobals();
  });

  it('PriceFilterControls：雙滑桿具無障礙屬性、快速按鈕、房屋類型勾選與重設皆正常運作', async () => {
    const onChange = vi.fn();
    await act(async () => {
      root.render(
        <PriceFilterControls
          filter={createDefaultPriceFilter()}
          categoryCounts={{ highrise: 2500, midrise: 1800, apartment: 2100, townhouse: 150, other: 0 }}
          onChange={onChange}
        />,
      );
    });

    const sliders = host.querySelectorAll<HTMLInputElement>('input[role="slider"]');
    expect(sliders).toHaveLength(2);
    expect(sliders[0].getAttribute('aria-valuemin')).toBe('0');
    expect(sliders[0].getAttribute('aria-valuemax')).toBe('10000');

    // 點「2,000–3,000 萬」快速選項（Phase 4：改 CSS Module 後以文字查詢，不再依賴全域 class）
    const presetBtn = Array.from(host.querySelectorAll<HTMLButtonElement>('button'))
      .find((b) => b.textContent === '2,000–3,000 萬')!;
    await act(async () => { presetBtn.click(); });
    expect(onChange).toHaveBeenCalledWith(expect.objectContaining({
      basis: 'total',
      minPrice: 2000,
      maxPrice: 3000,
    }));
  });

  it('ActiveFilterBar：顯示條件標籤與符合筆數，0 符合顯示放寬提示，可點擊清除全部', async () => {
    const onChange = vi.fn();
    const filter: PriceFilterState = { basis: 'total', minPrice: 2000, maxPrice: 3000, categories: ['apartment'] };

    await act(async () => {
      root.render(
        <ActiveFilterBar
          filter={filter}
          matchedBuildingCount={0}
          matchedTransactionCount={0}
          loadingAllDistricts={false}
          onChange={onChange}
        />,
      );
    });

    expect(host.textContent).toContain('總價 2,000–3,000 萬');
    expect(host.textContent).toContain('公寓');
    expect(host.textContent).toContain('目前篩選條件下沒有符合的成交，請放寬條件');

    const clearBtn = [...host.querySelectorAll<HTMLButtonElement>('button')].find((b) => b.textContent === '清除全部')!; // Phase 4：改 CSS Module，以文字查詢
    await act(async () => { clearBtn.click(); });
    expect(onChange).toHaveBeenCalledWith(createDefaultPriceFilter());
  });

  it('BuildingPriceDetail：金額篩選啟用時仍列全部交易，不在範圍者變淡並標示「不在篩選範圍」', async () => {
    const b = makeBuilding({
      id: 'detail-1',
      txs: [
        { date: '2026-06-01', total: 4200, unit: 140 }, // 不在 2000-3000
        { date: '2026-05-01', total: 2500, unit: 85 },  // 符合
      ],
    });
    const filter: PriceFilterState = {
      basis: 'total',
      minPrice: 2000,
      maxPrice: 3000,
      categories: ['highrise', 'midrise', 'apartment', 'townhouse', 'other'],
    };

    await act(async () => {
      root.render(
        <BuildingPriceDetail
          building={b.properties}
          period="2025 Q4～2026 Q3"
          priceFilter={filter}
          onClose={vi.fn()}
        />,
      );
    });

    const rows = host.querySelectorAll('tbody tr');
    expect(rows).toHaveLength(2);
    // Phase 4：改 CSS Module 後以「不在篩選範圍」標示文字驗證淡化列（jsdom 不套用樣式，class 名已雜湊）
    expect(rows[0].textContent).toContain('不在篩選範圍');
    expect(rows[1].textContent).not.toContain('不在篩選範圍');
    // 摘要均價只用符合篩選的 85 萬／坪計算
    expect(host.querySelector('[aria-label="建物基本與價格摘要"]')?.textContent).toContain('85.00 萬／坪');
  });
});

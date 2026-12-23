// @vitest-environment jsdom

import { act } from 'react';
import { createRoot } from 'react-dom/client';
import type { Root } from 'react-dom/client';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { createBuildingMarkerElement, updateBuildingMarkerLabel } from '../src/BuildingMarker';
import { BuildingPriceDetail, communityName } from '../src/BuildingPriceDetail';
import { createDefaultSearchFilter } from '../src/searchFilter';
import {
  BUILDING_CATEGORY_LIST,
  BUILDING_PRICE_TIERS,
  BUILDING_UNIT_PRICE_CUTS,
  formatBuildingMarkerLabel,
  formatFloorWithTotal,
  selectVisibleBuildings,
} from '../src/buildingPointsTypes';
import type { BuildingPointFeature, BuildingPointProperties } from '../src/buildingPointsTypes';
import { LayerPanel } from '../src/LayerPanel';
import { LAYER_GROUP_COLLAPSED_STORAGE_KEY } from '../src/layerGroupCollapsed';
import type { LayerEntry } from '../src/layerTypes';

function sampleBuilding(): BuildingPointProperties {
  return {
    id: 'bldg-daan-01',
    address: '臺北市大安區忠孝東路四段216巷27弄1號',
    district: '大安區',
    count: 3,
    nonSpecialCount: 2,
    avgUnitPriceWan: 105.0,
    buildingType: '住宅大樓(11層含以上有電梯)',
    buildingCategory: 'highrise',
    totalFloors: 12,
    hasElevator: true,
    builtYearMonth: '09407',
    ageYears: 20.5,
    ageTier: '20to30',
    latest: {
      date: '2026-05-15',
      unitPriceWan: 110.0,
      totalPriceWan: 3300,
    },
    transactions: [
      {
        date: '2026-06-20',
        floor: '8',
        totalFloors: 12,
        buildingType: '住宅大樓(11層含以上有電梯)',
        buildingCategory: 'highrise',
        hasElevator: true,
        builtYearMonth: '09407',
        totalPriceWan: 1500,
        unitPriceWan: 50.0,
        areaPing: 30,
        ageYears: 20.5,
        hasParking: false,
        parkingType: null,
        special: true,
      },
      {
        date: '2026-05-15',
        floor: '5',
        totalFloors: 12,
        buildingType: '住宅大樓(11層含以上有電梯)',
        buildingCategory: 'highrise',
        hasElevator: true,
        builtYearMonth: '09407',
        totalPriceWan: 3300,
        unitPriceWan: 110.0,
        areaPing: 30,
        ageYears: 20.4,
        hasParking: true,
        parkingType: '坡道平面',
        special: false,
        tags: ['增建', '陽台外推'],
      },
      {
        date: '2026-02-10',
        floor: '3',
        totalFloors: 12,
        buildingType: '住宅大樓(11層含以上有電梯)',
        buildingCategory: 'highrise',
        hasElevator: true,
        builtYearMonth: '09407',
        totalPriceWan: 3000,
        unitPriceWan: 100.0,
        areaPing: 30,
        ageYears: 20.1,
        hasParking: false,
        parkingType: null,
        special: false,
      },
    ],
  };
}

describe('逐棟建物標記與成交明細（第四批 3.3）', () => {
  let host: HTMLDivElement;
  let root: Root;

  beforeEach(() => {
    vi.stubGlobal('IS_REACT_ACT_ENVIRONMENT', true);
    // 圖層群組預設為摺疊；本檔測試的是其他行為，先把群組全部展開。
    localStorage.setItem(
      LAYER_GROUP_COLLAPSED_STORAGE_KEY,
      JSON.stringify({ district: false, hazard: false, transit: false, living: false, nimby: false }),
    );
    host = document.createElement('div');
    document.body.append(host);
    root = createRoot(host);
  });

  afterEach(async () => {
    await act(() => root.unmount());
    host.remove();
    vi.clearAllMocks();
    vi.unstubAllGlobals();
    localStorage.removeItem(LAYER_GROUP_COLLAPSED_STORAGE_KEY);
  });

  it('TC-14 學區：列出校名與共同／自由／需確認／無資料、學年度與僅供參考', () => {
    const building = sampleBuilding();
    building.schools = {
      year: 115,
      elementary: [
        { name: '甲國小', kind: 'basic', needsConfirm: false },
        { name: '乙國小', kind: 'shared', needsConfirm: false },
        { name: '丙國小', kind: 'free', needsConfirm: true },
      ],
      junior: [],
    };
    act(() => root.render(<BuildingPriceDetail building={building} mode="novice" onClose={vi.fn()} />));
    const block = host.querySelector('[aria-label="學區"]')!;
    expect(block.querySelector('h3')?.textContent).toBe('學區（115 學年度）');
    expect([...block.querySelectorAll('dt')].map((dt) => dt.textContent)).toEqual(['國小學區', '國中學區']);
    const [elementary, junior] = block.querySelectorAll('dd');
    expect([...elementary.children].map((item) => item.textContent)).toEqual(['甲國小', '乙國小共同學區', '丙國小自由學區需確認']);
    expect(junior.textContent).toBe('無資料');
    expect(block.textContent).toContain('僅供參考，設籍不代表一定能入學');
  });

  it('TC-15 資料包沒有 schools 欄位時不顯示學區區塊', () => {
    act(() => root.render(<BuildingPriceDetail building={sampleBuilding()} onClose={vi.fn()} />));
    expect(host.querySelector('[aria-label="學區"]')).toBeNull();
    expect(host.textContent).not.toContain('學區');
  });

  it('社區名稱轉換：只去組織字尾，剩不到 2 個字就停（#73）', () => {
    for (const [from, to] of [
      ['雲天社區管理委員會', '雲天'],
      ['溫馨小築公寓大廈社區管理委員會', '溫馨小築'],
      ['萬鑫大廈住戶管理委員會', '萬鑫大廈'],
      ['梅竹山莊公寓大廈管理委員會', '梅竹山莊'],
      ['喜寶管委會', '喜寶'],
      ['清公寓大廈管理委員會', '清公寓大廈'],
      ['誠管理委員會', '誠管理委員會'],
    ]) expect(communityName(from)).toBe(to);
  });

  it('社區名稱：有欄位才顯示，去組織字尾並附說明與該市來源（#73）', () => {
    act(() => root.render(<BuildingPriceDetail building={sampleBuilding()} onClose={vi.fn()} />));
    expect(host.querySelector('[aria-label="社區名稱"]')).toBeNull();

    const building = { ...sampleBuilding(), address: '新北市板橋區民族路258號', committeeName: '新站御庭管理委員會' };
    act(() => root.render(<BuildingPriceDetail building={building} mode="novice" onClose={vi.fn()} />));
    const block = host.querySelector('[aria-label="社區名稱"]')!;
    expect(block.querySelector('h3')?.textContent).toBe('社區名稱');
    expect(block.querySelector('p')?.textContent).toBe('新站御庭');
    expect(block.textContent).not.toContain('管理委員會');
    expect(block.textContent).toContain('取自管委會報備名稱，可能與建案廣告名稱不同');
    expect(block.textContent).toContain('資料來源：新北市政府「公寓大廈管理組織報備清冊」');
  });

  it('權狀坪數只淡化不在範圍的交易列', () => {
    const building = sampleBuilding();
    building.transactions[0].areaPing = 40;
    const searchFilter = { ...createDefaultSearchFilter(), areaMax: 30 };
    act(() => root.render(<BuildingPriceDetail building={building} period="測試" onClose={vi.fn()} searchFilter={searchFilter} />));
    const rows = [...host.querySelectorAll('tbody tr')];
    expect(rows).toHaveLength(3);
    const faded = rows.filter((row) => row.textContent?.includes('不在篩選範圍'));
    expect(faded).toHaveLength(1);
    expect(faded[0].textContent).toContain('40.0 坪');
    expect(faded[0].className).toContain('isFilteredOut');
  });

  it.each(['novice', 'expert'] as const)('%s 模式在標題區提供另開分頁的街景連結與錨點提示', async (mode) => {
    await act(async () => {
      root.render(
        <BuildingPriceDetail
          building={sampleBuilding()}
          coordinates={[121.547782, 25.040668]}
          mode={mode}
          onClose={vi.fn()}
        />,
      );
    });

    const header = host.querySelector('header')!;
    const link = header.querySelector('a[aria-label*="Google 街景"]')!;
    expect(link.textContent).toBe('看街景 ↗');
    const shade = header.querySelector('a[aria-label*="ShadeMap"]')!;
    expect(shade.getAttribute('href')).toMatch(/^https:\/\/shademap\.app\/@25\.040668,121\.547782,17z,\d+t,0b,0p$/);
    expect(shade.getAttribute('rel')).toBe('noopener noreferrer');
    expect(link.getAttribute('href')).toBe('https://www.google.com/maps/@?api=1&map_action=pano&viewpoint=25.040668,121.547782');
    expect(link.getAttribute('target')).toBe('_blank');
    expect(link.getAttribute('rel')).toBe('noopener noreferrer');
    expect(link.getAttribute('aria-label')).toBe('看街景：在新分頁開啟 Google 街景（座標為建物錨點，畫面可能偏幾棟）');
    expect(header.textContent).toContain('座標為建物錨點，畫面可能偏幾棟。');
  });

  it('缺少座標時不顯示街景連結與提示', async () => {
    await act(async () => {
      root.render(<BuildingPriceDetail building={sampleBuilding()} onClose={vi.fn()} />);
    });
    expect(host.querySelector('header a[href*="google.com/maps"]')).toBeNull();
    expect(host.textContent).not.toContain('畫面可能偏幾棟');
  });

  it('BuildingPriceDetail：顯示完整明細表格、特殊交易標示、表尾非特殊均價，並支援 Esc 與關閉按鈕', async () => {
    const onClose = vi.fn();
    await act(async () => {
      root.render(
        <BuildingPriceDetail
          building={sampleBuilding()}
          period="2025 Q4～2026 Q3"
          onClose={onClose}
        />,
      );
    });

    const dialog = host.querySelector('[role="dialog"]')!;
    expect(dialog).toBeTruthy();
    expect(dialog.textContent).toContain('臺北市大安區忠孝東路四段216巷27弄1號');

    // 標題區先呈現建物摘要（近 4 季均價、最近成交、屋齡、完工年月、型態、總樓層、電梯）
    const summaryGrid = host.querySelector('[aria-label="建物基本與價格摘要"]')! // Phase 4：改 CSS Module，以 aria-label 查詢;
    expect(summaryGrid.textContent).toContain('105.00 萬／坪');
    expect(summaryGrid.textContent).toContain('110.0 萬／坪（3,300 萬）');
    expect(summaryGrid.textContent).toContain('20.5 年');
    expect(summaryGrid.textContent).toContain('民國 94 年 7 月');
    expect(summaryGrid.textContent).toContain('住宅大樓');
    expect(summaryGrid.textContent).toContain('12 層');
    expect(summaryGrid.textContent).toContain('有電梯');

    const rows = host.querySelectorAll('tbody tr');
    expect(rows).toHaveLength(3);
    // 依交易日由新到舊排序，第一列是 2026-06-20（特殊交易）
    expect(rows[0].textContent).toContain('2026-06-20');
    expect(rows[0].textContent).toContain('8／12 層');
    expect(rows[0].textContent).toContain('特殊交易，可能偏離市價');
    expect(rows[1].textContent).toContain('2026-05-15');
    expect(rows[1].textContent).toContain('5／12 層');
    expect(rows[1].textContent).toContain('坡道平面');
    expect([...rows[1].querySelectorAll('td')].at(-1)!.querySelector('span')!.childElementCount).toBe(2); // Phase 4：改 CSS Module，以交易性質欄的標籤數驗證
    expect(rows[1].textContent).toContain('增建');
    expect(rows[1].textContent).toContain('陽台外推');

    // 表尾統計與非特殊平均單價
    const footer = host.querySelector('footer')! // Phase 4：改 CSS Module，明細面板只有一個 footer;
    expect(footer.textContent).toContain('共 3 筆成交');
    expect(footer.textContent).toContain('非特殊交易 2 筆平均單價 105.00 萬／坪');

    // 按 Esc 關閉
    await act(async () => {
      window.dispatchEvent(new KeyboardEvent('keydown', { key: 'Escape' }));
    });
    expect(onClose).toHaveBeenCalledTimes(1);

    // 點關閉按鈕
    const closeBtn = host.querySelector<HTMLButtonElement>('button[aria-label="關閉成交明細"]')!;
    await act(async () => { closeBtn.click(); });
    expect(onClose).toHaveBeenCalledTimes(2);
  });

  it('BuildingPriceDetail：傳入 poiSummary 時顯示圈內設施清單（類別中文標題＋三段半徑累計數量）', async () => {
    const onClose = vi.fn();
    await act(async () => {
      root.render(
        <BuildingPriceDetail
          building={sampleBuilding()}
          period="2025 Q4～2026 Q3"
          poiSummary={[
            { layerId: 'poi-mrt-exits', title: '臺北捷運出入口', counts: [1, 2, 2] },
            { layerId: 'poi-nimby-facilities', title: '變電所、殯葬與廢棄物設施', counts: [0, 0, 1] },
          ]}
          onClose={onClose}
        />,
      );
    });

    const section = host.querySelector('[aria-label="周邊設施距離統計"]')! // Phase 4：改 CSS Module，以 aria-label 查詢;
    expect(section).toBeTruthy();
    expect(section.textContent).toContain('周邊設施（直線距離）');
    const rows = section.querySelectorAll('li') // Phase 4：改 CSS Module，設施列即 li;
    expect(rows).toHaveLength(2);
    expect(rows[0].textContent).toContain('臺北捷運出入口');
    expect(rows[0].textContent).toContain('500m 內 1');
    expect(rows[0].textContent).toContain('1000m 內 2');
    expect(rows[0].textContent).toContain('1500m 內 2');
    expect(rows[1].textContent).toContain('變電所、殯葬與廢棄物設施');
    expect(rows[1].textContent).toContain('1500m 內 1');
  });

  it('BuildingPriceDetail：poiSummary 為 null 顯示計算中、未傳入時不顯示圈內設施區塊', async () => {
    const onClose = vi.fn();
    await act(async () => {
      root.render(
        <BuildingPriceDetail
          building={sampleBuilding()}
          poiSummary={null}
          onClose={onClose}
        />,
      );
    });
    expect(host.querySelector('[aria-label="周邊設施距離統計"]')?.textContent).toContain('設施數量計算中');

    await act(async () => {
      root.render(
        <BuildingPriceDetail
          building={sampleBuilding()}
          onClose={onClose}
        />,
      );
    });
    expect(host.querySelector('[aria-label="周邊設施距離統計"]')).toBeNull();
  });

  it('createBuildingMarkerElement：標記為可聚焦按鈕、顯示單價/總價切換與 ×N 徽章，特殊棟不標價格', () => {
    const props = sampleBuilding();
    const feature: BuildingPointFeature = {
      type: 'Feature',
      properties: props,
      geometry: { type: 'Point', coordinates: [121.55, 25.04] },
    };
    const onClick = vi.fn();
    const { wrapper, button } = createBuildingMarkerElement(feature, 'unit', { onClick });

    expect(button.tagName).toBe('BUTTON');
    expect(button.getAttribute('aria-label')).toContain(props.address);
    expect(button.getAttribute('aria-label')).toContain('共 3 筆成交');
    expect(button.querySelector('.building-marker-price')?.textContent).toBe('110.0 萬');
    expect(button.querySelector('.building-marker-badge')?.textContent).toBe('×3');
    expect(button.dataset.buildingCategory).toBe('highrise');
    expect(button.dataset.ageTier).toBe('20to30');
    expect(button.querySelector('.building-icon-frame.is-age-20to30')).toBeTruthy();

    // 5 種建物型態必須各自具備不同的 SVG 路徑（不靠顏色區分）
    const uniqueSvgPaths = new Set(BUILDING_CATEGORY_LIST.map((c) => c.svgPath));
    expect(uniqueSvgPaths.size).toBe(5);

    // 切換為總價模式
    updateBuildingMarkerLabel(button, props, 'total');
    expect(button.querySelector('.building-marker-price')?.textContent).toBe('3,300 萬');

    // Hover 啟用 is-active 並提高外層 zIndex
    button.dispatchEvent(new MouseEvent('mouseenter'));
    expect(button.classList.contains('is-active')).toBe(true);
    expect(wrapper.style.zIndex).toBe('40');
    button.dispatchEvent(new MouseEvent('mouseleave'));
    expect(button.classList.contains('is-active')).toBe(false);

    // 點擊回傳該棟資訊
    button.click();
    expect(onClick).toHaveBeenCalledWith(props);

    // 僅特殊交易建物仍顯示最近一筆價格並加上「※」前綴，不以「特殊交易」四字取代價格
    const specialOnlyProps: BuildingPointProperties = {
      ...props,
      latest: null,
      latestAny: { date: '2026-06-20', unitPriceWan: 50.0, totalPriceWan: 1500, special: true },
      nonSpecialCount: 0,
      avgUnitPriceWan: null,
    };
    expect(formatBuildingMarkerLabel(specialOnlyProps, 'unit')).toBe('※50.0 萬');
    expect(formatBuildingMarkerLabel(specialOnlyProps, 'total')).toBe('※1,500 萬');
    const specialMarker = createBuildingMarkerElement(
      { type: 'Feature', properties: specialOnlyProps, geometry: { type: 'Point', coordinates: [121.55, 25.04] } },
      'unit',
      { onClick: vi.fn() },
    );
    expect(specialMarker.button.classList.contains('is-special-only')).toBe(true);
    expect(specialMarker.button.querySelector('.building-marker-price')?.textContent).toBe('※50.0 萬');
    expect(specialMarker.button.querySelector('.building-tooltip-special')?.textContent).toContain('特殊交易，可能偏離市價');
    // 預設切點僅為在地化級距算出前的過渡（2026-12-11 起依該市分布計算）
    expect(BUILDING_UNIT_PRICE_CUTS).toEqual([55, 65, 75, 90, 105]);
    expect(BUILDING_PRICE_TIERS).toHaveLength(6);
    expect(formatFloorWithTotal('5', 12)).toBe('5／12 層');
  });

  it('selectVisibleBuildings：視窗內超過上限時優先保留近中心建物（最多 400 個）', () => {
    const features: BuildingPointFeature[] = [];
    for (let i = 0; i < 500; i += 1) {
      features.push({
        type: 'Feature',
        properties: { ...sampleBuilding(), id: `b-${i}` },
        geometry: { type: 'Point', coordinates: [121.55 + i * 0.00001, 25.04] },
      });
    }
    const picked = selectVisibleBuildings(
      features,
      [121.54, 25.03, 121.56, 25.05],
      { lng: 121.55, lat: 25.04 },
      400,
    );
    expect(picked).toHaveLength(400);
    expect(picked[0].properties.id).toBe('b-0');
    expect(picked[399].properties.id).toBe('b-399');
  });

  it('LayerPanel：逐棟成交圖層提供「顯示：單價／總價」切換控制', async () => {
    const onModeChange = vi.fn();
    const layers: LayerEntry[] = [
      {
        id: 'price-points',
        title: '逐棟成交',
        group: 'price',
        dataUrl: '/data/taipei-20261206/local-only/price-points/index.json',
        status: 'available',
        reason: null,
        usageNotice: '本機驗證版：含逐筆成交與門牌。',
        coverage: { area: '臺北市', includedCategories: ['逐棟成交'], excludedCategories: ['預售屋'], notes: null },
        importedAt: '2026-12-07T00:00:00+08:00',
        serviceType: 'static',
        sources: [],
      },
    ];

    await act(async () => {
      root.render(
        <LayerPanel
          layers={layers}
          loading={false}
          manifestError={false}
          enabledLayerIds={new Set(['price-points'])}
          showPriceFill={false}
          priceDisplayMode="unit"
          opacities={{}}
          selectedScenarios={{}}
          onToggleLayer={vi.fn()}
          onTogglePriceFill={vi.fn()}
          onPriceDisplayModeChange={onModeChange}
          onOpacityChange={vi.fn()}
          onScenarioChange={vi.fn()}
        />,
      );
    });

    // Phase 4：改 CSS Module，以 role="radio" 查詢顯示模式切換
    const totalBtn = Array.from(host.querySelectorAll<HTMLButtonElement>('[role="radio"]'))
      .find((b) => b.textContent === '總價')!;
    expect(totalBtn).toBeTruthy();
    await act(async () => { totalBtn.click(); });
    expect(onModeChange).toHaveBeenCalledWith('total');

    // 圖例須同時呈現建物型態（5 種）與屋齡（5 級）
    expect(host.querySelector('[aria-label="建物型態圖例"]')?.textContent).toContain('透天厝');
    expect(host.querySelector('[aria-label="屋齡外框圖例"]')?.textContent).toContain('≥30 年（老屋）');
  });
});

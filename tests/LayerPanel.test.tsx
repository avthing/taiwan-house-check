// @vitest-environment jsdom

import { act } from 'react';
import { createRoot } from 'react-dom/client';
import type { Root } from 'react-dom/client';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { LayerPanel, getNimbySubcategoryIconKey } from '../src/LayerPanel';
import type { LayerEntry } from '../src/layerTypes';
import { NIMBY_SUBCATEGORIES, createDefaultNimbyDisplayFilter } from '../src/nimbyDisplayFilter';
import { LAYER_GROUP_COLLAPSED_STORAGE_KEY } from '../src/layerGroupCollapsed';

const sampleLayers: LayerEntry[] = [
  {
    id: 'flood-potential',
    title: '臺北市降雨積水模擬圖',
    group: 'flood',
    dataUrl: '/data/taipei-20261206/flood-78.8mm.geojson',
    scenarios: [
      { id: '78_8mm', label: '時雨量 78.8', unit: 'mm/h', dataUrl: '/data/taipei-20261206/flood-78.8mm.geojson' },
      { id: '130mm', label: '時雨量 130', unit: 'mm/h', dataUrl: '/data/taipei-20261206/flood-130mm.geojson' },
    ],
    status: 'available',
    reason: null,
    usageNotice: '僅供防救災，不可作土地使用管制判定；來源不顯示 15 cm 以下積水範圍。',
    coverage: { area: '臺北市', includedCategories: ['積水深度'], excludedCategories: ['15cm 以下'], notes: null },
    importedAt: '2026-12-07T00:00:00+08:00',
    serviceType: 'static',
    sources: [{
      sourceName: '臺北市政府工務局水利工程處',
      sourceUrl: 'https://data.gov.tw/dataset/121550',
      licenseId: 'OGDL-1.0',
      licenseUrl: 'https://data.gov.tw/license',
      sourceUpdatedAt: '2023-12-01',
      sourceVersion: '112年版',
    }],
  },
  {
    id: 'soil-liquefaction',
    title: '初級土壤液化潛勢',
    group: 'geology',
    dataUrl: '/api/wms/gsmma?LAYERS=WMS/Geomap_Envi_Soil_liquefatcion_2021',
    status: 'available',
    reason: null,
    usageNotice: '初級土壤液化潛勢資料不可用於個案設計。',
    coverage: { area: '臺北市', includedCategories: ['高潛勢', '中潛勢', '低潛勢'], excludedCategories: ['中級精細鑽探'], notes: null },
    importedAt: '2026-12-07T00:00:00+08:00',
    serviceType: 'wms',
    sources: [{
      sourceName: '經濟部地質調查及礦業管理中心',
      sourceUrl: 'https://data.gov.tw/dataset/28708',
      licenseId: 'OGDL-1.0',
      licenseUrl: 'https://data.gov.tw/license',
      sourceUpdatedAt: '2021-01-01',
      sourceVersion: '2021',
    }],
  },
  {
    id: 'district-price',
    title: '臺北市各行政區住宅均價',
    group: 'price',
    dataUrl: null,
    status: 'unavailable',
    reason: { code: 'missing-sample', message: '尚未取得當期實價樣本。' },
    usageNotice: '資料來源為內政部實價登錄、彙總為區級、僅供參考。',
    coverage: { area: '臺北市 12 行政區', includedCategories: ['住宅成屋'], excludedCategories: ['純車位'], notes: null },
    importedAt: null,
    serviceType: 'none',
    sources: [],
  },
];

describe('全部圖層面板（工作區頁面）與 manifest 驅動（3.1 / 3.3）', () => {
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
    vi.unstubAllGlobals();
  });

  /** 讓全部圖層群組展開（測試需要看群組內容時用；產品預設為摺疊）。 */
  function expandAllGroups() {
    localStorage.setItem(
      LAYER_GROUP_COLLAPSED_STORAGE_KEY,
      JSON.stringify({ district: false, hazard: false, transit: false, living: false, nimby: false }),
    );
  }

  it('五分類一次堆疊呈現、區段標頭顯示啟用數、獨立勾選、不可用禁用、空分類友善提示', async () => {
    expandAllGroups();
    const onToggleLayer = vi.fn();
    const onTogglePriceFill = vi.fn();
    const onOpacityChange = vi.fn();
    const onScenarioChange = vi.fn();

    await act(async () => {
      root.render(
        <LayerPanel
          layers={sampleLayers}
          loading={false}
          manifestError={false}
          enabledLayerIds={new Set(['flood-potential'])}
          showPriceFill={false}
          opacities={{ 'flood-potential': 0.7 }}
          selectedScenarios={{ 'flood-potential': '78_8mm' }}
          onToggleLayer={onToggleLayer}
          onTogglePriceFill={onTogglePriceFill}
          onOpacityChange={onOpacityChange}
          onScenarioChange={onScenarioChange}
        />,
      );
    });

    // Phase 4：不再有左側 rail／抽屜開合，五分類一次堆疊呈現
    expect(host.querySelector('nav')).toBeNull();
    const drawer = host.querySelector<HTMLElement>('#layer-drawer')!;
    expect(drawer).toBeTruthy();
    const sections = [...host.querySelectorAll('section[aria-label]')].map((el) => el.getAttribute('aria-label'));
    expect(sections).toEqual(['行政區', '自然現象', '交通服務', '醫療與生活', '嫌惡設施']);

    // 區段標頭顯示各分類啟用數
    const hazardSection = host.querySelector('section[aria-label="自然現象"]')!;
    expect(hazardSection.textContent).toContain('已啟用 1／2 層');
    const districtSection = host.querySelector('section[aria-label="行政區"]')!;
    expect(districtSection.textContent).toContain('已啟用 0／1 層');

    // 「行政區」區段：看到不可用的 district-price 並禁用
    let checkboxes = districtSection.querySelectorAll<HTMLInputElement>('input[type="checkbox"]');
    expect(checkboxes).toHaveLength(1);
    expect(checkboxes[0].disabled).toBe(true);
    expect(host.textContent).toContain('尚未取得當期實價樣本。');

    // 「自然現象」區段：淹水已勾、液化可勾
    checkboxes = hazardSection.querySelectorAll<HTMLInputElement>('input[type="checkbox"]');
    expect(checkboxes).toHaveLength(2);
    expect(checkboxes[0].checked).toBe(true);  // 淹水
    expect(checkboxes[1].disabled).toBe(false); // 液化

    // 點擊液化勾選框觸發獨立切換
    await act(async () => { checkboxes[1].click(); });
    expect(onToggleLayer).toHaveBeenCalledWith('soil-liquefaction');

    // 展開淹水與液化說明，確認法定用途限制
    const floodInfoBtn = host.querySelector<HTMLButtonElement>('button[aria-label="臺北市降雨積水模擬圖說明"]')!;
    const liqInfoBtn = host.querySelector<HTMLButtonElement>('button[aria-label="初級土壤液化潛勢說明"]')!;
    await act(async () => {
      floodInfoBtn.click();
      liqInfoBtn.click();
    });
    expect(host.textContent).toContain('僅供防救災，不可作土地使用管制判定');
    expect(host.textContent).toContain('不可用於個案設計');
    expect(host.textContent).toContain('OGDL-1.0');

    // 切換淹水情境下拉
    const select = host.querySelector<HTMLSelectElement>('select#scenario-flood-potential')!;
    await act(async () => {
      select.value = '130mm';
      select.dispatchEvent(new Event('change', { bubbles: true }));
    });
    expect(onScenarioChange).toHaveBeenCalledWith('flood-potential', '130mm');

    // 目前無資料的「交通服務」區段直接顯示友善說明與預計加入清單（不得為空白區段）
    const transitSection = host.querySelector('section[aria-label="交通服務"]')!;
    expect(transitSection.textContent).toContain('預計加入');
    expect(transitSection.textContent).toContain('捷運車站出入口');
    localStorage.removeItem(LAYER_GROUP_COLLAPSED_STORAGE_KEY);
  });

  it('嫌惡設施：12 個子類別為獨立勾選列（預設只勾計分項目）、無總開關、快捷預設保留', async () => {
    expandAllGroups();
    const onNimbyFilterChange = vi.fn();
    const nimbyLayer: LayerEntry = {
      id: 'poi-nimby-facilities',
      title: '嫌惡設施',
      group: 'nimby',
      dataUrl: '/data/taipei-20261206/poi-nimby-facilities.geojson',
      status: 'available',
      reason: null,
      usageNotice: '嫌惡設施點位僅供參考。',
      coverage: { area: '臺北市', includedCategories: ['變電所'], excludedCategories: [], notes: null },
      importedAt: '2026-12-07T00:00:00+08:00',
      serviceType: 'static',
      sources: [],
    };
    const gasLayer: LayerEntry = {
      ...nimbyLayer,
      id: 'poi-fuel',
      title: '加油站與加氣站',
      dataUrl: '/data/taipei-20261206/poi-fuel.geojson',
    };

    await act(async () => {
      root.render(
        <LayerPanel
          layers={[nimbyLayer, gasLayer]}
          loading={false}
          manifestError={false}
          enabledLayerIds={new Set(['poi-nimby-facilities'])}
          showPriceFill={false}
          opacities={{ 'poi-nimby-facilities': 0.95 }}
          selectedScenarios={{}}
          nimbyFilter={createDefaultNimbyDisplayFilter()}
          onNimbyFilterChange={onNimbyFilterChange}
          onToggleLayer={vi.fn()}
          onTogglePriceFill={vi.fn()}
          onOpacityChange={vi.fn()}
          onScenarioChange={vi.fn()}
        />,
      );
    });

    const nimbySection = host.querySelector('section[aria-label="嫌惡設施"]')!;
    // 計數：加油站未啟用＋9 個計分子類別可見，共 9／12。
    expect(nimbySection.textContent).toContain('已啟用 9／12 層');
    // 12 個子類別各一列、各自勾選；預設只勾計分項目。
    const subBoxes = [...nimbySection.querySelectorAll<HTMLInputElement>('input[aria-label$="顯示"]')];
    expect(subBoxes).toHaveLength(12);
    const checkedLabels = subBoxes.filter((b) => b.checked).map((b) => b.getAttribute('aria-label'));
    expect(checkedLabels).toHaveLength(9);
    expect(checkedLabels).not.toContain('矯正機關顯示');
    expect(checkedLabels).not.toContain('機場顯示');
    expect(checkedLabels).not.toContain('加油站與加氣站顯示');
    expect(nimbySection.textContent).toContain('僅呈現');
    // 不再有嫌惡圖層本身的總開關列。
    expect(nimbySection.textContent).not.toContain('嫌惡設施（變電所、電塔、殯葬、廢棄物、污水等）');
    // 快捷預設與說明小字保留。
    expect(nimbySection.textContent).toContain('只看計分項目');
    expect(nimbySection.textContent).toContain('顯示篩選不影響評分');
    // 圖層啟用時透明度與圖例跟著出現。
    expect(nimbySection.textContent).toContain('透明度 95%');
    expect(nimbySection.textContent).toContain('變電所');

    // 加油站與其他 11 類同列：同一 <ul> 內、篩選按鈕之後，不再是獨立圖層列。
    const fuelBox = subBoxes.find((b) => b.getAttribute('aria-label') === '加油站與加氣站顯示')!;
    const substationBox0 = subBoxes.find((b) => b.getAttribute('aria-label') === '變電所顯示')!;
    expect(fuelBox.closest('ul')).toBe(substationBox0.closest('ul'));
    const items = [...nimbySection.querySelectorAll('li')];
    const presetIndex = items.findIndex((li) => li.textContent?.includes('只看計分項目'));
    const fuelIndex = items.findIndex((li) => li.contains(fuelBox));
    expect(presetIndex).toBeGreaterThanOrEqual(0);
    expect(fuelIndex).toBeGreaterThan(presetIndex);
    // 加油站列圖示對應 fuel（jsdom 無 canvas、畫不出 img，改以對應函式驗證）。
    expect(getNimbySubcategoryIconKey('加油站與加氣站')).toBe('fuel');
    expect(getNimbySubcategoryIconKey('變電所')).toBe('substation');
    expect(getNimbySubcategoryIconKey('寺廟／宮廟')).toBe('temple');
    expect(getNimbySubcategoryIconKey('不存在的類別')).toBeUndefined();

    // 取消勾選變電所 → hidden 多一個變電所。
    const substationBox = subBoxes.find((b) => b.getAttribute('aria-label') === '變電所顯示')!;
    await act(async () => { substationBox.click(); });
    expect(onNimbyFilterChange).toHaveBeenCalledWith(
      expect.objectContaining({ hidden: expect.arrayContaining(['變電所', '矯正機關', '機場', '加油站與加氣站']) }),
    );

    // 勾選加油站 → hidden 移除加油站（走子類別篩選，不走圖層開關）。
    await act(async () => { fuelBox.click(); });
    expect(onNimbyFilterChange).toHaveBeenCalledWith(
      expect.objectContaining({ hidden: expect.arrayContaining(['矯正機關', '機場']) }),
    );
    const fuelCall = onNimbyFilterChange.mock.calls.at(-1)![0] as { hidden: string[] };
    expect(fuelCall.hidden).not.toContain('加油站與加氣站');

    // 快捷「全部」→ hidden 全空；「清空」→ 12 個全隱藏。
    const presetBtns = [...nimbySection.querySelectorAll<HTMLButtonElement>('button')];
    await act(async () => { presetBtns.find((b) => b.textContent === '全部')!.click(); });
    expect(onNimbyFilterChange).toHaveBeenCalledWith({ hidden: [] });
    await act(async () => { presetBtns.find((b) => b.textContent === '清空')!.click(); });
    const lastCall = onNimbyFilterChange.mock.calls.at(-1)![0] as { hidden: string[] };
    expect(new Set(lastCall.hidden)).toEqual(new Set(NIMBY_SUBCATEGORIES));
    localStorage.removeItem(LAYER_GROUP_COLLAPSED_STORAGE_KEY);
  });

  it('群組收合：預設摺疊、標頭可展開、計數摺疊後仍可見、狀態記 localStorage 且重開沿用', async () => {
    localStorage.removeItem(LAYER_GROUP_COLLAPSED_STORAGE_KEY);
    const renderPanel = async () => {
      await act(async () => {
        root.render(
          <LayerPanel
            layers={sampleLayers}
            loading={false}
            manifestError={false}
            enabledLayerIds={new Set(['flood-potential'])}
            showPriceFill={false}
            opacities={{}}
            selectedScenarios={{}}
            onToggleLayer={vi.fn()}
            onTogglePriceFill={vi.fn()}
            onOpacityChange={vi.fn()}
            onScenarioChange={vi.fn()}
          />,
        );
      });
    };
    await renderPanel();

    // 預設摺疊：內容不見、aria-expanded 為 false，但計數仍可見
    const hazardSection = host.querySelector('section[aria-label="自然現象"]')!;
    expect(hazardSection.textContent).not.toContain('降雨積水模擬圖');
    expect(hazardSection.textContent).toContain('已啟用 1／2 層');
    const toggle = hazardSection.querySelector<HTMLButtonElement>('button[aria-label="自然現象群組展開"]')!;
    expect(toggle.getAttribute('aria-expanded')).toBe('false');
    await act(async () => { toggle.click(); });
    expect(hazardSection.textContent).toContain('降雨積水模擬圖');
    expect(JSON.parse(localStorage.getItem(LAYER_GROUP_COLLAPSED_STORAGE_KEY)!)).toEqual(
      expect.objectContaining({ hazard: false }),
    );

    // 重開沿用：卸載重掛仍展開（使用者自己的選擇）
    await act(async () => { root.unmount(); });
    root = createRoot(host);
    await renderPanel();
    const hazardSection2 = host.querySelector('section[aria-label="自然現象"]')!;
    expect(hazardSection2.textContent).toContain('降雨積水模擬圖');
    expect(hazardSection2.textContent).toContain('已啟用 1／2 層');

    // 清掉紀錄重開 → 回到預設摺疊
    await act(async () => { root.unmount(); });
    root = createRoot(host);
    localStorage.removeItem(LAYER_GROUP_COLLAPSED_STORAGE_KEY);
    await renderPanel();
    const hazardSection3 = host.querySelector('section[aria-label="自然現象"]')!;
    expect(hazardSection3.textContent).not.toContain('降雨積水模擬圖');
    expect(hazardSection3.textContent).toContain('已啟用 1／2 層');
    localStorage.removeItem(LAYER_GROUP_COLLAPSED_STORAGE_KEY);
  });

  it('每組全選／全不選：只動可互動圖層、已啟用的不重複呼叫、無可選圖層的組不顯示按鈕', async () => {
    localStorage.removeItem(LAYER_GROUP_COLLAPSED_STORAGE_KEY);
    const onToggleLayer = vi.fn();
    const renderPanel = async (enabled: Set<string>) => {
      await act(async () => {
        root.render(
          <LayerPanel
            layers={sampleLayers}
            loading={false}
            manifestError={false}
            enabledLayerIds={enabled}
            showPriceFill={false}
            opacities={{}}
            selectedScenarios={{}}
            onToggleLayer={onToggleLayer}
            onTogglePriceFill={vi.fn()}
            onOpacityChange={vi.fn()}
            onScenarioChange={vi.fn()}
          />,
        );
      });
    };

    // 自然現象：淹水已啟用、液化未啟用 → 全選只開液化
    await renderPanel(new Set(['flood-potential']));
    const hazardSection = host.querySelector('section[aria-label="自然現象"]')!;
    const selectAllBtn = [...hazardSection.querySelectorAll<HTMLButtonElement>('button')]
      .find((b) => b.textContent === '全選')!;
    await act(async () => { selectAllBtn.click(); });
    expect(onToggleLayer).toHaveBeenCalledTimes(1);
    expect(onToggleLayer).toHaveBeenCalledWith('soil-liquefaction');

    // 兩層都啟用 → 全不選把兩層都關掉
    onToggleLayer.mockClear();
    await renderPanel(new Set(['flood-potential', 'soil-liquefaction']));
    const selectNoneBtn = [...host.querySelector('section[aria-label="自然現象"]')!.querySelectorAll<HTMLButtonElement>('button')]
      .find((b) => b.textContent === '全不選')!;
    await act(async () => { selectNoneBtn.click(); });
    expect(onToggleLayer).toHaveBeenCalledTimes(2);
    expect(onToggleLayer).toHaveBeenCalledWith('flood-potential');
    expect(onToggleLayer).toHaveBeenCalledWith('soil-liquefaction');

    // 行政區只有不可用的均價圖層 → 不顯示全選按鈕
    const districtSection = host.querySelector('section[aria-label="行政區"]')!;
    expect([...districtSection.querySelectorAll('button')].some((b) => b.textContent === '全選' || b.textContent === '全不選')).toBe(false);
    localStorage.removeItem(LAYER_GROUP_COLLAPSED_STORAGE_KEY);
  });

  it('嫌惡組全選／全不選：12 個子類別全走篩選（加油站亦然），圖層本身不走 onToggleLayer', async () => {
    localStorage.removeItem(LAYER_GROUP_COLLAPSED_STORAGE_KEY);
    const onToggleLayer = vi.fn();
    const onNimbyFilterChange = vi.fn();
    const nimbyLayer: LayerEntry = {
      id: 'poi-nimby-facilities',
      title: '嫌惡設施',
      group: 'nimby',
      dataUrl: '/data/taipei-20261206/poi-nimby-facilities.geojson',
      status: 'available',
      reason: null,
      usageNotice: '嫌惡設施點位僅供參考。',
      coverage: { area: '臺北市', includedCategories: ['變電所'], excludedCategories: [], notes: null },
      importedAt: '2026-12-07T00:00:00+08:00',
      serviceType: 'static',
      sources: [],
    };
    const gasLayer: LayerEntry = {
      ...nimbyLayer,
      id: 'poi-fuel',
      title: '加油站與加氣站',
      dataUrl: '/data/taipei-20261206/poi-fuel.geojson',
    };
    const renderPanel = async (enabled: Set<string>, filter: { hidden: string[] }) => {
      await act(async () => {
        root.render(
          <LayerPanel
            layers={[nimbyLayer, gasLayer]}
            loading={false}
            manifestError={false}
            enabledLayerIds={enabled}
            showPriceFill={false}
            opacities={{}}
            selectedScenarios={{}}
            nimbyFilter={filter}
            onNimbyFilterChange={onNimbyFilterChange}
            onToggleLayer={onToggleLayer}
            onTogglePriceFill={vi.fn()}
            onOpacityChange={vi.fn()}
            onScenarioChange={vi.fn()}
          />,
        );
      });
    };

    // 預設（9 可見、加油站未開）→ 全選：全部子類別顯示，不動任何圖層開關。
    await renderPanel(new Set(['poi-nimby-facilities']), createDefaultNimbyDisplayFilter());
    const nimbySection = host.querySelector('section[aria-label="嫌惡設施"]')!;
    const selectAllBtn = [...nimbySection.querySelectorAll<HTMLButtonElement>('button')]
      .find((b) => b.textContent === '全選')!;
    await act(async () => { selectAllBtn.click(); });
    expect(onToggleLayer).not.toHaveBeenCalled();
    expect(onToggleLayer).not.toHaveBeenCalledWith('poi-nimby-facilities');
    expect(onToggleLayer).not.toHaveBeenCalledWith('poi-fuel');
    expect(onNimbyFilterChange).toHaveBeenCalledWith({ hidden: [] });

    // 全開 → 全不選：隱藏 12 個子類別，不動任何圖層開關。
    onToggleLayer.mockClear();
    onNimbyFilterChange.mockClear();
    await renderPanel(new Set(['poi-nimby-facilities', 'poi-fuel']), { hidden: [] });
    const selectNoneBtn = [...host.querySelector('section[aria-label="嫌惡設施"]')!.querySelectorAll<HTMLButtonElement>('button')]
      .find((b) => b.textContent === '全不選')!;
    await act(async () => { selectNoneBtn.click(); });
    expect(onToggleLayer).not.toHaveBeenCalled();
    const lastCall = onNimbyFilterChange.mock.calls.at(-1)![0] as { hidden: string[] };
    expect(new Set(lastCall.hidden)).toEqual(new Set(NIMBY_SUBCATEGORIES));
    localStorage.removeItem(LAYER_GROUP_COLLAPSED_STORAGE_KEY);
  });

  it('活動斷層地質敏感區常駐顯著提示與「看有資料的地方」按鈕（臺北／新北未公告註記）', async () => {
    expandAllGroups();
    const onJump = vi.fn();
    const layersWithSensitive: LayerEntry[] = [
      {
        id: 'fault-sensitive-zone',
        title: '活動斷層地質敏感區',
        group: 'geology',
        dataUrl: '/api/wms/gsmma?LAYERS=WMS/Sensitive_area_fault',
        status: 'degraded',
        reason: { code: 'taipei-not-designated', message: '官方尚未公告山腳斷層。' },
        usageNotice: '依法公告之活動斷層地質敏感區僅供參考。',
        coverage: { area: '全臺', includedCategories: ['已公告敏感區'], excludedCategories: [], notes: null },
        importedAt: '2026-12-07T00:00:00+08:00',
        serviceType: 'wms',
        sources: [],
      },
    ];

    await act(async () => {
      root.render(
        <LayerPanel
          layers={layersWithSensitive}
          cityId="taipei"
          loading={false}
          manifestError={false}
          enabledLayerIds={new Set()}
          showPriceFill={false}
          opacities={{}}
          selectedScenarios={{}}
          onToggleLayer={vi.fn()}
          onTogglePriceFill={vi.fn()}
          onJumpToFaultSensitiveDemo={onJump}
          onOpacityChange={vi.fn()}
          onScenarioChange={vi.fn()}
        />,
      );
    });

    const notice = host.querySelector('[aria-label="活動斷層地質敏感區臺北市說明"]')!; // Phase 4：改 CSS Module，以 aria-label 查詢
    expect(notice).toBeTruthy();
    expect(notice.textContent).toContain('臺北市與新北市目前沒有公告的活動斷層地質敏感區（山腳斷層尚未公告），所以這裡看不到圖面；其他縣市有資料。');

    const jumpBtn = [...host.querySelectorAll<HTMLButtonElement>('button')].find((b) => b.textContent === '看有資料的地方')!; // Phase 4：改 CSS Module，以文字查詢
    expect(jumpBtn.textContent).toBe('看有資料的地方');
    await act(async () => { jumpBtn.click(); });
    expect(onJump).toHaveBeenCalledOnce();
    localStorage.removeItem(LAYER_GROUP_COLLAPSED_STORAGE_KEY);
  });

  it('活動斷層地質敏感區未公告註記僅臺北／新北顯示，其他縣市不顯示錯誤註記', async () => {
    expandAllGroups();
    const sensitiveLayer: LayerEntry = {
      id: 'fault-sensitive-zone',
      title: '活動斷層地質敏感區',
      group: 'geology',
      dataUrl: '/api/wms/gsmma?LAYERS=WMS/Sensitive_area_fault',
      status: 'available',
      reason: null,
      usageNotice: '依法公告之活動斷層地質敏感區僅供參考，實際法定範圍與基地調查規定請以經濟部公告為準。',
      coverage: { area: '全臺已公告活動斷層地質敏感區', includedCategories: ['已公告活動斷層地質敏感區'], excludedCategories: ['尚未劃設公告之斷層敏感區'], notes: null },
      importedAt: '2026-12-09T00:00:00+08:00',
      serviceType: 'wms',
      sources: [],
    };
    const renderWithCity = async (cityId: string) => {
      await act(async () => {
        root.render(
          <LayerPanel
            layers={[sensitiveLayer]}
            cityId={cityId}
            loading={false}
            manifestError={false}
            enabledLayerIds={new Set()}
            showPriceFill={false}
            opacities={{}}
            selectedScenarios={{}}
            onToggleLayer={vi.fn()}
            onTogglePriceFill={vi.fn()}
            onJumpToFaultSensitiveDemo={vi.fn()}
            onOpacityChange={vi.fn()}
            onScenarioChange={vi.fn()}
          />,
        );
      });
    };

    // 臺南有公告資料：不得出現臺北／新北未公告註記與跳轉按鈕。
    await renderWithCity('tainan');
    expect(host.querySelector('[aria-label="活動斷層地質敏感區臺北市說明"]')).toBeNull();
    expect(host.textContent).not.toContain('山腳斷層尚未公告');
    expect([...host.querySelectorAll('button')].some((b) => b.textContent === '看有資料的地方')).toBe(false);

    // 新北同臺北：顯示未公告註記。
    await renderWithCity('newtaipei');
    expect(host.querySelector('[aria-label="活動斷層地質敏感區臺北市說明"]')).toBeTruthy();
    expect(host.textContent).toContain('臺北市與新北市目前沒有公告的活動斷層地質敏感區');
    localStorage.removeItem(LAYER_GROUP_COLLAPSED_STORAGE_KEY);
  });
});

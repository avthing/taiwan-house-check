// @vitest-environment jsdom

import { act } from 'react';
import { createRoot } from 'react-dom/client';
import type { Root } from 'react-dom/client';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { LayerPanel } from '../src/LayerPanel';
import type { LayerEntry } from '../src/layerTypes';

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

describe('左側抽屜圖層面板與 manifest 驅動（3.1 / 3.3）', () => {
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

  it('依五分類功能列切換抽屜內容、呈現徽章、獨立勾選、不可用禁用、空分類友善提示，並可按 Esc 關閉抽屜', async () => {
    const onDrawerOpenChange = vi.fn();
    const onToggleLayer = vi.fn();
    const onTogglePriceFill = vi.fn();
    const onOpacityChange = vi.fn();
    const onScenarioChange = vi.fn();

    await act(async () => {
      root.render(
        <LayerPanel
          drawerOpen
          onDrawerOpenChange={onDrawerOpenChange}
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

    const railBtns = host.querySelectorAll<HTMLButtonElement>('.rail-btn');
    expect(railBtns).toHaveLength(5);
    const districtBtn = host.querySelector<HTMLButtonElement>('.rail-btn[data-category="district"]')!;
    const hazardBtn = host.querySelector<HTMLButtonElement>('.rail-btn[data-category="hazard"]')!;
    const transitBtn = host.querySelector<HTMLButtonElement>('.rail-btn[data-category="transit"]')!;
    const drawer = host.querySelector<HTMLElement>('#layer-drawer')!;

    expect(districtBtn.getAttribute('aria-expanded')).toBe('true');
    expect(hazardBtn.getAttribute('aria-label')).toContain('自然現象（已啟用 1 層）');
    expect(hazardBtn.querySelector('.rail-badge')?.textContent).toBe('1');
    expect(drawer.hasAttribute('inert')).toBe(false);

    // 預設在「行政區」分類：看到不可用的 district-price 並禁用
    let checkboxes = drawer.querySelectorAll<HTMLInputElement>('input[type="checkbox"]');
    expect(checkboxes).toHaveLength(1);
    expect(checkboxes[0].disabled).toBe(true);
    expect(host.textContent).toContain('尚未取得當期實價樣本。');

    // 點「自然現象」按鈕切換分類（抽屜不收合，內容切換）
    await act(async () => { hazardBtn.click(); });
    expect(hazardBtn.getAttribute('aria-expanded')).toBe('true');
    expect(host.querySelector('.layer-panel-title')?.textContent).toBe('自然現象');

    checkboxes = drawer.querySelectorAll<HTMLInputElement>('input[type="checkbox"]');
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

    // 切換到目前無資料的「交通」分類，顯示友善說明與預計加入清單（不得為空白抽屜）
    await act(async () => { transitBtn.click(); });
    expect(host.querySelector('.empty-category-box')?.textContent).toContain('預計加入');
    expect(host.querySelector('.empty-category-box')?.textContent).toContain('臺北捷運車站出入口');

    // 再點同一個已開啟分類按鈕應觸發收合
    await act(async () => { transitBtn.click(); });
    expect(onDrawerOpenChange).toHaveBeenCalledWith(false);

    // 按 Escape 觸發關閉抽屜
    await act(async () => {
      window.dispatchEvent(new KeyboardEvent('keydown', { key: 'Escape' }));
    });
    expect(onDrawerOpenChange).toHaveBeenCalledTimes(2);
  });

  it('收合抽屜時按鈕 aria-expanded=false，且抽屜具 inert 與內部所有互動元素不可 Tab 聚焦', async () => {
    const onDrawerOpenChange = vi.fn();
    await act(async () => {
      root.render(
        <LayerPanel
          drawerOpen={false}
          onDrawerOpenChange={onDrawerOpenChange}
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

    const railBtn = host.querySelector<HTMLButtonElement>('.rail-btn')!;
    const drawer = host.querySelector<HTMLElement>('#layer-drawer')!;
    expect(railBtn.getAttribute('aria-expanded')).toBe('false');
    expect(drawer.getAttribute('aria-hidden')).toBe('true');
    expect(drawer.hasAttribute('inert')).toBe(true);

    // 抽屜內每個按鈕、核取方塊與選單均設有 tabIndex=-1，收合時不可被 Tab 聚焦
    const focusables = drawer.querySelectorAll<HTMLElement>('button, input, select, a');
    expect(focusables.length).toBeGreaterThan(0);
    for (const el of focusables) {
      expect(el.tabIndex).toBe(-1);
    }

    // 點擊側欄按鈕觸發展開
    await act(async () => { railBtn.click(); });
    expect(onDrawerOpenChange).toHaveBeenCalledWith(true);
  });

  it('活動斷層地質敏感區常駐顯著提示與「看有資料的地方」按鈕', async () => {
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
          drawerOpen
          activeCategory="hazard"
          onDrawerOpenChange={vi.fn()}
          layers={layersWithSensitive}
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

    const notice = host.querySelector('.layer-prominent-notice')!;
    expect(notice).toBeTruthy();
    expect(notice.textContent).toContain('臺北市與新北市目前沒有公告的活動斷層地質敏感區（山腳斷層尚未公告），所以這裡看不到圖面；其他縣市有資料。');

    const jumpBtn = host.querySelector<HTMLButtonElement>('.layer-jump-btn')!;
    expect(jumpBtn.textContent).toBe('看有資料的地方');
    await act(async () => { jumpBtn.click(); });
    expect(onJump).toHaveBeenCalledOnce();
  });
});

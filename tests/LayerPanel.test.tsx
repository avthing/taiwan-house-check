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

  it('五分類一次堆疊呈現、區段標頭顯示啟用數、獨立勾選、不可用禁用、空分類友善提示', async () => {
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
    expect(transitSection.textContent).toContain('臺北捷運車站出入口');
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

    const notice = host.querySelector('[aria-label="活動斷層地質敏感區臺北市說明"]')!; // Phase 4：改 CSS Module，以 aria-label 查詢
    expect(notice).toBeTruthy();
    expect(notice.textContent).toContain('臺北市與新北市目前沒有公告的活動斷層地質敏感區（山腳斷層尚未公告），所以這裡看不到圖面；其他縣市有資料。');

    const jumpBtn = [...host.querySelectorAll<HTMLButtonElement>('button')].find((b) => b.textContent === '看有資料的地方')!; // Phase 4：改 CSS Module，以文字查詢
    expect(jumpBtn.textContent).toBe('看有資料的地方');
    await act(async () => { jumpBtn.click(); });
    expect(onJump).toHaveBeenCalledOnce();
  });
});

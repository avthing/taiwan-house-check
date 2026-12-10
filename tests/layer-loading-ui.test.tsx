// @vitest-environment jsdom

import { act } from 'react';
import { createRoot } from 'react-dom/client';
import type { Root } from 'react-dom/client';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { LayerPanel } from '../src/LayerPanel';
import { LAYER_GROUP_COLLAPSED_STORAGE_KEY } from '../src/layerGroupCollapsed';
import type { LayerEntry } from '../src/layerTypes';

const layers: LayerEntry[] = [
  {
    id: 'soil-liquefaction',
    title: '初級土壤液化潛勢',
    group: 'geology',
    dataUrl: '/api/wms/gsmma?LAYERS=WMS/Geomap_Envi_Soil_liquefatcion_2021',
    status: 'available',
    reason: null,
    usageNotice: '初級土壤液化潛勢資料不可用於個案設計。',
    coverage: { area: '臺北市', includedCategories: ['高潛勢'], excludedCategories: [], notes: null },
    importedAt: '2026-12-07T00:00:00+08:00',
    serviceType: 'wms',
    sources: [],
  },
  {
    id: 'flood-potential',
    title: '臺北市降雨積水模擬圖',
    group: 'flood',
    dataUrl: '/data/taipei-20261206/flood.geojson',
    scenarios: [{ id: 's1', label: '時雨量 78.8', unit: 'mm/h', dataUrl: '/data/taipei-20261206/flood.geojson' }],
    status: 'available',
    reason: null,
    usageNotice: '僅供防救災。',
    coverage: { area: '臺北市', includedCategories: ['積水深度'], excludedCategories: [], notes: null },
    importedAt: '2026-12-07T00:00:00+08:00',
    serviceType: 'static',
    sources: [],
  },
];

describe('圖層載入指示（LayerPanel 列內 spinner／失敗重試）', () => {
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
    vi.unstubAllGlobals();
    localStorage.removeItem(LAYER_GROUP_COLLAPSED_STORAGE_KEY);
  });

  it('載入中的圖層列出現 spinner 與「載入中…」；失敗的圖層出現失敗提示與重試鈕', async () => {
    const onRetryLayer = vi.fn();
    await act(async () => {
      root.render(
        <LayerPanel
          layers={layers}
          loading={false}
          manifestError={false}
          enabledLayerIds={new Set(['soil-liquefaction', 'flood-potential'])}
          showPriceFill={false}
          opacities={{}}
          selectedScenarios={{}}
          layerLoadStates={{ 'soil-liquefaction': 'loading', 'flood-potential': 'error' }}
          onRetryLayer={onRetryLayer}
          onToggleLayer={vi.fn()}
          onTogglePriceFill={vi.fn()}
          onOpacityChange={vi.fn()}
          onScenarioChange={vi.fn()}
        />,
      );
    });

    const items = host.querySelectorAll('section[aria-label="自然現象"] > ul > li'); // Phase 4：改 CSS Module，圖層列為區段 ul 的直屬 li（避開圖例／來源巢狀 li）
    expect(items).toHaveLength(2);

    // 土壤液化列：spinner + 載入中
    const liquefactionItem = [...items].find((el) => el.textContent?.includes('初級土壤液化潛勢'))!;
    expect(liquefactionItem.querySelector('.layer-spinner')).toBeTruthy();
    expect(liquefactionItem.querySelector('[role="status"]')?.textContent).toContain('載入中'); // Phase 4：改 CSS Module，以 role 查詢

    // 淹水列：失敗提示 + 重試鈕，點下觸發 onRetryLayer
    const floodItem = [...items].find((el) => el.textContent?.includes('降雨積水模擬圖'))!;
    expect(floodItem.querySelector('[role="alert"]')?.textContent).toContain('載入失敗'); // Phase 4：改 CSS Module，以 role 查詢
    const retryBtn = [...floodItem.querySelectorAll<HTMLButtonElement>('button')].find((b) => b.textContent === '重試')!; // Phase 4：改 CSS Module，以文字查詢
    expect(retryBtn).toBeTruthy();
    await act(async () => { retryBtn.click(); });
    expect(onRetryLayer).toHaveBeenCalledWith('flood-potential');
  });

  it('沒有載入狀態時不顯示 spinner 或失敗提示', async () => {
    await act(async () => {
      root.render(
        <LayerPanel
          layers={layers}
          loading={false}
          manifestError={false}
          enabledLayerIds={new Set(['soil-liquefaction'])}
          showPriceFill={false}
          opacities={{}}
          selectedScenarios={{}}
          layerLoadStates={{}}
          onRetryLayer={vi.fn()}
          onToggleLayer={vi.fn()}
          onTogglePriceFill={vi.fn()}
          onOpacityChange={vi.fn()}
          onScenarioChange={vi.fn()}
        />,
      );
    });
    expect(host.querySelector('.layer-spinner')).toBeNull();
    expect(host.querySelector('#layer-drawer [role="alert"]')).toBeNull(); // Phase 4：改 CSS Module，以 role 查詢
  });
});

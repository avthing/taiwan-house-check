// @vitest-environment jsdom

import { act } from 'react';
import { createRoot } from 'react-dom/client';
import type { Root } from 'react-dom/client';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { AddressSearch } from '../src/AddressSearch';
import { DistrictPriceCard } from '../src/DistrictPriceCard';
import type { DistrictCardData } from '../src/districtCardConfig';

describe('行政區均價卡片與離線搜尋 UI 互動（3.2 / 3.4）', () => {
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
    vi.useRealTimers();
  });

  it('DistrictPriceCard：hover 切換 is-active 並顯示樣本數與 YoY，低樣本標示提示且不顯示 YoY', async () => {
    const onActiveChange = vi.fn();
    const onSelectDistrict = vi.fn();
    const daan: DistrictCardData = {
      district: '大安區',
      avgPricePerPing: 1_091_331,
      avgPriceWanPerPing: 109.13,
      sampleCount: 1040,
      lowSample: false,
      priorAvgPricePerPing: 1_027_662,
      priorAvgPriceWanPerPing: 102.77,
      priorSampleCount: 937,
      yoyChangePct: 6.2,
      period: '2025 Q4～2026 Q3',
      priorPeriod: '2024 Q4～2025 Q3',
      unit: '萬元／坪',
      labelLng: 121.543,
      labelLat: 25.026,
      bbox: [121.52, 25.01, 121.56, 25.04],
    };

    await act(async () => {
      root.render(
        <DistrictPriceCard
          data={daan}
          onActiveChange={onActiveChange}
          onSelectDistrict={onSelectDistrict}
        />,
      );
    });

    const btn = host.querySelector<HTMLButtonElement>('button.district-price-card')!;
    expect(btn.classList.contains('is-active')).toBe(false);
    expect(btn.textContent).toContain('大安區');
    expect(btn.textContent).toContain('109.13');
    expect(btn.textContent).toContain('與去年同期 ▲ +6.20%');

    // 模擬滑鼠移入（React onMouseEnter 由 mouseover 冒泡驅動）
    await act(async () => {
      btn.dispatchEvent(new MouseEvent('mouseover', { bubbles: true }));
    });
    expect(btn.classList.contains('is-active')).toBe(true);
    expect(onActiveChange).toHaveBeenCalledWith('大安區');

    await act(async () => { btn.click(); });
    expect(onSelectDistrict).toHaveBeenCalledWith(daan);

    // 測試低樣本門檻卡片
    const small: DistrictCardData = {
      ...daan,
      district: '測試區',
      sampleCount: 12,
      lowSample: true,
      yoyChangePct: null,
    };
    await act(async () => {
      root.render(<DistrictPriceCard data={small} active />);
    });
    expect(host.textContent).toContain('樣本少，僅供參考');
    expect(host.textContent).not.toContain('與去年同期');
  });

  it('AddressSearch：離線比對路名與分片門牌、選取回傳座標，查無地址顯示明確提示', async () => {
    vi.useFakeTimers();
    const fetchMock = vi.fn(async (url: string) => {
      if (url.endsWith('/roads.json')) {
        return new Response(JSON.stringify({
          version: '20261202',
          source: '155472',
          totalRoads: 1,
          totalAddresses: 1,
          roads: [{ id: 'r0001', d: '信義區', r: '市府路', k: '市府路', s: 's01', lng: 121.564, lat: 25.0375, n: 1 }],
        }), { status: 200 });
      }
      if (url.endsWith('/shards/s01.json')) {
        return new Response(JSON.stringify({
          r0001: [['1號', 121.563784, 25.037523]],
        }), { status: 200 });
      }
      return new Response(null, { status: 404 });
    });
    vi.stubGlobal('fetch', fetchMock);

    const onSelect = vi.fn();
    await act(async () => {
      root.render(
        <AddressSearch
          roadsIndexUrl="/data/taipei-20261206/search/roads.json"
          onSelectCandidate={onSelect}
        />,
      );
    });

    const input = host.querySelector<HTMLInputElement>('input[aria-label^="搜尋"]')! // Phase 4：AddressSearch 改 CSS Module，以 aria-label 查詢;
    const setValue = (val: string) => {
      const setter = Object.getOwnPropertyDescriptor(HTMLInputElement.prototype, 'value')!.set!;
      setter.call(input, val);
      input.dispatchEvent(new Event('input', { bubbles: true }));
    };

    // 輸入市府路 1 號
    await act(async () => {
      setValue('台北市信義區市府路1號');
      await vi.advanceTimersByTimeAsync(200);
    });

    const firstOption = host.querySelector<HTMLButtonElement>('[role="option"] button')! // Phase 4：AddressSearch 改 CSS Module，以 role 查詢;
    expect(firstOption.textContent).toContain('臺北市信義區市府路1號');

    await act(async () => { firstOption.click(); });
    expect(onSelect).toHaveBeenCalledWith(expect.objectContaining({
      kind: 'address',
      label: '臺北市信義區市府路1號',
      lng: 121.563784,
      lat: 25.037523,
    }));

    // 查詢不存在地址
    await act(async () => {
      setValue('火星大道999號');
      await vi.advanceTimersByTimeAsync(200);
    });
    expect(host.textContent).toContain('查無此地址（目前僅收錄臺北市門牌）');
  });

  it('AddressSearch：索引載入失敗時顯示可讀錯誤訊息而不白畫面', async () => {
    vi.stubGlobal('fetch', vi.fn().mockResolvedValue(new Response(null, { status: 500 })));
    await act(async () => {
      root.render(
        <AddressSearch
          roadsIndexUrl="/data/taipei-20261206/search/roads.json"
          onSelectCandidate={vi.fn()}
        />,
      );
    });
    expect(host.querySelector('[role="alert"]')?.textContent).toContain('門牌搜尋索引暫時無法載入');
  });
});

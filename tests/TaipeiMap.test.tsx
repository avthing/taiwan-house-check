// @vitest-environment jsdom

import { act } from 'react';
import { createRoot } from 'react-dom/client';
import { expect, it, vi } from 'vitest';
import { TaipeiMap } from '../src/TaipeiMap';

const map = vi.hoisted(() => ({
  addControl: vi.fn(),
  getCenter: vi.fn(),
  getZoom: vi.fn(),
  jumpTo: vi.fn(),
  on: vi.fn(),
  remove: vi.fn(),
}));

vi.mock('maplibre-gl', () => ({
  Map: vi.fn(function () { return map; }),
  NavigationControl: vi.fn(function () {}),
}));

it('底圖缺席時仍初始化台北視角、啟用操作並反映平移縮放', async () => {
  vi.stubGlobal('IS_REACT_ACT_ENVIRONMENT', true);
  vi.stubGlobal('fetch', vi.fn().mockResolvedValue(new Response(null, { status: 503 })));
  const { Map, NavigationControl } = await import('maplibre-gl');
  const host = document.createElement('div');
  document.body.append(host);
  const root = createRoot(host);

  try {
    await act(async () => { root.render(<TaipeiMap />); });
    expect(host.querySelector('[role="status"]')?.textContent).toContain('目前未提供底圖');
    expect(host.querySelector('[role="status"]')?.textContent).toContain('目前也未提供可用圖層');
    expect(host.textContent).toContain('25.0380° N，121.5654° E');
    expect(Map).toHaveBeenCalledWith(expect.objectContaining({
      center: [121.5654, 25.038],
      zoom: 11,
      style: { version: 8, sources: {}, layers: [] },
      interactive: true,
      dragPan: true,
      scrollZoom: true,
      keyboard: true,
      touchZoomRotate: true,
    }));
    expect(NavigationControl).toHaveBeenCalledWith({ showCompass: false });
    expect(map.addControl).toHaveBeenCalledWith(expect.anything(), 'top-right');

    map.getCenter.mockReturnValue({ lng: 121.52, lat: 25.05 });
    map.getZoom.mockReturnValue(13);
    const [, moveEnd] = map.on.mock.calls.find(([event]) => event === 'moveend')!;
    await act(() => moveEnd());
    expect(host.textContent).toContain('25.0500° N，121.5200° E　縮放 13.0');

    host.querySelector('button')?.click();
    expect(map.jumpTo).toHaveBeenCalledWith({ center: [121.5654, 25.038], zoom: 11 });
  } finally {
    await act(() => root.unmount());
    host.remove();
    vi.unstubAllGlobals();
  }
  expect(map.remove).toHaveBeenCalledOnce();
});

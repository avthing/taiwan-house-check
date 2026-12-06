// @vitest-environment jsdom

import { act } from 'react';
import { createRoot } from 'react-dom/client';
import type { Root } from 'react-dom/client';
import { afterEach, beforeEach, expect, it, vi } from 'vitest';
import { Map, NavigationControl, addProtocol, removeProtocol } from 'maplibre-gl';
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
  addProtocol: vi.fn(),
  removeProtocol: vi.fn(),
}));

const basemapPath = '/data/cache/scaffold-and-cicd-1.2/taipei-20261206-z15.pmtiles';
let host: HTMLDivElement;
let root: Root;

beforeEach(() => {
  vi.stubGlobal('IS_REACT_ACT_ENVIRONMENT', true);
  vi.stubGlobal('fetch', vi.fn().mockResolvedValue(new Response(null, { status: 503 })));
  vi.stubEnv('VITE_DEV_BASEMAP_URL', undefined);
  host = document.createElement('div');
  document.body.append(host);
  root = createRoot(host);
});

afterEach(async () => {
  await act(() => root.unmount());
  host.remove();
  vi.clearAllMocks();
  vi.unstubAllEnvs();
  vi.unstubAllGlobals();
});

it('底圖缺席時仍初始化台北視角、啟用操作並反映平移縮放', async () => {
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
  expect(addProtocol).not.toHaveBeenCalled();
  expect(NavigationControl).toHaveBeenCalledWith({ showCompass: false });
  expect(map.addControl).toHaveBeenCalledWith(expect.anything(), 'top-right');

  map.getCenter.mockReturnValue({ lng: 121.52, lat: 25.05 });
  map.getZoom.mockReturnValue(13);
  const [, moveEnd] = map.on.mock.calls.find(([event]) => event === 'moveend')!;
  await act(() => moveEnd());
  expect(host.textContent).toContain('25.0500° N，121.5200° E　縮放 13.0');

  host.querySelector('button')?.click();
  expect(map.jumpTo).toHaveBeenCalledWith({ center: [121.5654, 25.038], zoom: 11 });
  await act(() => root.render(null));
  expect(map.remove).toHaveBeenCalledOnce();
});

it('開發環境啟用本機底圖時註冊 PMTiles，套用淺色樣式、繁中標籤與 OSM 標示', async () => {
  vi.stubEnv('DEV', true);
  vi.stubEnv('VITE_DEV_BASEMAP_URL', basemapPath);
  await act(async () => { root.render(<TaipeiMap />); });

  expect(addProtocol).toHaveBeenCalledExactlyOnceWith('pmtiles', expect.any(Function));
  expect(vi.mocked(addProtocol).mock.invocationCallOrder[0]).toBeLessThan(vi.mocked(Map).mock.invocationCallOrder[0]);
  expect(Map).toHaveBeenCalledWith(expect.objectContaining({
    style: expect.objectContaining({
      version: 8,
      glyphs: 'https://protomaps.github.io/basemaps-assets/fonts/{fontstack}/{range}.pbf',
      sprite: 'https://protomaps.github.io/basemaps-assets/sprites/v4/light',
      sources: {
        basemap: {
          type: 'vector',
          url: `pmtiles://${window.location.origin}${basemapPath}`,
          attribution: expect.stringContaining('<a href="https://www.openstreetmap.org/copyright">© OpenStreetMap contributors</a>'),
        },
      },
      layers: expect.arrayContaining([
        expect.objectContaining({ id: 'background', type: 'background' }),
        expect.objectContaining({ id: 'roads_labels_major', type: 'symbol', source: 'basemap' }),
      ]),
    }),
  }));
  const style = vi.mocked(Map).mock.calls[0][0].style;
  expect(JSON.stringify(style)).toContain('name:zh-Hant');
  expect(host.querySelector('[role="status"]')?.textContent).toContain('本機底圖預覽');

  await act(() => root.render(null));
  expect(removeProtocol).toHaveBeenCalledExactlyOnceWith('pmtiles');
  expect(map.remove).toHaveBeenCalledBefore(vi.mocked(removeProtocol));
});

it.each([
  ['正式環境', false, basemapPath],
  ['開發環境的跨來源網址', true, 'https://example.com/taipei.pmtiles'],
] as const)('%s停用底圖預覽', async (_, development, url) => {
  vi.stubEnv('DEV', development);
  vi.stubEnv('VITE_DEV_BASEMAP_URL', url);
  await act(async () => { root.render(<TaipeiMap />); });

  expect(Map).toHaveBeenCalledWith(expect.objectContaining({
    style: { version: 8, sources: {}, layers: [] },
  }));
  expect(addProtocol).not.toHaveBeenCalled();
});

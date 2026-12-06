/// <reference types="vite/client" />

import { Map, NavigationControl, addProtocol, removeProtocol } from 'maplibre-gl';
import type { LngLatLike, StyleSpecification } from 'maplibre-gl';
import { Protocol } from 'pmtiles';
import { layers, namedTheme } from 'protomaps-themes-base';
import { useEffect, useRef, useState } from 'react';

const taipeiCenter = [121.5654, 25.038] satisfies LngLatLike;
const taipeiZoom = 11;

function getLocalBasemapUrl(value: string | undefined) {
  const path = value?.trim();
  if (!path || !URL.canParse(path, window.location.origin)) return;
  const url = new URL(path, window.location.origin);
  if (url.origin === window.location.origin) return url.href;
}

function createBasemapStyle(url: string): StyleSpecification {
  const assets = 'https://protomaps.github.io/basemaps-assets';
  return {
    version: 8,
    glyphs: `${assets}/fonts/{fontstack}/{range}.pbf`,
    sprite: `${assets}/sprites/v4/light`,
    sources: {
      basemap: {
        type: 'vector',
        url: `pmtiles://${url}`,
        attribution: [
          '<a href="https://www.openstreetmap.org/copyright">© OpenStreetMap contributors</a>',
          '<a href="https://github.com/protomaps/basemaps">Protomaps</a>',
          '<a href="https://esa-worldcover.org/en/data-access#citation">© ESA WorldCover project 2020 / Contains modified Copernicus Sentinel data (2020) processed by ESA WorldCover consortium</a>',
        ].join(' · '),
      },
    },
    layers: layers('basemap', namedTheme('light'), { lang: 'zh-Hant' }),
  };
}

export function TaipeiMap() {
  const basemapUrl = import.meta.env.DEV ? getLocalBasemapUrl(import.meta.env.VITE_DEV_BASEMAP_URL) : undefined;
  const container = useRef<HTMLDivElement>(null);
  const map = useRef<Map>(null);
  const [camera, setCamera] = useState({ lng: taipeiCenter[0], lat: taipeiCenter[1], zoom: taipeiZoom });
  const [mapFailed, setMapFailed] = useState(false);
  const [releaseUnavailable, setReleaseUnavailable] = useState(false);

  useEffect(() => {
    const controller = new AbortController();
    fetch('/api/layers', { signal: controller.signal })
      .then((response) => setReleaseUnavailable(!response.ok))
      .catch(() => {
        if (!controller.signal.aborted) setReleaseUnavailable(true);
      });
    return () => controller.abort();
  }, []);

  useEffect(() => {
    if (!container.current) return;

    let instance: Map;
    try {
      const style: StyleSpecification = basemapUrl
        ? createBasemapStyle(basemapUrl)
        : { version: 8, sources: {}, layers: [] };
      if (basemapUrl) addProtocol('pmtiles', new Protocol().tile);
      instance = new Map({
        container: container.current,
        center: taipeiCenter,
        zoom: taipeiZoom,
        style,
        interactive: true,
        dragPan: true,
        scrollZoom: true,
        keyboard: true,
        touchZoomRotate: true,
        locale: {
          'NavigationControl.ZoomIn': '放大',
          'NavigationControl.ZoomOut': '縮小',
        },
      });
    } catch {
      if (basemapUrl) removeProtocol('pmtiles');
      setMapFailed(true);
      return;
    }

    map.current = instance;
    instance.addControl(new NavigationControl({ showCompass: false }), 'top-right');
    instance.on('moveend', () => {
      const { lng, lat } = instance.getCenter();
      setCamera({ lng, lat, zoom: instance.getZoom() });
    });

    return () => {
      map.current = null;
      instance.remove();
      if (basemapUrl) removeProtocol('pmtiles');
    };
  }, [basemapUrl]);

  const mapStatus = mapFailed
    ? '目前無法啟動地圖，請確認瀏覽器支援 WebGL。'
    : basemapUrl ? '本機底圖預覽。' : '目前未提供底圖。你仍可平移及縮放。';

  return (
    <main>
      <header>
        <h1>台北市買房環境查詢地圖</h1>
        <button type="button" disabled={mapFailed} onClick={() => map.current?.jumpTo({ center: taipeiCenter, zoom: taipeiZoom })}>
          回到台北市
        </button>
      </header>
      <section aria-label="台北市地圖" className="map-frame">
        <div ref={container} className="map-canvas" />
        <p className="map-status" role="status">
          {mapStatus}
          {releaseUnavailable && ' 目前也未提供可用圖層。'}
        </p>
        {!mapFailed && (
          <p className="map-position">中心 {camera.lat.toFixed(4)}° N，{camera.lng.toFixed(4)}° E　縮放 {camera.zoom.toFixed(1)}</p>
        )}
      </section>
    </main>
  );
}

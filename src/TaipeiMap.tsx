import { Map, NavigationControl } from 'maplibre-gl';
import type { LngLatLike } from 'maplibre-gl';
import { useEffect, useRef, useState } from 'react';

const taipeiCenter = [121.5654, 25.038] satisfies LngLatLike;
const taipeiZoom = 11;

export function TaipeiMap() {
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
      instance = new Map({
        container: container.current,
        center: taipeiCenter,
        zoom: taipeiZoom,
        style: { version: 8, sources: {}, layers: [] },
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
    };
  }, []);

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
          {mapFailed ? '目前無法啟動地圖，請確認瀏覽器支援 WebGL。' : '目前未提供底圖。你仍可平移及縮放。'}
          {releaseUnavailable && ' 目前也未提供可用圖層。'}
        </p>
        {!mapFailed && (
          <p className="map-position">中心 {camera.lat.toFixed(4)}° N，{camera.lng.toFixed(4)}° E　縮放 {camera.zoom.toFixed(1)}</p>
        )}
      </section>
    </main>
  );
}

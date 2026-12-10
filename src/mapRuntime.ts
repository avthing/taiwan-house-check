/**
 * 地圖 runtime（Phase 2 步驟 1，自 TaipeiMap.tsx 抽出）：
 * MapLibre Map 建立、PMTiles 協定註冊、事件綁定與銷毀。
 *
 * 元件擁有 state，runtime 只透過 refs 與 callbacks 操作地圖與標記；
 * 單城切換行為原樣保留（地圖實例在 basemapUrl 變化時重建）。
 * 注意：底圖 sprite 固定 light（protomaps `namedTheme('light')`），
 * 深色底圖啟用時需另行處理（見 Phase 1 回報）。
 */
import { Map as MapLibreMap, NavigationControl, addProtocol, removeProtocol } from 'maplibre-gl';
import type { Marker, Popup, StyleSpecification } from 'maplibre-gl';
import { Protocol } from 'pmtiles';
import { layers as protomapsLayers, namedTheme } from 'protomaps-themes-base';
import type { Dispatch, RefObject, SetStateAction } from 'react';
import { registerBuildingIconsOnMap } from './buildingIconSprites';
import type { BuildingPointProperties } from './buildingPointsTypes';
import { PRICE_POINTS_LABEL_MIN_ZOOM } from './buildingPointsTypes';
import { getCityConfig } from './cityConfig';
import { DISTRICT_CARD_MAX_ZOOM, DISTRICT_CARD_MIN_ZOOM } from './districtCardConfig';
import { reduceLayerLoadSignal, sourceIdForLayerId } from './layerLoading';
import type { LayerLoadStateMap } from './layerLoading';
import { registerPoiIconsOnMap } from './poiIconSprites';

/** 以 PMTiles 底圖 URL 建立 MapLibre style（Protomaps 淺色主題）。 */
export function createBasemapStyle(url: string): StyleSpecification {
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
    layers: protomapsLayers('basemap', namedTheme('light'), { lang: 'zh-Hant' }),
  };
}

export type MapRuntimeRefs = {
  container: RefObject<HTMLDivElement | null>;
  map: RefObject<MapLibreMap | null>;
  mapLoaded: RefObject<boolean>;
  cityId: RefObject<string>;
  districtMarkers: RefObject<{ marker: Marker; button: HTMLButtonElement; district: string }[]>;
  buildingMarkers: RefObject<
    Map<string, { marker: Marker; button: HTMLButtonElement; props: BuildingPointProperties }>
  >;
  searchMarker: RefObject<Marker | null>;
  locationMarker: RefObject<Marker | null>;
  poiPopup: RefObject<Popup | null>;
  poiEventsBound: RefObject<Set<string>>;
  loadedPoiUrls: RefObject<Map<string, string>>;
  loadedFloodUrl: RefObject<string | null>;
  loadedPriceUrl: RefObject<string | null>;
  loadedBoundaryUrl: RefObject<string | null>;
  clusterEventsBound: RefObject<boolean>;
  iconEventsBound: RefObject<boolean>;
  hoveredIconFeatureId: RefObject<number | null>;
  locationModeArmed: RefObject<boolean>;
  enterLocationScore: RefObject<(lng: number, lat: number, label: string | null) => void>;
  syncPricePointsViewport: RefObject<() => Promise<void>>;
  trackedLayerIds: RefObject<Set<string>>;
};

export type MapRuntimeActions = {
  setMapFailed: (failed: boolean) => void;
  setMapLoaded: (loaded: boolean) => void;
  setCamera: (camera: { lng: number; lat: number; zoom: number }) => void;
  setLayerLoadStates: Dispatch<SetStateAction<LayerLoadStateMap>>;
  bumpMapReadyTick: () => void;
};

/**
 * 建立地圖實例並綁定事件；回傳的清理函式負責移除標記、解綁協定與銷毀地圖。
 * 與原 useEffect 行為一致：container 不存在時不建立；建立失敗時標記
 * mapFailed 並移除已註冊的 PMTiles 協定。
 */
export function mountMapRuntime(
  refs: MapRuntimeRefs,
  actions: MapRuntimeActions,
  basemapUrl: string | undefined,
): () => void {
  if (!refs.container.current) return () => {};

  let instance: MapLibreMap;
  try {
    const style: StyleSpecification = basemapUrl
      ? createBasemapStyle(basemapUrl)
      : { version: 8, sources: {}, layers: [] };
    if (basemapUrl) addProtocol('pmtiles', new Protocol().tile);
    const initialCity = getCityConfig(refs.cityId.current);
    instance = new MapLibreMap({
      container: refs.container.current,
      center: initialCity.center,
      zoom: initialCity.defaultZoom,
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
    actions.setMapFailed(true);
    return () => {};
  }

  refs.map.current = instance;
  refs.mapLoaded.current = false;
  actions.setMapLoaded(false);
  refs.clusterEventsBound.current = false;
  refs.iconEventsBound.current = false;
  refs.hoveredIconFeatureId.current = null;
  refs.loadedFloodUrl.current = null;
  refs.loadedPriceUrl.current = null;
  refs.loadedBoundaryUrl.current = null;
  refs.poiEventsBound.current.clear();
  refs.loadedPoiUrls.current.clear();
  instance.addControl(new NavigationControl({ showCompass: false }), 'top-right');
  // 位置評分模式：啟用時地圖任意點選都設定評分點（建物／POI 的圖層點擊在此模式下由各自 handler 讓位）；
  // 未啟用時本 handler 不動作，建物點選維持既有行為。
  instance.on('click', (ev) => {
    if (!refs.locationModeArmed.current) return;
    refs.enterLocationScore.current(ev.lngLat.lng, ev.lngLat.lat, null);
  });
  instance.on('moveend', () => {
    const { lng, lat } = instance.getCenter();
    actions.setCamera({ lng, lat, zoom: instance.getZoom() });
    void refs.syncPricePointsViewport.current();
  });
  instance.on('zoom', () => {
    const z = instance.getZoom();
    const shouldFade = z < DISTRICT_CARD_MIN_ZOOM || z >= DISTRICT_CARD_MAX_ZOOM;
    for (const item of refs.districtMarkers.current) {
      item.button.classList.toggle('is-faded', shouldFade);
    }
    // 縮出 zoom 16 時即時清掉價格標籤，避免縮放瞬間殘留
    if (z < PRICE_POINTS_LABEL_MIN_ZOOM && refs.buildingMarkers.current.size > 0) {
      for (const item of refs.buildingMarkers.current.values()) item.marker.remove();
      refs.buildingMarkers.current.clear();
    }
  });
  // 圖層載入狀態：以 sourcedata 事件的 isSourceLoaded 欄位為準（該 source 的
  // GeoJSON／目前視窗所需 raster 圖磚全部載完才為 true）；tile errored 或帶
  // sourceId 的 error 事件則把該圖層標為失敗，讓指示停下並顯示重試。
  instance.on('sourcedata', (e) => {
    actions.setLayerLoadStates((prev) =>
      reduceLayerLoadSignal(prev, {
        type: 'sourcedata',
        event: {
          sourceId: e.sourceId,
          isSourceLoaded: e.isSourceLoaded,
          tile: e.tile ? { state: e.tile.state } : undefined,
        },
        knownLayerIds: refs.trackedLayerIds.current,
      }),
    );
  });
  instance.on('error', (e) => {
    const sourceId = (e as { sourceId?: string }).sourceId;
    if (!sourceId) return;
    actions.setLayerLoadStates((prev) =>
      reduceLayerLoadSignal(prev, {
        type: 'mapError',
        event: { sourceId },
        knownLayerIds: refs.trackedLayerIds.current,
      }),
    );
  });
  // 保底同步：地圖 idle 時若某圖層的 source 已報告載入完成，清掉殘留的 loading。
  instance.on('idle', () => {
    if (typeof instance.isSourceLoaded !== 'function') return;
    actions.setLayerLoadStates((prev) => {
      let next = prev;
      for (const layerId of Object.keys(prev)) {
        if (prev[layerId] === 'loading' && instance.isSourceLoaded(sourceIdForLayerId(layerId))) {
          next = reduceLayerLoadSignal(next, { type: 'clear', layerId });
        }
      }
      return next;
    });
  });
  instance.on('load', () => {
    registerBuildingIconsOnMap(instance);
    registerPoiIconsOnMap(instance);
    refs.mapLoaded.current = true;
    actions.setMapLoaded(true);
    actions.bumpMapReadyTick();
  });

  // 開發模式專用：Playwright 冒煙測試以此驗證條件找房編號打點
  // （source／圖層存在與否、座標投影）。正式建置不掛載。
  if (import.meta.env.DEV) {
    (window as unknown as { __thcMap?: MapLibreMap }).__thcMap = instance;
  }

  return () => {
    for (const item of refs.districtMarkers.current) item.marker.remove();
    refs.districtMarkers.current = [];
    for (const item of refs.buildingMarkers.current.values()) item.marker.remove();
    refs.buildingMarkers.current.clear();
    refs.searchMarker.current?.remove();
    refs.searchMarker.current = null;
    refs.locationMarker.current?.remove();
    refs.locationMarker.current = null;
    refs.poiPopup.current?.remove();
    refs.poiPopup.current = null;
    refs.poiEventsBound.current.clear();
    refs.loadedPoiUrls.current.clear();
    refs.mapLoaded.current = false;
    refs.clusterEventsBound.current = false;
    refs.iconEventsBound.current = false;
    refs.hoveredIconFeatureId.current = null;
    refs.map.current = null;
    instance.remove();
    if (import.meta.env.DEV) {
      const win = window as unknown as { __thcMap?: MapLibreMap };
      if (win.__thcMap === instance) delete win.__thcMap;
    }
    if (basemapUrl) removeProtocol('pmtiles');
  };
}

/**
 * 疊加圖層同步（Phase 2 步驟 2，自 TaipeiMap.tsx 抽出）：
 * 區界、WMS、淹水潛勢、實價淡色區塊著色、靜態 POI 的 source／layer
 * 建立、更新、顯隱與透明度同步，以及疊加順序維護。
 *
 * 行為差異刻意保留，不抹平：
 * - 區均價「卡片開啟」與「區塊著色」是兩個條件：區塊著色 fill 只有在
 *   圖層啟用（enabled）且勾選「區塊著色」（showPriceFill）時才顯示
 *   （fillVisible = enabled && showPriceFill）。
 * - POI 與建物重疊時的點擊優先序：POI click handler 先查
 *   overlay-price-points-icons 圖層在該點有無已渲染的建物，有則讓位、
 *   不開設施 Popup；位置評分模式下亦不開 Popup。
 */
import { Popup } from 'maplibre-gl';
import type { GeoJSONSource, Map as MapLibreMap } from 'maplibre-gl';
import type { RefObject } from 'react';
import type { LayerEntry } from './layerTypes';
import { sourceIdForLayerId } from './layerLoading';
import { DENSE_POI_LAYER_IDS, POI_MIN_ZOOM, isPoiLayerId, registerPoiIconsOnMap } from './poiIconSprites';

/** WMS raster 切片尺寸（512px 可減少 4 倍上游請求次數）。 */
const WMS_TILE_SIZE = 512;

/** 疊加圖層顯示順序（由底層到頂層）。 */
const OVERLAY_Z_ORDER = [
  'district-price-fill',
  'school-zones',
  'soil-liquefaction',
  'fault-sensitive-zone',
  'flood-potential',
  'debris-flow',
  'landslide-sensitive-zone',
  'district-boundary',
  'district-highlight',
  'active-fault',
  'school-labels',
  'poi-layers',
  'focus-circles',
  'price-points-clusters',
  'price-points-icons',
] as const;

import { SCHOOL_LAYER_IDS, defaultOpacityFor } from './layerDefaults';
import { districtPriceFillColorExpression } from './districtPriceTiers';
import type { DistrictPriceTiers } from './districtPriceTiers';

export function buildWmsTileTemplate(dataUrl: string): string {
  const url = new URL(dataUrl, window.location.origin);
  const params = new URLSearchParams(url.search);
  if (!params.has('SERVICE')) params.set('SERVICE', 'WMS');
  if (!params.has('VERSION')) params.set('VERSION', '1.3.0');
  if (!params.has('REQUEST')) params.set('REQUEST', 'GetMap');
  if (!params.has('STYLES')) params.set('STYLES', '');
  if (!params.has('CRS')) params.set('CRS', 'EPSG:3857');
  params.set('WIDTH', String(WMS_TILE_SIZE));
  params.set('HEIGHT', String(WMS_TILE_SIZE));
  if (!params.has('FORMAT')) params.set('FORMAT', 'image/png');
  if (!params.has('TRANSPARENT')) params.set('TRANSPARENT', 'TRUE');
  params.delete('BBOX');
  return `${url.origin}${url.pathname}?${params.toString()}&BBOX={bbox-epsg-3857}`;
}

export type OverlaySyncContext = {
  manifestLayers: LayerEntry[];
  enabledLayerIds: Set<string>;
  /** 「區塊著色」勾選（只影響 district-price fill，不影響區均價卡片）。 */
  showPriceFill: boolean;
  /** 行政區均價在地化級距（依該市區均價五分位，與圖例同源）；null＝資料未載入。 */
  districtPriceTiers: DistrictPriceTiers | null;
  opacities: Record<string, number>;
  selectedScenarios: Record<string, string>;
  priceLayerDataUrl: string | null;
  loadedBoundaryUrl: RefObject<string | null>;
  loadedFloodUrl: RefObject<string | null>;
  loadedPriceUrl: RefObject<string | null>;
  loadedPoiUrls: RefObject<Map<string, string>>;
  poiEventsBound: RefObject<Set<string>>;
  poiPopup: RefObject<Popup | null>;
  locationModeArmed: RefObject<boolean>;
  markLayerLoading: (layerId: string) => void;
  clearLayerLoad: (layerId: string) => void;
  /** 上游 WMS 判定失效、改用自有向量資料顯示的圖層 ID（見 wmsHealth.ts）。 */
  wmsFallbackLayerIds?: ReadonlySet<string>;
};

/** 以 MapLibre 自己的 isSourceLoaded() 對帳載入狀態（事件漏接時的保底）。 */
function syncLoadFromSource(
  instance: MapLibreMap,
  ctx: OverlaySyncContext,
  layerId: string,
): void {
  if (typeof instance.isSourceLoaded !== 'function') return;
  if (instance.isSourceLoaded(sourceIdForLayerId(layerId))) ctx.clearLayerLoad(layerId);
  else ctx.markLayerLoading(layerId);
}

function syncDistrictBoundary(instance: MapLibreMap, ctx: OverlaySyncContext): void {
  const boundaryLayer = ctx.manifestLayers.find((l) => l.id === 'district-boundary');
  const boundaryUrl = boundaryLayer?.dataUrl ?? ctx.priceLayerDataUrl;
  const boundaryEnabled = ctx.enabledLayerIds.has('district-boundary');
  if (!boundaryUrl) return;

  const fullBoundaryUrl = new URL(boundaryUrl, window.location.origin).href;
  if (!instance.getSource('src-district-boundary')) {
    ctx.loadedBoundaryUrl.current = fullBoundaryUrl;
    instance.addSource('src-district-boundary', { type: 'geojson', data: fullBoundaryUrl });
    instance.addLayer({
      id: 'overlay-district-boundary-line',
      type: 'line',
      source: 'src-district-boundary',
      paint: {
        'line-color': '#4a6b82',
        'line-width': 2.5,
        'line-opacity': 0.9,
      },
    });
    instance.addLayer({
      id: 'overlay-district-highlight-fill',
      type: 'fill',
      source: 'src-district-boundary',
      filter: ['==', ['get', 'district'], ''],
      paint: {
        'fill-color': '#0284c7',
        'fill-opacity': 0.14,
      },
    });
    instance.addLayer({
      id: 'overlay-district-highlight-line',
      type: 'line',
      source: 'src-district-boundary',
      filter: ['==', ['get', 'district'], ''],
      paint: {
        'line-color': '#0284c7',
        'line-width': 4.5,
        'line-opacity': 1,
      },
    });
  } else if (ctx.loadedBoundaryUrl.current !== fullBoundaryUrl) {
    ctx.loadedBoundaryUrl.current = fullBoundaryUrl;
    (instance.getSource('src-district-boundary') as GeoJSONSource).setData(fullBoundaryUrl);
    if (boundaryEnabled) ctx.markLayerLoading('district-boundary');
  } else if (boundaryEnabled) {
    syncLoadFromSource(instance, ctx, 'district-boundary');
  }

  if (!boundaryEnabled) ctx.clearLayerLoad('district-boundary');

  if (instance.getLayer('overlay-district-boundary-line')) {
    instance.setLayoutProperty('overlay-district-boundary-line', 'visibility', boundaryEnabled ? 'visible' : 'none');
  }
}

/** 1. WMS 疊圖（活動斷層、斷層敏感區、土壤液化）。 */
/** WMS 降級備援圖層（自有 GeoJSON）的 source／layer ID；source 刻意不用 `src-<layerId>`，避免與光柵 source 衝突。 */
function fallbackIds(layerId: string) {
  return { sourceId: `src-${layerId}-fallback`, fillId: `overlay-${layerId}-fallback-fill` };
}

/**
 * WMS 失效時的備援：以 scoringDataUrl 的自有 GeoJSON 畫面圖層，顏色對應圖例（高紅／中黃／低綠，none 不畫）。
 * active＝目前應顯示備援；其餘情況只負責隱藏已建立的備援圖層。資料在首次需要時才載入。
 */
function syncWmsFallbackLayer(
  instance: MapLibreMap,
  ctx: OverlaySyncContext,
  layer: LayerEntry,
  active: boolean,
): void {
  const { sourceId, fillId } = fallbackIds(layer.id);
  const url = typeof layer.scoringDataUrl === 'string' ? layer.scoringDataUrl : null;
  const visible = active && Boolean(url) && ctx.enabledLayerIds.has(layer.id);
  const opacity = ctx.opacities[layer.id] ?? defaultOpacityFor(layer.id);

  if (visible && url && !instance.getSource(sourceId)) {
    instance.addSource(sourceId, { type: 'geojson', data: new URL(url, window.location.origin).href });
    instance.addLayer({
      id: fillId,
      type: 'fill',
      source: sourceId,
      paint: {
        'fill-color': ['match', ['get', 'level'], 'high', '#e53935', 'medium', '#fdd835', 'low', '#43a047', '#000000'],
        'fill-opacity': ['match', ['get', 'level'], 'high', opacity, 'medium', opacity, 'low', opacity, 0],
      },
    });
  }
  if (instance.getLayer(fillId)) {
    instance.setLayoutProperty(fillId, 'visibility', visible ? 'visible' : 'none');
    instance.setPaintProperty(fillId, 'fill-opacity', ['match', ['get', 'level'], 'high', opacity, 'medium', opacity, 'low', opacity, 0]);
  }
}

/** suppressed＝改走備援，光柵層一律視為關閉（隱藏、不再請求圖磚）。 */
function syncWmsLayer(instance: MapLibreMap, ctx: OverlaySyncContext, layer: LayerEntry, suppressed = false): void {
  if (!layer.dataUrl) return;
  const enabled = ctx.enabledLayerIds.has(layer.id) && !suppressed;
  const opacity = ctx.opacities[layer.id] ?? defaultOpacityFor(layer.id);
  const sourceId = `src-${layer.id}`;
  const mapLayerId = `overlay-${layer.id}`;
  if (!instance.getSource(sourceId) && enabled) {
    instance.addSource(sourceId, {
      type: 'raster',
      tiles: [buildWmsTileTemplate(layer.dataUrl)],
      tileSize: WMS_TILE_SIZE,
    });
    instance.addLayer({
      id: mapLayerId,
      type: 'raster',
      source: sourceId,
      paint: { 'raster-opacity': opacity },
    });
    // WMS 圖磚載入較慢（土壤液化尤甚）：加入當下先標 loading，
    // 真正完成由 sourcedata 的 isSourceLoaded 欄位清除。
    ctx.markLayerLoading(layer.id);
  } else if (enabled) {
    syncLoadFromSource(instance, ctx, layer.id);
  }
  if (!enabled) ctx.clearLayerLoad(layer.id);
  if (instance.getLayer(mapLayerId)) {
    instance.setLayoutProperty(mapLayerId, 'visibility', enabled ? 'visible' : 'none');
    instance.setPaintProperty(mapLayerId, 'raster-opacity', opacity);
  }
}

/** 2. 淹水潛勢（依降雨情境切換靜態 GeoJSON）。 */
function syncFloodLayer(instance: MapLibreMap, ctx: OverlaySyncContext, layer: LayerEntry): void {
  const enabled = ctx.enabledLayerIds.has(layer.id);
  const opacity = ctx.opacities[layer.id] ?? defaultOpacityFor(layer.id);
  const activeScenarioId = ctx.selectedScenarios[layer.id] ?? layer.scenarios?.[0]?.id;
  const activeScenario = layer.scenarios?.find((s) => s.id === activeScenarioId) ?? layer.scenarios?.[0];
  const targetUrl = activeScenario?.dataUrl ?? layer.dataUrl;
  const sourceId = 'src-flood-potential';
  const fillId = 'overlay-flood-potential-fill';
  const lineId = 'overlay-flood-potential-line';

  if (targetUrl) {
    const fullUrl = new URL(targetUrl, window.location.origin).href;
    if (!instance.getSource(sourceId) && enabled) {
      ctx.loadedFloodUrl.current = fullUrl;
      instance.addSource(sourceId, { type: 'geojson', data: fullUrl });
      ctx.markLayerLoading(layer.id);
      instance.addLayer({
        id: fillId,
        type: 'fill',
        source: sourceId,
        paint: {
          'fill-color': [
            'step',
            ['coalesce', ['get', 'minDepthCm'], 15],
            '#90caf9',
            30, '#42a5f5',
            50, '#1e88e5',
            100, '#5e35b1',
            200, '#311b92',
          ],
          'fill-opacity': opacity,
        },
      });
      instance.addLayer({
        id: lineId,
        type: 'line',
        source: sourceId,
        paint: {
          'line-color': '#1565c0',
          'line-width': 0.75,
          'line-opacity': Math.min(1, opacity + 0.15),
        },
      });
    } else if (instance.getSource(sourceId) && ctx.loadedFloodUrl.current !== fullUrl) {
      ctx.loadedFloodUrl.current = fullUrl;
      (instance.getSource(sourceId) as GeoJSONSource).setData(fullUrl);
      if (enabled) ctx.markLayerLoading(layer.id);
    } else if (enabled) {
      syncLoadFromSource(instance, ctx, layer.id);
    }
  }

  if (!enabled) ctx.clearLayerLoad(layer.id);

  if (instance.getLayer(fillId)) {
    instance.setLayoutProperty(fillId, 'visibility', enabled ? 'visible' : 'none');
    instance.setPaintProperty(fillId, 'fill-opacity', opacity);
  }
  if (instance.getLayer(lineId)) {
    instance.setLayoutProperty(lineId, 'visibility', enabled ? 'visible' : 'none');
    instance.setPaintProperty(lineId, 'line-opacity', Math.min(1, opacity + 0.15));
  }
}

/** 2b. 靜態面圖層（土石流潛勢溪流影響範圍、地質敏感區）：依屬性分級著色。 */
function syncStaticPolygonLayer(instance: MapLibreMap, ctx: OverlaySyncContext, layer: LayerEntry): void {
  if (!layer.dataUrl) return;
  const enabled = ctx.enabledLayerIds.has(layer.id);
  const opacity = ctx.opacities[layer.id] ?? defaultOpacityFor(layer.id);
  const fullUrl = new URL(layer.dataUrl, window.location.origin).href;
  const sourceId = `src-${layer.id}`;
  const fillId = `overlay-${layer.id}-fill`;
  const lineId = `overlay-${layer.id}-line`;

  if (!instance.getSource(sourceId) && enabled) {
    // loadedPoiUrls 兼作靜態 GeoJSON 圖層的已載入 URL 登記（與 POI 相同 key 規則：layer.id → URL）。
    ctx.loadedPoiUrls.current.set(layer.id, fullUrl);
    instance.addSource(sourceId, { type: 'geojson', data: fullUrl });
    ctx.markLayerLoading(layer.id);
    instance.addLayer({
      id: fillId,
      type: 'fill',
      source: sourceId,
      paint: {
        // 土石流依 Risk 分級著色（高 #c62828／中 #ef6c00／低 #fdd835）；敏感區單一填色（紫）。
        'fill-color': layer.id === 'debris-flow'
          ? ['match', ['get', 'risk'], 'high', '#c62828', 'medium', '#ef6c00', 'low', '#fdd835', '#9e9e9e']
          : '#7b1fa2',
        'fill-opacity': opacity,
      },
    });
    instance.addLayer({
      id: lineId,
      type: 'line',
      source: sourceId,
      paint: {
        'line-color': layer.id === 'debris-flow'
          ? ['match', ['get', 'risk'], 'high', '#7f0000', 'medium', '#bf360c', 'low', '#f9a825', '#616161']
          : '#4a148c',
        'line-width': 1,
        'line-opacity': Math.min(1, opacity + 0.15),
      },
    });
  } else if (instance.getSource(sourceId) && ctx.loadedPoiUrls.current.get(layer.id) !== fullUrl) {
    ctx.loadedPoiUrls.current.set(layer.id, fullUrl);
    (instance.getSource(sourceId) as GeoJSONSource).setData(fullUrl);
    if (enabled) ctx.markLayerLoading(layer.id);
  } else if (enabled) {
    syncLoadFromSource(instance, ctx, layer.id);
  }

  if (!enabled) ctx.clearLayerLoad(layer.id);

  if (instance.getLayer(fillId)) {
    instance.setLayoutProperty(fillId, 'visibility', enabled ? 'visible' : 'none');
    instance.setPaintProperty(fillId, 'fill-opacity', opacity);
  }
  if (instance.getLayer(lineId)) {
    instance.setLayoutProperty(lineId, 'visibility', enabled ? 'visible' : 'none');
    instance.setPaintProperty(lineId, 'line-opacity', Math.min(1, opacity + 0.15));
  }
}

/** 3. 實價區級淡色區塊著色（預設關閉，僅在勾選「區塊著色」時顯示）。 */
function syncDistrictPriceFill(instance: MapLibreMap, ctx: OverlaySyncContext, layer: LayerEntry): void {
  if (!layer.dataUrl) return;
  const enabled = ctx.enabledLayerIds.has(layer.id);
  const opacity = ctx.opacities[layer.id] ?? defaultOpacityFor(layer.id);
  const fullUrl = new URL(layer.dataUrl, window.location.origin).href;
  const sourceId = 'src-district-price';
  const fillId = 'overlay-district-price-fill';
  const fillVisible = enabled && ctx.showPriceFill;

  if (!instance.getSource(sourceId) && fillVisible) {
    ctx.loadedPriceUrl.current = fullUrl;
    instance.addSource(sourceId, { type: 'geojson', data: fullUrl });
    ctx.markLayerLoading(layer.id);
    instance.addLayer({
      id: fillId,
      type: 'fill',
      source: sourceId,
      paint: {
        // 切點依該市區均價五分位在地化，與圖例共用同一組（districtPriceTiers.ts）。
        'fill-color': districtPriceFillColorExpression(ctx.districtPriceTiers) as never,
        'fill-opacity': opacity,
      },
    });
  } else if (instance.getSource(sourceId) && ctx.loadedPriceUrl.current !== fullUrl) {
    ctx.loadedPriceUrl.current = fullUrl;
    (instance.getSource(sourceId) as GeoJSONSource).setData(fullUrl);
    if (fillVisible) ctx.markLayerLoading(layer.id);
  } else if (fillVisible) {
    syncLoadFromSource(instance, ctx, layer.id);
  }

  if (!fillVisible) ctx.clearLayerLoad(layer.id);

  if (instance.getLayer(fillId)) {
    instance.setLayoutProperty(fillId, 'visibility', fillVisible ? 'visible' : 'none');
    instance.setPaintProperty(fillId, 'fill-opacity', opacity);
    // 切換城市／資料到達後切點重算，填色與圖例同步更新。
    instance.setPaintProperty(fillId, 'fill-color', districtPriceFillColorExpression(ctx.districtPriceTiers) as never);
  }
}

/** 4. 靜態公共設施點位 POI（zoom < 13 隱藏、zoom ≥ 13 各類別專屬 pictogram 圖示）。 */
function syncPoiLayer(instance: MapLibreMap, ctx: OverlaySyncContext, layer: LayerEntry): void {
  if (!layer.dataUrl) return;
  const enabled = ctx.enabledLayerIds.has(layer.id);
  const opacity = ctx.opacities[layer.id] ?? defaultOpacityFor(layer.id);
  const fullUrl = new URL(layer.dataUrl, window.location.origin).href;
  const sourceId = `src-${layer.id}`;
  const iconsId = `overlay-${layer.id}-icons`;

  const bindPoiEvents = (mapLayerId: string) => {
    if (ctx.poiEventsBound.current.has(mapLayerId) || typeof instance.on !== 'function') return;
    ctx.poiEventsBound.current.add(mapLayerId);
    instance.on('mouseenter', mapLayerId, () => { instance.getCanvas().style.cursor = 'pointer'; });
    instance.on('mouseleave', mapLayerId, () => { instance.getCanvas().style.cursor = ''; });
    instance.on('click', mapLayerId, (ev) => {
      if (ctx.locationModeArmed.current) return; // 位置評分模式：不開設施 Popup
      // MapLibre 底層的點位也會收到點擊，重疊時優先開啟畫在上方的建物。
      const buildingLayerId = 'overlay-price-points-icons';
      if (instance.getLayer(buildingLayerId) &&
        instance.queryRenderedFeatures(ev.point, { layers: [buildingLayerId] }).length > 0) return;
      const feat = ev.features?.[0];
      const props = feat?.properties as Record<string, unknown> | undefined;
      const geom = feat?.geometry;
      if (!props || !geom || geom.type !== 'Point' || typeof Popup !== 'function') return;
      const coords = geom.coordinates as [number, number];
      const name = typeof props.name === 'string' && props.name.trim() ? props.name.trim() : '公共設施';
      const subcategory = typeof props.subcategory === 'string' && props.subcategory.trim() ? props.subcategory.trim() : '';
      const sourceText = typeof props.source === 'string' && props.source.trim() ? props.source.trim() : '';
      const updatedAt = typeof props.updatedAt === 'string' && props.updatedAt.trim() ? props.updatedAt.trim() : '';

      const popupEl = document.createElement('div');
      popupEl.className = 'poi-popup-content';

      const headerEl = document.createElement('div');
      headerEl.className = 'poi-popup-header';
      const titleEl = document.createElement('strong');
      titleEl.className = 'poi-popup-title';
      titleEl.textContent = name;
      headerEl.append(titleEl);
      if (subcategory) {
        const badgeEl = document.createElement('span');
        badgeEl.className = 'poi-popup-badge';
        badgeEl.textContent = subcategory;
        headerEl.append(badgeEl);
      }
      popupEl.append(headerEl);

      const metaEl = document.createElement('dl');
      metaEl.className = 'poi-popup-meta';
      if (sourceText) {
        const dt = document.createElement('dt');
        dt.textContent = '來源';
        const dd = document.createElement('dd');
        dd.textContent = sourceText;
        metaEl.append(dt, dd);
      }
      if (updatedAt) {
        const dt = document.createElement('dt');
        dt.textContent = '更新日期';
        const dd = document.createElement('dd');
        dd.textContent = updatedAt;
        metaEl.append(dt, dd);
      }
      if (metaEl.childNodes.length > 0) popupEl.append(metaEl);

      ctx.poiPopup.current?.remove();
      ctx.poiPopup.current = new Popup({ offset: 14, closeButton: true, closeOnClick: true, maxWidth: '280px' })
        .setLngLat(coords)
        .setDOMContent(popupEl)
        .addTo(instance);
    });
  };

  if (!instance.getSource(sourceId) && enabled) {
    registerPoiIconsOnMap(instance);
    ctx.loadedPoiUrls.current.set(layer.id, fullUrl);
    instance.addSource(sourceId, { type: 'geojson', data: fullUrl });
    ctx.markLayerLoading(layer.id);
    const allowOverlap = !DENSE_POI_LAYER_IDS.has(layer.id);
    instance.addLayer({
      id: iconsId,
      type: 'symbol',
      source: sourceId,
      minzoom: POI_MIN_ZOOM,
      layout: {
        'icon-image': ['concat', 'poi-', ['coalesce', ['get', 'iconKey'], 'park']],
        'icon-size': ['interpolate', ['linear'], ['zoom'], 13, 1.0, 15, 1.4, 17, 1.75],
        'icon-allow-overlap': allowOverlap,
        'icon-ignore-placement': false,
        'icon-padding': 2,
      },
      paint: {
        'icon-opacity': opacity,
      },
    });
    bindPoiEvents(iconsId);
  } else if (instance.getSource(sourceId) && ctx.loadedPoiUrls.current.get(layer.id) !== fullUrl) {
    ctx.loadedPoiUrls.current.set(layer.id, fullUrl);
    (instance.getSource(sourceId) as GeoJSONSource).setData(fullUrl);
    if (enabled) ctx.markLayerLoading(layer.id);
  } else if (enabled) {
    syncLoadFromSource(instance, ctx, layer.id);
  }

  if (!enabled) ctx.clearLayerLoad(layer.id);

  if (instance.getLayer(iconsId)) {
    instance.setLayoutProperty(iconsId, 'visibility', enabled ? 'visible' : 'none');
    instance.setPaintProperty(iconsId, 'icon-opacity', opacity);
  }
}

/** 學區分區配色（`value` 0–7）；只用來區分相鄰區塊，沒有高低之分。 */
const SCHOOL_ZONE_COLORS = ['#4e79a7', '#f28e2b', '#59a14f', '#b07aa1', '#edc948', '#76b7b2', '#e15759', '#9c755f'];
// shortcut: 資料契約沒有學年度欄位，換年度資料時要一起改這裡與圖例文字。
const SCHOOL_YEAR = '115';
const schoolPopups = new WeakMap<Popup, string>();

/** 點位／建物畫在學區色塊上方，重疊時讓給它們。 */
function hasPointFeatureAt(
  instance: MapLibreMap,
  ctx: OverlaySyncContext,
  point: Parameters<MapLibreMap['queryRenderedFeatures']>[0],
): boolean {
  const layers = [
    'overlay-price-points-icons',
    'overlay-price-points-clusters',
    'overlay-price-points-unclustered',
    'overlay-finder-results',
    ...ctx.manifestLayers.filter((l) => isPoiLayerId(l.id)).map((l) => `overlay-${l.id}-icons`),
  ].filter((id) => instance.getLayer(id));
  return layers.length > 0 && instance.queryRenderedFeatures(point, { layers }).length > 0;
}

function schoolPopupContent(props: Record<string, unknown>): HTMLDivElement {
  const root = document.createElement('div');
  root.className = 'poi-popup-content';
  const add = (parent: HTMLElement, tag: string, className: string, text: string) => {
    const el = document.createElement(tag);
    el.className = className;
    el.textContent = text;
    parent.append(el);
    return el;
  };
  const header = add(root, 'div', 'poi-popup-header', '');
  add(header, 'strong', 'poi-popup-title', String(props.label || '僅自由學區'));
  if (props.needsConfirm === true) add(header, 'span', 'poi-popup-badge', '需確認');
  const meta = add(root, 'dl', 'poi-popup-meta', '');
  const freeLabel = typeof props.freeLabel === 'string' ? props.freeLabel : '';
  for (const [term, value] of [['自由學區', freeLabel], ['學年度', SCHOOL_YEAR]]) {
    if (!value) continue;
    add(meta, 'dt', '', term);
    add(meta, 'dd', '', value);
  }
  add(root, 'div', '', '分區由門牌推算，僅為示意');
  return root;
}

/**
 * 學區圖層（zone 色塊、boundary 交界線、name 校名）。兩個 id 每次都同步，
 * 目前城市 manifest 沒有該圖層時隱藏上一個城市留下的圖面。
 * 校名層取名 `overlay-<id>`，讓既有的重試流程能一併移除。
 */
function syncSchoolLayer(instance: MapLibreMap, ctx: OverlaySyncContext, layerId: string): void {
  const dataUrl = ctx.manifestLayers.find((l) => l.id === layerId)?.dataUrl;
  const enabled = Boolean(dataUrl) && ctx.enabledLayerIds.has(layerId);
  const opacity = ctx.opacities[layerId] ?? defaultOpacityFor(layerId);
  const sourceId = sourceIdForLayerId(layerId);
  const fillId = `overlay-${layerId}-fill`;
  const lineId = `overlay-${layerId}-line`;
  const labelId = `overlay-${layerId}`;
  const fullUrl = dataUrl ? new URL(dataUrl, window.location.origin).href : null;

  if (fullUrl && enabled && !instance.getSource(sourceId)) {
    ctx.loadedPoiUrls.current.set(layerId, fullUrl);
    instance.addSource(sourceId, { type: 'geojson', data: fullUrl });
    ctx.markLayerLoading(layerId);
    instance.addLayer({
      id: fillId,
      type: 'fill',
      source: sourceId,
      filter: ['==', ['get', 'kind'], 'zone'],
      paint: {
        'fill-color': ['match', ['get', 'value'], ...SCHOOL_ZONE_COLORS.flatMap((color, i) => [i, color]), '#9e9e9e'] as never,
        'fill-opacity': opacity,
      },
    });
    instance.addLayer({
      id: lineId,
      type: 'line',
      source: sourceId,
      filter: ['==', ['get', 'kind'], 'boundary'],
      paint: {
        'line-color': '#4a3b78',
        'line-width': ['interpolate', ['linear'], ['zoom'], 11, 1, 15, 2.5],
        'line-opacity': 0.85,
      },
    });
    instance.addLayer({
      id: labelId,
      type: 'symbol',
      source: sourceId,
      filter: ['==', ['get', 'kind'], 'name'],
      layout: {
        'text-field': ['get', 'label'],
        // 底圖 glyphs（protomaps）提供的字型；中文字由 MapLibre 用本機字型繪製。
        'text-font': ['Noto Sans Medium'],
        'text-size': 13,
        'text-max-width': 10,
        // 全市視角下加大避讓範圍，只留大區塊的校名（資料已由大到小排序）。
        'text-padding': ['interpolate', ['linear'], ['zoom'], 11, 18, 14, 4],
      },
      paint: { 'text-color': '#2e2352', 'text-halo-color': '#ffffff', 'text-halo-width': 1.8 },
    });
    if (!ctx.poiEventsBound.current.has(fillId) && typeof instance.on === 'function') {
      ctx.poiEventsBound.current.add(fillId);
      instance.on('click', fillId, (ev) => {
        if (ctx.locationModeArmed.current) return;
        // HTML 標記（價格標籤、搜尋點）的點擊也會冒泡到地圖。
        if ((ev.originalEvent?.target as Element | null)?.closest?.('.maplibregl-marker')) return;
        if (hasPointFeatureAt(instance, ctx, ev.point)) return;
        const props = ev.features?.[0]?.properties;
        if (!props || typeof Popup !== 'function') return;
        ctx.poiPopup.current?.remove();
        const popup = new Popup({ closeButton: true, closeOnClick: true, maxWidth: '280px' })
          .setLngLat(ev.lngLat)
          .setDOMContent(schoolPopupContent(props))
          .addTo(instance);
        schoolPopups.set(popup, layerId);
        ctx.poiPopup.current = popup;
      });
    }
  } else if (fullUrl && instance.getSource(sourceId) && ctx.loadedPoiUrls.current.get(layerId) !== fullUrl) {
    ctx.loadedPoiUrls.current.set(layerId, fullUrl);
    (instance.getSource(sourceId) as GeoJSONSource).setData(fullUrl);
    if (enabled) ctx.markLayerLoading(layerId);
  } else if (enabled) {
    syncLoadFromSource(instance, ctx, layerId);
  }

  if (!enabled) {
    ctx.clearLayerLoad(layerId);
    const popup = ctx.poiPopup.current;
    if (popup && schoolPopups.get(popup) === layerId) {
      popup.remove();
      ctx.poiPopup.current = null;
    }
  }

  for (const id of [fillId, lineId, labelId]) {
    if (instance.getLayer(id)) instance.setLayoutProperty(id, 'visibility', enabled ? 'visible' : 'none');
  }
  if (instance.getLayer(fillId)) instance.setPaintProperty(fillId, 'fill-opacity', opacity);
}

/** 維持正確疊加順序（斷層線在面狀之上、POI 在建物圖示之下以保價格清晰）。 */
function maintainZOrder(instance: MapLibreMap, manifestLayers: LayerEntry[]): void {
  const orderedIds: string[] = [];
  for (const key of OVERLAY_Z_ORDER) {
    if (key === 'district-price-fill') orderedIds.push('overlay-district-price-fill');
    else if (key === 'school-zones') {
      for (const id of SCHOOL_LAYER_IDS) orderedIds.push(`overlay-${id}-fill`, `overlay-${id}-line`);
    }
    else if (key === 'school-labels') orderedIds.push(...SCHOOL_LAYER_IDS.map((id) => `overlay-${id}`));
    else if (key === 'flood-potential') orderedIds.push('overlay-flood-potential-fill', 'overlay-flood-potential-line');
    else if (key === 'debris-flow') orderedIds.push('overlay-debris-flow-fill', 'overlay-debris-flow-line');
    else if (key === 'landslide-sensitive-zone') orderedIds.push('overlay-landslide-sensitive-zone-fill', 'overlay-landslide-sensitive-zone-line');
    else if (key === 'district-boundary') orderedIds.push('overlay-district-boundary-line');
    else if (key === 'district-highlight') orderedIds.push('overlay-district-highlight-fill', 'overlay-district-highlight-line');
    else if (key === 'poi-layers') {
      for (const l of manifestLayers) {
        if (isPoiLayerId(l.id)) orderedIds.push(`overlay-${l.id}-icons`);
      }
    }
    else if (key === 'focus-circles') orderedIds.push('overlay-focus-circles-fill', 'overlay-focus-circles-line', 'overlay-focus-circles-label');
    else if (key === 'price-points-clusters') orderedIds.push('overlay-price-points-clusters', 'overlay-price-points-cluster-count', 'overlay-price-points-unclustered');
    else if (key === 'price-points-icons') orderedIds.push('overlay-price-points-hover-ring', 'overlay-price-points-icons', 'overlay-price-points-icon-hover');
    else if (key === 'soil-liquefaction') orderedIds.push('overlay-soil-liquefaction', 'overlay-soil-liquefaction-fallback-fill');
    else orderedIds.push(`overlay-${key}`);
  }
  for (const mapLayerId of orderedIds) {
    if (instance.getLayer(mapLayerId)) instance.moveLayer(mapLayerId);
  }
}

/**
 * 同步地圖上的疊加圖層（區界、高亮、實價淡色著色、WMS、淹水、POI）。
 * 由呼叫端在地圖已 load 後、每當 manifest／啟用圖層／透明度／情境／
 * 價格圖層 URL／mapReady／重試 tick 變化時呼叫。
 */
export function syncOverlayLayers(instance: MapLibreMap, ctx: OverlaySyncContext): void {
  syncDistrictBoundary(instance, ctx);
  for (const id of SCHOOL_LAYER_IDS) syncSchoolLayer(instance, ctx, id);

  for (const layer of ctx.manifestLayers) {
    if (layer.id === 'basemap' || layer.id === 'district-boundary' || layer.id === 'address-search' || layer.id === 'price-points' || layer.id === 'district-score') continue;
    // 1. WMS 疊圖（活動斷層、斷層敏感區、土壤液化）
    if (layer.serviceType === 'wms' && layer.dataUrl) {
      const useFallback = Boolean(ctx.wmsFallbackLayerIds?.has(layer.id)) && typeof layer.scoringDataUrl === 'string';
      syncWmsLayer(instance, ctx, layer, useFallback);
      if (typeof layer.scoringDataUrl === 'string') syncWmsFallbackLayer(instance, ctx, layer, useFallback);
      continue;
    }
    // 2. 淹水潛勢（依降雨情境切換靜態 GeoJSON）
    if (layer.id === 'flood-potential') {
      syncFloodLayer(instance, ctx, layer);
      continue;
    }
    // 2b. 靜態面圖層（土石流潛勢溪流影響範圍、地質敏感區）
    if ((layer.id === 'debris-flow' || layer.id === 'landslide-sensitive-zone') && layer.serviceType === 'static' && layer.dataUrl) {
      syncStaticPolygonLayer(instance, ctx, layer);
      continue;
    }
    // 3. 實價區級淡色區塊著色（預設關閉，僅在勾選「區塊著色」時顯示）
    if (layer.id === 'district-price' && layer.dataUrl) {
      syncDistrictPriceFill(instance, ctx, layer);
      continue;
    }
    // 4. 靜態公共設施點位 POI
    if (isPoiLayerId(layer.id) && layer.serviceType === 'static' && layer.dataUrl) {
      syncPoiLayer(instance, ctx, layer);
    }
  }

  maintainZOrder(instance, ctx.manifestLayers);
}

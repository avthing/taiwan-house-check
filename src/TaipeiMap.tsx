/// <reference types="vite/client" />

import { Map as MapLibreMap, Marker, NavigationControl, Popup, addProtocol, removeProtocol } from 'maplibre-gl';
import type { GeoJSONSource, LngLatLike, StyleSpecification } from 'maplibre-gl';
import { Protocol } from 'pmtiles';
import { layers as protomapsLayers, namedTheme } from 'protomaps-themes-base';
import { useCallback, useEffect, useMemo, useRef, useState } from 'react';
import { ActiveFilterBar } from './ActiveFilterBar';
import { AddressSearch } from './AddressSearch';
import type { SearchCandidate } from './addressNormalize';
import { getBuildingSpriteId, registerBuildingIconsOnMap } from './buildingIconSprites';
import { createBuildingPricePillElement, updateBuildingMarkerLabel, updateBuildingMarkerTooltipScore } from './BuildingMarker';
import { BuildingPriceDetail } from './BuildingPriceDetail';
import { LocationScorePanel } from './LocationScorePanel';
import type { LocationScorePoint, LocationScoreStatus } from './LocationScorePanel';
import {
  collectLocationMeasureInput,
  createLocationScorer,
  markUnavailableFactors,
} from './locationScore';
import type { LocationScorer } from './locationScore';
import { findDistrictAtPoint } from './locationMeasure';
import type { BoundaryFeatureCollection } from './locationMeasure';
import { applyTempleNimbyPreference, formatLivabilityTooltipSummary } from './livabilityScore';
import type { BuildingLivabilityScore } from './livabilityScore';
import { SettingsPanel } from './SettingsPanel';
import { useIncludeTempleNimby } from './scoringPreferences';
import {
  AGE_TIER_MAP,
  BUILDING_CATEGORY_MAP,
  MAX_VISIBLE_BUILDING_MARKERS,
  PRICE_POINTS_CLUSTER_MIN_ZOOM,
  PRICE_POINTS_ICON_MIN_ZOOM,
  PRICE_POINTS_LABEL_MIN_ZOOM,
  bboxIntersects,
  formatElevatorLabel,
  selectNonOverlappingLabelBuildings,
} from './buildingPointsTypes';
import type {
  BuildingPointFeature,
  BuildingPointProperties,
  BuildingPointsDistrictGeoJson,
  BuildingPointsIndex,
  PriceDisplayMode,
} from './buildingPointsTypes';
import { CITY_CONFIGS, DEFAULT_CITY_ID, getCityConfig } from './cityConfig';
import { CityLoadingOverlay } from './CityLoadingOverlay';
import { createDistrictMarkerElement } from './DistrictPriceCard';
import {
  DEFAULT_MAP_CENTER,
  DEFAULT_MAP_ZOOM,
  DISTRICT_CARD_MAX_ZOOM,
  DISTRICT_CARD_MIN_ZOOM,
  DRAWER_CATEGORY_STORAGE_KEY,
  DRAWER_DESKTOP_BREAKPOINT,
  DRAWER_STORAGE_KEY,
  prefersReducedMotion,
} from './districtCardConfig';
import type { DistrictCardData } from './districtCardConfig';
import { LayerPanel } from './LayerPanel';
import type { DistrictPriceSummary } from './LayerPanel';
import { loadingLayerIds, reduceLayerLoadSignal, sourceIdForLayerId } from './layerLoading';
import type { LayerLoadStateMap } from './layerLoading';
import { getLayerDisplayName, isPanelCategoryId } from './layerTypes';
import type { LayerEntry, LayerManifest, PanelCategoryId } from './layerTypes';
import {
  EMPTY_FOCUS_CIRCLES,
  buildFocusCirclesGeoJson,
  countFacilitiesWithinRadii,
  extractPointCoordinates,
} from './focusMode';
import type { LngLat, PoiRadiusSummary } from './focusMode';
import {
  DENSE_POI_LAYER_IDS,
  POI_MIN_ZOOM,
  isPoiLayerId,
  registerPoiIconsOnMap,
} from './poiIconSprites';
import { PriceFilterControls } from './PriceFilterControls';
import {
  createDefaultPriceFilter,
  filterBuildingFeatures,
  isPriceFilterActive,
  loadPriceFilterFromStorage,
  recomputeFilteredDistrictCards,
  savePriceFilterToStorage,
} from './priceFilter';
import type { PriceFilterState } from './priceFilter';
import { NimbyFilterControls } from './NimbyFilterControls';
import {
  buildNimbyMapFilter,
  loadNimbyDisplayFilterFromStorage,
  saveNimbyDisplayFilterToStorage,
} from './nimbyDisplayFilter';
import type { NimbyDisplayFilterState } from './nimbyDisplayFilter';
import { SearchFilterPanel } from './SearchFilterPanel';
import {
  applyBuildingSearchFilter,
  createDefaultSearchFilter,
  isSearchFilterActive,
  loadSearchFilterFromStorage,
  saveSearchFilterToStorage,
} from './searchFilter';
import type { BuildingSearchFilterState } from './searchFilter';

const taipeiCenter = DEFAULT_MAP_CENTER satisfies LngLatLike;
const taipeiZoom = DEFAULT_MAP_ZOOM;
/** 活動斷層地質敏感區示範位置（臺中車籠埔斷層一帶，有公告圖面）。 */
export const FAULT_SENSITIVE_DEMO_CENTER: [number, number] = [120.75, 24.15];
export const FAULT_SENSITIVE_DEMO_ZOOM = 11;
/** WMS raster 切片尺寸（512px 可減少 4 倍上游請求次數）。 */
const WMS_TILE_SIZE = 512;

/** 疊加圖層顯示順序（由底層到頂層）。 */
const OVERLAY_Z_ORDER = [
  'district-price-fill',
  'soil-liquefaction',
  'fault-sensitive-zone',
  'flood-potential',
  'district-boundary',
  'district-highlight',
  'active-fault',
  'poi-layers',
  'focus-circles',
  'price-points-clusters',
  'price-points-icons',
] as const;

function readInitialActiveCategory(): PanelCategoryId {
  if (typeof window === 'undefined') return 'district';
  try {
    const saved = window.localStorage.getItem(DRAWER_CATEGORY_STORAGE_KEY);
    if (isPanelCategoryId(saved)) return saved;
  } catch {
    // 忽略 storage 不可用情境
  }
  return 'district';
}

function readInitialDrawerOpen(): boolean {
  if (typeof window === 'undefined') return true;
  try {
    const saved = window.localStorage.getItem(DRAWER_STORAGE_KEY);
    if (saved === 'true') return true;
    if (saved === 'false') return false;
  } catch {
    // 忽略 storage 不可用情境
  }
  return window.innerWidth >= DRAWER_DESKTOP_BREAKPOINT;
}

function getLocalBasemapUrl(value: string | undefined) {
  const path = value?.trim();
  if (!path || !URL.canParse(path, window.location.origin)) return;
  const url = new URL(path, window.location.origin);
  if (url.origin === window.location.origin) return url.href;
}

function buildWmsTileTemplate(dataUrl: string): string {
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
    layers: protomapsLayers('basemap', namedTheme('light'), { lang: 'zh-Hant' }),
  };
}

function defaultOpacityFor(layerId: string): number {
  if (layerId === 'active-fault' || isPoiLayerId(layerId)) return 0.95;
  if (layerId === 'district-price') return 0.35;
  return 0.72;
}

type RawDistrictFeature = {
  properties?: Partial<DistrictCardData>;
};

export function TaipeiMap() {
  const devBasemapUrl = import.meta.env.DEV ? getLocalBasemapUrl(import.meta.env.VITE_DEV_BASEMAP_URL) : undefined;
  const container = useRef<HTMLDivElement>(null);
  const map = useRef<MapLibreMap>(null);
  const mapLoadedRef = useRef(false);
  const districtMarkersRef = useRef<{ marker: Marker; button: HTMLButtonElement; district: string }[]>([]);
  const buildingMarkersRef = useRef<Map<string, { marker: Marker; button: HTMLButtonElement; props: BuildingPointProperties }>>(new Map());
  const buildingByIdRef = useRef<Map<string, BuildingPointProperties>>(new Map());
  const rawBuildingByIdRef = useRef<Map<string, BuildingPointProperties>>(new Map());
  /** 建物座標索引（專注模式畫圈與距離計算用，隨逐棟分檔載入同步填入）。 */
  const buildingCoordsRef = useRef<Map<string, LngLat>>(new Map());
  /** POI 點位座標快取（以完整 dataUrl 為鍵，供圈內設施統計重複使用）。 */
  const poiPointsCacheRef = useRef<Map<string, LngLat[]>>(new Map());
  /** 專注模式目前鎖定的建物 ID（供 viewport 同步即時讀取，不經 React state）。 */
  const focusBuildingIdRef = useRef<string | null>(null);
  const focusSummarySeqRef = useRef(0);
  /** 位置評分模式是否啟用（供地圖事件處理即時讀取，不經 React state）。 */
  const locationModeArmedRef = useRef(false);
  const locationSeqRef = useRef(0);
  const locationSummarySeqRef = useRef(0);
  /** 位置評分圖釘 Marker。 */
  const locationMarkerRef = useRef<Marker | null>(null);
  /** 位置評分器組裝快取（每城市只組裝一次；切換城市時失效）。 */
  const locationScorerPromiseRef = useRef<{ cityId: string; promise: Promise<LocationScorer> } | null>(null);
  /** 靜態 JSON 抓取快取（以完整 URL 為鍵，供涵蓋檢查與評分資料按需載入共用）。 */
  const jsonFetchCacheRef = useRef<Map<string, Promise<unknown>>>(new Map());
  const districtPointsCacheRef = useRef<Map<string, { fc: BuildingPointsDistrictGeoJson; bytes: number }>>(new Map());
  const districtPointsPendingRef = useRef<Map<string, Promise<{ fc: BuildingPointsDistrictGeoJson; bytes: number } | null>>>(new Map());
  const pricePointsIndexRef = useRef<BuildingPointsIndex | null>(null);
  const viewportLoadSeqRef = useRef(0);
  const searchLookupSeqRef = useRef(0);
  const clusterEventsBoundRef = useRef(false);
  const iconEventsBoundRef = useRef(false);
  const hoveredIconFeatureIdRef = useRef<number | null>(null);
  const searchMarkerRef = useRef<Marker | null>(null);
  const poiPopupRef = useRef<Popup | null>(null);
  const poiEventsBoundRef = useRef<Set<string>>(new Set());
  const loadedPoiUrlsRef = useRef<Map<string, string>>(new Map());
  const loadedFloodUrlRef = useRef<string | null>(null);
  const loadedPriceUrlRef = useRef<string | null>(null);
  const loadedBoundaryUrlRef = useRef<string | null>(null);

  const [cityId, setCityId] = useState<string>(DEFAULT_CITY_ID);
  const cityRef = useRef<string>(DEFAULT_CITY_ID);
  /** 各疊圖圖層的即時載入狀態（loading／error），由 MapLibre sourcedata 事件驅動。 */
  const [layerLoadStates, setLayerLoadStates] = useState<LayerLoadStateMap>({});
  /** 圖層載入失敗後使用者按「重試」時遞增，觸發 overlay 同步 effect 重新加入 source。 */
  const [layerRetryTick, setLayerRetryTick] = useState(0);
  /** 地圖實例是否已觸發 load（城市切換指示的完成條件之一）。 */
  const [mapLoaded, setMapLoaded] = useState(false);
  /** 使用者已觸發城市切換、但新城市尚未可操作的期間為 true，顯示切換載入指示。 */
  const [citySwitchPending, setCitySwitchPending] = useState(false);
  /** 城市 manifest 載入失敗後按「重新載入」時遞增，觸發 manifest effect 重跑。 */
  const [manifestReloadTick, setManifestReloadTick] = useState(0);
  const [camera, setCamera] = useState({ lng: taipeiCenter[0], lat: taipeiCenter[1], zoom: taipeiZoom });
  const [mapFailed, setMapFailed] = useState(false);
  const [mapReadyTick, setMapReadyTick] = useState(0);
  const [manifestLoading, setManifestLoading] = useState(true);
  const [releaseUnavailable, setReleaseUnavailable] = useState(false);
  const [manifestLayers, setManifestLayers] = useState<LayerEntry[]>([]);
  const [manifestBasemapUrl, setManifestBasemapUrl] = useState<string | undefined>(undefined);
  const [drawerOpen, setDrawerOpen] = useState<boolean>(readInitialDrawerOpen);
  const [activeCategory, setActiveCategory] = useState<PanelCategoryId>(readInitialActiveCategory);
  const [enabledLayerIds, setEnabledLayerIds] = useState<Set<string>>(() => new Set(['district-boundary', 'district-price', 'price-points']));
  const [showPriceFill, setShowPriceFill] = useState(false);
  const [priceDisplayMode, setPriceDisplayMode] = useState<PriceDisplayMode>('unit');
  const [priceFilter, setPriceFilter] = useState<PriceFilterState>(loadPriceFilterFromStorage);
  const [nimbyDisplayFilter, setNimbyDisplayFilter] = useState<NimbyDisplayFilterState>(loadNimbyDisplayFilterFromStorage);
  const [searchFilter, setSearchFilter] = useState<BuildingSearchFilterState>(loadSearchFilterFromStorage);
  const [searchPanelOpen, setSearchPanelOpen] = useState(false);
  const [allDistrictsVersion, setAllDistrictsVersion] = useState(0);
  const [loadingAllDistricts, setLoadingAllDistricts] = useState(false);
  const [opacities, setOpacities] = useState<Record<string, number>>({});
  const [selectedScenarios, setSelectedScenarios] = useState<Record<string, string>>({});
  const [priceSummary, setPriceSummary] = useState<DistrictPriceSummary | null>(null);
  const [districtCards, setDistrictCards] = useState<DistrictCardData[]>([]);
  const [hoveredDistrict, setHoveredDistrict] = useState<string | null>(null);
  const [pricePointsIndex, setPricePointsIndex] = useState<BuildingPointsIndex | null>(null);
  const [selectedBuilding, setSelectedBuilding] = useState<BuildingPointProperties | null>(null);
  /** 專注模式圈內設施統計（null＝尚無結果或計算中）。 */
  const [focusPoiSummary, setFocusPoiSummary] = useState<PoiRadiusSummary[] | null>(null);
  /** 位置評分模式（啟用後點按地圖任意位置即評分該點）。 */
  const [locationModeArmed, setLocationModeArmed] = useState(false);
  /** 目前位置評分點（null＝未評分）。 */
  const [locationPoint, setLocationPoint] = useState<LocationScorePoint | null>(null);
  const [locationDistrict, setLocationDistrict] = useState<string | null>(null);
  const [locationStatus, setLocationStatus] = useState<LocationScoreStatus>('loading');
  const [locationScore, setLocationScore] = useState<BuildingLivabilityScore | null>(null);
  const [locationPoiSummary, setLocationPoiSummary] = useState<PoiRadiusSummary[] | null>(null);
  const [hoveredWebglTooltip, setHoveredWebglTooltip] = useState<{
    props: BuildingPointProperties;
    x: number;
    y: number;
  } | null>(null);
  const [pricePointsStats, setPricePointsStats] = useState({
    zoom: taipeiZoom,
    mode: 'cards' as 'cards' | 'cluster' | 'icons' | 'icons+labels',
    renderedClusters: 0,
    renderedIcons: 0,
    visibleLabels: 0,
    loadedShards: 0,
    loadedBytes: 0,
    filterRecomputeMs: 0,
  });

  const basemapUrl = manifestBasemapUrl ?? (manifestLoading ? undefined : devBasemapUrl);
  const drawerOpenRef = useRef(drawerOpen);
  drawerOpenRef.current = drawerOpen;
  const priceDisplayModeRef = useRef(priceDisplayMode);
  priceDisplayModeRef.current = priceDisplayMode;
  const priceFilterRef = useRef(priceFilter);
  priceFilterRef.current = priceFilter;
  const searchFilterRef = useRef(searchFilter);
  searchFilterRef.current = searchFilter;
  locationModeArmedRef.current = locationModeArmed;
  const pricePointsEnabled = enabledLayerIds.has('price-points');
  const pricePointsEnabledRef = useRef(pricePointsEnabled);
  pricePointsEnabledRef.current = pricePointsEnabled;
  const scoreModeEnabled = enabledLayerIds.has('district-score');
  const scoreModeEnabledRef = useRef(scoreModeEnabled);
  scoreModeEnabledRef.current = scoreModeEnabled;
  // 評分偏好：寺廟／宮廟是否列入嫌惡計分（設定頁開關，存 localStorage；預設不列入）
  const [includeTempleNimby, setIncludeTempleNimby] = useIncludeTempleNimby();
  const includeTempleNimbyRef = useRef(includeTempleNimby);
  includeTempleNimbyRef.current = includeTempleNimby;
  const [settingsOpen, setSettingsOpen] = useState(false);

  /** 可追蹤載入狀態的圖層 ID 集合（供 sourcedata 事件以 sourceId 反推圖層）。 */
  const trackedLayerIds = useMemo(
    () => new Set(manifestLayers.filter((layer) => layer.id !== 'basemap').map((layer) => layer.id)),
    [manifestLayers],
  );
  const trackedLayerIdsRef = useRef(trackedLayerIds);
  trackedLayerIdsRef.current = trackedLayerIds;

  const markLayerLoading = useCallback((layerId: string) => {
    setLayerLoadStates((prev) => reduceLayerLoadSignal(prev, { type: 'markLoading', layerId }));
  }, []);
  const clearLayerLoad = useCallback((layerId: string) => {
    setLayerLoadStates((prev) => reduceLayerLoadSignal(prev, { type: 'clear', layerId }));
  }, []);

  const addressSearchLayer = manifestLayers.find(
    (layer) => layer.id === 'address-search' && layer.status === 'available' && typeof layer.dataUrl === 'string',
  );
  const roadsIndexUrl = addressSearchLayer?.dataUrl ?? null;

  const pricePointsLayer = manifestLayers.find(
    (layer) => layer.id === 'price-points' && (layer.status === 'available' || layer.status === 'degraded') && typeof layer.dataUrl === 'string',
  );
  const pricePointsIndexUrl = pricePointsLayer?.dataUrl ?? null;

  function handleDrawerOpenChange(next: boolean) {
    if (next) setSearchPanelOpen(false);
    setDrawerOpen(next);
    try {
      window.localStorage.setItem(DRAWER_STORAGE_KEY, String(next));
    } catch {
      // 忽略 storage 寫入失敗
    }
  }

  function handleActiveCategoryChange(next: PanelCategoryId) {
    setActiveCategory(next);
    try {
      window.localStorage.setItem(DRAWER_CATEGORY_STORAGE_KEY, next);
    } catch {
      // 忽略 storage 寫入失敗
    }
  }

  // 載入發行 manifest（依目前城市；切換城市時清空前一城市的衍生狀態與快取）
  useEffect(() => {
    const controller = new AbortController();
    setManifestLoading(true);
    setManifestBasemapUrl(undefined);
    setManifestLayers([]);
    setDistrictCards([]);
    setPriceSummary(null);
    setPricePointsIndex(null);
    setSelectedBuilding(null);
    pricePointsIndexRef.current = null;
    districtPointsCacheRef.current.clear();
    districtPointsPendingRef.current.clear();
    buildingByIdRef.current.clear();
    rawBuildingByIdRef.current.clear();
    buildingCoordsRef.current.clear();
    poiPointsCacheRef.current.clear();
    focusBuildingIdRef.current = null;
    setFocusPoiSummary(null);
    setLocationPoint(null);
    setLocationScore(null);
    setLocationDistrict(null);
    setLocationPoiSummary(null);
    setLocationModeArmed(false);
    locationScorerPromiseRef.current = null;
    jsonFetchCacheRef.current.clear();
    loadedPoiUrlsRef.current.clear();
    loadedFloodUrlRef.current = null;
    loadedPriceUrlRef.current = null;
    loadedBoundaryUrlRef.current = null;
    setLayerLoadStates({});
    const layersUrl = cityId === DEFAULT_CITY_ID ? '/api/layers' : `/api/layers?city=${encodeURIComponent(cityId)}`;
    fetch(layersUrl, { signal: controller.signal })
      .then(async (response) => {
        if (!response.ok) {
          setReleaseUnavailable(true);
          setManifestLayers([]);
          return;
        }
        setReleaseUnavailable(false);
        const manifest = (await response.json()) as Partial<LayerManifest>;
        const layers = Array.isArray(manifest.layers) ? manifest.layers : [];
        setManifestLayers(layers);

        const initialScenarios: Record<string, string> = {};
        const initialOpacities: Record<string, number> = {};
        const defaultEnabled = new Set<string>();
        for (const layer of layers) {
          initialOpacities[layer.id] = defaultOpacityFor(layer.id);
          if (layer.scenarios && layer.scenarios.length > 0) {
            initialScenarios[layer.id] = layer.scenarios[0].id;
          }
          if (
            (layer.id === 'district-boundary' || layer.id === 'district-price' || layer.id === 'price-points') &&
            (layer.status === 'available' || layer.status === 'degraded') &&
            layer.dataUrl
          ) {
            defaultEnabled.add(layer.id);
          }
        }
        setOpacities((prev) => ({ ...initialOpacities, ...prev }));
        setSelectedScenarios((prev) => ({ ...initialScenarios, ...prev }));
        setEnabledLayerIds(defaultEnabled);

        const basemapLayer = layers.find(
          (layer) => layer.id === 'basemap' && layer.status === 'available' && layer.serviceType === 'pmtiles' && typeof layer.dataUrl === 'string',
        ) ?? layers.find(
          (layer) => layer.status === 'available' && layer.serviceType === 'pmtiles' && typeof layer.dataUrl === 'string',
        );
        const resolved = getLocalBasemapUrl(basemapLayer?.dataUrl ?? undefined);
        if (resolved) setManifestBasemapUrl(resolved);
      })
      .catch(() => {
        if (!controller.signal.aborted) {
          setReleaseUnavailable(true);
          setManifestLayers([]);
        }
      })
      .finally(() => {
        if (!controller.signal.aborted) setManifestLoading(false);
      });
    return () => controller.abort();
  }, [cityId, manifestReloadTick]);

  function handleCityChange(nextCityId: string) {
    if (nextCityId === cityId) return;
    cityRef.current = nextCityId;
    setCitySwitchPending(true);
    setCityId(nextCityId);
  }

  function handleRetryCityLoad() {
    setReleaseUnavailable(false);
    setManifestReloadTick((tick) => tick + 1);
  }

  // 城市切換完成條件：新城市 manifest 已回來、地圖已 load、且 manifest 沒失敗，
  // 三者齊備才收起切換指示；失敗時保留指示並改顯示錯誤卡（見 JSX）。
  useEffect(() => {
    if (citySwitchPending && !manifestLoading && mapLoaded && !releaseUnavailable) {
      setCitySwitchPending(false);
    }
  }, [citySwitchPending, manifestLoading, mapLoaded, releaseUnavailable]);

  // 載入實價區級彙總 JSON 以產生 12 張互動卡片資料與摘要
  const priceLayerDataUrl = manifestLayers.find(
    (layer) => layer.id === 'district-price' && (layer.status === 'available' || layer.status === 'degraded'),
  )?.dataUrl ?? null;

  useEffect(() => {
    if (!priceLayerDataUrl) {
      setDistrictCards([]);
      setPriceSummary(null);
      return;
    }
    const controller = new AbortController();
    fetch(priceLayerDataUrl, { signal: controller.signal })
      .then((res) => (res.ok ? res.json() : null))
      .then((fc: { metadata?: DistrictPriceSummary; features?: RawDistrictFeature[] } | null) => {
        if (!fc) return;
        const features = fc.features ?? [];
        const cards: DistrictCardData[] = [];
        for (const f of features) {
          const p = f.properties;
          if (!p || typeof p.district !== 'string' || typeof p.labelLng !== 'number' || typeof p.labelLat !== 'number') continue;
          cards.push({
            district: p.district,
            avgPricePerPing: typeof p.avgPricePerPing === 'number' ? p.avgPricePerPing : null,
            avgPriceWanPerPing: typeof p.avgPriceWanPerPing === 'number' ? p.avgPriceWanPerPing : null,
            sampleCount: typeof p.sampleCount === 'number' ? p.sampleCount : 0,
            lowSample: Boolean(p.lowSample),
            priorAvgPricePerPing: typeof p.priorAvgPricePerPing === 'number' ? p.priorAvgPricePerPing : null,
            priorAvgPriceWanPerPing: typeof p.priorAvgPriceWanPerPing === 'number' ? p.priorAvgPriceWanPerPing : null,
            priorSampleCount: typeof p.priorSampleCount === 'number' ? p.priorSampleCount : 0,
            yoyChangePct: typeof p.yoyChangePct === 'number' ? p.yoyChangePct : null,
            period: typeof p.period === 'string' ? p.period : '未知期間',
            priorPeriod: typeof p.priorPeriod === 'string' ? p.priorPeriod : null,
            unit: typeof p.unit === 'string' ? p.unit : '萬元／坪',
            labelLng: p.labelLng,
            labelLat: p.labelLat,
            bbox: Array.isArray(p.bbox) && p.bbox.length === 4 ? (p.bbox as [number, number, number, number]) : [p.labelLng - 0.02, p.labelLat - 0.02, p.labelLng + 0.02, p.labelLat + 0.02],
            scoreTotal: typeof p.scoreTotal === 'number' ? p.scoreTotal : null,
            scoreTotalWithTemple: typeof p.scoreTotalWithTemple === 'number' ? p.scoreTotalWithTemple : null,
            scoreTransit: typeof p.scoreTransit === 'number' ? p.scoreTransit : null,
            scoreLiving: typeof p.scoreLiving === 'number' ? p.scoreLiving : null,
            scoreMedical: typeof p.scoreMedical === 'number' ? p.scoreMedical : null,
            scorePark: typeof p.scorePark === 'number' ? p.scorePark : null,
            hazardDeduction: typeof p.hazardDeduction === 'number' ? p.hazardDeduction : null,
            nimbyDeduction: typeof p.nimbyDeduction === 'number' ? p.nimbyDeduction : null,
            nimbyDeductionWithTemple: typeof p.nimbyDeductionWithTemple === 'number' ? p.nimbyDeductionWithTemple : null,
            scoredBuildingCount: typeof p.scoredBuildingCount === 'number' ? p.scoredBuildingCount : 0,
          });
        }
        setDistrictCards(cards);
        if (fc.metadata) {
          setPriceSummary(fc.metadata);
        } else {
          const totalSamples = cards.reduce((sum, item) => sum + item.sampleCount, 0);
          setPriceSummary({ period: cards[0]?.period ?? '未知期間', totalSamples });
        }
      })
      .catch(() => {});
    return () => controller.abort();
  }, [priceLayerDataUrl]);

  // 載入逐棟成交行政區分檔索引（index.json）
  useEffect(() => {
    if (!pricePointsIndexUrl) {
      pricePointsIndexRef.current = null;
      setPricePointsIndex(null);
      return;
    }
    const controller = new AbortController();
    fetch(pricePointsIndexUrl, { signal: controller.signal })
      .then((res) => (res.ok ? (res.json() as Promise<BuildingPointsIndex>) : null))
      .then((idx) => {
        if (!idx || controller.signal.aborted) return;
        pricePointsIndexRef.current = idx;
        setPricePointsIndex(idx);
      })
      .catch(() => {});
    return () => controller.abort();
  }, [pricePointsIndexUrl]);

  /** 依行政區名稱或英文代碼懶載入該區逐棟成交 GeoJSON（附去重與快取）。 */
  const ensureDistrictPointsLoaded = useCallback(async (districtOrSlug: string) => {
    let idx = pricePointsIndexRef.current;
    if (!idx && pricePointsIndexUrl) {
      try {
        const res = await fetch(pricePointsIndexUrl);
        if (res.ok) {
          idx = (await res.json()) as BuildingPointsIndex;
          pricePointsIndexRef.current = idx;
          setPricePointsIndex(idx);
        }
      } catch {
        return null;
      }
    }
    if (!idx) return null;

    const meta = idx.districts.find((d) => d.slug === districtOrSlug || d.district === districtOrSlug);
    if (!meta) return null;

    const cached = districtPointsCacheRef.current.get(meta.slug);
    if (cached) return cached;

    const existingPromise = districtPointsPendingRef.current.get(meta.slug);
    if (existingPromise) return existingPromise;

    const pending = fetch(meta.dataUrl)
      .then(async (res) => {
        if (!res.ok) return null;
        const text = await res.text();
        const bytes = new TextEncoder().encode(text).byteLength;
        const fc = JSON.parse(text) as BuildingPointsDistrictGeoJson;
        const entry = { fc, bytes };
        districtPointsCacheRef.current.set(meta.slug, entry);
        for (const f of fc.features) {
          rawBuildingByIdRef.current.set(f.properties.id, f.properties);
          buildingByIdRef.current.set(f.properties.id, f.properties);
          buildingCoordsRef.current.set(f.properties.id, f.geometry.coordinates);
        }
        return entry;
      })
      .catch(() => null)
      .finally(() => {
        districtPointsPendingRef.current.delete(meta.slug);
      });

    districtPointsPendingRef.current.set(meta.slug, pending);
    return pending;
  }, [pricePointsIndexUrl]);

  /** 確保臺北市全部 12 區逐棟分檔已載入（供 4d 篩選與區均價重算使用）。 */
  const ensureAllDistrictsLoaded = useCallback(async () => {
    const idx = pricePointsIndexRef.current;
    if (!idx) return;
    if (districtPointsCacheRef.current.size >= idx.districts.length) return;
    setLoadingAllDistricts(true);
    try {
      await Promise.all(idx.districts.map((d) => ensureDistrictPointsLoaded(d.slug)));
      setAllDistrictsVersion((v) => v + 1);
    } finally {
      setLoadingAllDistricts(false);
    }
  }, [ensureDistrictPointsLoaded]);

  // 有篩選條件啟用，或抽屜開啟「行政區」需顯示各房屋類型總棟數時，載入全部 12 區分檔
  const filterActive = isPriceFilterActive(priceFilter);
  const searchFilterActive = isSearchFilterActive(searchFilter);
  useEffect(() => {
    if (!pricePointsIndex) return;
    if (filterActive || searchFilterActive || (drawerOpen && activeCategory === 'district' && pricePointsEnabled)) {
      void ensureAllDistrictsLoaded();
    }
  }, [pricePointsIndex, filterActive, searchFilterActive, drawerOpen, activeCategory, pricePointsEnabled, ensureAllDistrictsLoaded]);

  // 依據已載入資料計算全臺北市（或已載入區）的篩選統計、各型態棟數與篩選後區均價卡片
  const allLoadedFeatures = useMemo(() => {
    void allDistrictsVersion;
    const list: BuildingPointFeature[] = [];
    for (const entry of districtPointsCacheRef.current.values()) {
      for (const f of entry.fc.features) list.push(f);
    }
    return list;
  }, [allDistrictsVersion]);

  const globalFilterSummary = useMemo(() => {
    const t0 = performance.now();
    const res = filterBuildingFeatures(allLoadedFeatures, priceFilter);
    // 搜尋面板篩選疊加於金額／類型篩選之上（AND）；房屋類型總棟數維持以篩選前母體計
    const searched = applyBuildingSearchFilter(res.filteredFeatures, searchFilter, { includeTempleNimby });
    const recomputeMs = Math.round((performance.now() - t0) * 100) / 100;
    return {
      ...res,
      filteredFeatures: searched.filteredFeatures,
      matchedBuildingCount: searched.matchedBuildingCount,
      matchedTransactionCount: searched.matchedTransactionCount,
      recomputeMs,
    };
  }, [allLoadedFeatures, priceFilter, searchFilter, includeTempleNimby]);

  const displayedDistrictCards = useMemo(() => {
    if (!filterActive) return districtCards;
    return recomputeFilteredDistrictCards(districtCards, allLoadedFeatures, priceFilter);
  }, [filterActive, districtCards, allLoadedFeatures, priceFilter]);

  // 依寺廟計分偏好切換行政區卡片顯示的分數欄位（建置端已預算雙分數，此處僅換顯示值）
  const effectiveDistrictCards = useMemo(() => {
    if (!includeTempleNimby) return displayedDistrictCards;
    return displayedDistrictCards.map((card) => (
      typeof card.scoreTotalWithTemple === 'number'
        ? {
          ...card,
          scoreTotal: card.scoreTotalWithTemple,
          nimbyDeduction: typeof card.nimbyDeductionWithTemple === 'number'
            ? card.nimbyDeductionWithTemple
            : card.nimbyDeduction,
        }
        : card
    ));
  }, [displayedDistrictCards, includeTempleNimby]);

  function handlePriceFilterChange(next: PriceFilterState) {
    setPriceFilter(next);
    savePriceFilterToStorage(next);
  }

  function handleNimbyDisplayFilterChange(next: NimbyDisplayFilterState) {
    setNimbyDisplayFilter(next);
    saveNimbyDisplayFilterToStorage(next);
  }

  function handleSearchFilterChange(next: BuildingSearchFilterState) {
    setSearchFilter(next);
    saveSearchFilterToStorage(next);
  }

  /** 「清除全部篩選」：搜尋面板篩選與圖層面板金額／類型篩選一併回到預設。 */
  function handleClearAllFilters() {
    handleSearchFilterChange(createDefaultSearchFilter());
    handlePriceFilterChange(createDefaultPriceFilter());
  }

  /** 靜態 JSON 按需抓取（附 promise 快取；失敗時移出快取以便重試）。 */
  const fetchJsonCached = useCallback((url: string): Promise<unknown> => {
    const full = new URL(url, window.location.origin).href;
    const cached = jsonFetchCacheRef.current.get(full);
    if (cached) return cached;
    const pending = fetch(full).then((res) => {
      if (!res.ok) throw new Error(`HTTP ${res.status}`);
      return res.json() as Promise<unknown>;
    });
    jsonFetchCacheRef.current.set(full, pending);
    pending.catch(() => {
      jsonFetchCacheRef.current.delete(full);
    });
    return pending;
  }, []);

  /** 計算指定中心點 500／1000／1500m 內的各 POI 類別累計數量（專注模式與位置評分共用）。 */
  const buildPoiSummary = useCallback(async (center: LngLat): Promise<PoiRadiusSummary[]> => {
    const poiLayers = manifestLayers.filter(
      (layer) => isPoiLayerId(layer.id)
        && layer.serviceType === 'static'
        && (layer.status === 'available' || layer.status === 'degraded'),
    );
    const summaries: PoiRadiusSummary[] = [];
    for (const layer of poiLayers) {
      if (typeof layer.dataUrl !== 'string') continue;
      const fullUrl = new URL(layer.dataUrl, window.location.origin).href;
      let points = poiPointsCacheRef.current.get(fullUrl);
      if (!points) {
        try {
          const res = await fetch(fullUrl);
          if (!res.ok) continue;
          points = extractPointCoordinates(await res.json());
          poiPointsCacheRef.current.set(fullUrl, points);
        } catch {
          continue;
        }
      }
      summaries.push({
        layerId: layer.id,
        title: getLayerDisplayName(layer),
        counts: countFacilitiesWithinRadii(center, points),
      });
    }
    return summaries;
  }, [manifestLayers]);

  /** 進入位置評分：清除建物選取（兩種專注狀態互斥），設定評分點。 */
  const enterLocationScore = useCallback((lng: number, lat: number, label: string | null) => {
    setSelectedBuilding(null);
    setLocationPoint({ lng, lat, label });
  }, []);
  const enterLocationScoreRef = useRef(enterLocationScore);
  enterLocationScoreRef.current = enterLocationScore;

  /** 關閉位置評分：清除評分點、分數與模式旗標，狀態不留半套。 */
  const closeLocationScore = useCallback(() => {
    setLocationPoint(null);
    setLocationScore(null);
    setLocationDistrict(null);
    setLocationPoiSummary(null);
    setLocationModeArmed(false);
  }, []);

  const clearBuildingMarkers = useCallback(() => {
    for (const item of buildingMarkersRef.current.values()) {
      item.marker.remove();
    }
    buildingMarkersRef.current.clear();
  }, []);

  /**
   * 同步視窗內逐棟成交分層顯示（4c + 4d）：
   * - zoom < 13：隱藏（由行政區均價卡片負責）
   * - 13 ≤ zoom < 14.5：MapLibre 內建 GeoJSON 叢集（泡泡顯示棟數與平均單價 6 級色階，點擊展開）
   * - zoom ≥ 14.5：WebGL 25 圖示 symbol layer（無 400 限制，hover feature-state 環＋放大，點擊開明細）
   * - zoom ≥ 16：加掛經貪婪法避讓的 DOM 價格標籤（筆數多優先，不重疊堆疊）
   */
  const syncPricePointsViewport = useCallback(async () => {
    const instance = map.current;
    if (!instance || !mapLoadedRef.current || typeof instance.getZoom !== 'function') return;

    const seq = ++viewportLoadSeqRef.current;
    const zoom = instance.getZoom();
    const enabled = pricePointsEnabledRef.current;
    const idx = pricePointsIndexRef.current;

    const calcCacheTotals = () => {
      let loadedBytes = 0;
      for (const entry of districtPointsCacheRef.current.values()) loadedBytes += entry.bytes;
      return { loadedShards: districtPointsCacheRef.current.size, loadedBytes };
    };

    const setLayerVis = (layerId: string, visible: boolean) => {
      if (typeof instance.getLayer === 'function' && instance.getLayer(layerId)) {
        instance.setLayoutProperty(layerId, 'visibility', visible ? 'visible' : 'none');
      }
    };

    const setClustersVisibility = (visible: boolean) => {
      setLayerVis('overlay-price-points-clusters', visible);
      setLayerVis('overlay-price-points-cluster-count', visible);
      setLayerVis('overlay-price-points-unclustered', visible);
    };

    const setIconsVisibility = (visible: boolean) => {
      setLayerVis('overlay-price-points-hover-ring', visible);
      setLayerVis('overlay-price-points-icons', visible);
      setLayerVis('overlay-price-points-icon-hover', visible);
      if (!visible) setHoveredWebglTooltip(null);
    };

    if (!enabled || !idx || zoom < PRICE_POINTS_CLUSTER_MIN_ZOOM) {
      setClustersVisibility(false);
      setIconsVisibility(false);
      clearBuildingMarkers();
      const { loadedShards, loadedBytes } = calcCacheTotals();
      setPricePointsStats({
        zoom,
        mode: 'cards',
        renderedClusters: 0,
        renderedIcons: 0,
        visibleLabels: 0,
        loadedShards,
        loadedBytes,
        filterRecomputeMs: 0,
      });
      return;
    }

    const bounds = typeof instance.getBounds === 'function' ? instance.getBounds() : null;
    if (!bounds) return;

    const viewportBbox: [number, number, number, number] = [
      bounds.getWest(),
      bounds.getSouth(),
      bounds.getEast(),
      bounds.getNorth(),
    ];

    const intersecting = idx.districts.filter((d) => d.bbox && bboxIntersects(d.bbox, viewportBbox));
    const beforeCacheSize = districtPointsCacheRef.current.size;
    const loadedEntries = await Promise.all(intersecting.map((d) => ensureDistrictPointsLoaded(d.slug)));
    if (districtPointsCacheRef.current.size !== beforeCacheSize) {
      setAllDistrictsVersion((v) => v + 1);
    }

    // 忽略過期的非同步載入結果
    if (seq !== viewportLoadSeqRef.current || !mapLoadedRef.current || !pricePointsEnabledRef.current) return;

    const currentZoom = instance.getZoom();
    if (currentZoom < PRICE_POINTS_CLUSTER_MIN_ZOOM) {
      setClustersVisibility(false);
      setIconsVisibility(false);
      clearBuildingMarkers();
      return;
    }

    const rawInIntersecting: BuildingPointFeature[] = [];
    for (const entry of loadedEntries) {
      if (entry) {
        for (const f of entry.fc.features) rawInIntersecting.push(f);
      }
    }

    // 即時套用 4d 金額與房屋類型篩選並量測重算耗時；搜尋面板篩選疊加於其上（AND）
    const filterT0 = performance.now();
    const priceFiltered = filterBuildingFeatures(rawInIntersecting, priceFilterRef.current).filteredFeatures;
    const { filteredFeatures } = applyBuildingSearchFilter(priceFiltered, searchFilterRef.current, {
      includeTempleNimby: includeTempleNimbyRef.current,
    });
    const filterRecomputeMs = Math.round((performance.now() - filterT0) * 100) / 100;

    for (const f of filteredFeatures) {
      buildingByIdRef.current.set(f.properties.id, f.properties);
    }

    // 專注模式：建物圖層只保留被選中的那一棟（即使被價格篩選排除也要顯示），
    // 其他圖層（POI 等）完全不受影響。
    const focusId = focusBuildingIdRef.current;
    let effectiveFeatures = filteredFeatures;
    if (focusId) {
      const focusFeature = filteredFeatures.find((f) => f.properties.id === focusId)
        ?? rawInIntersecting.find((f) => f.properties.id === focusId);
      effectiveFeatures = focusFeature ? [focusFeature] : [];
    }

    const { loadedShards, loadedBytes } = calcCacheTotals();

    // 情境 A：13 ≤ zoom < 14.5 → MapLibre 內建 GeoJSON 叢集（泡泡顯示棟數與平均單價 6 級色階）
    if (currentZoom < PRICE_POINTS_ICON_MIN_ZOOM) {
      setIconsVisibility(false);
      clearBuildingMarkers();

      const clusterGeoJson = {
        type: 'FeatureCollection' as const,
        features: effectiveFeatures.map((f) => ({
          type: 'Feature' as const,
          geometry: f.geometry,
          properties: {
            id: f.properties.id,
            unitPrice: f.properties.latest?.unitPriceWan ?? -1,
            count: f.properties.count,
          },
        })),
      };

      if (typeof instance.getSource === 'function') {
        if (!instance.getSource('src-price-points-cluster')) {
          instance.addSource('src-price-points-cluster', {
            type: 'geojson',
            data: clusterGeoJson,
            cluster: true,
            clusterMaxZoom: 14,
            clusterRadius: 48,
            clusterProperties: {
              priceSum: ['+', ['case', ['>', ['get', 'unitPrice'], 0], ['get', 'unitPrice'], 0]],
              priceCount: ['+', ['case', ['>', ['get', 'unitPrice'], 0], 1, 0]],
            },
          });
          instance.addLayer({
            id: 'overlay-price-points-clusters',
            type: 'circle',
            source: 'src-price-points-cluster',
            filter: ['has', 'point_count'],
            paint: {
              'circle-color': [
                'case',
                ['==', ['coalesce', ['get', 'priceCount'], 0], 0],
                '#b0bec5',
                [
                  'step',
                  ['/', ['get', 'priceSum'], ['max', ['get', 'priceCount'], 1]],
                  '#66bb6a',
                  55, '#9ccc65',
                  65, '#d4e157',
                  75, '#ffca28',
                  90, '#ff8a65',
                  105, '#e53935',
                ],
              ],
              'circle-radius': ['step', ['get', 'point_count'], 20, 15, 25, 50, 30, 150, 36],
              'circle-stroke-color': '#ffffff',
              'circle-stroke-width': 2.6,
              'circle-opacity': 0.94,
            },
          });
          instance.addLayer({
            id: 'overlay-price-points-cluster-count',
            type: 'symbol',
            source: 'src-price-points-cluster',
            filter: ['has', 'point_count'],
            layout: {
              'text-field': ['get', 'point_count_abbreviated'],
              'text-size': 14,
              'text-allow-overlap': true,
            },
            paint: {
              'text-color': '#153b43',
              'text-halo-color': '#ffffff',
              'text-halo-width': 1.6,
            },
          });
          instance.addLayer({
            id: 'overlay-price-points-unclustered',
            type: 'circle',
            source: 'src-price-points-cluster',
            filter: ['!', ['has', 'point_count']],
            paint: {
              'circle-radius': 6,
              'circle-color': [
                'case',
                ['<', ['get', 'unitPrice'], 0],
                '#b0bec5',
                [
                  'step',
                  ['get', 'unitPrice'],
                  '#66bb6a',
                  55, '#9ccc65',
                  65, '#d4e157',
                  75, '#ffca28',
                  90, '#ff8a65',
                  105, '#e53935',
                ],
              ],
              'circle-stroke-color': '#263238',
              'circle-stroke-width': 1.4,
            },
          });

          if (!clusterEventsBoundRef.current && typeof instance.on === 'function') {
            clusterEventsBoundRef.current = true;
            instance.on('click', 'overlay-price-points-clusters', async (ev) => {
              const feat = ev.features?.[0];
              const clusterId = feat?.properties?.cluster_id;
              const geom = feat?.geometry;
              if (typeof clusterId !== 'number' || !geom || geom.type !== 'Point') return;
              const src = instance.getSource('src-price-points-cluster') as GeoJSONSource | undefined;
              if (!src || typeof src.getClusterExpansionZoom !== 'function') return;
              try {
                const expZoom = await src.getClusterExpansionZoom(clusterId);
                const reduced = prefersReducedMotion();
                instance.easeTo({
                  center: geom.coordinates as [number, number],
                  zoom: Math.max(expZoom, PRICE_POINTS_ICON_MIN_ZOOM + 0.2),
                  duration: reduced ? 0 : 480,
                });
              } catch {
                // 忽略過期 cluster
              }
            });
            instance.on('click', 'overlay-price-points-unclustered', (ev) => {
              if (locationModeArmedRef.current) return; // 位置評分模式：讓位給全域點選評分
              const id = ev.features?.[0]?.properties?.id;
              if (typeof id === 'string') {
                const found = rawBuildingByIdRef.current.get(id) ?? buildingByIdRef.current.get(id);
                if (found) setSelectedBuilding(found);
              }
            });
            for (const lid of ['overlay-price-points-clusters', 'overlay-price-points-unclustered']) {
              instance.on('mouseenter', lid, () => { instance.getCanvas().style.cursor = 'pointer'; });
              instance.on('mouseleave', lid, () => { instance.getCanvas().style.cursor = ''; });
            }
          }
        } else {
          (instance.getSource('src-price-points-cluster') as GeoJSONSource).setData(clusterGeoJson);
        }
        setClustersVisibility(true);
      }

      const renderedClusters = typeof instance.queryRenderedFeatures === 'function' && instance.getLayer('overlay-price-points-clusters')
        ? instance.queryRenderedFeatures(undefined, { layers: ['overlay-price-points-clusters'] }).length
        : 0;

      setPricePointsStats({
        zoom: currentZoom,
        mode: 'cluster',
        renderedClusters,
        renderedIcons: 0,
        visibleLabels: 0,
        loadedShards,
        loadedBytes,
        filterRecomputeMs,
      });
      return;
    }

    // 情境 B & C：zoom ≥ 14.5 → WebGL 25 圖示 symbol layer（全量渲染不限 400）
    setClustersVisibility(false);

    const iconGeoJson = {
      type: 'FeatureCollection' as const,
      features: effectiveFeatures.map((f, idxNum) => {
        const unitP = f.properties.latest?.unitPriceWan ?? f.properties.latestAny?.unitPriceWan ?? 0;
        return {
          type: 'Feature' as const,
          id: idxNum + 1,
          geometry: f.geometry,
          properties: {
            buildingId: f.properties.id,
            iconId: getBuildingSpriteId(f.properties.buildingCategory ?? 'other', f.properties.ageTier ?? 'unknown'),
            sortKey: f.properties.count * 1000 + Math.round(unitP),
          },
        };
      }),
    };

    if (typeof instance.getSource === 'function') {
      if (!instance.getSource('src-price-points-icons')) {
        registerBuildingIconsOnMap(instance);
        instance.addSource('src-price-points-icons', {
          type: 'geojson',
          data: iconGeoJson,
        });
        instance.addLayer({
          id: 'overlay-price-points-hover-ring',
          type: 'circle',
          source: 'src-price-points-icons',
          paint: {
            'circle-radius': ['case', ['boolean', ['feature-state', 'hover'], false], 18, 0],
            'circle-color': 'rgba(2, 132, 199, 0.2)',
            'circle-stroke-color': '#0284c7',
            'circle-stroke-width': ['case', ['boolean', ['feature-state', 'hover'], false], 2.5, 0],
          },
        });
        instance.addLayer({
          id: 'overlay-price-points-icons',
          type: 'symbol',
          source: 'src-price-points-icons',
          layout: {
            'icon-image': ['get', 'iconId'],
            'icon-allow-overlap': true,
            'icon-ignore-placement': true,
            'icon-size': ['interpolate', ['linear'], ['zoom'], 14.5, 0.85, 16, 1.0],
            'symbol-sort-key': ['get', 'sortKey'],
          },
        });
        instance.addLayer({
          id: 'overlay-price-points-icon-hover',
          type: 'symbol',
          source: 'src-price-points-icons',
          filter: ['==', ['get', 'buildingId'], ''],
          layout: {
            'icon-image': ['get', 'iconId'],
            'icon-allow-overlap': true,
            'icon-ignore-placement': true,
            'icon-size': 1.32,
          },
        });

        if (!iconEventsBoundRef.current && typeof instance.on === 'function') {
          iconEventsBoundRef.current = true;
          instance.on('mousemove', 'overlay-price-points-icons', (ev) => {
            instance.getCanvas().style.cursor = 'pointer';
            const feat = ev.features?.[0];
            const numericId = typeof feat?.id === 'number' ? feat.id : null;
            const bId = typeof feat?.properties?.buildingId === 'string' ? feat.properties.buildingId : null;
            if (hoveredIconFeatureIdRef.current !== null && hoveredIconFeatureIdRef.current !== numericId) {
              instance.setFeatureState({ source: 'src-price-points-icons', id: hoveredIconFeatureIdRef.current }, { hover: false });
            }
            if (numericId !== null) {
              hoveredIconFeatureIdRef.current = numericId;
              instance.setFeatureState({ source: 'src-price-points-icons', id: numericId }, { hover: true });
            }
            if (bId && instance.getLayer('overlay-price-points-icon-hover')) {
              instance.setFilter('overlay-price-points-icon-hover', ['==', ['get', 'buildingId'], bId]);
              const found = buildingByIdRef.current.get(bId);
              if (found) {
                setHoveredWebglTooltip({ props: found, x: ev.point.x, y: ev.point.y });
              }
            }
          });
          instance.on('mouseleave', 'overlay-price-points-icons', () => {
            instance.getCanvas().style.cursor = '';
            if (hoveredIconFeatureIdRef.current !== null) {
              instance.setFeatureState({ source: 'src-price-points-icons', id: hoveredIconFeatureIdRef.current }, { hover: false });
              hoveredIconFeatureIdRef.current = null;
            }
            if (instance.getLayer('overlay-price-points-icon-hover')) {
              instance.setFilter('overlay-price-points-icon-hover', ['==', ['get', 'buildingId'], '']);
            }
            setHoveredWebglTooltip(null);
          });
          instance.on('click', 'overlay-price-points-icons', (ev) => {
            if (locationModeArmedRef.current) return; // 位置評分模式：點建物位置改為評分該點
            const bId = ev.features?.[0]?.properties?.buildingId;
            if (typeof bId === 'string') {
              const found = rawBuildingByIdRef.current.get(bId) ?? buildingByIdRef.current.get(bId);
              if (found) setSelectedBuilding(found);
            }
          });
        }
      } else {
        (instance.getSource('src-price-points-icons') as GeoJSONSource).setData(iconGeoJson);
      }
      setIconsVisibility(true);
      // 專注模式：被選建物改以放大高亮圖示呈現（沿用 hover 高亮圖層的 1.32 倍圖示）
      if (focusId && typeof instance.setFilter === 'function' && instance.getLayer('overlay-price-points-icon-hover')) {
        instance.setFilter('overlay-price-points-icon-hover', ['==', ['get', 'buildingId'], focusId]);
      }
    }

    // 計算視窗內建物數（供量測與 z ≥ 16 貪婪避讓標籤使用）
    const [west, south, east, north] = viewportBbox;
    const inViewport = effectiveFeatures.filter((f) => {
      const [lng, lat] = f.geometry.coordinates;
      return lng >= west && lng <= east && lat >= south && lat <= north;
    });

    if (currentZoom < PRICE_POINTS_LABEL_MIN_ZOOM) {
      clearBuildingMarkers();
      setPricePointsStats({
        zoom: currentZoom,
        mode: 'icons',
        renderedClusters: 0,
        renderedIcons: inViewport.length,
        visibleLabels: 0,
        loadedShards,
        loadedBytes,
        filterRecomputeMs,
      });
      return;
    }

    // 情境 C：zoom ≥ 16 → 在 WebGL 圖示旁加掛經貪婪法避讓的價格標籤（筆數多優先、互不重疊）
    const placedLabels = typeof instance.project === 'function'
      ? selectNonOverlappingLabelBuildings(
        inViewport,
        (coords) => instance.project(coords),
        priceDisplayModeRef.current,
        { maxLabels: MAX_VISIBLE_BUILDING_MARKERS },
      )
      : inViewport.slice(0, MAX_VISIBLE_BUILDING_MARKERS);

    const nextIds = new Set(placedLabels.map((f) => f.properties.id));
    for (const [id, item] of buildingMarkersRef.current.entries()) {
      if (!nextIds.has(id)) {
        item.marker.remove();
        buildingMarkersRef.current.delete(id);
      }
    }

    if (typeof Marker === 'function') {
      for (const feature of placedLabels) {
        const id = feature.properties.id;
        const existing = buildingMarkersRef.current.get(id);
        if (existing) {
          existing.props = feature.properties;
          updateBuildingMarkerLabel(existing.button, feature.properties, priceDisplayModeRef.current);
          updateBuildingMarkerTooltipScore(existing.button, feature.properties, scoreModeEnabledRef.current, includeTempleNimbyRef.current);
          const badgeEl = existing.button.querySelector<HTMLElement>('.building-marker-badge');
          if (feature.properties.count > 1) {
            if (badgeEl) badgeEl.textContent = `×${feature.properties.count}`;
          } else if (badgeEl) {
            badgeEl.remove();
          }
          continue;
        }
        const { wrapper, button } = createBuildingPricePillElement(
          feature,
          priceDisplayModeRef.current,
          {
            showScore: scoreModeEnabledRef.current,
            includeTempleNimby: includeTempleNimbyRef.current,
            onClick: (props) => {
              if (locationModeArmedRef.current) return; // 位置評分模式：標籤點擊不開建物明細
              const raw = rawBuildingByIdRef.current.get(props.id) ?? props;
              setSelectedBuilding(raw);
            },
            onHover: (hoveredProps) => {
              if (instance.getLayer('overlay-price-points-icon-hover')) {
                instance.setFilter('overlay-price-points-icon-hover', ['==', ['get', 'buildingId'], hoveredProps?.id ?? '']);
              }
            },
          },
        );
        const marker = new Marker({ element: wrapper, anchor: 'left', offset: [13, 0] })
          .setLngLat(feature.geometry.coordinates)
          .addTo(instance);
        buildingMarkersRef.current.set(id, { marker, button, props: feature.properties });
      }
    }

    setPricePointsStats({
      zoom: currentZoom,
      mode: 'icons+labels',
      renderedClusters: 0,
      renderedIcons: inViewport.length,
      visibleLabels: buildingMarkersRef.current.size,
      loadedShards,
      loadedBytes,
      filterRecomputeMs,
    });
  }, [clearBuildingMarkers, ensureDistrictPointsLoaded]);

  const syncPricePointsViewportRef = useRef(syncPricePointsViewport);
  syncPricePointsViewportRef.current = syncPricePointsViewport;

  // 初始化 MapLibre 地圖實例
  useEffect(() => {
    if (!container.current) return;

    let instance: MapLibreMap;
    try {
      const style: StyleSpecification = basemapUrl
        ? createBasemapStyle(basemapUrl)
        : { version: 8, sources: {}, layers: [] };
      if (basemapUrl) addProtocol('pmtiles', new Protocol().tile);
      const initialCity = getCityConfig(cityRef.current);
      instance = new MapLibreMap({
        container: container.current,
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
      setMapFailed(true);
      return;
    }

    map.current = instance;
    mapLoadedRef.current = false;
    setMapLoaded(false);
    clusterEventsBoundRef.current = false;
    iconEventsBoundRef.current = false;
    hoveredIconFeatureIdRef.current = null;
    loadedFloodUrlRef.current = null;
    loadedPriceUrlRef.current = null;
    loadedBoundaryUrlRef.current = null;
    poiEventsBoundRef.current.clear();
    loadedPoiUrlsRef.current.clear();
    instance.addControl(new NavigationControl({ showCompass: false }), 'top-right');
    // 位置評分模式：啟用時地圖任意點選都設定評分點（建物／POI 的圖層點擊在此模式下由各自 handler 讓位）；
    // 未啟用時本 handler 不動作，建物點選維持既有行為。
    instance.on('click', (ev) => {
      if (!locationModeArmedRef.current) return;
      enterLocationScoreRef.current(ev.lngLat.lng, ev.lngLat.lat, null);
    });
    instance.on('moveend', () => {
      const { lng, lat } = instance.getCenter();
      setCamera({ lng, lat, zoom: instance.getZoom() });
      void syncPricePointsViewportRef.current();
    });
    instance.on('zoom', () => {
      const z = instance.getZoom();
      const shouldFade = z < DISTRICT_CARD_MIN_ZOOM || z >= DISTRICT_CARD_MAX_ZOOM;
      for (const item of districtMarkersRef.current) {
        item.button.classList.toggle('is-faded', shouldFade);
      }
      // 縮出 zoom 16 時即時清掉價格標籤，避免縮放瞬間殘留
      if (z < PRICE_POINTS_LABEL_MIN_ZOOM && buildingMarkersRef.current.size > 0) {
        for (const item of buildingMarkersRef.current.values()) item.marker.remove();
        buildingMarkersRef.current.clear();
      }
    });
    // 圖層載入狀態：以 sourcedata 事件的 isSourceLoaded 欄位為準（該 source 的
    // GeoJSON／目前視窗所需 raster 圖磚全部載完才為 true）；tile errored 或帶
    // sourceId 的 error 事件則把該圖層標為失敗，讓指示停下並顯示重試。
    instance.on('sourcedata', (e) => {
      setLayerLoadStates((prev) => reduceLayerLoadSignal(prev, {
        type: 'sourcedata',
        event: {
          sourceId: e.sourceId,
          isSourceLoaded: e.isSourceLoaded,
          tile: e.tile ? { state: e.tile.state } : undefined,
        },
        knownLayerIds: trackedLayerIdsRef.current,
      }));
    });
    instance.on('error', (e) => {
      const sourceId = (e as { sourceId?: string }).sourceId;
      if (!sourceId) return;
      setLayerLoadStates((prev) => reduceLayerLoadSignal(prev, {
        type: 'mapError',
        event: { sourceId },
        knownLayerIds: trackedLayerIdsRef.current,
      }));
    });
    // 保底同步：地圖 idle 時若某圖層的 source 已報告載入完成，清掉殘留的 loading。
    instance.on('idle', () => {
      if (typeof instance.isSourceLoaded !== 'function') return;
      setLayerLoadStates((prev) => {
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
      mapLoadedRef.current = true;
      setMapLoaded(true);
      setMapReadyTick((tick) => tick + 1);
    });

    return () => {
      for (const item of districtMarkersRef.current) item.marker.remove();
      districtMarkersRef.current = [];
      for (const item of buildingMarkersRef.current.values()) item.marker.remove();
      buildingMarkersRef.current.clear();
      searchMarkerRef.current?.remove();
      searchMarkerRef.current = null;
      locationMarkerRef.current?.remove();
      locationMarkerRef.current = null;
      poiPopupRef.current?.remove();
      poiPopupRef.current = null;
      poiEventsBoundRef.current.clear();
      loadedPoiUrlsRef.current.clear();
      mapLoadedRef.current = false;
      clusterEventsBoundRef.current = false;
      iconEventsBoundRef.current = false;
      hoveredIconFeatureIdRef.current = null;
      map.current = null;
      instance.remove();
      if (basemapUrl) removeProtocol('pmtiles');
    };
  }, [basemapUrl]);

  // 同步地圖上的疊加圖層（區界、高亮、實價淡色著色、WMS、淹水）
  useEffect(() => {
    const instance = map.current;
    if (!instance || !mapLoadedRef.current || typeof instance.getLayer !== 'function') return;

    // 以 MapLibre 自己的 isSourceLoaded() 對帳載入狀態（事件漏接時的保底）：
    // source 尚未載完→標 loading，已載完→清除。真正的完成訊號仍以 sourcedata 為主。
    const syncLoadFromSource = (layerId: string) => {
      if (typeof instance.isSourceLoaded !== 'function') return;
      if (instance.isSourceLoaded(sourceIdForLayerId(layerId))) clearLayerLoad(layerId);
      else markLayerLoading(layerId);
    };

    const boundaryLayer = manifestLayers.find((l) => l.id === 'district-boundary');
    const boundaryUrl = boundaryLayer?.dataUrl ?? priceLayerDataUrl;
    const boundaryEnabled = enabledLayerIds.has('district-boundary');

    if (boundaryUrl) {
      const fullBoundaryUrl = new URL(boundaryUrl, window.location.origin).href;
      if (!instance.getSource('src-district-boundary')) {
        loadedBoundaryUrlRef.current = fullBoundaryUrl;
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
      } else if (loadedBoundaryUrlRef.current !== fullBoundaryUrl) {
        loadedBoundaryUrlRef.current = fullBoundaryUrl;
        (instance.getSource('src-district-boundary') as GeoJSONSource).setData(fullBoundaryUrl);
        if (boundaryEnabled) markLayerLoading('district-boundary');
      } else if (boundaryEnabled) {
        syncLoadFromSource('district-boundary');
      }

      if (!boundaryEnabled) clearLayerLoad('district-boundary');

      if (instance.getLayer('overlay-district-boundary-line')) {
        instance.setLayoutProperty('overlay-district-boundary-line', 'visibility', boundaryEnabled ? 'visible' : 'none');
      }
    }

    for (const layer of manifestLayers) {
      if (layer.id === 'basemap' || layer.id === 'district-boundary' || layer.id === 'address-search' || layer.id === 'price-points' || layer.id === 'district-score') continue;
      const enabled = enabledLayerIds.has(layer.id);
      const opacity = opacities[layer.id] ?? defaultOpacityFor(layer.id);

      // 1. WMS 疊圖（活動斷層、斷層敏感區、土壤液化）
      if (layer.serviceType === 'wms' && layer.dataUrl) {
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
          markLayerLoading(layer.id);
        } else if (enabled) {
          syncLoadFromSource(layer.id);
        }
        if (!enabled) clearLayerLoad(layer.id);
        if (instance.getLayer(mapLayerId)) {
          instance.setLayoutProperty(mapLayerId, 'visibility', enabled ? 'visible' : 'none');
          instance.setPaintProperty(mapLayerId, 'raster-opacity', opacity);
        }
        continue;
      }

      // 2. 淹水潛勢（依降雨情境切換靜態 GeoJSON）
      if (layer.id === 'flood-potential') {
        const activeScenarioId = selectedScenarios[layer.id] ?? layer.scenarios?.[0]?.id;
        const activeScenario = layer.scenarios?.find((s) => s.id === activeScenarioId) ?? layer.scenarios?.[0];
        const targetUrl = activeScenario?.dataUrl ?? layer.dataUrl;
        const sourceId = 'src-flood-potential';
        const fillId = 'overlay-flood-potential-fill';
        const lineId = 'overlay-flood-potential-line';

        if (targetUrl) {
          const fullUrl = new URL(targetUrl, window.location.origin).href;
          if (!instance.getSource(sourceId) && enabled) {
            loadedFloodUrlRef.current = fullUrl;
            instance.addSource(sourceId, { type: 'geojson', data: fullUrl });
            markLayerLoading(layer.id);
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
          } else if (instance.getSource(sourceId) && loadedFloodUrlRef.current !== fullUrl) {
            loadedFloodUrlRef.current = fullUrl;
            (instance.getSource(sourceId) as GeoJSONSource).setData(fullUrl);
            if (enabled) markLayerLoading(layer.id);
          } else if (enabled) {
            syncLoadFromSource(layer.id);
          }
        }

        if (!enabled) clearLayerLoad(layer.id);

        if (instance.getLayer(fillId)) {
          instance.setLayoutProperty(fillId, 'visibility', enabled ? 'visible' : 'none');
          instance.setPaintProperty(fillId, 'fill-opacity', opacity);
        }
        if (instance.getLayer(lineId)) {
          instance.setLayoutProperty(lineId, 'visibility', enabled ? 'visible' : 'none');
          instance.setPaintProperty(lineId, 'line-opacity', Math.min(1, opacity + 0.15));
        }
        continue;
      }

      // 3. 實價區級淡色區塊著色（預設關閉，僅在勾選「區塊著色」時顯示）
      if (layer.id === 'district-price' && layer.dataUrl) {
        const fullUrl = new URL(layer.dataUrl, window.location.origin).href;
        const sourceId = 'src-district-price';
        const fillId = 'overlay-district-price-fill';
        const fillVisible = enabled && showPriceFill;

        if (!instance.getSource(sourceId) && fillVisible) {
          loadedPriceUrlRef.current = fullUrl;
          instance.addSource(sourceId, { type: 'geojson', data: fullUrl });
          markLayerLoading(layer.id);
          instance.addLayer({
            id: fillId,
            type: 'fill',
            source: sourceId,
            paint: {
              'fill-color': [
                'case',
                ['==', ['coalesce', ['get', 'sampleCount'], 0], 0],
                '#eceff1',
                [
                  'step',
                  ['coalesce', ['get', 'avgPriceWanPerPing'], 0],
                  '#e8f5e9',
                  65, '#a5d6a7',
                  80, '#ffe082',
                  95, '#ffab91',
                  110, '#e57373',
                ],
              ],
              'fill-opacity': opacity,
            },
          });
        } else if (instance.getSource(sourceId) && loadedPriceUrlRef.current !== fullUrl) {
          loadedPriceUrlRef.current = fullUrl;
          (instance.getSource(sourceId) as GeoJSONSource).setData(fullUrl);
          if (fillVisible) markLayerLoading(layer.id);
        } else if (fillVisible) {
          syncLoadFromSource(layer.id);
        }

        if (!fillVisible) clearLayerLoad(layer.id);

        if (instance.getLayer(fillId)) {
          instance.setLayoutProperty(fillId, 'visibility', fillVisible ? 'visible' : 'none');
          instance.setPaintProperty(fillId, 'fill-opacity', opacity);
        }
        continue;
      }

      // 4. 靜態公共設施點位 POI（zoom < 13 隱藏、zoom ≥ 13 各類別專屬 pictogram 圖示）
      if (isPoiLayerId(layer.id) && layer.serviceType === 'static' && layer.dataUrl) {
        const fullUrl = new URL(layer.dataUrl, window.location.origin).href;
        const sourceId = `src-${layer.id}`;
        const iconsId = `overlay-${layer.id}-icons`;

        const bindPoiEvents = (mapLayerId: string) => {
          if (poiEventsBoundRef.current.has(mapLayerId) || typeof instance.on !== 'function') return;
          poiEventsBoundRef.current.add(mapLayerId);
          instance.on('mouseenter', mapLayerId, () => { instance.getCanvas().style.cursor = 'pointer'; });
          instance.on('mouseleave', mapLayerId, () => { instance.getCanvas().style.cursor = ''; });
          instance.on('click', mapLayerId, (ev) => {
            if (locationModeArmedRef.current) return; // 位置評分模式：不開設施 Popup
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

            poiPopupRef.current?.remove();
            poiPopupRef.current = new Popup({ offset: 14, closeButton: true, closeOnClick: true, maxWidth: '280px' })
              .setLngLat(coords)
              .setDOMContent(popupEl)
              .addTo(instance);
          });
        };

        if (!instance.getSource(sourceId) && enabled) {
          registerPoiIconsOnMap(instance);
          loadedPoiUrlsRef.current.set(layer.id, fullUrl);
          instance.addSource(sourceId, { type: 'geojson', data: fullUrl });
          markLayerLoading(layer.id);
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
        } else if (instance.getSource(sourceId) && loadedPoiUrlsRef.current.get(layer.id) !== fullUrl) {
          loadedPoiUrlsRef.current.set(layer.id, fullUrl);
          (instance.getSource(sourceId) as GeoJSONSource).setData(fullUrl);
          if (enabled) markLayerLoading(layer.id);
        } else if (enabled) {
          syncLoadFromSource(layer.id);
        }

        if (!enabled) clearLayerLoad(layer.id);

        if (instance.getLayer(iconsId)) {
          instance.setLayoutProperty(iconsId, 'visibility', enabled ? 'visible' : 'none');
          instance.setPaintProperty(iconsId, 'icon-opacity', opacity);
        }
      }
    }

    // 維持正確疊加順序（斷層線在面狀之上、POI 在建物圖示之下以保價格清晰）
    const orderedIds: string[] = [];
    for (const key of OVERLAY_Z_ORDER) {
      if (key === 'district-price-fill') orderedIds.push('overlay-district-price-fill');
      else if (key === 'flood-potential') orderedIds.push('overlay-flood-potential-fill', 'overlay-flood-potential-line');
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
      else orderedIds.push(`overlay-${key}`);
    }
    for (const mapLayerId of orderedIds) {
      if (instance.getLayer(mapLayerId)) instance.moveLayer(mapLayerId);
    }
  }, [manifestLayers, enabledLayerIds, showPriceFill, opacities, selectedScenarios, priceLayerDataUrl, mapReadyTick, layerRetryTick, markLayerLoading, clearLayerLoad]);

  // 滑鼠移到行政區卡片時，以 filter 高亮該區輪廓（不重畫整張地圖）
  useEffect(() => {
    const instance = map.current;
    if (!instance || !mapLoadedRef.current || typeof instance.setFilter !== 'function') return;
    const filterExpr = ['==', ['get', 'district'], hoveredDistrict ?? ''] as unknown as maplibregl.FilterSpecification;
    if (instance.getLayer('overlay-district-highlight-line')) {
      instance.setFilter('overlay-district-highlight-line', filterExpr);
    }
    if (instance.getLayer('overlay-district-highlight-fill')) {
      instance.setFilter('overlay-district-highlight-fill', filterExpr);
    }
  }, [hoveredDistrict, mapReadyTick]);

  // 嫌惡設施子類別顯示篩選：把可見子類別組成的 filter 套到設施 symbol 圖層（純顯示，絕不影響評分）
  useEffect(() => {
    const instance = map.current;
    if (!instance || !mapLoadedRef.current || typeof instance.setFilter !== 'function') return;
    const iconsLayerId = 'overlay-poi-nimby-facilities-icons';
    if (!instance.getLayer(iconsLayerId)) return;
    const filter = buildNimbyMapFilter(nimbyDisplayFilter);
    instance.setFilter(iconsLayerId, filter as unknown as maplibregl.FilterSpecification);
  }, [nimbyDisplayFilter, mapReadyTick, enabledLayerIds, manifestLayers, cityId]);

  // 掛載／更新 12 張行政區均價互動卡片（MapLibre Marker）
  useEffect(() => {
    const instance = map.current;
    if (!instance || !mapLoadedRef.current || typeof Marker !== 'function') return;

    for (const item of districtMarkersRef.current) item.marker.remove();
    districtMarkersRef.current = [];

    if (!enabledLayerIds.has('district-price') || effectiveDistrictCards.length === 0) return;

    const currentZoom = typeof instance.getZoom === 'function' ? instance.getZoom() : taipeiZoom;
    const initialFaded = currentZoom < DISTRICT_CARD_MIN_ZOOM || currentZoom >= DISTRICT_CARD_MAX_ZOOM;

    const created: { marker: Marker; button: HTMLButtonElement; district: string }[] = [];
    for (const cardData of effectiveDistrictCards) {
      const { wrapper, button } = createDistrictMarkerElement(cardData, {
        showScore: scoreModeEnabled,
        onHoverStart: (district) => setHoveredDistrict(district),
        onHoverEnd: (district) => setHoveredDistrict((prev) => (prev === district ? null : prev)),
        onClick: (data) => {
          const reduced = prefersReducedMotion();
          const leftPadding = drawerOpenRef.current && window.innerWidth >= DRAWER_DESKTOP_BREAKPOINT ? 410 : 80;
          instance.fitBounds(
            [[data.bbox[0], data.bbox[1]], [data.bbox[2], data.bbox[3]]],
            {
              padding: { top: 90, right: 70, bottom: 70, left: leftPadding },
              duration: reduced ? 0 : 650,
              maxZoom: 13.5,
            },
          );
        },
      });
      if (initialFaded) button.classList.add('is-faded');
      const marker = new Marker({ element: wrapper, anchor: 'center' })
        .setLngLat([cardData.labelLng, cardData.labelLat])
        .addTo(instance);
      created.push({ marker, button, district: cardData.district });
    }
    districtMarkersRef.current = created;

    return () => {
      for (const item of districtMarkersRef.current) item.marker.remove();
      districtMarkersRef.current = [];
    };
  }, [effectiveDistrictCards, enabledLayerIds, mapReadyTick, scoreModeEnabled]);

  // 評分模式或寺廟計分偏好切換時同步既有價格標籤的滑過評分提示
  useEffect(() => {
    for (const item of buildingMarkersRef.current.values()) {
      updateBuildingMarkerTooltipScore(item.button, item.props, scoreModeEnabled, includeTempleNimby);
    }
  }, [scoreModeEnabled, includeTempleNimby]);

  // 逐棟成交圖層開關、篩選條件、索引載入完成或地圖就緒時同步叢集、WebGL 圖示與價格標籤
  useEffect(() => {
    void syncPricePointsViewport();
  }, [pricePointsEnabled, pricePointsIndex, priceFilter, searchFilter, includeTempleNimby, mapReadyTick, syncPricePointsViewport]);

  // 專注模式：選取建物時畫 500／1000／1500m 距離圈並把建物圖層篩到只剩該棟；
  // 取消選取（關閉面板或 Esc）時清掉圈圈並還原全部建物，狀態不留半套。
  useEffect(() => {
    const focusId = selectedBuilding?.id ?? null;
    focusBuildingIdRef.current = focusId;
    const instance = map.current;
    if (instance && mapLoadedRef.current && typeof instance.getSource === 'function') {
      if (!instance.getSource('src-focus-circles')) {
        instance.addSource('src-focus-circles', { type: 'geojson', data: EMPTY_FOCUS_CIRCLES });
        instance.addLayer({
          id: 'overlay-focus-circles-fill',
          type: 'fill',
          source: 'src-focus-circles',
          filter: ['==', ['get', 'kind'], 'ring'],
          paint: { 'fill-color': '#0284c7', 'fill-opacity': 0.05 },
        });
        instance.addLayer({
          id: 'overlay-focus-circles-line',
          type: 'line',
          source: 'src-focus-circles',
          filter: ['==', ['get', 'kind'], 'ring'],
          paint: { 'line-color': '#0369a1', 'line-width': 1.4, 'line-opacity': 0.8 },
        });
        instance.addLayer({
          id: 'overlay-focus-circles-label',
          type: 'symbol',
          source: 'src-focus-circles',
          filter: ['==', ['get', 'kind'], 'label'],
          layout: {
            'text-field': ['get', 'label'],
            'text-size': 12,
            'text-anchor': 'bottom',
            'text-offset': [0, -0.35],
            'text-allow-overlap': true,
            'text-ignore-placement': true,
          },
          paint: {
            'text-color': '#075985',
            'text-halo-color': '#ffffff',
            'text-halo-width': 1.4,
          },
        });
      }
      // 距離圈中心：建物專注模式用建物座標；位置評分用評分點座標（兩者互斥，同時只會有一個）
      const coords = focusId
        ? buildingCoordsRef.current.get(focusId)
        : locationPoint
          ? ([locationPoint.lng, locationPoint.lat] as LngLat)
          : undefined;
      const src = instance.getSource('src-focus-circles') as GeoJSONSource | undefined;
      if (src && typeof src.setData === 'function') {
        src.setData(coords ? buildFocusCirclesGeoJson(coords) : EMPTY_FOCUS_CIRCLES);
      }
      // 距離圈固定壓在建物圖示之下，避免遮住被選建物的標記
      if (instance.getLayer('overlay-price-points-hover-ring')) {
        for (const lid of ['overlay-focus-circles-fill', 'overlay-focus-circles-line', 'overlay-focus-circles-label']) {
          if (instance.getLayer(lid)) instance.moveLayer(lid, 'overlay-price-points-hover-ring');
        }
      }
      if (!focusId && typeof instance.setFilter === 'function' && instance.getLayer('overlay-price-points-icon-hover')) {
        instance.setFilter('overlay-price-points-icon-hover', ['==', ['get', 'buildingId'], '']);
      }
    }
    void syncPricePointsViewportRef.current();
  }, [selectedBuilding, locationPoint, mapReadyTick]);

  // 位置評分圖釘：評分點存在時顯示，可隨重新點選移動；清除評分點時一併移除。
  useEffect(() => {
    const instance = map.current;
    if (!locationPoint) {
      locationMarkerRef.current?.remove();
      locationMarkerRef.current = null;
      return;
    }
    if (!instance || !mapLoadedRef.current || typeof Marker !== 'function') return;
    if (!locationMarkerRef.current) {
      const pinEl = document.createElement('div');
      pinEl.className = 'location-score-pin';
      pinEl.setAttribute('aria-label', locationPoint.label ?? '位置評分點');
      locationMarkerRef.current = new Marker({ element: pinEl, anchor: 'bottom' })
        .setLngLat([locationPoint.lng, locationPoint.lat])
        .addTo(instance);
    } else {
      locationMarkerRef.current.setLngLat([locationPoint.lng, locationPoint.lat]);
    }
  }, [locationPoint, mapReadyTick]);

  // 選到建物時退出位置評分（建物專注與位置專注互斥，避免圈圈與面板同時指向不同目標）。
  useEffect(() => {
    if (selectedBuilding) {
      setLocationPoint(null);
      setLocationScore(null);
      setLocationDistrict(null);
      setLocationPoiSummary(null);
      setLocationModeArmed(false);
    }
  }, [selectedBuilding]);

  // 位置評分模式啟用但尚未選點時，Esc 直接退出模式（有評分點時由面板自己的 Esc 處理）。
  useEffect(() => {
    if (!locationModeArmed || locationPoint) return;
    function onKeyDown(ev: KeyboardEvent) {
      if (ev.key === 'Escape') setLocationModeArmed(false);
    }
    window.addEventListener('keydown', onKeyDown);
    return () => window.removeEventListener('keydown', onKeyDown);
  }, [locationModeArmed, locationPoint]);

  // 位置評分主流程：涵蓋檢查（行政區界）→ 組裝該城市量測資料（快取）→ 即時量測評分 → 圈內設施統計。
  useEffect(() => {
    if (!locationPoint) return;
    const seq = ++locationSeqRef.current;
    setLocationStatus('loading');
    setLocationScore(null);
    setLocationDistrict(null);
    setLocationPoiSummary(null);
    const layersSnapshot = manifestLayers;
    const point: LngLat = [locationPoint.lng, locationPoint.lat];
    void (async () => {
      try {
        const boundaryLayer = layersSnapshot.find((l) => l.id === 'district-boundary');
        const boundaryUrl = boundaryLayer?.dataUrl ?? priceLayerDataUrl;
        let district: string | null = null;
        if (boundaryUrl) {
          const boundary = (await fetchJsonCached(boundaryUrl)) as BoundaryFeatureCollection;
          district = findDistrictAtPoint(boundary, point[0], point[1]);
          if (!district) {
            if (seq === locationSeqRef.current) setLocationStatus('outside');
            return;
          }
        }
        let scorerEntry = locationScorerPromiseRef.current;
        if (!scorerEntry || scorerEntry.cityId !== cityId) {
          const promise = (async () => {
            const collection = await collectLocationMeasureInput(layersSnapshot, fetchJsonCached, getCityConfig(cityId).transitScoring);
            return createLocationScorer(collection);
          })();
          scorerEntry = { cityId, promise };
          locationScorerPromiseRef.current = scorerEntry;
        }
        const scorer = await scorerEntry.promise;
        if (seq !== locationSeqRef.current) return;
        const rawScore = scorer.scoreAt(point[0], point[1]);
        setLocationDistrict(district);
        setLocationScore(markUnavailableFactors(rawScore, { floodAvailable: scorer.floodAvailable }));
        setLocationStatus('ready');
        const summarySeq = ++locationSummarySeqRef.current;
        const summaries = await buildPoiSummary(point);
        if (seq === locationSeqRef.current && summarySeq === locationSummarySeqRef.current) {
          setLocationPoiSummary(summaries);
        }
      } catch {
        if (seq === locationSeqRef.current) setLocationStatus('error');
      }
    })();
  }, [locationPoint, cityId, manifestLayers, priceLayerDataUrl, fetchJsonCached, buildPoiSummary]);

  // 專注模式圈內設施統計：計算被選建物 500／1000／1500m 內的各類設施累計數量，顯示於明細面板。
  useEffect(() => {
    if (!selectedBuilding) {
      setFocusPoiSummary(null);
      return;
    }
    const center = buildingCoordsRef.current.get(selectedBuilding.id);
    if (!center) {
      setFocusPoiSummary(null);
      return;
    }
    const seq = ++focusSummarySeqRef.current;
    setFocusPoiSummary(null);
    void (async () => {
      const summaries = await buildPoiSummary(center);
      if (seq === focusSummarySeqRef.current) setFocusPoiSummary(summaries);
    })();
  }, [selectedBuilding, buildPoiSummary]);

  // 切換單價／總價顯示模式時原地更新標籤並重算避讓
  useEffect(() => {
    for (const item of buildingMarkersRef.current.values()) {
      updateBuildingMarkerLabel(item.button, item.props, priceDisplayMode);
    }
    void syncPricePointsViewport();
  }, [priceDisplayMode, syncPricePointsViewport]);

  function handleSelectAddressCandidate(candidate: SearchCandidate) {
    const instance = map.current;
    if (!instance) return;

    searchMarkerRef.current?.remove();
    searchMarkerRef.current = null;
    const lookupSeq = ++searchLookupSeqRef.current;

    const reduced = prefersReducedMotion();
    const targetZoom = candidate.kind === 'address' ? 17 : 15.5;
    if (typeof instance.flyTo === 'function') {
      instance.flyTo({
        center: [candidate.lng, candidate.lat],
        zoom: targetZoom,
        duration: reduced ? 0 : 800,
      });
    } else {
      instance.jumpTo({ center: [candidate.lng, candidate.lat], zoom: targetZoom });
    }

    let popupContent: HTMLDivElement | null = null;
    if (typeof Marker === 'function' && typeof Popup === 'function') {
      const pinEl = document.createElement('div');
      pinEl.className = 'search-result-pin';
      pinEl.setAttribute('aria-label', candidate.label);

      popupContent = document.createElement('div');
      popupContent.className = 'search-popup-content';
      const title = document.createElement('strong');
      title.textContent = candidate.label;
      const note = document.createElement('div');
      note.className = 'search-popup-note';
      note.textContent = candidate.kind === 'address'
        ? '門牌位置僅供定位參考，實際以主管機關資料為準。'
        : '路段中心點，可再輸入門牌號精準定位。';
      popupContent.append(title, note);

      const popup = new Popup({ offset: 22, closeButton: true, closeOnClick: false }).setDOMContent(popupContent);
      const marker = new Marker({ element: pinEl, anchor: 'bottom' })
        .setLngLat([candidate.lng, candidate.lat])
        .setPopup(popup)
        .addTo(instance);
      marker.togglePopup();
      searchMarkerRef.current = marker;
    }

    // 若選到完整門牌，查詢該棟近 4 季成交紀錄：有紀錄自動開啟明細；
    // 無成交建物時改進入位置評分，直接以該門牌座標即時計算環境分數（搜尋圖釘由評分圖釘與面板承接）。
    if (candidate.kind === 'address') {
      void ensureDistrictPointsLoaded(candidate.district).then((loaded) => {
        if (lookupSeq !== searchLookupSeqRef.current) return;
        const normalizedCandidate = candidate.label.replace(/台/g, '臺');
        const matched = loaded?.fc.features.find((f) => {
          if (f.properties.address === normalizedCandidate) return true;
          const [lng, lat] = f.geometry.coordinates;
          return Math.abs(lng - candidate.lng) < 1e-5 && Math.abs(lat - candidate.lat) < 1e-5 &&
            f.properties.address.replace(/舘/g, '館') === normalizedCandidate.replace(/舘/g, '館');
        });
        if (matched) {
          setSelectedBuilding(matched.properties);
        } else {
          searchMarkerRef.current?.remove();
          searchMarkerRef.current = null;
          enterLocationScore(candidate.lng, candidate.lat, candidate.label);
        }
      });
    }
  }

  function handleToggleLayer(layerId: string) {
    if (enabledLayerIds.has(layerId)) clearLayerLoad(layerId);
    setEnabledLayerIds((prev) => {
      const next = new Set(prev);
      if (next.has(layerId)) next.delete(layerId);
      else next.add(layerId);
      return next;
    });
  }

  /** 圖層載入失敗後重試：移除該圖層的 source／map layer 並重置已載 URL 紀錄，
   * 讓 overlay 同步 effect 以全新 source 重新載入（狀態回到 loading）。 */
  function handleRetryLayer(layerId: string) {
    clearLayerLoad(layerId);
    const instance = map.current;
    if (instance && typeof instance.getLayer === 'function') {
      const candidateLayerIds = [
        `overlay-${layerId}`,
        `overlay-${layerId}-icons`,
        `overlay-${layerId}-fill`,
        `overlay-${layerId}-line`,
      ];
      if (layerId === 'district-boundary') {
        candidateLayerIds.push('overlay-district-boundary-line', 'overlay-district-highlight-fill', 'overlay-district-highlight-line');
      }
      if (layerId === 'flood-potential') {
        candidateLayerIds.push('overlay-flood-potential-fill', 'overlay-flood-potential-line');
      }
      for (const mapLayerId of candidateLayerIds) {
        if (instance.getLayer(mapLayerId)) instance.removeLayer(mapLayerId);
      }
      const sourceId = sourceIdForLayerId(layerId);
      if (typeof instance.getSource === 'function' && instance.getSource(sourceId)) {
        instance.removeSource(sourceId);
      }
    }
    if (layerId === 'flood-potential') loadedFloodUrlRef.current = null;
    if (layerId === 'district-price') loadedPriceUrlRef.current = null;
    if (layerId === 'district-boundary') loadedBoundaryUrlRef.current = null;
    loadedPoiUrlsRef.current.delete(layerId);
    setLayerRetryTick((tick) => tick + 1);
  }

  function handleOpacityChange(layerId: string, opacity: number) {
    setOpacities((prev) => ({ ...prev, [layerId]: opacity }));
  }

  function handleScenarioChange(layerId: string, scenarioId: string) {
    setSelectedScenarios((prev) => ({ ...prev, [layerId]: scenarioId }));
  }

  function handleResetView() {
    const instance = map.current;
    if (!instance) return;
    const city = getCityConfig(cityRef.current);
    instance.jumpTo({ center: city.center, zoom: city.defaultZoom });
  }

  function handleJumpToFaultSensitiveDemo() {
    // 確保勾選活動斷層地質敏感區，且不影響活動斷層線等其他圖層獨立開關
    setEnabledLayerIds((prev) => {
      if (prev.has('fault-sensitive-zone')) return prev;
      const next = new Set(prev);
      next.add('fault-sensitive-zone');
      return next;
    });
    const instance = map.current;
    if (!instance) return;
    const reduced = prefersReducedMotion();
    if (typeof instance.flyTo === 'function') {
      instance.flyTo({
        center: FAULT_SENSITIVE_DEMO_CENTER,
        zoom: FAULT_SENSITIVE_DEMO_ZOOM,
        duration: reduced ? 0 : 950,
      });
    } else {
      instance.jumpTo({
        center: FAULT_SENSITIVE_DEMO_CENTER,
        zoom: FAULT_SENSITIVE_DEMO_ZOOM,
      });
    }
  }

  const activeCity = getCityConfig(cityId);
  const loadingLayerNames = loadingLayerIds(layerLoadStates)
    .filter((id) => enabledLayerIds.has(id))
    .map((id) => {
      const layer = manifestLayers.find((l) => l.id === id);
      return layer ? getLayerDisplayName(layer) : id;
    });
  const mapStatus = mapFailed
    ? '目前無法啟動地圖，請確認瀏覽器支援 WebGL。'
    : manifestBasemapUrl
      ? (cityId === DEFAULT_CITY_ID ? '已載入台北市底圖。' : `已載入${activeCity.name}底圖。`)
      : devBasemapUrl
        ? '本機底圖預覽。'
        : '目前未提供底圖。你仍可平移及縮放。';

  return (
    <main className="app-viewport">
      <section
        aria-label={cityId === DEFAULT_CITY_ID ? '台北市地圖' : `${activeCity.name}地圖`}
        className="map-frame"
        data-price-points-stats={JSON.stringify({
          ...pricePointsStats,
          matchedBuildings: globalFilterSummary.matchedBuildingCount,
          matchedTransactions: globalFilterSummary.matchedTransactionCount,
          globalFilterRecomputeMs: globalFilterSummary.recomputeMs,
        })}
      >
        <div ref={container} className="map-canvas" />

        <LayerPanel
          drawerOpen={drawerOpen}
          activeCategory={activeCategory}
          onDrawerOpenChange={handleDrawerOpenChange}
          onActiveCategoryChange={handleActiveCategoryChange}
          layers={manifestLayers}
          loading={manifestLoading}
          manifestError={releaseUnavailable}
          enabledLayerIds={enabledLayerIds}
          showPriceFill={showPriceFill}
          priceDisplayMode={priceDisplayMode}
          opacities={opacities}
          selectedScenarios={selectedScenarios}
          priceSummary={priceSummary}
          disableEscapeClose={Boolean(selectedBuilding) || Boolean(locationPoint)}
          pricePointsFilterSlot={(
            <PriceFilterControls
              filter={priceFilter}
              categoryCounts={globalFilterSummary.categoryBuildingCounts}
              loadingAllDistricts={loadingAllDistricts}
              tabIndex={drawerOpen ? undefined : -1}
              onChange={handlePriceFilterChange}
            />
          )}
          nimbyFilterSlot={(
            <NimbyFilterControls
              filter={nimbyDisplayFilter}
              tabIndex={drawerOpen ? undefined : -1}
              onChange={handleNimbyDisplayFilterChange}
            />
          )}
          layerLoadStates={layerLoadStates}
          onRetryLayer={handleRetryLayer}
          onToggleLayer={handleToggleLayer}
          onTogglePriceFill={() => setShowPriceFill((prev) => !prev)}
          onPriceDisplayModeChange={setPriceDisplayMode}
          onJumpToFaultSensitiveDemo={handleJumpToFaultSensitiveDemo}
          onOpacityChange={handleOpacityChange}
          onScenarioChange={handleScenarioChange}
        />

        <button
          type="button"
          className={`search-panel-toggle-btn${searchPanelOpen ? ' is-active' : ''}`}
          aria-label="開啟搜尋與篩選"
          aria-expanded={searchPanelOpen}
          title="搜尋與篩選"
          onClick={() => {
            if (!searchPanelOpen) handleDrawerOpenChange(false);
            setSearchPanelOpen((prev) => !prev);
          }}
        >
          <svg viewBox="0 0 24 24" width="20" height="20" aria-hidden="true" fill="none" stroke="currentColor" strokeWidth="2">
            <circle cx="11" cy="11" r="7" />
            <path d="M20 20l-3.5-3.5" strokeLinecap="round" />
          </svg>
        </button>

        <SearchFilterPanel
          open={searchPanelOpen}
          cityName={activeCity.name}
          pricePointsAvailable={Boolean(pricePointsIndex)}
          addressSearchSlot={(
            <AddressSearch
              roadsIndexUrl={roadsIndexUrl}
              cityName={activeCity.name}
              onSelectCandidate={(candidate) => {
                handleSelectAddressCandidate(candidate);
                setSearchPanelOpen(false);
              }}
            />
          )}
          filter={searchFilter}
          matchedBuildingCount={globalFilterSummary.matchedBuildingCount}
          totalBuildingCount={allLoadedFeatures.length}
          loadingAllDistricts={loadingAllDistricts}
          onFilterChange={handleSearchFilterChange}
          onClearAll={handleClearAllFilters}
          clearDisabled={!searchFilterActive && !filterActive}
          onClose={() => setSearchPanelOpen(false)}
        />

        {loadingLayerNames.length > 0 && (
          <div className="map-layer-loading" role="status" aria-live="polite">
            <span className="layer-spinner" aria-hidden="true" />
            <span>圖層載入中：{loadingLayerNames.join('、')}</span>
          </div>
        )}

        {citySwitchPending && (
          <CityLoadingOverlay
            cityName={activeCity.name}
            error={releaseUnavailable}
            onRetry={handleRetryCityLoad}
          />
        )}

        <div className={`map-top-bar${drawerOpen ? ' has-drawer-open' : ''}`}>
          <h1 className="floating-brand">台灣買房環境查詢地圖</h1>
          <div className="city-switcher">
            <select
              className="city-switcher-select"
              aria-label="切換城市"
              value={cityId}
              onChange={(ev) => handleCityChange(ev.target.value)}
            >
              {CITY_CONFIGS.map((city) => (
                <option key={city.id} value={city.id}>
                  {city.name}
                </option>
              ))}
            </select>
          </div>
          <button
            type="button"
            className="settings-gear-btn"
            aria-label="設定"
            title="設定"
            onClick={() => setSettingsOpen(true)}
          >
            <svg viewBox="0 0 24 24" width="20" height="20" aria-hidden="true" focusable="false">
              <path
                fill="currentColor"
                d="M19.14 12.94c.04-.3.06-.61.06-.94s-.02-.64-.07-.94l2.03-1.58a.49.49 0 0 0 .12-.61l-1.92-3.32a.488.488 0 0 0-.59-.22l-2.39.96c-.5-.38-1.03-.7-1.62-.94l-.36-2.54a.484.484 0 0 0-.48-.41h-3.84c-.24 0-.43.17-.47.41l-.36 2.54c-.59.24-1.13.57-1.62.94l-2.39-.96c-.22-.08-.47 0-.59.22L2.74 8.87c-.12.21-.08.47.12.61l2.03 1.58c-.05.3-.09.63-.09.94s.02.64.07.94l-2.03 1.58a.49.49 0 0 0-.12.61l1.92 3.32c.12.22.37.29.59.22l2.39-.96c.5.38 1.03.7 1.62.94l.36 2.54c.05.24.24.41.48.41h3.84c.24 0 .44-.17.47-.41l.36-2.54c.59-.24 1.13-.56 1.62-.94l2.39.96c.22.08.47 0 .59-.22l1.92-3.32c.12-.22.07-.47-.12-.61l-2.01-1.58ZM12 15.6a3.6 3.6 0 1 1 0-7.2 3.6 3.6 0 0 1 0 7.2Z"
              />
            </svg>
          </button>
        </div>

        <SettingsPanel
          open={settingsOpen}
          includeTempleNimby={includeTempleNimby}
          onIncludeTempleNimbyChange={setIncludeTempleNimby}
          onClose={() => setSettingsOpen(false)}
        />

        <ActiveFilterBar
          filter={priceFilter}
          drawerOpen={drawerOpen}
          matchedBuildingCount={globalFilterSummary.matchedBuildingCount}
          matchedTransactionCount={globalFilterSummary.matchedTransactionCount}
          loadingAllDistricts={loadingAllDistricts}
          onChange={handlePriceFilterChange}
        />

        {hoveredWebglTooltip && (
          <div
            className="webgl-hover-tooltip"
            style={{ left: `${hoveredWebglTooltip.x}px`, top: `${hoveredWebglTooltip.y}px` }}
            role="tooltip"
          >
            <strong className="building-tooltip-addr">{hoveredWebglTooltip.props.address}</strong>
            <span className="building-tooltip-type">
              {(BUILDING_CATEGORY_MAP[hoveredWebglTooltip.props.buildingCategory ?? 'other'] ?? BUILDING_CATEGORY_MAP.other).shortLabel}
              {' · '}
              {hoveredWebglTooltip.props.ageYears !== null ? `屋齡 ${hoveredWebglTooltip.props.ageYears.toFixed(1)} 年` : '屋齡未知'}
              （{(AGE_TIER_MAP[hoveredWebglTooltip.props.ageTier ?? 'unknown'] ?? AGE_TIER_MAP.unknown).shortTag}）
              {' · '}
              {formatElevatorLabel(hoveredWebglTooltip.props.hasElevator ?? null)}
            </span>
            <span className="building-tooltip-meta">
              共 {hoveredWebglTooltip.props.count} 筆 · 最近 {hoveredWebglTooltip.props.latest?.date ?? hoveredWebglTooltip.props.latestAny?.date ?? '未知'}
            </span>
            {!hoveredWebglTooltip.props.latest && (
              <span className="building-tooltip-special">※ 特殊交易，可能偏離市價</span>
            )}
            {scoreModeEnabled && hoveredWebglTooltip.props.livability && (() => {
              const summary = formatLivabilityTooltipSummary(
                applyTempleNimbyPreference(hoveredWebglTooltip.props.livability, includeTempleNimby),
              );
              return (
                <span className="building-tooltip-score-block">
                  <span className="building-tooltip-score-head">{summary.headline}</span>
                  <span className="building-tooltip-score-pos">{summary.positiveLine}</span>
                  <span className={`building-tooltip-score-ded${summary.hasDeduction ? ' is-deduction' : ''}`}>
                    {summary.deductionLine}
                  </span>
                </span>
              );
            })()}
          </div>
        )}

        <button
          type="button"
          className="reset-view-btn"
          disabled={mapFailed}
          onClick={handleResetView}
        >
          {cityId === DEFAULT_CITY_ID ? '回到台北市' : `回到${activeCity.name}`}
        </button>

        <button
          type="button"
          className={`location-score-btn${locationModeArmed ? ' is-active' : ''}`}
          aria-pressed={locationModeArmed}
          disabled={mapFailed}
          onClick={() => {
            if (locationModeArmed) closeLocationScore();
            else setLocationModeArmed(true);
          }}
        >
          位置評分
        </button>

        {locationModeArmed && (
          <div className="location-mode-hint" role="status">
            位置評分模式：點按地圖任意位置，即時計算該點的環境分數
            {locationPoint ? '；再點其他位置可移動評分點' : ''}
            。按 Esc 或關閉面板退出。
          </div>
        )}

        <BuildingPriceDetail
          building={selectedBuilding}
          period={pricePointsIndex?.period ?? priceSummary?.period ?? null}
          priceFilter={priceFilter}
          showScore={scoreModeEnabled}
          includeTempleNimby={includeTempleNimby}
          poiSummary={focusPoiSummary}
          onClose={() => setSelectedBuilding(null)}
        />

        <LocationScorePanel
          point={locationPoint}
          district={locationDistrict}
          status={locationStatus}
          score={locationScore}
          includeTempleNimby={includeTempleNimby}
          poiSummary={locationPoiSummary}
          onClose={closeLocationScore}
        />

        <div className={`map-bottom-hud${drawerOpen ? ' has-drawer-open' : ''}`}>
          <p className="map-status" role="status">
            {mapStatus}
            {releaseUnavailable && ' 目前也未提供可用圖層。'}
          </p>
          {!mapFailed && (
            <p className="map-position">中心 {camera.lat.toFixed(4)}° N，{camera.lng.toFixed(4)}° E　縮放 {camera.zoom.toFixed(1)}</p>
          )}
        </div>
      </section>
    </main>
  );
}

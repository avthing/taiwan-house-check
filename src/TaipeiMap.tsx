/// <reference types="vite/client" />

import { Map as MapLibreMap, Marker, Popup } from 'maplibre-gl';
import type { GeoJSONSource, LngLatLike } from 'maplibre-gl';
import { useCallback, useEffect, useMemo, useRef, useState } from 'react';
import shellStyles from './AppShell.module.css';
import { ActiveFilterBar } from './ActiveFilterBar';
import { AddressSearch } from './AddressSearch';
import type { SearchCandidate } from './addressNormalize';
import { escapePriority, useEscapeLayer } from './escapeLayers';
import { getBuildingSpriteId, registerBuildingIconsOnMap } from './buildingIconSprites';
import { applyBuildingMarkerTierStyle, createBuildingPricePillElement, updateBuildingMarkerLabel, updateBuildingMarkerTooltipScore } from './BuildingMarker';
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
import { formatLivabilityTooltipSummary, resolveScoreView } from './livabilityScore';
import { SCORE_THRESHOLD_VERSION } from './scoreThresholds';
import type { BuildingLivabilityScore } from './livabilityScore';
import { Inspector } from './Inspector';
import { AddToComparison, ComparisonPanel, ComparisonTray } from './PlaceComparisonPanel';
import { COMPARISON_SLOTS, isWithinCityBounds, omitComparisonFromUrl } from './placeComparison';
import type { ComparisonPlace } from './placeComparison';
import { useComparisonBoundary, useComparisonMarkers, useComparisonScores, useDesktopComparison } from './usePlaceComparison';
import { track } from './analytics/track';
import { SettingsPanel } from './SettingsPanel';
import { FeedbackPanel } from './FeedbackPanel';
import type { FeedbackPageInfo } from './FeedbackPanel';
import { TopBar } from './TopBar';
import { GuideTour } from './GuideTour';
import { GUIDE_IDLE, advanceGuide, endGuide, startGuide } from './guideTourLogic';
import type { GuideState, GuideStepId } from './guideTourLogic';
import { Workspace } from './Workspace';
import type { WorkspaceTab } from './Workspace';
import {
  AGE_TIER_MAP,
  BUILDING_CATEGORY_MAP,
  MAX_VISIBLE_BUILDING_MARKERS,
  PRICE_POINTS_CLUSTER_MIN_ZOOM,
  PRICE_POINTS_ICON_MIN_ZOOM,
  PRICE_POINTS_LABEL_MIN_ZOOM,
  bboxIntersects,
  buildingPriceStepExpression,
  computeBuildingPriceTiers,
  formatElevatorLabel,
  selectNonOverlappingLabelBuildings,
} from './buildingPointsTypes';
import type {
  BuildingPointFeature,
  BuildingPointProperties,
  BuildingPointsDistrictGeoJson,
  BuildingPointsIndex,
} from './buildingPointsTypes';
import { CITY_CONFIGS, DEFAULT_CITY_ID, getCityConfig } from './cityConfig';
import { CityLoadingOverlay } from './CityLoadingOverlay';
import { createDistrictMarkerElement } from './DistrictPriceCard';
import {
  DEFAULT_MAP_CENTER,
  DEFAULT_MAP_ZOOM,
  DISTRICT_CARD_MAX_ZOOM,
  DISTRICT_CARD_MIN_ZOOM,
  DRAWER_DESKTOP_BREAKPOINT,
  DRAWER_STORAGE_KEY,
  prefersReducedMotion,
} from './districtCardConfig';
import type { DistrictCardData } from './districtCardConfig';
import { LayerPanel } from './LayerPanel';
import type { DistrictPriceSummary } from './LayerPanel';
import { loadingLayerIds, reduceLayerLoadSignal, sourceIdForLayerId } from './layerLoading';
import type { LayerLoadStateMap } from './layerLoading';
import { syncOverlayLayers } from './overlayLayers';
import { useWmsFallbackLayerIds } from './wmsHealth';
import { computeDistrictPriceTiers } from './districtPriceTiers';
import { getLayerDisplayName } from './layerTypes';
import type { LayerEntry, LayerManifest } from './layerTypes';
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
import { applyBuildingFilters, recomputeFilteredDistrictCards } from './buildingFilters';
import type { PriceFilterState } from './priceFilter';
import { applyPriceFilterView, toPriceFilterView } from './priceFilterView';
import { mountMapRuntime } from './mapRuntime';
import { useMapAnalytics } from './analytics/useMapAnalytics';
import { ConsentBanner } from './consent/ConsentControls';
import { WhatsNewDialog } from './WhatsNewDialog';
import { mapStore, useMapStore } from './store/mapStore';
import { loadInspectorWidth, saveInspectorWidth } from './inspectorWidth';
import { installUrlSync } from './store/urlSync';
import { PricePointsStore } from './pricePointsData';
import { buildNimbyMapFilter, visibleNimbySubcategories } from './nimbyDisplayFilter';
import type { NimbyDisplayFilterState } from './nimbyDisplayFilter';
import { SearchBuildingAgeControls, SearchFilterPanel } from './SearchFilterPanel';
import {
  createDefaultSearchFilter,
  isSearchFilterActive,
} from './searchFilter';
import { ConditionFinderPanel } from './ConditionFinderPanel';
import type { FinderStatus } from './ConditionFinderPanel';
import { FinderQuick } from './FinderQuick';
import { applyFinderCriteriaToSearchFilter, finderCriteriaFromSearchFilter } from './finderFilterBridge';
import { VerdictCard } from './VerdictCard';
import { loadNoviceAdvancedOpen, saveNoviceAdvancedOpen } from './noviceAdvanced';
import type { FinderCriteria, FinderResultItem } from './conditionFinder';
import {
  clearSavedFinderState,
  readSavedFinderState,
  saveFinderState,
} from './conditionFinderData';
import { runFinderSearch } from './conditionFinderData';
import type {
  FinderLoadProgress,
  FinderPersistedState,
  FinderSearchOutcome,
} from './conditionFinderData';
import type { BuildingSearchFilterState } from './searchFilter';

const taipeiCenter = DEFAULT_MAP_CENTER satisfies LngLatLike;
const taipeiZoom = DEFAULT_MAP_ZOOM;

/** 條件找房搜尋中狀態最短可見時間（毫秒）：快取命中時篩選瞬間完成，低於此值使用者看不見載入回饋。 */
const FINDER_MIN_LOADING_MS = 300;

/**
 * 等瀏覽器畫出搜尋中狀態再跑搜尋（兩個 animation frame，確保至少一次繪製）；
 * 無 requestAnimationFrame 的環境退回 setTimeout。
 */
function waitForFinderPaint(): Promise<void> {
  return new Promise((resolve) => {
    if (typeof window !== 'undefined' && typeof window.requestAnimationFrame === 'function') {
      window.requestAnimationFrame(() => window.requestAnimationFrame(() => resolve()));
    } else {
      window.setTimeout(resolve, 0);
    }
  });
}
/** 活動斷層地質敏感區示範位置（臺中車籠埔斷層一帶，有公告圖面）。 */
export const FAULT_SENSITIVE_DEMO_CENTER: [number, number] = [120.75, 24.15];
export const FAULT_SENSITIVE_DEMO_ZOOM = 11;

function readInitialWorkspaceOpen(): boolean {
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
  const locationScorerPromiseRef = useRef<{ layers: LayerEntry[]; promise: Promise<LocationScorer> } | null>(null);
  /** 靜態 JSON 抓取快取（以完整 URL 為鍵，供涵蓋檢查與評分資料按需載入共用）。 */
  const jsonFetchCacheRef = useRef<Map<string, Promise<unknown>>>(new Map());
  const viewportLoadSeqRef = useRef(0);
  const searchLookupSeqRef = useRef(0);
  const clusterEventsBoundRef = useRef(false);
  const iconEventsBoundRef = useRef(false);
  const hoveredIconFeatureIdRef = useRef<number | null>(null);
  const searchMarkerRef = useRef<Marker | null>(null);
  /** 條件找房進行中搜尋的取消控制器（新搜尋開始時取消舊搜尋）。 */
  const finderAbortRef = useRef<AbortController | null>(null);
  /** 條件找房跨市點選待處理的聚焦目標（切換城市後待新城市 index 就緒再飛往開明細）。 */
  const finderPendingFocusRef = useRef<FinderResultItem | null>(null);
  const poiPopupRef = useRef<Popup | null>(null);
  const poiEventsBoundRef = useRef<Set<string>>(new Set());
  const loadedPoiUrlsRef = useRef<Map<string, string>>(new Map());
  const loadedFloodUrlRef = useRef<string | null>(null);
  const loadedPriceUrlRef = useRef<string | null>(null);
  const loadedBoundaryUrlRef = useRef<string | null>(null);

  /** 城市識別（Phase 3：改由 store 持有，見 src/store/mapStore.ts）。 */
  const cityId = useMapStore((s) => s.cityId);
  const cityRef = useRef<string>(cityId);
  cityRef.current = cityId;
  /** 介面模式（雙模式第一批：新手／專家，見 src/store/mapStore.ts）。 */
  const mode = useMapStore((s) => s.mode);
  cityRef.current = cityId;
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
  /** 地圖視角（Phase 3：改由 store 持有；mapRuntime 的 moveend 回寫 store）。 */
  const camera = useMapStore((s) => s.camera);
  const [mapFailed, setMapFailed] = useState(false);
  const [mapReadyTick, setMapReadyTick] = useState(0);
  const [manifestLoading, setManifestLoading] = useState(true);
  const [releaseUnavailable, setReleaseUnavailable] = useState(false);
  const [manifestLayers, setManifestLayers] = useState<LayerEntry[]>([]);
  const [manifestBasemapUrl, setManifestBasemapUrl] = useState<string | undefined>(undefined);
  /** 左側工作區是否展開（開合狀態存 localStorage，沿用舊抽屜 key；分頁預設探索篩選，不持久化）。 */
  const [workspaceOpen, setWorkspaceOpen] = useState<boolean>(readInitialWorkspaceOpen);
  const [workspaceTab, setWorkspaceTab] = useState<WorkspaceTab>('explore');
  /**
   * 新手模式「進階」展開狀態（雙模式第二批，六題共識 Q5）：
   * 預設收合，只看到找房快捷；展開後才顯示三個分頁；狀態記 localStorage。
   */
  const [noviceAdvancedOpen, setNoviceAdvancedOpen] = useState<boolean>(() => loadNoviceAdvancedOpen());
  function handleNoviceAdvancedChange(next: boolean) {
    setNoviceAdvancedOpen(next);
    saveNoviceAdvancedOpen(next);
  }
  /**
   * 條件找房狀態（元件狀態，不進 store、不進 URL，符合 Phase 3「選取明細不進 URL」的決定）。
   * 但結果與條件會存 localStorage：重新整理後恢復（2026-12-10 跨縣市點擊 bug 後補，
   * Barry 實測回報重新整理後搜尋結果消失）；形狀不符的存檔視為無存檔。
   */
  const [savedFinderState] = useState<FinderPersistedState | null>(readSavedFinderState);
  /**
   * 搜尋範圍（只影響「找地點」的推薦，不影響地圖顯示）。其餘條件與地圖即時篩選共用同一份
   * searchFilter（2b-1），這裡只記縣市；預設搜全部九市（基隆無逐棟資料，引擎會跳過並提示）。
   */
  const [finderCities, setFinderCities] = useState<string[]>(
    () => savedFinderState?.criteria.cities ?? CITY_CONFIGS.map((c) => c.id),
  );
  /** 產生目前結果的那組條件（存檔用；之後調整篩選不會讓存檔的條件與結果脫節）。 */
  const [finderSearchedCriteria, setFinderSearchedCriteria] = useState<FinderCriteria | null>(
    () => savedFinderState?.criteria ?? null,
  );
  const [finderStatus, setFinderStatus] = useState<FinderStatus>(
    () => (savedFinderState ? 'done' : 'idle'),
  );
  const [finderProgress, setFinderProgress] = useState<FinderLoadProgress | null>(null);
  const [finderResults, setFinderResults] = useState<FinderResultItem[]>(
    () => savedFinderState?.outcome.results ?? [],
  );
  const [finderOutcome, setFinderOutcome] = useState<FinderSearchOutcome | null>(
    () => savedFinderState?.outcome ?? null,
  );
  const [finderError, setFinderError] = useState<string | null>(null);
  const [finderSelectedRank, setFinderSelectedRank] = useState<number | null>(null);
  /** 圖層狀態（Phase 3：改由 store 持有，見 src/store/mapStore.ts）。 */
  const enabledLayerIds = useMapStore((s) => s.enabledLayerIds);
  const showPriceFill = useMapStore((s) => s.showPriceFill);
  const priceDisplayMode = useMapStore((s) => s.priceDisplayMode);
  /** 篩選狀態（Phase 3：改由 store 持有，見 src/store/mapStore.ts；寫回 localStorage 由 store 負責）。 */
  const nimbyDisplayFilter = useMapStore((s) => s.nimbyDisplayFilter);
  const searchFilter = useMapStore((s) => s.searchFilter);
  const [allDistrictsVersion, setAllDistrictsVersion] = useState(0);
  const [loadingAllDistricts, setLoadingAllDistricts] = useState(false);
  const opacities = useMapStore((s) => s.opacities);
  const selectedScenarios = useMapStore((s) => s.selectedScenarios);
  const [priceSummary, setPriceSummary] = useState<DistrictPriceSummary | null>(null);
  const [districtCards, setDistrictCards] = useState<DistrictCardData[]>([]);
  const [hoveredDistrict, setHoveredDistrict] = useState<string | null>(null);
  const [pricePointsIndex, setPricePointsIndex] = useState<BuildingPointsIndex | null>(null);
  /** 逐棟成交單一資料入口（分檔快取／索引／建物對照，見 src/pricePointsData.ts）。 */
  const pricePointsStoreRef = useRef<PricePointsStore | null>(null);
  if (pricePointsStoreRef.current === null) {
    pricePointsStoreRef.current = new PricePointsStore({
      onIndexLoaded: (idx) => setPricePointsIndex(idx),
    });
  }
  const pricePointsStore = pricePointsStoreRef.current;
  const [selectedBuilding, setSelectedBuilding] = useState<BuildingPointProperties | null>(null);
  /** 專注模式圈內設施統計（null＝尚無結果或計算中）。 */
  const [focusPoiSummary, setFocusPoiSummary] = useState<PoiRadiusSummary[] | null>(null);
  /** 位置評分模式（啟用後點按地圖任意位置即評分該點）。 */
  const [locationModeArmed, setLocationModeArmed] = useState(false);
  /** 目前位置評分點（null＝未評分）。 */
  const [locationPoint, setLocationPoint] = useState<LocationScorePoint | null>(null);
  const hasLocationPoint = locationPoint !== null;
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
  locationModeArmedRef.current = locationModeArmed;
  const pricePointsEnabled = enabledLayerIds.has('price-points');
  const scoreModeEnabled = enabledLayerIds.has('district-score');
  // 評分偏好：寺廟／宮廟是否列入嫌惡計分（設定頁開關，Phase 3 改由 store 持有；預設不列入）
  const includeTempleNimby = useMapStore((s) => s.includeTempleNimby);
  /** 條件找房的條件：由統一篩選導出（同一份條件，不再另存一份表單狀態）。 */
  const finderCriteria = useMemo(
    () => finderCriteriaFromSearchFilter(searchFilter, finderCities, includeTempleNimby),
    [searchFilter, finderCities, includeTempleNimby],
  );
  /** 條件找房結果存 localStorage：搜尋完成即存、清除或失敗即刪，重新整理後恢復。 */
  useEffect(() => {
    if (finderStatus === 'done' && finderOutcome) {
      saveFinderState({ criteria: finderSearchedCriteria ?? finderCriteria, outcome: finderOutcome });
    } else if (finderStatus === 'idle' || finderStatus === 'error') {
      clearSavedFinderState();
    }
  }, [finderStatus, finderSearchedCriteria, finderCriteria, finderOutcome]);
  const showNationalScore = useMapStore((s) => s.showNationalScore);
  // 評分偏好：四面向權重（設定頁滑桿，2026-12-10 自檢視面板移入；預設 30／25／15／10）
  const livabilityWeights = useMapStore((s) => s.livabilityWeights);
  const [settingsOpen, setSettingsOpen] = useState(false);
  const [feedbackOpen, setFeedbackOpen] = useState(false);
  // 問號互動引導（2026-12-11）：點問號才開始，每步等使用者實際操作才推進。
  const [guideState, setGuideState] = useState<GuideState>(GUIDE_IDLE);
  const guideSignals = {
    selectedBuildingId: selectedBuilding?.id ?? null,
    enabledLayerIds,
    finderStatus,
  };
  useEffect(() => {
    setGuideState((prev) => advanceGuide(prev, guideSignals));
    // guideSignals 每次 render 都是新物件，改以三個訊號本身為相依。
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [selectedBuilding?.id, enabledLayerIds, finderStatus]);
  function handleGuideStepEnter(stepId: GuideStepId) {
    // 幫使用者把工作區切到該步要操作的分頁（只切換畫面，不代替操作）。
    if (stepId === 'layer') {
      handleWorkspaceOpenChange(true);
      if (mode === 'novice') handleNoviceAdvancedChange(true);
      setWorkspaceTab('layers');
    } else if (stepId === 'finder') {
      handleWorkspaceOpenChange(true);
      if (mode === 'novice') handleNoviceAdvancedChange(true);
      setWorkspaceTab('finder');
    }
  }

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

  function handleWorkspaceOpenChange(next: boolean) {
    setWorkspaceOpen(next);
    try {
      window.localStorage.setItem(DRAWER_STORAGE_KEY, String(next));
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
    pricePointsStore.resetForCity();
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

        // 圖層預設由 store 套用：無 URL 圖層時重算預設，有 URL 圖層時以分享設定取交集。
        mapStore.getState().applyManifestLayerDefaults(layers);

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
    setCitySwitchPending(true);
    mapStore.getState().setCity(nextCityId);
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
            cityName: getCityConfig(cityId).name,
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
          scoreLocalTotal: typeof p.scoreLocalTotal === 'number' ? p.scoreLocalTotal : null,
          scoreLocalTotalWithTemple: typeof p.scoreLocalTotalWithTemple === 'number' ? p.scoreLocalTotalWithTemple : null,
          scoreLocalTransit: typeof p.scoreLocalTransit === 'number' ? p.scoreLocalTransit : null,
          scoreLocalLiving: typeof p.scoreLocalLiving === 'number' ? p.scoreLocalLiving : null,
          scoreLocalMedical: typeof p.scoreLocalMedical === 'number' ? p.scoreLocalMedical : null,
          scoreLocalPark: typeof p.scoreLocalPark === 'number' ? p.scoreLocalPark : null,
          scoreThresholdVersion: typeof p.scoreThresholdVersion === 'string' ? p.scoreThresholdVersion : null,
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
  }, [priceLayerDataUrl, cityId]);

  // 載入逐棟成交行政區分檔索引（index.json）
  useEffect(() => {
    if (!pricePointsIndexUrl) {
      pricePointsStore.setIndex(null);
      setPricePointsIndex(null);
      return;
    }
    const controller = new AbortController();
    fetch(pricePointsIndexUrl, { signal: controller.signal })
      .then((res) => (res.ok ? (res.json() as Promise<BuildingPointsIndex>) : null))
      .then((idx) => {
        if (!idx || controller.signal.aborted) return;
        pricePointsStore.setIndex(idx);
        setPricePointsIndex(idx);
      })
      .catch(() => {});
    return () => controller.abort();
  }, [pricePointsIndexUrl]);

  /** 依行政區名稱或英文代碼懶載入該區逐棟成交 GeoJSON（單一資料入口，見 src/pricePointsData.ts）。 */
  const ensureDistrictPointsLoaded = useCallback(
    (districtOrSlug: string) => pricePointsStore.ensureDistrictLoaded(districtOrSlug, pricePointsIndexUrl),
    [pricePointsIndexUrl],
  );

  /** 條件找房：飛到指定地點並開啟該建物周邊檢視（須在該建物所在城市執行）。 */
  const focusFinderBuilding = useCallback((item: FinderResultItem) => {
    const instance = map.current;
    if (instance && typeof instance.flyTo === 'function') {
      const currentZoom = typeof instance.getZoom === 'function' ? instance.getZoom() : 15;
      instance.flyTo({
        center: [item.building.lng, item.building.lat],
        zoom: Math.max(currentZoom, 16.5),
        duration: prefersReducedMotion() ? 0 : 800,
      });
    }
    void ensureDistrictPointsLoaded(item.building.districtSlug).then((loaded) => {
      const found = loaded?.fc.features.find((f) => f.properties.id === item.building.id);
      if (found) setSelectedBuilding(found.properties);
    });
  }, [ensureDistrictPointsLoaded]);

  /** 條件找房：點選結果列（或地圖編號點）— 同市直接飛往，跨市先切城市再聚焦。 */
  const handleFinderSelectResult = useCallback((item: FinderResultItem) => {
    setFinderSelectedRank(item.rank);
    if (item.building.cityId !== cityId) {
      finderPendingFocusRef.current = item;
      handleCityChange(item.building.cityId);
      return;
    }
    focusFinderBuilding(item);
  }, [cityId, focusFinderBuilding]);

  /** 條件找房：跨市點選後，待新城市 index 就緒（或載入失敗）再消費待處理聚焦。 */
  useEffect(() => {
    const pending = finderPendingFocusRef.current;
    if (!pending) return;
    if (pending.building.cityId !== cityId) return;
    if (releaseUnavailable) {
      // 新城市 manifest 載入失敗：放棄待處理聚焦，避免懸置
      finderPendingFocusRef.current = null;
      return;
    }
    if (!pricePointsIndex || citySwitchPending) return;
    finderPendingFocusRef.current = null;
    focusFinderBuilding(pending);
  }, [pricePointsIndex, cityId, citySwitchPending, releaseUnavailable, focusFinderBuilding]);

  /** 條件找房：開始搜尋（新搜尋取消進行中的舊搜尋；寺廟計分偏好取自設定頁）。 */
  const handleFinderSearch = useCallback((criteria: FinderCriteria) => {
    finderAbortRef.current?.abort();
    const controller = new AbortController();
    finderAbortRef.current = controller;
    // 二次搜尋（已有上一輪結果）才自動飛往新第 1 名；第一次搜尋維持現況（不自動飛往）。
    const wasResearch = finderResults.length > 0;
    setFinderCities(criteria.cities);
    setFinderSearchedCriteria(criteria);
    setFinderStatus('loading');
    setFinderError(null);
    setFinderOutcome(null);
    setFinderResults([]);
    setFinderSelectedRank(null);
    setFinderProgress(null);
    const searchStartedAt = Date.now();
    // 快取命中時篩選在同一個事件迴圈內就完成，React 會把 loading → done 併成
    // 一次渲染，載入狀態永遠畫不出來；先等瀏覽器畫出搜尋中狀態再跑搜尋，
    // 且搜尋中狀態至少保留 FINDER_MIN_LOADING_MS，才看得見。
    void waitForFinderPaint()
      .then(() => {
        if (controller.signal.aborted) return null;
        return runFinderSearch(
          { ...criteria, includeTempleNimby },
          {
            onProgress: (progress, partialResults) => {
              if (controller.signal.aborted) return;
              setFinderProgress(progress);
              setFinderResults(partialResults);
            },
          },
          controller.signal,
        );
      })
      .then(async (outcome) => {
        if (!outcome) return;
        if (controller.signal.aborted) return;
        const remaining = FINDER_MIN_LOADING_MS - (Date.now() - searchStartedAt);
        if (remaining > 0) {
          await new Promise((resolve) => window.setTimeout(resolve, remaining));
        }
        if (controller.signal.aborted) return;
        setFinderStatus('done');
        setFinderOutcome(outcome);
        setFinderResults(outcome.results);
        setFinderProgress(null);
        // 二次搜尋：飛往新的第 1 名並開檢視面板，不要停在舊結果上；
        // 空結果不亂飛，維持誠實的空狀態。
        if (wasResearch && outcome.results.length > 0) {
          handleFinderSelectResult(outcome.results[0]);
        }
      })
      .catch((error: unknown) => {
        if (error instanceof DOMException && error.name === 'AbortError') return;
        if (controller.signal.aborted) return;
        setFinderStatus('error');
        setFinderError('搜尋失敗，請檢查網路後再試一次。');
        setFinderProgress(null);
      });
  }, [includeTempleNimby, finderResults, handleFinderSelectResult]);

  /** 條件找房：取消進行中的搜尋（結果保留已載入的部分 Top 10，狀態回到 idle）。 */
  const handleFinderCancel = useCallback(() => {
    finderAbortRef.current?.abort();
    finderAbortRef.current = null;
    setFinderStatus('idle');
    setFinderProgress(null);
  }, []);

  /** 條件找房：清除結果與地圖打點。 */
  const handleFinderClear = useCallback(() => {
    finderAbortRef.current?.abort();
    finderAbortRef.current = null;
    finderPendingFocusRef.current = null;
    setFinderStatus('idle');
    setFinderProgress(null);
    setFinderResults([]);
    setFinderOutcome(null);
    setFinderError(null);
    setFinderSelectedRank(null);
  }, []);
  /** 確保目前城市全部行政區逐棟分檔已載入（供篩選與區均價重算使用）。 */
  const ensureAllDistrictsLoaded = useCallback(async () => {
    const idx = pricePointsStore.getIndex();
    if (!idx) return;
    if (pricePointsStore.cacheTotals().loadedShards >= idx.districts.length) return;
    setLoadingAllDistricts(true);
    try {
      await pricePointsStore.ensureAllLoaded(pricePointsIndexUrl);
      setAllDistrictsVersion((v) => v + 1);
    } finally {
      setLoadingAllDistricts(false);
    }
  }, [pricePointsIndexUrl]);

  // 有篩選條件啟用，或工作區開啟需顯示全區統計（探索頁總棟數、圖層頁各房屋類型棟數）時，載入全部 12 區分檔
  const searchFilterActive = isSearchFilterActive(searchFilter);
  useEffect(() => {
    if (!pricePointsIndex) return;
    if (searchFilterActive || (workspaceOpen && pricePointsEnabled)) {
      void ensureAllDistrictsLoaded();
    }
  }, [pricePointsIndex, searchFilterActive, workspaceOpen, pricePointsEnabled, ensureAllDistrictsLoaded]);

  // 依據已載入資料計算目前城市（或已載入區）的篩選統計、各型態棟數與篩選後區均價卡片
  const allLoadedFeatures = useMemo(() => {
    void allDistrictsVersion;
    return pricePointsStore.allFeatures();
  }, [allDistrictsVersion]);

  // 在地化色階級距（2026-12-11 Barry 指示）：區均價依該市各區均價五分位、
  // 建物單價依該市已載入建物單價 6 等分位；圖例與地圖填色共用同一組切點，
  // 切換城市後隨新城市資料載入重算（區卡以 cityName 過濾避免用到上一城市殘留）。
  const districtPriceTiers = useMemo(() => {
    const cityName = getCityConfig(cityId).name;
    return computeDistrictPriceTiers(
      districtCards
        .filter((card) => card.cityName === cityName && card.sampleCount > 0)
        .map((card) => card.avgPriceWanPerPing),
    );
  }, [districtCards, cityId]);
  const buildingPriceTiers = useMemo(
    () => computeBuildingPriceTiers(allLoadedFeatures.map((f) => f.properties.latest?.unitPriceWan)),
    [allLoadedFeatures],
  );
  const buildingPriceTiersRef = useRef(buildingPriceTiers);
  buildingPriceTiersRef.current = buildingPriceTiers;

  // 級距重算（切換城市／資料到達）時，同步叢集填色與既有價格標籤色階。
  useEffect(() => {
    const instance = map.current;
    if (instance && typeof instance.getLayer === 'function' && typeof instance.setPaintProperty === 'function') {
      if (instance.getLayer('overlay-price-points-clusters')) {
        instance.setPaintProperty('overlay-price-points-clusters', 'circle-color', [
          'case',
          ['==', ['coalesce', ['get', 'priceCount'], 0], 0],
          '#b0bec5',
          buildingPriceStepExpression(buildingPriceTiers, ['/', ['get', 'priceSum'], ['max', ['get', 'priceCount'], 1]]),
        ] as never);
      }
      if (instance.getLayer('overlay-price-points-unclustered')) {
        instance.setPaintProperty('overlay-price-points-unclustered', 'circle-color', [
          'case',
          ['<', ['get', 'unitPrice'], 0],
          '#b0bec5',
          buildingPriceStepExpression(buildingPriceTiers, ['get', 'unitPrice']),
        ] as never);
      }
    }
    for (const item of buildingMarkersRef.current.values()) {
      applyBuildingMarkerTierStyle(item.button, item.props, buildingPriceTiers);
    }
  }, [buildingPriceTiers]);

  const globalFilterSummary = useMemo(() => {
    const t0 = performance.now();
    // 與地圖視窗同步共用 applyBuildingFilters；cityId 兩處一致，評分下限才不會口徑不同
    const res = applyBuildingFilters(allLoadedFeatures, searchFilter, { includeTempleNimby, cityId });
    const recomputeMs = Math.round((performance.now() - t0) * 100) / 100;
    return { ...res, recomputeMs };
  }, [allLoadedFeatures, searchFilter, includeTempleNimby, cityId]);

  // 行政區卡片隨全部條件重算（金額、房屋類型、評分、屋齡、管理組織）
  const displayedDistrictCards = useMemo(() => {
    if (!searchFilterActive) return districtCards;
    return recomputeFilteredDistrictCards(districtCards, globalFilterSummary.filteredFeatures, searchFilter);
  }, [searchFilterActive, districtCards, globalFilterSummary, searchFilter]);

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

  function handleNimbyDisplayFilterChange(next: NimbyDisplayFilterState) {
    mapStore.getState().setNimbyDisplayFilter(next);
  }

  function handleSearchFilterChange(next: BuildingSearchFilterState) {
    mapStore.getState().setSearchFilter(next);
  }

  /** 圖層面板的金額範圍與房屋類型元件（單一金額基準檢視）讀寫同一份篩選狀態。 */
  function handlePriceFilterViewChange(next: PriceFilterState) {
    handleSearchFilterChange(applyPriceFilterView(mapStore.getState().searchFilter, next));
  }

  /** 條件找房表單的修改：條件寫進統一篩選（地圖即時套用），縣市留在搜尋範圍。 */
  function handleFinderCriteriaChange(next: FinderCriteria) {
    setFinderCities(next.cities);
    handleSearchFilterChange(applyFinderCriteriaToSearchFilter(mapStore.getState().searchFilter, next));
  }

  /** 「清除全部篩選」：全部棟層級條件回到預設。 */
  function handleClearAllFilters() {
    handleSearchFilterChange(createDefaultSearchFilter());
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

  const locationBoundaryUrl = manifestLayers.find((layer) => layer.id === 'district-boundary')?.dataUrl
    ?? priceLayerDataUrl ?? undefined;
  const getLocationScorer = useCallback(() => {
    const cached = locationScorerPromiseRef.current;
    if (cached?.layers === manifestLayers) return cached.promise;
    const promise = collectLocationMeasureInput(manifestLayers, fetchJsonCached, getCityConfig(cityId).transitScoring)
      .then(createLocationScorer);
    const entry = { layers: manifestLayers, promise };
    locationScorerPromiseRef.current = entry;
    void promise.catch(() => {
      if (locationScorerPromiseRef.current === entry) locationScorerPromiseRef.current = null;
    });
    return promise;
  }, [cityId, manifestLayers, fetchJsonCached]);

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
  const enterLocationScore = useCallback((lng: number, lat: number, label: string | null, source: LocationScorePoint['source'] = 'point') => {
    setSelectedBuilding(null);
    setLocationPoint({ lng, lat, label, source });
  }, []);
  const enterLocationScoreRef = useRef(enterLocationScore);
  enterLocationScoreRef.current = enterLocationScore;

  /** 關閉位置評分：清除評分點、分數與模式旗標，狀態不留半套。 */
  const closeLocationScore = useCallback(() => {
    // 遞增序號，讓已在途的位置評分計算回來時被判定過期，不得再寫入
    // locationScore／locationStatus（Phase 0 測試 B2 鎖住的潛在孤兒寫入）。
    locationSeqRef.current += 1;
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
    const enabled = mapStore.getState().enabledLayerIds.has('price-points');
    const idx = pricePointsStore.getIndex();

    const calcCacheTotals = () => pricePointsStore.cacheTotals();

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
    const beforeCacheSize = pricePointsStore.cacheTotals().loadedShards;
    const loadedEntries = await Promise.all(intersecting.map((d) => ensureDistrictPointsLoaded(d.slug)));
    if (pricePointsStore.cacheTotals().loadedShards !== beforeCacheSize) {
      setAllDistrictsVersion((v) => v + 1);
    }

    // 忽略過期的非同步載入結果
    if (seq !== viewportLoadSeqRef.current || !mapLoadedRef.current || !mapStore.getState().enabledLayerIds.has('price-points')) return;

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
    const storeState = mapStore.getState();
    const { filteredFeatures } = applyBuildingFilters(
      rawInIntersecting,
      storeState.searchFilter,
      { includeTempleNimby: storeState.includeTempleNimby, cityId: storeState.cityId },
    );
    const filterRecomputeMs = Math.round((performance.now() - filterT0) * 100) / 100;

    for (const f of filteredFeatures) {
      pricePointsStore.setBuilding(f.properties.id, f.properties);
    }

    // 專注模式：選建物只留該棟（即使被價格篩選排除），位置評分則隱藏實價點。
    const focusId = focusBuildingIdRef.current;
    const hidePricePoints = hasLocationPoint && !focusId;
    let effectiveFeatures = hidePricePoints ? [] : filteredFeatures;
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
                buildingPriceStepExpression(
                  buildingPriceTiersRef.current,
                  ['/', ['get', 'priceSum'], ['max', ['get', 'priceCount'], 1]],
                ),
              ] as never,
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
                buildingPriceStepExpression(buildingPriceTiersRef.current, ['get', 'unitPrice']),
              ] as never,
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
                const found = pricePointsStore.getRawBuilding(id) ?? pricePointsStore.getBuilding(id);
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
        setClustersVisibility(!hidePricePoints);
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
              const found = pricePointsStore.getBuilding(bId);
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
              const found = pricePointsStore.getRawBuilding(bId) ?? pricePointsStore.getBuilding(bId);
              if (found) setSelectedBuilding(found);
            }
          });
        }
      } else {
        (instance.getSource('src-price-points-icons') as GeoJSONSource).setData(iconGeoJson);
      }
      setIconsVisibility(!hidePricePoints);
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
        mapStore.getState().priceDisplayMode,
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
          applyBuildingMarkerTierStyle(existing.button, feature.properties, buildingPriceTiersRef.current);
          updateBuildingMarkerLabel(existing.button, feature.properties, mapStore.getState().priceDisplayMode);
          updateBuildingMarkerTooltipScore(existing.button, feature.properties, mapStore.getState().enabledLayerIds.has('district-score'), mapStore.getState().includeTempleNimby, mapStore.getState().cityId, mapStore.getState().showNationalScore);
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
          mapStore.getState().priceDisplayMode,
          {
            showScore: mapStore.getState().enabledLayerIds.has('district-score'),
            includeTempleNimby: mapStore.getState().includeTempleNimby,
            cityId: mapStore.getState().cityId,
            showNationalScore: mapStore.getState().showNationalScore,
            priceTiers: buildingPriceTiersRef.current,
            onClick: (props) => {
              if (locationModeArmedRef.current) return; // 位置評分模式：標籤點擊不開建物明細
              const raw = pricePointsStore.getRawBuilding(props.id) ?? props;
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
  }, [clearBuildingMarkers, ensureDistrictPointsLoaded, hasLocationPoint]);

  const syncPricePointsViewportRef = useRef(syncPricePointsViewport);
  syncPricePointsViewportRef.current = syncPricePointsViewport;

  // Phase 3：URL 同步只掛載一次（城市 pushState、其餘 replaceState、popstate 還原）。
  useEffect(() => installUrlSync(mapStore), []);

  // Phase 3：歷史還原（或初次載入帶視角）時把 store 的視角套回地圖。
  // 地圖重建後以實際中心比對決定是否跳轉，避免重建瞬間誤判已套用。
  const restoreSeq = useMapStore((s) => s.restoreSeq);
  useEffect(() => {
    if (restoreSeq === 0) return;
    const instance = map.current;
    if (!instance || !mapLoadedRef.current || typeof instance.getCenter !== 'function') return;
    const target = mapStore.getState().camera;
    const center = instance.getCenter();
    const zoom = typeof instance.getZoom === 'function' ? instance.getZoom() : target.zoom;
    if (
      Math.abs(center.lng - target.lng) < 1e-4
      && Math.abs(center.lat - target.lat) < 1e-4
      && Math.abs(zoom - target.zoom) < 0.05
    ) return;
    instance.jumpTo({ center: [target.lng, target.lat], zoom: target.zoom });
  }, [restoreSeq, mapReadyTick]);

  // 初始化 MapLibre 地圖實例
  // 地圖生命週期（建立、PMTiles 註冊、事件綁定與銷毀）見 src/mapRuntime.ts。
  useEffect(() => {
    return mountMapRuntime(
      {
        container,
        map,
        mapLoaded: mapLoadedRef,
        cityId: cityRef,
        districtMarkers: districtMarkersRef,
        buildingMarkers: buildingMarkersRef,
        searchMarker: searchMarkerRef,
        locationMarker: locationMarkerRef,
        poiPopup: poiPopupRef,
        poiEventsBound: poiEventsBoundRef,
        loadedPoiUrls: loadedPoiUrlsRef,
        loadedFloodUrl: loadedFloodUrlRef,
        loadedPriceUrl: loadedPriceUrlRef,
        loadedBoundaryUrl: loadedBoundaryUrlRef,
        clusterEventsBound: clusterEventsBoundRef,
        iconEventsBound: iconEventsBoundRef,
        hoveredIconFeatureId: hoveredIconFeatureIdRef,
        locationModeArmed: locationModeArmedRef,
        enterLocationScore: enterLocationScoreRef,
        syncPricePointsViewport: syncPricePointsViewportRef,
        trackedLayerIds: trackedLayerIdsRef,
      },
      {
        setMapFailed,
        setMapLoaded,
        setCamera: (next) => mapStore.getState().setCamera(next),
        setLayerLoadStates,
        bumpMapReadyTick: () => setMapReadyTick((tick) => tick + 1),
      },
      basemapUrl,
    );
  }, [basemapUrl]);

  // 上游 WMS 失效（回全透明圖）時，有自有向量資料的圖層改用備援顯示，恢復後自動接回。
  const wmsFallbackLayerIds = useWmsFallbackLayerIds(manifestLayers, enabledLayerIds);
  const layerNotices = useMemo(() => {
    const notices: Record<string, string> = {};
    for (const id of wmsFallbackLayerIds) {
      notices[id] = '地調所即時圖層目前沒有資料，已改顯示本站離線資料（2021 版），上游恢復後會自動切回。';
    }
    return notices;
  }, [wmsFallbackLayerIds]);

  // 同步地圖上的疊加圖層（區界、高亮、實價淡色著色、WMS、淹水、POI）見 src/overlayLayers.ts。
  useEffect(() => {
    const instance = map.current;
    if (!instance || !mapLoadedRef.current || typeof instance.getLayer !== 'function') return;
    syncOverlayLayers(instance, {
      manifestLayers,
      enabledLayerIds,
      showPriceFill,
      districtPriceTiers,
      opacities,
      selectedScenarios,
      priceLayerDataUrl,
      loadedBoundaryUrl: loadedBoundaryUrlRef,
      loadedFloodUrl: loadedFloodUrlRef,
      loadedPriceUrl: loadedPriceUrlRef,
      loadedPoiUrls: loadedPoiUrlsRef,
      poiEventsBound: poiEventsBoundRef,
      poiPopup: poiPopupRef,
      locationModeArmed: locationModeArmedRef,
      markLayerLoading,
      clearLayerLoad,
      wmsFallbackLayerIds,
    });
  }, [manifestLayers, enabledLayerIds, showPriceFill, districtPriceTiers, opacities, selectedScenarios, priceLayerDataUrl, mapReadyTick, layerRetryTick, markLayerLoading, clearLayerLoad, wmsFallbackLayerIds]);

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

  // 嫌惡圖層開關連動（2026-12-10：子類別拆成獨立勾選列後，圖層本身不再有
  // 勾選框）：至少一個子類別可見時圖層開啟，全不選時圖層關閉。加油站（poi-fuel）
  // 自 2026-12-10 併入第 12 個子類別，改由同一篩選驅動，不再走獨立圖層開關。
  // 圖層未提供（manifest 無此圖層）時不動。一次算出新集合再寫回，設定後下一輪
  // effect 即為 no-op。
  useEffect(() => {
    const isAvailable = (layerId: string) =>
      manifestLayers.some(
        (l) => l.id === layerId && (l.status === 'available' || l.status === 'degraded'),
      );
    const visible = visibleNimbySubcategories(nimbyDisplayFilter);
    const want = new Map<string, boolean>([
      ['poi-nimby-facilities', visible.length > 0],
      ['poi-fuel', visible.includes('加油站與加氣站')],
    ]);
    const next = new Set(enabledLayerIds);
    let changed = false;
    for (const [layerId, shouldEnable] of want) {
      if (!isAvailable(layerId)) continue;
      if (shouldEnable && !next.has(layerId)) {
        next.add(layerId);
        changed = true;
      } else if (!shouldEnable && next.has(layerId)) {
        next.delete(layerId);
        changed = true;
      }
    }
    if (changed) mapStore.getState().setEnabledLayerIds([...next]);
  }, [nimbyDisplayFilter, enabledLayerIds, manifestLayers]);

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
          // Phase 4：工作區與檢視面板已是 grid 兄弟欄，不再浮在地圖上，fitBounds 左側留白固定 80
          const leftPadding = 80;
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
      updateBuildingMarkerTooltipScore(item.button, item.props, scoreModeEnabled, includeTempleNimby, cityId, showNationalScore);
    }
  }, [scoreModeEnabled, includeTempleNimby, cityId, showNationalScore]);

  // 逐棟成交圖層開關、篩選條件、索引載入完成或地圖就緒時同步叢集、WebGL 圖示與價格標籤
  useEffect(() => {
    void syncPricePointsViewport();
  }, [pricePointsEnabled, pricePointsIndex, searchFilter, includeTempleNimby, mapReadyTick, syncPricePointsViewport]);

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
        ? pricePointsStore.getBuildingCoords(focusId)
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

  // 條件找房編號打點：Top 10 同時標在地圖上（陶土圓點＋白字編號；已選取者改群青）。
  // 地圖重建（切換城市）時 mapReadyTick 變化，effect 重跑、打點重新掛上。
  useEffect(() => {
    const instance = map.current;
    if (!instance || !mapLoadedRef.current) return;
    const sourceId = 'src-finder-results';
    const circleLayerId = 'overlay-finder-results';
    const labelLayerId = 'overlay-finder-results-labels';
    const canRemoveLayer = typeof instance.getLayer === 'function' && typeof instance.removeLayer === 'function';
    const canRemoveSource = typeof instance.getSource === 'function' && typeof instance.removeSource === 'function';
    if (canRemoveLayer) {
      if (instance.getLayer(labelLayerId)) instance.removeLayer(labelLayerId);
      if (instance.getLayer(circleLayerId)) instance.removeLayer(circleLayerId);
    }
    if (canRemoveSource && instance.getSource(sourceId)) {
      instance.removeSource(sourceId);
    }
    if (finderResults.length === 0) return;
    instance.addSource(sourceId, {
      type: 'geojson',
      data: {
        type: 'FeatureCollection',
        features: finderResults.map((item) => ({
          type: 'Feature',
          geometry: { type: 'Point', coordinates: [item.building.lng, item.building.lat] },
          properties: { rank: item.rank, buildingId: item.building.id },
        })),
      },
    });
    instance.addLayer({
      id: circleLayerId,
      type: 'circle',
      source: sourceId,
      paint: {
        'circle-color': [
          'case',
          ['==', ['get', 'rank'], finderSelectedRank ?? -1],
          '#1E3A5F',
          '#C2412D',
        ],
        'circle-radius': 14,
        'circle-stroke-color': '#ffffff',
        'circle-stroke-width': 2,
      },
    });
    instance.addLayer({
      id: labelLayerId,
      type: 'symbol',
      source: sourceId,
      layout: {
        'text-field': ['to-string', ['get', 'rank']],
        'text-size': 12,
        'text-font': ['Noto Sans TC Bold'],
        'text-allow-overlap': true,
      },
      paint: { 'text-color': '#ffffff' },
    });
    // 點地圖上的編號點，等同點清單該列
    const onPinClick = (e: { features?: { properties?: { rank?: number } }[] }) => {
      const rank = e.features?.[0]?.properties?.rank;
      if (typeof rank !== 'number') return;
      const item = finderResults.find((r) => r.rank === rank);
      if (item) handleFinderSelectResult(item);
    };
    if (typeof instance.on === 'function') instance.on('click', circleLayerId, onPinClick);
    return () => {
      // 切換城市會銷毀地圖實例（style 已為 null）：若此 cleanup 抓到的實例
      // 已不是目前的地圖（被銷毀或被新實例取代），圖層隨實例消失，無需再清；
      // 直接對它呼叫 getLayer／removeLayer 會拋 TypeError，而 App 當時無
      // error boundary 接住，React 會整棵樹卸載 → 整頁空白
      // （2026-12-10 條件找房跨縣市點擊 bug：新竹市→臺北市、臺北市→新北市 2/2 重現）。
      if (map.current !== instance) return;
      if (typeof instance.off === 'function') instance.off('click', circleLayerId, onPinClick);
      if (canRemoveLayer) {
        if (instance.getLayer(labelLayerId)) instance.removeLayer(labelLayerId);
        if (instance.getLayer(circleLayerId)) instance.removeLayer(circleLayerId);
      }
      if (canRemoveSource && instance.getSource(sourceId)) {
        instance.removeSource(sourceId);
      }
    };
  }, [finderResults, finderSelectedRank, mapReadyTick, handleFinderSelectResult]);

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

  // 位置評分主流程：涵蓋檢查（行政區界）→ 組裝該城市量測資料（快取）→ 即時量測評分 → 圈內設施統計。
  useEffect(() => {
    if (!locationPoint) return;
    const seq = ++locationSeqRef.current;
    setLocationStatus('loading');
    setLocationScore(null);
    setLocationDistrict(null);
    setLocationPoiSummary(null);
    const point: LngLat = [locationPoint.lng, locationPoint.lat];
    void (async () => {
      try {
        let district: string | null = null;
        if (locationBoundaryUrl) {
          const boundary = (await fetchJsonCached(locationBoundaryUrl)) as BoundaryFeatureCollection;
          district = findDistrictAtPoint(boundary, point[0], point[1]);
          if (!district) {
            if (seq === locationSeqRef.current) setLocationStatus('outside');
            return;
          }
        }
        const scorer = await getLocationScorer();
        if (seq !== locationSeqRef.current) return;
        const rawScore = scorer.scoreAt(point[0], point[1]);
        setLocationDistrict(district);
        setLocationScore(markUnavailableFactors(rawScore, { hazardAvailable: scorer.hazardAvailable }));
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
  }, [locationPoint, locationBoundaryUrl, fetchJsonCached, getLocationScorer, buildPoiSummary]);

  // 專注模式圈內設施統計：計算被選建物 500／1000／1500m 內的各類設施累計數量，顯示於明細面板。
  useEffect(() => {
    if (!selectedBuilding) {
      setFocusPoiSummary(null);
      return;
    }
    const center = pricePointsStore.getBuildingCoords(selectedBuilding.id);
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
          enterLocationScore(candidate.lng, candidate.lat, candidate.label, 'search');
        }
      });
    }
  }

  function handleToggleLayer(layerId: string) {
    if (enabledLayerIds.has(layerId)) clearLayerLoad(layerId);
    mapStore.getState().toggleLayer(layerId);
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
    mapStore.getState().setOpacity(layerId, opacity);
  }

  function handleScenarioChange(layerId: string, scenarioId: string) {
    mapStore.getState().setScenario(layerId, scenarioId);
  }

  function handleResetView() {
    const instance = map.current;
    if (!instance) return;
    const city = getCityConfig(cityRef.current);
    instance.jumpTo({ center: city.center, zoom: city.defaultZoom });
  }

  function handleJumpToFaultSensitiveDemo() {
    // 確保勾選活動斷層地質敏感區，且不影響活動斷層線等其他圖層獨立開關
    const store = mapStore.getState();
    if (!store.enabledLayerIds.has('fault-sensitive-zone')) {
      store.setEnabledLayerIds([...store.enabledLayerIds, 'fault-sensitive-zone']);
    }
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

  const comparisonDesktop = useDesktopComparison();
  const comparisonPlaces = useMapStore((state) => state.comparisonPlaces);
  const comparisonNotice = useMapStore((state) => state.comparisonNotice);
  const comparisonOpen = useMapStore((state) => state.comparisonOpen);
  const comparisonVisible = comparisonDesktop && comparisonOpen;
  const buildingCoords = selectedBuilding && pricePointsStore.getBuildingCoords(selectedBuilding.id);
  const comparisonCandidate: ComparisonPlace | null = selectedBuilding && buildingCoords
    ? { lng: buildingCoords[0], lat: buildingCoords[1], label: selectedBuilding.address, source: 'building', buildingScore: selectedBuilding.livability }
    : locationPoint && { ...locationPoint, source: locationPoint.source ?? 'point' };
  const needsComparisonBoundary = comparisonDesktop && Boolean(comparisonCandidate || comparisonPlaces.A || comparisonPlaces.B);
  const comparisonBoundary = useComparisonBoundary(
    needsComparisonBoundary && !manifestLoading ? locationBoundaryUrl : undefined, fetchJsonCached,
  );
  const candidateCoverage = comparisonCandidate && (
    !isWithinCityBounds(comparisonCandidate, cityId) ? 'outside'
      : manifestLoading || comparisonBoundary === undefined ? 'loading'
        : !comparisonBoundary ? 'unavailable'
          : findDistrictAtPoint(comparisonBoundary, comparisonCandidate.lng, comparisonCandidate.lat)
            ? 'inside' : 'outside'
  );
  const invalidSlots = useMemo(() => comparisonBoundary ? COMPARISON_SLOTS.filter((slot) => {
    const place = comparisonPlaces[slot];
    return place && !findDistrictAtPoint(comparisonBoundary, place.lng, place.lat);
  }) : [], [comparisonBoundary, comparisonPlaces]);
  const comparisonValidated = Boolean(comparisonBoundary) && invalidSlots.length === 0;
  useEffect(() => {
    if (invalidSlots.length) mapStore.getState().discardInvalidComparison(comparisonPlaces, invalidSlots);
  }, [comparisonPlaces, invalidSlots]);
  useComparisonMarkers(map, mapReadyTick, comparisonDesktop && comparisonValidated && mapLoaded, comparisonPlaces);
  const comparisonScoreOptions = useMemo(() => ({
    cityId, weights: livabilityWeights, includeTemple: includeTempleNimby,
  }), [cityId, livabilityWeights, includeTempleNimby]);
  const comparisonScores = useComparisonScores(
    comparisonVisible && comparisonValidated, comparisonPlaces, getLocationScorer, comparisonScoreOptions,
  );
  const comparisonActions = {
    places: comparisonPlaces,
    onRemove: mapStore.getState().removeComparison,
    onSwap: mapStore.getState().swapComparison,
  };
  function addComparisonCandidate() {
    if (!comparisonCandidate?.source || candidateCoverage !== 'inside') return;
    if (mapStore.getState().addComparison(comparisonCandidate)) {
      track('compare_add', { city: cityId, source: comparisonCandidate.source });
    }
  }
  const comparisonAction = comparisonDesktop && comparisonCandidate && candidateCoverage ? (
    <AddToComparison
      place={comparisonCandidate}
      places={comparisonPlaces}
      coverage={candidateCoverage}
      onAdd={addComparisonCandidate}
    />
  ) : undefined;

  // 尚未選點時由模式本身接管，選點後交給位置評分面板或比分表。
  useEscapeLayer(escapePriority.inspector, locationModeArmed && !locationPoint && !comparisonVisible, () => setLocationModeArmed(false));
  const inspectorOpen = comparisonVisible || Boolean(selectedBuilding) || Boolean(locationPoint);
  /** 檢視面板寬度（2026-12-10：左緣可拖曳 320～640px，預設 380px，記 localStorage）。 */
  const [inspectorWidth, setInspectorWidth] = useState<number>(() => loadInspectorWidth());

  /** 檢視面板拖曳：即時改寬並讓地圖跟著重排（邊拖邊 resize）。 */
  function handleInspectorWidthChange(next: number) {
    setInspectorWidth(next);
    const instance = map.current;
    if (instance && typeof instance.resize === 'function') instance.resize();
  }

  /** 檢視面板拖曳結束：寬度寫回 localStorage。 */
  function handleInspectorWidthCommit(next: number) {
    saveInspectorWidth(next);
  }

  const recordFinderFilters = useMapAnalytics({
    cityId, selectedBuilding, locationOpen: Boolean(locationPoint), comparisonOpen: comparisonVisible && comparisonValidated,
    layerLoadStates, mapFailed, releaseUnavailable,
  });
  const buildingDetail = (
    <BuildingPriceDetail
      building={selectedBuilding}
      period={pricePointsIndex?.period ?? priceSummary?.period ?? null}
      searchFilter={searchFilter}
      showScore={scoreModeEnabled}
      includeTempleNimby={includeTempleNimby}
      weights={livabilityWeights}
      cityId={cityId}
      showNationalScore={showNationalScore}
      poiSummary={focusPoiSummary}
      mode={mode}
      comparisonAction={selectedBuilding && mode === 'expert' ? comparisonAction : undefined}
      onClose={() => setSelectedBuilding(null)}
    />
  );

  return (
    <div
      className={`${shellStyles.appShell}${workspaceOpen ? '' : ` ${shellStyles.workspaceClosed}`}${inspectorOpen ? '' : ` ${shellStyles.inspectorClosed}`}`}
      data-theme="survey-a"
      data-mode={mode}
      style={{ '--inspector-width': `${inspectorWidth}px` } as React.CSSProperties}
    >
      <div className={shellStyles.topbarArea}>
        <TopBar
          cityId={cityId}
          onCityChange={handleCityChange}
          onOpenSettings={() => setSettingsOpen(true)}
          onOpenFeedback={() => setFeedbackOpen(true)}
          onOpenGuide={() => setGuideState(startGuide(guideSignals))}
          mode={mode}
          onModeChange={(next) => mapStore.getState().setMode(next)}
          addressSearchSlot={(
            <AddressSearch
              roadsIndexUrl={roadsIndexUrl}
              cityName={activeCity.name}
              onSelectCandidate={handleSelectAddressCandidate}
            />
          )}
        />
      </div>

      <div className={`${shellStyles.workspaceArea}${workspaceOpen ? '' : ` ${shellStyles.workspaceAreaClosed}`}`}>
        <Workspace
          open={workspaceOpen}
          tab={workspaceTab}
          onTabChange={setWorkspaceTab}
          onOpenChange={handleWorkspaceOpenChange}
          mode={mode}
          quickSlot={
            (showFullFinder) => (
              <FinderQuick
                criteria={finderCriteria}
                onCriteriaChange={(next) => {
                  recordFinderFilters('quick', next, finderCriteria);
                  handleFinderCriteriaChange(next);
                }}
                status={finderStatus}
                progress={finderProgress}
                results={finderResults}
                outcome={finderOutcome}
                error={finderError}
                selectedRank={finderSelectedRank}
                onSearch={handleFinderSearch}
                onCancel={handleFinderCancel}
                onClear={handleFinderClear}
                onSelectResult={handleFinderSelectResult}
                onOpenFullFinder={showFullFinder}
              />
            )
          }
          advancedOpen={noviceAdvancedOpen}
          onAdvancedOpenChange={handleNoviceAdvancedChange}
          exploreSlot={(
            <SearchFilterPanel
              cityName={activeCity.name}
              pricePointsAvailable={Boolean(pricePointsIndex)}
              filter={searchFilter}
              matchedBuildingCount={globalFilterSummary.matchedBuildingCount}
              totalBuildingCount={allLoadedFeatures.length}
              loadingAllDistricts={loadingAllDistricts}
              onFilterChange={handleSearchFilterChange}
              onClearAll={handleClearAllFilters}
              clearDisabled={!searchFilterActive}
              customAgeRange={mode === 'expert'}
            />
          )}
          layersSlot={(
            <LayerPanel
              layers={manifestLayers}
              cityId={cityId}
              loading={manifestLoading}
              manifestError={releaseUnavailable}
              enabledLayerIds={enabledLayerIds}
              showPriceFill={showPriceFill}
              priceDisplayMode={priceDisplayMode}
              opacities={opacities}
              selectedScenarios={selectedScenarios}
              priceSummary={priceSummary}
              districtPriceTiers={districtPriceTiers}
              buildingPriceTiers={buildingPriceTiers}
              pricePointsFilterSlot={(
                <>
                  <PriceFilterControls
                    filter={toPriceFilterView(searchFilter)}
                    categoryCounts={globalFilterSummary.categoryBuildingCounts}
                    loadingAllDistricts={loadingAllDistricts}
                    onChange={handlePriceFilterViewChange}
                  />
                  <details>
                    <summary>屋齡與完工時間</summary>
                    <SearchBuildingAgeControls filter={searchFilter} onChange={handleSearchFilterChange} customRange={mode === 'expert'} />
                  </details>
                </>
              )}
              nimbyFilter={nimbyDisplayFilter}
              onNimbyFilterChange={handleNimbyDisplayFilterChange}
              layerLoadStates={layerLoadStates}
              layerNotices={layerNotices}
              onRetryLayer={handleRetryLayer}
              onToggleLayer={handleToggleLayer}
              onTogglePriceFill={() => {
                const store = mapStore.getState();
                store.setShowPriceFill(!store.showPriceFill);
              }}
              onPriceDisplayModeChange={(mode) => mapStore.getState().setPriceDisplayMode(mode)}
              onJumpToFaultSensitiveDemo={handleJumpToFaultSensitiveDemo}
              onOpacityChange={handleOpacityChange}
              onScenarioChange={handleScenarioChange}
            />
          )}
          finderSlot={(
            <ConditionFinderPanel
              criteria={finderCriteria}
              onCriteriaChange={(next) => {
                recordFinderFilters('finder', next, finderCriteria);
                handleFinderCriteriaChange(next);
              }}
              status={finderStatus}
              progress={finderProgress}
              results={finderResults}
              outcome={finderOutcome}
              error={finderError}
              selectedRank={finderSelectedRank}
              onSearch={handleFinderSearch}
              onCancel={handleFinderCancel}
              onClear={handleFinderClear}
              onSelectResult={handleFinderSelectResult}
              customAgeRange={mode === 'expert'}
            />
          )}
        />
      </div>

      <section
        aria-label={cityId === DEFAULT_CITY_ID ? '台北市地圖' : `${activeCity.name}地圖`}
        className={`map-frame ${shellStyles.mapArea}`}
        data-price-points-stats={JSON.stringify({
          ...pricePointsStats,
          matchedBuildings: globalFilterSummary.matchedBuildingCount,
          matchedTransactions: globalFilterSummary.matchedTransactionCount,
          globalFilterRecomputeMs: globalFilterSummary.recomputeMs,
        })}
      >
        <div ref={container} className="map-canvas" />

        {comparisonDesktop && !comparisonVisible && (
          <ComparisonTray {...comparisonActions} notice={comparisonNotice} onOpen={() => mapStore.getState().setComparisonOpen(true)} />
        )}

        {!workspaceOpen && (
          <button
            type="button"
            className={shellStyles.workspaceExpandBtn}
            aria-label="展開工作區"
            onClick={() => handleWorkspaceOpenChange(true)}
          >
            工作區 ›
          </button>
        )}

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

        <ActiveFilterBar
          filter={searchFilter}
          excludedUnknownAgeCount={globalFilterSummary.excludedUnknownAgeCount}
          matchedBuildingCount={globalFilterSummary.matchedBuildingCount}
          matchedTransactionCount={globalFilterSummary.matchedTransactionCount}
          loadingAllDistricts={loadingAllDistricts}
          onChange={handleSearchFilterChange}
          onClearAll={handleClearAllFilters}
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
              const view = resolveScoreView(hoveredWebglTooltip.props.livability, {
                cityId,
                includeTemple: includeTempleNimby,
              });
              const summary = formatLivabilityTooltipSummary(view.primary, {
                primaryKind: view.primaryKind,
                nationalTotal: showNationalScore ? view.nationalTotal : null,
              });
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

        <div className="map-bottom-hud">
          <p className={mapFailed ? 'map-status' : 'map-status map-status-sr-only'} role="status">
            {mapStatus}
            {releaseUnavailable && ' 目前也未提供可用圖層。'}
          </p>
          {!mapFailed && (manifestLoading || (basemapUrl && !mapLoaded)) && (
            <p className="map-status" aria-hidden="true">載入底圖與圖層中…</p>
          )}
          {!mapFailed && (
            <p className="map-position">中心 {camera.lat.toFixed(4)}° N，{camera.lng.toFixed(4)}° E　縮放 {camera.zoom.toFixed(1)}</p>
          )}
        </div>
      </section>

      <div className={`${shellStyles.inspectorArea}${inspectorOpen ? '' : ` ${shellStyles.inspectorAreaClosed}`}`}>
        <Inspector
          open={inspectorOpen}
          width={inspectorWidth}
          onWidthChange={handleInspectorWidthChange}
          onWidthCommit={handleInspectorWidthCommit}
        >
          {comparisonVisible ? (
            <ComparisonPanel
              {...comparisonActions}
              cityId={cityId}
              scores={comparisonScores}
              loading={manifestLoading || comparisonBoundary === undefined || (comparisonValidated && comparisonScores === undefined)}
              notice={comparisonNotice}
              canShare={comparisonValidated}
              onBack={() => mapStore.getState().setComparisonOpen(false)}
            />
          ) : (
            <>
              {mode === 'novice' && selectedBuilding ? (
                <VerdictCard
                  building={selectedBuilding}
                  includeTempleNimby={includeTempleNimby}
                  weights={livabilityWeights}
                  cityId={cityId}
                  showNationalScore={showNationalScore}
                  comparisonAction={comparisonAction}
                  onClose={() => setSelectedBuilding(null)}
                >
                  {buildingDetail}
                </VerdictCard>
              ) : buildingDetail}

              <LocationScorePanel
                point={locationPoint}
                district={locationDistrict}
                status={locationStatus}
                score={locationScore}
                includeTempleNimby={includeTempleNimby}
                weights={livabilityWeights}
                cityId={cityId}
                showNationalScore={showNationalScore}
                poiSummary={locationPoiSummary}
                mode={mode}
                comparisonAction={selectedBuilding ? undefined : comparisonAction}
                onClose={closeLocationScore}
              />
            </>
          )}
        </Inspector>
      </div>

      <SettingsPanel
        open={settingsOpen}
        includeTempleNimby={includeTempleNimby}
        onIncludeTempleNimbyChange={(next) => mapStore.getState().setIncludeTempleNimby(next)}
        showNationalScore={showNationalScore}
        onShowNationalScoreChange={(next) => mapStore.getState().setShowNationalScore(next)}
        livabilityWeights={livabilityWeights}
        onLivabilityWeightsChange={(next) => mapStore.getState().setLivabilityWeights(next)}
        onClose={() => setSettingsOpen(false)}
      />

      <FeedbackPanel
        open={feedbackOpen}
        onClose={() => setFeedbackOpen(false)}
        getPageInfo={(): FeedbackPageInfo => ({
          url: omitComparisonFromUrl(window.location.href),
          city: `${activeCity.name}（${cityId}）`,
          mode: mode === 'novice' ? '新手' : '專家',
          center: `${camera.lng.toFixed(5)}, ${camera.lat.toFixed(5)}, zoom ${camera.zoom.toFixed(1)}`,
          layers: [...enabledLayerIds],
          selection: selectedBuilding
            ? `${selectedBuilding.address}（${selectedBuilding.district}，id ${selectedBuilding.id}）`
            : locationPoint
              ? `${locationPoint.label}（${locationPoint.lng.toFixed(5)}, ${locationPoint.lat.toFixed(5)}）`
              : undefined,
          viewport: `${window.innerWidth}×${window.innerHeight}`,
          userAgent: window.navigator.userAgent,
        })}
      />
      <GuideTour
        state={guideState}
        onEnd={() => setGuideState(endGuide())}
        onStepEnter={handleGuideStepEnter}
      />
      <ConsentBanner inMap />
      <WhatsNewDialog />
    </div>
  );
}

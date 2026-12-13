/**
 * 地圖 store（Phase 3）：Zustand vanilla store，單一持有者。
 *
 * 切片（見 materials/04 Codex 建議）：
 * - view：cityId、camera（城市集合、中心、縮放）→ 進 URL。
 * - layers：enabledLayerIds、showPriceFill、priceDisplayMode、opacities、
 *   selectedScenarios → 進 URL。
 * - filters：priceFilter、nimbyDisplayFilter、searchFilter、
 *   includeTempleNimby → 進 URL（分數門檻啟用時寺廟計分一併編碼）。
 * - interaction（選取明細、搜尋輸入、面板開合）：不進 store、不進 URL，
 *   仍由 TaipeiMap 元件狀態持有。
 *
 * 初始值優先序：URL 明確值 ＞ 舊 localStorage ＞ 預設值。
 * Map 實例、DOM marker、popup、快取、取消控制仍由各自執行期模組持有，不進 store。
 */
import { createStore } from 'zustand/vanilla';
import { useStore } from 'zustand';
import type { StoreApi } from 'zustand/vanilla';
import { CITY_CONFIGS, DEFAULT_CITY_ID, getCityConfig } from '../cityConfig';
import { defaultOpacityFor } from '../layerDefaults';
import type { LayerEntry } from '../layerTypes';
import type { PriceDisplayMode } from '../buildingPointsTypes';
import {
  createDefaultPriceFilter,
  loadPriceFilterFromStorage,
  savePriceFilterToStorage,
} from '../priceFilter';
import type { PriceFilterState } from '../priceFilter';
import {
  createDefaultNimbyDisplayFilter,
  loadNimbyDisplayFilterFromStorage,
  saveNimbyDisplayFilterToStorage,
} from '../nimbyDisplayFilter';
import type { NimbyDisplayFilterState } from '../nimbyDisplayFilter';
import {
  createDefaultSearchFilter,
  loadSearchFilterFromStorage,
  saveSearchFilterToStorage,
} from '../searchFilter';
import type { BuildingSearchFilterState } from '../searchFilter';
import {
  loadIncludeTempleNimby,
  loadLivabilityWeights,
  loadShowNationalScore,
  saveIncludeTempleNimby,
  saveLivabilityWeights,
  saveShowNationalScore,
} from '../scoringPreferences';
import type { LivabilityWeights } from '../livabilityScore';
import {
  DEFAULT_MODE,
  loadModePreference,
  saveModePreference,
} from '../modePreference';
import type { UiMode } from '../modePreference';
import {
  DEFAULT_ENABLED_LAYER_IDS,
  decodeUrlSearch,
} from './urlCodec';
import type { CameraState, DecodedUrlState } from './urlCodec';
import {
  addComparisonPlace, clearComparisonForCityChange, COMPARISON_INVALID_NOTICE,
  comparisonSlotFor, EMPTY_COMPARISON, removeComparisonPlace, swapComparisonPlaces,
} from '../placeComparison';
import type { ComparisonPlace, ComparisonPlaces, ComparisonSlot } from '../placeComparison';

export type { CameraState };

/** 預設啟用的三個圖層（district-boundary／district-price／price-points）。 */
const DEFAULT_LAYER_SET = new Set<string>(DEFAULT_ENABLED_LAYER_IDS);

const CITY_IDS = new Set(CITY_CONFIGS.map((c) => c.id));

function defaultCameraFor(cityId: string): CameraState {
  const city = getCityConfig(cityId);
  return { lng: city.center[0], lat: city.center[1], zoom: city.defaultZoom };
}

function isValidCamera(camera: CameraState): boolean {
  return [camera.lng, camera.lat, camera.zoom].every((v) => Number.isFinite(v))
    && camera.lng >= -180 && camera.lng <= 180
    && camera.lat >= -90 && camera.lat <= 90
    && camera.zoom >= 0 && camera.zoom <= 22;
}

export type MapStoreState = {
  // ---- view（進 URL） ----
  cityId: string;
  camera: CameraState;
  /** popstate 或初次載入帶視角時遞增；TaipeiMap 據此把視角套回地圖。 */
  restoreSeq: number;
  setCity: (cityId: string) => void;
  setCamera: (camera: CameraState) => void;

  // 座標進 URL，來源、標籤及面板狀態留在本機。
  comparisonPlaces: ComparisonPlaces;
  comparisonOpen: boolean;
  comparisonNotice: string | null;
  addComparison: (place: ComparisonPlace) => boolean;
  removeComparison: (slot: ComparisonSlot) => void;
  swapComparison: () => void;
  setComparisonOpen: (open: boolean) => void;
  discardInvalidComparison: (expected: ComparisonPlaces, slots: ComparisonSlot[]) => void;

  // ---- 模式（進 URL） ----
  /** 介面模式：novice 新手簡潔版、expert 專家完整版；預設新手。 */
  mode: UiMode;
  setMode: (mode: UiMode) => void;

  // ---- layers（進 URL） ----
  enabledLayerIds: Set<string>;
  showPriceFill: boolean;
  priceDisplayMode: PriceDisplayMode;
  opacities: Record<string, number>;
  selectedScenarios: Record<string, string>;
  /** URL 是否明確指定圖層（manifest 載入後是否以分享設定覆蓋預設）。 */
  layersFromUrl: boolean;
  /** 最近一次 manifest 衍生的預設（供編碼比對與 popstate 重設）。 */
  defaultEnabledLayerIds: string[];
  defaultOpacities: Record<string, number>;
  defaultScenarios: Record<string, string>;
  toggleLayer: (layerId: string) => void;
  setEnabledLayerIds: (ids: Iterable<string>) => void;
  setShowPriceFill: (show: boolean) => void;
  setPriceDisplayMode: (mode: PriceDisplayMode) => void;
  setOpacity: (layerId: string, opacity: number) => void;
  setScenario: (layerId: string, scenarioId: string) => void;
  /** manifest 載入後套用圖層預設：無 URL 圖層時重算預設（現行行為），
   * 有 URL 圖層時以分享設定與可用圖層取交集；透明度與情境維持「現值優先」。 */
  applyManifestLayerDefaults: (layers: readonly LayerEntry[]) => void;

  // ---- filters（進 URL） ----
  priceFilter: PriceFilterState;
  nimbyDisplayFilter: NimbyDisplayFilterState;
  searchFilter: BuildingSearchFilterState;
  includeTempleNimby: boolean;
  /** 同時顯示全國分數（預設關閉只顯示縣市分數；進 URL national=1）。 */
  showNationalScore: boolean;
  /** 環境參考分數四面向權重（使用者偏好，不進 URL；預設 30／25／15／10）。 */
  livabilityWeights: LivabilityWeights;
  setPriceFilter: (next: PriceFilterState) => void;
  setNimbyDisplayFilter: (next: NimbyDisplayFilterState) => void;
  setSearchFilter: (next: BuildingSearchFilterState) => void;
  setIncludeTempleNimby: (next: boolean) => void;
  setShowNationalScore: (next: boolean) => void;
  setLivabilityWeights: (next: LivabilityWeights) => void;

  /** 套用 URL 解碼結果；resetMissing 時，缺席的欄位重設為預設（popstate 用）。 */
  applyUrlState: (decoded: DecodedUrlState, opts?: { resetMissing?: boolean }) => void;
};

function readInitialSearch(): string {
  if (typeof window === 'undefined') return '';
  return window.location.search;
}

function buildInitialState(search: string): Omit<MapStoreState,
  'setCity' | 'setCamera' | 'setMode' | 'toggleLayer' | 'setEnabledLayerIds' | 'setShowPriceFill'
  | 'setPriceDisplayMode' | 'setOpacity' | 'setScenario' | 'applyManifestLayerDefaults'
  | 'setPriceFilter' | 'setNimbyDisplayFilter' | 'setSearchFilter' | 'setIncludeTempleNimby' | 'setShowNationalScore'
  | 'addComparison' | 'removeComparison' | 'swapComparison' | 'setComparisonOpen' | 'discardInvalidComparison'
  | 'setLivabilityWeights' | 'applyUrlState'> {
  const decoded = decodeUrlSearch(search);
  const cityId = decoded.cityId ?? DEFAULT_CITY_ID;
  const camera = decoded.camera ?? defaultCameraFor(cityId);
  return {
    cityId,
    camera,
    restoreSeq: decoded.camera !== undefined ? 1 : 0,
    comparisonPlaces: decoded.comparisonPlaces ?? EMPTY_COMPARISON,
    comparisonOpen: Boolean(decoded.comparisonPlaces?.A && decoded.comparisonPlaces.B),
    comparisonNotice: decoded.invalidComparison ? COMPARISON_INVALID_NOTICE : null,
    mode: decoded.mode ?? loadModePreference() ?? DEFAULT_MODE,
    enabledLayerIds: decoded.enabledLayerIds !== undefined
      ? new Set(decoded.enabledLayerIds)
      : new Set(DEFAULT_LAYER_SET),
    showPriceFill: decoded.showPriceFill ?? false,
    priceDisplayMode: decoded.priceDisplayMode ?? 'unit',
    opacities: decoded.opacities ?? {},
    selectedScenarios: decoded.selectedScenarios ?? {},
    layersFromUrl: decoded.enabledLayerIds !== undefined,
    defaultEnabledLayerIds: [...DEFAULT_ENABLED_LAYER_IDS],
    defaultOpacities: {},
    defaultScenarios: {},
    priceFilter: decoded.priceFilter ?? loadPriceFilterFromStorage(),
    nimbyDisplayFilter: decoded.nimbyDisplayFilter ?? loadNimbyDisplayFilterFromStorage(),
    searchFilter: decoded.searchFilter ?? loadSearchFilterFromStorage(),
    includeTempleNimby: decoded.includeTempleNimby ?? loadIncludeTempleNimby(),
    showNationalScore: decoded.showNationalScore ?? loadShowNationalScore(),
    livabilityWeights: loadLivabilityWeights(),
  };
}

export function createMapStore(initialSearch?: string): StoreApi<MapStoreState> {
  const initial = buildInitialState(initialSearch ?? readInitialSearch());
  return createStore<MapStoreState>()((set, get) => ({
    ...initial,

    setCity: (cityId: string) => {
      if (!CITY_IDS.has(cityId) || cityId === get().cityId) return;
      set({ cityId, camera: defaultCameraFor(cityId), ...clearComparisonForCityChange(get().comparisonPlaces) });
    },

    addComparison: (place) => {
      const state = get();
      const comparisonPlaces = addComparisonPlace(state.comparisonPlaces, place, state.cityId);
      if (comparisonPlaces === state.comparisonPlaces) return false;
      set({ comparisonPlaces, comparisonOpen: Boolean(comparisonPlaces.A && comparisonPlaces.B), comparisonNotice: null });
      return true;
    },

    removeComparison: (slot) => set((state) => {
      const comparisonPlaces = removeComparisonPlace(state.comparisonPlaces, slot);
      return { comparisonPlaces, comparisonOpen: state.comparisonOpen && Boolean(comparisonPlaces.A || comparisonPlaces.B) };
    }),

    swapComparison: () => set((state) => ({
      comparisonPlaces: swapComparisonPlaces(state.comparisonPlaces),
    })),

    setComparisonOpen: (open) => set((state) => ({
      comparisonOpen: open && Boolean(state.comparisonPlaces.A && state.comparisonPlaces.B),
    })),

    discardInvalidComparison: (expected, slots) => set((state) => {
      if (state.comparisonPlaces !== expected) return state;
      const comparisonPlaces = slots.reduce(removeComparisonPlace, expected);
      return {
        comparisonPlaces,
        comparisonOpen: state.comparisonOpen && Boolean(comparisonPlaces.A || comparisonPlaces.B),
        comparisonNotice: COMPARISON_INVALID_NOTICE,
      };
    }),

    setCamera: (camera: CameraState) => {
      if (!isValidCamera(camera)) return;
      const prev = get().camera;
      if (prev.lng === camera.lng && prev.lat === camera.lat && prev.zoom === camera.zoom) return;
      set({ camera });
    },

    setMode: (mode: UiMode) => {
      if (mode === get().mode) return;
      set({ mode });
      saveModePreference(mode);
    },

    toggleLayer: (layerId: string) => {
      const next = new Set(get().enabledLayerIds);
      if (next.has(layerId)) next.delete(layerId);
      else next.add(layerId);
      set({ enabledLayerIds: next });
    },

    setEnabledLayerIds: (ids: Iterable<string>) => {
      set({ enabledLayerIds: new Set(ids) });
    },

    setShowPriceFill: (show: boolean) => {
      set({ showPriceFill: show });
    },

    setPriceDisplayMode: (mode: PriceDisplayMode) => {
      set({ priceDisplayMode: mode });
    },

    setOpacity: (layerId: string, opacity: number) => {
      if (!Number.isFinite(opacity) || opacity < 0 || opacity > 1) return;
      set((prev) => ({ opacities: { ...prev.opacities, [layerId]: opacity } }));
    },

    setScenario: (layerId: string, scenarioId: string) => {
      if (!scenarioId) return;
      set((prev) => ({ selectedScenarios: { ...prev.selectedScenarios, [layerId]: scenarioId } }));
    },

    applyManifestLayerDefaults: (layers: readonly LayerEntry[]) => {
      const state = get();
      const initialOpacities: Record<string, number> = {};
      const initialScenarios: Record<string, string> = {};
      const defaultEnabled = new Set<string>();
      for (const layer of layers) {
        initialOpacities[layer.id] = defaultOpacityFor(layer.id);
        if (layer.scenarios && layer.scenarios.length > 0) {
          initialScenarios[layer.id] = layer.scenarios[0].id;
        }
        if (
          (layer.id === 'district-boundary' || layer.id === 'district-price' || layer.id === 'price-points')
          && (layer.status === 'available' || layer.status === 'degraded')
          && layer.dataUrl
        ) {
          defaultEnabled.add(layer.id);
        }
      }
      // 透明度：manifest 預設在下，現值（URL／手動）在上。
      const opacities = { ...initialOpacities, ...state.opacities };
      // 情境：現值只保留 manifest 確實提供的情境 id，其餘退回 manifest 預設。
      const selectedScenarios: Record<string, string> = { ...initialScenarios };
      for (const [id, scenarioId] of Object.entries(state.selectedScenarios)) {
        const layer = layers.find((l) => l.id === id);
        if (layer?.scenarios?.some((s) => s.id === scenarioId)) {
          selectedScenarios[id] = scenarioId;
        }
      }
      // 啟用集合：有 URL 圖層時以分享設定與可用圖層取交集；
      // 無 URL 圖層時維持現行行為——每次 manifest 載入重算預設。
      let enabledLayerIds: Set<string>;
      if (state.layersFromUrl) {
        const available = new Set(
          layers.filter((l) => l.status === 'available' || l.status === 'degraded').map((l) => l.id),
        );
        enabledLayerIds = new Set([...state.enabledLayerIds].filter((id) => available.has(id)));
      } else {
        enabledLayerIds = defaultEnabled;
      }
      set({
        opacities,
        selectedScenarios,
        enabledLayerIds,
        defaultEnabledLayerIds: [...defaultEnabled],
        defaultOpacities: initialOpacities,
        defaultScenarios: initialScenarios,
      });
    },

    setPriceFilter: (next: PriceFilterState) => {
      set({ priceFilter: next });
      savePriceFilterToStorage(next);
    },

    setNimbyDisplayFilter: (next: NimbyDisplayFilterState) => {
      set({ nimbyDisplayFilter: next });
      saveNimbyDisplayFilterToStorage(next);
    },

    setSearchFilter: (next: BuildingSearchFilterState) => {
      set({ searchFilter: next });
      saveSearchFilterToStorage(next);
    },

    setIncludeTempleNimby: (next: boolean) => {
      set({ includeTempleNimby: next });
      saveIncludeTempleNimby(next);
    },

    setShowNationalScore: (next: boolean) => {
      set({ showNationalScore: next });
      saveShowNationalScore(next);
    },

    setLivabilityWeights: (next: LivabilityWeights) => {
      set({ livabilityWeights: { ...next } });
      saveLivabilityWeights(next);
    },

    applyUrlState: (decoded: DecodedUrlState, opts?: { resetMissing?: boolean }) => {
      const state = get();
      const resetMissing = opts?.resetMissing ?? false;
      const patch: Partial<MapStoreState> = {};
      let bumpRestore = false;

      if (decoded.cityId !== undefined) {
        if (decoded.cityId !== state.cityId) {
          patch.cityId = decoded.cityId;
          bumpRestore = true;
        }
      } else if (resetMissing && state.cityId !== DEFAULT_CITY_ID) {
        patch.cityId = DEFAULT_CITY_ID;
        bumpRestore = true;
      }
      const effectiveCity = patch.cityId ?? state.cityId;
      if (patch.cityId !== undefined) Object.assign(patch, clearComparisonForCityChange(state.comparisonPlaces));
      if (decoded.comparisonPlaces !== undefined || resetMissing) {
        const decodedPlaces = decoded.comparisonPlaces ?? EMPTY_COMPARISON;
        const retainLocalPlace = (place: ComparisonPlace | null) => {
          if (!place || patch.cityId !== undefined) return place;
          const slot = comparisonSlotFor(state.comparisonPlaces, place);
          const local = slot && state.comparisonPlaces[slot];
          return local ? { ...local, source: place.source ?? local.source } : place;
        };
        const places = { A: retainLocalPlace(decodedPlaces.A), B: retainLocalPlace(decodedPlaces.B) };
        patch.comparisonPlaces = places;
        patch.comparisonOpen = Boolean(places.A && places.B);
        patch.comparisonNotice = decoded.invalidComparison ? COMPARISON_INVALID_NOTICE : patch.comparisonNotice ?? null;
      }
      if (decoded.camera !== undefined) {
        if (isValidCamera(decoded.camera)) {
          patch.camera = decoded.camera;
          bumpRestore = true;
        }
      } else if (resetMissing) {
        const cityDefault = defaultCameraFor(effectiveCity);
        if (state.camera.lng !== cityDefault.lng || state.camera.lat !== cityDefault.lat || state.camera.zoom !== cityDefault.zoom) {
          patch.camera = cityDefault;
          bumpRestore = true;
        }
      }

      if (decoded.mode !== undefined) patch.mode = decoded.mode;
      else if (resetMissing) patch.mode = DEFAULT_MODE;

      if (decoded.enabledLayerIds !== undefined) {
        patch.enabledLayerIds = new Set(decoded.enabledLayerIds);
        patch.layersFromUrl = true;
      } else if (resetMissing) {
        patch.enabledLayerIds = new Set(state.defaultEnabledLayerIds);
      }
      if (decoded.showPriceFill !== undefined) patch.showPriceFill = decoded.showPriceFill;
      else if (resetMissing) patch.showPriceFill = false;
      if (decoded.priceDisplayMode !== undefined) patch.priceDisplayMode = decoded.priceDisplayMode;
      else if (resetMissing) patch.priceDisplayMode = 'unit';
      if (decoded.opacities !== undefined) patch.opacities = decoded.opacities;
      else if (resetMissing) patch.opacities = { ...state.defaultOpacities };
      if (decoded.selectedScenarios !== undefined) patch.selectedScenarios = decoded.selectedScenarios;
      else if (resetMissing) patch.selectedScenarios = { ...state.defaultScenarios };
      if (decoded.priceFilter !== undefined) patch.priceFilter = decoded.priceFilter;
      else if (resetMissing) patch.priceFilter = createDefaultPriceFilter();
      if (decoded.nimbyDisplayFilter !== undefined) patch.nimbyDisplayFilter = decoded.nimbyDisplayFilter;
      else if (resetMissing) patch.nimbyDisplayFilter = createDefaultNimbyDisplayFilter();
      if (decoded.searchFilter !== undefined) patch.searchFilter = decoded.searchFilter;
      else if (resetMissing) patch.searchFilter = createDefaultSearchFilter();
      if (decoded.includeTempleNimby !== undefined) patch.includeTempleNimby = decoded.includeTempleNimby;
      else if (resetMissing) patch.includeTempleNimby = false;
      if (decoded.showNationalScore !== undefined) patch.showNationalScore = decoded.showNationalScore;
      else if (resetMissing) patch.showNationalScore = false;

      if (bumpRestore) patch.restoreSeq = state.restoreSeq + 1;
      if (Object.keys(patch).length > 0) set(patch as MapStoreState);
    },
  }));
}

/** 應用程式共用的單一 store（TaipeiMap 與地圖回呼皆讀它）。 */
export const mapStore = createMapStore();

/**
 * 測試用：把單例 store 重設為初始狀態（預設讀目前網址；傳 '' 強制預設值）。
 * 元件測試各自掛載 TaipeiMap，須在 beforeEach 重設，否則前一測試的城市／
 * 篩選狀態會殘留到下一測試（例如切換到同一城市時 handleCityChange 視為 no-op）。
 */
export function resetMapStore(search?: string): void {
  mapStore.setState(buildInitialState(search ?? readInitialSearch()));
}

/** React 訂閱：useMapStore((s) => s.cityId) 等。 */
export function useMapStore<T>(selector: (state: MapStoreState) => T): T {
  return useStore(mapStore, selector);
}

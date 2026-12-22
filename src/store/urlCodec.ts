/**
 * 可分享 URL 的版本化編解碼（Phase 3）。
 *
 * 設計（見 materials/04 Codex 建議：URL 用一個版本化 codec 加 History API）：
 * - 扁平參數，一律 `key=value`；多值以 `,` 連接、鍵值對以 `:` 連接，
 *   序列化時手動組裝（encodeURIComponent 逐項編碼），保持網址可讀；
 *   解析用 URLSearchParams。
 * - 預設值不進 URL：沒有任何非預設狀態時編碼結果為空字串（裸路徑）。
 * - `v=1` 為 codec 版本；未來改版時 decode 依版本分流，未知版本整個忽略。
 * - decode 嚴格驗證：未知城市、越界數字、未知類別／子類別、不合法範圍
 *   一律丟棄該參數（或該組參數），絕不拋錯、不回退到奇怪狀態。
 * - 只有比較地點的座標進 URL，選取明細與搜尋輸入不進 URL。
 */
import { CITY_CONFIGS, DEFAULT_CITY_ID, getCityConfig } from '../cityConfig';
import { DEFAULT_MODE } from '../modePreference';
import type { UiMode } from '../modePreference';
import { ALL_BUILDING_CATEGORIES, isCategoryFilterActive, validatePriceRange } from '../priceFilter';
import type { PriceFilterBasis, PriceFilterState } from '../priceFilter';
import { createDefaultNimbyDisplayFilter, NIMBY_SUBCATEGORIES } from '../nimbyDisplayFilter';
import type { NimbyDisplayFilterState } from '../nimbyDisplayFilter';
import { normalizeRooms } from '../searchFilter';
import { createDefaultSearchFilter, mergeLegacyPriceFilter, validateSearchFilter } from '../searchFilter';
import type { BuildingSearchFilterState } from '../searchFilter';
import { MAX_AGE_BOUND, readAgeSelection } from '../buildingAgeFilter';
import { DEFAULT_FACILITY_DISTANCE_M, EMBEDDED_FACILITY_IDS } from '../livabilityConditions';
import type { BuildingCategory, PriceDisplayMode } from '../buildingPointsTypes';
import { COMPARISON_SLOTS, comparisonSlotFor, encodeComparisonCoordinates, isWithinCityBounds } from '../placeComparison';
import type { ComparisonPlaces } from '../placeComparison';

export const URL_CODEC_VERSION = 1;

/** URL 參數未指定圖層時的預設啟用集合（與 TaipeiMap 初始狀態一致）。 */
export const DEFAULT_ENABLED_LAYER_IDS: readonly string[] = ['district-boundary', 'district-price', 'price-points'];

export type CameraState = {
  lng: number;
  lat: number;
  zoom: number;
};

/** 進 URL 的可分享狀態（選取明細與搜尋輸入不在內）。 */
export type UrlShareState = {
  cityId: string;
  comparisonPlaces?: ComparisonPlaces;
  camera: CameraState;
  /** 介面模式：novice 為預設值，編碼時省略；expert 才寫入 mode 參數。 */
  mode: UiMode;
  enabledLayerIds: ReadonlySet<string> | readonly string[];
  showPriceFill: boolean;
  priceDisplayMode: PriceDisplayMode;
  opacities: Readonly<Record<string, number>>;
  selectedScenarios: Readonly<Record<string, string>>;
  nimbyDisplayFilter: NimbyDisplayFilterState;
  searchFilter: BuildingSearchFilterState;
  includeTempleNimby: boolean;
  /** 同時顯示全國分數（預設關閉；開啟時 national=1 進 URL，比照 temple=1）。 */
  showNationalScore: boolean;
};

/** 編碼時用來判斷「是否為預設值」的 manifest 衍生預設（由 store 提供）。 */
export type UrlEncodeDefaults = {
  defaultOpacities: Readonly<Record<string, number>>;
  defaultScenarios: Readonly<Record<string, string>>;
};

/**
 * decode 回傳：只有 URL 實際帶有且驗證通過的欄位才出現；
 * 缺席的欄位由呼叫端決定要沿用現值或重設為預設（popstate 時重設，初次載入時以預設補齊）。
 */
export type DecodedUrlState = {
  cityId?: string;
  comparisonPlaces?: ComparisonPlaces;
  invalidComparison?: boolean;
  camera?: CameraState;
  mode?: UiMode;
  enabledLayerIds?: string[];
  showPriceFill?: boolean;
  priceDisplayMode?: PriceDisplayMode;
  opacities?: Record<string, number>;
  selectedScenarios?: Record<string, string>;
  nimbyDisplayFilter?: NimbyDisplayFilterState;
  searchFilter?: BuildingSearchFilterState;
  includeTempleNimby?: boolean;
  showNationalScore?: boolean;
};

const CITY_IDS = new Set(CITY_CONFIGS.map((c) => c.id));
const CATEGORY_SET = new Set<string>(ALL_BUILDING_CATEGORIES);
const NIMBY_SET = new Set<string>(NIMBY_SUBCATEGORIES);
const ID_PATTERN = /^[a-z0-9][a-z0-9_-]*$/;

function roundCamera(camera: CameraState): CameraState {
  return {
    lng: Math.round(camera.lng * 10000) / 10000,
    lat: Math.round(camera.lat * 10000) / 10000,
    zoom: Math.round(camera.zoom * 10) / 10,
  };
}

function cameraEquals(a: CameraState, b: CameraState): boolean {
  const ra = roundCamera(a);
  const rb = roundCamera(b);
  return ra.lng === rb.lng && ra.lat === rb.lat && ra.zoom === rb.zoom;
}

function defaultCameraFor(cityId: string): CameraState {
  const city = getCityConfig(cityId);
  return { lng: city.center[0], lat: city.center[1], zoom: city.defaultZoom };
}

function parseFiniteNumber(raw: string | null, min: number, max: number): number | null {
  if (raw === null || raw.trim() === '') return null;
  const value = Number(raw);
  if (!Number.isFinite(value) || value < min || value > max) return null;
  return value;
}

/**
 * 分組數字參數解析：參數出現但值非法（非數字或越界）時整組丟棄，
 * 避免被竄改的分享網址被靜默解讀成另一組篩選。
 */
function parseGroupNumbers(
  params: URLSearchParams,
  keys: readonly string[],
  min: number,
  max: number,
): { values: Record<string, number | null>; invalid: boolean } {
  const values: Record<string, number | null> = {};
  let invalid = false;
  for (const key of keys) {
    const raw = params.get(key);
    if (raw === null || raw.trim() === '') {
      values[key] = null;
      continue;
    }
    const value = Number(raw);
    if (!Number.isFinite(value) || value < min || value > max) {
      invalid = true;
      values[key] = null;
    } else {
      values[key] = value;
    }
  }
  return { values, invalid };
}

/** 序列化：非預設才寫入；全部預設時回傳空字串。 */
export function encodeUrlState(state: UrlShareState, defaults: UrlEncodeDefaults): string {
  const parts: string[] = [`v=${URL_CODEC_VERSION}`];
  const push = (key: string, value: string) => {
    parts.push(`${key}=${value}`);
  };

  if (state.cityId !== DEFAULT_CITY_ID) push('city', encodeURIComponent(state.cityId));

  for (const slot of COMPARISON_SLOTS) {
    const place = state.comparisonPlaces?.[slot];
    if (place) push(`cmp${slot}`, encodeComparisonCoordinates(place));
  }

  // 模式：預設 novice 省略，只有 expert 寫入 mode 參數。
  if (state.mode !== DEFAULT_MODE) push('mode', state.mode);

  const camera = roundCamera(state.camera);
  if (!cameraEquals(state.camera, defaultCameraFor(state.cityId))) {
    push('c', `${camera.lng},${camera.lat},${camera.zoom}`);
  }

  const enabled = [...state.enabledLayerIds].sort();
  const defaultSet = new Set(DEFAULT_ENABLED_LAYER_IDS);
  if (enabled.length !== DEFAULT_ENABLED_LAYER_IDS.length || enabled.some((id) => !defaultSet.has(id))) {
    push('layers', enabled.map((id) => encodeURIComponent(id)).join(','));
  }

  if (state.showPriceFill) push('fill', '1');
  if (state.priceDisplayMode !== 'unit') push('pm', encodeURIComponent(state.priceDisplayMode));

  const opEntries = Object.entries(state.opacities)
    .filter(([id, value]) => defaults.defaultOpacities[id] === undefined || defaults.defaultOpacities[id] !== value)
    .sort(([a], [b]) => (a < b ? -1 : 1));
  if (opEntries.length > 0) {
    push('op', opEntries.map(([id, value]) => `${encodeURIComponent(id)}:${value}`).join(','));
  }

  const scEntries = Object.entries(state.selectedScenarios)
    .filter(([id, value]) => defaults.defaultScenarios[id] === undefined || defaults.defaultScenarios[id] !== value)
    .sort(([a], [b]) => (a < b ? -1 : 1));
  if (scEntries.length > 0) {
    push('sc', scEntries.map(([id, value]) => `${encodeURIComponent(id)}:${encodeURIComponent(value)}`).join(','));
  }

  // 金額與房屋類型已併入 searchFilter：只寫 sf*。舊分享連結的 pf* 仍可解碼（見 decodeUrlSearch）。
  const sf = state.searchFilter;
  if (isCategoryFilterActive(sf)) push('sfCats', sf.categories.map((c) => encodeURIComponent(c)).join(','));
  if (sf.unitMin !== null) push('sfUnitMin', String(sf.unitMin));
  if (sf.unitMax !== null) push('sfUnitMax', String(sf.unitMax));
  if (sf.areaMin !== null) push('sfAreaMin', String(sf.areaMin));
  if (sf.areaMax !== null) push('sfAreaMax', String(sf.areaMax));
  if (sf.rooms.length > 0) push('sfRooms', sf.rooms.join(','));
  if (sf.totalMin !== null) push('sfTotalMin', String(sf.totalMin));
  if (sf.totalMax !== null) push('sfTotalMax', String(sf.totalMax));
  if (sf.minScore !== null) push('sfScore', String(sf.minScore));
  if (sf.post921Only) push('sf921', '1');
  if (sf.hasManagementOnly) push('sfMgmt', '1');
  if (sf.ageMin != null) push('sfAgeMin', String(sf.ageMin));
  if (sf.ageMax != null) push('sfAgeMax', String(sf.ageMax));
  if (sf.ageRangeCustom) push('sfAgeCustom', '1');
  if (sf.newSeismic) push('sfSeis', '1');
  if (sf.mrtMaxM !== null) push('sfMrt', String(sf.mrtMaxM));
  if (sf.busMaxM !== null) push('sfBus', String(sf.busMaxM));
  if (sf.facilities.length > 0) {
    push('sfFac', sf.facilities.join(','));
    if (sf.facilityDistanceM !== DEFAULT_FACILITY_DISTANCE_M) push('sfFacDist', String(sf.facilityDistanceM));
  }
  if (sf.excludeNimby) push('sfNimby', '1');
  if (sf.excludeHazard) push('sfHaz', '1');

  // 嫌惡顯示：只在與預設（只看計分項目）不同時編碼；hidden 為空（全部顯示）
  // 時編為空值 nimby=，解碼端視為明確的「全部顯示」，避免分享連結退回預設。
  const defaultNimbyHidden = createDefaultNimbyDisplayFilter().hidden;
  const nimbyHidden = state.nimbyDisplayFilter.hidden;
  const nimbyChanged = nimbyHidden.length !== defaultNimbyHidden.length
    || nimbyHidden.some((s) => !defaultNimbyHidden.includes(s));
  if (nimbyChanged) {
    push('nimby', nimbyHidden.map((s) => encodeURIComponent(s)).join(','));
  }

  if (state.includeTempleNimby) push('temple', '1');
  if (state.showNationalScore) push('national', '1');

  // 只有 v=1（無任何非預設狀態）時回傳空字串，網址保持裸路徑。
  if (parts.length === 1) return '';
  return parts.join('&');
}

/** 解析：未知版本或格式錯誤時回傳空物件（呼叫端以預設值處理）。 */
export function decodeUrlSearch(search: string): DecodedUrlState {
  const out: DecodedUrlState = {};
  if (!search) return out;
  const params = new URLSearchParams(search.startsWith('?') ? search.slice(1) : search);
  const version = params.get('v');
  if (version !== null && version !== String(URL_CODEC_VERSION)) return {};

  const city = params.get('city');
  if (city !== null && CITY_IDS.has(city)) out.cityId = city;

  if (params.has('cmpA') || params.has('cmpB')) {
    const places: ComparisonPlaces = { A: null, B: null };
    for (const slot of COMPARISON_SLOTS) {
      const raw = params.get(`cmp${slot}`);
      if (raw === null) continue;
      if (/^-?\d+(?:\.\d+)?,-?\d+(?:\.\d+)?$/.test(raw)) {
        const [lng, lat] = raw.split(',').map(Number);
        const place = { lng, lat };
        if (isWithinCityBounds(place, out.cityId ?? DEFAULT_CITY_ID) && !comparisonSlotFor(places, place)) {
          places[slot] = place;
          continue;
        }
      }
      out.invalidComparison = true;
    }
    out.comparisonPlaces = places;
  }

  const modeRaw = params.get('mode');
  if (modeRaw === 'novice' || modeRaw === 'expert') out.mode = modeRaw;

  const cameraRaw = params.get('c');
  if (cameraRaw !== null) {
    const [lngRaw, latRaw, zoomRaw] = cameraRaw.split(',');
    const lng = parseFiniteNumber(lngRaw ?? null, -180, 180);
    const lat = parseFiniteNumber(latRaw ?? null, -90, 90);
    const zoom = parseFiniteNumber(zoomRaw ?? null, 0, 22);
    if (lng !== null && lat !== null && zoom !== null) out.camera = { lng, lat, zoom };
  }

  const layersRaw = params.get('layers');
  if (layersRaw !== null) {
    const ids = layersRaw.split(',').map((s) => s.trim()).filter((s) => ID_PATTERN.test(s));
    if (ids.length > 0) out.enabledLayerIds = [...new Set(ids)];
  }

  const fillRaw = params.get('fill');
  if (fillRaw === '1') out.showPriceFill = true;
  else if (fillRaw === '0') out.showPriceFill = false;

  const pmRaw = params.get('pm');
  if (pmRaw === 'unit' || pmRaw === 'total') out.priceDisplayMode = pmRaw;

  const opRaw = params.get('op');
  if (opRaw !== null) {
    const entries: Record<string, number> = {};
    for (const pair of opRaw.split(',')) {
      const [id, valueRaw] = pair.split(':');
      if (!id || valueRaw === undefined || !ID_PATTERN.test(id)) continue;
      const value = parseFiniteNumber(valueRaw, 0, 1);
      if (value !== null) entries[id] = value;
    }
    if (Object.keys(entries).length > 0) out.opacities = entries;
  }

  const scRaw = params.get('sc');
  if (scRaw !== null) {
    const entries: Record<string, string> = {};
    for (const pair of scRaw.split(',')) {
      const [id, scenario] = pair.split(':');
      if (!id || !scenario || !ID_PATTERN.test(id) || !ID_PATTERN.test(scenario)) continue;
      entries[id] = scenario;
    }
    if (Object.keys(entries).length > 0) out.selectedScenarios = entries;
  }

  const parseCategories = (raw: string | null): BuildingCategory[] => {
    if (raw === null) return [...ALL_BUILDING_CATEGORIES];
    const list = raw.split(',').map((s) => s.trim()).filter((c): c is BuildingCategory => CATEGORY_SET.has(c));
    return list.length > 0 ? [...new Set(list)] : [...ALL_BUILDING_CATEGORIES];
  };

  const parseFacilities = (raw: string | null) => {
    if (raw === null) return [];
    const wanted = new Set(raw.split(',').map((s) => s.trim()));
    return EMBEDDED_FACILITY_IDS.filter((id) => wanted.has(id));
  };

  // 舊分享連結的獨立金額篩選（pf*）：非法整組丟棄；合法者之後併入同一份 searchFilter。
  let legacyPrice: PriceFilterState | null = null;
  const hasPf = params.has('pfBasis') || params.has('pfMin') || params.has('pfMax') || params.has('pfCats');
  if (hasPf) {
    const basisRaw = params.get('pfBasis');
    const basis: PriceFilterBasis = basisRaw === 'unit' ? 'unit' : 'total';
    const { values: pfNums, invalid: pfInvalid } = parseGroupNumbers(params, ['pfMin', 'pfMax'], 0, 100000);
    if ((basisRaw !== null && basisRaw !== 'total' && basisRaw !== 'unit') || pfInvalid) {
      // basis 非法或數字非法：整組 pf 丟棄。
    } else if (validatePriceRange(pfNums.pfMin, pfNums.pfMax) === null) {
      legacyPrice = {
        basis,
        minPrice: pfNums.pfMin,
        maxPrice: pfNums.pfMax,
        categories: parseCategories(params.get('pfCats')),
      };
    }
  }

  let searchFilter: BuildingSearchFilterState | null = null;
  const hasSf = params.has('sfUnitMin') || params.has('sfUnitMax') || params.has('sfTotalMin')
    || params.has('sfTotalMax') || params.has('sfScore') || params.has('sf921') || params.has('sfMgmt')
    || params.has('sfAreaMin') || params.has('sfAreaMax') || params.has('sfRooms')
    || params.has('sfAgeMin') || params.has('sfAgeMax') || params.has('sfSeis')
    || params.has('sfMrt') || params.has('sfBus') || params.has('sfFac') || params.has('sfFacDist')
    || params.has('sfNimby') || params.has('sfHaz');
  if (hasSf) {
    const { values: sfNums, invalid: sfInvalid } = parseGroupNumbers(
      params,
      ['sfUnitMin', 'sfUnitMax', 'sfTotalMin', 'sfTotalMax', 'sfAreaMin', 'sfAreaMax'],
      0,
      100000,
    );
    const { values: sfScore, invalid: sfScoreInvalid } = parseGroupNumbers(params, ['sfScore'], 0, 100);
    // 距離參數需大於 0（0 公尺沒有意義）；上限 100 公里已足夠涵蓋任何合理輸入。
    const { values: sfDist, invalid: sfDistInvalid } = parseGroupNumbers(params, ['sfMrt', 'sfBus', 'sfFacDist'], 0, 100000);
    const distanceZero = ['sfMrt', 'sfBus', 'sfFacDist'].some((key) => sfDist[key] === 0);
    if (sfInvalid || sfScoreInvalid || sfDistInvalid || distanceZero) {
      // 數字非法：整組 sf 丟棄。
    } else {
      const filter: BuildingSearchFilterState = {
        unitMin: sfNums.sfUnitMin,
        unitMax: sfNums.sfUnitMax,
        areaMin: sfNums.sfAreaMin,
        areaMax: sfNums.sfAreaMax,
        rooms: normalizeRooms((params.get('sfRooms') ?? '').split(',').map(Number)),
        totalMin: sfNums.sfTotalMin,
        totalMax: sfNums.sfTotalMax,
        minScore: sfScore.sfScore,
        ...readAgeSelection({
          ageMin: parseFiniteNumber(params.get('sfAgeMin'), 0, MAX_AGE_BOUND),
          ageMax: parseFiniteNumber(params.get('sfAgeMax'), 0, MAX_AGE_BOUND),
          ageRangeCustom: params.get('sfAgeCustom') === '1',
        }),
        post921Only: params.get('sf921') === '1',
        newSeismic: params.get('sfSeis') === '1',
        hasManagementOnly: params.get('sfMgmt') === '1',
        categories: [...ALL_BUILDING_CATEGORIES],
        mrtMaxM: sfDist.sfMrt,
        busMaxM: sfDist.sfBus,
        facilities: parseFacilities(params.get('sfFac')),
        facilityDistanceM: sfDist.sfFacDist ?? DEFAULT_FACILITY_DISTANCE_M,
        excludeNimby: params.get('sfNimby') === '1',
        excludeHazard: params.get('sfHaz') === '1',
      };
      if (validateSearchFilter(filter) === null) searchFilter = filter;
    }
  }

  if (legacyPrice) searchFilter = mergeLegacyPriceFilter(searchFilter ?? createDefaultSearchFilter(), legacyPrice);
  // 新參數 sfCats 優先於舊的 pfCats。
  if (params.has('sfCats')) searchFilter = { ...(searchFilter ?? createDefaultSearchFilter()), categories: parseCategories(params.get('sfCats')) };
  if (searchFilter) out.searchFilter = searchFilter;

  const nimbyRaw = params.get('nimby');
  if (nimbyRaw !== null) {
    // 空值 nimby= 為明確的「全部顯示」（hidden 為空）；其餘依隱藏清單解析。
    if (nimbyRaw === '') {
      out.nimbyDisplayFilter = { hidden: [] };
    } else {
      const hidden = nimbyRaw.split(',').map((s) => s.trim()).filter((s) => NIMBY_SET.has(s));
      if (hidden.length > 0) out.nimbyDisplayFilter = { hidden: [...new Set(hidden)] };
    }
  }

  const templeRaw = params.get('temple');
  if (templeRaw === '1') out.includeTempleNimby = true;
  else if (templeRaw === '0') out.includeTempleNimby = false;

  const nationalRaw = params.get('national');
  if (nationalRaw === '1') out.showNationalScore = true;
  else if (nationalRaw === '0') out.showNationalScore = false;

  return out;
}

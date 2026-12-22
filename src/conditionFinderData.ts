/**
 * 條件找房跨市資料載入（fetch 層）：
 * 各市 manifest → 逐棟 index → 全部分檔（並行、上限 4 路）→ 投影為輕量紀錄；
 * POI 圖層（學校／市場／藥局／超商）按需載入並建成格網索引。
 *
 * 傳輸成本（2026-12-10 以公開包實測，未壓縮位元組）：
 * 臺北 21.1MB、新北 43.8MB、桃園 26.2MB、臺中 18.9MB、臺南 13.4MB、
 * 高雄 23.6MB、新竹市 3.9MB、新竹縣 5.2MB、基隆無逐棟資料；
 * 8 市合計約 156MB（gzip 傳輸約 1/4）。全台預設搜尋是一次明確的使用者操作，
 * 以逐市串流＋進度＋取消＋工作階段快取緩解；記憶體內比對＋排序 48,893 棟
 * 實測僅約 8ms（見 condition-finder.test.ts），瓶頸在傳輸與 JSON.parse。
 *
 * 本模組不碰單城 PricePointsStore（切換城市會清空它）；搜尋資料走自己的
 * 工作階段快取（cityId＋releaseId＋寺廟偏好為鍵），第二次搜尋不再重抓。
 */
import { getCityConfig } from './cityConfig';
import type { LngLat } from './focusMode';
import type {
  BuildingPointsDistrictGeoJson,
  BuildingPointsIndex,
} from './buildingPointsTypes';
import type { LayerManifest } from './layerTypes';
import { getBuildingAgeYears, readAgeSelection } from './buildingAgeFilter';
import {
  FINDER_FACILITY_LIST,
  PoiGridIndex,
  buildFinderReason,
  buildSale591Url,
  formatFinderCoordinates,
  isSale591DistrictLevel,
  matchedFinderFacilities,
  projectFinderBuilding,
  searchWithRelaxation,
} from './conditionFinder';
import type {
  FinderBuilding,
  FinderCriteria,
  FinderFacilityId,
  FinderPoiIndexes,
  FinderResultItem as FinderResultItemType,
} from './conditionFinder';

export type { FinderResultItemType as FinderResultItem };

export type FinderCityLoadStatus = 'ok' | 'no-data' | 'error';

export type FinderLoadProgress = {
  loadedCities: number;
  totalCities: number;
  loadedDistricts: number;
  totalDistricts: number;
  loadedBuildings: number;
  /** 已載入的原始分檔位元組（未壓縮 JSON 大小，供進度顯示）。 */
  loadedBytes: number;
  currentCityName: string | null;
  doneCityIds: string[];
  skippedCityNames: string[];
};

export type FinderSearchOutcome = {
  results: FinderResultItemType[];
  /** 放寬階段（0＝未放寬；-1＝全部放寬後仍零結果）。 */
  stage: number;
  relaxedDescription: string;
  /** 參與比對的建物總數。 */
  searchedBuildings: number;
  /** 符合其餘條件，因完工年月或屋齡不明而未列入的建物數。 */
  excludedUnknownAgeCount: number;
  /** 搜尋到的城市數（不含跳過的基隆／無資料城市）。 */
  searchedCities: number;
  /** 基隆被勾選時提示無逐棟資料未納入；未勾選為 null。 */
  keelungNotice: string | null;
  /** POI 圖層載入失敗的設施標籤（該條件以無結果計，見開發紀錄）。 */
  poiWarnings: string[];
  /** 逐棟資料沒載齊（整市或部分行政區）的提示。 */
  incompleteWarnings: string[];
};

const DISTRICT_FETCH_CONCURRENCY = 4;

/** 工作階段快取：manifest（每市一份）。 */
const manifestCache = new Map<string, Promise<LayerManifest | null>>();

/** 工作階段快取：已投影的建物（鍵：cityId:releaseId:temple|default）。 */
const cityBuildingsCache = new Map<string, Promise<FinderBuilding[]>>();

/** 工作階段快取：POI 原始點位（鍵：cityId:layerId，含 subcategory）。 */
const poiPointsCache = new Map<
  string,
  Promise<{ points: LngLat[]; subcategories: (string | null)[] } | null>
>();

function layersUrlForCity(cityId: string): string {
  return cityId === 'taipei' ? '/api/layers' : `/api/layers?city=${encodeURIComponent(cityId)}`;
}

function resolveUrl(dataUrl: string): string {
  if (typeof window === 'undefined') return dataUrl;
  try {
    return new URL(dataUrl, window.location.origin).href;
  } catch {
    return dataUrl;
  }
}

async function fetchJson(url: string, signal: AbortSignal): Promise<unknown> {
  const res = await fetch(url, { signal });
  if (!res.ok) throw new Error(`HTTP ${res.status}`);
  return (await res.json()) as unknown;
}

/** 取回某市 manifest（附 promise 快取；失敗回傳 null，由呼叫端降級處理）。 */
export function fetchFinderManifest(cityId: string, signal: AbortSignal): Promise<LayerManifest | null> {
  const cached = manifestCache.get(cityId);
  if (cached) return cached;
  const pending = (async (): Promise<LayerManifest | null> => {
    try {
      const manifest = (await fetchJson(layersUrlForCity(cityId), signal)) as Partial<LayerManifest>;
      if (!manifest || !Array.isArray(manifest.layers)) return null;
      return manifest as LayerManifest;
    } catch (error) {
      if (error instanceof DOMException && error.name === 'AbortError') throw error;
      return null;
    }
  })();
  manifestCache.set(cityId, pending);
  // 失敗（null 或中斷）不留快取，下次才會重新請求。
  pending.then(
    (value) => value ?? manifestCache.delete(cityId),
    () => manifestCache.delete(cityId),
  );
  return pending;
}

function pricePointsIndexUrl(manifest: LayerManifest | null): string | null {
  const layer = manifest?.layers.find(
    (l) => l.id === 'price-points' && (l.status === 'available' || l.status === 'degraded') && typeof l.dataUrl === 'string',
  );
  return layer?.dataUrl ?? null;
}

function poiLayerUrl(manifest: LayerManifest | null, layerId: string): string | null {
  const layer = manifest?.layers.find(
    (l) => l.id === layerId && (l.status === 'available' || l.status === 'degraded') && typeof l.dataUrl === 'string',
  );
  return layer?.dataUrl ?? null;
}

/** 並行 worker pool（上限 concurrency 路；signal 中斷時拋出 AbortError）。 */
async function runPool<T>(
  items: readonly T[],
  concurrency: number,
  worker: (item: T) => Promise<void>,
  signal: AbortSignal,
): Promise<void> {
  let next = 0;
  const runners = Array.from({ length: Math.min(concurrency, items.length) }, async () => {
    while (next < items.length) {
      signal.throwIfAborted();
      const item = items[next];
      next += 1;
      await worker(item);
    }
  });
  await Promise.all(runners);
}

/**
 * 載入單一城市全部逐棟分檔並投影為輕量紀錄。
 * 回傳 { status, buildings, failedDistricts }：無逐棟圖層（基隆）為 'no-data'；
 * manifest／index／全部分檔失敗為 'error'；部分分檔失敗仍為 'ok'，列在 failedDistricts 且不快取。
 */
export async function loadFinderCityBuildings(
  cityId: string,
  includeTempleNimby: boolean,
  signal: AbortSignal,
  onDistrict?: (loadedDistricts: number, totalDistricts: number, loadedBuildings: number, loadedBytes: number) => void,
): Promise<{ status: FinderCityLoadStatus; buildings: FinderBuilding[]; failedDistricts: string[] }> {
  const city = getCityConfig(cityId);
  const cacheKey = `${cityId}:${city.releaseId}:${includeTempleNimby ? 'temple' : 'default'}:dual-score-v2`;
  const cached = cityBuildingsCache.get(cacheKey);
  if (cached) {
    const buildings = await cached;
    return { status: 'ok', buildings, failedDistricts: [] };
  }

  const failedDistricts: string[] = [];
  const pending = (async (): Promise<{ foundIndex: boolean; buildings: FinderBuilding[] }> => {
    const manifest = await fetchFinderManifest(cityId, signal);
    if (!manifest) throw new Error('manifest unavailable');
    const indexUrl = pricePointsIndexUrl(manifest);
    if (!indexUrl) return { foundIndex: false, buildings: [] };
    const index = (await fetchJson(resolveUrl(indexUrl), signal)) as BuildingPointsIndex;
    if (!index || !Array.isArray(index.districts)) return { foundIndex: false, buildings: [] };
    const buildings: FinderBuilding[] = [];
    let loadedDistricts = 0;
    let loadedBytes = 0;
    await runPool(
      index.districts,
      DISTRICT_FETCH_CONCURRENCY,
      async (district) => {
        let fc: BuildingPointsDistrictGeoJson;
        try {
          const res = await fetch(resolveUrl(district.dataUrl), { signal });
          if (!res.ok) throw new Error(`HTTP ${res.status}`);
          const text = await res.text();
          loadedBytes += new TextEncoder().encode(text).byteLength;
          fc = JSON.parse(text) as BuildingPointsDistrictGeoJson;
        } catch (error) {
          if (error instanceof DOMException && error.name === 'AbortError') throw error;
          failedDistricts.push(district.district);
          return;
        }
        for (const f of fc.features) {
          const price = f.properties.latest ?? f.properties.latestAny;
          const transaction = price && f.properties.transactions?.find((tx) =>
            tx.date === price.date && tx.totalPriceWan === price.totalPriceWan && tx.unitPriceWan === price.unitPriceWan,
          );
          buildings.push(
            projectFinderBuilding(
              {
                id: f.properties.id,
                cityId,
                cityName: city.name,
                district: f.properties.district,
                districtSlug: district.slug,
                lng: f.geometry.coordinates[0],
                lat: f.geometry.coordinates[1],
                address: f.properties.address,
                builtYearMonth: f.properties.builtYearMonth,
                ageYears: getBuildingAgeYears(f.properties),
                latest: f.properties.latest,
                latestAny: f.properties.latestAny ?? null,
                areaPing: transaction?.areaPing ?? null,
                rooms: transaction?.layout?.rooms ?? null,
                buildingCategory: f.properties.buildingCategory,
                hasManagementOrg: f.properties.hasManagementOrg,
                livability: f.properties.livability,
              },
              includeTempleNimby,
            ),
          );
        }
        loadedDistricts += 1;
        onDistrict?.(loadedDistricts, index.districts.length, buildings.length, loadedBytes);
      },
      signal,
    );
    return { foundIndex: true, buildings };
  })();

  const buildingPromise = pending.then((r) => r.buildings);
  cityBuildingsCache.set(cacheKey, buildingPromise);
  buildingPromise.catch(() => {}); // 失敗由下面的 await pending 處理
  try {
    const { foundIndex, buildings } = await pending;
    if (!foundIndex) {
      cityBuildingsCache.delete(cacheKey);
      return { status: 'no-data', buildings: [], failedDistricts };
    }
    if (buildings.length === 0) {
      cityBuildingsCache.delete(cacheKey);
      return { status: 'error', buildings: [], failedDistricts };
    }
    if (failedDistricts.length > 0) cityBuildingsCache.delete(cacheKey);
    return { status: 'ok', buildings, failedDistricts };
  } catch (error) {
    cityBuildingsCache.delete(cacheKey);
    if (error instanceof DOMException && error.name === 'AbortError') throw error;
    return { status: 'error', buildings: [], failedDistricts };
  }
}

/** 載入某市某 POI 圖層的原始點位（含 subcategory；失敗回傳 null）。 */
function fetchFinderPoiPoints(
  cityId: string,
  layerId: string,
  signal: AbortSignal,
): Promise<{ points: LngLat[]; subcategories: (string | null)[] } | null> {
  const cacheKey = `${cityId}:${layerId}`;
  const cached = poiPointsCache.get(cacheKey);
  if (cached) return cached;
  const pending = (async () => {
    try {
      const manifest = await fetchFinderManifest(cityId, signal);
      const dataUrl = poiLayerUrl(manifest, layerId);
      if (!dataUrl) return null;
      const data = await fetchJson(resolveUrl(dataUrl), signal);
      const features = (data as { features?: unknown }).features;
      if (!Array.isArray(features)) return null;
      const points: LngLat[] = [];
      const subcategories: (string | null)[] = [];
      for (const feature of features) {
        const f = feature as {
          geometry?: { type?: string; coordinates?: unknown };
          properties?: { subcategory?: unknown };
        };
        if (!f.geometry || f.geometry.type !== 'Point' || !Array.isArray(f.geometry.coordinates)) continue;
        const [lng, lat] = f.geometry.coordinates as [unknown, unknown];
        if (typeof lng !== 'number' || typeof lat !== 'number' || !Number.isFinite(lng) || !Number.isFinite(lat)) continue;
        points.push([lng, lat]);
        subcategories.push(typeof f.properties?.subcategory === 'string' ? f.properties.subcategory : null);
      }
      return { points, subcategories };
    } catch (error) {
      if (error instanceof DOMException && error.name === 'AbortError') throw error;
      return null;
    }
  })();
  poiPointsCache.set(cacheKey, pending);
  pending.then(
    (value) => value ?? poiPointsCache.delete(cacheKey),
    () => poiPointsCache.delete(cacheKey),
  );
  return pending;
}

/** 為指定設施建格網索引（同圖層多設施共用一次抓取，再依 subcategory 過濾）。 */
export async function loadFinderPoiIndex(
  cityId: string,
  facilityId: FinderFacilityId,
  signal: AbortSignal,
): Promise<PoiGridIndex | null> {
  const meta = FINDER_FACILITY_LIST.find((f) => f.id === facilityId);
  if (!meta || meta.source !== 'poi' || !meta.poiLayerId) return null;
  const loaded = await fetchFinderPoiPoints(cityId, meta.poiLayerId, signal);
  if (!loaded) return null;
  const points = meta.poiSubcategory
    ? loaded.points.filter((_, i) => loaded.subcategories[i] === meta.poiSubcategory)
    : loaded.points;
  return new PoiGridIndex(points);
}

/** 測試用：清空工作階段快取。 */
export function clearFinderCaches(): void {
  manifestCache.clear();
  cityBuildingsCache.clear();
  poiPointsCache.clear();
}

export type FinderSearchCallbacks = {
  /** 每完成一個城市呼叫一次（附當下部分 Top 10，僅第 0 階段）。 */
  onProgress: (progress: FinderLoadProgress, partialResults: FinderResultItemType[]) => void;
};

/**
 * 執行一次條件找房搜尋（Orchestration）：
 * 1. POI 索引先載（小檔，與分檔並行前置）。
 * 2. 各市分檔逐市串流載入；每完成一市，以第 0 階段重算部分 Top 10 回報。
 * 3. 全部完成後走放寬階梯，取第一個有結果的階段。
 * 基隆無逐棟資料：勾選時跳過並回傳提示，不假裝有結果。
 */
export async function runFinderSearch(
  criteria: FinderCriteria,
  callbacks: FinderSearchCallbacks,
  signal: AbortSignal,
): Promise<FinderSearchOutcome> {
  const selectedCities = criteria.cities.filter((id) => id !== 'keelung');
  const keelungNotice = criteria.cities.includes('keelung')
    ? '基隆市目前無逐棟成交資料，本次搜尋未納入基隆市。'
    : null;

  const poiFacilities = criteria.facilities.filter(
    (f) => FINDER_FACILITY_LIST.find((m) => m.id === f)?.source === 'poi',
  );
  const poiIndexes: FinderPoiIndexes = new Map();
  const poiWarnings: string[] = [];
  await Promise.all(
    selectedCities.map(async (cityId) => {
      const perCity = new Map<FinderFacilityId, PoiGridIndex>();
      await Promise.all(
        poiFacilities.map(async (facilityId) => {
          signal.throwIfAborted();
          const index = await loadFinderPoiIndex(cityId, facilityId, signal);
          if (index) perCity.set(facilityId, index);
        }),
      );
      if (perCity.size > 0) poiIndexes.set(cityId, perCity);
    }),
  );
  for (const facilityId of poiFacilities) {
    const loadedSomewhere = selectedCities.some((cityId) => poiIndexes.get(cityId)?.has(facilityId));
    if (!loadedSomewhere) {
      const label = FINDER_FACILITY_LIST.find((m) => m.id === facilityId)?.label ?? facilityId;
      poiWarnings.push(`${label}圖層載入失敗，該條件改以無結果計`);
    }
  }

  const allBuildings: FinderBuilding[] = [];
  const incompleteWarnings: string[] = [];
  const progress: FinderLoadProgress = {
    loadedCities: 0,
    totalCities: selectedCities.length,
    loadedDistricts: 0,
    totalDistricts: 0,
    loadedBuildings: 0,
    loadedBytes: 0,
    currentCityName: null,
    doneCityIds: [],
    skippedCityNames: [],
  };

  // 分檔進度彙整（各市回報為該市累計值，轉為全市合計）。
  const districtTotals = new Map<string, number>();
  const districtLoaded = new Map<string, number>();
  const bytesLoaded = new Map<string, number>();
  let lastPartialResults: FinderResultItemType[] = [];
  const recomputeProgress = (): void => {
    progress.loadedDistricts = [...districtLoaded.values()].reduce((a, b) => a + b, 0);
    progress.totalDistricts = [...districtTotals.values()].reduce((a, b) => a + b, 0);
    progress.loadedBytes = [...bytesLoaded.values()].reduce((a, b) => a + b, 0);
  };

  for (const cityId of selectedCities) {
    signal.throwIfAborted();
    const city = getCityConfig(cityId);
    progress.currentCityName = city.name;
    const { status, buildings, failedDistricts } = await loadFinderCityBuildings(
      cityId,
      criteria.includeTempleNimby,
      signal,
      (loadedDistricts, totalDistricts, _loadedBuildings, loadedBytes) => {
        districtTotals.set(cityId, totalDistricts);
        districtLoaded.set(cityId, loadedDistricts);
        bytesLoaded.set(cityId, loadedBytes);
        recomputeProgress();
        callbacks.onProgress({ ...progress }, lastPartialResults);
      },
    );
    if (status === 'ok') {
      allBuildings.push(...buildings);
      progress.loadedCities += 1;
      progress.loadedBuildings = allBuildings.length;
      progress.doneCityIds.push(cityId);
      if (failedDistricts.length > 0) {
        incompleteWarnings.push(`${city.name}${failedDistricts.join('、')}資料載入失敗，結果不完整，請再搜尋一次。`);
      }
    } else {
      if (status === 'error') incompleteWarnings.push(`${city.name}資料載入失敗，本次搜尋未納入，請再搜尋一次。`);
      progress.skippedCityNames.push(city.name);
    }
    progress.currentCityName = null;
    const partial = searchWithRelaxation(allBuildings, criteria, poiIndexes, 10);
    lastPartialResults = partial.results.map((building, i) =>
      toResultItem(building, i, partial.criteria, poiIndexes),
    );
    callbacks.onProgress({ ...progress }, lastPartialResults);
  }

  const final = searchWithRelaxation(allBuildings, criteria, poiIndexes, 10);
  return {
    results: final.results.map((building, i) => toResultItem(building, i, final.criteria, poiIndexes)),
    stage: final.stage,
    relaxedDescription: final.relaxedDescription,
    searchedBuildings: allBuildings.length,
    excludedUnknownAgeCount: final.excludedUnknownAgeCount,
    searchedCities: progress.loadedCities,
    keelungNotice,
    poiWarnings,
    incompleteWarnings,
  };
}

function toResultItem(
  building: FinderBuilding,
  index: number,
  stageCriteria: FinderCriteria,
  poiIndexes: FinderPoiIndexes,
): FinderResultItemType {
  const matchedFacilities = matchedFinderFacilities(building, stageCriteria, poiIndexes);
  return {
    building,
    rank: index + 1,
    reason: buildFinderReason(building, stageCriteria, matchedFacilities),
    matchedFacilities,
    sale591Url: buildSale591Url(building.cityId, building.district),
    sale591DistrictLevel: isSale591DistrictLevel(building.cityId, building.district),
    coordinates: formatFinderCoordinates(building.lng, building.lat),
  };
}

/**
 * 條件找房結果持久化（2026-12-10 跨縣市點擊空白 bug 後補）：
 * 切城市後結果本來就留在元件狀態，但重新整理會消失（Barry 實測回報的次要症狀）；
 * 改存 localStorage，重新整理後恢復條件＋結果＋放寬說明。形狀不符（舊版／損毀）
 * 一律視為無存檔，不拋錯。
 */
// v2（2026-12-11 雙分數）：舊存檔分數為全國口徑且可能殘留過期警告，換版號直接作廢。
export const FINDER_STATE_STORAGE_KEY = 'taiwan-house-check.finder-state.v2';

export type FinderPersistedState = {
  criteria: FinderCriteria;
  outcome: FinderSearchOutcome;
};

function isStringArray(value: unknown): value is string[] {
  return Array.isArray(value) && value.every((v) => typeof v === 'string');
}

function isNumberOrNull(value: unknown): value is number | null {
  return value === null || (typeof value === 'number' && Number.isFinite(value));
}

function isFinderBuilding(value: unknown): value is FinderBuilding {
  if (typeof value !== 'object' || value === null) return false;
  const b = value as Record<string, unknown>;
  return (
    typeof b.id === 'string' &&
    typeof b.cityId === 'string' &&
    typeof b.cityName === 'string' &&
    typeof b.district === 'string' &&
    typeof b.districtSlug === 'string' &&
    typeof b.address === 'string' &&
    typeof b.lng === 'number' &&
    typeof b.lat === 'number' &&
    isNumberOrNull(b.unitPrice) &&
    isNumberOrNull(b.totalPrice) &&
    (b.areaPing === undefined || isNumberOrNull(b.areaPing)) &&
    (b.rooms === undefined || isNumberOrNull(b.rooms)) &&
    typeof b.priceIsSpecial === 'boolean' &&
    isNumberOrNull(b.score) &&
    (b.scoreLocal === undefined || isNumberOrNull(b.scoreLocal)) &&
    (b.scoreNational === undefined || isNumberOrNull(b.scoreNational)) &&
    isNumberOrNull(b.transitPoints) &&
    isNumberOrNull(b.mrtDistanceM) &&
    (b.mrtNearestName === null || typeof b.mrtNearestName === 'string') &&
    isNumberOrNull(b.busDistanceM) &&
    (b.busNearestName === null || typeof b.busNearestName === 'string') &&
    isNumberOrNull(b.parkDistanceM) &&
    isNumberOrNull(b.hospitalDistanceM) &&
    isNumberOrNull(b.clinicDistanceM) &&
    isNumberOrNull(b.storeDistanceM) &&
    typeof b.nimbyDeduction === 'number' &&
    typeof b.hasLivability === 'boolean'
  );
}

function isFinderResultItem(value: unknown): value is FinderResultItemType {
  if (typeof value !== 'object' || value === null) return false;
  const r = value as Record<string, unknown>;
  return (
    isFinderBuilding(r.building) &&
    typeof r.rank === 'number' &&
    typeof r.reason === 'string' &&
    isStringArray(r.matchedFacilities) &&
    typeof r.sale591Url === 'string' &&
    typeof r.sale591DistrictLevel === 'boolean' &&
    typeof r.coordinates === 'string'
  );
}

function isFinderCriteria(value: unknown): value is Omit<FinderCriteria, 'ageMin' | 'ageMax' | 'post921' | 'newSeismic' | 'ageRangeCustom'>
  & { ageMin?: unknown; ageMax?: unknown; post921?: unknown; newSeismic?: unknown; ageRangeCustom?: unknown } {
  if (typeof value !== 'object' || value === null) return false;
  const c = value as Record<string, unknown>;
  return (
    isStringArray(c.cities) &&
    c.cities.length > 0 &&
    isNumberOrNull(c.unitPriceMax) &&
    isNumberOrNull(c.totalPriceMax) &&
    (c.areaMin === undefined || isNumberOrNull(c.areaMin)) &&
    (c.areaMax === undefined || isNumberOrNull(c.areaMax)) &&
    (c.rooms === undefined || (Array.isArray(c.rooms) && c.rooms.every((n) => typeof n === 'number'))) &&
    isNumberOrNull(c.mrtMaxM) &&
    isNumberOrNull(c.busMaxM) &&
    typeof c.facilityDistanceM === 'number' &&
    isStringArray(c.facilities) &&
    typeof c.excludeNimby === 'boolean' &&
    typeof c.includeTempleNimby === 'boolean'
  );
}

function isFinderSearchOutcome(value: unknown): value is Omit<FinderSearchOutcome, 'excludedUnknownAgeCount' | 'incompleteWarnings'>
  & { excludedUnknownAgeCount?: number; incompleteWarnings?: unknown } {
  if (typeof value !== 'object' || value === null) return false;
  const o = value as Record<string, unknown>;
  return (
    Array.isArray(o.results) &&
    (o.results.length > 0 || o.stage === -1) &&
    o.results.every((r) => isFinderResultItem(r)) &&
    typeof o.stage === 'number' &&
    typeof o.relaxedDescription === 'string' &&
    typeof o.searchedBuildings === 'number' &&
    (o.excludedUnknownAgeCount === undefined || (typeof o.excludedUnknownAgeCount === 'number'
      && Number.isSafeInteger(o.excludedUnknownAgeCount) && o.excludedUnknownAgeCount >= 0)) &&
    typeof o.searchedCities === 'number' &&
    (o.keelungNotice === null || typeof o.keelungNotice === 'string') &&
    isStringArray(o.poiWarnings)
  );
}

export function readSavedFinderState(): FinderPersistedState | null {
  try {
    const raw = window.localStorage.getItem(FINDER_STATE_STORAGE_KEY);
    if (!raw) return null;
    const parsed: unknown = JSON.parse(raw);
    if (typeof parsed !== 'object' || parsed === null) return null;
    const { criteria, outcome } = parsed as Record<string, unknown>;
    if (!isFinderCriteria(criteria) || !isFinderSearchOutcome(outcome)) return null;
    const { ageRangeCustom, ...ageRange } = readAgeSelection(criteria);
    return {
      criteria: {
        ...criteria,
        ...ageRange,
        ageRangeCustom,
        post921: criteria.post921 === true,
        newSeismic: criteria.newSeismic === true,
      },
      outcome: {
        ...outcome,
        excludedUnknownAgeCount: outcome.excludedUnknownAgeCount ?? 0,
        incompleteWarnings: isStringArray(outcome.incompleteWarnings) ? outcome.incompleteWarnings : [],
      },
    };
  } catch {
    return null;
  }
}

export function saveFinderState(state: FinderPersistedState): void {
  try {
    window.localStorage.setItem(FINDER_STATE_STORAGE_KEY, JSON.stringify(state));
  } catch {
    // 儲存空間滿或隱私模式寫入失敗時靜默放棄（結果仍在元件狀態）。
  }
}

export function clearSavedFinderState(): void {
  try {
    window.localStorage.removeItem(FINDER_STATE_STORAGE_KEY);
  } catch {
    // 同上。
  }
}

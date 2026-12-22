/**
 * 條件找房搜尋引擎（純函式，不相依地圖、DOM 或 fetch，可獨立測試）。
 *
 * 核心理念（Barry 2026-12-10 grill-me 十三題拍板）：
 * 輸出是「地點／經緯度座標」，不是房源。建物只是定位用的錨點，
 * 使用者拿著座標去 591 找房源；本站不會有代售房源。
 *
 * 資料來源（皆為既有逐棟量測，不改評分公式）：
 * - 預算：建物最近一筆成交（latest，缺時取 latestAny 特殊交易並標 ※）。
 * - 交通：逐棟量測的捷運出入口／公車站距離（bus-primary 城市以公車為主、捷運距離為 null）。
 * - 設施：公園／醫院／診所取逐棟量測的最近距離；學校／市場／藥局／超商
 *   無逐棟量測，改以各市 POI GeoJSON 現算最近距離（見 conditionFinderData 的格網索引）。
 * - 嫌惡排除：計分嫌惡扣分 > 0 即視為 500m 內有計分嫌惡設施（與公式同口徑）。
 * - 排序：單市搜尋以縣市分數、跨市搜尋以全國分數高到低（2026-12-11 雙分數拍板，
 *   跟隨寺廟計分偏好版本；基隆／舊資料包 fallback 全國分數）。
 */

import { matchesRooms } from './searchFilter';
import {
  computeScoreTotalFromMeasurements,
  formatHazardSummary,
} from './livabilityScore';
import { livabilityFactsFromMeasurements, matchesLivabilityConditions } from './livabilityConditions';
import { isCategoryFilterActive } from './priceFilter';
import type { BuildingCategory } from './buildingPointsTypes';
import {
  NATIONAL_SCORE_THRESHOLDS,
  SCORE_THRESHOLD_VERSION,
  getCityScoreThresholds,
} from './scoreThresholds';
import type { LivabilityMeasurements } from './livabilityScore';
import { haversineMeters } from './focusMode';
import type { LngLat } from './focusMode';
import { DEFAULT_AGE_RANGE, matchBuildingAge, validateAgeRange } from './buildingAgeFilter';
import type { AgeSelection, BuildingAgeCriteria } from './buildingAgeFilter';

/** 條件找房可勾選的附近設施（逐項勾，勾了表示該設施須在設施距離內）。 */
export type FinderFacilityId =
  | 'school'
  | 'park'
  | 'market'
  | 'hospital'
  | 'clinic'
  | 'pharmacy'
  | 'store';

export const FINDER_FACILITY_LIST: readonly {
  id: FinderFacilityId;
  label: string;
  /** 距離來源：'embedded' 取逐棟量測；'poi' 取各市 POI GeoJSON 現算。 */
  source: 'embedded' | 'poi';
  /** POI 來源的圖層 id（source 為 'poi' 時）。 */
  poiLayerId?: string;
  /** POI GeoJSON 內 subcategory 須等於此值才算該設施（未指定則全取）。 */
  poiSubcategory?: string;
}[] = [
  { id: 'school', label: '學校', source: 'poi', poiLayerId: 'poi-schools', poiSubcategory: '學校' },
  { id: 'park', label: '公園', source: 'embedded' },
  { id: 'market', label: '市場', source: 'poi', poiLayerId: 'poi-stores', poiSubcategory: '傳統市場' },
  { id: 'hospital', label: '醫院', source: 'embedded' },
  { id: 'clinic', label: '診所', source: 'embedded' },
  { id: 'pharmacy', label: '藥局', source: 'poi', poiLayerId: 'poi-pharmacy' },
  { id: 'store', label: '超商', source: 'poi', poiLayerId: 'poi-stores', poiSubcategory: '便利商店' },
] as const;

export const FINDER_FACILITY_MAP: Readonly<Record<FinderFacilityId, (typeof FINDER_FACILITY_LIST)[number]>> =
  Object.fromEntries(FINDER_FACILITY_LIST.map((f) => [f.id, f])) as Readonly<
    Record<FinderFacilityId, (typeof FINDER_FACILITY_LIST)[number]>
  >;

/** 條件找房表單條件（空值＝不限）。 */
export type FinderCriteria = BuildingAgeCriteria & AgeSelection & {
  /** 勾選搜尋的縣市 id（cityConfig）；基隆無逐棟資料，搜尋時跳過並另行提示。 */
  cities: string[];
  /** 單價上限（萬／坪），null＝不限。 */
  unitPriceMax: number | null;
  /** 總價上限（萬），null＝不限。 */
  totalPriceMax: number | null;
  /**
   * 以下條件來自統一篩選狀態（2b-1）：推薦前 10 名與地圖即時篩選用同一組條件。
   * 價格與坪數比對最近一筆成交（地圖則比對每筆交易）；缺省＝不限。
   */
  unitPriceMin?: number | null;
  totalPriceMin?: number | null;
  areaMin?: number | null;
  areaMax?: number | null;
  /** 幾房（4＝4 房以上）；以最近一筆成交比對。 */
  rooms?: number[];
  /** 環境評分總分下限（縣市分數為主，與地圖同口徑）。 */
  minScore?: number | null;
  /** 要保留的房屋類型；缺省或全選＝不限。 */
  categories?: BuildingCategory[];
  hasManagementOnly?: boolean;
  /** 捷運出入口距離上限（公尺），null＝不限。 */
  mrtMaxM: number | null;
  /** 公車站距離上限（公尺），null＝不限。 */
  busMaxM: number | null;
  /** 附近設施距離上限（公尺），預設 500。 */
  facilityDistanceM: number;
  /** 勾選的附近設施（AND：每一項都須在設施距離內）。 */
  facilities: FinderFacilityId[];
  /** 勾選時排除 500m 內有計分嫌惡設施的地點。 */
  excludeNimby: boolean;
  /** 勾選時排除天災合計扣分達 8 分以上的地點（淹水＋四種災害共用上限 −20，絕對值 ≥8 排除，−4／−1 保留）。 */
  excludeHazard: boolean;
  /** 寺廟／宮廟是否列入嫌惡計分（跟隨設定頁偏好；影響排序分數版本與嫌惡排除口徑）。 */
  includeTempleNimby: boolean;
};

export function createDefaultFinderCriteria(): FinderCriteria {
  return {
    cities: [],
    unitPriceMax: null,
    totalPriceMax: null,
    mrtMaxM: null,
    busMaxM: null,
    facilityDistanceM: 500,
    facilities: [],
    ...DEFAULT_AGE_RANGE,
    post921: false,
    newSeismic: false,
    excludeNimby: false,
    excludeHazard: false,
    includeTempleNimby: false,
  };
}

/** 驗證表單條件，回傳錯誤訊息（無錯誤回傳 null）。 */
export function validateFinderCriteria(criteria: FinderCriteria): string | null {
  if (criteria.cities.length === 0) return '請至少勾選一個縣市。';
  if (criteria.unitPriceMax !== null && !(criteria.unitPriceMax > 0)) return '單價上限請輸入大於 0 的數字。';
  if (criteria.totalPriceMax !== null && !(criteria.totalPriceMax > 0)) return '總價上限請輸入大於 0 的數字。';
  if (criteria.mrtMaxM !== null && !(criteria.mrtMaxM > 0)) return '捷運距離請輸入大於 0 的公尺數。';
  if (criteria.busMaxM !== null && !(criteria.busMaxM > 0)) return '公車距離請輸入大於 0 的公尺數。';
  if (!(criteria.facilityDistanceM > 0)) return '設施距離請輸入大於 0 的公尺數。';
  return validateAgeRange(criteria);
}

/**
 * 搜尋用輕量建物紀錄（分檔載入後立即投影，丟掉交易明細與原始 GeoJSON，
 * 避免 8 市約 156MB 原始分檔常駐記憶體；點選結果開明細時再以 id 回查原分檔）。
 */
export type FinderBuilding = {
  id: string;
  cityId: string;
  cityName: string;
  district: string;
  districtSlug: string;
  lng: number;
  lat: number;
  address: string;
  /** 舊的本機搜尋結果可能缺完工年月與屋齡。 */
  builtYearMonth?: string | null;
  ageYears?: number | null;
  /** 最近成交單價（萬／坪），latest 缺時取 latestAny；皆無為 null。 */
  unitPrice: number | null;
  /** 最近成交總價（萬），同上。 */
  totalPrice: number | null;
  /** 與最近成交價格同一筆的權狀坪數，舊快取可能缺少。 */
  areaPing?: number | null;

  rooms?: number | null;
  /** 價格是否來自特殊交易（latestAny），顯示時加 ※。 */
  priceIsSpecial: boolean;
  /** 主顯示總分：縣市分數（基隆／舊包 fallback 全國分數）；無評分資料為 null（不列入結果）。 */
  score: number | null;
  /** 縣市分數（跟隨寺廟偏好）；無縣市分數或舊資料包為 null。 */
  scoreLocal?: number | null;
  /** 全國分數（跟隨寺廟偏好；跨市排序用）；無評分資料為 null。 */
  scoreNational?: number | null;
  /** 交通面向分數（供選取理由）。 */
  transitPoints: number | null;
  mrtDistanceM: number | null;
  mrtNearestName: string | null;
  busDistanceM: number | null;
  busNearestName: string | null;
  parkDistanceM: number | null;
  hospitalDistanceM: number | null;
  clinicDistanceM: number | null;
  /** 最近超商／超市／市場距離（逐棟量測，僅供選取理由參考）。 */
  storeDistanceM: number | null;
  /** 計分嫌惡扣分（0–15；寺廟偏好開啟時為列入寺廟後的版本）。 */
  nimbyDeduction: number;
  /** 天災合計扣分（0–20，淹水＋四種災害共用上限；舊資料缺此欄時為 undefined，視為 0）。 */
  hazardDeduction?: number;
  /** 災害扣分精簡摘要（formatHazardSummary；無扣分且無液化無資料時為 null）。 */
  hazardSummary?: string | null;
  hasLivability: boolean;
  /** 房屋類型（供統一篩選的類型條件；舊的本機搜尋結果缺此欄）。 */
  buildingCategory?: BuildingCategory;
  /** 實價登錄「有管理組織」（僅 true 才算有；舊的本機搜尋結果缺此欄）。 */
  hasManagementOrg?: boolean;
};

/** 由逐棟量測投影為搜尋用輕量紀錄（不改公式，只取用既有數值）。 */
export function projectFinderBuilding(
  input: {
    id: string;
    cityId: string;
    cityName: string;
    district: string;
    districtSlug: string;
    lng: number;
    lat: number;
    address: string;
    builtYearMonth?: string | null;
    ageYears?: number | null;
    areaPing?: number | null;

    rooms?: number | null;
    latest: { unitPriceWan: number; totalPriceWan: number } | null;
    latestAny: { unitPriceWan: number; totalPriceWan: number } | null;
    buildingCategory?: BuildingCategory;
    hasManagementOrg?: boolean | null;
    livability:
      | {
          score: number;
          scoreWithTemple?: number;
          thresholdVersion?: string;
          measurements: LivabilityMeasurements;
          items: readonly { key: string; points: number | null }[];
        }
      | undefined;
  },
  includeTempleNimby: boolean,
): FinderBuilding {
  const priceSource = input.latest ?? input.latestAny;
  const m = input.livability?.measurements;
  const transitItem = input.livability?.items.find((i) => i.key === 'transit');
  // 嫌惡與天災扣分與地圖即時篩選共用同一份計算（livabilityConditions）。
  const facts = m ? livabilityFactsFromMeasurements(m, includeTempleNimby) : null;
  const nimbyDeduction = facts?.nimbyDeduction ?? 0;
  // 雙分數：全國與縣市皆由量測即時算（跟隨寺廟偏好）；舊資料包（門檻版本不符）
  // 縣市分數為 null，主顯示 fallback 全國分數。
  const scoreNational = m
    ? computeScoreTotalFromMeasurements(m, {
      thresholds: NATIONAL_SCORE_THRESHOLDS,
      includeTemple: includeTempleNimby,
    })
    : null;
  const localThresholds = getCityScoreThresholds(input.cityId);
  const scoreLocal = m && localThresholds
    && input.livability?.thresholdVersion === SCORE_THRESHOLD_VERSION
    ? computeScoreTotalFromMeasurements(m, {
      thresholds: localThresholds,
      includeTemple: includeTempleNimby,
    })
    : null;
  // 天災合計扣分由量測分項重算（與評分公式同口徑，共用上限 −20；舊版量測缺新欄位時僅淹水計分）。
  const hazardDeduction = facts?.hazardDeduction ?? 0;
  const hazardSummary = m ? formatHazardSummary(m.hazard) : null;
  return {
    id: input.id,
    cityId: input.cityId,
    cityName: input.cityName,
    district: input.district,
    districtSlug: input.districtSlug,
    lng: input.lng,
    lat: input.lat,
    address: input.address,
    builtYearMonth: input.builtYearMonth ?? null,
    ageYears: input.ageYears ?? null,
    unitPrice: priceSource?.unitPriceWan ?? null,
    totalPrice: priceSource?.totalPriceWan ?? null,
    areaPing: input.areaPing ?? null,

    rooms: input.rooms ?? null,
    priceIsSpecial: input.latest === null && input.latestAny !== null,
    score: scoreLocal ?? scoreNational,
    scoreLocal,
    scoreNational,
    transitPoints: transitItem?.points ?? null,
    mrtDistanceM: m?.transit.mrtDistanceM ?? null,
    mrtNearestName: m?.transit.mrtNearestName ?? null,
    busDistanceM: m?.transit.busDistanceM ?? null,
    busNearestName: m?.transit.busNearestName ?? null,
    parkDistanceM: m?.park.nearestDistanceM ?? null,
    hospitalDistanceM: m?.medical.hospitalDistanceM ?? null,
    clinicDistanceM: m?.medical.clinicDistanceM ?? null,
    storeDistanceM: m?.living.nearestDistanceM ?? null,
    nimbyDeduction,
    hazardDeduction,
    hazardSummary,
    hasLivability: Boolean(input.livability),
    buildingCategory: input.buildingCategory ?? 'other',
    hasManagementOrg: input.hasManagementOrg === true,
  };
}

/**
 * POI 最近距離格網索引（均勻格網＋環狀擴張查詢）：
 * 全量掃描 48,893 棟 × 各市數千 POI 點太慢；格網查詢只掃候選建物周邊格子。
 * cellSizeDeg 約 0.005°（≈500m），查詢時由內而外擴環，找到的最近距離
 * 小於下一環的最小可能距離時即停止。
 */
export class PoiGridIndex {
  private readonly cellSize = 0.005;
  private readonly grid = new Map<string, LngLat[]>();

  constructor(points: readonly LngLat[]) {
    for (const p of points) {
      const key = this.cellKey(p);
      const cell = this.grid.get(key);
      if (cell) cell.push(p);
      else this.grid.set(key, [p]);
    }
  }

  private cellKey(p: LngLat): string {
    return `${Math.floor(p[0] / this.cellSize)},${Math.floor(p[1] / this.cellSize)}`;
  }

  /** 回傳中心點到最近 POI 的距離（公尺）；超過 maxDistanceM 或無點位回傳 null。 */
  nearestDistanceM(center: LngLat, maxDistanceM: number): number | null {
    if (this.grid.size === 0) return null;
    const [lng, lat] = center;
    // 1° 緯度約 111km、1° 經度約 101km（北緯 25°）；取保守值換算格數。
    const cellsNeeded = Math.max(1, Math.ceil(maxDistanceM / 500));
    const baseX = Math.floor(lng / this.cellSize);
    const baseY = Math.floor(lat / this.cellSize);
    let best: number | null = null;
    for (let ring = 0; ring <= cellsNeeded; ring += 1) {
      // 下一環最近可能距離（環外緣到中心的最短距離，取緯度方向估算）；
      // 已找到的最近距離小於它時，後面的環不可能更近。
      const ringMinPossibleM = (ring - 1) * 500;
      if (best !== null && ring > 0 && best <= ringMinPossibleM) break;
      for (let dx = -ring; dx <= ring; dx += 1) {
        for (let dy = -ring; dy <= ring; dy += 1) {
          if (Math.max(Math.abs(dx), Math.abs(dy)) !== ring) continue;
          const cell = this.grid.get(`${baseX + dx},${baseY + dy}`);
          if (!cell) continue;
          for (const p of cell) {
            const d = haversineMeters(center, p);
            if (d <= maxDistanceM && (best === null || d < best)) best = d;
          }
        }
      }
    }
    return best;
  }
}

/** 各市 POI 格網索引（cityId → facilityId → index；缺失表示該市該類 POI 未載入）。 */
export type FinderPoiIndexes = Map<string, Map<FinderFacilityId, PoiGridIndex>>;

/** 內嵌量測的設施距離（公園／醫院／診所不需 POI 查詢）。 */
function embeddedFacilityDistance(b: FinderBuilding, facility: FinderFacilityId): number | null {
  if (facility === 'park') return b.parkDistanceM;
  if (facility === 'hospital') return b.hospitalDistanceM;
  if (facility === 'clinic') return b.clinicDistanceM;
  return null;
}

/**
 * 單一建物是否符合條件（硬條件全數 AND；交通的捷運／公車兩項皆填時為 OR——
 * 「交通便利」是單一維度的兩種達成方式，任一達標即算便利；此語意記於開發紀錄）。
 * 無評分資料的建物不列入（無法排序，也無交通／設施量測可驗）。
 */
export function matchesFinderCriteria(
  b: FinderBuilding,
  criteria: FinderCriteria,
  poiIndexes: FinderPoiIndexes,
): boolean {
  return matchFinderBuilding(b, criteria, poiIndexes) === 'match';
}

function matchFinderBuilding(b: FinderBuilding, criteria: FinderCriteria, poiIndexes: FinderPoiIndexes) {
  return matchesOtherFinderCriteria(b, criteria, poiIndexes) ? matchBuildingAge(b, criteria) : 'miss';
}

function matchesOtherFinderCriteria(b: FinderBuilding, criteria: FinderCriteria, poiIndexes: FinderPoiIndexes): boolean {
  if (!b.hasLivability || b.score === null) return false;
  const priceBounds = [
    [b.unitPrice, criteria.unitPriceMin ?? null, criteria.unitPriceMax],
    [b.totalPrice, criteria.totalPriceMin ?? null, criteria.totalPriceMax],
    [b.areaPing ?? null, criteria.areaMin ?? null, criteria.areaMax ?? null],
  ] as const;
  for (const [price, min, max] of priceBounds) {
    if (min === null && max === null) continue;
    if (price === null || (min !== null && price < min) || (max !== null && price > max)) return false;
  }
  if (criteria.minScore != null && b.score < criteria.minScore) return false;
  if (!matchesRooms(b.rooms, criteria.rooms ?? [])) return false;
  if (criteria.categories && isCategoryFilterActive({ categories: criteria.categories })
    && !criteria.categories.includes(b.buildingCategory ?? 'other')) return false;
  if (criteria.hasManagementOnly && b.hasManagementOrg !== true) return false;
  return matchesLivabilityConditions(b, criteria, (facility) => {
    const meta = FINDER_FACILITY_MAP[facility];
    if (meta.source === 'embedded') return embeddedFacilityDistance(b, facility);
    const index = poiIndexes.get(b.cityId)?.get(facility);
    return index ? index.nearestDistanceM([b.lng, b.lat], criteria.facilityDistanceM) : null;
  });
}

/**
 * 排序：總分高到低 → 單價低到高（無單價排後）→ id（穩定）。
 * 單市搜尋以縣市分數（score 主顯示）排序；跨市搜尋改用全國分數，
 * 避免各市相對高分混排（2026-12-11 Barry 拍板）。
 */
export function compareFinderBuildings(
  a: FinderBuilding,
  b: FinderBuilding,
  sortKind: 'local' | 'national' = 'local',
): number {
  const pick = (x: FinderBuilding): number => (
    sortKind === 'national' ? (x.scoreNational ?? x.score ?? -1) : (x.score ?? -1)
  );
  const scoreA = pick(a);
  const scoreB = pick(b);
  if (scoreB !== scoreA) return scoreB - scoreA;
  const priceA = a.unitPrice ?? Number.POSITIVE_INFINITY;
  const priceB = b.unitPrice ?? Number.POSITIVE_INFINITY;
  if (priceA !== priceB) return priceA - priceB;
  return a.id < b.id ? -1 : a.id > b.id ? 1 : 0;
}

/** 取 Top N（不修改輸入陣列）。 */
export function topFinderBuildings(
  buildings: readonly FinderBuilding[],
  criteria: FinderCriteria,
  poiIndexes: FinderPoiIndexes,
  limit = 10,
): FinderBuilding[] {
  return filterFinderBuildings(buildings, criteria, poiIndexes, limit).results;
}

function filterFinderBuildings(
  buildings: readonly FinderBuilding[],
  criteria: FinderCriteria,
  poiIndexes: FinderPoiIndexes,
  limit: number,
) {
  const matched: FinderBuilding[] = [];
  let excludedUnknownAgeCount = 0;
  for (const b of buildings) {
    const match = matchFinderBuilding(b, criteria, poiIndexes);
    if (match === 'match') matched.push(b);
    else if (match === 'unknown') excludedUnknownAgeCount += 1;
  }
  const sortKind = criteria.cities.length > 1 ? 'national' : 'local';
  matched.sort((a, b) => compareFinderBuildings(a, b, sortKind));
  return { results: matched.slice(0, limit), excludedUnknownAgeCount };
}

export type FinderRelaxStage = {
  /** 階梯編號（0＝未放寬）。 */
  stage: number;
  /** 放寬後的條件（供下一階繼續放寬時累加）。 */
  criteria: FinderCriteria;
  /** 人類可讀的放寬說明（空字串表示未放寬）。 */
  relaxedDescription: string;
};

/**
 * 放寬階梯（條件太嚴、零結果時依序放寬，取第一個有結果的階段）：
 * 1. 取消災害排除 → 2. 設施距離 ×2 → 3. 交通距離 ×2 → 4. 預算上限 ×1.2
 * → 5. 取消嫌惡排除 → 6. 取消設施勾選。
 * 災害排除最先放掉（Barry 2026-12-10 拍板）：災害風險是篩選條件而非硬性需求，
 * 先放掉它再放其他條件，全部放寬後仍零結果時回傳 stage -1（呼叫端顯示誠實的空狀態，不硬湊）。
 */
export function relaxFinderCriteria(criteria: FinderCriteria): FinderRelaxStage[] {
  const stages: FinderRelaxStage[] = [{ stage: 0, criteria, relaxedDescription: '' }];
  const relaxed: string[] = [];
  let current: FinderCriteria = criteria;

  const push = (next: FinderCriteria, note: string): void => {
    relaxed.push(note);
    current = next;
    stages.push({ stage: stages.length, criteria: current, relaxedDescription: relaxed.join('、') });
  };

  if (criteria.excludeHazard) {
    push({ ...current, excludeHazard: false }, '取消排除災害高風險區');
  }
  if (criteria.facilities.length > 0) {
    push(
      { ...current, facilityDistanceM: current.facilityDistanceM * 2 },
      `設施距離放寬至 ${current.facilityDistanceM * 2} 公尺`,
    );
  }
  if (criteria.mrtMaxM !== null || criteria.busMaxM !== null) {
    const nextMrt = criteria.mrtMaxM !== null ? criteria.mrtMaxM * 2 : null;
    const nextBus = criteria.busMaxM !== null ? criteria.busMaxM * 2 : null;
    const parts: string[] = [];
    if (nextMrt !== null) parts.push(`捷運距離放寬至 ${nextMrt} 公尺`);
    if (nextBus !== null) parts.push(`公車距離放寬至 ${nextBus} 公尺`);
    push({ ...current, mrtMaxM: nextMrt, busMaxM: nextBus }, parts.join('、'));
  }
  if (criteria.unitPriceMax !== null || criteria.totalPriceMax !== null) {
    const nextUnit = criteria.unitPriceMax !== null ? Math.round(criteria.unitPriceMax * 1.2 * 10) / 10 : null;
    const nextTotal = criteria.totalPriceMax !== null ? Math.round(criteria.totalPriceMax * 1.2) : null;
    const parts: string[] = [];
    if (nextUnit !== null) parts.push(`單價上限放寬至 ${nextUnit} 萬／坪`);
    if (nextTotal !== null) parts.push(`總價上限放寬至 ${nextTotal.toLocaleString('zh-TW')} 萬`);
    push({ ...current, unitPriceMax: nextUnit, totalPriceMax: nextTotal }, parts.join('、'));
  }
  if (criteria.excludeNimby) {
    push({ ...current, excludeNimby: false }, '取消排除嫌惡設施');
  }
  if (criteria.facilities.length > 0) {
    push({ ...current, facilities: [] }, '取消設施條件');
  }
  return stages;
}

/** 依放寬階梯取 Top 10：回傳第一個有結果的階段（含該階段條件，供選取理由使用）；全數零結果回傳 stage -1。 */
export function searchWithRelaxation(
  buildings: readonly FinderBuilding[],
  criteria: FinderCriteria,
  poiIndexes: FinderPoiIndexes,
  limit = 10,
): { stage: number; results: FinderBuilding[]; relaxedDescription: string; criteria: FinderCriteria; excludedUnknownAgeCount: number } {
  let excludedUnknownAgeCount = 0;
  for (const { stage, criteria: stageCriteria, relaxedDescription } of relaxFinderCriteria(criteria)) {
    const filtered = filterFinderBuildings(buildings, stageCriteria, poiIndexes, limit);
    excludedUnknownAgeCount = filtered.excludedUnknownAgeCount;
    if (filtered.results.length > 0) return { stage, ...filtered, relaxedDescription, criteria: stageCriteria };
  }
  return { stage: -1, results: [], relaxedDescription: '', criteria, excludedUnknownAgeCount };
}

/** 選取理由（一句話）：總分、交通、單價、命中的設施、災害扣分明細。 */
export function buildFinderReason(
  b: FinderBuilding,
  criteria: FinderCriteria,
  matchedFacilities: FinderFacilityId[],
): string {
  const parts: string[] = [];
  if (criteria.cities.length > 1 && b.scoreNational != null) {
    parts.push(b.scoreLocal != null
      ? `全國 ${b.scoreNational} 分（縣市 ${b.scoreLocal} 分）`
      : `全國 ${b.scoreNational} 分`);
  } else if (b.score !== null) {
    parts.push(b.scoreLocal != null ? `縣市總分 ${b.score} 分` : `總分 ${b.score} 分`);
  }
  if (b.transitPoints !== null) {
    const nearest =
      b.mrtDistanceM !== null
        ? `捷運 ${b.mrtNearestName ?? ''}約 ${Math.round(b.mrtDistanceM)} 公尺`
        : b.busDistanceM !== null
          ? `公車站約 ${Math.round(b.busDistanceM)} 公尺`
          : null;
    parts.push(nearest ? `交通 ${Math.round(b.transitPoints)} 分（${nearest}）` : `交通 ${Math.round(b.transitPoints)} 分`);
  }
  if (b.unitPrice !== null) parts.push(`單價 ${b.unitPrice.toFixed(1)} 萬／坪`);
  if (matchedFacilities.length > 0) {
    parts.push(`附近有${matchedFacilities.map((f) => FINDER_FACILITY_MAP[f].label).join('、')}`);
  }
  // 災害扣分明細（有扣分或液化無資料時附上；無資料照實標示，不隱瞞）。
  if (b.hazardSummary) parts.push(b.hazardSummary);
  return parts.join(' · ');
}

/** 判斷某建物命中了哪些設施條件（供選取理由；與 matchesFinderCriteria 同口徑）。 */
export function matchedFinderFacilities(
  b: FinderBuilding,
  criteria: FinderCriteria,
  poiIndexes: FinderPoiIndexes,
): FinderFacilityId[] {
  const matched: FinderFacilityId[] = [];
  for (const facility of criteria.facilities) {
    const meta = FINDER_FACILITY_MAP[facility];
    const distance =
      meta.source === 'embedded'
        ? embeddedFacilityDistance(b, facility)
        : (poiIndexes.get(b.cityId)?.get(facility)?.nearestDistanceM([b.lng, b.lat], criteria.facilityDistanceM) ?? null);
    if (distance !== null && distance <= criteria.facilityDistanceM) matched.push(facility);
  }
  return matched;
}

/** 格式化經緯度座標（可複製用，例：25.0420, 121.5435）。 */
export function formatFinderCoordinates(lng: number, lat: number): string {
  return `${lat.toFixed(4)}, ${lng.toFixed(4)}`;
}

/** 條件找房單一推薦地點（Top 10 清單的一列）。 */
export type FinderResultItem = {
  building: FinderBuilding;
  rank: number;
  reason: string;
  matchedFacilities: FinderFacilityId[];
  sale591Url: string;
  /** 591 連結是否已精確到行政區（否＝縣市級，見 buildSale591Url）。 */
  sale591DistrictLevel: boolean;
  coordinates: string;
};

/**
 * 591 售屋搜尋連結。
 * 實測確認（2026-12-10）：`https://sale.591.com.tw/?region=<regionId>&section=<sectionId>`
 * 會正確帶出該行政區售屋頁；region 僅帶縣市時亦成立（例：`?region=3` 為新北市）。
 * section（行政區）編號為各縣市獨立編號：臺北市 12 區已實測確認；
 * 其他縣市尚未取得官方對照（租屋站文字頁不含編號），未經確認不亂填，
 * 暫以縣市級連結代替，連結文字仍標明行政區，使用者在 591 內點選行政區。
 */
export const SALE_591_REGION_IDS: Readonly<Record<string, number>> = {
  taipei: 1,
  keelung: 2,
  newtaipei: 3,
  hsinchucity: 4,
  hsinchucounty: 5,
  taoyuan: 6,
  taichung: 8,
  tainan: 15,
  kaohsiung: 17,
} as const;

/** 已實測確認的 591 行政區 section 編號（目前僅臺北市）。 */
export const SALE_591_TAIPEI_SECTIONS: Readonly<Record<string, number>> = {
  中正區: 1,
  大同區: 2,
  中山區: 3,
  松山區: 4,
  大安區: 5,
  萬華區: 6,
  信義區: 7,
  士林區: 8,
  北投區: 9,
  內湖區: 10,
  南港區: 11,
  文山區: 12,
} as const;

export function buildSale591Url(cityId: string, district: string): string {
  const region = SALE_591_REGION_IDS[cityId];
  if (region === undefined) return 'https://sale.591.com.tw/';
  if (cityId === 'taipei') {
    const section = SALE_591_TAIPEI_SECTIONS[district];
    if (section !== undefined) return `https://sale.591.com.tw/?region=${region}&section=${section}`;
  }
  return `https://sale.591.com.tw/?region=${region}`;
}

/** 591 連結是否已精確到行政區（臺北市以外目前為縣市級）。 */
export function isSale591DistrictLevel(cityId: string, district: string): boolean {
  return cityId === 'taipei' && SALE_591_TAIPEI_SECTIONS[district] !== undefined;
}

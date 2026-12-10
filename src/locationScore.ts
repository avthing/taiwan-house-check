/**
 * 地址環境評分（任意位置即時評分）：前端資料組裝與評分進入點。
 *
 * 依目前城市 manifest 提供的圖層 dataUrl 按需抓取 POI／淹水 GeoJSON，
 * 交給 src/locationMeasure.ts 的共用量測器（與建置端逐棟評分同一套實作），
 * 再由 src/livabilityScore.ts 的 buildLivabilityScore 組成分數。
 * 同一座標若恰有逐棟建物，本模組算出的分數與該建物預算分數一致
 * （一致性由 tests/location-score-consistency.test.ts 以真實 release 資料驗證）。
 */
import {
  EMPTY_POI_LAYER,
  createLocationMeasurer,
} from './locationMeasure';
import type {
  DebrisFlowGeoJson,
  FaultLineGeoJson,
  FloodScenarioGeoJson,
  LiquefactionGeoJson,
  LocationMeasureInput,
  LocationMeasurer,
  PoiLayerData,
  SensitiveGeoJson,
} from './locationMeasure';
import {
  buildLivabilityScore,
  computeLivabilityTotal,
  railStationBonus,
} from './livabilityScore';
import type {
  BuildingLivabilityScore,
  LivabilityWeights,
} from './livabilityScore';
import type { LayerEntry } from './layerTypes';

export type JsonFetcher = (url: string) => Promise<unknown>;

/** manifest POI 圖層 id → 量測輸入欄位對照。 */
const POI_LAYER_INPUT_KEYS = {
  'poi-mrt-exits': 'mrt',
  'poi-bus-stops': 'bus',
  'poi-stores': 'stores',
  'poi-medical': 'medical',
  'poi-parks': 'parks',
  'poi-fuel': 'fuel',
  'poi-nimby-facilities': 'nimbyFacilities',
  'poi-rail-stations': 'railStations',
} as const;

type PoiInputKey = (typeof POI_LAYER_INPUT_KEYS)[keyof typeof POI_LAYER_INPUT_KEYS];

type RawPoiGeoJson = {
  metadata?: { updatedAt?: string };
  features?: {
    properties?: { name?: unknown; subcategory?: unknown };
    geometry?: { type?: string; coordinates?: unknown };
  }[];
};

/** 將 POI GeoJSON 解析為量測點位（與建置端 loadPoiLayer 相同的欄位讀法）。 */
export function parsePoiLayerData(json: unknown): PoiLayerData {
  const raw = (json ?? {}) as RawPoiGeoJson;
  const features = Array.isArray(raw.features) ? raw.features : [];
  const points: PoiLayerData['points'] = [];
  for (const f of features) {
    const coords = f.geometry?.coordinates;
    if (!Array.isArray(coords) || typeof coords[0] !== 'number' || typeof coords[1] !== 'number') continue;
    points.push({
      name: typeof f.properties?.name === 'string' ? f.properties.name : '',
      subcategory: typeof f.properties?.subcategory === 'string' ? f.properties.subcategory : '',
      lng: coords[0],
      lat: coords[1],
    });
  }
  return { points, updatedAt: raw.metadata?.updatedAt ?? null };
}

function findUsableLayer(layers: readonly LayerEntry[], layerId: string): LayerEntry | null {
  const layer = layers.find((l) => l.id === layerId);
  if (!layer) return null;
  if (layer.status !== 'available' && layer.status !== 'degraded') return null;
  if (typeof layer.dataUrl !== 'string') return null;
  return layer;
}

/** 由 WMS 圖層的 scoringDataUrl 取計分用向量檔 URL（無 scoringDataUrl 時為 null）。 */
function scoringDataUrlOf(layers: readonly LayerEntry[], layerId: string): string | null {
  const layer = layers.find((l) => l.id === layerId);
  if (!layer) return null;
  if (layer.status !== 'available' && layer.status !== 'degraded') return null;
  return typeof layer.scoringDataUrl === 'string' ? layer.scoringDataUrl : null;
}

/** 由靜態圖層的 dataUrl 取計分用向量檔 URL（無 dataUrl 時為 null）。 */
function staticDataUrlOf(layers: readonly LayerEntry[], layerId: string): string | null {
  const layer = findUsableLayer(layers, layerId);
  return layer && typeof layer.dataUrl === 'string' ? layer.dataUrl : null;
}

/** 抓取災害分級 GeoJSON；圖層未提供、抓取失敗或格式不符時回傳 undefined（量測器以未提供處理）。 */
async function fetchHazardGeoJson<T>(url: string | null, fetchJson: JsonFetcher): Promise<T | undefined> {
  if (!url) return undefined;
  try {
    const json = (await fetchJson(url)) as { features?: unknown };
    if (!json || !Array.isArray(json.features)) return undefined;
    return json as T;
  } catch {
    return undefined;
  }
}
/** 由情境 dataUrl 檔名推導情境鍵（與建置端相同規則：flood-78.8mm.geojson → 78.8mm）。 */
export function scenarioKeyFromUrl(url: string): string {
  const filename = url.split('/').pop() ?? '';
  return filename.replace(/^flood-/, '').replace(/\.geojson$/, '');
}

export type LocationMeasureCollection = {
  input: LocationMeasureInput;
  /** 此城市是否有可用的淹水潛勢資料（無 → 淹水扣分不計入）。 */
  floodAvailable: boolean;
  /**
   * 此城市是否有任一自然災害資料（淹水／斷層／液化／土石流／敏感區任一可用）；
   * 全部皆無時，自然災害面向才標為未計分（見 markUnavailableFactors）。
   */
  hazardAvailable: boolean;
};

/**
 * 依 manifest 組裝量測輸入：圖層 unavailable 或抓取失敗時以空集合替代
 * （比照建置端 tolerateMissingPoiLayers：該面向量測為 null，公式自動不計分並重新正規化）。
 */
export async function collectLocationMeasureInput(
  layers: readonly LayerEntry[],
  fetchJson: JsonFetcher,
  transitScoring: 'mrt-exit' | 'mrt-tdx-exit' | 'bus-primary' = 'mrt-exit',
): Promise<LocationMeasureCollection> {
  const poiData = {} as Record<PoiInputKey, PoiLayerData>;
  await Promise.all(
    Object.entries(POI_LAYER_INPUT_KEYS).map(async ([layerId, inputKey]) => {
      const layer = findUsableLayer(layers, layerId);
      if (!layer || typeof layer.dataUrl !== 'string') {
        poiData[inputKey as PoiInputKey] = EMPTY_POI_LAYER;
        return;
      }
      try {
        poiData[inputKey as PoiInputKey] = parsePoiLayerData(await fetchJson(layer.dataUrl));
      } catch {
        poiData[inputKey as PoiInputKey] = EMPTY_POI_LAYER;
      }
    }),
  );

  const floodScenarios: LocationMeasureInput['floodScenarios'] = [];
  const floodLayer = findUsableLayer(layers, 'flood-potential');
  if (floodLayer && Array.isArray(floodLayer.scenarios)) {
    for (const scenario of floodLayer.scenarios) {
      if (typeof scenario.dataUrl !== 'string') continue;
      try {
        const geojson = (await fetchJson(scenario.dataUrl)) as FloodScenarioGeoJson;
        if (geojson && Array.isArray(geojson.features)) {
          floodScenarios.push({ scenarioKey: scenarioKeyFromUrl(scenario.dataUrl), geojson });
        }
      } catch {
        // 單一情境抓取失敗時略過該情境
      }
    }
  }
  const floodAvailable = floodScenarios.length > 0;
  // 淹水資料日期一律取該城市自己 manifest 中淹水圖層來源的 sourceUpdatedAt
  // （臺北 KML 資料集為 2023-12-31；水利署第三代各市為 null → 評分卡不顯示日期），
  // 與建置端 generateLivabilityScores 傳入的 hazardUpdatedAt 相同來源，不可寫死單一城市的日期。
  const hazardUpdatedAt = floodAvailable
    ? (floodLayer?.sources[0]?.sourceUpdatedAt ?? null)
    : null;

  // 四種自然災害分級檔（與建置端相同來源）：
  // 斷層、液化為 WMS 顯示圖層，以 scoringDataUrl 另取靜態 GeoJSON 計分；
  // 土石流、地質敏感區為靜態圖層，直接以 dataUrl 計分。
  // 圖層未提供或抓取失敗時以未提供處理（量測器明細標「無資料」，不補零假裝量過）。
  const [faultLines, liquefaction, debrisFlow, sensitive] = await Promise.all([
    fetchHazardGeoJson<FaultLineGeoJson>(scoringDataUrlOf(layers, 'active-fault'), fetchJson),
    fetchHazardGeoJson<LiquefactionGeoJson>(scoringDataUrlOf(layers, 'soil-liquefaction'), fetchJson),
    fetchHazardGeoJson<DebrisFlowGeoJson>(staticDataUrlOf(layers, 'debris-flow'), fetchJson),
    fetchHazardGeoJson<SensitiveGeoJson>(staticDataUrlOf(layers, 'landslide-sensitive-zone'), fetchJson),
  ]);
  const hazardAvailable = floodAvailable
    || faultLines !== undefined
    || liquefaction !== undefined
    || debrisFlow !== undefined
    || sensitive !== undefined;

  return {
    input: {
      mrt: poiData.mrt ?? EMPTY_POI_LAYER,
      bus: poiData.bus ?? EMPTY_POI_LAYER,
      stores: poiData.stores ?? EMPTY_POI_LAYER,
      medical: poiData.medical ?? EMPTY_POI_LAYER,
      parks: poiData.parks ?? EMPTY_POI_LAYER,
      fuel: poiData.fuel ?? EMPTY_POI_LAYER,
      nimbyFacilities: poiData.nimbyFacilities ?? EMPTY_POI_LAYER,
      railStations: poiData.railStations ?? EMPTY_POI_LAYER,
      transitMode: transitScoring,
      floodScenarios,
      includeFlood: floodAvailable,
      faultLines,
      liquefaction,
      debrisFlow,
      sensitive,
      hazardUpdatedAt,
    },
    floodAvailable,
    hazardAvailable,
  };
}

export type LocationScorer = {
  floodAvailable: boolean;
  hazardAvailable: boolean;
  updatedAt: LocationMeasurer['updatedAt'];
  scoreAt: (lng: number, lat: number, weights?: LivabilityWeights) => BuildingLivabilityScore;
};

/** 建立可重複使用的位置評分器（量測器只組裝一次，之後每次評分僅做量測＋組分）。 */
export function createLocationScorer(collection: LocationMeasureCollection): LocationScorer {
  const measurer = createLocationMeasurer(collection.input);
  return {
    floodAvailable: collection.floodAvailable,
    hazardAvailable: collection.hazardAvailable,
    updatedAt: measurer.updatedAt,
    scoreAt: (lng, lat, weights) => {
      const measurements = measurer.measure(lng, lat);
      const score = buildLivabilityScore(measurements, measurer.updatedAt, weights);
      // busBonus／nimby deduction 以公式重算值回填量測紀錄（與建置端 generateLivabilityScores 相同作法，保持輸出自洽）
      score.measurements.transit.busBonus = score.measurements.transit.busDistanceM !== null
        ? (score.measurements.transit.busDistanceM <= 100 ? 10 : score.measurements.transit.busDistanceM <= 300 ? 5 : 0)
        : 0;
      if (score.measurements.transit.busPrimary) {
        score.measurements.transit.busBonus = 0;
        score.measurements.transit.railBonus = railStationBonus(score.measurements.transit.railDistanceM ?? null);
      }
      const nimbyItem = score.items.find((i) => i.key === 'nimby');
      // points 為 0 時直接給 0（避免 -0 與建置端 JSON 序列化後的 0 在嚴格比較下不一致）
      score.measurements.nimby.deduction = nimbyItem?.points ? -nimbyItem.points : 0;
      return score;
    },
  };
}

/**
 * 將「資料未提供」的因子標為未計分（目前僅自然災害）：
 * 只有五種災害資料全部皆無時，才把 hazard 面向標未計分；
 * 部分有資料時維持計分（明細已逐項區分「無資料」與「無風險」），
 * 總分不變（未提供的災害原本即未扣分），但呈現上明確區分「無風險」與「沒資料」。
 */
export function markUnavailableFactors(
  score: BuildingLivabilityScore,
  availability: { hazardAvailable: boolean },
): BuildingLivabilityScore {
  if (availability.hazardAvailable) return score;
  const items = score.items.map((item) => (
    item.key === 'hazard'
      ? {
        ...item,
        scored: false,
        points: null,
        nearest: null,
        detail: '此城市未提供任何自然災害資料（淹水、斷層、液化、土石流、地質敏感區），自然災害扣分未計入。',
      }
      : item
  ));
  return { ...score, items, score: computeLivabilityTotal(items, score.weights) };
}

/** 未計入因子的白話註記（評分卡顯示用）：逐一列出 scored=false 的面向。 */
export function unscoredFactorNotes(score: BuildingLivabilityScore): string[] {
  return score.items
    .filter((item) => !item.scored)
    .map((item) => `${item.label}：資料未提供，未計入總分`);
}

/**
 * 建物生活機能參考分數（Spectra change: livability-categories-score 任務 3.1–3.3）。
 *
 * 公式與門檻為 Barry 於 2026-12-08 確認的決策（紀錄於該 change 的 design.md）：
 * - 加分面向（交通／生活機能／醫療／公園）各 0–100 分，總分 = 加權平均（未計分面向不列入、權重重新正規化）
 *   再扣自然災害與嫌惡設施扣分，夾在 0–100。
 * - 權重可由使用者調整：建置階段輸出各面向原始量測與預設分數，前端以本模組即時重算總分。
 * - 本分數僅為環境參考分數，不是房價預測，也不是適居與否的結論。
 *
 * 2026-12-11 Barry 拍板兩項擴充：
 * - 交通分擴大：高鐵、台鐵、轉運站、公車站、捷運、單車（YouBike）全部計入，固定定義；
 *   台鐵補進有捷運城市；任一運具量測存在即可計分。
 * - 雙分數：全國分數＝現有公式與門檻不動；縣市分數＝各市內等百分位錨定門檻
 *   （見 scoreThresholds.ts），預設顯示縣市分數，設定開啟後雙顯示；
 *   排序、篩選、找房以縣市分數為主（跨市找房排序用全國分數）。
 */
import {
  NATIONAL_SCORE_THRESHOLDS,
  SCORE_THRESHOLD_VERSION,
  getCityScoreThresholds,
} from './scoreThresholds';
import type { CountBand, ScoreThresholds } from './scoreThresholds';

export type { ScoreThresholds };

export type LivabilityFactorKey = 'transit' | 'living' | 'medical' | 'park' | 'hazard' | 'nimby';

/** 加分面向權重（百分比，四項合計 100；扣分面向不占權重）。 */
export type LivabilityWeights = {
  transit: number;
  living: number;
  medical: number;
  park: number;
};

export const DEFAULT_LIVABILITY_WEIGHTS: LivabilityWeights = {
  transit: 30,
  living: 25,
  medical: 15,
  park: 10,
};

/** 各面向原始量測（建置階段輸出，前端重算權重時不需重算距離）。 */
export type LivabilityMeasurements = {
  transit: {
    mrtNearestName: string | null;
    mrtDistanceM: number | null;
    busNearestName: string | null;
    busDistanceM: number | null;
    busBonus: number;
    /**
     * 捷運量測來源：'exit' 出口級（預設，臺北／新北／桃園官方資料）；'tdx-exit' TDX 官方出入口級
     * （臺中／高雄，交通部 TDX 出入口座標，公式同出口級，detail 明示最近捷運出入口）。
     * 舊量測缺此欄位視為 'exit'。
     */
    mrtMeasureKind?: 'exit' | 'tdx-exit';
    /**
     * 無捷運城市的公車備援模式（臺南／新竹市／新竹縣／基隆）：交通分改以公車站距離衰減為主分
     * ＋台鐵站加分（見 busPrimaryTransitPoints）。舊量測缺此欄位視為 false。
     */
    busPrimary?: boolean;
    /** 台鐵最近站名（2026-12-11 起全模式量測；舊量測僅公車備援模式有）。 */
    railNearestName?: string | null;
    /** 台鐵最近站距離（公尺）。 */
    railDistanceM?: number | null;
    /** 台鐵站加分（由 buildLivabilityScore 公式回填，同 busBonus 慣例）。 */
    railBonus?: number;
    /** 高鐵最近站名（2026-12-11 交通分擴大；舊量測無此欄位視為未量測）。 */
    hsrNearestName?: string | null;
    /** 高鐵最近站距離（公尺）。 */
    hsrDistanceM?: number | null;
    /** 高鐵站加分（公式回填）。 */
    hsrBonus?: number;
    /** 轉運站最近站名（OSM amenity=bus_station；舊量測無此欄位視為未量測）。 */
    transferNearestName?: string | null;
    /** 轉運站最近距離（公尺）。 */
    transferDistanceM?: number | null;
    /** 轉運站加分（公式回填）。 */
    transferBonus?: number;
    /** YouBike 最近站名（舊量測無此欄位視為未量測）。 */
    youbikeNearestName?: string | null;
    /** YouBike 最近站距離（公尺）。 */
    youbikeDistanceM?: number | null;
    /** YouBike 站加分（公式回填）。 */
    youbikeBonus?: number;
  };
  living: {
    storeCount500: number;
    nearestName: string | null;
    nearestDistanceM: number | null;
  };
  medical: {
    nearestName: string | null;
    nearestKind: 'hospital' | 'clinic' | null;
    nearestDistanceM: number | null;
    hospitalDistanceM: number | null;
    clinicDistanceM: number | null;
  };
  park: {
    nearestName: string | null;
    nearestDistanceM: number | null;
    count800: number;
  };
  hazard: {
    /** 命中的最嚴重淹水情境（如 '130mm'），未命中為 null。 */
    worstScenario: string | null;
    depthLevel: string | null;
    minDepthCm: number | null;
    /**
     * 自然災害總扣分（淹水＋活動斷層＋土壤液化＋土石流＋地質敏感區，0–20，
     * 共用上限 −20；2026-12-10 Barry 拍板）。
     * 舊版量測僅含淹水扣分；buildLivabilityScore 一律由各分項重算，不直接信任此欄。
     */
    deduction: number;
    /** 是否有淹水量測（建置端 includeFlood；舊版量測缺此欄位時視為有量測）。 */
    floodScored?: boolean;
    /** 最近活動斷層線距離（公尺）；無斷層圖資時為 null。 */
    faultDistanceM?: number | null;
    /**
     * 土壤液化潛勢等級：high／medium／low／none（none：已分析、無潛勢）；
     * null＝未落入任何液化圖元（不在分析範圍內或圖資未提供），未計分。
     * 舊版量測為圖磚未計分（liquefactionScored 固定 false），新版逐棟量測為布林。
     */
    liquefactionLevel?: 'high' | 'medium' | 'low' | 'none' | null;
    /** 土壤液化是否已逐棟量測（落入任一圖元即為 true；舊版固定 false）。 */
    liquefactionScored: boolean;
    /** 土石流影響範圍 Risk 等級；null＝不在影響範圍內（有圖資時為無此風險）。 */
    debrisFlowRisk?: 'high' | 'medium' | 'low' | null;
    /** 土石流圖資是否已提供（未提供時風險欄位無意義，標示無資料）。 */
    debrisFlowScored?: boolean;
    /** 是否位於山崩與地滑地質敏感區內。 */
    sensitiveLandslide?: boolean;
    /** 地質敏感區圖資是否已提供。 */
    sensitiveScored?: boolean;
  };
  nimby: {
    nearestName: string | null;
    nearestKind: string | null;
    distanceM: number | null;
    /**
     * 標準組（高壓電塔與寺廟／宮廟以外的計分設施）最近距離。
     * 舊版量測未分組時缺此欄位，buildLivabilityScore 會依 nearestKind 回推（見 nimbyGroupDistances）。
     */
    standardDistanceM?: number | null;
    /** 高壓電塔組最近距離（輕級距，2026-12-09 Barry 拍板）。 */
    towerDistanceM?: number | null;
    /**
     * 寺廟／宮廟組最近距離（輕級距同電塔組，2026-12-09 Barry 拍板）。
     * 是否列入扣分由使用者設定決定（預設不列入），故與 deduction 分開保存，
     * 供前端依設定即時切換兩種總分（見 applyTempleNimbyPreference）。
     */
    templeDistanceM?: number | null;
    deduction: number;
  };
};

/** 單一面向評分（對應 design Implementation Contract 的 items 形狀，並加註 scored／detail／updatedAt）。 */
export type LivabilityItem = {
  key: LivabilityFactorKey;
  label: string;
  nearest: string | null;
  distanceM: number | null;
  /** 加分面向為 0–100；扣分面向為負值（0 至 -20／-15）；未計分為 null。 */
  points: number | null;
  scored: boolean;
  detail: string | null;
  updatedAt: string | null;
};

export type BuildingLivabilityScore = {
  /** 全國分數：以預設權重與全國門檻計算的總分（0–100，整數）；預設不列入寺廟／宮廟扣分。 */
  score: number;
  /**
   * 列入寺廟／宮廟扣分時的全國總分（同權重，0–100，整數）。
   * 建置端與 buildLivabilityScore 一律預算，使用者於設定開啟後前端直接切換顯示，不重算距離。
   */
  scoreWithTemple?: number;
  /**
   * 縣市分數門檻表版本（建置端內嵌；舊資料包無此欄位）。
   * 前端僅在版本與現行門檻表一致時顯示縣市分數，否則 fallback 全國分數並標示。
   * 縣市分數本身不預算入包，由前端以 measurements＋門檻表即時算。
   */
  thresholdVersion?: string;
  items: LivabilityItem[];
  measurements: LivabilityMeasurements;
  weights: LivabilityWeights;
};

export const LIVABILITY_FACTOR_LABELS: Readonly<Record<LivabilityFactorKey, string>> = {
  transit: '交通',
  living: '生活機能',
  medical: '醫療',
  park: '公園',
  hazard: '自然災害',
  nimby: '嫌惡設施',
};

/** 線性距離衰減：distanceM ≤ fullAtM 得 100，≥ zeroAtM 得 0，中間線性。 */
export function linearDecayPoints(distanceM: number, fullAtM: number, zeroAtM: number): number {
  if (!Number.isFinite(distanceM)) return 0;
  if (distanceM <= fullAtM) return 100;
  if (distanceM >= zeroAtM) return 0;
  return (100 * (zeroAtM - distanceM)) / (zeroAtM - fullAtM);
}

/** 公車站加分（有捷運城市）：≤100m +10、≤300m +5、超過或無資料 0。 */
export function busStationBonus(busDistanceM: number | null | undefined): number {
  if (busDistanceM === null || busDistanceM === undefined || !Number.isFinite(busDistanceM)) return 0;
  return busDistanceM <= 100 ? 10 : busDistanceM <= 300 ? 5 : 0;
}

/** 台鐵站加分（全模式，2026-12-11 補進有捷運城市）：≤500m +10、≤1000m +5、超過或無資料 0。 */
export function railStationBonus(railDistanceM: number | null | undefined): number {
  if (railDistanceM === null || railDistanceM === undefined || !Number.isFinite(railDistanceM)) return 0;
  return railDistanceM <= 500 ? 10 : railDistanceM <= 1000 ? 5 : 0;
}

/** 轉運站加分（與台鐵同級，2026-12-11 Barry 拍板）：≤500m +10、≤1000m +5。 */
export function transferStationBonus(transferDistanceM: number | null | undefined): number {
  return railStationBonus(transferDistanceM);
}

/**
 * 高鐵站加分（介於台鐵與單車之間，2026-12-11 Barry 拍板：
 * 不是每個人都需要高鐵，且有些縣市高鐵站偏僻）：≤500m +5、≤1000m +2。
 */
export function hsrStationBonus(hsrDistanceM: number | null | undefined): number {
  if (hsrDistanceM === null || hsrDistanceM === undefined || !Number.isFinite(hsrDistanceM)) return 0;
  return hsrDistanceM <= 500 ? 5 : hsrDistanceM <= 1000 ? 2 : 0;
}

/** YouBike 站加分（接駁性質小加分）：≤300m +5、≤500m +2、超過或無資料 0。 */
export function youbikeStationBonus(youbikeDistanceM: number | null | undefined): number {
  if (youbikeDistanceM === null || youbikeDistanceM === undefined || !Number.isFinite(youbikeDistanceM)) return 0;
  return youbikeDistanceM <= 300 ? 5 : youbikeDistanceM <= 500 ? 2 : 0;
}

export type TransitBonuses = {
  bus: number;
  rail: number;
  hsr: number;
  transfer: number;
  youbike: number;
  total: number;
};

/**
 * 交通加分彙總（六運具固定定義，2026-12-11 Barry 拍板，不由使用者勾選）：
 * 公車加分僅有捷運城市適用（無捷運城市公車為主分，不重複加分）；
 * 台鐵／轉運站／高鐵／單車全模式適用。舊量測缺新欄位時該運具加分 0。
 */
export function transitBonuses(transit: LivabilityMeasurements['transit']): TransitBonuses {
  if (!transit) return { bus: 0, rail: 0, hsr: 0, transfer: 0, youbike: 0, total: 0 };
  const bus = transit.busPrimary === true ? 0 : busStationBonus(transit.busDistanceM);
  const rail = railStationBonus(transit.railDistanceM);
  const hsr = hsrStationBonus(transit.hsrDistanceM);
  const transfer = transferStationBonus(transit.transferDistanceM);
  const youbike = youbikeStationBonus(transit.youbikeDistanceM);
  return { bus, rail, hsr, transfer, youbike, total: bus + rail + hsr + transfer + youbike };
}

/** 是否有任一運具量測（任一存在即可計分，修捷運距離缺失時整項未計分的缺陷）。 */
export function hasAnyTransitMeasurement(transit: LivabilityMeasurements['transit']): boolean {
  if (!transit) return false;
  return [
    transit.mrtDistanceM,
    transit.busDistanceM,
    transit.railDistanceM,
    transit.hsrDistanceM,
    transit.transferDistanceM,
    transit.youbikeDistanceM,
  ].some((d) => d !== null && d !== undefined && Number.isFinite(d));
}

/**
 * 交通面向分數（六運具全計入，封頂 100）：
 * - 有捷運城市：捷運出入口距離衰減為主分（全國門檻 ≤300m 滿分 → 2000m 歸零）
 *   ＋公車／台鐵／轉運站／高鐵／單車加分。
 * - 無捷運城市（busPrimary）：公車站距離衰減為主分（全國門檻 ≤100m 滿分 → 1000m 歸零）
 *   ＋台鐵／轉運站／高鐵／單車加分。
 * - 主分量測缺失但其他運具量測存在時，主分以 0 計、加分照給（任一運具存在即可計分）；
 *   六運具皆無量測才回傳未計分（points null）。
 * thresholds 為縣市分數門檻（預設全國門檻）；加分級距不校正。
 */
export function transitFactorPoints(
  transit: LivabilityMeasurements['transit'],
  thresholds: ScoreThresholds = NATIONAL_SCORE_THRESHOLDS,
): { points: number | null; bonuses: TransitBonuses } {
  const bonuses = transitBonuses(transit);
  if (!transit || !hasAnyTransitMeasurement(transit)) return { points: null, bonuses };
  const base = transit.busPrimary === true
    ? (transit.busDistanceM === null
      ? 0
      : linearDecayPoints(transit.busDistanceM, thresholds.transitBus.fullAtM, thresholds.transitBus.zeroAtM))
    : (transit.mrtDistanceM === null
      ? 0
      : linearDecayPoints(transit.mrtDistanceM, thresholds.transitMrt.fullAtM, thresholds.transitMrt.zeroAtM));
  return { points: Math.min(100, base + bonuses.total), bonuses };
}

/**
 * 交通（有捷運城市相容入口）：捷運衰減＋公車加分。
 * 2026-12-11 起捷運量測缺失但公車量測存在時仍計分（主分 0＋公車加分），
 * 不再整項未計分；兩者皆無才回傳 null。
 */
export function transitPoints(
  mrtDistanceM: number | null,
  busDistanceM: number | null,
  thresholds: ScoreThresholds = NATIONAL_SCORE_THRESHOLDS,
): { points: number | null; busBonus: number } {
  const busBonus = busStationBonus(busDistanceM);
  if (mrtDistanceM === null && busDistanceM === null) return { points: null, busBonus: 0 };
  const base = mrtDistanceM === null
    ? 0
    : linearDecayPoints(mrtDistanceM, thresholds.transitMrt.fullAtM, thresholds.transitMrt.zeroAtM);
  return { points: Math.min(100, base + busBonus), busBonus };
}

/**
 * 交通備援（無捷運城市相容入口）：公車衰減主分＋台鐵加分，上限 100。
 * 公車與台鐵皆無量測時回傳未計分（points null）。
 */
export function busPrimaryTransitPoints(
  busDistanceM: number | null,
  railDistanceM: number | null,
  thresholds: ScoreThresholds = NATIONAL_SCORE_THRESHOLDS,
): { points: number | null; railBonus: number } {
  if (busDistanceM === null && railDistanceM === null) return { points: null, railBonus: 0 };
  const railBonus = railStationBonus(railDistanceM);
  const base = busDistanceM === null
    ? 0
    : linearDecayPoints(busDistanceM, thresholds.transitBus.fullAtM, thresholds.transitBus.zeroAtM);
  return { points: Math.min(100, base + railBonus), railBonus };
}

/**
 * 生活機能：500m 內超商／超市／市場家數飽和曲線（級距制）。
 * 原確認曲線（≥5 家滿分）經 2026-12-08 全臺北 6,724 棟實測校正後廢棄：
 * 商店家數 P10 即達 6 家，原曲線會讓九成建物同為 100 分、失去鑑別度，
 * 故依實測分布（P10=6、P25=11、P50=19、P75=26、P90=33）改為下列級距（理由詳 design.md 3.1 決策紀錄）。
 */
export const LIVING_COUNT_BANDS: readonly CountBand[] = NATIONAL_SCORE_THRESHOLDS.livingBands;

export function livingPoints(
  storeCount500: number,
  bands: readonly CountBand[] = NATIONAL_SCORE_THRESHOLDS.livingBands,
): number {
  for (const band of bands) {
    if (storeCount500 <= band.maxCount) return band.points;
  }
  return 100;
}

/**
 * 醫療：醫院以完整線性衰減（≤500m 滿分 → 3000m 歸零）計分；
 * 診所距離衰減後以 85% 折算；取兩者高者（醫院權重高於診所）。
 */
export function medicalPoints(
  hospitalDistanceM: number | null,
  clinicDistanceM: number | null,
  thresholds: ScoreThresholds = NATIONAL_SCORE_THRESHOLDS,
): number | null {
  const { fullAtM, zeroAtM, clinicFactor } = thresholds.medical;
  const candidates: number[] = [];
  if (hospitalDistanceM !== null) candidates.push(linearDecayPoints(hospitalDistanceM, fullAtM, zeroAtM));
  if (clinicDistanceM !== null) candidates.push(linearDecayPoints(clinicDistanceM, fullAtM, zeroAtM) * clinicFactor);
  if (candidates.length === 0) return null;
  return Math.max(...candidates);
}

/**
 * 公園家數飽和曲線（800m 內，級距制）。
 * 原曲線（≥4 處滿分）經 2026-12-08 實測校正後廢棄：800m 內公園數 P10 即達 6 處，
 * 原曲線同樣失去鑑別度，依實測分布（P10=6、P50=13、P90=19）改為下列級距。
 */
export const PARK_COUNT_BANDS: readonly CountBand[] = NATIONAL_SCORE_THRESHOLDS.parkCountBands;

export function parkCountPoints(
  count800: number,
  bands: readonly CountBand[] = NATIONAL_SCORE_THRESHOLDS.parkCountBands,
): number {
  for (const band of bands) {
    if (count800 <= band.maxCount) return band.points;
  }
  return 100;
}

/**
 * 公園：最近公園距離衰減與 800m 內家數各半。
 * 距離門檻經實測校正：原 ≤300m 滿分 → 1500m 歸零，因最近公園距離 P90 僅 316m、
 * 九成建物距離分數近滿分，改為 ≤150m 滿分 → 1000m 歸零（理由詳 design.md 3.1 決策紀錄）。
 */
export function parkPoints(
  nearestDistanceM: number | null,
  count800: number,
  thresholds: ScoreThresholds = NATIONAL_SCORE_THRESHOLDS,
): number | null {
  if (nearestDistanceM === null) return null;
  const { fullAtM, zeroAtM } = thresholds.parkDistance;
  return 0.5 * linearDecayPoints(nearestDistanceM, fullAtM, zeroAtM)
    + 0.5 * parkCountPoints(count800, thresholds.parkCountBands);
}

/** 淹水深度加扣：最小深度 ≥200cm +4、≥100cm +3、≥50cm +2、≥30cm +1、其餘 +0。 */
export function floodDepthBonus(minDepthCm: number): number {
  if (minDepthCm >= 200) return 4;
  if (minDepthCm >= 100) return 3;
  if (minDepthCm >= 50) return 2;
  if (minDepthCm >= 30) return 1;
  return 0;
}

/** 淹水情境基礎扣分（取最嚴重一筆，不累加；含深度加扣後上限 20）。 */
export const FLOOD_SCENARIO_BASE_DEDUCTION: Readonly<Record<string, number>> = {
  '78.8mm': 8,
  '100mm': 12,
  '130mm': 16,
  // 水利署第三代（資料集 25766）24 小時累積雨量情境：沿用同一扣分梯度並延伸一級，
  // 最嚴峻情境 24h650 觸及自然災害扣分上限 20 分（深度加成另計、總扣分仍封頂 20）。
  '24h200': 8,
  '24h350': 12,
  '24h500': 16,
  '24h650': 20,
};

/**
 * 淹水情境顯示標籤：臺北為時雨量（mm/h）口徑、第三代為 24 小時累積雨量（mm）口徑，
 * 兩者定義不同、不可混用同一後綴。
 */
export function floodScenarioDisplayLabel(scenario: string): string {
  const gen3 = /^24h(\d+)$/.exec(scenario);
  if (gen3) return `24 小時累積雨量 ${gen3[1]} mm 情境`;
  return `${scenario}/h 情境`;
}

export function floodDeduction(scenario: string | null, minDepthCm: number | null): number {
  if (scenario === null) return 0;
  const base = FLOOD_SCENARIO_BASE_DEDUCTION[scenario] ?? 0;
  const bonus = minDepthCm === null ? 0 : floodDepthBonus(minDepthCm);
  return Math.min(20, base + bonus);
}

/** 自然災害扣分共用上限（淹水＋四種災害合計，2026-12-10 Barry 拍板）。 */
export const HAZARD_MAX_DEDUCTION = 20;

export type HazardLevel = 'high' | 'medium' | 'low';

/** 活動斷層：距斷層線 ≤100m −8、≤300m −4、≤500m −1、>500m 0（不分第一／二類，只看距離）。 */
export function faultDeduction(distanceM: number | null | undefined): number {
  if (distanceM === null || distanceM === undefined || !Number.isFinite(distanceM)) return 0;
  if (distanceM <= 100) return 8;
  if (distanceM <= 300) return 4;
  if (distanceM <= 500) return 1;
  return 0;
}

/** 土壤液化：高潛勢 −8、中潛勢 −4、低潛勢 −1、無潛勢／無資料 0。 */
export function liquefactionDeduction(level: HazardLevel | 'none' | null | undefined): number {
  if (level === 'high') return 8;
  if (level === 'medium') return 4;
  if (level === 'low') return 1;
  return 0;
}

/** 土石流：落在影響範圍面內，Risk 高 −8、中 −4、低 −1；面外 0。 */
export function debrisFlowDeduction(risk: HazardLevel | null | undefined): number {
  if (risk === 'high') return 8;
  if (risk === 'medium') return 4;
  if (risk === 'low') return 1;
  return 0;
}

/** 山崩與地滑地質敏感區：區內 −6、區外 0。 */
export function sensitiveLandslideDeduction(inside: boolean | undefined): number {
  return inside === true ? 6 : 0;
}

export type HazardDeductionParts = {
  flood: number;
  fault: number;
  liquefaction: number;
  debrisFlow: number;
  sensitive: number;
};

/** 由量測分項換算各災害扣分（舊版量測缺新欄位時各分項為 0，僅淹水計分，與舊行為一致）。 */
export function hazardDeductionParts(hazard: LivabilityMeasurements['hazard']): HazardDeductionParts {
  if (!hazard) return { flood: 0, fault: 0, liquefaction: 0, debrisFlow: 0, sensitive: 0 };
  return {
    flood: floodDeduction(hazard.worstScenario, hazard.minDepthCm),
    fault: faultDeduction(hazard.faultDistanceM ?? null),
    liquefaction: liquefactionDeduction(hazard.liquefactionLevel ?? null),
    debrisFlow: debrisFlowDeduction(hazard.debrisFlowRisk ?? null),
    sensitive: sensitiveLandslideDeduction(hazard.sensitiveLandslide),
  };
}

/** 自然災害總扣分：五項相加後以共用上限 20 封頂。 */
export function totalHazardDeduction(hazard: LivabilityMeasurements['hazard']): number {
  const parts = hazardDeductionParts(hazard);
  return Math.min(
    HAZARD_MAX_DEDUCTION,
    parts.flood + parts.fault + parts.liquefaction + parts.debrisFlow + parts.sensitive,
  );
}

function formatHazardDistance(distanceM: number): string {
  if (distanceM < 1000) return `約 ${Math.round(distanceM)} 公尺`;
  return `約 ${(distanceM / 1000).toFixed(1)} 公里`;
}

const LIQUEFACTION_LEVEL_LABEL: Record<HazardLevel | 'none', string> = {
  high: '高潛勢',
  medium: '中潛勢',
  low: '低潛勢',
  none: '無潛勢',
};

const DEBRIS_FLOW_RISK_LABEL: Record<HazardLevel, string> = {
  high: '高風險',
  medium: '中風險',
  low: '低風險',
};

/**
 * 自然災害扣分明細（檢視面板展開顯示；每種災害一條，寫明扣幾分與距離／等級，
 * 無資料者誠實標示「無資料」、不扣分，不可補零假裝量過）。
 */
export function buildHazardDetail(hazard: LivabilityMeasurements['hazard']): string {
  const parts = hazardDeductionParts(hazard);
  const lines: string[] = [];
  if (hazard.floodScored === false) {
    lines.push('淹水：資料未提供，未計分');
  } else if (hazard.worstScenario) {
    lines.push(parts.flood > 0
      ? `淹水扣 ${parts.flood} 分（${floodScenarioDisplayLabel(hazard.worstScenario)}${hazard.depthLevel ? `，${hazard.depthLevel}` : ''}）`
      : '淹水：位於模擬範圍內但未達扣分門檻');
  } else {
    lines.push('淹水：不在淹水模擬範圍內，不扣分');
  }
  const faultDistance = hazard.faultDistanceM ?? null;
  if (faultDistance === null) {
    lines.push('活動斷層：資料未提供，未計分');
  } else if (parts.fault > 0) {
    lines.push(`活動斷層扣 ${parts.fault} 分（最近斷層線${formatHazardDistance(faultDistance)}）`);
  } else {
    lines.push(`活動斷層：不扣分（最近斷層線${formatHazardDistance(faultDistance)}，超過 500 公尺）`);
  }
  if (!hazard.liquefactionScored) {
    lines.push('土壤液化：無資料（不在分析範圍內或圖資未提供），未計分');
  } else if (hazard.liquefactionLevel === 'none') {
    lines.push('土壤液化：無潛勢，不扣分');
  } else if (hazard.liquefactionLevel) {
    lines.push(`土壤液化扣 ${parts.liquefaction} 分（${LIQUEFACTION_LEVEL_LABEL[hazard.liquefactionLevel]}）`);
  } else {
    lines.push('土壤液化：無資料（不在分析範圍內），未計分');
  }
  if (hazard.debrisFlowScored !== true) {
    lines.push('土石流：資料未提供，未計分');
  } else if (hazard.debrisFlowRisk) {
    lines.push(`土石流扣 ${parts.debrisFlow} 分（${DEBRIS_FLOW_RISK_LABEL[hazard.debrisFlowRisk]}，落在影響範圍內）`);
  } else {
    lines.push('土石流：不在影響範圍內，不扣分');
  }
  if (hazard.sensitiveScored !== true) {
    lines.push('地質敏感區：資料未提供，未計分');
  } else if (hazard.sensitiveLandslide === true) {
    lines.push('地質敏感區：位於山崩與地滑敏感區內，扣 6 分');
  } else {
    lines.push('地質敏感區：不在山崩與地滑敏感區內，不扣分');
  }
  const total = totalHazardDeduction(hazard);
  const rawSum = parts.flood + parts.fault + parts.liquefaction + parts.debrisFlow + parts.sensitive;
  if (total > 0) {
    lines.push(rawSum > HAZARD_MAX_DEDUCTION
      ? `合計扣 ${total} 分（原始合計 ${rawSum} 分，已達淹水＋四種災害共用上限 20 分）`
      : `合計扣 ${total} 分（淹水＋四種災害共用上限 20 分）`);
  }
  return lines.join('；');
}

/**
 * 條件找房選取理由用的災害精簡摘要（有扣分或液化無資料時回傳，否則 null）。
 * 格式例：`災害扣 12 分（淹水 −8、斷層 −4）`、`液化無資料`。
 */
export function formatHazardSummary(hazard: LivabilityMeasurements['hazard']): string | null {
  const parts = hazardDeductionParts(hazard);
  const total = totalHazardDeduction(hazard);
  const rawSum = parts.flood + parts.fault + parts.liquefaction + parts.debrisFlow + parts.sensitive;
  const items: string[] = [];
  if (parts.flood > 0) items.push(`淹水 −${parts.flood}`);
  if (parts.fault > 0) items.push(`斷層 −${parts.fault}`);
  if (parts.liquefaction > 0 && hazard.liquefactionLevel) {
    items.push(`液化${LIQUEFACTION_LEVEL_LABEL[hazard.liquefactionLevel]} −${parts.liquefaction}`);
  }
  if (parts.debrisFlow > 0 && hazard.debrisFlowRisk) {
    items.push(`土石流${DEBRIS_FLOW_RISK_LABEL[hazard.debrisFlowRisk]} −${parts.debrisFlow}`);
  }
  if (parts.sensitive > 0) items.push(`敏感區 −${parts.sensitive}`);
  if (!hazard.liquefactionScored) items.push('液化無資料');
  if (total > 0) {
    return `災害扣 ${total} 分（${items.join('、')}）${rawSum > HAZARD_MAX_DEDUCTION ? '，已達上限' : ''}`;
  }
  if (items.length > 0) return items.join('、');
  return null;
}

/** 一行原因用距離短格式（「250 公尺」「1.2 公里」；null＝無資料）。 */
export function formatDistanceShort(distanceM: number | null): string | null {
  if (distanceM === null || !Number.isFinite(distanceM)) return null;
  if (distanceM < 1000) return `${Math.round(distanceM)} 公尺`;
  return `${(distanceM / 1000).toFixed(1)} 公里`;
}

/**
 * 加分面向一行原因（檢視面板重寫，2026-12-10 八題共識 Q1／Q3）：
 * 只陳述量測事實（最近設施、距離、家數），不重述計分規則——規則集中在設定頁「評分方式」。
 * 災害／嫌惡面向不走此函式（見 buildHazardSubLines／buildNimbyReason）。
 */
export function buildFactorReason(
  key: LivabilityFactorKey,
  measurements: LivabilityMeasurements,
): string | null {
  if (!measurements) return null;
  if (key === 'transit') {
    const t = measurements.transit;
    if (!t) return null;
    const bonuses = transitBonuses(t);
    const parts: string[] = [];
    // 主分運具：有捷運城市報捷運出入口、無捷運城市報公車站；主分量測缺失時不報主分。
    if (t.busPrimary === true) {
      if (t.busDistanceM !== null) {
        parts.push(`最近公車站約 ${formatDistanceShort(t.busDistanceM)}`);
      }
    } else if (t.mrtDistanceM !== null) {
      const name = t.mrtNearestName ? `「${t.mrtNearestName}」` : '';
      parts.push(`最近捷運出入口${name}約 ${formatDistanceShort(t.mrtDistanceM)}`);
    }
    // 加分運具：有加分才報（距離＋加幾分），無加分不佔一行原因篇幅。
    const bonusPart = (
      label: string,
      name: string | null | undefined,
      distanceM: number | null | undefined,
      bonus: number,
    ): void => {
      if (bonus <= 0 || distanceM === null || distanceM === undefined) return;
      const named = name ? `「${name}」` : '';
      parts.push(`${label}${named} ${formatDistanceShort(distanceM)}內，加 ${bonus} 分`);
    };
    if (t.busPrimary !== true) bonusPart('公車站', null, t.busDistanceM, bonuses.bus);
    bonusPart('台鐵站', t.railNearestName, t.railDistanceM, bonuses.rail);
    bonusPart('轉運站', t.transferNearestName, t.transferDistanceM, bonuses.transfer);
    bonusPart('高鐵站', t.hsrNearestName, t.hsrDistanceM, bonuses.hsr);
    bonusPart('YouBike 站', t.youbikeNearestName, t.youbikeDistanceM, bonuses.youbike);
    // 主分與加分皆無可報時，報最近的已量測運具距離（誠實呈現，不假裝未量測）。
    if (parts.length === 0) {
      const nearest: [string, string | null | undefined, number | null | undefined][] = [
        ['台鐵站', t.railNearestName, t.railDistanceM],
        ['轉運站', t.transferNearestName, t.transferDistanceM],
        ['高鐵站', t.hsrNearestName, t.hsrDistanceM],
        ['YouBike 站', t.youbikeNearestName, t.youbikeDistanceM],
        ['公車站', t.busNearestName, t.busDistanceM],
      ];
      for (const [label, name, distanceM] of nearest) {
        if (distanceM !== null && distanceM !== undefined) {
          const named = name ? `「${name}」` : '';
          parts.push(`最近${label}${named}約 ${formatDistanceShort(distanceM)}`);
          break;
        }
      }
    }
    return parts.length > 0 ? parts.join('；') : null;
  }
  if (key === 'living') {
    if (!measurements.living) return null;
    return `500 公尺內超商／超市／市場共 ${measurements.living.storeCount500} 家`;
  }
  if (key === 'medical') {
    const med = measurements.medical;
    if (!med) return null;
    if (med.nearestDistanceM === null) return null;
    const name = med.nearestName ? `「${med.nearestName}」` : '';
    if (med.nearestKind === 'hospital') return `最近醫院${name}約 ${formatDistanceShort(med.nearestDistanceM)}`;
    if (med.nearestKind === 'clinic') return `最近診所${name}約 ${formatDistanceShort(med.nearestDistanceM)}`;
    return `最近醫療設施${name}約 ${formatDistanceShort(med.nearestDistanceM)}`;
  }
  if (key === 'park') {
    const p = measurements.park;
    if (!p) return null;
    if (p.nearestDistanceM === null) return null;
    const name = p.nearestName ? `「${p.nearestName}」` : '';
    return `最近公園${name}約 ${formatDistanceShort(p.nearestDistanceM)}；800 公尺內共 ${p.count800} 處`;
  }
  return null;
}

export type HazardSubLine = {
  id: 'flood' | 'fault' | 'liquefaction' | 'debrisFlow' | 'sensitive';
  label: string;
  deduction: number;
  /** 一行原因（距離／等級／是否在範圍內）；無資料者 reason 為「無資料」相關短句。 */
  reason: string;
  /** 無資料：誠實標示、不扣分，不可補零假裝量過。 */
  noData: boolean;
};

/**
 * 自然災害五子項各一行（檢視面板重寫，2026-12-10 八題共識 Q4）：
 * 有扣分的子項各列一行（例「土壤液化 −4：中潛勢」），0 分者由面板合併成一句帶過；
 * 無資料者標 noData，面板合併行如實註明，不可補零。
 */
export function buildHazardSubLines(hazard: LivabilityMeasurements['hazard']): HazardSubLine[] {
  if (!hazard) return [];
  const parts = hazardDeductionParts(hazard);
  const lines: HazardSubLine[] = [];
  if (hazard.floodScored === false) {
    lines.push({ id: 'flood', label: '淹水', deduction: 0, reason: '資料未提供', noData: true });
  } else if (hazard.worstScenario) {
    lines.push({
      id: 'flood',
      label: '淹水',
      deduction: parts.flood,
      reason: `${floodScenarioDisplayLabel(hazard.worstScenario)}${hazard.depthLevel ? `（${hazard.depthLevel}）` : ''}`,
      noData: false,
    });
  } else {
    lines.push({ id: 'flood', label: '淹水', deduction: 0, reason: '不在淹水模擬範圍內', noData: false });
  }
  const faultDistance = hazard.faultDistanceM ?? null;
  if (faultDistance === null) {
    lines.push({ id: 'fault', label: '活動斷層', deduction: 0, reason: '資料未提供', noData: true });
  } else {
    lines.push({
      id: 'fault',
      label: '活動斷層',
      deduction: parts.fault,
      reason: parts.fault > 0
        ? `最近斷層線約 ${formatDistanceShort(faultDistance)}`
        : `最近斷層線約 ${formatDistanceShort(faultDistance)}，超過 500 公尺`,
      noData: false,
    });
  }
  if (!hazard.liquefactionScored || hazard.liquefactionLevel === null || hazard.liquefactionLevel === undefined) {
    lines.push({ id: 'liquefaction', label: '土壤液化', deduction: 0, reason: '無資料', noData: true });
  } else if (hazard.liquefactionLevel === 'none') {
    lines.push({ id: 'liquefaction', label: '土壤液化', deduction: 0, reason: '無潛勢', noData: false });
  } else {
    lines.push({
      id: 'liquefaction',
      label: '土壤液化',
      deduction: parts.liquefaction,
      reason: LIQUEFACTION_LEVEL_LABEL[hazard.liquefactionLevel],
      noData: false,
    });
  }
  if (hazard.debrisFlowScored !== true) {
    lines.push({ id: 'debrisFlow', label: '土石流', deduction: 0, reason: '資料未提供', noData: true });
  } else if (hazard.debrisFlowRisk) {
    lines.push({
      id: 'debrisFlow',
      label: '土石流',
      deduction: parts.debrisFlow,
      reason: `${DEBRIS_FLOW_RISK_LABEL[hazard.debrisFlowRisk]}，落在影響範圍內`,
      noData: false,
    });
  } else {
    lines.push({ id: 'debrisFlow', label: '土石流', deduction: 0, reason: '不在影響範圍內', noData: false });
  }
  if (hazard.sensitiveScored !== true) {
    lines.push({ id: 'sensitive', label: '地質敏感區', deduction: 0, reason: '資料未提供', noData: true });
  } else if (hazard.sensitiveLandslide === true) {
    lines.push({ id: 'sensitive', label: '地質敏感區', deduction: parts.sensitive, reason: '位於山崩與地滑敏感區內', noData: false });
  } else {
    lines.push({ id: 'sensitive', label: '地質敏感區', deduction: 0, reason: '不在山崩與地滑敏感區內', noData: false });
  }
  return lines;
}

/**
 * 災害 0 分合併行原因（檢視面板重寫，2026-12-10 八題共識 Q4）：
 * 例「斷層、土石流、地質敏感區皆無影響」「斷層、土石流皆無影響（土壤液化無資料）」。
 * 全數無資料時回傳 null，由面板改以「未計分」行呈現，不可寫 0 分假裝量過。
 */
export function buildHazardZeroReason(lines: readonly HazardSubLine[]): string | null {
  const zero = lines.filter((l) => !l.noData && l.deduction === 0);
  const noData = lines.filter((l) => l.noData);
  if (zero.length === 0) return null;
  const base = `${zero.map((l) => l.label).join('、')}皆無影響`;
  return noData.length > 0 ? `${base}（${noData.map((l) => l.label).join('、')}無資料）` : base;
}

/** 結論卡災害原因：有扣分的子項以「標籤：原因」串起，例「淹水：24 小時累積雨量 650 mm 情境、土壤液化：中潛勢」。 */
export function buildHazardContributingReasons(hazard: LivabilityMeasurements['hazard']): string | null {
  if (!hazard) return null;
  const contributing = buildHazardSubLines(hazard).filter((l) => !l.noData && l.deduction > 0);
  if (contributing.length === 0) return null;
  return contributing.map((l) => `${l.label}：${l.reason}`).join('、');
}

/**
 * 嫌惡設施一行原因（檢視面板重寫，2026-12-10 八題共識 Q1／Q4）：
 * 有扣分時報貢獻組（單組報設施名、多組報各組距離）；0 分時報最近設施距離與不扣分原因；
 * 寺廟預設不列入時如實附註；無量測時回傳 null（面板顯示「未計分」）。
 */
export function buildNimbyReason(
  nimby: LivabilityMeasurements['nimby'],
  includeTemple: boolean,
): string | null {
  if (!nimby) return null;
  const groups = nimbyGroupDistances(nimby);
  const stdDed = nimbyDeduction(groups.standardDistanceM);
  const towerDed = nimbyTowerDeduction(groups.towerDistanceM);
  const templeDed = includeTemple ? nimbyTempleDeduction(groups.templeDistanceM) : 0;
  const contributing: { label: string; distanceM: number; kind: 'standard' | 'tower' | 'temple' }[] = [];
  if (stdDed > 0 && groups.standardDistanceM !== null) {
    contributing.push({ label: '標準組', distanceM: groups.standardDistanceM, kind: 'standard' });
  }
  if (towerDed > 0 && groups.towerDistanceM !== null) {
    contributing.push({ label: '高壓電塔', distanceM: groups.towerDistanceM, kind: 'tower' });
  }
  if (templeDed > 0 && groups.templeDistanceM !== null) {
    contributing.push({ label: '寺廟／宮廟', distanceM: groups.templeDistanceM, kind: 'temple' });
  }
  const templeNote = (): string | null => {
    if (includeTemple || groups.templeDistanceM === null || groups.templeDistanceM > 500) return null;
    if (nimbyTempleDeduction(groups.templeDistanceM) <= 0) return null;
    return `寺廟／宮廟最近約 ${formatDistanceShort(groups.templeDistanceM)}，預設不列入計分`;
  };
  if (contributing.length === 1) {
    const only = contributing[0];
    const nearestMatchesGroup = (only.kind === 'tower' && nimby.nearestKind === NIMBY_TOWER_SUBCATEGORY)
      || (only.kind === 'temple' && nimby.nearestKind === NIMBY_TEMPLE_SUBCATEGORY)
      || (only.kind === 'standard' && nimby.nearestKind !== null
        && nimby.nearestKind !== NIMBY_TOWER_SUBCATEGORY && nimby.nearestKind !== NIMBY_TEMPLE_SUBCATEGORY);
    const base = nearestMatchesGroup && nimby.nearestKind
      ? `最近${nimby.nearestKind}約 ${formatDistanceShort(nimby.distanceM)}`
      : `${only.label}最近約 ${formatDistanceShort(only.distanceM)}`;
    const note = templeNote();
    return note && !base.includes('寺廟') ? `${base}；${note}` : base;
  }
  if (contributing.length > 1) {
    return contributing.map((c) => `${c.label}最近約 ${formatDistanceShort(c.distanceM)}`).join('、');
  }
  if (nimby.distanceM !== null && nimby.distanceM <= 500) {
    if (nimby.nearestKind === NIMBY_TEMPLE_SUBCATEGORY && !includeTemple) {
      return `最近寺廟／宮廟約 ${formatDistanceShort(nimby.distanceM)}，預設不列入計分`;
    }
    return `最近${nimby.nearestKind ?? '嫌惡設施'}約 ${formatDistanceShort(nimby.distanceM)}，僅呈現不扣分`;
  }
  if (nimby.distanceM !== null) {
    const base = `最近${nimby.nearestKind ?? '嫌惡設施'}約 ${formatDistanceShort(nimby.distanceM)}，超過 500 公尺不扣分`;
    const note = templeNote();
    return note ? `${base}；${note}` : base;
  }
  return null;
}

/** 計入嫌惡扣分的高壓電塔子類別名稱（與建置端 nimby 圖層 subcategory 一致）。 */
export const NIMBY_TOWER_SUBCATEGORY = '高壓電塔';

/** 嫌惡設施標準級距扣分：最近設施 ≤100m −15、≤300m −8、≤500m −3、>500m 0（緩衝半徑 500m）。 */
export function nimbyDeduction(distanceM: number | null): number {
  if (distanceM === null) return 0;
  if (distanceM <= 100) return 15;
  if (distanceM <= 300) return 8;
  if (distanceM <= 500) return 3;
  return 0;
}

/**
 * 高壓電塔輕級距扣分（2026-12-09 Barry 拍板：電塔不與殯葬等設施同級距）：
 * 最近電塔 ≤100m −8、≤300m −4、≤500m −1、>500m 0。
 */
export function nimbyTowerDeduction(distanceM: number | null): number {
  if (distanceM === null) return 0;
  if (distanceM <= 100) return 8;
  if (distanceM <= 300) return 4;
  if (distanceM <= 500) return 1;
  return 0;
}

/** 計入嫌惡設施圖層的寺廟／宮廟子類別名稱（與建置端 nimby 圖層 subcategory 一致）。 */
export const NIMBY_TEMPLE_SUBCATEGORY = '寺廟／宮廟';

/**
 * 寺廟／宮廟輕級距扣分（2026-12-09 Barry 拍板：級距同高壓電塔組，是否列入由使用者設定決定）：
 * 最近寺廟 ≤100m −8、≤300m −4、≤500m −1、>500m 0。
 * 與電塔函式分開定義，避免日後調整任一組時連動另一組。
 */
export function nimbyTempleDeduction(distanceM: number | null): number {
  if (distanceM === null) return 0;
  if (distanceM <= 100) return 8;
  if (distanceM <= 300) return 4;
  if (distanceM <= 500) return 1;
  return 0;
}

/** 嫌惡設施扣分上限（標準組＋電塔組＋寺廟組合計）。 */
export const NIMBY_MAX_DEDUCTION = 15;

/**
 * 嫌惡設施分組扣分：標準組與電塔組各以該組最近距離查各自級距，兩組相加後以 −15 為上限。
 */
export function nimbyGroupedDeduction(standardDistanceM: number | null, towerDistanceM: number | null): number {
  return Math.min(
    NIMBY_MAX_DEDUCTION,
    nimbyDeduction(standardDistanceM) + nimbyTowerDeduction(towerDistanceM),
  );
}

/**
 * 嫌惡設施三組扣分（列入寺廟／宮廟時）：三組各查各自級距，相加後以 −15 為上限。
 */
export function nimbyGroupedDeductionWithTemple(
  standardDistanceM: number | null,
  towerDistanceM: number | null,
  templeDistanceM: number | null,
): number {
  return Math.min(
    NIMBY_MAX_DEDUCTION,
    nimbyDeduction(standardDistanceM) + nimbyTowerDeduction(towerDistanceM) + nimbyTempleDeduction(templeDistanceM),
  );
}

/**
 * 由量測紀錄取出標準組／電塔組／寺廟組距離。
 * 新版量測直接帶 standardDistanceM／towerDistanceM／templeDistanceM；舊版量測僅有整體最近距離時，
 * 依最近設施類別回推：最近為電塔歸電塔組、為寺廟歸寺廟組，否則歸標準組（其餘組視為無資料）。
 */
export function nimbyGroupDistances(measurements: LivabilityMeasurements['nimby']): {
  standardDistanceM: number | null;
  towerDistanceM: number | null;
  templeDistanceM: number | null;
} {
  if (!measurements) return { standardDistanceM: null, towerDistanceM: null, templeDistanceM: null };
  if (
    measurements.standardDistanceM !== undefined
    || measurements.towerDistanceM !== undefined
    || measurements.templeDistanceM !== undefined
  ) {
    return {
      standardDistanceM: measurements.standardDistanceM ?? null,
      towerDistanceM: measurements.towerDistanceM ?? null,
      templeDistanceM: measurements.templeDistanceM ?? null,
    };
  }
  if (measurements.nearestKind === NIMBY_TOWER_SUBCATEGORY) {
    return { standardDistanceM: null, towerDistanceM: measurements.distanceM, templeDistanceM: null };
  }
  if (measurements.nearestKind === NIMBY_TEMPLE_SUBCATEGORY) {
    return { standardDistanceM: null, towerDistanceM: null, templeDistanceM: measurements.distanceM };
  }
  // 機場與矯正機關僅呈現、不計分（nimby-facilities-expansion 決策 1 方案 A）：舊版量測未分組時
  // 不得回推為標準組，否則 300 公尺機場會被誤算 −8。分組量測（建置端／即時量測）本來就帶分組欄位，不走此分支。
  if (measurements.nearestKind === '機場' || measurements.nearestKind === '矯正機關') {
    return { standardDistanceM: null, towerDistanceM: null, templeDistanceM: null };
  }
  return { standardDistanceM: measurements.distanceM, towerDistanceM: null, templeDistanceM: null };
}

const POSITIVE_KEYS: readonly (keyof LivabilityWeights)[] = ['transit', 'living', 'medical', 'park'];

export type LivabilityPositiveBreakdown = {
  item: LivabilityItem;
  weightPct: number;
  normalizedWeightPct: number;
  weightedContribution: number | null;
};

export type LivabilityDeductionBreakdown = {
  item: LivabilityItem;
  deduction: number | null;
};

export type LivabilityBreakdown = {
  positive: LivabilityPositiveBreakdown[];
  deductions: LivabilityDeductionBreakdown[];
  baseScore: number;
  totalDeduction: number;
  total: number;
};

/**
 * 依面向分數與權重計算總分與完整細項（加分項目權重與加權貢獻、扣分項目、加權小計與總扣分）。
 */
export function computeLivabilityBreakdown(
  items: readonly LivabilityItem[],
  weights: LivabilityWeights,
): LivabilityBreakdown {
  let weightedSum = 0;
  let weightTotal = 0;
  for (const key of POSITIVE_KEYS) {
    const item = items.find((i) => i.key === key);
    if (!item || !item.scored || item.points === null) continue;
    const w = Math.max(0, weights[key] ?? 0);
    weightedSum += item.points * w;
    weightTotal += w;
  }

  const positive: LivabilityPositiveBreakdown[] = [];
  for (const key of POSITIVE_KEYS) {
    const item = items.find((i) => i.key === key);
    if (!item) continue;
    const rawWeight = Math.max(0, weights[key] ?? 0);
    const active = item.scored && item.points !== null && weightTotal > 0;
    const normalizedRatio = active ? rawWeight / weightTotal : 0;
    const normalizedWeightPct = Math.round(normalizedRatio * 1000) / 10;
    const weightedContribution = active && item.points !== null
      ? Math.round(item.points * normalizedRatio * 10) / 10
      : null;
    positive.push({
      item,
      weightPct: rawWeight,
      normalizedWeightPct,
      weightedContribution,
    });
  }

  const deductions: LivabilityDeductionBreakdown[] = [];
  let totalDeduction = 0;
  for (const key of ['hazard', 'nimby'] as const) {
    const item = items.find((i) => i.key === key);
    if (!item) continue;
    const deduction = item.scored && item.points !== null ? Math.max(0, -item.points) : null;
    if (deduction !== null) totalDeduction += deduction;
    deductions.push({ item, deduction });
  }

  const rawBase = weightTotal > 0 ? weightedSum / weightTotal : 0;
  const baseScore = Math.round(rawBase * 10) / 10;
  const total = Math.max(0, Math.min(100, Math.round(rawBase - totalDeduction)));
  return {
    positive,
    deductions,
    baseScore,
    totalDeduction: Math.round(totalDeduction * 10) / 10,
    total,
  };
}

export type LivabilityTooltipSummary = {
  headline: string;
  positiveLine: string;
  deductionLine: string;
  hasDeduction: boolean;
};

/** 產生滑鼠移過建物時顯示的精簡環境參考分數摘要（含總分、得分細項與扣分細項）。 */
export function formatLivabilityTooltipSummary(
  score: BuildingLivabilityScore,
  options: { primaryKind?: 'local' | 'national'; nationalTotal?: number | null } = {},
): LivabilityTooltipSummary {
  const b = computeLivabilityBreakdown(score.items, score.weights);
  const fmt = (v: number): string => String(Math.round(v * 10) / 10);

  const posParts = b.positive.map(({ item }) => {
    const shortLabel = item.key === 'living' ? '生活' : item.label;
    return `${shortLabel} ${item.scored && item.points !== null ? fmt(item.points) : '—'}`;
  });
  const dedParts = b.deductions.map(({ item, deduction }) => {
    const shortLabel = item.key === 'hazard' ? '災害' : '嫌惡';
    if (!item.scored || deduction === null) return `${shortLabel} —`;
    return `${shortLabel} ${deduction > 0 ? `-${fmt(deduction)}` : '0'}`;
  });

  const kindLabel = options.primaryKind === 'local' ? '縣市分數' : '全國分數';
  const nationalNote = options.primaryKind === 'local'
    && typeof options.nationalTotal === 'number'
    ? ` · 全國 ${options.nationalTotal}`
    : '';
  const headline = b.totalDeduction > 0
    ? `環境參考分數（${kindLabel}） ${b.total}（加權 ${fmt(b.baseScore)} − 扣 ${fmt(b.totalDeduction)}${nationalNote}）`
    : `環境參考分數（${kindLabel}） ${b.total}（加權 ${fmt(b.baseScore)} · 無扣分${nationalNote}）`;

  return {
    headline,
    positiveLine: `得分：${posParts.join(' · ')}`,
    deductionLine: `扣分：${dedParts.join(' · ')}`,
    hasDeduction: b.totalDeduction > 0,
  };
}

/**
 * 依面向分數與權重計算總分：加分面向做加權平均（未計分面向排除、權重重新正規化），
 * 再扣扣分面向（points 為負值），結果夾在 0–100 並四捨五入為整數。
 */
export function computeLivabilityTotal(items: readonly LivabilityItem[], weights: LivabilityWeights): number {
  return computeLivabilityBreakdown(items, weights).total;
}

/**
 * 由原始量測組出完整評分物件（建置腳本與前端重算共用同一條公式路徑）。
 * thresholds 預設全國門檻（全國分數）；傳入縣市門檻即得縣市分數物件。
 * 交通加分與嫌惡扣分以公式重算值回填 measurements，保持輸出自洽。
 */
export function buildLivabilityScore(
  measurements: LivabilityMeasurements,
  updatedAt: Partial<Record<LivabilityFactorKey, string | null>>,
  weights: LivabilityWeights = DEFAULT_LIVABILITY_WEIGHTS,
  options: { includeTemple?: boolean; thresholds?: ScoreThresholds; thresholdVersion?: string } = {},
): BuildingLivabilityScore {
  const includeTemple = options.includeTemple ?? false;
  const thresholds = options.thresholds ?? NATIONAL_SCORE_THRESHOLDS;
  const transitMeas = measurements.transit ?? {
    mrtNearestName: null, mrtDistanceM: null, busNearestName: null, busDistanceM: null, busBonus: 0,
  };
  measurements.transit = transitMeas;
  measurements.living ??= { nearestName: null, nearestDistanceM: null, storeCount500: 0 };
  measurements.medical ??= { nearestName: null, nearestKind: null, nearestDistanceM: null, hospitalDistanceM: null, clinicDistanceM: null };
  measurements.park ??= { nearestName: null, nearestDistanceM: null, count800: 0 };
  measurements.nimby ??= { nearestName: null, nearestKind: null, distanceM: null, deduction: 0 };
  measurements.hazard ??= { worstScenario: null, depthLevel: null, minDepthCm: null, deduction: 0, liquefactionScored: false };
  const busPrimary = transitMeas.busPrimary === true;
  const transit = transitFactorPoints(transitMeas, thresholds);
  const bonuses = transit.bonuses;
  // 加分回填（舊量測缺新運具欄位時僅回填既有欄位，不憑空新增量測欄位）
  transitMeas.busBonus = bonuses.bus;
  if (transitMeas.railDistanceM !== undefined) transitMeas.railBonus = bonuses.rail;
  if (transitMeas.hsrDistanceM !== undefined) transitMeas.hsrBonus = bonuses.hsr;
  if (transitMeas.transferDistanceM !== undefined) transitMeas.transferBonus = bonuses.transfer;
  if (transitMeas.youbikeDistanceM !== undefined) transitMeas.youbikeBonus = bonuses.youbike;

  const transitDetail = ((): string | null => {
    const parts: string[] = [];
    if (busPrimary) {
      if (transitMeas.busDistanceM !== null) {
        parts.push(`最近公車站距離 ${Math.round(transitMeas.busDistanceM)} 公尺（無捷運城市以公車為交通主分）`);
      }
    } else if (transitMeas.mrtDistanceM !== null) {
      parts.push(transitMeas.mrtMeasureKind === 'tdx-exit'
        ? `最近捷運出入口「${transitMeas.mrtNearestName ?? '捷運出入口'}」約 ${Math.round(transitMeas.mrtDistanceM)} 公尺（TDX 出入口級量測）`
        : `最近捷運出入口「${transitMeas.mrtNearestName ?? '捷運出入口'}」約 ${Math.round(transitMeas.mrtDistanceM)} 公尺`);
    }
    const bonusDetail = (
      label: string,
      name: string | null | undefined,
      distanceM: number | null | undefined,
      bonus: number,
    ): void => {
      if (bonus <= 0 || distanceM === null || distanceM === undefined) return;
      const named = name ? `「${name}」` : '';
      parts.push(`${label}${named} ${Math.round(distanceM)} 公尺內，加 ${bonus} 分`);
    };
    if (!busPrimary) bonusDetail('公車站', null, transitMeas.busDistanceM, bonuses.bus);
    bonusDetail('台鐵站', transitMeas.railNearestName, transitMeas.railDistanceM, bonuses.rail);
    bonusDetail('轉運站', transitMeas.transferNearestName, transitMeas.transferDistanceM, bonuses.transfer);
    bonusDetail('高鐵站', transitMeas.hsrNearestName, transitMeas.hsrDistanceM, bonuses.hsr);
    bonusDetail('YouBike 站', transitMeas.youbikeNearestName, transitMeas.youbikeDistanceM, bonuses.youbike);
    return parts.length > 0 ? parts.join('；') : null;
  })();

  const living = livingPoints(measurements.living.storeCount500, thresholds.livingBands);
  const medical = medicalPoints(
    measurements.medical.hospitalDistanceM,
    measurements.medical.clinicDistanceM,
    thresholds,
  );
  const park = parkPoints(measurements.park.nearestDistanceM, measurements.park.count800, thresholds);
  const hazardDed = totalHazardDeduction(measurements.hazard);
  const nimbyGroups = nimbyGroupDistances(measurements.nimby);
  const nimbyDedDefault = nimbyGroupedDeduction(nimbyGroups.standardDistanceM, nimbyGroups.towerDistanceM);
  const nimbyDedWithTemple = nimbyGroupedDeductionWithTemple(
    nimbyGroups.standardDistanceM,
    nimbyGroups.towerDistanceM,
    nimbyGroups.templeDistanceM,
  );
  const nimbyDed = includeTemple ? nimbyDedWithTemple : nimbyDedDefault;
  measurements.nimby.deduction = nimbyDed;

  const round1 = (v: number | null): number | null => (v === null ? null : Math.round(v * 10) / 10);
  const transitNearest = ((): { nearest: string | null; distanceM: number | null } => {
    if (busPrimary) {
      return {
        nearest: transitMeas.busNearestName ?? transitMeas.railNearestName ?? null,
        distanceM: transitMeas.busDistanceM ?? transitMeas.railDistanceM ?? null,
      };
    }
    if (transitMeas.mrtDistanceM !== null) {
      return { nearest: transitMeas.mrtNearestName, distanceM: transitMeas.mrtDistanceM };
    }
    // 主分量測缺失：以最近的已量測運具呈現（任一運具存在即可計分）
    const candidates: [string | null | undefined, number | null | undefined][] = [
      [transitMeas.railNearestName, transitMeas.railDistanceM],
      [transitMeas.transferNearestName, transitMeas.transferDistanceM],
      [transitMeas.hsrNearestName, transitMeas.hsrDistanceM],
      [transitMeas.youbikeNearestName, transitMeas.youbikeDistanceM],
      [transitMeas.busNearestName, transitMeas.busDistanceM],
    ];
    for (const [name, distanceM] of candidates) {
      if (distanceM !== null && distanceM !== undefined) return { nearest: name ?? null, distanceM };
    }
    return { nearest: null, distanceM: null };
  })();

  const items: LivabilityItem[] = [
    {
      key: 'transit',
      label: LIVABILITY_FACTOR_LABELS.transit,
      nearest: transitNearest.nearest,
      distanceM: transitNearest.distanceM,
      points: round1(transit.points),
      scored: transit.points !== null,
      detail: transitDetail,
      updatedAt: updatedAt.transit ?? null,
    },
    {
      key: 'living',
      label: LIVABILITY_FACTOR_LABELS.living,
      nearest: measurements.living.nearestName,
      distanceM: measurements.living.nearestDistanceM,
      points: round1(living),
      scored: true,
      detail: `500 公尺內超商／超市／市場共 ${measurements.living.storeCount500} 家`,
      updatedAt: updatedAt.living ?? null,
    },
    {
      key: 'medical',
      label: LIVABILITY_FACTOR_LABELS.medical,
      nearest: measurements.medical.nearestName,
      distanceM: measurements.medical.nearestDistanceM,
      points: round1(medical),
      scored: medical !== null,
      detail: measurements.medical.nearestKind === 'hospital'
        ? '最近為醫院，以完整距離衰減計分'
        : measurements.medical.nearestKind === 'clinic'
          ? '最近為診所，距離衰減後以 85% 折算；若醫院較近則以醫院計分'
          : null,
      updatedAt: updatedAt.medical ?? null,
    },
    {
      key: 'park',
      label: LIVABILITY_FACTOR_LABELS.park,
      nearest: measurements.park.nearestName,
      distanceM: measurements.park.nearestDistanceM,
      points: round1(park),
      scored: park !== null,
      detail: `800 公尺內公園綠地共 ${measurements.park.count800} 處（距離與家數各半計分）`,
      updatedAt: updatedAt.park ?? null,
    },
    {
      key: 'hazard',
      label: LIVABILITY_FACTOR_LABELS.hazard,
      nearest: measurements.hazard.worstScenario
        ? `${floodScenarioDisplayLabel(measurements.hazard.worstScenario)}${measurements.hazard.depthLevel ? `（${measurements.hazard.depthLevel}）` : ''}`
        : null,
      distanceM: null,
      points: hazardDed === 0 ? 0 : -hazardDed,
      scored: true,
      detail: buildHazardDetail(measurements.hazard),
      updatedAt: updatedAt.hazard ?? null,
    },
    {
      key: 'nimby',
      label: LIVABILITY_FACTOR_LABELS.nimby,
      nearest: measurements.nimby.nearestName,
      distanceM: measurements.nimby.distanceM,
      points: nimbyDed === 0 ? 0 : -nimbyDed,
      scored: measurements.nimby.distanceM !== null,
      detail: buildNimbyDetail(measurements.nimby.nearestKind, nimbyGroups.templeDistanceM, includeTemple),
      updatedAt: updatedAt.nimby ?? null,
    },
  ];

  const total = computeLivabilityTotal(items, weights);
  // 另一種總分（切換寺廟列入與否）只差 nimby 單項 points，其餘面向相同，直接換算供雙分數切換。
  const otherDed = includeTemple ? nimbyDedDefault : nimbyDedWithTemple;
  const otherItems = items.map((item) => (
    item.key === 'nimby' ? { ...item, points: otherDed === 0 ? 0 : -otherDed } : item
  ));
  const otherTotal = computeLivabilityTotal(otherItems, weights);

  return {
    score: total,
    scoreWithTemple: includeTemple ? total : otherTotal,
    ...(options.thresholdVersion ? { thresholdVersion: options.thresholdVersion } : {}),
    items,
    measurements,
    weights: { ...weights },
  };
}

/**
 * 由量測直接算總分（輕量路徑，不組明細字串）：篩選、找房、區平均彙總用。
 * thresholds 預設全國門檻；傳入縣市門檻即得縣市總分。與 buildLivabilityScore 同公式。
 */
export function computeScoreTotalFromMeasurements(
  measurements: LivabilityMeasurements,
  options: {
    thresholds?: ScoreThresholds;
    weights?: LivabilityWeights;
    includeTemple?: boolean;
  } = {},
): number {
  const thresholds = options.thresholds ?? NATIONAL_SCORE_THRESHOLDS;
  const weights = options.weights ?? DEFAULT_LIVABILITY_WEIGHTS;
  const transit = transitFactorPoints(measurements.transit, thresholds).points;
  const living = livingPoints(measurements.living?.storeCount500 ?? 0, thresholds.livingBands);
  const medical = medicalPoints(
    measurements.medical?.hospitalDistanceM ?? null,
    measurements.medical?.clinicDistanceM ?? null,
    thresholds,
  );
  const park = parkPoints(measurements.park?.nearestDistanceM ?? null, measurements.park?.count800 ?? 0, thresholds);
  const hazardDed = totalHazardDeduction(measurements.hazard);
  const groups = nimbyGroupDistances(measurements.nimby);
  const nimbyDed = options.includeTemple
    ? nimbyGroupedDeductionWithTemple(groups.standardDistanceM, groups.towerDistanceM, groups.templeDistanceM)
    : nimbyGroupedDeduction(groups.standardDistanceM, groups.towerDistanceM);
  const round1 = (v: number | null): number | null => (v === null ? null : Math.round(v * 10) / 10);
  const items: LivabilityItem[] = [
    { key: 'transit', label: '', nearest: null, distanceM: null, points: round1(transit), scored: transit !== null, detail: null, updatedAt: null },
    { key: 'living', label: '', nearest: null, distanceM: null, points: round1(living), scored: true, detail: null, updatedAt: null },
    { key: 'medical', label: '', nearest: null, distanceM: null, points: round1(medical), scored: medical !== null, detail: null, updatedAt: null },
    { key: 'park', label: '', nearest: null, distanceM: null, points: round1(park), scored: park !== null, detail: null, updatedAt: null },
    { key: 'hazard', label: '', nearest: null, distanceM: null, points: hazardDed === 0 ? 0 : -hazardDed, scored: true, detail: null, updatedAt: null },
    {
      key: 'nimby', label: '', nearest: null, distanceM: null,
      points: nimbyDed === 0 ? 0 : -nimbyDed,
      scored: (measurements.nimby?.distanceM ?? null) !== null, detail: null, updatedAt: null,
    },
  ];
  return computeLivabilityTotal(items, weights);
}

export type ScoreView = {
  /** 主顯示分數物件（預設縣市分數；fallback 時為全國分數）。 */
  primary: BuildingLivabilityScore;
  primaryKind: 'local' | 'national';
  /** 全國總分（同權重、同寺廟設定）。 */
  nationalTotal: number;
  /** 縣市總分；無縣市分數或資料包未更新時為 null。 */
  localTotal: number | null;
  /** 主顯示 fallback 原因：基隆無縣市分數／資料包門檻版本未更新。 */
  fallbackReason: 'no-local-score' | 'bundle-outdated' | null;
};

/**
 * 雙分數顯示解析（2026-12-11 Barry 拍板）：預設顯示縣市分數，
 * 設定開啟後另行顯示全國分數（nationalTotal）；排序、篩選、找房以縣市分數為主。
 * 基隆無縣市分數、或資料包 thresholdVersion 與現行門檻表不一致（舊包）時，
 * 主顯示 fallback 全國分數並標示原因，不以舊量測冒充縣市分數。
 */
export function resolveScoreView(
  raw: BuildingLivabilityScore,
  options: {
    cityId: string | null | undefined;
    includeTemple?: boolean;
    weights?: LivabilityWeights;
  },
): ScoreView {
  const weights = options.weights ?? raw.weights;
  const includeTemple = options.includeTemple ?? false;
  if (!raw.measurements?.transit && !raw.measurements?.living) {
    const total = computeLivabilityBreakdown(raw.items, weights).total;
    return { primary: raw, primaryKind: 'national', nationalTotal: total, localTotal: null, fallbackReason: 'bundle-outdated' };
  }
  const updatedAt: Partial<Record<LivabilityFactorKey, string | null>> = {};
  for (const item of raw.items) updatedAt[item.key] = item.updatedAt;
  const national = buildLivabilityScore(raw.measurements, updatedAt, weights, {
    includeTemple,
    thresholdVersion: raw.thresholdVersion,
  });
  const nationalTotal = computeLivabilityBreakdown(national.items, weights).total;
  const localThresholds = getCityScoreThresholds(options.cityId);
  if (!localThresholds) {
    return { primary: national, primaryKind: 'national', nationalTotal, localTotal: null, fallbackReason: 'no-local-score' };
  }
  if (raw.thresholdVersion !== SCORE_THRESHOLD_VERSION) {
    return { primary: national, primaryKind: 'national', nationalTotal, localTotal: null, fallbackReason: 'bundle-outdated' };
  }
  const local = buildLivabilityScore(raw.measurements, updatedAt, weights, {
    includeTemple,
    thresholds: localThresholds,
    thresholdVersion: raw.thresholdVersion,
  });
  const localTotal = computeLivabilityBreakdown(local.items, weights).total;
  return { primary: local, primaryKind: 'local', nationalTotal, localTotal, fallbackReason: null };
}

/**
 * 排序／篩選用總分（縣市分數為主；基隆或舊包 fallback 全國分數）。
 * 輕量版 resolveScoreView，不組明細物件。
 */
export function primaryScoreTotal(
  raw: BuildingLivabilityScore,
  options: { cityId: string | null | undefined; includeTemple?: boolean },
): number {
  if (!raw.measurements?.transit && !raw.measurements?.living) {
    return options.includeTemple ? (raw.scoreWithTemple ?? raw.score) : raw.score;
  }
  const localThresholds = getCityScoreThresholds(options.cityId);
  const useLocal = localThresholds !== null && raw.thresholdVersion === SCORE_THRESHOLD_VERSION;
  return computeScoreTotalFromMeasurements(raw.measurements, {
    thresholds: useLocal ? localThresholds : NATIONAL_SCORE_THRESHOLDS,
    includeTemple: options.includeTemple ?? false,
  });
}

/** 嫌惡設施面向說明：最近類別＋分組規則；有寺廟量測時附註其距離與目前是否列入計分。 */
function buildNimbyDetail(
  nearestKind: string | null,
  templeDistanceM: number | null,
  includeTemple: boolean,
): string | null {
  const parts: string[] = [];
  if (nearestKind) {
    parts.push(`最近嫌惡設施類別：${nearestKind}（500 公尺內分級扣分；高壓電塔與寺廟／宮廟採輕級距，各組分別計算、合計上限 −15）`);
  }
  if (templeDistanceM !== null) {
    parts.push(includeTemple
      ? `寺廟／宮廟最近約 ${Math.round(templeDistanceM)} 公尺，已依你的設定列入計分`
      : `寺廟／宮廟最近約 ${Math.round(templeDistanceM)} 公尺，預設不列入計分（可於設定開啟）`);
  }
  return parts.length > 0 ? parts.join('；') : null;
}

/**
 * 依使用者設定套用寺廟／宮廟計分偏好：開啟時以同一組量測重組分數物件（items 與總分同步切換），
 * 關閉或舊版資料（無寺廟量測）時原樣回傳。重組走 buildLivabilityScore 同一條公式路徑，
 * 並把 measurements.nimby.deduction 回填為列入寺廟後的扣分，保持輸出自洽。
 */
export function applyTempleNimbyPreference(
  score: BuildingLivabilityScore,
  includeTemple: boolean,
): BuildingLivabilityScore {
  if (!includeTemple) return score;
  if (score.measurements.nimby.templeDistanceM === undefined) return score;
  const updatedAt: Partial<Record<LivabilityFactorKey, string | null>> = {};
  for (const item of score.items) updatedAt[item.key] = item.updatedAt;
  const rebuilt = buildLivabilityScore(score.measurements, updatedAt, score.weights, { includeTemple: true });
  const nimbyItem = rebuilt.items.find((i) => i.key === 'nimby');
  const deduction = nimbyItem?.points ? -nimbyItem.points : 0;
  return {
    ...rebuilt,
    measurements: {
      ...rebuilt.measurements,
      nimby: { ...rebuilt.measurements.nimby, deduction },
    },
  };
}

/** 給分標準白話摘要（供行政區評分模式抽屜與建物明細面板共用，與本檔公式保持一致）。 */
export const LIVABILITY_SCORING_RULES: readonly { label: string; rule: string }[] = [
  {
    label: '交通（預設權重 30%，實佔 37.5%）',
    rule: '捷運、公車、台鐵、轉運站、高鐵、YouBike 全部計入（固定定義）：有捷運城市以最近捷運出入口距離為主分（全國門檻 ≤300m 滿分、2000m 歸零），無捷運城市以公車站距離為主分（≤100m 滿分、1000m 歸零）；加分：公車站 ≤100m +10、≤300m +5（有捷運城市），台鐵站與轉運站 ≤500m +10、≤1000m +5，高鐵站 ≤500m +5、≤1000m +2，YouBike 站 ≤300m +5、≤500m +2；疊加封頂 100。轉運站為 OpenStreetMap 收錄範圍（amenity=bus_station，含客運總站／場站），登錄不完整（三鶯、鳳山、南港東站等未登錄），缺漏處不代表不存在；站點僅計所屬縣市境內設施，跨縣市邊界鄰近站點未計入。',
  },
  {
    label: '生活機能（預設權重 25%，實佔 31.25%）',
    rule: '計 500m 內超商／超市／傳統市場總家數，全國門檻：0 家 0 分、1–4 家 20 分、5–8 家 40 分、9–13 家 60 分、14–20 家 78 分、21–30 家 92 分、≥31 家滿分；縣市分數改用該市校正門檻（見下「全國分數與縣市分數」）。',
  },
  {
    label: '醫療（預設權重 15%，實佔 18.75%）',
    rule: '醫院或診所距離衰減（全國門檻 ≤500m 滿分、3000m 歸零）；診所分數 ×0.85 折算，取兩者較高者；縣市分數改用該市校正門檻。',
  },
  {
    label: '公園（預設權重 10%，實佔 12.5%）',
    rule: '最近距離（全國門檻 ≤150m 滿分、1000m 歸零）與 800m 內處數（≥21 處滿分）各佔一半；縣市分數改用該市校正門檻。',
  },
  {
    label: '全國分數與縣市分數',
    rule: '預設顯示縣市分數：四個加分面向的門檻以該市建物分布等百分位錨定校正（切點落在與臺北市相同的百分位，分數階梯與權重不變），反映在該市內的相對位置；全國分數沿用全國門檻，可跨市比較，於設定開啟「同時顯示全國分數」後一併顯示。排序、篩選、找房以縣市分數為主，跨市找房排序改用全國分數。災害與嫌惡扣分兩種分數相同、不校正。臺北市兩種分數相同；基隆無逐棟資料，僅顯示全國分數。',
  },
  {
    label: '自然災害扣分（上限 −20）',
    rule: '淹水、活動斷層、土壤液化、土石流、地質敏感區五項相加，共用上限 −20：淹水依最嚴重情境扣分（臺北市時雨量 78.8／100／130 mm/h 扣 8／12／16 分；其他縣市水利署第三代 24 小時累積雨量 200／350／500／650 mm 扣 8／12／16／20 分，另依深度加扣最多 4 分）；活動斷層距斷層線 ≤100m −8、≤300m −4、≤500m −1；土壤液化高／中／低潛勢 −8／−4／−1；土石流落在影響範圍內依 Risk 高／中／低 −8／−4／−1；位於山崩與地滑地質敏感區內 −6。液化不在分析範圍內或圖資未提供者標「無資料」、不扣分；土石流面外與敏感區外為無此風險，不扣分。圖資為 1:25,000 初級精度，僅供環境參考，非個案鑑定。',
  },
  {
    label: '嫌惡設施扣分（上限 −15）',
    rule: '分組計算：標準組（加油／加氣站、變電所、殯葬、焚化／廢棄物場、污水處理廠、垃圾掩埋場、瓦斯儲槽／整壓站、納骨塔）最近距離 ≤100m −15、≤300m −8、≤500m −3；高壓電塔組採輕級距 ≤100m −8、≤300m −4、≤500m −1。寺廟／宮廟組同採輕級距，但預設不列入計分，僅在設定開啟「列入嫌惡設施計分」時才扣分。各組相加後合計上限 −15，>500m 不扣分；機場與矯正機關僅呈現、不計分。',
  },
];

/** 常見疑問：為何附近明明有超商，環境參考分數卻偏低。 */
export const LIVABILITY_LOW_SCORE_EXPLANATIONS: readonly string[] = [
  '生活機能不是「有超商就高分」：此項看 500 公尺內超商／超市／市場總家數。縣市分數依該市分布校正門檻，全國分數依臺北市高密度（中位數 19 家）門檻，附近只有 1–4 家時全國口徑此項僅 20 分。',
  '店家點位取自 OpenStreetMap，部分新開幕或非核心區超商可能尚未標記而漏計，可點開建物明細查看實際收錄家數。',
  '總分由交通（佔比最高，以捷運距離為主）、生活、醫療、公園加權平均後再扣災害與嫌惡分；行政區卡片數字為該區所有成交建物的平均值。',
];

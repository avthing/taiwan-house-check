/**
 * 建物生活機能參考分數（Spectra change: livability-categories-score 任務 3.1–3.3）。
 *
 * 公式與門檻為 Barry 於 2026-12-08 確認的決策（紀錄於該 change 的 design.md）：
 * - 加分面向（交通／生活機能／醫療／公園）各 0–100 分，總分 = 加權平均（未計分面向不列入、權重重新正規化）
 *   再扣自然災害與嫌惡設施扣分，夾在 0–100。
 * - 權重可由使用者調整：建置階段輸出各面向原始量測與預設分數，前端以本模組即時重算總分。
 * - 本分數僅為環境參考分數，不是房價預測，也不是適居與否的結論。
 */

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
    /** 台鐵最近站名（僅公車備援模式量測）。 */
    railNearestName?: string | null;
    /** 台鐵最近站距離（公尺，僅公車備援模式量測）。 */
    railDistanceM?: number | null;
    /** 台鐵站加分（由 buildLivabilityScore 公式回填，同 busBonus 慣例）。 */
    railBonus?: number;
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
  /** 以預設權重計算的總分（0–100，整數）；預設不列入寺廟／宮廟扣分。 */
  score: number;
  /**
   * 列入寺廟／宮廟扣分時的總分（同權重，0–100，整數）。
   * 建置端與 buildLivabilityScore 一律預算，使用者於設定開啟後前端直接切換顯示，不重算距離。
   */
  scoreWithTemple?: number;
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

/** 交通：捷運出入口距離衰減（≤300m 滿分 → 2000m 歸零）；公車站 ≤100m +10、≤300m +5，上限 100。 */
export function transitPoints(mrtDistanceM: number | null, busDistanceM: number | null): { points: number | null; busBonus: number } {
  if (mrtDistanceM === null) return { points: null, busBonus: 0 };
  const busBonus = busDistanceM === null ? 0 : busDistanceM <= 100 ? 10 : busDistanceM <= 300 ? 5 : 0;
  return { points: Math.min(100, linearDecayPoints(mrtDistanceM, 300, 2000) + busBonus), busBonus };
}

/** 台鐵站加分（公車備援模式）：≤500m +10、≤1000m +5、超過或無資料 0。 */
export function railStationBonus(railDistanceM: number | null): number {
  if (railDistanceM === null || !Number.isFinite(railDistanceM)) return 0;
  return railDistanceM <= 500 ? 10 : railDistanceM <= 1000 ? 5 : 0;
}

/**
 * 交通備援（無捷運城市：臺南／新竹市／新竹縣／基隆，2026-12-09 Barry 拍板）：
 * 公車站距離衰減為主分（≤100m 滿分 → 1000m 歸零）＋台鐵站加分（≤500m +10、≤1000m +5），上限 100。
 * 公車與台鐵皆無量測時回傳未計分（points null）。
 */
export function busPrimaryTransitPoints(
  busDistanceM: number | null,
  railDistanceM: number | null,
): { points: number | null; railBonus: number } {
  if (busDistanceM === null && railDistanceM === null) return { points: null, railBonus: 0 };
  const railBonus = railStationBonus(railDistanceM);
  const base = busDistanceM === null ? 0 : linearDecayPoints(busDistanceM, 100, 1000);
  return { points: Math.min(100, base + railBonus), railBonus };
}

/**
 * 生活機能：500m 內超商／超市／市場家數飽和曲線（級距制）。
 * 原確認曲線（≥5 家滿分）經 2026-12-08 全臺北 6,724 棟實測校正後廢棄：
 * 商店家數 P10 即達 6 家，原曲線會讓九成建物同為 100 分、失去鑑別度，
 * 故依實測分布（P10=6、P25=11、P50=19、P75=26、P90=33）改為下列級距（理由詳 design.md 3.1 決策紀錄）。
 */
export const LIVING_COUNT_BANDS: readonly { maxCount: number; points: number }[] = [
  { maxCount: 0, points: 0 },
  { maxCount: 4, points: 20 },
  { maxCount: 8, points: 40 },
  { maxCount: 13, points: 60 },
  { maxCount: 20, points: 78 },
  { maxCount: 30, points: 92 },
  { maxCount: Number.POSITIVE_INFINITY, points: 100 },
];

export function livingPoints(storeCount500: number): number {
  for (const band of LIVING_COUNT_BANDS) {
    if (storeCount500 <= band.maxCount) return band.points;
  }
  return 100;
}

/**
 * 醫療：醫院以完整線性衰減（≤500m 滿分 → 3000m 歸零）計分；
 * 診所距離衰減後以 85% 折算；取兩者高者（醫院權重高於診所）。
 */
export function medicalPoints(hospitalDistanceM: number | null, clinicDistanceM: number | null): number | null {
  const candidates: number[] = [];
  if (hospitalDistanceM !== null) candidates.push(linearDecayPoints(hospitalDistanceM, 500, 3000));
  if (clinicDistanceM !== null) candidates.push(linearDecayPoints(clinicDistanceM, 500, 3000) * 0.85);
  if (candidates.length === 0) return null;
  return Math.max(...candidates);
}

/**
 * 公園家數飽和曲線（800m 內，級距制）。
 * 原曲線（≥4 處滿分）經 2026-12-08 實測校正後廢棄：800m 內公園數 P10 即達 6 處，
 * 原曲線同樣失去鑑別度，依實測分布（P10=6、P50=13、P90=19）改為下列級距。
 */
export const PARK_COUNT_BANDS: readonly { maxCount: number; points: number }[] = [
  { maxCount: 0, points: 0 },
  { maxCount: 3, points: 25 },
  { maxCount: 6, points: 45 },
  { maxCount: 10, points: 65 },
  { maxCount: 15, points: 82 },
  { maxCount: 20, points: 92 },
  { maxCount: Number.POSITIVE_INFINITY, points: 100 },
];

export function parkCountPoints(count800: number): number {
  for (const band of PARK_COUNT_BANDS) {
    if (count800 <= band.maxCount) return band.points;
  }
  return 100;
}

/**
 * 公園：最近公園距離衰減與 800m 內家數各半。
 * 距離門檻經實測校正：原 ≤300m 滿分 → 1500m 歸零，因最近公園距離 P90 僅 316m、
 * 九成建物距離分數近滿分，改為 ≤150m 滿分 → 1000m 歸零（理由詳 design.md 3.1 決策紀錄）。
 */
export function parkPoints(nearestDistanceM: number | null, count800: number): number | null {
  if (nearestDistanceM === null) return null;
  return 0.5 * linearDecayPoints(nearestDistanceM, 150, 1000) + 0.5 * parkCountPoints(count800);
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
    if (t.busPrimary === true) {
      const parts: string[] = [];
      if (t.busDistanceM !== null) {
        parts.push(`最近公車站約 ${formatDistanceShort(t.busDistanceM)}`);
      }
      const railDistanceM = t.railDistanceM ?? null;
      if (railDistanceM !== null) {
        const railName = t.railNearestName ? `「${t.railNearestName}」` : '';
        const bonus = railStationBonus(railDistanceM);
        parts.push(bonus > 0
          ? `台鐵站${railName}${formatDistanceShort(railDistanceM)}內，加 ${bonus} 分`
          : `最近台鐵站${railName}約 ${formatDistanceShort(railDistanceM)}`);
      }
      return parts.length > 0 ? parts.join('；') : null;
    }
    if (t.mrtDistanceM === null) return null;
    const name = t.mrtNearestName ? `「${t.mrtNearestName}」` : '';
    const base = `最近捷運出入口${name}約 ${formatDistanceShort(t.mrtDistanceM)}`;
    const busBonus = t.busDistanceM === null ? 0 : t.busDistanceM <= 100 ? 10 : t.busDistanceM <= 300 ? 5 : 0;
    return busBonus > 0 && t.busDistanceM !== null
      ? `${base}；公車站 ${formatDistanceShort(t.busDistanceM)}內，加 ${busBonus} 分`
      : base;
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
export function formatLivabilityTooltipSummary(score: BuildingLivabilityScore): LivabilityTooltipSummary {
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

  const headline = b.totalDeduction > 0
    ? `環境參考分數 ${b.total}（加權 ${fmt(b.baseScore)} − 扣 ${fmt(b.totalDeduction)}）`
    : `環境參考分數 ${b.total}（加權 ${fmt(b.baseScore)} · 無扣分）`;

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

/** 由原始量測組出完整評分物件（建置腳本與前端重算共用同一條公式路徑）。 */
export function buildLivabilityScore(
  measurements: LivabilityMeasurements,
  updatedAt: Partial<Record<LivabilityFactorKey, string | null>>,
  weights: LivabilityWeights = DEFAULT_LIVABILITY_WEIGHTS,
  options: { includeTemple?: boolean } = {},
): BuildingLivabilityScore {
  const includeTemple = options.includeTemple ?? false;
  const transitMeas = measurements.transit;
  const busPrimary = transitMeas.busPrimary === true;
  const busPrimaryResult = busPrimary
    ? busPrimaryTransitPoints(transitMeas.busDistanceM, transitMeas.railDistanceM ?? null)
    : null;
  const transit = busPrimaryResult
    ? { points: busPrimaryResult.points, busBonus: 0 }
    : transitPoints(transitMeas.mrtDistanceM, transitMeas.busDistanceM);
  const transitDetail = ((): string | null => {
    if (busPrimaryResult) {
      const parts: string[] = [];
      if (transitMeas.busDistanceM !== null) {
        parts.push(`最近公車站距離 ${Math.round(transitMeas.busDistanceM)} 公尺（無捷運城市以公車為交通主分）`);
      }
      if ((transitMeas.railDistanceM ?? null) !== null) {
        const railDist = Math.round(transitMeas.railDistanceM!);
        parts.push(busPrimaryResult.railBonus > 0
          ? `台鐵站「${transitMeas.railNearestName ?? '台鐵車站'}」${railDist} 公尺內，加 ${busPrimaryResult.railBonus} 分`
          : `最近台鐵站「${transitMeas.railNearestName ?? '台鐵車站'}」約 ${railDist} 公尺（超過 1,000 公尺不加分）`);
      }
      return parts.length > 0 ? parts.join('；') : null;
    }
    if (transitMeas.mrtMeasureKind === 'tdx-exit' && transitMeas.mrtDistanceM !== null) {
      const base = `最近捷運出入口「${transitMeas.mrtNearestName ?? '捷運出入口'}」約 ${Math.round(transitMeas.mrtDistanceM)} 公尺（TDX 出入口級量測）`;
      return transit.busBonus > 0
        ? `${base}；公車站 ${transitMeas.busDistanceM !== null ? Math.round(transitMeas.busDistanceM) : '—'} 公尺內，加 ${transit.busBonus} 分`
        : base;
    }
    return transit.busBonus > 0
      ? `公車站 ${transitMeas.busDistanceM !== null ? Math.round(transitMeas.busDistanceM) : '—'} 公尺內，加 ${transit.busBonus} 分`
      : null;
  })();
  const living = livingPoints(measurements.living.storeCount500);
  const medical = medicalPoints(measurements.medical.hospitalDistanceM, measurements.medical.clinicDistanceM);
  const park = parkPoints(measurements.park.nearestDistanceM, measurements.park.count800);
  const hazardDed = totalHazardDeduction(measurements.hazard);
  const nimbyGroups = nimbyGroupDistances(measurements.nimby);
  const nimbyDedDefault = nimbyGroupedDeduction(nimbyGroups.standardDistanceM, nimbyGroups.towerDistanceM);
  const nimbyDedWithTemple = nimbyGroupedDeductionWithTemple(
    nimbyGroups.standardDistanceM,
    nimbyGroups.towerDistanceM,
    nimbyGroups.templeDistanceM,
  );
  const nimbyDed = includeTemple ? nimbyDedWithTemple : nimbyDedDefault;

  const round1 = (v: number | null): number | null => (v === null ? null : Math.round(v * 10) / 10);

  const items: LivabilityItem[] = [
    {
      key: 'transit',
      label: LIVABILITY_FACTOR_LABELS.transit,
      nearest: busPrimary
        ? (transitMeas.busNearestName ?? transitMeas.railNearestName ?? null)
        : transitMeas.mrtNearestName,
      distanceM: busPrimary
        ? (transitMeas.busDistanceM ?? transitMeas.railDistanceM ?? null)
        : transitMeas.mrtDistanceM,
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
    items,
    measurements,
    weights: { ...weights },
  };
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
    rule: '最近捷運出口 ≤300m 滿分、2000m 歸零；公車站 ≤100m +10 分、≤300m +5 分（上限 100）。',
  },
  {
    label: '生活機能（預設權重 25%，實佔 31.25%）',
    rule: '計 500m 內超商／超市／傳統市場總家數：0 家 0 分、1–4 家 20 分、5–8 家 40 分、9–13 家 60 分、14–20 家 78 分、21–30 家 92 分、≥31 家滿分。',
  },
  {
    label: '醫療（預設權重 15%，實佔 18.75%）',
    rule: '醫院或診所 ≤500m 滿分、3000m 歸零；診所分數 ×0.85 折算，取兩者較高者。',
  },
  {
    label: '公園（預設權重 10%，實佔 12.5%）',
    rule: '最近距離（≤150m 滿分、1000m 歸零）與 800m 內處數（≥21 處滿分）各佔一半。',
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
  '生活機能不是「有超商就高分」：此項看 500 公尺內超商／超市／市場總家數，並依臺北市高密度（中位數 19 家）校正，附近只有 1–4 家時此項僅 20 分。',
  '店家點位取自 OpenStreetMap，部分新開幕或非核心區超商可能尚未標記而漏計，可點開建物明細查看實際收錄家數。',
  '總分由交通（佔比最高，以捷運距離為主）、生活、醫療、公園加權平均後再扣災害與嫌惡分；行政區卡片數字為該區所有成交建物的平均值。',
];

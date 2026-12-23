import type { BuildingLivabilityScore } from './livabilityScore';
import type { BuildingSchools } from './schoolDistrictTypes';

export type { BuildingLivabilityScore };

export type PriceDisplayMode = 'unit' | 'total';
export type BuildingCategory = 'highrise' | 'midrise' | 'apartment' | 'townhouse' | 'other';
export type AgeTier = 'under10' | '10to20' | '20to30' | 'over30' | 'unknown';
export type BuildingTxInfoTag = '增建' | '陽台外推';

/** 建物現況格局（房、廳、衛的數量）。 */
export type BuildingLayout = { rooms: number; halls: number; baths: number };

export type BuildingTransaction = {
  date: string;
  floor: string;
  totalFloors: number | null;
  buildingType: string;
  buildingCategory: BuildingCategory;
  hasElevator: boolean | null;
  builtYearMonth: string | null;
  totalPriceWan: number;
  unitPriceWan: number;
  areaPing: number | null;
  /**
   * 實價登錄「建物現況格局」。null 代表未填、缺欄或異常值；舊版資料包沒有這個欄位（undefined）。
   * 房為 0 但廳或衛不為 0 的筆數照原值保留（例如開放式），使用端自行歸類。
   */
  layout?: BuildingLayout | null;
  ageYears: number | null;
  hasParking: boolean;
  parkingType: string | null;
  special: boolean;
  tags?: BuildingTxInfoTag[];
};

export type BuildingPointProperties = {
  id: string;
  address: string;
  district: string;
  count: number;
  nonSpecialCount: number;
  avgUnitPriceWan: number | null;
  buildingType: string;
  buildingCategory: BuildingCategory;
  totalFloors: number | null;
  hasElevator: boolean | null;
  /** 實價登錄「有無管理組織」：任一筆交易為「有」即 true；全為「無」為 false；欄位缺失為 null。 */
  hasManagementOrg?: boolean | null;
  builtYearMonth: string | null;
  ageYears: number | null;
  ageTier: AgeTier;
  latest: {
    date: string;
    unitPriceWan: number;
    totalPriceWan: number;
  } | null;
  latestAny?: {
    date: string;
    unitPriceWan: number;
    totalPriceWan: number;
    special: boolean;
  };
  /** 建物生活機能參考分數（建置階段預算後嵌入；無評分資料時缺席）。 */
  livability?: BuildingLivabilityScore;
  /** 國小、國中學區（#64；基隆市與舊資料包沒有這個欄位）。 */
  schools?: BuildingSchools;
  /** 公寓大廈管理委員會名稱（#73；僅雙北與新竹市，報備地址完全相符才有）。 */
  committeeName?: string;
  transactions: BuildingTransaction[];
};

export type BuildingPointFeature = {
  type: 'Feature';
  properties: BuildingPointProperties;
  geometry: {
    type: 'Point';
    coordinates: [number, number];
  };
};

export type BuildingPointsDistrictGeoJson = {
  type: 'FeatureCollection';
  metadata: {
    district: string;
    slug: string;
    period: string;
    buildingCount: number;
    transactionCount: number;
    bbox: [number, number, number, number] | null;
  };
  features: BuildingPointFeature[];
};

export type BuildingPointsDistrictMeta = {
  district: string;
  slug: string;
  dataUrl: string;
  buildingCount: number;
  transactionCount: number;
  bbox: [number, number, number, number] | null;
};

export type BuildingPointsIndex = {
  version: string;
  period: string;
  totalBuildings: number;
  totalTransactions: number;
  maxTransactionsPerBuilding: number;
  specialKeywords: readonly string[];
  districts: BuildingPointsDistrictMeta[];
};

/** 逐棟叢集泡泡開始顯示的縮放層級（含，與區均價卡片淡出門檻 DISTRICT_CARD_MAX_ZOOM=13 對齊）。 */
export const PRICE_POINTS_CLUSTER_MIN_ZOOM = 13;
/** 逐棟 WebGL 建物圖示開始顯示的縮放層級（含，取代叢集）。 */
export const PRICE_POINTS_ICON_MIN_ZOOM = 14.5;
/** 逐棟價格文字標籤開始顯示的縮放層級（含，套用貪婪避讓防重疊）。 */
export const PRICE_POINTS_LABEL_MIN_ZOOM = 16;
/** 舊相容別名。 */
export const PRICE_POINTS_DOT_MIN_ZOOM = PRICE_POINTS_CLUSTER_MIN_ZOOM;
export const PRICE_POINTS_MARKER_MIN_ZOOM = PRICE_POINTS_LABEL_MIN_ZOOM;
/** 視窗內最多同時繪製的 DOM 價格標籤數（經貪婪避讓後之上限）。 */
export const MAX_VISIBLE_BUILDING_MARKERS = 400;

/** 5 種建物型態定義（各自有不同輪廓 SVG，不靠顏色區分）。 */
export const BUILDING_CATEGORY_LIST: readonly {
  id: BuildingCategory;
  shortLabel: string;
  detailLabel: string;
  svgPath: string;
}[] = [
  {
    id: 'highrise',
    shortLabel: '住宅大樓',
    detailLabel: '11層含以上有電梯',
    // 高瘦多層大樓（含屋頂機房與 3×2 窗格）
    svgPath: 'M6 1h4v1.5h1.5V15H4.5V2.5H6V1zm0 3v1.3h1.3V4H6zm2.7 0v1.3H10V4H8.7zM6 6.6v1.3h1.3V6.6H6zm2.7 0v1.3H10V6.6H8.7zM6 9.2v1.3h1.3V9.2H6zm2.7 0v1.3H10V9.2H8.7zM7.2 12v3h1.6v-3H7.2z',
  },
  {
    id: 'midrise',
    shortLabel: '華廈',
    detailLabel: '10層含以下有電梯',
    // 中等高度方正電梯華廈（雙排窗＋中門）
    svgPath: 'M3 4.5h10V15H3V4.5zm1.8 2v1.6h1.8V6.5H4.8zm4.6 0v1.6h1.8V6.5H9.4zM4.8 9.4V11h1.8V9.4H4.8zm4.6 0V11h1.8V9.4H9.4zM7 12.2V15h2v-2.8H7z',
  },
  {
    id: 'apartment',
    shortLabel: '公寓',
    detailLabel: '5樓含以下無電梯',
    // 低矮扁寬舊公寓（女兒牆＋兩層寬窗）
    svgPath: 'M1.5 7.5h13V15h-13V7.5zm0-1.2h13v.9h-13v-.9zM3.2 9.2v1.5h2.2V9.2H3.2zm3.7 0v1.5h2.2V9.2H6.9zm3.7 0v1.5h2.2V9.2h-2.2zM6.8 12.2V15h2.4v-2.8H6.8z',
  },
  {
    id: 'townhouse',
    shortLabel: '透天厝',
    detailLabel: '獨棟透天',
    // 斜屋頂獨棟小房子（三角屋頂＋門窗）
    svgPath: 'M8 2L1.5 7.8h1.8V15h9.4V7.8h1.8L8 2zm-2.8 7h2v2.2h-2V9zm3.6 1.5h2V15h-2v-4.5z',
  },
  {
    id: 'other',
    shortLabel: '其他',
    detailLabel: '其他住宅型態',
    // 通用簡潔建物輪廓
    svgPath: 'M3.5 5.5L8 3.5l4.5 2V15h-9V5.5zm2.2 2.2v1.6h1.6V7.7H5.7zm3 0v1.6h1.6V7.7H8.7zM7 11.5V15h2v-3.5H7z',
  },
] as const;

export const BUILDING_CATEGORY_MAP: Readonly<Record<BuildingCategory, (typeof BUILDING_CATEGORY_LIST)[number]>> = {
  highrise: BUILDING_CATEGORY_LIST[0],
  midrise: BUILDING_CATEGORY_LIST[1],
  apartment: BUILDING_CATEGORY_LIST[2],
  townhouse: BUILDING_CATEGORY_LIST[3],
  other: BUILDING_CATEGORY_LIST[4],
};

/** 5 種屋齡分級（顏色＋外框樣式＋文字標籤，不單靠顏色）。 */
export const AGE_TIER_LIST: readonly {
  id: AgeTier;
  label: string;
  shortTag: string;
  border: string;
  bg: string;
  text: string;
  borderStyle: 'solid' | 'double' | 'dashed';
}[] = [
  { id: 'under10', label: '<10 年（新屋）', shortTag: '新', border: '#059669', bg: '#ecfdf5', text: '#065f46', borderStyle: 'solid' },
  { id: '10to20', label: '10–20 年', shortTag: '10+', border: '#0284c7', bg: '#f0f9ff', text: '#075985', borderStyle: 'solid' },
  { id: '20to30', label: '20–30 年', shortTag: '20+', border: '#d97706', bg: '#fffbeb', text: '#92400e', borderStyle: 'solid' },
  { id: 'over30', label: '≥30 年（老屋）', shortTag: '老', border: '#be123c', bg: '#fff1f2', text: '#9f1239', borderStyle: 'double' },
  { id: 'unknown', label: '屋齡未知', shortTag: '?', border: '#64748b', bg: '#f1f5f9', text: '#475569', borderStyle: 'dashed' },
] as const;

export const AGE_TIER_MAP: Readonly<Record<AgeTier, (typeof AGE_TIER_LIST)[number]>> = {
  under10: AGE_TIER_LIST[0],
  '10to20': AGE_TIER_LIST[1],
  '20to30': AGE_TIER_LIST[2],
  over30: AGE_TIER_LIST[3],
  unknown: AGE_TIER_LIST[4],
};

/** 格式化建築完成年月（民國 YYYMM → 「民國 YY 年 M 月」）。 */
export function formatBuiltYearMonth(ym: string | null): string {
  if (!ym) return '未知';
  const digits = ym.replace(/\D/g, '');
  if (digits.length === 5) {
    const y = Number(digits.slice(0, 3));
    const m = Number(digits.slice(3, 5));
    if (Number.isFinite(y) && Number.isFinite(m) && m >= 1 && m <= 12) {
      return `民國 ${y} 年 ${m} 月`;
    }
  }
  if (digits.length === 3) {
    return `民國 ${Number(digits)} 年`;
  }
  return ym;
}

/** 格式化電梯有無文字。 */
export function formatElevatorLabel(hasElevator: boolean | null): string {
  if (hasElevator === true) return '有電梯';
  if (hasElevator === false) return '無電梯';
  return '未知';
}

/**
 * 建物層級單價 6 級色階（2026-12-11 Barry 指示在地化）：
 * 切點依目前城市已載入建物單價（latest.unitPriceWan，非特殊交易）
 * 的 6 等分位即時計算，圖例、叢集填色、價格標籤共用同一組切點；
 * 切換城市後隨新城市資料載入重算。舊版切點 55–105 萬依臺北
 * 5,537 棟分位寫死，臺南等城市建物全落最低階。
 * 資料未載入（樣本不足）時退回舊切點，僅為載入前過渡。
 */
export const BUILDING_UNIT_PRICE_CUTS = [55, 65, 75, 90, 105] as const;

/** 建物單價 6 級配色（低→高；標籤依切點動態產生）。 */
export const BUILDING_PRICE_TIER_STYLES = [
  { bg: '#e8f5e9', border: '#2e7d32', dot: '#66bb6a', text: '#1b5e20' },
  { bg: '#dcedc8', border: '#558b2f', dot: '#9ccc65', text: '#33691e' },
  { bg: '#f0f4c3', border: '#9e9d24', dot: '#d4e157', text: '#5c5b0b' },
  { bg: '#fff3cd', border: '#d97706', dot: '#ffca28', text: '#7c2d12' },
  { bg: '#ffe0cc', border: '#ea580c', dot: '#ff8a65', text: '#7c2d12' },
  { bg: '#ffcdd2', border: '#c62828', dot: '#e53935', text: '#7f1d1d' },
] as const;

/** 特殊交易（無非特殊單價）灰色樣式。 */
export const BUILDING_SPECIAL_TIER_STYLE = { bg: '#eceff1', border: '#607d8b', dot: '#b0bec5', text: '#37474f' } as const;

export type BuildingPriceTier = {
  label: string;
  bg: string;
  border: string;
  dot: string;
  text: string;
};

export type BuildingPriceTiers = {
  /** 嚴格遞增切點（萬元／坪，整數）；級數＝cuts.length + 1（≤6）。 */
  cuts: readonly number[];
  tiers: readonly BuildingPriceTier[];
  /** 參與計算的建物樣本數。 */
  sampleCount: number;
};

/** 計算在地化切點所需的最少建物樣本；不足時回傳 null（圖例顯示載入提示）。 */
export const BUILDING_PRICE_TIER_MIN_SAMPLE = 30;

function quantileOf(sorted: readonly number[], p: number): number {
  if (sorted.length === 1) return sorted[0];
  const pos = (sorted.length - 1) * p;
  const lo = Math.floor(pos);
  const hi = Math.ceil(pos);
  if (lo === hi) return sorted[lo];
  return sorted[lo] + (sorted[hi] - sorted[lo]) * (pos - lo);
}

/**
 * 由建物單價（萬元／坪）算 6 等分位切點：取整到整數萬、嚴格遞增
 * （四捨五入重複者去除，級數隨之減少，顏色自六色色階等距抽取）。
 * 樣本不足或全同值時 graceful：不足回 null、全同值退化單一級距。
 */
export function computeBuildingPriceTiers(
  values: readonly (number | null | undefined)[],
): BuildingPriceTiers | null {
  const valid = values
    .filter((v): v is number => typeof v === 'number' && Number.isFinite(v) && v > 0)
    .sort((a, b) => a - b);
  if (valid.length < BUILDING_PRICE_TIER_MIN_SAMPLE) return null;

  const distinct = new Set(valid.map((v) => Math.round(v)));
  if (distinct.size === 1) {
    const only = Math.round(valid[0]);
    const style = BUILDING_PRICE_TIER_STYLES[2];
    return { cuts: [], tiers: [{ label: `約 ${only} 萬`, ...style }], sampleCount: valid.length };
  }

  const cuts: number[] = [];
  for (let i = 1; i <= 5; i += 1) {
    const c = Math.round(quantileOf(valid, i / 6));
    if (cuts.length === 0 || c > cuts[cuts.length - 1]) cuts.push(c);
  }
  const tierCount = cuts.length + 1;
  const styleIndex = (i: number) =>
    tierCount === 1 ? 2 : Math.round((i * (BUILDING_PRICE_TIER_STYLES.length - 1)) / (tierCount - 1));
  const tiers: BuildingPriceTier[] = [];
  for (let i = 0; i < tierCount; i += 1) {
    const label = i === 0
      ? `${cuts[0]} 萬以下`
      : i === tierCount - 1
        ? `${cuts[cuts.length - 1]} 萬以上`
        : `${cuts[i - 1]}–${cuts[i]} 萬`;
    tiers.push({ label, ...BUILDING_PRICE_TIER_STYLES[styleIndex(i)] });
  }
  return { cuts, tiers, sampleCount: valid.length };
}

/** 預設（載入前過渡）級距：舊臺北切點，僅在在地化切點未算出前使用。 */
export const BUILDING_PRICE_TIERS: readonly (BuildingPriceTier & { maxExclusive: number })[] =
  BUILDING_PRICE_TIER_STYLES.map((style, i) => ({
    ...style,
    maxExclusive: i < BUILDING_UNIT_PRICE_CUTS.length ? BUILDING_UNIT_PRICE_CUTS[i] : Infinity,
    label: i === 0
      ? `${BUILDING_UNIT_PRICE_CUTS[0]} 萬以下`
      : i === BUILDING_PRICE_TIER_STYLES.length - 1
        ? `${BUILDING_UNIT_PRICE_CUTS[BUILDING_UNIT_PRICE_CUTS.length - 1]} 萬以上`
        : `${BUILDING_UNIT_PRICE_CUTS[i - 1]}–${BUILDING_UNIT_PRICE_CUTS[i]} 萬`,
  }));

/**
 * 依單價（萬元／坪）回傳建物色階配色；tiers 為目前城市在地化級距，
 * 未提供（資料未載入）時退回預設切點。全為特殊交易（null）回傳灰色。
 */
export function getUnitPriceTierStyle(
  unitPriceWan: number | null,
  tiers?: BuildingPriceTiers | null,
): { bg: string; border: string; dot: string; text: string } {
  if (unitPriceWan === null || !Number.isFinite(unitPriceWan)) {
    return { ...BUILDING_SPECIAL_TIER_STYLE };
  }
  const cuts = tiers ? tiers.cuts : BUILDING_UNIT_PRICE_CUTS;
  const styles = tiers ? tiers.tiers : BUILDING_PRICE_TIERS;
  for (let i = 0; i < cuts.length; i += 1) {
    if (unitPriceWan < cuts[i]) return styles[i];
  }
  return styles[styles.length - 1];
}

/**
 * 叢集／未叢集圓點填色表達式（MapLibre step），與圖例共用同一組切點。
 * valueExpr 為單價數值表達式；specialColor 處理由呼叫端 case 包覆。
 */
export function buildingPriceStepExpression(
  tiers: BuildingPriceTiers | null,
  valueExpr: unknown,
): unknown[] {
  const cuts = tiers ? tiers.cuts : BUILDING_UNIT_PRICE_CUTS;
  const styles = tiers ? tiers.tiers : BUILDING_PRICE_TIERS;
  const step: unknown[] = ['step', valueExpr, styles[0].dot];
  cuts.forEach((cut, i) => {
    step.push(cut, styles[i + 1].dot);
  });
  return step;
}

/** 格式化逐棟標記顯示價格文字：全為特殊交易時仍顯示最近一筆價格，加「※」前綴提示。 */
export function formatBuildingMarkerLabel(
  props: BuildingPointProperties,
  mode: PriceDisplayMode,
): string {
  if (props.latest) {
    if (mode === 'total') {
      return `${Math.round(props.latest.totalPriceWan).toLocaleString('zh-TW')} 萬`;
    }
    return `${props.latest.unitPriceWan.toFixed(1)} 萬`;
  }
  const fallback = props.latestAny ?? props.transactions[0];
  if (!fallback) return '※無資料';
  if (mode === 'total') {
    return `※${Math.round(fallback.totalPriceWan).toLocaleString('zh-TW')} 萬`;
  }
  return `※${fallback.unitPriceWan.toFixed(1)} 萬`;
}

/** 格式化樓層顯示（如「5／12 層」）。 */
export function formatFloorWithTotal(floor: string, totalFloors: number | null): string {
  const cleanFloor = floor.trim() || '未知';
  if (totalFloors !== null && Number.isFinite(totalFloors) && totalFloors > 0) {
    return `${cleanFloor}／${totalFloors} 層`;
  }
  return cleanFloor === '未知' || cleanFloor.includes('層') ? cleanFloor : `${cleanFloor} 層`;
}

/** 判斷兩個 [minLng, minLat, maxLng, maxLat] 邊界框是否相交。 */
export function bboxIntersects(
  a: [number, number, number, number],
  b: [number, number, number, number],
): boolean {
  return a[0] <= b[2] && a[2] >= b[0] && a[1] <= b[3] && a[3] >= b[1];
}

/** 篩選視窗內建物並限制數量上限，超過時優先保留距離地圖中心最近者。 */
export function selectVisibleBuildings(
  features: readonly BuildingPointFeature[],
  viewportBbox: [number, number, number, number],
  center: { lng: number; lat: number },
  limit = MAX_VISIBLE_BUILDING_MARKERS,
): BuildingPointFeature[] {
  const [west, south, east, north] = viewportBbox;
  const inView: BuildingPointFeature[] = [];
  for (const f of features) {
    const [lng, lat] = f.geometry.coordinates;
    if (lng >= west && lng <= east && lat >= south && lat <= north) {
      inView.push(f);
    }
  }
  if (inView.length <= limit) return inView;

  inView.sort((a, b) => {
    const da = (a.geometry.coordinates[0] - center.lng) ** 2 + (a.geometry.coordinates[1] - center.lat) ** 2;
    const db = (b.geometry.coordinates[0] - center.lng) ** 2 + (b.geometry.coordinates[1] - center.lat) ** 2;
    return da - db;
  });
  return inView.slice(0, limit);
}

/**
 * 貪婪法標籤避讓（zoom ≥ 16）：依交易筆數由多到少優先放置價格標籤，
 * 與已放置標籤螢幕外框重疊者略過標籤（地圖上仍保留其 WebGL 建物圖示可點擊）。
 */
export function selectNonOverlappingLabelBuildings(
  features: readonly BuildingPointFeature[],
  project: (coords: [number, number]) => { x: number; y: number },
  mode: PriceDisplayMode,
  options: {
    maxLabels?: number;
    paddingPx?: number;
    iconOffsetX?: number;
  } = {},
): BuildingPointFeature[] {
  const maxLabels = options.maxLabels ?? MAX_VISIBLE_BUILDING_MARKERS;
  const pad = options.paddingPx ?? 4;
  const offsetX = options.iconOffsetX ?? 14;

  // 筆數多者優先；同筆數則非特殊優先、單價高者優先
  const ranked = [...features].sort((a, b) => {
    if (b.properties.count !== a.properties.count) return b.properties.count - a.properties.count;
    const aHasLatest = a.properties.latest ? 1 : 0;
    const bHasLatest = b.properties.latest ? 1 : 0;
    if (bHasLatest !== aHasLatest) return bHasLatest - aHasLatest;
    const ap = a.properties.latest?.unitPriceWan ?? a.properties.latestAny?.unitPriceWan ?? 0;
    const bp = b.properties.latest?.unitPriceWan ?? b.properties.latestAny?.unitPriceWan ?? 0;
    return bp - ap;
  });

  const placedBoxes: Array<[number, number, number, number]> = [];
  const accepted: BuildingPointFeature[] = [];

  for (const f of ranked) {
    if (accepted.length >= maxLabels) break;
    const pt = project(f.geometry.coordinates);
    if (!Number.isFinite(pt.x) || !Number.isFinite(pt.y)) continue;

    const label = formatBuildingMarkerLabel(f.properties, mode);
    const estWidth = Math.max(54, label.length * 9 + (f.properties.count > 1 ? 20 : 10));
    const estHeight = 24;
    const x1 = pt.x + offsetX - pad;
    const y1 = pt.y - estHeight / 2 - pad;
    const x2 = pt.x + offsetX + estWidth + pad;
    const y2 = pt.y + estHeight / 2 + pad;

    let overlaps = false;
    for (const box of placedBoxes) {
      if (x1 < box[2] && x2 > box[0] && y1 < box[3] && y2 > box[1]) {
        overlaps = true;
        break;
      }
    }
    if (overlaps) continue;

    placedBoxes.push([x1, y1, x2, y2]);
    accepted.push(f);
  }

  return accepted;
}

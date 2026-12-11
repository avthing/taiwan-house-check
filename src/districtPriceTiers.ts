/**
 * 行政區均價 choropleth 級距（2026-12-11 Barry 指示在地化）：
 * 切點依目前城市各行政區均價（district-price）的五分位分布計算，
 * 圖例標籤與地圖填色表達式共用同一組切點（同一函式產出），
 * 切換城市時由 TaipeiMap 以新城市區均價重算。
 * 舊版切點 65／80／95／110 萬為臺北校正寫死，臺南等城市整片同色。
 */

/** 五級填色（沿用既有五色，低→高）。 */
export const DISTRICT_PRICE_TIER_FILLS: readonly string[] = [
  '#e8f5e9', '#a5d6a7', '#ffe082', '#ffab91', '#e57373',
];

/** 五級圖例邊框色（沿用既有五色，低→高）。 */
export const DISTRICT_PRICE_TIER_BORDERS: readonly string[] = [
  '#81c784', '#66bb6a', '#ffb300', '#f4511e', '#c62828',
];

/** 無樣本行政區填色（沿用既有）。 */
export const DISTRICT_PRICE_NO_SAMPLE_FILL = '#eceff1';

export type DistrictPriceTierItem = {
  label: string;
  color: string;
  border: string;
};

export type DistrictPriceTiers = {
  /** 嚴格遞增的切點（萬元／坪，整數）；級數＝cutoffs.length + 1。 */
  cutoffs: readonly number[];
  /** 圖例項目（低→高），與填色表達式同源。 */
  items: readonly DistrictPriceTierItem[];
};

/** 線性內插分位數（type 7，與常見統計定義一致）。 */
function quantile(sorted: readonly number[], p: number): number {
  if (sorted.length === 1) return sorted[0];
  const pos = (sorted.length - 1) * p;
  const lo = Math.floor(pos);
  const hi = Math.ceil(pos);
  if (lo === hi) return sorted[lo];
  return sorted[lo] + (sorted[hi] - sorted[lo]) * (pos - lo);
}

/**
 * 由各行政區均價（萬元／坪）算五分位切點。
 * - 切點四捨五入到整數萬；四捨五入後重複者去除（級數隨之減少，
 *   行政區少或均價接近的城市不崩潰、切點保持嚴格遞增）。
 * - 級數少於五級時，顏色自五色色階等距抽取（保留低→高對比）。
 * - 無有效值回傳 null（圖例顯示載入提示、填色維持無樣本色）。
 * - 全部同值時退化為單一級距（標籤「約 X 萬」）。
 */
export function computeDistrictPriceTiers(
  values: readonly (number | null | undefined)[],
): DistrictPriceTiers | null {
  const valid = values
    .filter((v): v is number => typeof v === 'number' && Number.isFinite(v) && v > 0)
    .sort((a, b) => a - b);
  if (valid.length === 0) return null;

  const rawCutoffs = [0.2, 0.4, 0.6, 0.8].map((p) => Math.round(quantile(valid, p)));
  const cutoffs: number[] = [];
  for (const c of rawCutoffs) {
    if (cutoffs.length === 0 || c > cutoffs[cutoffs.length - 1]) cutoffs.push(c);
  }
  // 全部同值（或四捨五入後切點與唯一值重合到只剩一個且等於該值）→ 單一級距。
  const distinct = new Set(valid.map((v) => Math.round(v)));
  if (distinct.size === 1) {
    const only = Math.round(valid[0]);
    return {
      cutoffs: [],
      items: [{ label: `約 ${only} 萬`, color: DISTRICT_PRICE_TIER_FILLS[2], border: DISTRICT_PRICE_TIER_BORDERS[2] }],
    };
  }

  const tierCount = cutoffs.length + 1;
  const colorIndex = (i: number) =>
    tierCount === 1 ? 2 : Math.round((i * (DISTRICT_PRICE_TIER_FILLS.length - 1)) / (tierCount - 1));
  const items: DistrictPriceTierItem[] = [];
  for (let i = 0; i < tierCount; i += 1) {
    const label = i === 0
      ? `${cutoffs[0]} 萬以下`
      : i === tierCount - 1
        ? `${cutoffs[cutoffs.length - 1]} 萬以上`
        : `${cutoffs[i - 1]}–${cutoffs[i]} 萬`;
    items.push({
      label,
      color: DISTRICT_PRICE_TIER_FILLS[colorIndex(i)],
      border: DISTRICT_PRICE_TIER_BORDERS[colorIndex(i)],
    });
  }
  return { cutoffs, items };
}

/**
 * 地圖填色表達式（MapLibre expression），與圖例共用同一組切點與顏色。
 * 無樣本（sampleCount 0）維持灰色；tiers 為 null（資料未載入）時全區灰色，
 * 資料到達後由 sync 重新套用表達式。
 */
export function districtPriceFillColorExpression(tiers: DistrictPriceTiers | null): unknown {
  if (!tiers || tiers.items.length === 0) return DISTRICT_PRICE_NO_SAMPLE_FILL;
  if (tiers.cutoffs.length === 0) {
    return [
      'case',
      ['==', ['coalesce', ['get', 'sampleCount'], 0], 0],
      DISTRICT_PRICE_NO_SAMPLE_FILL,
      tiers.items[0].color,
    ];
  }
  const step: unknown[] = [
    'step',
    ['coalesce', ['get', 'avgPriceWanPerPing'], 0],
    tiers.items[0].color,
  ];
  tiers.cutoffs.forEach((cutoff, i) => {
    step.push(cutoff, tiers.items[i + 1].color);
  });
  return [
    'case',
    ['==', ['coalesce', ['get', 'sampleCount'], 0], 0],
    DISTRICT_PRICE_NO_SAMPLE_FILL,
    step,
  ];
}

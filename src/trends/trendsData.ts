/** 房價走勢（/trends）：資料型別、網址與摘要。頁面、預渲染與地圖卡片共用。 */

export type TrendSeries = { median: Array<number | null>; count: number[] };
export type TrendDistrict = TrendSeries & { name: string };

/** public/trends/<cityId>.json；median 單位為元／坪，樣本不足為 null。 */
export type CityTrends = {
  cityId: string;
  cityName: string;
  generatedAt: string;
  minSample: number;
  incompleteQuarter: string;
  quarters: string[];
  city: TrendSeries;
  districts: TrendDistrict[];
};

export const TRENDS_ORIGIN = 'https://taiwan-house-check.barstudio.dev';
export const MAX_COMPARE = 3;

export function trendsPath(cityId?: string, district?: string | null): string {
  if (!cityId) return '/trends';
  return district ? `/trends/${cityId}/${encodeURIComponent(district)}` : `/trends/${cityId}`;
}

export function formatWan(median: number): string {
  return (median / 10000).toFixed(1);
}

export function formatQuarter(quarter: string): string {
  const [year, q] = quarter.split('Q');
  return `${year} 年第 ${q} 季`;
}

/** 近 4 個完整季中最新一個有中位數的季；都沒有代表樣本太少（不收進 sitemap）。 */
export function latestSummary(trends: CityTrends, series: TrendSeries) {
  const complete = trends.quarters
    .map((quarter, index) => ({ quarter, index }))
    .filter(({ quarter }) => quarter !== trends.incompleteQuarter)
    .slice(-4)
    .reverse();
  const hit = complete.find(({ index }) => series.median[index] != null);
  if (!hit) return null;
  const median = series.median[hit.index] as number;
  const lastYear = series.median[hit.index - 4];
  return {
    quarter: hit.quarter,
    median,
    count: series.count[hit.index],
    yoyPct: lastYear ? ((median - lastYear) / lastYear) * 100 : null,
  };
}

export function trendsMeta(cityName: string, trends: CityTrends | null, district: string | null) {
  const series = district ? trends?.districts.find((d) => d.name === district) : trends?.city;
  const summary = trends && series ? latestSummary(trends, series) : null;
  const place = `${cityName}${district ?? ''}`;
  const yoy = summary?.yoyPct == null
    ? ''
    : `，較去年同季${summary.yoyPct >= 0 ? '增加' : '減少'} ${Math.abs(summary.yoyPct).toFixed(1)}%`;
  const headline = summary
    ? `${formatQuarter(summary.quarter)}${place}住宅成屋單價中位數約 ${formatWan(summary.median)} 萬／坪（成交 ${summary.count.toLocaleString('zh-TW')} 筆）${yoy}。`
    : `${place}近期成交樣本不足，暫不列單價中位數。`;
  return {
    summary,
    headline,
    title: `${place}房價走勢｜單價中位數與成交量｜台灣買房環境查詢地圖`,
    description: `${headline}看逐季走勢、成交量，最多比較 3 個行政區。資料僅供參考，非估價。`,
  };
}

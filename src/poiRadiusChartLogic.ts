import { FOCUS_RADII_M } from './focusMode';
import type { PoiRadiusSummary } from './focusMode';

const POI_GROUPS = [
  { title: '交通', layers: [
    ['poi-mrt-exits', '捷運出入口'], ['poi-youbike', 'YouBike 2.0 站點'], ['poi-bus-stops', '公車站牌'],
    ['poi-parking', '停車場'], ['poi-rail-stations', '火車站與高鐵站'],
    ['poi-transfer-stations', '轉運站'], ['poi-interchanges', '交流道'],
  ] },
  { title: '日常生活', layers: [
    ['poi-stores', '超商、超市與市場'], ['poi-pharmacy', '藥局'], ['poi-post-office', '郵局'],
    ['poi-sports', '運動中心與健身房'],
  ] },
  { title: '醫療與教育', layers: [
    ['poi-medical', '醫院與診所'], ['poi-schools', '學校與幼兒園'], ['poi-library', '圖書館'],
  ] },
  { title: '休閒', layers: [['poi-parks', '公園綠地']] },
  { title: '安全', layers: [['poi-public-safety', '警察局與消防局']] },
  { title: '需留意', layers: [['poi-nimby-facilities', '嫌惡設施'], ['poi-fuel', '加油站與加氣站']] },
] as const;

const KNOWN_LAYERS = new Set<string>(POI_GROUPS.flatMap((group) => group.layers.map(([id]) => id)));

export type PoiChartScale = 'row' | 'all';

function toChartRow({ layerId, title, counts }: PoiRadiusSummary) {
  const [near, middle, far] = FOCUS_RADII_M.map((_, i) => counts[i] ?? 0);
  const caution = layerId === 'poi-nimby-facilities' || layerId === 'poi-fuel';
  const positive = caution && near === 0;
  let note = '';
  if (far === 0) note = positive ? '✓ 1500m 內都沒有' : '1500 公尺內沒有';
  else if (positive) note = '✓ 500m 內沒有';
  else if (near === 0) note = `500m 內沒有，${middle > 0 ? 1000 : 1500}m 內才有`;

  return {
    layerId,
    title,
    near,
    far,
    caution,
    positive,
    note,
    totals: [near, middle, far],
    segments: [near, middle - near, far - middle],
  };
}

export type PoiChartRow = ReturnType<typeof toChartRow>;

export function poiSegmentWidths(row: PoiChartRow, scale: PoiChartScale, maximum: number) {
  const full = scale === 'row' ? Math.max(5, row.far) : maximum;
  return row.segments.map((count) => full > 0 ? (count / full) * 100 : 0);
}

export function buildPoiRadiusChart(summary: readonly PoiRadiusSummary[] | null | undefined) {
  if (summary === undefined) return { status: 'hidden' } as const;
  if (summary === null) return { status: 'loading' } as const;
  if (summary.length === 0) return { status: 'empty' } as const;

  const rowsById = new Map(summary.map((item) => [item.layerId, toChartRow(item)]));
  const missing: string[] = [];
  const groups = POI_GROUPS.map(({ title, layers }) => {
    const rows: PoiChartRow[] = [];
    for (const [id, name] of layers) {
      const row = rowsById.get(id);
      if (row) rows.push(row);
      else missing.push(name);
    }
    return { title, rows };
  }).filter((group) => group.rows.length > 0);

  const other = [...rowsById.values()].filter((row) =>
    row.layerId.startsWith('poi-') && !KNOWN_LAYERS.has(row.layerId),
  );
  const allGroups = other.length > 0 ? [...groups, { title: '其他', rows: other }] : groups;
  const rows = allGroups.flatMap((group) => group.rows);
  const nearby = rows.filter((row) => !row.caution && row.near > 0);
  const farther = rows.filter((row) => !row.caution && row.near === 0);
  const caution = rows.filter((row) => row.caution);
  const total = nearby.length + farther.length;
  const headline = total > 0
    ? `${total} 類生活設施中，${nearby.length} 類 500 公尺內就有，${farther.length} 類要走遠一點`
    : '此城市尚未提供生活設施資料';

  return {
    status: 'ready',
    groups: allGroups,
    maximum: Math.max(0, ...rows.map((row) => row.far)),
    missing,
    overview: { nearby, farther, caution, headline },
  } as const;
}

export type PoiRadiusChartData = Extract<ReturnType<typeof buildPoiRadiusChart>, { status: 'ready' }>;

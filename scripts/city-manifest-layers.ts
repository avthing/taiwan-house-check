// 九縣市共用的 manifest 圖層組裝；城市之間有差異的資料來源與文字一律由呼叫端傳入。
import {
  DEFAULT_CURRENT_WINDOW,
  DEFAULT_PRIOR_WINDOW,
  type generateSeasonalDistrictPriceFiles,
} from './aggregate-district-prices.ts';
import type { generateLocalPricePoints } from './build-price-points.ts';

export type ManifestSource = {
  sourceName: string | null;
  sourceUrl: string | null;
  licenseId: string | null;
  licenseUrl: string | null;
  sourceUpdatedAt: string | null;
  sourceVersion: string | null;
};

type PriceSummary = Awaited<ReturnType<typeof generateSeasonalDistrictPriceFiles>> | null;
type PricePointsSummary = Awaited<ReturnType<typeof generateLocalPricePoints>> | null;
type PoiSummary = { taipeiCount: number; rawCount: number };

export const source7441: ManifestSource = {
  sourceName: '內政部國土測繪中心 鄉鎮市區界線（資料集 7441）',
  sourceUrl: 'https://data.gov.tw/dataset/7441',
  licenseId: 'OGDL-Taiwan-1.0',
  licenseUrl: 'https://data.gov.tw/license',
  sourceUpdatedAt: '2025-03-18',
  sourceVersion: '1140318',
};

export const source18703: ManifestSource = {
  sourceName: '內政部不動產交易實價查詢服務網（歷史季別批次開放下載，資料集 18703）',
  sourceUrl: 'https://data.gov.tw/dataset/18703',
  licenseId: 'OGDL-Taiwan-1.0',
  licenseUrl: 'https://data.gov.tw/license',
  sourceUpdatedAt: '2026-12-07',
  sourceVersion: `${DEFAULT_CURRENT_WINDOW.seasons.join(',')} / ${DEFAULT_PRIOR_WINDOW.seasons.join(',')}`,
};

export const sourceOsm: ManifestSource = {
  sourceName: 'OpenStreetMap contributors / Protomaps',
  sourceUrl: 'https://www.openstreetmap.org/copyright',
  licenseId: 'ODbL-1.0',
  licenseUrl: 'https://opendatacommons.org/licenses/odbl/1-0/',
  sourceUpdatedAt: '2026-12-06',
  sourceVersion: '20261206',
};

const sourceCpc: ManifestSource = {
  sourceName: '台灣中油股份有限公司（資料集 6065、16834）',
  sourceUrl: 'https://data.gov.tw/dataset/6065',
  licenseId: 'OGDL-Taiwan-1.0',
  licenseUrl: 'https://data.gov.tw/license',
  sourceUpdatedAt: '2026-12-07',
  sourceVersion: '2026-12-07',
};

/** 靜態圖層：有資料才給 dataUrl／importedAt，沒有就標 unavailable 與缺資料原因。 */
function staticLayer(o: {
  id: string;
  title: string;
  group: string;
  releaseId: string;
  file: string;
  available: boolean;
  missing: { code: string; message: string };
  usageNotice: string;
  area: string;
  included: string[];
  excluded: string[];
  notes: string | null;
  importedAt: string;
  sources: ManifestSource[];
}) {
  return {
    id: o.id,
    title: o.title,
    group: o.group,
    dataUrl: o.available ? `/data/${o.releaseId}/${o.file}` : null,
    status: o.available ? 'available' : 'unavailable',
    reason: o.available ? null : o.missing,
    usageNotice: o.usageNotice,
    coverage: {
      area: o.area,
      includedCategories: o.included,
      excludedCategories: o.excluded,
      notes: o.notes,
    },
    importedAt: o.available ? o.importedAt : null,
    serviceType: o.available ? 'static' : 'none',
    sources: o.sources,
  };
}

export function districtBoundaryLayer(o: {
  releaseId: string;
  cityName: string;
  areaLabel: string;
  file: string;
  priceSummary: PriceSummary;
  importedAt: string;
  notes?: string;
}) {
  return staticLayer({
    id: 'district-boundary',
    title: '行政區界',
    group: 'boundary',
    releaseId: o.releaseId,
    file: o.file,
    available: Boolean(o.priceSummary),
    missing: { code: 'missing-boundary-raw', message: `本機尚未取得${o.cityName}行政區界檔案。` },
    usageNotice: `${o.areaLabel}界線僅供空間區分與概覽參考，實際行政轄區界線以主管機關公告為準。`,
    area: o.areaLabel,
    included: ['行政區界線', '區內部標籤點'],
    excluded: ['村里鄰界線'],
    notes: o.notes ?? '擷取自內政部國土測繪中心鄉鎮市區界線（1140318）。',
    importedAt: o.importedAt,
    sources: [source7441],
  });
}

export function districtPriceLayer(o: {
  releaseId: string;
  title: string;
  area: string;
  priceSummary: PriceSummary;
  importedAt: string;
  sources: ManifestSource[];
  usageNotice?: string;
}) {
  const { priceSummary } = o;
  return staticLayer({
    id: 'district-price',
    title: o.title,
    group: 'price',
    releaseId: o.releaseId,
    file: 'district-price.geojson',
    available: Boolean(priceSummary),
    missing: { code: 'missing-price-raw', message: '本機尚未取得實價登錄原始 CSV 或行政區界檔案。' },
    usageNotice: o.usageNotice ?? '資料來源為內政部實價登錄、彙總為區級、僅供參考；以近 4 個完整季合併計算，已排除非住宅、純車位、純土地、窗口外舊交易、缺值與異常單價，不代表個別物件行情。',
    area: o.area,
    included: ['住宅用成屋買賣（近 4 季合併均價與去年同 4 季變動 %）'],
    excluded: ['純車位', '純土地', '商辦／商業／工業用途', '交易日落於窗口外之紀錄', '單價缺失或異常值（<15萬或>400萬／坪）', '門牌與列級交易資料'],
    notes: priceSummary
      ? `近 4 季（${priceSummary.currentStats.period}）有效住宅 ${priceSummary.currentStats.acceptedRows} 筆；去年同 4 季（${priceSummary.priorStats?.period ?? '無'}）有效住宅 ${priceSummary.priorStats?.acceptedRows ?? 0} 筆。`
      : null,
    importedAt: o.importedAt,
    sources: o.sources,
  });
}

export function pricePointsLayer(o: {
  releaseId: string;
  areaLabel: string;
  summary: PricePointsSummary;
  missingReason: { code: string; message: string };
  importedAt: string;
  sources: ManifestSource[];
  hitRateNote?: string;
}) {
  const { summary } = o;
  return staticLayer({
    id: 'price-points',
    title: '逐棟成交',
    group: 'price',
    releaseId: o.releaseId,
    file: 'price-points/index.json',
    available: Boolean(summary),
    missing: o.missingReason,
    usageNotice: '僅顯示近 4 季住宅成屋逐棟成交彙總與環境參考分數（已去除交易編號與備註原文），預售屋因門牌不精確未納入，僅供行情與環境參考。',
    area: `${o.areaLabel}（zoom ≥ 13 顯示叢集、≥ 14.5 顯示圖示、≥ 16 顯示標籤）`,
    included: ['近 4 季住宅成屋逐棟成交紀錄（依門牌正規化到號合併）', '逐棟環境參考分數與各面向細項'],
    excluded: ['預售屋（區段門牌）', '非住宅／純車位／純土地', '異常單價（<15萬或>400萬／坪）', '交易編號／移轉編號／備註原文'],
    notes: summary
      ? `近 4 季（${summary.stats.period}）命中 ${summary.stats.matchedRows} 筆（命中率 ${summary.stats.overallHitRateOverParseablePct}%），共 ${summary.stats.totalBuildings} 棟、單棟最多 ${summary.stats.maxTransactionsPerBuilding} 筆。${o.hitRateNote ? ` ${o.hitRateNote}` : ''}`
      : null,
    importedAt: o.importedAt,
    sources: o.sources,
  });
}

/** 捷運出入口之後的七個 POI 圖層：YouBike、公車、醫療、商店、公園、加油站、嫌惡設施（順序即 manifest 順序）。 */
export function cityPoiLayers(o: {
  releaseId: string;
  cityName: string;
  importedAt: string;
  poiSummaryById: ReadonlyMap<string, PoiSummary>;
  /** source 為 null 表示該市系統未開辦（基隆）。 */
  youbike: { authority: string; source: ManifestSource | null };
  busAuthority: string;
  parks: {
    usageNotice: string;
    area: string;
    included: string[];
    excluded: string[];
    notes: (summary: PoiSummary) => string;
    sources: ManifestSource[];
  };
}) {
  const { cityName, youbike, parks } = o;
  const layer = (name: string, spec: {
    title: string;
    group: string;
    missingMessage: string;
    usageNotice: string;
    area: string;
    included: string[];
    excluded: string[];
    notes: (summary: PoiSummary) => string;
    sources: ManifestSource[];
  }) => {
    const summary = o.poiSummaryById.get(`poi-${name}`);
    return staticLayer({
      ...spec,
      id: `poi-${name}`,
      releaseId: o.releaseId,
      file: `poi/${name}.geojson`,
      available: Boolean(summary),
      missing: { code: 'missing-poi-raw', message: spec.missingMessage },
      notes: summary ? spec.notes(summary) : null,
      importedAt: o.importedAt,
    });
  };
  const youbikeLayer = layer('youbike', {
    title: 'YouBike 2.0 站點',
    group: 'transit',
    missingMessage: '本機尚未取得 YouBike 2.0 站點資料。',
    usageNotice: `僅顯示靜態站點位置（不含即時可借還車輛數），設站異動以${youbike.authority}公告為準。`,
    area: `${cityName}全區 YouBike 2.0 站點`,
    included: ['YouBike 2.0 靜態站點位置'],
    excluded: ['即時可借車輛數', '空位數'],
    notes: (s) => `收錄${cityName}內 ${s.taipeiCount} 站。`,
    sources: youbike.source ? [youbike.source] : [],
  });

  return [
    youbike.source ? youbikeLayer : {
      ...youbikeLayer,
      dataUrl: null,
      status: 'unavailable',
      reason: { code: 'youbike-not-operating', message: `${cityName} YouBike 系統尚未開辦，官方站點 feed 於${cityName}站點數為 0，本圖層不適用。` },
      importedAt: null,
      serviceType: 'none',
    },
    layer('bus-stops', {
      title: `${cityName}公車站牌`,
      group: 'transit',
      missingMessage: '本機尚未抽取公車站牌資料。',
      usageNotice: `站牌位置僅供參考，實際站位與路線以${o.busAuthority}為準。© OpenStreetMap contributors。覆蓋不完整，缺漏處不代表不存在。`,
      area: `${cityName}範圍內之 OSM 公車站牌`,
      included: ['公車站牌位置'],
      excluded: ['即時公車動態', '停靠路線明細'],
      notes: (s) => `收錄${cityName}內去重後 ${s.taipeiCount} 處站牌。`,
      sources: [sourceOsm],
    }),
    layer('medical', {
      title: '醫院與診所',
      group: 'living',
      missingMessage: '本機尚未抽取醫療院所點位。',
      usageNotice: '營業狀態與科別以主管機關公告為準。© OpenStreetMap contributors。覆蓋不完整，缺漏處不代表不存在。',
      area: `${cityName}範圍內之醫院與診所`,
      included: ['醫院', '診所'],
      excluded: ['診療科別', '即時門診與急診狀態', '電話與住址'],
      notes: (s) => `收錄${cityName}內 ${s.taipeiCount} 處醫療院所。`,
      sources: [sourceOsm],
    }),
    layer('stores', {
      title: '超商、超市與市場',
      group: 'living',
      missingMessage: '本機尚未抽取超商超市點位。',
      usageNotice: '店家位置僅供日常生活採買參考。© OpenStreetMap contributors。覆蓋不完整，缺漏處不代表不存在。',
      area: `${cityName}範圍內之便利商店、超市與傳統市場`,
      included: ['便利商店', '超市', '傳統市場'],
      excluded: ['營業時間', '電話與住址'],
      notes: (s) => `收錄${cityName}內 ${s.taipeiCount} 處採買據點。`,
      sources: [sourceOsm],
    }),
    layer('parks', {
      title: `${cityName}公園`,
      group: 'living',
      missingMessage: `本機尚未取得${cityName}公園資料。`,
      ...parks,
    }),
    layer('fuel', {
      title: '加油站與加氣站',
      group: 'nimby',
      missingMessage: '本機尚未取得加油站與加氣站資料。',
      usageNotice: '設施位置僅供參考，是否構成困擾因人而異。營業狀態以各業者與主管機關公告為準。部分點位來自 © OpenStreetMap contributors。覆蓋不完整，缺漏處不代表不存在。',
      area: `${cityName}範圍內之加油站與液化石油氣加氣站`,
      included: ['加油站（中油與他牌）', '中油液化石油氣加氣站'],
      excluded: ['聯絡電話', '站址詳細門牌'],
      notes: (s) => `收錄${cityName}內 ${s.taipeiCount} 站。`,
      sources: [sourceCpc, sourceOsm],
    }),
    layer('nimby-facilities', {
      title: '嫌惡設施（變電所、電塔、殯葬、廢棄物、污水等）',
      group: 'nimby',
      missingMessage: '本機尚未抽取鄰避設施點位。',
      usageNotice: '設施位置僅供參考，是否構成困擾因人而異。© OpenStreetMap contributors。覆蓋不完整，缺漏處不代表不存在。',
      area: `${cityName}範圍內之變電所、高壓電塔、殯葬設施、納骨塔、焚化／廢棄物場、垃圾掩埋場、污水處理廠、瓦斯儲槽／整壓站、寺廟／宮廟、矯正機關與機場`,
      included: ['變電所', '高壓電塔', '殯葬設施（殯儀館／公墓等）', '納骨塔', '焚化／廢棄物場', '垃圾掩埋場', '污水處理廠', '瓦斯儲槽／整壓站', '寺廟／宮廟（是否計分由使用者設定決定，預設不計分）', '矯正機關（僅呈現不計分）', '機場（僅呈現不計分）'],
      excluded: ['土壤及地下水污染場址（8817 需金鑰未納入）', '行動通信基地台（NCC 不開放精確座標）', '特種行業（無合法公開清冊）', '私人聯絡資訊'],
      notes: (s) => `收錄${cityName}內 ${s.taipeiCount} 處設施。`,
      sources: [sourceOsm],
    }),
  ];
}

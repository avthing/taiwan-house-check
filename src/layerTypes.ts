import type { LayerEntry, LayerManifest, LayerScenario } from '../worker/manifest';
import type { DistrictPriceTiers } from './districtPriceTiers';
import type { BuildingPriceTiers } from './buildingPointsTypes';
import { isSchoolLayerId } from './layerDefaults';

export type { LayerEntry, LayerManifest, LayerScenario };

export type PanelCategoryId = 'district' | 'hazard' | 'transit' | 'living' | 'nimby';

export type PanelCategoryDefinition = {
  id: PanelCategoryId;
  label: string;
  drawerTitle: string;
  plannedItems: readonly string[];
};

/** 左側功能列五大分類定義（按任務書固定順序）。 */
export const PANEL_CATEGORIES: readonly PanelCategoryDefinition[] = [
  {
    id: 'district',
    label: '行政區',
    drawerTitle: '行政區',
    plannedItems: ['行政區界', '各行政區住宅均價', '逐棟成屋成交'],
  },
  {
    id: 'hazard',
    label: '自然現象',
    drawerTitle: '自然現象',
    plannedItems: ['降雨積水模擬圖', '活動斷層分布圖', '活動斷層地質敏感區', '初級土壤液化潛勢', '土石流潛勢溪流影響範圍', '山崩與地滑地質敏感區'],
  },
  {
    id: 'transit',
    label: '交通',
    drawerTitle: '交通服務',
    plannedItems: ['捷運車站出入口', 'YouBike 2.0 站點', '公車站牌（視授權而定）'],
  },
  {
    id: 'living',
    label: '醫療與生活',
    drawerTitle: '醫療與生活',
    plannedItems: ['醫院與診所', '便利商店', '超市量販', '公園'],
  },
  {
    id: 'nimby',
    label: '嫌惡設施',
    drawerTitle: '嫌惡設施',
    plannedItems: ['加油站與加氣站', '土壤及地下水污染場址', '變電所', '殯儀館與焚化廠'],
  },
] as const;

export type PanelGroupId = PanelCategoryId;

export type LegendSwatch = {
  label: string;
  color: string;
  dashed?: boolean;
  line?: boolean;
  border?: string;
  /** POI 圖層專屬圖示 key（有值時圖例改顯示與地圖相同的圖示圖片）。 */
  iconKey?: string;
};

export type LayerLegend = {
  unit?: string;
  note?: string;
  items: readonly LegendSwatch[];
};

/** 圖例動態級距（依目前城市分布計算，與地圖填色同源；未載入時為 null）。 */
export type LayerLegendOptions = {
  districtPriceTiers?: DistrictPriceTiers | null;
  buildingPriceTiers?: BuildingPriceTiers | null;
};

/** 依圖層 ID 回傳對應圖例定義。 */
export function getLayerLegend(layerId: string, options: LayerLegendOptions = {}): LayerLegend | null {
  switch (layerId) {
    case 'school-elementary':
    case 'school-junior':
      return {
        note: '分區由門牌推算，僅為示意（115 學年度）；設籍不代表一定能入學。顏色只用來區分相鄰區塊，沒有高低好壞；沒上色的地方是離門牌太遠、未推算。點色塊看校名；與另一個學區圖層一次只能開一個。',
        items: [
          { label: '學區交界（推算）', color: '#4a3b78', line: true },
          { label: '學區範圍', color: 'rgba(78, 121, 167, 0.45)', border: '#4a3b78' },
        ],
      };
    case 'district-boundary':
      return {
        items: [
          { label: '行政區界', color: '#4a6b82', line: true },
          { label: '滑過高亮區界', color: '#0284c7', line: true },
        ],
      };
    case 'active-fault':
      return {
        items: [
          { label: '活動斷層線', color: '#d32f2f', dashed: true },
        ],
      };
    case 'fault-sensitive-zone':
      return {
        items: [
          { label: '活動斷層地質敏感區', color: 'rgba(230, 81, 0, 0.45)', border: '#bf360c' },
        ],
      };
    case 'soil-liquefaction':
      return {
        items: [
          { label: '高潛勢', color: '#e53935' },
          { label: '中潛勢', color: '#fdd835', border: '#c7a500' },
          { label: '低潛勢', color: '#43a047' },
        ],
      };
    case 'debris-flow':
      return {
        note: '落在影響範圍內依 Risk 高／中／低扣分，範圍外為無此風險',
        items: [
          { label: 'Risk 高', color: '#c62828' },
          { label: 'Risk 中', color: '#ef6c00' },
          { label: 'Risk 低', color: '#fdd835', border: '#c7a500' },
        ],
      };
    case 'landslide-sensitive-zone':
      return {
        note: '區內建物扣分，區外不扣分',
        items: [
          { label: '山崩與地滑地質敏感區', color: '#7b1fa2', border: '#4a148c' },
        ],
      };
    case 'flood-potential':
      return {
        unit: '積水深度（m，保留來源原級別）',
        note: '來源不顯示 0.15 m（15 cm）以下積水範圍',
        items: [
          { label: '0.15–0.30 m', color: '#90caf9' },
          { label: '0.30–0.50 m', color: '#42a5f5' },
          { label: '0.50–1.00 m', color: '#1e88e5' },
          { label: '1.00–2.00 m', color: '#5e35b1' },
          { label: '2.00 m 以上', color: '#311b92' },
        ],
      };
    case 'district-price': {
      // 級距依目前城市各區均價五分位在地化（與填色同源，見 districtPriceTiers.ts）。
      const tiers = options.districtPriceTiers ?? null;
      return {
        unit: '萬元／坪（近 4 季住宅成屋均價）',
        note: tiers
          ? '級距依該市各行政區均價五分位切點'
          : '級距依該市各行政區均價五分位切點，資料載入後顯示',
        items: tiers ? tiers.items : [],
      };
    }
    case 'price-points': {
      // 級距依目前城市建物單價 6 等分位在地化（與叢集／標籤同源，見 buildingPointsTypes.ts）。
      const tiers = options.buildingPriceTiers ?? null;
      return {
        unit: '萬元／坪（依該市建物單價 6 等分位切點；zoom 13–14.5 叢集，zoom ≥ 14.5 建物圖示，zoom ≥ 16 價格標籤）',
        note: tiers
          ? '僅顯示近 4 季住宅成屋，預售屋未納入；標記前綴「※」代表僅有特殊交易，可能偏離市價'
          : '級距依該市建物單價分布計算，資料載入後顯示切點；僅顯示近 4 季住宅成屋，預售屋未納入',
        items: [
          ...(tiers ? tiers.tiers.map((t) => ({ label: t.label, color: t.dot, border: t.border })) : []),
          { label: '※ 僅特殊交易', color: '#b0bec5', border: '#546e7a' },
        ],
      };
    }
    case 'district-score':
      return {
        note: '勾選後啟用評分模式：行政區卡片顯示區平均分數、滑鼠移過建築物即時顯示參考分數與得分／扣分細項、點開明細顯示完整權重與扣分原因（取消勾選即隱藏）',
        items: [
          { label: '得分細項（交通／生活／醫療／公園加權）', color: '#0f766e' },
          { label: '扣分細項（淹水災害／鄰避嫌惡設施）', color: '#b91c1c' },
        ],
      };
    case 'poi-mrt-exits':
      return {
        note: 'zoom ≥ 13 起顯示列車圖示；點擊可看名稱與來源',
        items: [
          { label: '捷運無障礙出口', color: '#0369a1', iconKey: 'mrt-accessible' },
          { label: '一般捷運出口', color: '#0284c7', iconKey: 'mrt' },
        ],
      };
    case 'poi-youbike':
      return {
        note: '僅提供靜態站點位置，不即時查餘車；zoom ≥ 13 起顯示腳踏車圖示',
        items: [
          { label: 'YouBike 2.0 站點', color: '#d97706', iconKey: 'youbike' },
        ],
      };
    case 'poi-bus-stops':
      return {
        note: 'zoom ≥ 13 起顯示巴士圖示（自動避讓）；點擊看站名',
        items: [
          { label: '公車站牌（OSM）', color: '#0f766e', iconKey: 'bus' },
        ],
      };
    case 'poi-medical':
      return {
        note: 'zoom ≥ 13 起顯示十字圖示；點擊看院所名稱',
        items: [
          { label: '醫院', color: '#dc2626', iconKey: 'hospital' },
          { label: '診所', color: '#e11d48', iconKey: 'clinic' },
        ],
      };
    case 'poi-stores':
      return {
        note: 'zoom ≥ 13 起依業態顯示專屬圖示（自動避讓）',
        items: [
          { label: '便利商店', color: '#ea580c', iconKey: 'convenience' },
          { label: '超市', color: '#059669', iconKey: 'supermarket' },
          { label: '傳統市場', color: '#92400e', iconKey: 'market' },
        ],
      };
    case 'poi-parks':
      return {
        note: 'zoom ≥ 13 起依類別顯示專屬圖示；點擊看設施名稱與類別',
        items: [
          { label: '公園', color: '#16a34a', iconKey: 'park' },
          { label: '綠地', color: '#15803d', iconKey: 'green-space' },
          { label: '廣場', color: '#0f766e', iconKey: 'plaza' },
        ],
      };
    case 'poi-fuel':
      return {
        note: 'zoom ≥ 13 起顯示加油機／氣瓶圖示；點擊看站名與來源',
        items: [
          { label: '加油站', color: '#7c3aed', iconKey: 'fuel' },
          { label: '加氣站', color: '#4338ca', iconKey: 'lpg' },
        ],
      };
    case 'poi-public-safety':
      return {
        note: 'zoom ≥ 13 起顯示盾牌／火焰圖示；點擊看名稱與來源（僅呈現，不計分）',
        items: [
          { label: '警察局', color: '#1e40af', iconKey: 'police' },
          { label: '消防局', color: '#b91c1c', iconKey: 'fire-station' },
        ],
      };
    case 'poi-parking':
      return {
        note: 'zoom ≥ 13 起顯示 P 圖示；僅收錄公眾可停之停車場（OSM access=private／customers／no 等已排除）',
        items: [
          { label: '停車場', color: '#2563eb', iconKey: 'parking' },
        ],
      };
    case 'poi-rail-stations':
      return {
        note: 'zoom ≥ 13 起顯示列車圖示；臺北車站等共站以台鐵／高鐵各一點位呈現（計入交通分加分：台鐵 ≤500m +10、高鐵 ≤500m +5）',
        items: [
          { label: '台鐵車站', color: '#1e3a8a', iconKey: 'rail-tra' },
          { label: '高鐵站', color: '#c2410c', iconKey: 'rail-thsr' },
        ],
      };
    case 'poi-transfer-stations':
      return {
        note: 'zoom ≥ 13 起顯示轉運站／客運總站圖示；OSM 收錄範圍（amenity=bus_station，含客運總站／場站），登錄不完整（三鶯、鳳山、南港東站等未登錄），缺漏不代表不存在（計入交通分加分：≤500m +10、≤1000m +5）',
        items: [
          { label: '轉運站', color: '#0f766e', iconKey: 'transfer-station' },
        ],
      };
    case 'poi-interchanges':
      return {
        note: 'zoom ≥ 13 起顯示交流道圖示；名稱含出口編號（OSM ref）；僅收錄有名稱或編號之交流道節點',
        items: [
          { label: '交流道', color: '#0369a1', iconKey: 'interchange' },
        ],
      };
    case 'poi-schools':
      return {
        note: 'zoom ≥ 13 起顯示校舍圖示；點擊看名稱（僅呈現，不計分）',
        items: [
          { label: '學校', color: '#6d28d9', iconKey: 'school' },
          { label: '幼兒園', color: '#db2777', iconKey: 'kindergarten' },
        ],
      };
    case 'poi-pharmacy':
      return {
        note: 'zoom ≥ 13 起顯示綠十字圖示；點擊看藥局名稱（僅呈現，不計分）',
        items: [
          { label: '藥局', color: '#059669', iconKey: 'pharmacy' },
        ],
      };
    case 'poi-library':
      return {
        note: 'zoom ≥ 13 起顯示書本圖示；點擊看圖書館名稱（僅呈現，不計分）',
        items: [
          { label: '圖書館', color: '#92400e', iconKey: 'library' },
        ],
      };
    case 'poi-post-office':
      return {
        note: 'zoom ≥ 13 起顯示信封圖示；點擊看郵局名稱（僅呈現，不計分）',
        items: [
          { label: '郵局', color: '#15803d', iconKey: 'post-office' },
        ],
      };
    case 'poi-sports':
      return {
        note: 'zoom ≥ 13 起顯示球體／啞鈴圖示；點擊看名稱（僅呈現，不計分）',
        items: [
          { label: '運動中心', color: '#0891b2', iconKey: 'sports-centre' },
          { label: '健身房', color: '#7c2d12', iconKey: 'fitness-centre' },
        ],
      };
    case 'poi-nimby-facilities':
      return {
        note: 'zoom ≥ 13 起依子類別顯示專屬圖示；機場與矯正機關僅呈現、不計入評分扣分；寺廟／宮廟一律顯示，是否列入嫌惡計分由設定頁決定（預設不列入）；基地台與特種行業無公開座標資料，未收錄',
        items: [
          { label: '變電所', color: '#b45309', iconKey: 'substation' },
          { label: '高壓電塔', color: '#ca8a04', iconKey: 'power-tower' },
          { label: '殯葬設施', color: '#475569', iconKey: 'funeral' },
          { label: '納骨塔', color: '#57534e', iconKey: 'columbarium' },
          { label: '焚化／廢棄物場', color: '#991b1b', iconKey: 'waste' },
          { label: '垃圾掩埋場', color: '#78350f', iconKey: 'landfill' },
          { label: '污水處理廠', color: '#0e7490', iconKey: 'wastewater' },
          { label: '瓦斯儲槽／整壓站', color: '#6d28d9', iconKey: 'gas-storage' },
          { label: '寺廟／宮廟（計分由設定決定）', color: '#881337', iconKey: 'temple' },
          { label: '矯正機關（不計分）', color: '#374151', iconKey: 'prison' },
          { label: '機場（不計分）', color: '#075985', iconKey: 'airport' },
        ],
      };
    default:
      return null;
  }
}

/** 決定圖層應歸屬哪個側欄分類（底圖與純搜尋索引不列在疊圖面板中）。 */
export function resolvePanelGroup(layer: LayerEntry): PanelCategoryId | null {
  if (layer.group === 'basemap' || layer.id === 'basemap') return null;
  if (layer.group === 'search' || layer.id === 'address-search') return null;
  if (isSchoolLayerId(layer.id)) return 'district';
  if (layer.group === 'boundary' || layer.group === 'price') return 'district';
  if (layer.id === 'district-score') return 'district';
  if (layer.group === 'flood' || layer.group === 'geology') return 'hazard';
  if (layer.group === 'transit') return 'transit';
  if (layer.group === 'living') return 'living';
  if (layer.group === 'nimby') return 'nimby';
  if (layer.id.includes('boundary') || layer.id.includes('price')) return 'district';
  if (layer.id.includes('flood') || layer.id.includes('fault') || layer.id.includes('liquefaction') || layer.id.includes('debris') || layer.id.includes('landslide')) return 'hazard';
  if (layer.id.includes('mrt') || layer.id.includes('youbike') || layer.id.includes('bus') || layer.id.includes('transit')) return 'transit';
  if (layer.id.includes('medical') || layer.id.includes('hospital') || layer.id.includes('park') || layer.id.includes('store') || layer.id.includes('supermarket') || layer.id.includes('living')) return 'living';
  if (layer.id.includes('nimby') || layer.id.includes('gas') || layer.id.includes('pollution') || layer.id.includes('substation') || layer.id.includes('funeral')) return 'nimby';
  return null;
}

export function getLayerDisplayName(layer: LayerEntry): string {
  if (layer.id === 'district-score') return '評分模式（環境參考分數）';
  if (layer.title) return layer.title;
  const fallback: Record<string, string> = {
    'district-boundary': '行政區界',
    'active-fault': '1/25,000 臺灣活動斷層分布圖',
    'fault-sensitive-zone': '活動斷層地質敏感區',
    'soil-liquefaction': '初級土壤液化潛勢',
    'debris-flow': '土石流潛勢溪流影響範圍',
    'landslide-sensitive-zone': '山崩與地滑地質敏感區',
    'flood-potential': '降雨積水模擬圖',
    'district-price': '各行政區住宅均價',
    'school-elementary': '國小學區',
    'school-junior': '國中學區',
    'price-points': '逐棟成交',
    'poi-mrt-exits': '捷運出入口',
    'poi-youbike': 'YouBike 2.0 站點',
    'poi-bus-stops': '公車站牌',
    'poi-medical': '醫院與診所',
    'poi-stores': '超商、超市與市場',
    'poi-parks': '公園綠地',
    'poi-fuel': '加油站與加氣站',
    'poi-nimby-facilities': '嫌惡設施（變電所、電塔、殯葬、廢棄物、污水等）',
    'poi-public-safety': '警察局與消防局',
    'poi-parking': '停車場',
    'poi-rail-stations': '火車站與高鐵站',
    'poi-transfer-stations': '轉運站',
    'poi-interchanges': '交流道',
    'poi-schools': '學校與幼兒園',
    'poi-pharmacy': '藥局',
    'poi-library': '圖書館',
    'poi-post-office': '郵局',
    'poi-sports': '運動中心與健身房',
  };
  return fallback[layer.id] ?? layer.id;
}

export function isLayerInteractive(layer: LayerEntry): boolean {
  if (layer.status === 'unavailable' || layer.status === 'unknown') return false;
  return Boolean(layer.dataUrl || (layer.scenarios && layer.scenarios.length > 0));
}

export function statusLabel(status: LayerEntry['status']): string {
  switch (status) {
    case 'available': return '可用';
    case 'degraded': return '部分可用';
    case 'unavailable': return '暫停提供';
    case 'unknown': return '狀態未明';
  }
}

import { describe, expect, it } from 'vitest';
import {
  classifyAmenityFeature,
  classifyNimbyKind,
  classifyRailStation,
  formatInterchangeName,
  tdxExitDisplayName,
  isPublicParking,
  sanitizeFacilityName,
} from '../scripts/build-poi-layers';
import { NIMBY_DISPLAY_ONLY_SUBCATEGORIES } from '../scripts/build-livability-scores';
import { getLayerDisplayName, getLayerLegend, resolvePanelGroup } from '../src/layerTypes';
import type { LayerEntry } from '../src/layerTypes';
import {
  DENSE_POI_LAYER_IDS,
  POI_ICON_DEFS,
  POI_ICON_MIN_ZOOM,
  POI_MIN_ZOOM,
  POI_PICTOGRAMS,
  buildPoiDotColorExpression,
  getPoiSpriteId,
  isPoiLayerId,
} from '../src/poiIconSprites';

describe('POI 公共設施圖層工具與圖例', () => {
  it('sanitizeFacilityName 會移除誤夾帶的完整門牌號，避免洩漏住址', () => {
    expect(sanitizeFacilityName('臺北市大安區忠孝東路四段100號旁公園', '公園')).toBe('旁公園');
    expect(sanitizeFacilityName('大安森林公園', '公園')).toBe('大安森林公園');
    expect(sanitizeFacilityName('   ', '預設名稱')).toBe('預設名稱');
  });

  it.each([
    ['測試路二段１２３－５號前', '測試路二段'],
    ['測試街10巷20弄30號西側', '測試街'],
    ['測試公園（測試街12巷6號）', '測試公園（測試街）'],
    ['測試診所（02-12345678）', '測試診所'],
    ['公園2號出入口', '公園2號出入口'],
  ])('清除名稱中的簡寫門牌或電話並保留設施名稱 %s', (input, expected) => {
    expect(sanitizeFacilityName(input, '公共設施')).toBe(expected);
  });

  it('POI_ICON_DEFS 涵蓋全部 39 種不重複子類別且兼具形狀與符號標記', () => {
    expect(POI_ICON_DEFS).toHaveLength(39);
    const keys = new Set(POI_ICON_DEFS.map((d) => d.key));
    expect(keys.size).toBe(39);
    for (const def of POI_ICON_DEFS) {
      expect(def.symbol.length).toBeGreaterThan(0);
      expect(def.shape.length).toBeGreaterThan(0);
      expect(getPoiSpriteId(def.key)).toBe(`poi-${def.key}`);
    }
    const dotExpr = buildPoiDotColorExpression();
    expect(dotExpr[0]).toBe('match');
    expect(POI_MIN_ZOOM).toBe(13);
    expect(POI_ICON_MIN_ZOOM).toBe(13);
    expect(DENSE_POI_LAYER_IDS.has('poi-bus-stops')).toBe(true);
    expect(isPoiLayerId('poi-mrt-exits')).toBe(true);
    expect(isPoiLayerId('price-points')).toBe(false);
  });

  it('每個 POI 子類別皆有專屬 pictogram 且圖例帶 iconKey 同步顯示', () => {
    for (const def of POI_ICON_DEFS) {
      expect(POI_PICTOGRAMS[def.key], def.key).toBeTypeOf('function');
    }
    const poiLayerIds = [
      'poi-mrt-exits', 'poi-youbike', 'poi-bus-stops', 'poi-medical',
      'poi-stores', 'poi-parks', 'poi-fuel', 'poi-nimby-facilities',
      'poi-public-safety', 'poi-parking', 'poi-rail-stations', 'poi-transfer-stations', 'poi-interchanges',
      'poi-schools', 'poi-pharmacy', 'poi-library', 'poi-post-office', 'poi-sports',
    ];
    for (const id of poiLayerIds) {
      const legend = getLayerLegend(id);
      expect(legend, id).not.toBeNull();
      for (const item of legend!.items) {
        expect(item.iconKey, `${id}:${item.label}`).toBeTruthy();
        expect(POI_PICTOGRAMS[item.iconKey as keyof typeof POI_PICTOGRAMS]).toBeTypeOf('function');
      }
    }
  });

  it('公園、綠地與廣場各有可區分的圖示及圖例', () => {
    const icons = POI_ICON_DEFS.filter((def) => ['park', 'green-space', 'plaza'].includes(def.key));
    const legend = getLayerLegend('poi-parks');
    expect(new Set(icons.map((def) => def.shape)).size).toBe(3);
    expect(legend?.items.map((item) => item.label)).toEqual(['公園', '綠地', '廣場']);
    expect(legend?.items.map((item) => item.iconKey)).toEqual(['park', 'green-space', 'plaza']);
  });

  it('嫌惡設施 kind 分類：補齊矯正機關與機場，其餘非嫌惡 kind 不收', () => {
    expect(classifyNimbyKind('substation', '')).toEqual({ subcategory: '變電所', iconKey: 'substation' });
    expect(classifyNimbyKind('industrial', '台電XX變電所')).toEqual({ subcategory: '變電所', iconKey: 'substation' });
    expect(classifyNimbyKind('industrial', '東元電機')).toBeNull();
    expect(classifyNimbyKind('cemetery', '')).toEqual({ subcategory: '殯葬設施', iconKey: 'funeral' });
    expect(classifyNimbyKind('waste_disposal', '')).toEqual({ subcategory: '焚化／廢棄物場', iconKey: 'waste' });
    expect(classifyNimbyKind('prison', '臺北看守所')).toEqual({ subcategory: '矯正機關', iconKey: 'prison' });
    expect(classifyNimbyKind('aerodrome', '臺北松山機場')).toEqual({ subcategory: '機場', iconKey: 'airport' });
    expect(classifyNimbyKind('bus_stop', '')).toBeNull();
    expect(classifyNimbyKind('place_of_worship', '福德宮')).toBeNull();
  });

  it('嫌惡計分排除清單僅含僅呈現子類別（機場、矯正機關）', () => {
    expect([...NIMBY_DISPLAY_ONLY_SUBCATEGORIES].sort()).toEqual(['機場', '矯正機關']);
    const legend = getLayerLegend('poi-nimby-facilities');
    expect(legend?.items.map((item) => item.iconKey)).toEqual([
      'substation', 'power-tower', 'funeral', 'columbarium', 'waste',
      'landfill', 'wastewater', 'gas-storage', 'temple', 'prison', 'airport',
    ]);
  });

  it('18 個 POI 圖層皆具備圖例、預設中文名稱並歸入正確側欄分類', () => {
    const cases: Array<{ id: string; group: LayerEntry['group']; expectedCategory: 'transit' | 'living' | 'nimby' }> = [
      { id: 'poi-mrt-exits', group: 'transit', expectedCategory: 'transit' },
      { id: 'poi-youbike', group: 'transit', expectedCategory: 'transit' },
      { id: 'poi-bus-stops', group: 'transit', expectedCategory: 'transit' },
      { id: 'poi-medical', group: 'living', expectedCategory: 'living' },
      { id: 'poi-stores', group: 'living', expectedCategory: 'living' },
      { id: 'poi-parks', group: 'living', expectedCategory: 'living' },
      { id: 'poi-fuel', group: 'nimby', expectedCategory: 'nimby' },
      { id: 'poi-nimby-facilities', group: 'nimby', expectedCategory: 'nimby' },
      { id: 'poi-public-safety', group: 'living', expectedCategory: 'living' },
      { id: 'poi-parking', group: 'transit', expectedCategory: 'transit' },
      { id: 'poi-rail-stations', group: 'transit', expectedCategory: 'transit' },
      { id: 'poi-transfer-stations', group: 'transit', expectedCategory: 'transit' },
      { id: 'poi-interchanges', group: 'transit', expectedCategory: 'transit' },
      { id: 'poi-schools', group: 'living', expectedCategory: 'living' },
      { id: 'poi-pharmacy', group: 'living', expectedCategory: 'living' },
      { id: 'poi-library', group: 'living', expectedCategory: 'living' },
      { id: 'poi-post-office', group: 'living', expectedCategory: 'living' },
      { id: 'poi-sports', group: 'living', expectedCategory: 'living' },
    ];

    for (const item of cases) {
      const legend = getLayerLegend(item.id);
      expect(legend).not.toBeNull();
      expect(legend!.items.length).toBeGreaterThan(0);
      const entry: LayerEntry = {
        id: item.id,
        group: item.group,
        status: 'available',
        serviceType: 'static',
        dataUrl: `/data/test/poi/${item.id}.geojson`,
        reason: null,
        usageNotice: '測試用途',
        coverage: {
          area: '臺北市全區',
          includedCategories: ['測試'],
          excludedCategories: [],
          notes: null,
        },
        importedAt: '2026-12-07',
        sources: [],
      };
      expect(resolvePanelGroup(entry)).toBe(item.expectedCategory);
      expect(getLayerDisplayName(entry)).not.toBe(item.id);
    }
  });

  it('生活設施分類：警察／消防同層雙子類別，其餘類別各歸其層', () => {
    expect(classifyAmenityFeature({ kind: 'amenity', value: 'police', name: '文自路派出所' }))
      .toEqual({ layerId: 'poi-public-safety', subcategory: '警察局', iconKey: 'police', displayName: '文自路派出所' });
    expect(classifyAmenityFeature({ kind: 'amenity', value: 'fire_station', name: '' })?.subcategory).toBe('消防局');
    expect(classifyAmenityFeature({ kind: 'amenity', value: 'school', name: '測試國小' })?.layerId).toBe('poi-schools');
    expect(classifyAmenityFeature({ kind: 'amenity', value: 'kindergarten', name: '' })?.iconKey).toBe('kindergarten');
    expect(classifyAmenityFeature({ kind: 'amenity', value: 'pharmacy', name: '大樹藥局' })?.layerId).toBe('poi-pharmacy');
    expect(classifyAmenityFeature({ kind: 'amenity', value: 'library', name: '' })?.layerId).toBe('poi-library');
    expect(classifyAmenityFeature({ kind: 'amenity', value: 'post_office', name: '' })?.layerId).toBe('poi-post-office');
    expect(classifyAmenityFeature({ kind: 'leisure', value: 'sports_centre', name: '' })?.layerId).toBe('poi-sports');
    expect(classifyAmenityFeature({ kind: 'leisure', value: 'fitness_centre', name: '' })?.iconKey).toBe('fitness-centre');
    // Barry 未選的類別不收錄
    expect(classifyAmenityFeature({ kind: 'amenity', value: 'veterinary', name: '動物醫院' })).toBeNull();
    expect(classifyAmenityFeature({ kind: 'amenity', value: 'bank', name: '銀行' })).toBeNull();
    expect(classifyAmenityFeature({ kind: 'amenity', value: 'cafe', name: '咖啡' })).toBeNull();
  });

  it('停車場 access 判定：未標記與公開值收錄，私人／顧客／禁止排除', () => {
    expect(isPublicParking(undefined)).toBe(true);
    expect(isPublicParking('')).toBe(true);
    expect(isPublicParking('yes')).toBe(true);
    expect(isPublicParking('permissive')).toBe(true);
    expect(isPublicParking('private')).toBe(false);
    expect(isPublicParking('customers')).toBe(false);
    expect(isPublicParking('no')).toBe(false);
    expect(isPublicParking('permit')).toBe(false);
    expect(isPublicParking('residents')).toBe(false);
    expect(isPublicParking('私人_機車行人可過')).toBe(false);
    expect(classifyAmenityFeature({ kind: 'amenity', value: 'parking', access: 'private', name: '私人停車場' })).toBeNull();
    expect(classifyAmenityFeature({ kind: 'amenity', value: 'parking', name: '' })?.layerId).toBe('poi-parking');
  });

  it('鐵路車站分類：台鐵／高鐵白名單，捷運／林鐵／糖鐵／未標記者排除', () => {
    expect(classifyRailStation({ network: '臺鐵', operator: '國營臺灣鐵路股份有限公司', station: 'train' })).toBe('tra');
    expect(classifyRailStation({ network: '台灣高鐵', operator: '台灣高速鐵路股份有限公司', station: 'train' })).toBe('thsr');
    expect(classifyRailStation({ network: '臺北捷運', operator: '臺北大眾捷運股份有限公司', station: 'subway' })).toBeNull();
    expect(classifyRailStation({ network: '高雄捷運', operator: '高雄捷運公司', station: 'subway' })).toBeNull();
    expect(classifyRailStation({ network: '阿里山森林鐵路', operator: '林業及自然保育署', station: 'train' })).toBeNull();
    expect(classifyRailStation({ operator: '台灣糖業股份有限公司', station: 'train' })).toBeNull();
    expect(classifyRailStation({ station: 'train' })).toBeNull();
    expect(classifyRailStation({ name: '虎尾', station: 'train' })).toBeNull();
    // 臺北車站共站：台鐵與高鐵為兩筆獨立特徵，各自正確分類
    expect(classifyAmenityFeature({ kind: 'railway', value: 'station', name: '臺北', network: '臺鐵', operator: '國營臺灣鐵路股份有限公司' })?.iconKey).toBe('rail-tra');
    expect(classifyAmenityFeature({ kind: 'railway', value: 'station', name: '台北', network: '台灣高鐵', operator: '台灣高速鐵路股份有限公司' })?.iconKey).toBe('rail-thsr');
    // 招呼站（halt）比照 station 分類
    expect(classifyAmenityFeature({ kind: 'railway', value: 'halt', name: '龍港', network: '臺鐵', operator: '國營臺灣鐵路股份有限公司' })?.subcategory).toBe('台鐵車站');
  });

  it('TDX 出入口顯示名稱：臺中 ExitName 已含站名直接用；高雄通用「出入口 N」組為站名＋站出口N', () => {
    expect(tdxExitDisplayName('北屯總站', '北屯總站出口1')).toBe('北屯總站出口1');
    expect(tdxExitDisplayName('市政府', '市政府站出口2')).toBe('市政府站出口2');
    expect(tdxExitDisplayName('哈瑪星', '出入口 1')).toBe('哈瑪星站出口1');
    expect(tdxExitDisplayName('美麗島', '出入口 11')).toBe('美麗島站出口11');
    expect(tdxExitDisplayName('凹子底', '')).toBe('凹子底站出入口');
  });

  it('交流道顯示名稱：name＋出口編號組裝，兩缺不收錄', () => {
    expect(formatInterchangeName('桃園交流道', '49')).toBe('桃園交流道（出口49）');
    expect(formatInterchangeName('新竹一交流道', '')).toBe('新竹一交流道');
    expect(formatInterchangeName('', '18')).toBe('交流道（出口18）');
    expect(formatInterchangeName('', '')).toBeNull();
    expect(formatInterchangeName(undefined, undefined)).toBeNull();
    expect(classifyAmenityFeature({ kind: 'highway', value: 'motorway_junction', name: '大湳交流道', ref: '18' }))
      .toEqual({ layerId: 'poi-interchanges', subcategory: '交流道', iconKey: 'interchange', displayName: '大湳交流道（出口18）' });
  });
});

import { describe, expect, it } from 'vitest';
import { classifyNimbyKind, sanitizeFacilityName } from '../scripts/build-poi-layers';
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

  it('POI_ICON_DEFS 涵蓋全部 25 種不重複子類別且兼具形狀與符號標記', () => {
    expect(POI_ICON_DEFS).toHaveLength(25);
    const keys = new Set(POI_ICON_DEFS.map((d) => d.key));
    expect(keys.size).toBe(25);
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

  it('8 個 POI 圖層皆具備圖例、預設中文名稱並歸入正確側欄分類', () => {
    const cases: Array<{ id: string; group: LayerEntry['group']; expectedCategory: 'transit' | 'living' | 'nimby' }> = [
      { id: 'poi-mrt-exits', group: 'transit', expectedCategory: 'transit' },
      { id: 'poi-youbike', group: 'transit', expectedCategory: 'transit' },
      { id: 'poi-bus-stops', group: 'transit', expectedCategory: 'transit' },
      { id: 'poi-medical', group: 'living', expectedCategory: 'living' },
      { id: 'poi-stores', group: 'living', expectedCategory: 'living' },
      { id: 'poi-parks', group: 'living', expectedCategory: 'living' },
      { id: 'poi-fuel', group: 'nimby', expectedCategory: 'nimby' },
      { id: 'poi-nimby-facilities', group: 'nimby', expectedCategory: 'nimby' },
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
});

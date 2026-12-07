import { describe, expect, it } from 'vitest';
import { sanitizeFacilityName } from '../scripts/build-poi-layers';
import { getLayerDisplayName, getLayerLegend, resolvePanelGroup } from '../src/layerTypes';
import type { LayerEntry } from '../src/layerTypes';
import {
  DENSE_POI_LAYER_IDS,
  POI_ICON_DEFS,
  POI_ICON_MIN_ZOOM,
  POI_MIN_ZOOM,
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

  it('POI_ICON_DEFS 涵蓋全部 17 種不重複子類別且兼具形狀與符號標記', () => {
    expect(POI_ICON_DEFS).toHaveLength(17);
    const keys = new Set(POI_ICON_DEFS.map((d) => d.key));
    expect(keys.size).toBe(17);
    for (const def of POI_ICON_DEFS) {
      expect(def.symbol.length).toBeGreaterThan(0);
      expect(def.shape.length).toBeGreaterThan(0);
      expect(getPoiSpriteId(def.key)).toBe(`poi-${def.key}`);
    }
    const dotExpr = buildPoiDotColorExpression();
    expect(dotExpr[0]).toBe('match');
    expect(POI_MIN_ZOOM).toBe(13);
    expect(POI_ICON_MIN_ZOOM).toBe(15);
    expect(DENSE_POI_LAYER_IDS.has('poi-bus-stops')).toBe(true);
    expect(isPoiLayerId('poi-mrt-exits')).toBe(true);
    expect(isPoiLayerId('price-points')).toBe(false);
  });

  it('公園、綠地與廣場各有可區分的圖示及圖例', () => {
    const icons = POI_ICON_DEFS.filter((def) => ['park', 'green-space', 'plaza'].includes(def.key));
    const legend = getLayerLegend('poi-parks');
    expect(new Set(icons.map((def) => def.shape)).size).toBe(3);
    expect(legend?.items.map((item) => item.label)).toEqual([
      '[園] 公園（圓形）',
      '[綠] 綠地（菱形）',
      '[廣] 廣場（方框）',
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

import { describe, expect, it } from 'vitest';
import {
  computeDistrictPriceTiers,
  districtPriceFillColorExpression,
} from '../src/districtPriceTiers';
import {
  computeBuildingPriceTiers,
  getUnitPriceTierStyle,
} from '../src/buildingPointsTypes';
import { getLayerLegend } from '../src/layerTypes';

/**
 * 在地化色階級距（2026-12-11 Barry 指示）：區均價五分位、建物單價
 * 6 等分位，圖例與地圖填色同源；小樣本／同值 graceful。
 */
describe('行政區均價級距（五分位）', () => {
  it('臺南型分布：切點落在該市區均價範圍，標籤與填色同源', () => {
    // 37 區均價約 12–48 萬（臺南量級），舊臺北切點 65 萬起會整片同色
    const values = Array.from({ length: 37 }, (_, i) => 12 + i);
    const tiers = computeDistrictPriceTiers(values)!;
    expect(tiers).not.toBeNull();
    expect(tiers.cutoffs).toHaveLength(4);
    expect(tiers.items).toHaveLength(5);
    for (let i = 1; i < tiers.cutoffs.length; i += 1) {
      expect(tiers.cutoffs[i]).toBeGreaterThan(tiers.cutoffs[i - 1]);
    }
    expect(tiers.cutoffs[3]).toBeLessThan(65);
    expect(tiers.items[0].label).toBe(`${tiers.cutoffs[0]} 萬以下`);
    expect(tiers.items[4].label).toBe(`${tiers.cutoffs[3]} 萬以上`);
    const expr = JSON.stringify(districtPriceFillColorExpression(tiers));
    for (const cutoff of tiers.cutoffs) expect(expr).toContain(String(cutoff));
    for (const item of tiers.items) expect(expr).toContain(item.color);
  });

  it('行政區少（新竹市 3 區）：切點嚴格遞增、不崩潰', () => {
    const tiers = computeDistrictPriceTiers([28.4, 35.2, 47.9])!;
    expect(tiers.items.length).toBeGreaterThanOrEqual(2);
    for (let i = 1; i < tiers.cutoffs.length; i += 1) {
      expect(tiers.cutoffs[i]).toBeGreaterThan(tiers.cutoffs[i - 1]);
    }
  });

  it('均價接近導致四捨五入重複：去除重複切點、級數減少', () => {
    const tiers = computeDistrictPriceTiers([30.1, 30.2, 30.3, 30.4, 44.0])!;
    const unique = new Set(tiers.cutoffs);
    expect(unique.size).toBe(tiers.cutoffs.length);
    expect(tiers.items).toHaveLength(tiers.cutoffs.length + 1);
  });

  it('無資料回 null；全同值退化單一級距；null 值忽略', () => {
    expect(computeDistrictPriceTiers([])).toBeNull();
    expect(computeDistrictPriceTiers([null, undefined])).toBeNull();
    const same = computeDistrictPriceTiers([30, 30.2, null])!;
    expect(same.cutoffs).toEqual([]);
    expect(same.items).toHaveLength(1);
    expect(same.items[0].label).toBe('約 30 萬');
  });

  it('圖例接動態級距；未載入時顯示提示且無寫死切點', () => {
    const tiers = computeDistrictPriceTiers([15, 20, 25, 30, 35, 40, 45, 50]);
    const legend = getLayerLegend('district-price', { districtPriceTiers: tiers })!;
    expect(legend.items.map((i) => i.label)).toEqual(tiers!.items.map((i) => i.label));
    const loading = getLayerLegend('district-price')!;
    expect(loading.items).toEqual([]);
    expect(loading.note).toContain('五分位');
    expect(JSON.stringify(loading)).not.toContain('65 萬');
  });
});

describe('建物單價級距（6 等分位）', () => {
  it('臺南型分布：6 級切點落在該市單價範圍', () => {
    const values = Array.from({ length: 600 }, (_, i) => 10 + (i / 600) * 50);
    const tiers = computeBuildingPriceTiers(values)!;
    expect(tiers.cuts).toHaveLength(5);
    expect(tiers.tiers).toHaveLength(6);
    expect(tiers.cuts[4]).toBeLessThan(55);
    expect(tiers.sampleCount).toBe(600);
    // 色階依在地化切點判定
    expect(getUnitPriceTierStyle(tiers.cuts[0] - 1, tiers).dot).toBe(tiers.tiers[0].dot);
    expect(getUnitPriceTierStyle(tiers.cuts[4] + 1, tiers).dot).toBe(tiers.tiers[5].dot);
    expect(getUnitPriceTierStyle(null, tiers).dot).toBe('#b0bec5');
  });

  it('樣本不足回 null；全同值退化單一級距', () => {
    expect(computeBuildingPriceTiers([20, 30, 40])).toBeNull();
    const same = computeBuildingPriceTiers(Array.from({ length: 40 }, () => 25.2))!;
    expect(same.cuts).toEqual([]);
    expect(same.tiers).toHaveLength(1);
  });

  it('圖例接動態級距並保留特殊交易項；未載入時顯示提示', () => {
    const values = Array.from({ length: 300 }, (_, i) => 12 + (i / 300) * 40);
    const tiers = computeBuildingPriceTiers(values);
    const legend = getLayerLegend('price-points', { buildingPriceTiers: tiers })!;
    expect(legend.items).toHaveLength(7);
    expect(legend.items[6].label).toContain('特殊交易');
    const loading = getLayerLegend('price-points')!;
    expect(loading.items).toHaveLength(1);
    expect(loading.note).toContain('載入後顯示切點');
  });
});

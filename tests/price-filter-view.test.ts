import { describe, expect, it } from 'vitest';
import { applyPriceFilterView, toPriceFilterView } from '../src/priceFilterView';
import { createDefaultSearchFilter } from '../src/searchFilter';

describe('priceFilterView：圖層面板金額元件（單一基準檢視）與唯一篩選狀態互轉', () => {
  const base = createDefaultSearchFilter();

  it('toPriceFilterView：沒有金額條件時為總價、不限、全部類型', () => {
    expect(toPriceFilterView(base)).toEqual({
      basis: 'total', minPrice: null, maxPrice: null, categories: base.categories,
    });
  });

  it('toPriceFilterView：只有單價範圍→單價基準；總價有值或兩者皆有→總價基準', () => {
    expect(toPriceFilterView({ ...base, unitMin: 55, unitMax: 90 })).toMatchObject({ basis: 'unit', minPrice: 55, maxPrice: 90 });
    expect(toPriceFilterView({ ...base, totalMax: 3000 })).toMatchObject({ basis: 'total', minPrice: null, maxPrice: 3000 });
    expect(toPriceFilterView({ ...base, unitMax: 60, totalMax: 3000 })).toMatchObject({ basis: 'total', maxPrice: 3000 });
  });

  it('toPriceFilterView：房屋類型原樣帶過去（複製，不共用參考）', () => {
    const search = { ...base, categories: ['highrise' as const] };
    const view = toPriceFilterView(search);
    expect(view.categories).toEqual(['highrise']);
    expect(view.categories).not.toBe(search.categories);
  });

  it('applyPriceFilterView：同基準只改該基準的上下限，其餘條件不動', () => {
    const search = { ...base, ageMax: 20, minScore: 60, hasManagementOnly: true };
    const next = applyPriceFilterView(search, { basis: 'total', minPrice: 2000, maxPrice: 3000, categories: [...base.categories] });
    expect(next).toMatchObject({ totalMin: 2000, totalMax: 3000, unitMin: null, unitMax: null, ageMax: 20, minScore: 60, hasManagementOnly: true });
  });

  it('applyPriceFilterView：切換基準會清掉舊基準的上下限（與舊元件「切換基準清空範圍」一致）', () => {
    const search = { ...base, totalMin: 2000, totalMax: 3000 };
    const next = applyPriceFilterView(search, { basis: 'unit', minPrice: null, maxPrice: null, categories: [...base.categories] });
    expect(next).toMatchObject({ totalMin: null, totalMax: null, unitMin: null, unitMax: null });
  });

  it('applyPriceFilterView：只改房屋類型時，不動任何金額條件', () => {
    const search = { ...base, totalMax: 3000, unitMin: 40 };
    const view = toPriceFilterView(search);
    const next = applyPriceFilterView(search, { ...view, categories: ['apartment'] });
    expect(next).toMatchObject({ totalMax: 3000, unitMin: 40, categories: ['apartment'] });
  });

  it('來回轉換不丟失單一基準的條件', () => {
    const search = { ...base, unitMin: 55, unitMax: 90, categories: ['highrise' as const, 'midrise' as const] };
    expect(applyPriceFilterView(search, toPriceFilterView(search))).toEqual(search);
  });
});

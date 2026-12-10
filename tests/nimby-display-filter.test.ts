import { describe, expect, it } from 'vitest';
import {
  NIMBY_DISPLAY_ONLY_SUBCATEGORIES,
  NIMBY_SCORED_SUBCATEGORIES,
  NIMBY_SUBCATEGORIES,
  applyNimbyDisplayPreset,
  buildNimbyMapFilter,
  createDefaultNimbyDisplayFilter,
  isNimbyDisplayFilterActive,
  loadNimbyDisplayFilterFromStorage,
  saveNimbyDisplayFilterToStorage,
  toggleNimbySubcategory,
  visibleNimbySubcategories,
} from '../src/nimbyDisplayFilter';

function fakeStorage(initial: Record<string, string> = {}) {
  const map = new Map(Object.entries(initial));
  return {
    getItem: (k: string) => map.get(k) ?? null,
    setItem: (k: string, v: string) => { map.set(k, v); },
    dump: () => Object.fromEntries(map),
  };
}

describe('嫌惡設施子類別顯示篩選（純顯示，不影響評分）', () => {
  it('子類別清單為規格的 12 類，計分項目為 9 類（不含矯正機關／機場／加油站與加氣站）', () => {
    expect(NIMBY_SUBCATEGORIES).toHaveLength(12);
    expect(NIMBY_SUBCATEGORIES).toContain('高壓電塔');
    expect(NIMBY_SUBCATEGORIES).toContain('寺廟／宮廟');
    expect(NIMBY_SUBCATEGORIES).toContain('加油站與加氣站');
    expect(NIMBY_DISPLAY_ONLY_SUBCATEGORIES).toEqual(['矯正機關', '機場', '加油站與加氣站']);
    expect(NIMBY_SCORED_SUBCATEGORIES).toHaveLength(9);
    expect(NIMBY_SCORED_SUBCATEGORIES).not.toContain('矯正機關');
    expect(NIMBY_SCORED_SUBCATEGORIES).not.toContain('機場');
    expect(NIMBY_SCORED_SUBCATEGORIES).not.toContain('加油站與加氣站');
    expect(NIMBY_SCORED_SUBCATEGORIES).toContain('寺廟／宮廟');
  });

  it('預設只勾計分項目（隱藏僅呈現的矯正機關／機場／加油站與加氣站），map filter 只含計分項目', () => {
    const state = createDefaultNimbyDisplayFilter();
    expect(new Set(state.hidden)).toEqual(new Set(['矯正機關', '機場', '加油站與加氣站']));
    expect(visibleNimbySubcategories(state)).toEqual([...NIMBY_SCORED_SUBCATEGORIES]);
    expect(isNimbyDisplayFilterActive(state)).toBe(true);
    const filter = buildNimbyMapFilter(state) as unknown[];
    expect(filter[0]).toBe('in');
    expect((filter[2] as unknown[])[1]).toEqual([...NIMBY_SCORED_SUBCATEGORIES]);
  });

  it('預設下取消勾選電塔後，map filter 的 literal 清單不含高壓電塔', () => {
    const state = toggleNimbySubcategory(createDefaultNimbyDisplayFilter(), '高壓電塔');
    expect(state.hidden).toEqual(['高壓電塔', '矯正機關', '機場', '加油站與加氣站']);
    const filter = buildNimbyMapFilter(state) as unknown[];
    expect(filter[0]).toBe('in');
    const literal = (filter[2] as unknown[])[1] as string[];
    expect(literal).not.toContain('高壓電塔');
    expect(literal).toContain('變電所');
    expect(literal).toHaveLength(8);
    // 再勾回來恢復預設（只看計分項目）
    const restored = toggleNimbySubcategory(state, '高壓電塔');
    expect(restored).toEqual(createDefaultNimbyDisplayFilter());
  });

  it('快捷：全部／只看計分項目／清空', () => {
    expect(applyNimbyDisplayPreset('all').hidden).toEqual([]);
    const scored = applyNimbyDisplayPreset('scored');
    expect(visibleNimbySubcategories(scored)).toEqual([...NIMBY_SCORED_SUBCATEGORIES]);
    expect(new Set(scored.hidden)).toEqual(new Set(['矯正機關', '機場', '加油站與加氣站']));
    const none = applyNimbyDisplayPreset('none');
    expect(visibleNimbySubcategories(none)).toEqual([]);
    expect(isNimbyDisplayFilterActive(none)).toBe(true);
  });

  it('偏好持久化：存入後重新讀取沿用；損壞內容安全退回預設', () => {
    const storage = fakeStorage();
    const state = toggleNimbySubcategory(createDefaultNimbyDisplayFilter(), '寺廟／宮廟');
    saveNimbyDisplayFilterToStorage(state, storage);
    expect(loadNimbyDisplayFilterFromStorage(storage).hidden).toEqual(['寺廟／宮廟', '矯正機關', '機場', '加油站與加氣站']);

    const broken = fakeStorage({ 'taiwan-house-check.nimbyDisplayFilter': '{not-json' });
    expect(new Set(loadNimbyDisplayFilterFromStorage(broken).hidden)).toEqual(new Set(['矯正機關', '機場', '加油站與加氣站']));

    const unknown = fakeStorage({
      'taiwan-house-check.nimbyDisplayFilter': JSON.stringify({ hidden: ['不存在的類別', '機場'] }),
    });
    expect(loadNimbyDisplayFilterFromStorage(unknown).hidden).toEqual(['機場', '加油站與加氣站']);
  });

  it('遷移：舊版已存偏好未提及加油站時補隱藏（舊預設為關閉）；全部顯示則不補', () => {
    // 舊版預設（只看計分項目）存的是兩項：讀回來要補上加油站，維持舊預設不變。
    const oldDefault = fakeStorage({
      'taiwan-house-check.nimbyDisplayFilter': JSON.stringify({ hidden: ['矯正機關', '機場'] }),
    });
    expect(loadNimbyDisplayFilterFromStorage(oldDefault).hidden).toEqual(['矯正機關', '機場', '加油站與加氣站']);

    // 舊版自訂隱藏（只藏變電所）：同樣補上加油站。
    const oldCustom = fakeStorage({
      'taiwan-house-check.nimbyDisplayFilter': JSON.stringify({ hidden: ['變電所'] }),
    });
    expect(loadNimbyDisplayFilterFromStorage(oldCustom).hidden).toEqual(['變電所', '加油站與加氣站']);

    // 全部顯示（hidden 為空）：不補，加油站維持可見。
    const all = fakeStorage({
      'taiwan-house-check.nimbyDisplayFilter': JSON.stringify({ hidden: [] }),
    });
    expect(loadNimbyDisplayFilterFromStorage(all).hidden).toEqual([]);

    // 新版已含加油站的偏好：不再重複補。
    const withFuel = fakeStorage({
      'taiwan-house-check.nimbyDisplayFilter': JSON.stringify({ hidden: ['機場', '加油站與加氣站'] }),
    });
    expect(loadNimbyDisplayFilterFromStorage(withFuel).hidden).toEqual(['機場', '加油站與加氣站']);
  });
});

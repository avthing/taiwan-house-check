import { describe, expect, it } from 'vitest';
import {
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
  it('子類別清單為規格的 11 類，計分項目為 9 類（不含矯正機關／機場）', () => {
    expect(NIMBY_SUBCATEGORIES).toHaveLength(11);
    expect(NIMBY_SUBCATEGORIES).toContain('高壓電塔');
    expect(NIMBY_SUBCATEGORIES).toContain('寺廟／宮廟');
    expect(NIMBY_SCORED_SUBCATEGORIES).toHaveLength(9);
    expect(NIMBY_SCORED_SUBCATEGORIES).not.toContain('矯正機關');
    expect(NIMBY_SCORED_SUBCATEGORIES).not.toContain('機場');
    expect(NIMBY_SCORED_SUBCATEGORIES).toContain('寺廟／宮廟');
  });

  it('預設全部勾選（全部顯示），且不套 MapLibre filter', () => {
    const state = createDefaultNimbyDisplayFilter();
    expect(state.hidden).toEqual([]);
    expect(visibleNimbySubcategories(state)).toEqual([...NIMBY_SUBCATEGORIES]);
    expect(isNimbyDisplayFilterActive(state)).toBe(false);
    expect(buildNimbyMapFilter(state)).toBeNull();
  });

  it('取消勾選電塔後，map filter 的 literal 清單不含高壓電塔', () => {
    const state = toggleNimbySubcategory(createDefaultNimbyDisplayFilter(), '高壓電塔');
    expect(state.hidden).toEqual(['高壓電塔']);
    const filter = buildNimbyMapFilter(state) as unknown[];
    expect(filter[0]).toBe('in');
    const literal = (filter[2] as unknown[])[1] as string[];
    expect(literal).not.toContain('高壓電塔');
    expect(literal).toContain('變電所');
    expect(literal).toHaveLength(10);
    // 再勾回來恢復全部顯示
    const restored = toggleNimbySubcategory(state, '高壓電塔');
    expect(buildNimbyMapFilter(restored)).toBeNull();
  });

  it('快捷：全部／只看計分項目／清空', () => {
    expect(applyNimbyDisplayPreset('all').hidden).toEqual([]);
    const scored = applyNimbyDisplayPreset('scored');
    expect(visibleNimbySubcategories(scored)).toEqual([...NIMBY_SCORED_SUBCATEGORIES]);
    expect(new Set(scored.hidden)).toEqual(new Set(['矯正機關', '機場']));
    const none = applyNimbyDisplayPreset('none');
    expect(visibleNimbySubcategories(none)).toEqual([]);
    expect(isNimbyDisplayFilterActive(none)).toBe(true);
  });

  it('偏好持久化：存入後重新讀取沿用；損壞內容安全退回預設', () => {
    const storage = fakeStorage();
    const state = toggleNimbySubcategory(createDefaultNimbyDisplayFilter(), '寺廟／宮廟');
    saveNimbyDisplayFilterToStorage(state, storage);
    expect(loadNimbyDisplayFilterFromStorage(storage).hidden).toEqual(['寺廟／宮廟']);

    const broken = fakeStorage({ 'taiwan-house-check.nimbyDisplayFilter': '{not-json' });
    expect(loadNimbyDisplayFilterFromStorage(broken).hidden).toEqual([]);

    const unknown = fakeStorage({
      'taiwan-house-check.nimbyDisplayFilter': JSON.stringify({ hidden: ['不存在的類別', '機場'] }),
    });
    expect(loadNimbyDisplayFilterFromStorage(unknown).hidden).toEqual(['機場']);
  });
});

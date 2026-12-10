import { describe, expect, it } from 'vitest';
import {
  LAYER_GROUP_COLLAPSED_STORAGE_KEY,
  loadCollapsedLayerGroups,
  saveCollapsedLayerGroups,
} from '../src/layerGroupCollapsed';

const IDS = ['district', 'hazard', 'transit', 'living', 'nimby'] as const;

function fakeStorage(initial: Record<string, string> = {}): Storage {
  const store = new Map(Object.entries(initial));
  return {
    getItem: (key: string) => store.get(key) ?? null,
    setItem: (key: string, value: string) => { store.set(key, value); },
    removeItem: (key: string) => { store.delete(key); },
    clear: () => { store.clear(); },
    key: (index: number) => [...store.keys()][index] ?? null,
    get length() { return store.size; },
  } as Storage;
}

describe('圖層群組收合狀態（localStorage，不進 URL）', () => {
  it('無值時全部摺疊', () => {
    expect(loadCollapsedLayerGroups(IDS, fakeStorage())).toEqual({
      district: true,
      hazard: true,
      transit: true,
      living: true,
      nimby: true,
    });
  });

  it('只保留已知分類的布林值，未知分類與非布林值忽略', () => {
    const storage = fakeStorage({
      [LAYER_GROUP_COLLAPSED_STORAGE_KEY]: JSON.stringify({
        hazard: false,
        nimby: true,
        unknown: true,
        transit: 'yes',
      }),
    });
    expect(loadCollapsedLayerGroups(IDS, storage)).toEqual({
      district: true,
      hazard: false,
      transit: true,
      living: true,
      nimby: true,
    });
  });

  it('無效 JSON／非物件時安全退回全部摺疊', () => {
    expect(loadCollapsedLayerGroups(IDS, fakeStorage({ [LAYER_GROUP_COLLAPSED_STORAGE_KEY]: '{bad' }))).toEqual({
      district: true,
      hazard: true,
      transit: true,
      living: true,
      nimby: true,
    });
    expect(loadCollapsedLayerGroups(IDS, fakeStorage({ [LAYER_GROUP_COLLAPSED_STORAGE_KEY]: '[true]' }))).toEqual({
      district: true,
      hazard: true,
      transit: true,
      living: true,
      nimby: true,
    });
  });

  it('寫回後可再讀回', () => {
    const storage = fakeStorage();
    saveCollapsedLayerGroups({ district: false, hazard: true, transit: false, living: false, nimby: false }, storage);
    expect(loadCollapsedLayerGroups(IDS, storage).district).toBe(false);
    expect(loadCollapsedLayerGroups(IDS, storage).hazard).toBe(true);
  });
});

/**
 * 圖層預設透明度（純函式，不依賴 maplibre-gl）。
 *
 * 原在 src/overlayLayers.ts；Phase 3 將其抽出，讓 store（mapStore.ts）
 * 引用時不會連帶載入 maplibre-gl（jsdom 下 URL.createObjectURL 不存在，
 * 單元測試會在 import 時崩潰）。
 */
import { isPoiLayerId } from './poiIconSprites';

/** 學區圖層：一次只開一個（兩組色塊疊在一起看不出屬於哪一區）。 */
export const SCHOOL_LAYER_IDS = ['school-elementary', 'school-junior'] as const;

export function isSchoolLayerId(layerId: string): boolean {
  return (SCHOOL_LAYER_IDS as readonly string[]).includes(layerId);
}

/** 啟用集合裡有多個學區圖層時只留第一個（分享網址、全選等路徑）。 */
export function exclusiveSchoolLayers(ids: Iterable<string>): Set<string> {
  const set = new Set(ids);
  SCHOOL_LAYER_IDS.filter((id) => set.has(id)).slice(1).forEach((id) => set.delete(id));
  return set;
}

/** 各圖層的預設透明度（0–1；與 Phase 2 前 TaipeiMap 的初始值一致）。 */
export function defaultOpacityFor(layerId: string): number {
  if (layerId === 'active-fault' || isPoiLayerId(layerId)) return 0.95;
  if (layerId === 'district-price' || isSchoolLayerId(layerId)) return 0.35;
  return 0.72;
}

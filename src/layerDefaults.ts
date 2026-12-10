/**
 * 圖層預設透明度（純函式，不依賴 maplibre-gl）。
 *
 * 原在 src/overlayLayers.ts；Phase 3 將其抽出，讓 store（mapStore.ts）
 * 引用時不會連帶載入 maplibre-gl（jsdom 下 URL.createObjectURL 不存在，
 * 單元測試會在 import 時崩潰）。
 */
import { isPoiLayerId } from './poiIconSprites';

/** 各圖層的預設透明度（0–1；與 Phase 2 前 TaipeiMap 的初始值一致）。 */
export function defaultOpacityFor(layerId: string): number {
  if (layerId === 'active-fault' || isPoiLayerId(layerId)) return 0.95;
  if (layerId === 'district-price') return 0.35;
  return 0.72;
}

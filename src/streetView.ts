import type { LngLat } from './focusMode';

export function streetViewUrl(coordinates?: LngLat | null): string | null {
  if (!coordinates) return null;
  const [lng, lat] = coordinates;
  if (!Number.isFinite(lng) || !Number.isFinite(lat)) return null;
  return `https://www.google.com/maps/@?api=1&map_action=pano&viewpoint=${lat.toFixed(6)},${lng.toFixed(6)}`;
}

/**
 * ShadeMap 外連，帶台灣當天上午 9 點（晚上點開時若帶目前時間，整張圖是黑的）。
 * 網址格式沒有官方文件，2026-12-22 實測可用；壞掉時只影響這個連結。
 */
export function shadeMapUrl(coordinates?: LngLat | null, now: number = Date.now()): string | null {
  if (!coordinates) return null;
  const [lng, lat] = coordinates;
  if (!Number.isFinite(lng) || !Number.isFinite(lat)) return null;
  const local = new Date(now + 8 * 3_600_000);
  const nineAm = Date.UTC(local.getUTCFullYear(), local.getUTCMonth(), local.getUTCDate(), 1);
  return `https://shademap.app/@${lat.toFixed(6)},${lng.toFixed(6)},17z,${nineAm}t,0b,0p`;
}

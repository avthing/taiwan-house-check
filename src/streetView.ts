import type { LngLat } from './focusMode';

export function streetViewUrl(coordinates?: LngLat | null): string | null {
  if (!coordinates) return null;
  const [lng, lat] = coordinates;
  if (!Number.isFinite(lng) || !Number.isFinite(lat)) return null;
  return `https://www.google.com/maps/@?api=1&map_action=pano&viewpoint=${lat.toFixed(6)},${lng.toFixed(6)}`;
}

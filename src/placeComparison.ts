import { getCityConfig } from './cityConfig';
import type { BuildingLivabilityScore } from './livabilityScore';

export const COMPARISON_SLOTS = ['A', 'B'] as const;
export const COMPARISON_SOURCES = ['building', 'point', 'locate', 'search'] as const;
export type ComparisonSlot = typeof COMPARISON_SLOTS[number];
export type ComparisonSource = typeof COMPARISON_SOURCES[number];

export type ComparisonPlace = {
  lng: number;
  lat: number;
  source?: ComparisonSource;
  label?: string | null;
  buildingScore?: BuildingLivabilityScore;
};

export type ComparisonPlaces = Record<ComparisonSlot, ComparisonPlace | null>;
export const EMPTY_COMPARISON: ComparisonPlaces = { A: null, B: null };
export const COMPARISON_CITY_NOTICE = '切換縣市，已清空比較地點。';
export const COMPARISON_INVALID_NOTICE = '已略過格式錯誤或不在目前縣市的比較地點。';
export const COMPARISON_OUTSIDE_NOTICE = '只能比較同一縣市的地點。請在目前縣市內選點。';

export function isWithinCityBounds(place: ComparisonPlace, cityId: string): boolean {
  const [west, south, east, north] = getCityConfig(cityId).bbox;
  return place.lng >= west && place.lng <= east && place.lat >= south && place.lat <= north;
}

// 約 0.1 公尺。加入比較時就以同一精度存座標，網址重整後分數才不會變。
const URL_DECIMALS = 6;

export function encodeComparisonCoordinates({ lng, lat }: ComparisonPlace): string {
  return `${lng.toFixed(URL_DECIMALS)},${lat.toFixed(URL_DECIMALS)}`;
}

/** 約 10 公尺內視為同一個地點。 */
const samePlaceKey = ({ lng, lat }: ComparisonPlace) => `${lng.toFixed(4)},${lat.toFixed(4)}`;

/** 回饋會建立公開 issue，略過專供使用者複製、分享的地點座標。 */
export function omitComparisonFromUrl(href: string): string {
  const url = new URL(href);
  if (!url.searchParams.has('cmpA') && !url.searchParams.has('cmpB')) return href;
  url.searchParams.delete('cmpA');
  url.searchParams.delete('cmpB');
  return url.href;
}

export function comparisonSlotFor(places: ComparisonPlaces, place: ComparisonPlace) {
  const key = samePlaceKey(place);
  return COMPARISON_SLOTS.find((slot) => {
    const held = places[slot];
    return held && samePlaceKey(held) === key;
  });
}

export function addComparisonPlace(places: ComparisonPlaces, place: ComparisonPlace, cityId: string) {
  if (!isWithinCityBounds(place, cityId) || comparisonSlotFor(places, place)) return places;
  const slot = COMPARISON_SLOTS.find((key) => !places[key]);
  if (!slot) return places;
  const lng = Number(place.lng.toFixed(URL_DECIMALS));
  const lat = Number(place.lat.toFixed(URL_DECIMALS));
  return { ...places, [slot]: { ...place, lng, lat } };
}

export function removeComparisonPlace(places: ComparisonPlaces, slot: ComparisonSlot): ComparisonPlaces {
  return places[slot] ? { ...places, [slot]: null } : places;
}

export function swapComparisonPlaces(places: ComparisonPlaces): ComparisonPlaces {
  return { A: places.B, B: places.A };
}

export function clearComparisonForCityChange(places: ComparisonPlaces) {
  return {
    comparisonPlaces: EMPTY_COMPARISON,
    comparisonOpen: false,
    comparisonNotice: places.A || places.B ? COMPARISON_CITY_NOTICE : null,
  };
}

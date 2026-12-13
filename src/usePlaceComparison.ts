import { useEffect, useState, useSyncExternalStore } from 'react';
import type { RefObject } from 'react';
import { Marker } from 'maplibre-gl';
import type { Map as MapLibreMap } from 'maplibre-gl';
import { INSPECTOR_WIDTH_MOBILE_BREAKPOINT } from './inspectorWidth';
import type { BoundaryFeatureCollection } from './locationMeasure';
import type { JsonFetcher, LocationScorer } from './locationScore';
import { COMPARISON_SLOTS } from './placeComparison';
import type { ComparisonPlaces, ComparisonSlot } from './placeComparison';
import { scoreComparisonPlace } from './placeComparisonScore';
import styles from './PlaceComparison.module.css';

const DESKTOP_QUERY = `(min-width: ${INSPECTOR_WIDTH_MOBILE_BREAKPOINT}px)`;
const isDesktop = () => window.matchMedia?.(DESKTOP_QUERY).matches ?? window.innerWidth >= INSPECTOR_WIDTH_MOBILE_BREAKPOINT;

function subscribeToDesktopChange(listener: () => void) {
  const query = window.matchMedia?.(DESKTOP_QUERY);
  query?.addEventListener('change', listener);
  return () => query?.removeEventListener('change', listener);
}

export function useDesktopComparison() {
  return useSyncExternalStore(subscribeToDesktopChange, isDesktop, () => false);
}

export function useComparisonMarkers(
  map: RefObject<MapLibreMap | null>,
  readyTick: number,
  enabled: boolean,
  places: ComparisonPlaces,
) {
  // 只管理 A／B 標記。底圖重建時等新的 ready 訊號，並清理此輪建立的標記。
  useEffect(() => {
    const instance = map.current;
    if (!enabled || !instance || typeof Marker !== 'function') return;
    const markers: Marker[] = [];
    for (const slot of COMPARISON_SLOTS) {
      const place = places[slot];
      if (!place) continue;
      const pin = document.createElement('div');
      pin.className = styles.pin;
      pin.dataset.comparisonPin = slot;
      pin.setAttribute('role', 'img');
      pin.setAttribute('aria-label', `比較地點 ${slot}`);
      pin.textContent = slot;
      markers.push(new Marker({ element: pin, anchor: 'bottom' })
        .setLngLat([place.lng, place.lat])
        .addTo(instance));
    }
    return () => { for (const marker of markers) marker.remove(); };
  }, [map, readyTick, enabled, places]);
}

export function useComparisonBoundary(url: string | undefined, fetchJson: JsonFetcher) {
  const [result, setResult] = useState<{ url: string; boundary: BoundaryFeatureCollection | null }>();
  useEffect(() => {
    if (!url) return;
    let active = true;
    void fetchJson(url).then((data) => {
      const boundary = data as BoundaryFeatureCollection | null;
      if (active) setResult({ url, boundary: Array.isArray(boundary?.features) && boundary.features.length ? boundary : null });
    }).catch(() => {
      if (active) setResult({ url, boundary: null });
    });
    return () => { active = false; };
  }, [url, fetchJson]);
  if (!url) return null;
  return result?.url === url ? result.boundary : undefined;
}

type SlotScores = Record<ComparisonSlot, ReturnType<typeof scoreComparisonPlace> | null>;

export function useComparisonScores(
  enabled: boolean,
  places: ComparisonPlaces,
  getScorer: () => Promise<LocationScorer>,
  options: Parameters<typeof scoreComparisonPlace>[2],
) {
  const [result, setResult] = useState<{
    places: ComparisonPlaces;
    getScorer: typeof getScorer;
    options: typeof options;
    slots: SlotScores | null;
  }>();
  useEffect(() => {
    if (!enabled) return;
    let active = true;
    void getScorer().then((scorer) => {
      if (!active) return;
      const slots: SlotScores = { A: null, B: null };
      for (const slot of COMPARISON_SLOTS) {
        const place = places[slot];
        if (place) slots[slot] = scoreComparisonPlace(place, scorer, options);
      }
      setResult({ places, getScorer, options, slots });
    }).catch(() => {
      if (active) setResult({ places, getScorer, options, slots: null });
    });
    return () => { active = false; };
  }, [enabled, getScorer, options, places]);
  if (!enabled || result?.places !== places || result.getScorer !== getScorer || result.options !== options) return undefined;
  return result.slots;
}

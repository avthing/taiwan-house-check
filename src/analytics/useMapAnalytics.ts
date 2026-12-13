import { useEffect, useRef, useState } from 'react';
import type { BuildingPointProperties } from '../buildingPointsTypes';
import { DEFAULT_CITY_ID } from '../cityConfig';
import type { FinderCriteria } from '../conditionFinder';
import { getConsent, subscribeConsent } from '../consent/consent';
import type { LayerLoadStateMap } from '../layerLoading';
import { mapStore } from '../store/mapStore';
import type { FinderFilterEvent } from './events';
import { createFilterReporter, exploreFilterKey, finderFilterKey, serializeExploreFilters, serializeFinderFilters } from './filters';
import { track } from './track';
import { usePageAnalytics } from './usePageAnalytics';

type MapActivity = {
  cityId: string;
  selectedBuilding: BuildingPointProperties | null;
  locationOpen: boolean;
  comparisonOpen?: boolean;
  layerLoadStates: LayerLoadStateMap;
  mapFailed: boolean;
  releaseUnavailable: boolean;
};

export function useMapAnalytics(activity: MapActivity) {
  usePageAnalytics('map');
  const [filters] = useState(() => createFilterReporter((props) => track('filter_apply', props)));
  const trackedCity = useRef(false);

  useEffect(() => {
    function updateConsent() {
      if (getConsent() !== 'granted') {
        trackedCity.current = false;
        filters.clear();
        return;
      }
      if (trackedCity.current) return;
      trackedCity.current = true;
      const { cityId } = mapStore.getState();
      if (cityId !== DEFAULT_CITY_ID) track('city_change', { city: cityId });
    }

    updateConsent();
    const unsubscribeConsent = subscribeConsent(updateConsent);
    const unsubscribeStore = mapStore.subscribe((next, prev) => {
      if (getConsent() !== 'granted') return;
      if (next.cityId !== prev.cityId) track('city_change', { city: next.cityId });
      if (next.mode !== prev.mode) track('mode_change', { mode: next.mode });
      // manifest 重算預設圖層時不代表使用者切換。
      if (next.enabledLayerIds !== prev.enabledLayerIds && next.defaultEnabledLayerIds === prev.defaultEnabledLayerIds) {
        for (const layerId of next.enabledLayerIds) {
          if (!prev.enabledLayerIds.has(layerId)) track('layer_toggle', { layerId, on: true });
        }
        for (const layerId of prev.enabledLayerIds) {
          if (!next.enabledLayerIds.has(layerId)) track('layer_toggle', { layerId, on: false });
        }
      }
      if ((next.priceFilter !== prev.priceFilter || next.searchFilter !== prev.searchFilter ||
           next.nimbyDisplayFilter !== prev.nimbyDisplayFilter) && exploreFilterKey(next) !== exploreFilterKey(prev)) {
        filters.schedule('explore', serializeExploreFilters(next));
      }
    });
    return () => {
      unsubscribeConsent();
      unsubscribeStore();
      filters.clear();
    };
  }, [filters]);

  const { cityId, selectedBuilding, locationOpen, comparisonOpen, layerLoadStates, mapFailed, releaseUnavailable } = activity;
  const previous = useRef<MapActivity | null>(null);
  useEffect(() => {
    const last = previous.current;
    previous.current = { cityId, selectedBuilding, locationOpen, comparisonOpen, layerLoadStates, mapFailed, releaseUnavailable };
    if (getConsent() !== 'granted') return;
    if (selectedBuilding && (selectedBuilding.id !== last?.selectedBuilding?.id || cityId !== last?.cityId)) {
      track('building_open', { city: cityId, district: selectedBuilding.district, category: selectedBuilding.buildingCategory ?? 'other' });
    }
    if (locationOpen && !last?.locationOpen) track('location_score_open', { city: cityId });
    if (comparisonOpen && (!last?.comparisonOpen || cityId !== last.cityId)) track('compare_open', { city: cityId });
    if (mapFailed && !last?.mapFailed) track('map_error', { kind: 'init' });
    if (releaseUnavailable && !last?.releaseUnavailable) track('map_error', { kind: 'manifest' });
    if (layerLoadStates !== last?.layerLoadStates) {
      for (const [layerId, state] of Object.entries(layerLoadStates)) {
        if (state === 'error' && last?.layerLoadStates[layerId] !== 'error') {
          track('layer_error', { layerId, kind: 'load' });
        }
      }
    }
  }, [cityId, selectedBuilding, locationOpen, comparisonOpen, layerLoadStates, mapFailed, releaseUnavailable]);

  return (surface: FinderFilterEvent['surface'], next: FinderCriteria, prev: FinderCriteria) => {
    if (getConsent() === 'granted' && finderFilterKey(next) !== finderFilterKey(prev)) {
      filters.schedule('finder', serializeFinderFilters(next, surface));
    }
  };
}

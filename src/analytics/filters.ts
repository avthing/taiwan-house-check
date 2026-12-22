import { CITY_CONFIGS } from '../cityConfig';
import type { FinderCriteria } from '../conditionFinder';
import { createDefaultNimbyDisplayFilter } from '../nimbyDisplayFilter';
import { isCategoryFilterActive } from '../priceFilter';
import type { MapStoreState } from '../store/mapStore';
import { ageBand, areaBand, distanceBand, scoreBand, sortedList, totalPriceBand, unitPriceBand } from './bands';
import type { ExploreFilterEvent, FinderFilterEvent, FilterEvent } from './events';

export type ExploreFilters = Pick<MapStoreState, 'searchFilter' | 'nimbyDisplayFilter'>;

const defaultNimbyHidden = sortedList(createDefaultNimbyDisplayFilter().hidden);
const allCities = sortedList(CITY_CONFIGS.map(({ id }) => id));

export function serializeExploreFilters({ searchFilter, nimbyDisplayFilter }: ExploreFilters): ExploreFilterEvent | null {
  const props: ExploreFilterEvent = { surface: 'explore' };
  const { totalMin, totalMax, unitMin, unitMax, minScore, ageMin, ageMax, post921Only, newSeismic, hasManagementOnly } = searchFilter;
  if (totalMin !== null) props.totalMin = totalPriceBand(totalMin);
  if (totalMax !== null) props.totalMax = totalPriceBand(totalMax);
  if (unitMin !== null) props.unitMin = unitPriceBand(unitMin);
  if (unitMax !== null) props.unitMax = unitPriceBand(unitMax);
  const minAreaBand = areaBand(searchFilter.areaMin);
  const maxAreaBand = areaBand(searchFilter.areaMax);
  if (minAreaBand !== undefined) props.areaMin = minAreaBand;
  if (maxAreaBand !== undefined) props.areaMax = maxAreaBand;
  if (searchFilter.rooms.length > 0) props.rooms = sortedList(searchFilter.rooms.map(String));
  if (minScore !== null) props.score = scoreBand(minScore);
  const minAgeBand = ageBand(ageMin);
  const maxAgeBand = ageBand(ageMax);
  if (minAgeBand !== undefined) props.ageMin = minAgeBand;
  if (maxAgeBand !== undefined) props.ageMax = maxAgeBand;
  if (post921Only) props.post921Only = post921Only;
  if (newSeismic) props.newSeismic = newSeismic;
  if (hasManagementOnly) props.hasManagementOnly = hasManagementOnly;
  if (searchFilter.mrtMaxM !== null) props.mrt = distanceBand(searchFilter.mrtMaxM);
  if (searchFilter.busMaxM !== null) props.bus = distanceBand(searchFilter.busMaxM);
  if (searchFilter.facilities.length > 0) {
    props.facilities = sortedList(searchFilter.facilities);
    props.facilityDistance = distanceBand(searchFilter.facilityDistanceM);
  }
  if (searchFilter.excludeNimby) props.excludeNimby = searchFilter.excludeNimby;
  if (searchFilter.excludeHazard) props.excludeHazard = searchFilter.excludeHazard;

  // 金額範圍已併入單價／總價上下限（上面的 totalMin…unitMax），不再另送 priceBasis／priceMin／priceMax。
  if (isCategoryFilterActive(searchFilter)) props.categories = sortedList(searchFilter.categories);

  const hidden = sortedList(nimbyDisplayFilter.hidden);
  if (hidden !== defaultNimbyHidden) props.nimbyHidden = hidden;

  return Object.values(props).some((value, i) => i > 0 && value !== undefined) ? props : null;
}

export function serializeFinderFilters(
  criteria: FinderCriteria, surface: FinderFilterEvent['surface'],
): FinderFilterEvent | null {
  const props: FinderFilterEvent = { surface };
  const cities = sortedList(criteria.cities);
  if (cities !== allCities) props.cities = cities;
  if (criteria.totalPriceMax !== null) props.totalMax = totalPriceBand(criteria.totalPriceMax);
  if (criteria.unitPriceMax !== null) props.unitMax = unitPriceBand(criteria.unitPriceMax);
  const minAgeBand = ageBand(criteria.ageMin);
  const maxAgeBand = ageBand(criteria.ageMax);
  if (minAgeBand !== undefined) props.ageMin = minAgeBand;
  if (maxAgeBand !== undefined) props.ageMax = maxAgeBand;
  if (criteria.post921) props.post921 = criteria.post921;
  if (criteria.newSeismic) props.newSeismic = criteria.newSeismic;
  if (criteria.mrtMaxM !== null) props.mrt = distanceBand(criteria.mrtMaxM);
  if (criteria.busMaxM !== null) props.bus = distanceBand(criteria.busMaxM);
  if (criteria.facilityDistanceM !== 500 || criteria.facilities.length > 0) {
    props.facilityDistance = distanceBand(criteria.facilityDistanceM);
  }
  if (criteria.facilities.length > 0) props.facilities = sortedList(criteria.facilities);
  if (criteria.excludeNimby) props.excludeNimby = criteria.excludeNimby;
  if (criteria.excludeHazard) props.excludeHazard = criteria.excludeHazard;
  if (criteria.includeTempleNimby) props.includeTempleNimby = criteria.includeTempleNimby;
  return Object.values(props).some((value, i) => i > 0 && value !== undefined) ? props : null;
}

// 比較鍵保留完整條件，只留在瀏覽器記憶體。屋齡等原始數值即使落在同一級距，仍重新計時。
export function exploreFilterKey({ searchFilter, nimbyDisplayFilter }: ExploreFilters): string {
  return JSON.stringify([
    { ...searchFilter, categories: sortedList(searchFilter.categories) },
    sortedList(nimbyDisplayFilter.hidden),
  ]);
}

export function finderFilterKey(criteria: FinderCriteria): string {
  return JSON.stringify({
    ...criteria,
    cities: sortedList(criteria.cities),
    facilities: sortedList(criteria.facilities),
  });
}

export function createFilterReporter(send: (props: FilterEvent) => void) {
  const timers = new Map<'explore' | 'finder', ReturnType<typeof setTimeout>>();

  function cancel(group: 'explore' | 'finder') {
    clearTimeout(timers.get(group));
    timers.delete(group);
  }

  return {
    schedule(group: 'explore' | 'finder', props: FilterEvent | null) {
      cancel(group);
      if (!props) return;
      timers.set(group, setTimeout(() => {
        timers.delete(group);
        send(props);
      }, 2000));
    },
    clear() {
      cancel('explore');
      cancel('finder');
    },
  };
}

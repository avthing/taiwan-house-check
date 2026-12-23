import type { BuildingCategory } from '../buildingPointsTypes';
import type { AGE_BANDS, AREA_BANDS } from './bands';
import type { ComparisonSource } from '../placeComparison';

export type AnalyticsPage = 'intro' | 'map' | 'sources' | 'privacy' | 'guides' | 'trends';
export type LayerErrorKind = 'load' | 'timeout' | 'http';
type AreaBand = (typeof AREA_BANDS)[number];
type AgeBand = (typeof AGE_BANDS)[number];

export type ExploreFilterEvent = {
  surface: 'explore';
  totalMin?: string;
  totalMax?: string;
  unitMin?: string;
  unitMax?: string;
  areaMin?: AreaBand;
  areaMax?: AreaBand;
  /** 幾房（1–4，4＝4 房以上），逗號分隔。 */
  rooms?: string;
  score?: string;
  ageMin?: AgeBand;
  ageMax?: AgeBand;
  post921Only?: boolean;
  newSeismic?: boolean;
  hasManagementOnly?: boolean;
  priceBasis?: 'total' | 'unit';
  priceMin?: string;
  priceMax?: string;
  categories?: string;
  nimbyHidden?: string;
  mrt?: string;
  bus?: string;
  facilityDistance?: string;
  facilities?: string;
  excludeNimby?: boolean;
  excludeHazard?: boolean;
};

export type FinderFilterEvent = {
  surface: 'finder' | 'quick';
  cities?: string;
  totalMax?: string;
  unitMax?: string;
  ageMin?: AgeBand;
  ageMax?: AgeBand;
  post921?: boolean;
  newSeismic?: boolean;
  mrt?: string;
  bus?: string;
  facilityDistance?: string;
  facilities?: string;
  excludeNimby?: boolean;
  excludeHazard?: boolean;
  includeTempleNimby?: boolean;
};

export type FilterEvent = ExploreFilterEvent | FinderFilterEvent;

export type AnalyticsEvents = {
  page_view: { page: AnalyticsPage };
  city_change: { city: string };
  mode_change: { mode: 'novice' | 'expert' };
  filter_apply: FilterEvent;
  building_open: { city: string; district: string; category: BuildingCategory };
  location_score_open: { city: string };
  compare_add: { city: string; source: ComparisonSource };
  compare_open: { city: string };
  compare_share: { city: string };
  layer_toggle: { layerId: string; on: boolean };
  source_view: Record<string, never>;
  feedback_submit: { ok: boolean };
  layer_error: { layerId: string; kind: LayerErrorKind };
  map_error: { kind: 'init' | 'manifest' };
};
export const VISITOR_ID_PATTERN = /^[0-9a-f]{8}-[0-9a-f]{4}-4[0-9a-f]{3}-[89ab][0-9a-f]{3}-[0-9a-f]{12}$/;

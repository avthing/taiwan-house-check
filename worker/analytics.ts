import { z } from 'zod';
import type { AnalyticsEngineDataset, AnalyticsEngineDataPoint } from '@cloudflare/workers-types/index.ts';
import { BUILDING_CATEGORY_LIST } from '../src/buildingPointsTypes';
import { CITY_CONFIGS } from '../src/cityConfig';
import { FINDER_FACILITY_LIST } from '../src/conditionFinder';
import { NIMBY_SUBCATEGORIES } from '../src/nimbyDisplayFilter';
import { AGE_BANDS, AREA_BANDS, DISTANCE_BANDS, SCORE_BANDS, TOTAL_PRICE_BANDS, UNIT_PRICE_BANDS, sortedList } from '../src/analytics/bands';
import { DISTRICTS_BY_CITY } from '../src/analytics/districts';
import { VISITOR_ID_PATTERN } from '../src/analytics/events';
import { COMPARISON_SOURCES } from '../src/placeComparison';

export type AnalyticsEnv = { EVENTS?: AnalyticsEngineDataset };

const MAX_BODY_BYTES = 2048;
const cityIds = CITY_CONFIGS.map(({ id }) => id);
const categories = BUILDING_CATEGORY_LIST.map(({ id }) => id);
const districtNames = [...new Set(Object.values(DISTRICTS_BY_CITY).flat())];
const city = z.enum(cityIds);
const layerId = z.enum([
  'active-fault', 'address-search', 'basemap', 'debris-flow', 'district-boundary',
  'district-price', 'district-score', 'fault-sensitive-zone', 'flood-potential',
  'landslide-sensitive-zone', 'poi-bus-stops', 'poi-fuel', 'poi-interchanges',
  'poi-library', 'poi-medical', 'poi-mrt-exits', 'poi-nimby-facilities', 'poi-parking',
  'poi-parks', 'poi-pharmacy', 'poi-post-office', 'poi-public-safety', 'poi-rail-stations',
  'poi-schools', 'poi-sports', 'poi-stores', 'poi-transfer-stations', 'poi-youbike',
  'price-points', 'school-elementary', 'school-junior', 'soil-liquefaction',
]);

function allowedList(values: readonly string[]) {
  const allowed = new Set(values);
  return z.string().refine((list) => {
    const items = list === '' ? [] : list.split(',');
    return items.every((item) => allowed.has(item)) && list === sortedList(items);
  });
}

const explore = z.strictObject({
  surface: z.literal('explore'),
  totalMin: z.enum(TOTAL_PRICE_BANDS).optional(),
  totalMax: z.enum(TOTAL_PRICE_BANDS).optional(),
  unitMin: z.enum(UNIT_PRICE_BANDS).optional(),
  unitMax: z.enum(UNIT_PRICE_BANDS).optional(),
  areaMin: z.enum(AREA_BANDS).optional(),
  areaMax: z.enum(AREA_BANDS).optional(),
  rooms: allowedList(['1', '2', '3', '4']).optional(),
  score: z.enum(SCORE_BANDS).optional(),
  ageMin: z.enum(AGE_BANDS).optional(),
  ageMax: z.enum(AGE_BANDS).optional(),
  post921Only: z.boolean().optional(),
  newSeismic: z.boolean().optional(),
  hasManagementOnly: z.boolean().optional(),
  priceBasis: z.enum(['total', 'unit']).optional(),
  priceMin: z.enum([...TOTAL_PRICE_BANDS, ...UNIT_PRICE_BANDS]).optional(),
  priceMax: z.enum([...TOTAL_PRICE_BANDS, ...UNIT_PRICE_BANDS]).optional(),
  categories: allowedList(categories).optional(),
  nimbyHidden: allowedList(NIMBY_SUBCATEGORIES).optional(),
  mrt: z.enum(DISTANCE_BANDS).optional(),
  bus: z.enum(DISTANCE_BANDS).optional(),
  facilityDistance: z.enum(DISTANCE_BANDS).optional(),
  facilities: allowedList(FINDER_FACILITY_LIST.map(({ id }) => id)).optional(),
  excludeNimby: z.boolean().optional(),
  excludeHazard: z.boolean().optional(),
}).refine(({ priceBasis, priceMin, priceMax }) => {
  const bands = priceBasis === 'total' ? TOTAL_PRICE_BANDS : UNIT_PRICE_BANDS;
  if (!priceBasis) return priceMin === undefined && priceMax === undefined;
  return (priceMin !== undefined || priceMax !== undefined) &&
    (priceMin === undefined || bands.includes(priceMin)) &&
    (priceMax === undefined || bands.includes(priceMax));
});

const finder = z.strictObject({
  surface: z.enum(['finder', 'quick']),
  cities: allowedList(cityIds).optional(),
  totalMax: z.enum(TOTAL_PRICE_BANDS).optional(),
  unitMax: z.enum(UNIT_PRICE_BANDS).optional(),
  ageMin: z.enum(AGE_BANDS).optional(),
  ageMax: z.enum(AGE_BANDS).optional(),
  post921: z.boolean().optional(),
  newSeismic: z.boolean().optional(),
  mrt: z.enum(DISTANCE_BANDS).optional(),
  bus: z.enum(DISTANCE_BANDS).optional(),
  facilityDistance: z.enum(DISTANCE_BANDS).optional(),
  facilities: allowedList(FINDER_FACILITY_LIST.map(({ id }) => id)).optional(),
  excludeNimby: z.boolean().optional(),
  excludeHazard: z.boolean().optional(),
  includeTempleNimby: z.boolean().optional(),
});

function event<Name extends string, Props extends z.ZodType>(name: Name, props: Props) {
  return z.strictObject({ id: z.string().regex(VISITOR_ID_PATTERN), name: z.literal(name), props });
}

const eventSchema = z.discriminatedUnion('name', [
  event('page_view', z.strictObject({ page: z.enum(['intro', 'map', 'sources', 'privacy', 'guides', 'trends']) })),
  event('city_change', z.strictObject({ city })),
  event('mode_change', z.strictObject({ mode: z.enum(['novice', 'expert']) })),
  event('filter_apply', z.discriminatedUnion('surface', [explore, finder]).refine(
    (props) => Object.keys(props).length > 1,
  )),
  event('building_open', z.strictObject({
    city, district: z.enum(districtNames), category: z.enum(categories),
  }).refine((props) => DISTRICTS_BY_CITY[props.city]?.includes(props.district))),
  event('location_score_open', z.strictObject({ city })),
  event('compare_add', z.strictObject({ city, source: z.enum(COMPARISON_SOURCES) })),
  event('compare_open', z.strictObject({ city })),
  event('compare_share', z.strictObject({ city })),
  event('layer_toggle', z.strictObject({ layerId, on: z.boolean() })),
  event('source_view', z.strictObject({})),
  event('feedback_submit', z.strictObject({ ok: z.boolean() })),
  event('layer_error', z.strictObject({ layerId, kind: z.enum(['load', 'timeout', 'http']) })),
  event('map_error', z.strictObject({ kind: z.enum(['init', 'manifest']) })),
]);

const PROD_HOSTNAMES = new Set(['taiwan-house-check.barstudio.dev', 'taiwan-house-check.avthing.workers.dev']);

export function getHostKind(hostname: string): 'prod' | 'local' | 'preview' {
  if (PROD_HOSTNAMES.has(hostname)) return 'prod';
  if (hostname === 'localhost' || hostname === '127.0.0.1') return 'local';
  return 'preview';
}

const taipeiClock = new Intl.DateTimeFormat('en-US', {
  timeZone: 'Asia/Taipei', weekday: 'short', hour: '2-digit', hourCycle: 'h23',
});
const weekdays = ['Sun', 'Mon', 'Tue', 'Wed', 'Thu', 'Fri', 'Sat'];

function booleanValue(value?: boolean): number {
  return value === undefined ? -1 : Number(value);
}

function dataPoint(event: z.infer<typeof eventSchema>, request: Request, url: URL, now: Date): AnalyticsEngineDataPoint {
  const parts = taipeiClock.formatToParts(now);
  const hour = Number(parts.find(({ type }) => type === 'hour')?.value);
  const weekday = weekdays.indexOf(parts.find(({ type }) => type === 'weekday')?.value ?? '');
  const country = (request as Request & { cf?: { country?: unknown } }).cf?.country;
  const props = event.props;
  const explore = event.name === 'filter_apply' && event.props.surface === 'explore' ? event.props : undefined;
  const finder = event.name === 'filter_apply' && event.props.surface !== 'explore' ? event.props : undefined;
  return {
    indexes: [event.id],
    blobs: [
      event.name,
      'page' in props ? props.page : '',
      'city' in props ? props.city : '',
      'district' in props ? props.district : '',
      'mode' in props ? props.mode : '',
      getHostKind(url.hostname),
      typeof country === 'string' && /^[A-Z]{2}$/.test(country) ? country : '',
      'category' in props ? props.category : '',
      'layerId' in props ? props.layerId : '',
      'kind' in props ? props.kind : 'source' in props ? props.source : '',
      explore?.surface ?? finder?.surface ?? '',
      explore?.totalMin ?? '',
      explore?.totalMax ?? finder?.totalMax ?? '',
      explore?.unitMin ?? '',
      explore?.unitMax ?? finder?.unitMax ?? '',
      explore?.mrt ?? finder?.mrt ?? '',
      explore?.bus ?? finder?.bus ?? '',
      explore?.facilityDistance ?? finder?.facilityDistance ?? '',
      explore?.facilities ?? finder?.facilities ?? '',
      event.name === 'filter_apply' ? JSON.stringify({
        score: explore?.score,
        priceBasis: explore?.priceBasis,
        priceMin: explore?.priceMin,
        priceMax: explore?.priceMax,
        categories: explore?.categories,
        nimbyHidden: explore?.nimbyHidden,
        cities: finder?.cities,
        ageMin: explore?.ageMin ?? finder?.ageMin,
        ageMax: explore?.ageMax ?? finder?.ageMax,
        areaMin: explore?.areaMin,
        areaMax: explore?.areaMax,
        rooms: explore?.rooms,
      }) : '',
    ],
    doubles: [
      hour, weekday,
      booleanValue('on' in props ? props.on : undefined),
      booleanValue('ok' in props ? props.ok : undefined),
      booleanValue(explore?.post921Only ?? finder?.post921),
      booleanValue(explore?.hasManagementOnly),
      booleanValue(explore?.excludeNimby ?? finder?.excludeNimby),
      booleanValue(explore?.excludeHazard ?? finder?.excludeHazard),
      booleanValue(finder?.includeTempleNimby),
      booleanValue(explore?.newSeismic ?? finder?.newSeismic),
    ],
  };
}

async function readJson(request: Request): Promise<unknown> {
  if (!request.body || Number(request.headers.get('Content-Length')) > MAX_BODY_BYTES) return null;
  const reader = request.body.getReader();
  const bytes = new Uint8Array(MAX_BODY_BYTES);
  let length = 0;
  try {
    while (true) {
      const { done, value } = await reader.read();
      if (done) return JSON.parse(new TextDecoder('utf-8', { fatal: true }).decode(bytes.subarray(0, length)));
      if (length + value.byteLength > MAX_BODY_BYTES) {
        void reader.cancel().catch(() => {});
        return null;
      }
      bytes.set(value, length);
      length += value.byteLength;
    }
  } catch {
    return null;
  } finally {
    reader.releaseLock();
  }
}

export async function handleAnalytics(request: Request, env?: AnalyticsEnv, now = new Date()): Promise<Response> {
  const url = new URL(request.url);
  const origin = request.headers.get('Origin');
  const fetchSite = request.headers.get('Sec-Fetch-Site');
  if ((origin ? origin !== url.origin : fetchSite !== 'same-origin') || (fetchSite && fetchSite !== 'same-origin')) {
    return new Response(null, { status: 403 });
  }
  const contentType = request.headers.get('Content-Type')?.split(';', 1)[0].trim().toLowerCase();
  if (contentType !== 'application/json') return new Response(null, { status: 400 });

  const parsed = eventSchema.safeParse(await readJson(request));
  if (!parsed.success) return new Response(null, { status: 400 });

  env?.EVENTS?.writeDataPoint(dataPoint(parsed.data, request, url, now));
  return new Response(null, { status: 204 });
}

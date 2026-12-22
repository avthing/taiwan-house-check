import { describe, expect, it } from 'vitest';
import { PoiGridIndex } from '../src/conditionFinder';
import { applyBuildingSearchFilter, createDefaultSearchFilter, loadSearchFilterFromStorage } from '../src/searchFilter';
import type { BuildingPointFeature } from '../src/buildingPointsTypes';

const building = (id: string, lng: number) => ({
  type: 'Feature',
  geometry: { type: 'Point', coordinates: [lng, 25.04] },
  properties: {
    id, count: 1, transactions: [],
    livability: { measurements: { transit: {}, park: {}, medical: {}, nimby: [], hazard: {} } },
  },
}) as unknown as BuildingPointFeature;

// near 距超商約 100 公尺，far 約 2 公里
const features = [building('near', 121.501), building('far', 121.52)];
const filter = { ...createDefaultSearchFilter(), facilities: ['store' as const] };
const run = (facilityIndexes?: Map<'store', PoiGridIndex>) =>
  applyBuildingSearchFilter(features, filter, { includeTempleNimby: false, facilityIndexes })
    .filteredFeatures.map((f) => f.properties.id);

describe('周邊地點設施的即時篩選', () => {
  it('索引到齊後只留距離內的建物', () => {
    expect(run(new Map([['store', new PoiGridIndex([[121.5, 25.04]])]]))).toEqual(['near']);
  });

  it('索引還沒到時不套用該項', () => {
    expect(run()).toEqual(['near', 'far']);
  });

  it('本機設定保留四種周邊設施、丟掉不合法值', () => {
    const storage = { getItem: () => JSON.stringify({ facilities: ['store', 'school', 'bar'], categories: [] }) };
    expect(loadSearchFilterFromStorage(storage).facilities).toEqual(['school', 'store']);
  });
});

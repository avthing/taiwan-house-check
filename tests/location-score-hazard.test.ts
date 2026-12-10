import { describe, expect, it } from 'vitest';
import {
  collectLocationMeasureInput,
  createLocationScorer,
  markUnavailableFactors,
} from '../src/locationScore';
import type { LayerEntry } from '../src/layerTypes';
import { buildLivabilityScore } from '../src/livabilityScore';

/**
 * 前端即時評分災害資料組裝（2026-12-10 四災進評分）：
 * 斷層／液化以 WMS 圖層的 scoringDataUrl 取靜態 GeoJSON 計分；
 * 土石流／敏感區以靜態圖層的 dataUrl 計分；
 * 抓取失敗或未提供時以未提供處理；只有五種災害全無時才標 hazard 未計分。
 */

function layer(id: string, overrides: Partial<LayerEntry> = {}): LayerEntry {
  return {
    id,
    title: id,
    dataUrl: null,
    status: 'available',
    reason: null,
    usageNotice: '測試用圖層說明。',
    coverage: { area: '測試範圍', includedCategories: [], excludedCategories: [], notes: null },
    importedAt: null,
    serviceType: 'static',
    sources: [{
      sourceName: '測試來源',
      sourceUrl: null,
      licenseId: 'OGDL-Taiwan-1.0',
      licenseUrl: 'https://data.gov.tw/license',
      sourceUpdatedAt: null,
      sourceVersion: null,
    }],
    ...overrides,
  };
}

const FAULT_GEOJSON = {
  type: 'FeatureCollection',
  features: [{
    type: 'Feature',
    properties: { name: '測試斷層', type: '第一類' },
    geometry: { type: 'LineString', coordinates: [[121.49, 25.05], [121.51, 25.05]] },
  }],
};

const LIQUEFACTION_GEOJSON = {
  type: 'FeatureCollection',
  features: [{
    type: 'Feature',
    properties: { level: 'high', year: '2026' },
    geometry: {
      type: 'Polygon',
      coordinates: [[[121.49, 25.04], [121.51, 25.04], [121.51, 25.06], [121.49, 25.06], [121.49, 25.04]]],
    },
  }],
};

const DEBRIS_GEOJSON = {
  type: 'FeatureCollection',
  features: [{
    type: 'Feature',
    properties: { risk: 'medium' },
    geometry: {
      type: 'Polygon',
      coordinates: [[[121.49, 25.04], [121.51, 25.04], [121.51, 25.06], [121.49, 25.06], [121.49, 25.04]]],
    },
  }],
};

const SENSITIVE_GEOJSON = {
  type: 'FeatureCollection',
  features: [{
    type: 'Feature',
    properties: { kind: 'landslide-sensitive' },
    geometry: {
      type: 'Polygon',
      coordinates: [[[121.49, 25.04], [121.51, 25.04], [121.51, 25.06], [121.49, 25.06], [121.49, 25.04]]],
    },
  }],
};

function stubFetch(dataByUrl: Record<string, unknown>) {
  return async (url: string): Promise<unknown> => {
    if (url in dataByUrl) return dataByUrl[url];
    throw new Error(`未提供：${url}`);
  };
}

const HAZARD_LAYERS: LayerEntry[] = [
  layer('active-fault', { dataUrl: '/api/wms/gsmma?LAYERS=WMS/25K_Geomap_fault_2021', scoringDataUrl: '/data/test/hazard-fault.geojson', serviceType: 'wms' }),
  layer('soil-liquefaction', { dataUrl: '/api/wms/gsmma?LAYERS=WMS/Geomap_Envi_Soil_liquefatcion_2021', scoringDataUrl: '/data/test/hazard-liquefaction.geojson', serviceType: 'wms' }),
  layer('debris-flow', { dataUrl: '/data/test/hazard-debrisflow.geojson' }),
  layer('landslide-sensitive-zone', { dataUrl: '/data/test/hazard-sensitive.geojson' }),
];

const HAZARD_DATA = {
  '/data/test/hazard-fault.geojson': FAULT_GEOJSON,
  '/data/test/hazard-liquefaction.geojson': LIQUEFACTION_GEOJSON,
  '/data/test/hazard-debrisflow.geojson': DEBRIS_GEOJSON,
  '/data/test/hazard-sensitive.geojson': SENSITIVE_GEOJSON,
};

describe('災害分級檔組裝', () => {
  it('四災皆可用：量測輸入齊備，同一點同時扣斷層／液化／土石流／敏感區（共用上限 −20）', async () => {
    const collection = await collectLocationMeasureInput(HAZARD_LAYERS, stubFetch(HAZARD_DATA));
    expect(collection.floodAvailable).toBe(false);
    expect(collection.hazardAvailable).toBe(true);
    expect(collection.input.faultLines).toBeDefined();
    expect(collection.input.liquefaction).toBeDefined();
    expect(collection.input.debrisFlow).toBeDefined();
    expect(collection.input.sensitive).toBeDefined();

    const scorer = createLocationScorer(collection);
    const score = scorer.scoreAt(121.5, 25.0505);
    // 斷層約 55m → −8；液化高 → −8；土石流中 → −4；敏感區內 → −6；合計 −26 → 封頂 −20（points 為負值）
    const hazard = score.items.find((i) => i.key === 'hazard');
    expect(hazard?.points).toBe(-20);
    expect(hazard?.detail).toContain('斷層');
    expect(hazard?.detail).toContain('液化');
    expect(hazard?.detail).toContain('土石流');
    expect(hazard?.detail).toContain('敏感區');
  });

  it('只有液化可用（無淹水）：hazardAvailable 為 true，面向維持計分', async () => {
    const layers = [layer('soil-liquefaction', { dataUrl: '/api/wms/gsmma?LAYERS=WMS/Geomap_Envi_Soil_liquefatcion_2021', scoringDataUrl: '/data/test/hazard-liquefaction.geojson', serviceType: 'wms' })];
    const collection = await collectLocationMeasureInput(layers, stubFetch(HAZARD_DATA));
    expect(collection.hazardAvailable).toBe(true);
    const scorer = createLocationScorer(collection);
    const raw = scorer.scoreAt(121.5, 25.05);
    const marked = markUnavailableFactors(raw, { hazardAvailable: collection.hazardAvailable });
    expect(marked).toBe(raw);
    expect(marked.items.find((i) => i.key === 'hazard')?.scored).toBe(true);
    expect(marked.items.find((i) => i.key === 'hazard')?.points).toBe(-8);
  });

  it('scoringDataUrl 抓取失敗：該災害以未提供處理，不阻斷其他災害', async () => {
    const collection = await collectLocationMeasureInput(HAZARD_LAYERS, stubFetch({
      '/data/test/hazard-liquefaction.geojson': LIQUEFACTION_GEOJSON,
    }));
    expect(collection.input.faultLines).toBeUndefined();
    expect(collection.input.liquefaction).toBeDefined();
    expect(collection.hazardAvailable).toBe(true);
  });

  it('WMS 圖層無 scoringDataUrl：不取 dataUrl（WMS 圖片）當計分檔', async () => {
    const layers = [layer('active-fault', { dataUrl: '/api/wms/gsmma?LAYERS=WMS/25K_Geomap_fault_2021', serviceType: 'wms' })];
    const collection = await collectLocationMeasureInput(layers, stubFetch({}));
    expect(collection.input.faultLines).toBeUndefined();
    expect(collection.hazardAvailable).toBe(false);
  });
});

describe('markUnavailableFactors（多災害可用性）', () => {
  function sampleMeasurements(): import('../src/livabilityScore').LivabilityMeasurements {
    return {
      transit: { mrtNearestName: '測試站', mrtDistanceM: 250, busNearestName: '測試站牌', busDistanceM: 80, busBonus: 10 },
      living: { storeCount500: 12, nearestName: '測試超商', nearestDistanceM: 60 },
      medical: { nearestName: '測試醫院', nearestKind: 'hospital', nearestDistanceM: 900, hospitalDistanceM: 900, clinicDistanceM: null },
      park: { nearestName: '測試公園', nearestDistanceM: 200, count800: 5 },
      hazard: { worstScenario: null, depthLevel: null, minDepthCm: null, deduction: 0, liquefactionScored: false },
      nimby: { nearestName: '測試變電所', nearestKind: '變電所', distanceM: 800, standardDistanceM: 800, towerDistanceM: null, deduction: 0 },
    };
  }

  it('五種災害全無：hazard 標未計分、總分不變', () => {
    const raw = buildLivabilityScore(sampleMeasurements(), {});
    const marked = markUnavailableFactors(raw, { hazardAvailable: false });
    const hazard = marked.items.find((i) => i.key === 'hazard');
    expect(hazard?.scored).toBe(false);
    expect(hazard?.points).toBeNull();
    expect(hazard?.detail).toContain('未提供任何自然災害資料');
    expect(marked.score).toBe(raw.score);
  });

  it('任一災害可用：原樣回傳，不標未計分', () => {
    const measurements = sampleMeasurements();
    measurements.hazard = {
      worstScenario: null, depthLevel: null, minDepthCm: null, deduction: 8,
      faultDistanceM: 50, liquefactionLevel: null, liquefactionScored: false,
      debrisFlowRisk: null, debrisFlowScored: false, sensitiveLandslide: false, sensitiveScored: false,
      floodScored: false,
    };
    const raw = buildLivabilityScore(measurements, {});
    expect(markUnavailableFactors(raw, { hazardAvailable: true })).toBe(raw);
  });
});

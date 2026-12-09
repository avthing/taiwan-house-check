import { mkdtemp, mkdir, readFile, writeFile } from 'node:fs/promises';
import { tmpdir } from 'node:os';
import path from 'node:path';
import { describe, expect, it } from 'vitest';
import {
  NIMBY_TEMPLE_SUBCATEGORY,
  applyTempleNimbyPreference,
  buildLivabilityScore,
  nimbyGroupedDeductionWithTemple,
  nimbyTempleDeduction,
} from '../src/livabilityScore';
import type { LivabilityMeasurements } from '../src/livabilityScore';
import { createLocationMeasurer } from '../src/locationMeasure';
import type { LocationMeasureInput } from '../src/locationMeasure';
import { generateLivabilityScores } from '../scripts/build-livability-scores';

function baseMeasurements(nimby: LivabilityMeasurements['nimby']): LivabilityMeasurements {
  return {
    transit: { mrtNearestName: '測試站', mrtDistanceM: 100, busNearestName: null, busDistanceM: null, busBonus: 0 },
    living: { storeCount500: 40, nearestName: '測試超商', nearestDistanceM: 50 },
    medical: { nearestName: '測試醫院', nearestKind: 'hospital', nearestDistanceM: 100, hospitalDistanceM: 100, clinicDistanceM: null },
    park: { nearestName: '測試公園', nearestDistanceM: 100, count800: 25 },
    hazard: { worstScenario: null, depthLevel: null, minDepthCm: null, deduction: 0, liquefactionScored: false },
    nimby,
  };
}

describe('寺廟／宮廟組級距（同電塔輕級距）', () => {
  it('邊界：≤100m −8、≤300m −4、≤500m −1、>500m 與 null 為 0', () => {
    expect(nimbyTempleDeduction(100)).toBe(8);
    expect(nimbyTempleDeduction(101)).toBe(4);
    expect(nimbyTempleDeduction(300)).toBe(4);
    expect(nimbyTempleDeduction(301)).toBe(1);
    expect(nimbyTempleDeduction(500)).toBe(1);
    expect(nimbyTempleDeduction(501)).toBe(0);
    expect(nimbyTempleDeduction(null)).toBe(0);
  });

  it('三組合計上限 −15：各組相加後封頂', () => {
    expect(nimbyGroupedDeductionWithTemple(50, 50, 50)).toBe(15); // 15+8+8 → 封頂 15
    expect(nimbyGroupedDeductionWithTemple(200, 200, 200)).toBe(15); // 8+4+4=16 → 封頂 15
    expect(nimbyGroupedDeductionWithTemple(null, null, 80)).toBe(8);
    expect(nimbyGroupedDeductionWithTemple(450, 450, 450)).toBe(5); // 3+1+1
    expect(nimbyGroupedDeductionWithTemple(null, null, null)).toBe(0);
    expect(nimbyGroupedDeductionWithTemple(900, 900, 900)).toBe(0);
  });
});

describe('雙分數預算（buildLivabilityScore）', () => {
  const measurements = baseMeasurements({
    nearestName: '測試宮',
    nearestKind: NIMBY_TEMPLE_SUBCATEGORY,
    distanceM: 80,
    standardDistanceM: null,
    towerDistanceM: null,
    templeDistanceM: 80,
    deduction: 0,
  });

  it('預設分數不列入寺廟、scoreWithTemple 列入（差 8 分）', () => {
    const score = buildLivabilityScore(measurements, {});
    expect(score.score).toBe(100);
    expect(score.scoreWithTemple).toBe(92);
    const nimbyItem = score.items.find((i) => i.key === 'nimby');
    expect(nimbyItem?.points).toBe(0);
  });

  it('includeTemple=true 時 score 即為列入寺廟的總分，兩種總分互為對照', () => {
    const withTemple = buildLivabilityScore(measurements, {}, undefined, { includeTemple: true });
    expect(withTemple.score).toBe(92);
    expect(withTemple.scoreWithTemple).toBe(92);
    const nimbyItem = withTemple.items.find((i) => i.key === 'nimby');
    expect(nimbyItem?.points).toBe(-8);
  });

  it('寺廟距離 >500m 時兩種總分相同', () => {
    const far = baseMeasurements({
      nearestName: '遠處宮',
      nearestKind: NIMBY_TEMPLE_SUBCATEGORY,
      distanceM: 900,
      standardDistanceM: null,
      towerDistanceM: null,
      templeDistanceM: 900,
      deduction: 0,
    });
    const score = buildLivabilityScore(far, {});
    expect(score.scoreWithTemple).toBe(score.score);
  });
});

describe('applyTempleNimbyPreference（前端切換）', () => {
  const measurements = baseMeasurements({
    nearestName: '測試宮',
    nearestKind: NIMBY_TEMPLE_SUBCATEGORY,
    distanceM: 80,
    standardDistanceM: null,
    towerDistanceM: null,
    templeDistanceM: 80,
    deduction: 0,
  });

  it('關閉時原樣回傳、開啟時總分與 nimby 單項同步切換且 deduction 回填', () => {
    const score = buildLivabilityScore(measurements, {});
    expect(applyTempleNimbyPreference(score, false)).toBe(score);
    const applied = applyTempleNimbyPreference(score, true);
    expect(applied.score).toBe(score.scoreWithTemple);
    expect(applied.items.find((i) => i.key === 'nimby')?.points).toBe(-8);
    expect(applied.measurements.nimby.deduction).toBe(8);
  });

  it('舊版量測（無 templeDistanceM）開啟時原樣回傳，不假裝有寺廟資料', () => {
    const legacy = baseMeasurements({
      nearestName: '中油加油站',
      nearestKind: '加油站',
      distanceM: 450,
      deduction: 3,
    });
    const score = buildLivabilityScore(legacy, {});
    expect(applyTempleNimbyPreference(score, true)).toBe(score);
  });
});

describe('量測器寺廟分組（locationMeasure）', () => {
  function inputWith(points: { name: string; subcategory: string; lng: number; lat: number }[]): LocationMeasureInput {
    const empty = { points: [], updatedAt: null };
    return {
      mrt: empty, bus: empty, stores: empty, medical: empty, parks: empty, fuel: empty,
      nimbyFacilities: { points, updatedAt: '2026-12-09' },
      floodScenarios: [],
      includeFlood: false,
      hazardUpdatedAt: null,
    };
  }

  it('寺廟不進標準組：標準組距離只計變電所、寺廟另存 templeDistanceM、整體最近可為寺廟', () => {
    // 原點 (121.0, 25.0)：寺廟在其東 0.001°（約 100m）、變電所在東 0.002°（約 200m）
    const measurer = createLocationMeasurer(inputWith([
      { name: '近寺', subcategory: NIMBY_TEMPLE_SUBCATEGORY, lng: 121.001, lat: 25.0 },
      { name: '變電所', subcategory: '變電所', lng: 121.002, lat: 25.0 },
    ]));
    const m = measurer.measure(121.0, 25.0);
    expect(m.nimby.templeDistanceM).toBeGreaterThan(90);
    expect(m.nimby.templeDistanceM).toBeLessThan(110);
    expect(m.nimby.standardDistanceM).toBeGreaterThan(190);
    expect(m.nimby.standardDistanceM).toBeLessThan(210);
    expect(m.nimby.towerDistanceM).toBeNull();
    expect(m.nimby.nearestKind).toBe(NIMBY_TEMPLE_SUBCATEGORY);
    expect(m.nimby.distanceM).toBe(m.nimby.templeDistanceM);
  });

  it('只有寺廟時標準組與電塔組皆為 null', () => {
    const measurer = createLocationMeasurer(inputWith([
      { name: '唯一宮', subcategory: NIMBY_TEMPLE_SUBCATEGORY, lng: 121.001, lat: 25.0 },
    ]));
    const m = measurer.measure(121.0, 25.0);
    expect(m.nimby.standardDistanceM).toBeNull();
    expect(m.nimby.towerDistanceM).toBeNull();
    expect(m.nimby.templeDistanceM).not.toBeNull();
  });
});

describe('建置端雙分數產出一致性（generateLivabilityScores）', () => {
  it('逐棟 livability 帶 scoreWithTemple、行政區平均雙欄位與扣分雙欄位齊備', async () => {
    const root = await mkdtemp(path.join(tmpdir(), 'temple-build-'));
    const releaseDataDir = path.join(root, 'release');
    const poiDir = path.join(releaseDataDir, 'poi');
    const pricePointsDir = path.join(releaseDataDir, 'price-points');
    await mkdir(poiDir, { recursive: true });
    await mkdir(pricePointsDir, { recursive: true });

    const poiFile = (features: unknown[]) => JSON.stringify({
      metadata: { updatedAt: '2026-12-09' },
      features,
    });
    const point = (name: string, subcategory: string, lng: number, lat: number) => ({
      type: 'Feature',
      properties: { name, subcategory },
      geometry: { type: 'Point', coordinates: [lng, lat] },
    });
    // 建物 A 在 (121.0, 25.0)，周邊設施齊備；寺廟在其東側約 50m
    await writeFile(path.join(poiDir, 'mrt-exits.geojson'), poiFile([point('測試站', '捷運出口', 121.0, 25.0)]));
    await writeFile(path.join(poiDir, 'bus-stops.geojson'), poiFile([]));
    await writeFile(path.join(poiDir, 'stores.geojson'), poiFile(
      Array.from({ length: 40 }, (_, i) => point(`超商${i}`, '便利商店', 121.0 + (i % 5) * 0.0001, 25.0 + Math.floor(i / 5) * 0.0001)),
    ));
    await writeFile(path.join(poiDir, 'medical.geojson'), poiFile([point('測試醫院', '醫院', 121.0, 25.0)]));
    await writeFile(path.join(poiDir, 'parks.geojson'), poiFile(
      Array.from({ length: 25 }, (_, i) => point(`公園${i}`, '公園', 121.0 + (i % 5) * 0.0001, 25.0 + Math.floor(i / 5) * 0.0001)),
    ));
    await writeFile(path.join(poiDir, 'fuel.geojson'), poiFile([]));
    await writeFile(path.join(poiDir, 'nimby-facilities.geojson'), poiFile([
      point('近廟', NIMBY_TEMPLE_SUBCATEGORY, 121.0005, 25.0),
    ]));

    await writeFile(path.join(releaseDataDir, 'taipei-districts.geojson'), JSON.stringify({
      type: 'FeatureCollection',
      features: [{
        type: 'Feature',
        properties: { district: '測試區', labelLng: 121.0, labelLat: 25.0, bbox: [120.9, 24.9, 121.1, 25.1] },
        geometry: { type: 'Polygon', coordinates: [[[120.9, 24.9], [121.1, 24.9], [121.1, 25.1], [120.9, 25.1], [120.9, 24.9]]] },
      }],
    }));
    await writeFile(path.join(releaseDataDir, 'district-price.geojson'), JSON.stringify({
      metadata: { period: '測試期間' },
      features: [{ type: 'Feature', properties: { district: '測試區' }, geometry: null }],
    }));
    await writeFile(path.join(pricePointsDir, 'index.json'), JSON.stringify({
      districts: [{ district: '測試區', slug: 'test' }],
    }));
    const building = (id: string, lng: number, lat: number) => ({
      type: 'Feature',
      properties: { id, district: '測試區' },
      geometry: { type: 'Point', coordinates: [lng, lat] },
    });
    await writeFile(path.join(pricePointsDir, 'test.geojson'), JSON.stringify({
      type: 'FeatureCollection',
      metadata: {},
      features: [building('b-near-temple', 121.0, 25.0), building('b-far', 121.05, 25.05)],
    }));

    const summary = await generateLivabilityScores({
      releaseDataDir,
      pricePointsDir,
      includeFlood: false,
    });
    expect(summary.buildingCount).toBe(2);
    const agg = summary.districtScores.find((d) => d.district === '測試區');
    // A 棟：預設 100、列入寺廟 92；B 棟離所有設施遠（交通等面向未計分或低分），僅驗證雙欄位關係
    expect(agg?.scoreTotalWithTemple).not.toBeNull();
    expect(agg?.nimbyDeduction).toBe(0);
    expect(agg?.nimbyDeductionWithTemple).toBe(4); // (8 + 0) / 2

    const pointsRaw = JSON.parse(await readFile(path.join(pricePointsDir, 'test.geojson'), 'utf8')) as {
      features: { properties: { id: string; livability?: { score: number; scoreWithTemple?: number; measurements: LivabilityMeasurements } } }[];
    };
    const near = pointsRaw.features.find((f) => f.properties.id === 'b-near-temple');
    expect(near?.properties.livability?.score).toBe(100);
    expect(near?.properties.livability?.scoreWithTemple).toBe(92);
    expect(near?.properties.livability?.measurements.nimby.templeDistanceM).toBeGreaterThan(40);
    expect(near?.properties.livability?.measurements.nimby.templeDistanceM).toBeLessThan(60);

    const districtScore = JSON.parse(await readFile(path.join(releaseDataDir, 'district-score.geojson'), 'utf8')) as {
      features: { properties: Record<string, unknown> }[];
    };
    expect(districtScore.features[0].properties.scoreTotalWithTemple).toBe(agg?.scoreTotalWithTemple);
    expect(districtScore.features[0].properties.nimbyDeductionWithTemple).toBe(4);

    const districtPrice = JSON.parse(await readFile(path.join(releaseDataDir, 'district-price.geojson'), 'utf8')) as {
      features: { properties: Record<string, unknown> }[];
    };
    expect(districtPrice.features[0].properties.scoreTotalWithTemple).toBe(agg?.scoreTotalWithTemple);
  });
});

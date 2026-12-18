import { existsSync } from 'node:fs';
import { readFile } from 'node:fs/promises';
import path from 'node:path';
import { describe, expect, it } from 'vitest';
import {
  collectLocationMeasureInput,
  createLocationScorer,
  scenarioKeyFromUrl,
} from '../src/locationScore';
import type { LayerEntry } from '../src/layerTypes';
import type { BuildingLivabilityScore } from '../src/livabilityScore';
import { computeLivabilityBreakdown, resolveScoreView } from '../src/livabilityScore';
import { getCityConfig } from '../src/cityConfig';
import { scoreComparisonPlace } from '../src/placeComparisonScore';

/**
 * 一致性硬性驗證：同一座標若恰有逐棟建物，前端即時量測（src/locationScore＋locationMeasure）
 * 算出的分數必須與建置端預算分數（properties.livability）逐欄位一致。
 * 使用 dist 內真實 release 資料，每市抽 2 棟、共 6 棟跨城市驗證。
 * 淹水相關斷言一律資料驅動（依各市 manifest 判斷淹水是否可用），
 * 不寫死哪些城市有淹水：舊 dist（僅臺北有淹水）與八市淹水上線後的新 dist 皆須通過。
 */

const CITIES = [
  { id: 'taipei', releaseId: 'taipei-20261206' },
  { id: 'newtaipei', releaseId: 'newtaipei-20261206' },
  { id: 'taoyuan', releaseId: 'taoyuan-20261206' },
] as const;

async function readJson(relPath: string): Promise<unknown> {
  return JSON.parse(await readFile(path.resolve(process.cwd(), relPath), 'utf8'));
}

/** 將 manifest 的 dataUrl（/data/...）映射到 dist 實體檔案讀取。 */
function distFetchJson(url: string): Promise<unknown> {
  const rel = url.replace(/^\//, '');
  if (!rel.startsWith('data/')) return Promise.reject(new Error(`非資料 URL：${url}`));
  return readJson(path.join('dist', rel));
}

type StoredBuilding = {
  id: string;
  address: string;
  coords: [number, number];
  livability: BuildingLivabilityScore;
};

/** manifest 中的淹水圖層（不存在回傳 null）。 */
function manifestFloodLayer(layers: LayerEntry[]): LayerEntry | null {
  return layers.find((l) => l.id === 'flood-potential') ?? null;
}

/**
 * 依 manifest 判斷該市淹水是否可用（資料驅動）：
 * 圖層存在、狀態為 available／degraded、且至少一個情境帶 dataUrl。
 */
function manifestFloodAvailable(layers: LayerEntry[]): boolean {
  const layer = manifestFloodLayer(layers);
  if (!layer) return false;
  if (layer.status !== 'available' && layer.status !== 'degraded') return false;
  return Array.isArray(layer.scenarios)
    && layer.scenarios.some((s) => typeof s.dataUrl === 'string');
}

/** manifest 淹水情境鍵（由各情境 dataUrl 檔名推導，與前端／建置端相同規則）。 */
function manifestScenarioKeys(layers: LayerEntry[]): string[] {
  const layer = manifestFloodLayer(layers);
  if (!layer || !Array.isArray(layer.scenarios)) return [];
  return layer.scenarios
    .filter((s) => typeof s.dataUrl === 'string')
    .map((s) => scenarioKeyFromUrl(s.dataUrl as string))
    .sort();
}

/** 該市 manifest 淹水圖層來源的資料日期（第三代各市為 null；臺北 KML 為 2023-12-31）。 */
function manifestHazardUpdatedAt(layers: LayerEntry[]): string | null {
  return manifestFloodLayer(layers)?.sources[0]?.sourceUpdatedAt ?? null;
}

/** 掃描全市找一棟受淹水扣分的建物（驗證多情境淹水量測路徑）。
 * 須以 worstScenario 非空判定為淹水扣分：#14 之後災害扣分可來自斷層／液化／
 * 土石流／敏感區，僅憑 deduction > 0 會選到非淹水建物（worstScenario 為 null）。 */
async function loadFloodAffectedBuilding(releaseId: string): Promise<StoredBuilding | null> {
  const index = (await readJson(`dist/data/${releaseId}/price-points/index.json`)) as {
    districts: { slug: string; dataUrl: string }[];
  };
  for (const district of index.districts) {
    const fc = (await distFetchJson(district.dataUrl)) as {
      features: {
        properties: { id: string; address: string; livability?: BuildingLivabilityScore };
        geometry: { coordinates: [number, number] };
      }[];
    };
    const hit = fc.features.find(
      (f) =>
        f.properties.livability &&
        f.properties.livability.measurements.hazard.deduction > 0 &&
        f.properties.livability.measurements.hazard.worstScenario !== null,
    );
    if (hit?.properties.livability) {
      return {
        id: hit.properties.id,
        address: hit.properties.address,
        coords: hit.geometry.coordinates,
        livability: hit.properties.livability,
      };
    }
  }
  return null;
}

async function loadSampleBuildings(releaseId: string): Promise<StoredBuilding[]> {
  const index = (await readJson(`dist/data/${releaseId}/price-points/index.json`)) as {
    districts: { slug: string; dataUrl: string }[];
  };
  const samples: StoredBuilding[] = [];
  for (const district of index.districts) {
    if (samples.length >= 2) break;
    const fc = (await distFetchJson(district.dataUrl)) as {
      features: {
        properties: { id: string; address: string; livability?: BuildingLivabilityScore };
        geometry: { coordinates: [number, number] };
      }[];
    };
    const withScore = fc.features.find((f) => f.properties.livability);
    if (withScore?.properties.livability) {
      samples.push({
        id: withScore.properties.id,
        address: withScore.properties.address,
        coords: withScore.geometry.coordinates,
        livability: withScore.properties.livability,
      });
    }
  }
  return samples;
}

/** CI 在 build 前跑測試、dist/data 尚未同步；缺任一市資料時整組略過，有資料的環境（本機、build 後）照常驗證。 */
const HAS_DIST_DATA = CITIES.every((c) =>
  existsSync(path.resolve(process.cwd(), 'dist/data', c.releaseId, 'manifest.json')),
);

describe.skipIf(!HAS_DIST_DATA)('地址環境評分與逐棟預算分數一致性（真實 release 資料）', () => {
  it('比分表與建物明細總分一致，臺北、新北、桃園各兩棟（共六棟）', async () => {
    let checked = 0;
    for (const city of CITIES) {
      const { layers } = await readJson(`dist/data/${city.releaseId}/manifest.json`) as { layers: LayerEntry[] };
      const collection = await collectLocationMeasureInput(layers, distFetchJson, getCityConfig(city.id).transitScoring);
      const scorer = createLocationScorer(collection);
      for (const building of await loadSampleBuildings(city.releaseId)) {
        const [lng, lat] = building.coords;
        const options = {
          cityId: city.id, weights: { transit: 25, living: 25, medical: 20, park: 15 }, includeTemple: true,
        };
        const actual = scoreComparisonPlace({ lng, lat, source: 'building', buildingScore: building.livability }, scorer, options);
        const detail = resolveScoreView(building.livability, options).primary;
        expect(actual.score.score.toFixed(1), city.id).toBe(computeLivabilityBreakdown(detail.items, options.weights).total.toFixed(1));
        expect(actual.differsFromDetail).toBe(false);
        checked++;
      }
    }
    expect(checked).toBe(6);
  }, 30_000);

  for (const city of CITIES) {
    it(`${city.id}：抽驗建物之即時評分與預算分數逐欄位一致`, async () => {
      const manifest = (await readJson(`dist/data/${city.releaseId}/manifest.json`)) as {
        layers: LayerEntry[];
      };
      const collection = await collectLocationMeasureInput(manifest.layers, distFetchJson);
      const scorer = createLocationScorer(collection);

      const samples = await loadSampleBuildings(city.releaseId);
      expect(samples.length, `${city.id} 應抽到 2 棟有預算分數的建物`).toBe(2);

      for (const building of samples) {
        const mine = scorer.scoreAt(building.coords[0], building.coords[1]);
        const stored = building.livability;
        // 總分一致
        expect(mine.score, `${city.id}/${building.address} 總分`).toBe(stored.score);
        // 各面向 points／scored 一致
        for (const storedItem of stored.items) {
          const myItem = mine.items.find((i) => i.key === storedItem.key);
          expect(myItem, `${building.address} 面向 ${storedItem.key} 應存在`).toBeTruthy();
          expect(
            { points: myItem!.points, scored: myItem!.scored },
            `${city.id}/${building.address} 面向 ${storedItem.key}`,
          ).toEqual({ points: storedItem.points, scored: storedItem.scored });
        }
        // 原始量測逐欄位一致（同量測的直接證據）
        expect(mine.measurements, `${city.id}/${building.address} 量測`).toEqual(stored.measurements);
      }
    });
  }

  it('淹水可用城市：受淹水扣分建物之即時評分與預算分數一致（資料驅動）', async () => {
    let checkedCities = 0;
    for (const city of CITIES) {
      const manifest = (await readJson(`dist/data/${city.releaseId}/manifest.json`)) as {
        layers: LayerEntry[];
      };
      if (!manifestFloodAvailable(manifest.layers)) continue;
      const collection = await collectLocationMeasureInput(manifest.layers, distFetchJson);
      expect(collection.floodAvailable, `${city.id} manifest 有淹水，組裝後應可用`).toBe(true);
      // 情境鍵集合應與 manifest 宣告一致（臺北時雨量情境／第三代 24h 情境皆然）
      expect(
        collection.input.floodScenarios.map((s) => s.scenarioKey).sort(),
        `${city.id} 淹水情境鍵應與 manifest 一致`,
      ).toEqual(manifestScenarioKeys(manifest.layers));
      const scorer = createLocationScorer(collection);

      const building = await loadFloodAffectedBuilding(city.releaseId);
      expect(building, `${city.id} 淹水可用，應存在受淹水扣分的建物可供抽驗`).toBeTruthy();
      // 受淹水建物的最嚴重情境必須是該市 manifest 宣告的情境之一
      expect(manifestScenarioKeys(manifest.layers)).toContain(
        building!.livability.measurements.hazard.worstScenario,
      );

      const mine = scorer.scoreAt(building!.coords[0], building!.coords[1]);
      expect(mine.measurements.hazard, `${city.id}/${building!.address} 淹水量測`).toEqual(
        building!.livability.measurements.hazard,
      );
      expect(mine.measurements, `${city.id}/${building!.address} 量測`).toEqual(
        building!.livability.measurements,
      );
      expect(mine.score, `${city.id}/${building!.address} 總分`).toBe(building!.livability.score);
      checkedCities += 1;
    }
    expect(checkedCities, '至少一市應有淹水資料可供驗證').toBeGreaterThan(0);
  });

  it('三市淹水可用性與各自 manifest 一致（資料驅動，新舊 dist 皆適用）', async () => {
    for (const city of CITIES) {
      const manifest = (await readJson(`dist/data/${city.releaseId}/manifest.json`)) as {
        layers: LayerEntry[];
      };
      const expected = manifestFloodAvailable(manifest.layers);
      const collection = await collectLocationMeasureInput(manifest.layers, distFetchJson);
      expect(collection.floodAvailable, `${city.id} 淹水可用性應與 manifest 一致`).toBe(expected);
      // 淹水資料日期應取該市自己 manifest 的來源日期（不可用城市固定 null）
      expect(
        collection.input.hazardUpdatedAt,
        `${city.id} 淹水資料日期應與 manifest 來源日期一致`,
      ).toBe(expected ? manifestHazardUpdatedAt(manifest.layers) : null);
      if (!expected) {
        // 淹水未計入：量測輸入不含任何淹水情境，預算分數亦無淹水紀錄
        expect(collection.input.floodScenarios, `${city.id} 不應有淹水情境`).toEqual([]);
        expect(collection.input.includeFlood, `${city.id} 不應納入淹水`).toBe(false);
        const samples = await loadSampleBuildings(city.releaseId);
        expect(samples.length, `${city.id} 應抽到 2 棟有預算分數的建物`).toBe(2);
        for (const building of samples) {
          expect(
            building.livability.measurements.hazard.worstScenario,
            `${city.id}/${building.address} 預算量測不應有淹水情境`,
          ).toBeNull();
          expect(
            building.livability.measurements.hazard.deduction,
            `${city.id}/${building.address} 預算量測不應有淹水扣分`,
          ).toBe(0);
        }
      }
    }
  });
});

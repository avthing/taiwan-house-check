import { mkdtemp, writeFile } from 'node:fs/promises';
import os from 'node:os';
import path from 'node:path';
import { describe, expect, it } from 'vitest';
import { loadTaipeiAddressLookup } from '../scripts/build-price-points.ts';
import { emptyStats, patchGeoJson, placesByAddress } from '../scripts/patch-school-districts.ts';
import type { SchoolRule } from '../src/schoolDistrictTypes.ts';

const rule = (school: string, lins: SchoolRule['lins']): SchoolRule => ({
  level: 'elementary', school, district: '大安區', village: '龍淵里', lins, kind: 'basic', needsConfirm: false,
});

async function lookup() {
  const file = path.join(await mkdtemp(path.join(os.tmpdir(), 'school-')), 'doorplate.csv');
  await writeFile(file, [
    '省市縣市代碼,鄉鎮市區代碼,村里,鄰,街路段,地區,巷,弄,號,橫座標,縱座標',
    '63000,63000030,龍淵里,001,和平東路二段,,,,1號,305000,2768000',
    '63000,63000030,龍淵里,002,和平東路二段,,,,1號二樓,305000,2768000',
  ].join('\n'));
  return (await loadTaipeiAddressLookup(file)).exactMap;
}

describe('patch 學區（#64）', () => {
  it('同一門牌保留所有鄰號', async () => {
    const [entry] = (await lookup()).values();
    expect(entry.places).toEqual(new Map([['龍淵里', new Set([1, 2])]]));
  });

  it('TC-12：只新增 schools，移除後與原檔逐筆相同；對不到的地址為無資料', async () => {
    const exactMap = await lookup();
    const [{ canonicalAddress }] = exactMap.values();
    const feature = (address: string) => ({
      type: 'Feature',
      properties: { id: address, address, district: '大安區', transactions: [{ date: '2026-01-01' }] },
      geometry: { type: 'Point', coordinates: [121.5, 25] },
    });
    const original = JSON.stringify({ type: 'FeatureCollection', features: [feature(canonicalAddress), feature('查無')] });
    const stats = emptyStats();
    const patched = patchGeoJson(original, placesByAddress(exactMap), [rule('甲國小', [[1, 1]])], 115, stats);

    const data = JSON.parse(patched);
    expect(data.features[0].properties.schools).toEqual({
      year: 115, elementary: [{ name: '甲國小', kind: 'basic', needsConfirm: true }], junior: [],
    });
    expect(data.features[1].properties.schools).toEqual({ year: 115, elementary: [], junior: [] });
    expect(stats).toMatchObject({ buildings: 2, withSchools: 1, needsConfirm: 1, noData: 1, unmatchedAddress: 1 });
    for (const f of data.features) delete f.properties.schools;
    expect(JSON.stringify(data)).toBe(original);
  });
});

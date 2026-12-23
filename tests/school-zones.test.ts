import { mkdir, mkdtemp, writeFile } from 'node:fs/promises';
import os from 'node:os';
import path from 'node:path';
import { describe, expect, it } from 'vitest';
import { validatePublicOutputDirectory } from '../scripts/public-output-gate.ts';
import {
  buildZoneCollection,
  upsertZoneLayers,
  writeSchoolZones,
  zoneAgreement,
  zoneLocator,
  type ZoneCollection,
  type ZonePoint,
} from '../scripts/build-school-zones.ts';
import type { SchoolMatch, SchoolRule } from '../src/schoolDistrictTypes.ts';

const M_LAT = 1 / 110_800;
const M_LNG = 1 / 100_900;
const school = (name: string, kind: SchoolMatch['kind'] = 'basic'): SchoolMatch => ({ name, kind, needsConfirm: false });

/** 以公尺為單位鋪一塊 10 公尺間距的門牌點。 */
function block(x0: number, y0: number, width: number, height: number, schools: SchoolMatch[]): ZonePoint[] {
  const points: ZonePoint[] = [];
  for (let x = x0; x < x0 + width; x += 10) {
    for (let y = y0; y < y0 + height; y += 10) {
      points.push({ lng: 121.5 + x * M_LNG, lat: 25 + y * M_LAT, district: '大安區', schools });
    }
  }
  return points;
}

const byKind = (c: ZoneCollection, kind: string) => c.features.filter((f) => f.properties.kind === kind);

/** 有號面積（逆時針為正）。 */
const area = (ring: Array<[number, number]>) =>
  ring.slice(1).reduce((sum, [x, y], i) => sum + ring[i]![0] * y - x * ring[i]![1], 0);

describe('學區分區（#98）', () => {
  const two = [...block(0, 0, 300, 300, [school('甲國小')]), ...block(300, 0, 300, 300, [school('乙國小')])];

  it('TC-18：兩群不同學區產生兩個區塊、一條交界、各一個文字點', () => {
    const c = buildZoneCollection(two);
    expect(byKind(c, 'zone').map((f) => f.properties)).toEqual(expect.arrayContaining([
      expect.objectContaining({ label: '甲國小', freeLabel: '', needsConfirm: false }),
      expect.objectContaining({ label: '乙國小' }),
    ]));
    expect(byKind(c, 'zone')).toHaveLength(2);
    const [a, b] = byKind(c, 'zone').map((f) => (f.properties as { value: number }).value);
    expect(a).not.toBe(b);
    expect(byKind(c, 'boundary')).toHaveLength(1);
    expect((byKind(c, 'boundary')[0]!.geometry.coordinates as unknown[]).length).toBe(1);
    expect(byKind(c, 'name')).toHaveLength(2);
    expect(zoneAgreement(two, c).rate).toBeGreaterThan(95);
  });

  it('TC-19：label 列基本與共同學區，自由學區另列', () => {
    const c = buildZoneCollection(block(0, 0, 200, 200, [school('甲國小'), school('乙國小', 'shared'), school('丙國小', 'free')]));
    expect(byKind(c, 'zone')[0]!.properties).toMatchObject({ label: '乙國小／甲國小', freeLabel: '丙國小' });
  });

  it('TC-20：遠離門牌處與查無學校的門牌留白', () => {
    const c = buildZoneCollection([
      ...block(0, 0, 200, 200, [school('甲國小')]),
      ...block(200, 0, 200, 200, []),
      ...block(2000, 0, 200, 200, [school('甲國小')]),
    ]);
    const locate = zoneLocator(c);
    expect(locate([121.5 + 100 * M_LNG, 25 + 100 * M_LAT])?.kind).toBe('zone');
    expect(locate([121.5 + 300 * M_LNG, 25 + 100 * M_LAT])).toBeUndefined();
    expect(locate([121.5 + 1200 * M_LNG, 25 + 100 * M_LAT])).toBeUndefined();
  });

  it('被包住的區塊成為洞：外環逆時針、洞順時針', () => {
    const ring = [
      ...block(0, 0, 600, 200, [school('甲國小')]),
      ...block(0, 400, 600, 200, [school('甲國小')]),
      ...block(0, 200, 200, 200, [school('甲國小')]),
      ...block(400, 200, 200, 200, [school('甲國小')]),
      ...block(200, 200, 200, 200, [school('乙國小')]),
    ];
    const outer = byKind(buildZoneCollection(ring), 'zone').find((f) => (f.properties as { label: string }).label === '甲國小')!;
    expect(outer.geometry.type).toBe('Polygon');
    const [shell, hole, ...rest] = outer.geometry.coordinates as Array<Array<[number, number]>>;
    expect(rest).toEqual([]);
    expect(area(shell!)).toBeGreaterThan(0);
    expect(area(hole!)).toBeLessThan(0);
    for (const r of [shell!, hole!]) expect(r[0]).toEqual(r.at(-1));
  });

  it('TC-21／TC-22：寫出兩檔與 manifest 兩筆，閘門通過；里、鄰欄位會被拒絕', async () => {
    const root = await mkdtemp(path.join(os.tmpdir(), 'zones-'));
    const doorplate = path.join(await mkdtemp(path.join(os.tmpdir(), 'zones-raw-')), 'doorplate.csv');
    await writeFile(doorplate, [
      '省市縣市代碼,鄉鎮市區代碼,村里,鄰,街路段,地區,巷,弄,號,橫座標,縱座標',
      '63000,63000030,龍淵里,001,和平東路二段,,,,1號,305000,2768000',
    ].join('\n'));
    const rules: SchoolRule[] = (['elementary', 'junior'] as const).map((level) => ({
      level, school: '甲校', district: '大安區', village: '龍淵里', lins: null, kind: 'basic', needsConfirm: false,
    }));
    const addressSource = {
      sourceName: '門牌', sourceUrl: 'https://data.gov.tw/dataset/155472', licenseId: 'OGDL-Taiwan-1.0',
      licenseUrl: 'https://data.gov.tw/license', sourceUpdatedAt: null, sourceVersion: '1',
    };
    const { layers, stats } = await writeSchoolZones({
      releaseDataDir: root, releaseId: 'test-1', cityName: '臺北市', doorplatePath: doorplate,
      schools: { rules, year: 115 }, addressSource,
    });
    expect(layers.map((l) => [l.id, l.title, l.dataUrl])).toEqual([
      ['school-elementary', '國小學區', '/data/test-1/school-zones/elementary.geojson'],
      ['school-junior', '國中學區', '/data/test-1/school-zones/junior.geojson'],
    ]);
    expect(stats.elementary!.agreement.rate).toBe(100);

    const manifest = upsertZoneLayers({ schemaVersion: 1, releaseId: 'test-1', layers: [] }, layers);
    const save = () => writeFile(path.join(root, 'manifest.json'), JSON.stringify(manifest));
    await save();
    expect((await validatePublicOutputDirectory(root)).violations).toEqual([]);

    await writeFile(path.join(root, 'manifest.json'), JSON.stringify({ ...manifest, layers: [] }));
    expect((await validatePublicOutputDirectory(root)).violationCodes).toContain('missing-license-rejected');

    await save();
    await mkdir(path.join(root, 'school-zones'), { recursive: true });
    for (const field of ['里', 'village', 'lins', 'address']) {
      await writeFile(path.join(root, 'school-zones/junior.geojson'), JSON.stringify({
        type: 'FeatureCollection',
        features: [{ type: 'Feature', properties: { kind: 'zone', [field]: 'x' }, geometry: null }],
      }));
      expect((await validatePublicOutputDirectory(root)).violationCodes).toContain('forbidden-field-rejected');
    }
  });
});

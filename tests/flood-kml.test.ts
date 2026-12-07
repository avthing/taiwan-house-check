import { mkdtemp, readFile, rm, writeFile } from 'node:fs/promises';
import os from 'node:os';
import path from 'node:path';
import { afterEach, beforeEach, describe, expect, it } from 'vitest';
import {
  convertFloodKmlDirectory,
  parseFloodKmlToGeoJson,
} from '../scripts/convert-flood-kml';

const sampleKml78 = `<?xml version="1.0" encoding="UTF-8"?>
<kml xmlns="http://www.opengis.net/kml/2.2">
<Document>
  <Placemark>
    <name>0.15m_0.30m</name>
    <ExtendedData>
      <SchemaData schemaUrl="#S_78">
        <SimpleData name="depth">0.15m_0.30m</SimpleData>
        <SimpleData name="case">78.8mm_hr</SimpleData>
        <SimpleData name="year">112</SimpleData>
      </SchemaData>
    </ExtendedData>
    <MultiGeometry>
      <Polygon>
        <outerBoundaryIs><LinearRing><coordinates>
          121.5300001,25.0100001,0 121.5310001,25.0100001,0 121.5310001,25.0110001,0 121.5300001,25.0100001,0
        </coordinates></LinearRing></outerBoundaryIs>
        <innerBoundaryIs><LinearRing><coordinates>
          121.5302,25.0102,0 121.5304,25.0102,0 121.5304,25.0104,0 121.5302,25.0102,0
        </coordinates></LinearRing></innerBoundaryIs>
      </Polygon>
    </MultiGeometry>
  </Placemark>
</Document>
</kml>`;

const sampleKml130 = `<?xml version="1.0" encoding="UTF-8"?>
<kml xmlns="http://www.opengis.net/kml/2.2">
<Document>
  <Placemark>
    <name>Above 2.00m</name>
    <ExtendedData>
      <SchemaData schemaUrl="#S_130">
        <SimpleData name="depth">Above 2.00m</SimpleData>
        <SimpleData name="case">130mm_hr</SimpleData>
        <SimpleData name="year">112</SimpleData>
      </SchemaData>
    </ExtendedData>
    <Polygon>
      <outerBoundaryIs><LinearRing><coordinates>
        121.54,25.02,0 121.55,25.02,0 121.55,25.03,0 121.54,25.02,0
      </coordinates></LinearRing></outerBoundaryIs>
    </Polygon>
  </Placemark>
</Document>
</kml>`;

describe('淹水潛勢 KML 轉換（3.3）', () => {
  let tmpRoot: string;

  beforeEach(async () => {
    tmpRoot = await mkdtemp(path.join(os.tmpdir(), 'thc-flood-kml-'));
  });

  afterEach(async () => {
    await rm(tmpRoot, { recursive: true, force: true });
  });

  it('保留原始深度級別、公尺單位與內外環幾何', () => {
    const parsed = parseFloodKmlToGeoJson(sampleKml78);
    expect(parsed.scenarioRaw).toBe('78.8mm_hr');
    expect(parsed.polygonCount).toBe(1);
    expect(parsed.depthLevels).toEqual(['0.15m_0.30m']);
    expect(parsed.geojson.features).toHaveLength(1);
    expect(parsed.geojson.features[0].properties).toEqual({
      scenario: '78.8mm_hr',
      rainfallUnit: 'mm/h',
      depthLevel: '0.15m_0.30m',
      depthUnit: 'm',
      minDepthCm: 15,
      sourceYear: '112',
      polygonCount: 1,
    });
    // 外環 + 1 個內環
    expect(parsed.geojson.features[0].geometry.coordinates[0]).toHaveLength(2);
  });

  it('依降雨情境各輸出獨立 GeoJSON 檔案並保留 Above 2.00m 級別', async () => {
    const inDir = path.join(tmpRoot, 'raw');
    const outDir = path.join(tmpRoot, 'out');
    await writeFile(path.join(tmpRoot, 'noop'), '');
    await import('node:fs/promises').then((fs) => fs.mkdir(inDir, { recursive: true }));
    await writeFile(path.join(inDir, 'a.kml'), sampleKml78);
    await writeFile(path.join(inDir, 'b.kml'), sampleKml130);

    const summaries = await convertFloodKmlDirectory(inDir, outDir, [
      { id: '78.8mm', label: '時雨量 78.8', unit: 'mm/h', sourceFilename: 'a.kml', outputFilename: 'flood-78.8mm.geojson' },
      { id: '130mm', label: '時雨量 130', unit: 'mm/h', sourceFilename: 'b.kml', outputFilename: 'flood-130mm.geojson' },
    ]);

    expect(summaries).toHaveLength(2);
    expect(summaries[0]).toMatchObject({ scenarioId: '78.8mm', scenarioRaw: '78.8mm_hr', depthLevels: ['0.15m_0.30m'] });
    expect(summaries[1]).toMatchObject({ scenarioId: '130mm', scenarioRaw: '130mm_hr', depthLevels: ['Above 2.00m'] });

    const out130 = JSON.parse(await readFile(path.join(outDir, 'flood-130mm.geojson'), 'utf8'));
    expect(out130.features[0].properties.depthLevel).toBe('Above 2.00m');
    expect(out130.features[0].properties.minDepthCm).toBe(200);
  });
});

import { mkdir, readFile, writeFile } from 'node:fs/promises';
import path from 'node:path';
import { pathToFileURL } from 'node:url';

export type FloodScenarioSpec = {
  id: string;
  label: string;
  unit: string;
  sourceFilename: string;
  outputFilename: string;
};

/** 臺北市資料集 121550（112 年更新版）的三種官方降雨情境。 */
export const TAIPEI_FLOOD_SCENARIOS: readonly FloodScenarioSpec[] = [
  {
    id: '78_8mm',
    label: '時雨量 78.8',
    unit: 'mm/h',
    sourceFilename: 'flood-78.8mm.kml',
    outputFilename: 'flood-78.8mm.geojson',
  },
  {
    id: '100mm',
    label: '時雨量 100',
    unit: 'mm/h',
    sourceFilename: 'flood-100mm.kml',
    outputFilename: 'flood-100mm.geojson',
  },
  {
    id: '130mm',
    label: '時雨量 130',
    unit: 'mm/h',
    sourceFilename: 'flood-130mm.kml',
    outputFilename: 'flood-130mm.geojson',
  },
] as const;

type Position = [number, number];
type LinearRing = Position[];
type PolygonCoords = LinearRing[];

export type FloodFeature = {
  type: 'Feature';
  properties: {
    scenario: string;
    rainfallUnit: 'mm/h';
    depthLevel: string;
    depthUnit: 'm';
    minDepthCm: number;
    sourceYear: string;
    polygonCount: number;
  };
  geometry: {
    type: 'MultiPolygon';
    coordinates: PolygonCoords[];
  };
};

export type FloodGeoJson = {
  type: 'FeatureCollection';
  features: FloodFeature[];
};

export type FloodConversionSummary = {
  scenarioId: string;
  scenarioRaw: string;
  outputFilename: string;
  featureCount: number;
  polygonCount: number;
  depthLevels: string[];
  outputBytes: number;
};

function roundCoord(value: number): number {
  return Math.round(value * 1_000_000) / 1_000_000;
}

/** 依來源原始深度級別字串（公尺制）推算下限公分值，供地圖分色用；保留原始字串不改寫。 */
export function parseMinDepthCm(depthLevel: string): number {
  const normalized = depthLevel.trim();
  const rangeMatch = /^(\d+(?:\.\d+)?)m[_-](\d+(?:\.\d+)?)m$/i.exec(normalized);
  if (rangeMatch) return Math.round(Number(rangeMatch[1]) * 100);
  const aboveMatch = /above\s+(\d+(?:\.\d+)?)m/i.exec(normalized);
  if (aboveMatch) return Math.round(Number(aboveMatch[1]) * 100);
  const cmMatch = /(\d+(?:\.\d+)?)\s*cm/i.exec(normalized);
  if (cmMatch) return Math.round(Number(cmMatch[1]));
  return 15;
}

function parseCoordinatesBlock(raw: string): LinearRing | null {
  const tokens = raw.trim().split(/\s+/).filter(Boolean);
  const ring: LinearRing = [];
  for (const token of tokens) {
    const parts = token.split(',');
    if (parts.length < 2) continue;
    const lon = Number(parts[0]);
    const lat = Number(parts[1]);
    if (!Number.isFinite(lon) || !Number.isFinite(lat)) continue;
    ring.push([roundCoord(lon), roundCoord(lat)]);
  }
  if (ring.length < 3) return null;
  const first = ring[0];
  const last = ring[ring.length - 1];
  if (first[0] !== last[0] || first[1] !== last[1]) {
    ring.push([first[0], first[1]]);
  }
  return ring.length >= 4 ? ring : null;
}

function parsePolygonsFromPlacemark(placemarkXml: string): PolygonCoords[] {
  const polygons: PolygonCoords[] = [];
  const polygonMatches = placemarkXml.matchAll(/<Polygon\b[^>]*>([\s\S]*?)<\/Polygon>/g);

  for (const match of polygonMatches) {
    const body = match[1];
    const outerMatch = /<outerBoundaryIs\b[^>]*>[\s\S]*?<coordinates\b[^>]*>([\s\S]*?)<\/coordinates>[\s\S]*?<\/outerBoundaryIs>/.exec(body);
    if (!outerMatch) continue;
    const outerRing = parseCoordinatesBlock(outerMatch[1]);
    if (!outerRing) continue;

    const rings: PolygonCoords = [outerRing];
    const innerMatches = body.matchAll(/<innerBoundaryIs\b[^>]*>[\s\S]*?<coordinates\b[^>]*>([\s\S]*?)<\/coordinates>[\s\S]*?<\/innerBoundaryIs>/g);
    for (const inner of innerMatches) {
      const hole = parseCoordinatesBlock(inner[1]);
      if (hole) rings.push(hole);
    }
    polygons.push(rings);
  }

  return polygons;
}

function extractSimpleData(placemarkXml: string, fieldName: string): string | null {
  const regex = new RegExp(`<SimpleData\\s+name="${fieldName}"[^>]*>([^<]+)<\\/SimpleData>`, 'i');
  const match = regex.exec(placemarkXml);
  return match ? match[1].trim() : null;
}

/** 將單一臺北市降雨積水模擬圖 KML 轉為 WGS84 GeoJSON，保留原始深度級別與單位。 */
export function parseFloodKmlToGeoJson(kmlText: string): {
  geojson: FloodGeoJson;
  scenarioRaw: string;
  polygonCount: number;
  depthLevels: string[];
} {
  const features: FloodFeature[] = [];
  const depthLevels: string[] = [];
  let totalPolygons = 0;
  let scenarioRaw = '';

  const placemarks = kmlText.matchAll(/<Placemark\b[^>]*>([\s\S]*?)<\/Placemark>/g);
  for (const match of placemarks) {
    const body = match[1];
    const nameFallback = /<name>([^<]+)<\/name>/.exec(body)?.[1]?.trim() ?? '';
    const depthLevel = extractSimpleData(body, 'depth') ?? nameFallback;
    const scenario = extractSimpleData(body, 'case') ?? 'unknown';
    const sourceYear = extractSimpleData(body, 'year') ?? '112';
    if (!depthLevel) continue;
    if (!scenarioRaw) scenarioRaw = scenario;

    const polygons = parsePolygonsFromPlacemark(body);
    if (polygons.length === 0) continue;

    totalPolygons += polygons.length;
    depthLevels.push(depthLevel);
    features.push({
      type: 'Feature',
      properties: {
        scenario,
        rainfallUnit: 'mm/h',
        depthLevel,
        depthUnit: 'm',
        minDepthCm: parseMinDepthCm(depthLevel),
        sourceYear,
        polygonCount: polygons.length,
      },
      geometry: {
        type: 'MultiPolygon',
        coordinates: polygons,
      },
    });
  }

  // 依淹水深度由淺到深排序，確保高深度繪於上層
  features.sort((a, b) => a.properties.minDepthCm - b.properties.minDepthCm);

  return {
    geojson: { type: 'FeatureCollection', features },
    scenarioRaw: scenarioRaw || 'unknown',
    polygonCount: totalPolygons,
    depthLevels,
  };
}

/** 批次將所有存在的官方降雨情境 KML 轉換為獨立 GeoJSON 靜態檔。 */
export async function convertFloodKmlDirectory(
  inputDir: string,
  outputDir: string,
  scenarios: readonly FloodScenarioSpec[] = TAIPEI_FLOOD_SCENARIOS,
): Promise<FloodConversionSummary[]> {
  await mkdir(outputDir, { recursive: true });
  const results: FloodConversionSummary[] = [];

  for (const spec of scenarios) {
    const srcPath = path.join(inputDir, spec.sourceFilename);
    const kmlText = await readFile(srcPath, 'utf8');
    const parsed = parseFloodKmlToGeoJson(kmlText);
    const serialized = JSON.stringify(parsed.geojson);
    const outPath = path.join(outputDir, spec.outputFilename);
    await writeFile(outPath, serialized, 'utf8');

    results.push({
      scenarioId: spec.id,
      scenarioRaw: parsed.scenarioRaw,
      outputFilename: spec.outputFilename,
      featureCount: parsed.geojson.features.length,
      polygonCount: parsed.polygonCount,
      depthLevels: parsed.depthLevels,
      outputBytes: Buffer.byteLength(serialized, 'utf8'),
    });
  }

  return results;
}

async function main() {
  const inputDir = path.resolve(process.argv[2] ?? 'data/raw/flood/112');
  const outputDir = path.resolve(process.argv[3] ?? 'data/cache/flood-preview');
  const summaries = await convertFloodKmlDirectory(inputDir, outputDir);
  console.log(JSON.stringify({ ok: true, scenarios: summaries }, null, 2));
}

if (process.argv[1] && import.meta.url === pathToFileURL(path.resolve(process.argv[1])).href) {
  await main();
}

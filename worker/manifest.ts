import { z } from 'zod';

const nonEmpty = z.string().trim().min(1);
const localized = nonEmpty.regex(/\p{Script=Han}/u);
const webUrl = nonEmpty.refine((value) => {
  if (!URL.canParse(value)) return false;
  const url = new URL(value);
  return (url.protocol === 'http:' || url.protocol === 'https:') && !url.username && !url.password;
});
const dateTime = z.iso.datetime({ offset: true });
export const releaseIdSchema = z.string().regex(/^[a-z0-9][a-z0-9_-]{0,63}$/);
const layerIdSchema = z.string().regex(/^[a-z0-9][a-z0-9_-]*$/);
const filenamePattern = /^[a-z0-9][a-z0-9._-]{0,127}\.(?:pmtiles|geojson|json)$/;
const nestedPublicPathPattern = /^[a-z0-9][a-z0-9._-]{0,63}(?:\/[a-z0-9][a-z0-9._-]{0,127})*\.(?:pmtiles|geojson|json)$/;
const internalWmsPrefix = '/api/wms/gsmma?';

export function isPublicFilename(filename: string): boolean {
  return filename !== 'manifest.json' && filenamePattern.test(filename);
}

function isPublicRelativeAssetPath(relPath: string): boolean {
  if (relPath === 'manifest.json' || relPath.includes('..')) return false;
  return filenamePattern.test(relPath) || nestedPublicPathPattern.test(relPath);
}

const sourceSchema = z.object({
  sourceName: nonEmpty.nullable(),
  sourceUrl: webUrl.nullable(),
  licenseId: nonEmpty.nullable(),
  licenseUrl: webUrl.nullable(),
  sourceUpdatedAt: z.union([z.iso.date(), dateTime]).nullable(),
  sourceVersion: nonEmpty.nullable(),
});

const reasonSchema = z.object({ code: layerIdSchema, message: localized });

const scenarioSchema = z.object({
  id: layerIdSchema,
  label: nonEmpty,
  unit: nonEmpty,
  dataUrl: nonEmpty,
});

const layerSchema = z.object({
  id: layerIdSchema,
  title: localized.optional(),
  group: z.enum(['basemap', 'boundary', 'flood', 'geology', 'price', 'search', 'transit', 'living', 'nimby']).optional(),
  dataUrl: nonEmpty.nullable(),
  /**
   * 逐棟計分用向量檔（與顯示用 dataUrl 分離：WMS 圖層以 WMS 顯示、另以靜態 GeoJSON 計分；
   * 靜態圖層計分即用 dataUrl 本身時不填）。須為同 release 的版本化公開路徑，驗證規則同 dataUrl。
   */
  scoringDataUrl: nonEmpty.nullable().optional(),
  scenarios: z.array(scenarioSchema).min(1).optional(),
  status: z.enum(['available', 'degraded', 'unavailable', 'unknown']),
  reason: reasonSchema.nullable(),
  usageNotice: localized,
  coverage: z.object({
    area: nonEmpty,
    includedCategories: z.array(nonEmpty),
    excludedCategories: z.array(nonEmpty),
    notes: nonEmpty.nullable(),
  }),
  importedAt: dateTime.nullable(),
  serviceType: z.enum(['pmtiles', 'static', 'wms', 'official-link', 'none']),
  sources: z.array(sourceSchema),
}).refine((layer) => (layer.status === 'available' && layer.sources.length > 0) || layer.reason !== null, {
  path: ['reason'],
});

export const manifestSchema = z.object({
  schemaVersion: z.literal(1),
  releaseId: releaseIdSchema,
  layers: z.array(layerSchema),
}).refine((manifest) => new Set(manifest.layers.map((layer) => layer.id)).size === manifest.layers.length, {
  path: ['layers'],
});

export type LayerManifest = z.infer<typeof manifestSchema>;
export type LayerEntry = LayerManifest['layers'][number];
export type LayerScenario = NonNullable<LayerEntry['scenarios']>[number];

function hasCompleteLicenses(layer: LayerEntry): boolean {
  return layer.sources.length > 0 && layer.sources.every((source) => Boolean(source.licenseId && source.licenseUrl));
}

function isValidVersionedDataUrl(url: string, prefix: string): boolean {
  return url.startsWith(prefix) && isPublicRelativeAssetPath(url.slice(prefix.length));
}

export function validateManifest(input: unknown, releaseId: string, approvedExternalUrls: ReadonlySet<string> = new Set()): LayerManifest | null {
  const parsed = manifestSchema.safeParse(input);
  if (!parsed.success || parsed.data.releaseId !== releaseId) return null;

  const prefix = `/data/${releaseId}/`;
  for (const layer of parsed.data.layers) {
    if (layer.scenarios) {
      if (!hasCompleteLicenses(layer)) return null;
      for (const scenario of layer.scenarios) {
        if (!isValidVersionedDataUrl(scenario.dataUrl, prefix)) return null;
      }
    }

    if (layer.dataUrl === null) {
      if (layer.scoringDataUrl && !isValidVersionedDataUrl(layer.scoringDataUrl, prefix)) return null;
      continue;
    }
    if (isValidVersionedDataUrl(layer.dataUrl, prefix)) {
      if (!hasCompleteLicenses(layer)) return null;
      if (layer.scoringDataUrl && !isValidVersionedDataUrl(layer.scoringDataUrl, prefix)) return null;
      continue;
    }
    if (layer.serviceType === 'wms' && layer.dataUrl.startsWith(internalWmsPrefix)) {
      if (!hasCompleteLicenses(layer)) return null;
      if (layer.scoringDataUrl && !isValidVersionedDataUrl(layer.scoringDataUrl, prefix)) return null;
      continue;
    }
    if (!webUrl.safeParse(layer.dataUrl).success || !approvedExternalUrls.has(layer.dataUrl)) return null;
  }
  return parsed.data;
}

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

export function isPublicFilename(filename: string): boolean {
  return filename !== 'manifest.json' && filenamePattern.test(filename);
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

const layerSchema = z.object({
  id: layerIdSchema,
  dataUrl: nonEmpty.nullable(),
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

export function validateManifest(input: unknown, releaseId: string, approvedExternalUrls: ReadonlySet<string> = new Set()): LayerManifest | null {
  const parsed = manifestSchema.safeParse(input);
  if (!parsed.success || parsed.data.releaseId !== releaseId) return null;

  const prefix = `/api/releases/${releaseId}/`;
  for (const layer of parsed.data.layers) {
    if (layer.dataUrl === null) continue;
    if (layer.dataUrl.startsWith(prefix) && isPublicFilename(layer.dataUrl.slice(prefix.length))) {
      if (layer.sources.length === 0 || layer.sources.some((source) => !source.licenseId || !source.licenseUrl)) return null;
      continue;
    }
    if (!webUrl.safeParse(layer.dataUrl).success || !approvedExternalUrls.has(layer.dataUrl)) return null;
  }
  return parsed.data;
}

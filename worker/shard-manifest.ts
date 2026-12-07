import { z } from 'zod';

/** Workers 靜態資產單檔上限（25 MiB），每個分片必須嚴格小於此值。 */
export const SHARD_MAX_BYTES = 26_214_400;

const releaseIdPattern = /^[a-z0-9][a-z0-9_-]{0,63}$/;
const logicalPmtilesPattern = /^[a-z0-9][a-z0-9._-]{0,127}\.pmtiles$/;
const shardFilenamePattern = /^[a-z0-9][a-z0-9._-]{0,127}\.shard$/;
const sha256HexPattern = /^[0-9a-f]{64}$/;

export const shardEntrySchema = z.strictObject({
  filename: z.string().regex(shardFilenamePattern),
  order: z.int().nonnegative(),
  offset: z.int().nonnegative(),
  length: z.int().positive().max(SHARD_MAX_BYTES - 1),
  sha256: z.string().regex(sha256HexPattern),
});

export const shardManifestSchema = z.strictObject({
  schemaVersion: z.literal(1),
  releaseId: z.string().regex(releaseIdPattern),
  logicalFilename: z.string().regex(logicalPmtilesPattern),
  totalLength: z.int().positive(),
  sha256: z.string().regex(sha256HexPattern),
  shards: z.array(shardEntrySchema).min(1),
});

export type ShardEntry = z.infer<typeof shardEntrySchema>;
export type ShardManifest = z.infer<typeof shardManifestSchema>;

/** 驗證分片清單結構、順序、連續無缺口無重疊與總長一致性。 */
export function validateShardManifest(
  input: unknown,
  expectedReleaseId?: string,
  expectedLogicalFilename?: string,
): ShardManifest | null {
  const parsed = shardManifestSchema.safeParse(input);
  if (!parsed.success) return null;

  const manifest = parsed.data;
  if (expectedReleaseId !== undefined && manifest.releaseId !== expectedReleaseId) return null;
  if (expectedLogicalFilename !== undefined && manifest.logicalFilename !== expectedLogicalFilename) return null;

  const seenNames = new Set<string>();
  let expectedOffset = 0;

  for (let index = 0; index < manifest.shards.length; index += 1) {
    const shard = manifest.shards[index];
    if (shard.order !== index) return null;
    if (shard.offset !== expectedOffset) return null;
    if (shard.length >= SHARD_MAX_BYTES) return null;
    if (seenNames.has(shard.filename)) return null;
    seenNames.add(shard.filename);
    expectedOffset += shard.length;
  }

  if (expectedOffset !== manifest.totalLength) return null;
  return manifest;
}

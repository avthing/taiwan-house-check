import { createHash } from 'node:crypto';
import { lstat, readdir, readFile } from 'node:fs/promises';
import path from 'node:path';
import { pathToFileURL } from 'node:url';
import { SHARD_MAX_BYTES, validateShardManifest } from '../worker/shard-manifest.ts';

/** Workers 靜態資產單檔上限（25 MiB），專案規則要求嚴格小於此值。 */
export const STATIC_ASSET_MAX_BYTES = SHARD_MAX_BYTES;
/** 每個 Worker 版本最多允許的靜態資產檔案數。 */
export const STATIC_ASSET_MAX_FILES = 20_000;

export type AssetEntry = {
  relativePath: string;
  size: number;
};

export type AssetLimitsViolation = {
  code: 'asset-size-exceeded' | 'asset-count-exceeded' | 'symlink-rejected' | 'missing-directory' | 'shard-verification-failed';
  message: string;
  path?: string;
  size?: number;
  fileCount?: number;
};

export type AssetLimitsResult = {
  ok: boolean;
  fileCount: number;
  maxFileBytes: number;
  totalBytes: number;
  violations: AssetLimitsViolation[];
};

/** 檢核一組靜態資產條目是否符合單檔大小與總檔數上限。 */
export function validateAssetEntries(entries: readonly AssetEntry[]): AssetLimitsResult {
  const violations: AssetLimitsViolation[] = [];
  let maxFileBytes = 0;
  let totalBytes = 0;

  if (entries.length > STATIC_ASSET_MAX_FILES) {
    violations.push({
      code: 'asset-count-exceeded',
      message: `靜態資產總檔數 ${entries.length} 超過上限 ${STATIC_ASSET_MAX_FILES}。`,
      fileCount: entries.length,
    });
  }

  for (const entry of entries) {
    if (entry.size > maxFileBytes) maxFileBytes = entry.size;
    totalBytes += entry.size;
    if (entry.size >= STATIC_ASSET_MAX_BYTES) {
      violations.push({
        code: 'asset-size-exceeded',
        message: `靜態資產 ${entry.relativePath} 大小為 ${entry.size} bytes，未嚴格小於 ${STATIC_ASSET_MAX_BYTES} bytes。`,
        path: entry.relativePath,
        size: entry.size,
      });
    }
  }

  return {
    ok: violations.length === 0,
    fileCount: entries.length,
    maxFileBytes,
    totalBytes,
    violations,
  };
}

/** 遞迴掃描靜態資產目錄並驗證所有檔案大小與總檔數。 */
export async function checkStaticAssetsDirectory(rootDir: string): Promise<AssetLimitsResult> {
  const resolvedRoot = path.resolve(rootDir);
  let rootStat;
  try {
    rootStat = await lstat(resolvedRoot);
  } catch {
    return {
      ok: false,
      fileCount: 0,
      maxFileBytes: 0,
      totalBytes: 0,
      violations: [{
        code: 'missing-directory',
        message: `找不到靜態資產目錄：${path.basename(resolvedRoot)}。`,
      }],
    };
  }

  if (rootStat.isSymbolicLink() || !rootStat.isDirectory()) {
    return {
      ok: false,
      fileCount: 0,
      maxFileBytes: 0,
      totalBytes: 0,
      violations: [{
        code: 'symlink-rejected',
        message: '靜態資產根目錄不可為符號連結或非目錄。',
      }],
    };
  }

  const entries: AssetEntry[] = [];
  const symlinkViolations: AssetLimitsViolation[] = [];

  async function walk(currentDir: string): Promise<void> {
    const dirents = await readdir(currentDir, { withFileTypes: true });
    for (const dirent of dirents) {
      const fullPath = path.join(currentDir, dirent.name);
      const relativePath = path.relative(resolvedRoot, fullPath).split(path.sep).join('/');
      const stat = await lstat(fullPath);
      if (stat.isSymbolicLink()) {
        symlinkViolations.push({
          code: 'symlink-rejected',
          message: `拒絕符號連結資產：${relativePath}`,
          path: relativePath,
        });
        continue;
      }
      if (stat.isDirectory()) {
        await walk(fullPath);
        continue;
      }
      if (stat.isFile()) {
        entries.push({ relativePath, size: stat.size });
      }
    }
  }

  await walk(resolvedRoot);
  const base = validateAssetEntries(entries);
  const shardViolations: AssetLimitsViolation[] = [];

  for (const entry of entries) {
    if (!entry.relativePath.endsWith('.shards.json')) continue;
    const manifestFullPath = path.join(resolvedRoot, entry.relativePath);
    let parsed: unknown;
    try {
      parsed = JSON.parse(await readFile(manifestFullPath, 'utf8')) as unknown;
    } catch {
      shardViolations.push({
        code: 'shard-verification-failed',
        path: entry.relativePath,
        message: `分片清單 ${entry.relativePath} JSON 解析失敗。`,
      });
      continue;
    }
    const manifest = validateShardManifest(parsed);
    if (!manifest) {
      shardViolations.push({
        code: 'shard-verification-failed',
        path: entry.relativePath,
        message: `分片清單 ${entry.relativePath} 未通過結構與連續性驗證。`,
      });
      continue;
    }
    const dir = path.dirname(manifestFullPath);
    const wholeHash = createHash('sha256');
    let totalBytes = 0;
    let shardOk = true;
    for (const shard of manifest.shards) {
      const shardFullPath = path.join(dir, shard.filename);
      try {
        const bytes = await readFile(shardFullPath);
        const actualHash = createHash('sha256').update(bytes).digest('hex');
        if (bytes.byteLength !== shard.length || bytes.byteLength >= STATIC_ASSET_MAX_BYTES || actualHash !== shard.sha256) {
          shardOk = false;
          shardViolations.push({
            code: 'shard-verification-failed',
            path: entry.relativePath,
            message: `分片 ${shard.filename} 大小或 SHA-256 與清單不符。`,
          });
          break;
        }
        wholeHash.update(bytes);
        totalBytes += bytes.byteLength;
      } catch {
        shardOk = false;
        shardViolations.push({
          code: 'shard-verification-failed',
          path: entry.relativePath,
          message: `找不到分片檔案：${shard.filename}。`,
        });
        break;
      }
    }
    if (shardOk && (totalBytes !== manifest.totalLength || wholeHash.digest('hex') !== manifest.sha256)) {
      shardViolations.push({
        code: 'shard-verification-failed',
        path: entry.relativePath,
        message: `分片清單 ${entry.relativePath} 重組總長度或 SHA-256 與原檔不符。`,
      });
    }
  }

  const violations = [...symlinkViolations, ...base.violations, ...shardViolations];
  return {
    ...base,
    ok: violations.length === 0,
    violations,
  };
}

async function main() {
  const targetDir = process.argv[2] ?? 'dist';
  const result = await checkStaticAssetsDirectory(targetDir);
  const summary = {
    ok: result.ok,
    fileCount: result.fileCount,
    maxFileBytes: result.maxFileBytes,
    totalBytes: result.totalBytes,
    limitMaxBytesExclusive: STATIC_ASSET_MAX_BYTES,
    limitMaxFilesInclusive: STATIC_ASSET_MAX_FILES,
    violationCodes: result.violations.map((v) => v.code),
  };
  console.log(JSON.stringify(summary));
  if (!result.ok) {
    for (const violation of result.violations) {
      console.error(`[${violation.code}] ${violation.message}`);
    }
    process.exitCode = 1;
  }
}

if (process.argv[1] && import.meta.url === pathToFileURL(path.resolve(process.argv[1])).href) {
  await main();
}

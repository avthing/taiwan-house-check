import { execFileSync } from 'node:child_process';
import { createHash } from 'node:crypto';
import { createReadStream } from 'node:fs';
import { access, mkdir, readFile, rename, rm, stat, writeFile } from 'node:fs/promises';
import os from 'node:os';
import path from 'node:path';
import { pathToFileURL } from 'node:url';
import { releaseIdSchema, validateManifest } from '../worker/manifest.ts';

export type PublicBundleConfig = {
  url: string;
  sha256: string;
  bytes?: number;
};

export type ReleaseCityConfig = {
  id?: string;
  releaseId: string | null;
  publicBundle?: PublicBundleConfig | null;
};

export type ReleaseConfig = {
  releaseId: string | null;
  publicBundle?: PublicBundleConfig | null;
  cities?: ReleaseCityConfig[];
};

export type SyncPublicReleaseOptions = {
  releaseConfigPath?: string;
  outputRootDir?: string;
  cacheDir?: string;
  allowInsecureHttp?: boolean;
  force?: boolean;
  fetchImpl?: typeof fetch;
};

export type SyncAction =
  | 'skipped-env'
  | 'skipped-no-release'
  | 'skipped-no-bundle'
  | 'skipped-existing'
  | 'extracted-from-cache'
  | 'downloaded-and-extracted';

export type SyncPublicReleaseCityResult = {
  ok: boolean;
  cityId: string | null;
  action: SyncAction;
  releaseId: string | null;
  targetDir: string | null;
  archivePath: string | null;
  sha256: string | null;
  bytes: number | null;
};

export type SyncPublicReleaseResult = {
  ok: boolean;
  action: SyncAction;
  releaseId: string | null;
  targetDir: string | null;
  archivePath: string | null;
  sha256: string | null;
  bytes: number | null;
  cities: SyncPublicReleaseCityResult[];
};

const SHA256_HEX_PATTERN = /^[a-f0-9]{64}$/;

async function pathExists(targetPath: string): Promise<boolean> {
  try {
    await access(targetPath);
    return true;
  } catch {
    return false;
  }
}

async function computeFileSha256(filePath: string): Promise<string> {
  const hash = createHash('sha256');
  await new Promise<void>((resolve, reject) => {
    const stream = createReadStream(filePath);
    stream.on('data', (chunk) => hash.update(chunk));
    stream.on('error', reject);
    stream.on('end', () => resolve());
  });
  return hash.digest('hex');
}

export function validateBundleUrl(rawUrl: string, allowInsecureHttp = false): URL {
  if (!URL.canParse(rawUrl)) {
    throw new Error('公開圖資包 URL 格式無效。');
  }
  const parsed = new URL(rawUrl);
  if (parsed.username || parsed.password) {
    throw new Error('公開圖資包 URL 不可包含帳號或密碼。');
  }
  const isHttps = parsed.protocol === 'https:';
  const isLocalHttp = allowInsecureHttp && parsed.protocol === 'http:' && (parsed.hostname === '127.0.0.1' || parsed.hostname === 'localhost');
  if (!isHttps && !isLocalHttp) {
    throw new Error('公開圖資包 URL 必須使用 HTTPS。');
  }
  return parsed;
}

export function validateTarEntries(entries: readonly string[]): void {
  for (const rawEntry of entries) {
    const entry = rawEntry.trim().replace(/\\/g, '/');
    if (!entry || entry === '.' || entry === './') continue;
    if (entry.startsWith('/') || /^[a-zA-Z]:/.test(entry)) {
      throw new Error(`封裝檔含不允許的絕對路徑：${entry}`);
    }
    const normalized = entry.replace(/^\.\//, '');
    const segments = normalized.split('/').filter(Boolean);
    if (segments.some((seg) => seg === '..')) {
      throw new Error(`封裝檔含路徑逃逸項目：${entry}`);
    }
    if (segments.some((seg) => seg.toLowerCase() === 'local-only')) {
      throw new Error(`公開圖資包不可包含 local-only 路徑：${entry}`);
    }
  }
}

async function resolveWritableCacheDir(preferredDir?: string): Promise<string> {
  const candidates = [
    preferredDir ?? path.resolve('data/cache/public-release'),
    path.join(os.tmpdir(), 'taiwan-house-check-public-release'),
  ];
  for (const dir of candidates) {
    try {
      await mkdir(dir, { recursive: true });
      return dir;
    } catch {
      // 若工作目錄不可寫，改用系統暫存目錄
    }
  }
  throw new Error('無法建立公開圖資快取目錄。');
}

type ResolvedCityTarget = {
  cityId: string | null;
  releaseId: string;
  publicBundle: PublicBundleConfig | null;
};

function resolveCityTargets(rawConfig: ReleaseConfig): ResolvedCityTarget[] {
  const targets: ResolvedCityTarget[] = [];
  const seenReleaseIds = new Set<string>();
  const topRelease = releaseIdSchema.safeParse(rawConfig.releaseId);
  const topReleaseId = topRelease.success ? topRelease.data : null;

  if (Array.isArray(rawConfig.cities) && rawConfig.cities.length > 0) {
    for (const city of rawConfig.cities) {
      const parsedCityRelease = releaseIdSchema.safeParse(city?.releaseId);
      if (!parsedCityRelease.success) continue;
      const cityReleaseId = parsedCityRelease.data;
      if (seenReleaseIds.has(cityReleaseId)) continue;
      seenReleaseIds.add(cityReleaseId);
      const inheritedBundle = city?.publicBundle ?? (cityReleaseId === topReleaseId ? (rawConfig.publicBundle ?? null) : null);
      targets.push({
        cityId: typeof city?.id === 'string' && city.id.length > 0 ? city.id : null,
        releaseId: cityReleaseId,
        publicBundle: inheritedBundle,
      });
    }
  }

  if (topReleaseId && !seenReleaseIds.has(topReleaseId)) {
    seenReleaseIds.add(topReleaseId);
    targets.unshift({
      cityId: null,
      releaseId: topReleaseId,
      publicBundle: rawConfig.publicBundle ?? null,
    });
  }

  return targets;
}

async function syncSingleCityBundle(
  target: ResolvedCityTarget,
  outputRootDir: string,
  options: SyncPublicReleaseOptions,
): Promise<SyncPublicReleaseCityResult> {
  const { cityId, releaseId, publicBundle: bundle } = target;
  if (!bundle) {
    return {
      ok: true,
      cityId,
      action: 'skipped-no-bundle',
      releaseId,
      targetDir: null,
      archivePath: null,
      sha256: null,
      bytes: null,
    };
  }

  const expectedSha256 = bundle.sha256.toLowerCase();
  if (!SHA256_HEX_PATTERN.test(expectedSha256)) {
    throw new Error(`release.json（${releaseId}）的 publicBundle.sha256 格式無效（須為 64 字元小寫十六進位）。`);
  }
  const bundleUrl = validateBundleUrl(bundle.url, options.allowInsecureHttp ?? false);

  const targetDir = path.join(outputRootDir, 'data', releaseId);
  const existingManifestPath = path.join(targetDir, 'manifest.json');
  if (!options.force && (await pathExists(existingManifestPath))) {
    return {
      ok: true,
      cityId,
      action: 'skipped-existing',
      releaseId,
      targetDir,
      archivePath: null,
      sha256: expectedSha256,
      bytes: bundle.bytes ?? null,
    };
  }

  const cacheDir = await resolveWritableCacheDir(options.cacheDir);
  const archivePath = path.join(cacheDir, `${releaseId}-public.tar.gz`);
  let downloaded = false;

  let cacheValid = false;
  if (await pathExists(archivePath)) {
    const cachedSha = await computeFileSha256(archivePath);
    const cachedStat = await stat(archivePath);
    if (cachedSha === expectedSha256 && (bundle.bytes === undefined || cachedStat.size === bundle.bytes)) {
      cacheValid = true;
    }
  }

  if (!cacheValid) {
    const fetchFn = options.fetchImpl ?? fetch;
    const response = await fetchFn(bundleUrl.toString(), {
      redirect: 'follow',
      headers: { 'User-Agent': 'taiwan-house-check-release-sync' },
    });
    if (!response.ok) {
      throw new Error(`下載公開圖資包（${releaseId}）失敗：HTTP ${response.status}（${bundleUrl.origin}${bundleUrl.pathname}）`);
    }
    const payload = Buffer.from(await response.arrayBuffer());
    const actualSha = createHash('sha256').update(payload).digest('hex');
    if (actualSha !== expectedSha256) {
      throw new Error(`公開圖資包（${releaseId}）SHA-256 校驗失敗：預期 ${expectedSha256}，實際 ${actualSha}。`);
    }
    if (bundle.bytes !== undefined && payload.byteLength !== bundle.bytes) {
      throw new Error(`公開圖資包（${releaseId}）大小不符：預期 ${bundle.bytes} bytes，實際 ${payload.byteLength} bytes。`);
    }
    const tempPath = `${archivePath}.tmp-${process.pid}-${Date.now()}`;
    await writeFile(tempPath, payload);
    await rename(tempPath, archivePath);
    downloaded = true;
  }

  const listing = execFileSync('tar', ['-tzf', archivePath], { encoding: 'utf8' });
  validateTarEntries(listing.split(/\r?\n/));

  await rm(targetDir, { recursive: true, force: true });
  await mkdir(targetDir, { recursive: true });
  execFileSync('tar', ['-xzf', archivePath, '-C', targetDir], { stdio: 'inherit' });

  const manifestRaw = JSON.parse(await readFile(path.join(targetDir, 'manifest.json'), 'utf8')) as unknown;
  const manifest = validateManifest(manifestRaw, releaseId);
  if (!manifest) {
    throw new Error(`解壓後的公開圖資（${releaseId}）manifest.json 未通過結構與授權驗證。`);
  }
  const archiveStat = await stat(archivePath);

  return {
    ok: true,
    cityId,
    action: downloaded ? 'downloaded-and-extracted' : 'extracted-from-cache',
    releaseId,
    targetDir,
    archivePath,
    sha256: expectedSha256,
    bytes: archiveStat.size,
  };
}

/** 依 release.json 同步並驗證一個或多個城市的公開圖資包至靜態資產輸出目錄（預設 dist/data/<releaseId>/）。 */
export async function syncPublicReleaseAssets(options: SyncPublicReleaseOptions = {}): Promise<SyncPublicReleaseResult> {
  if (process.env.SKIP_RELEASE_SYNC === '1') {
    return {
      ok: true,
      action: 'skipped-env',
      releaseId: null,
      targetDir: null,
      archivePath: null,
      sha256: null,
      bytes: null,
      cities: [],
    };
  }

  const releaseConfigPath = options.releaseConfigPath ?? path.resolve('release.json');
  const outputRootDir = path.resolve(options.outputRootDir ?? 'dist');
  const rawConfig = JSON.parse(await readFile(releaseConfigPath, 'utf8')) as ReleaseConfig;
  const targets = resolveCityTargets(rawConfig);

  if (targets.length === 0) {
    return {
      ok: true,
      action: 'skipped-no-release',
      releaseId: null,
      targetDir: null,
      archivePath: null,
      sha256: null,
      bytes: null,
      cities: [],
    };
  }

  const cityResults: SyncPublicReleaseCityResult[] = [];
  for (const target of targets) {
    cityResults.push(await syncSingleCityBundle(target, outputRootDir, options));
  }

  const primary = cityResults.find((r) => r.releaseId === rawConfig.releaseId) ?? cityResults[0]!;
  return {
    ok: cityResults.every((r) => r.ok),
    action: primary.action,
    releaseId: primary.releaseId,
    targetDir: primary.targetDir,
    archivePath: primary.archivePath,
    sha256: primary.sha256,
    bytes: primary.bytes,
    cities: cityResults,
  };
}

async function main() {
  const force = process.argv.includes('--force');
  const result = await syncPublicReleaseAssets({ force });
  console.log(JSON.stringify(result, null, 2));
}

if (process.argv[1] && import.meta.url === pathToFileURL(path.resolve(process.argv[1])).href) {
  await main();
}

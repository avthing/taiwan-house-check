import { execFileSync } from 'node:child_process';
import { createHash } from 'node:crypto';
import { mkdir, mkdtemp, readFile, rm, writeFile } from 'node:fs/promises';
import os from 'node:os';
import path from 'node:path';
import { afterEach, describe, expect, it } from 'vitest';
import {
  syncPublicReleaseAssets,
  validateBundleUrl,
  validateTarEntries,
} from '../scripts/sync-release-assets.ts';

const tempDirs: string[] = [];

async function makeTempDir(): Promise<string> {
  const dir = await mkdtemp(path.join(os.tmpdir(), 'thc-sync-test-'));
  tempDirs.push(dir);
  return dir;
}

function validPublicManifest(releaseId: string) {
  return {
    schemaVersion: 1,
    releaseId,
    layers: [
      {
        id: 'district-boundary',
        title: '行政區界',
        group: 'boundary',
        dataUrl: `/data/${releaseId}/taipei-districts.geojson`,
        status: 'available',
        reason: null,
        usageNotice: '僅供環境概覽與空間定位參考。',
        coverage: {
          area: '臺北市',
          includedCategories: ['行政區界'],
          excludedCategories: [],
          notes: null,
        },
        importedAt: '2026-12-08T00:00:00+08:00',
        serviceType: 'static',
        sources: [
          {
            sourceName: '內政部國土測繪中心',
            sourceUrl: 'https://data.gov.tw/dataset/7441',
            licenseId: 'OGDL-Taiwan-1.0',
            licenseUrl: 'https://data.gov.tw/license',
            sourceUpdatedAt: '2025-03-18',
            sourceVersion: '1140318',
          },
        ],
      },
    ],
  };
}

async function createTarGz(sourceDir: string, archivePath: string): Promise<{ bytes: number; sha256: string; buffer: Buffer }> {
  execFileSync('tar', ['-czf', archivePath, '-C', sourceDir, '.']);
  const buffer = await readFile(archivePath);
  const sha256 = createHash('sha256').update(buffer).digest('hex');
  return { bytes: buffer.byteLength, sha256, buffer };
}

afterEach(async () => {
  delete process.env.SKIP_RELEASE_SYNC;
  while (tempDirs.length > 0) {
    const dir = tempDirs.pop()!;
    await rm(dir, { recursive: true, force: true });
  }
});

describe('sync-release-assets', () => {
  it('拒絕非 HTTPS 或帶憑證的公開圖資包 URL', () => {
    expect(() => validateBundleUrl('http://example.com/bundle.tar.gz')).toThrow(/HTTPS/);
    expect(() => validateBundleUrl('https://user:pass@example.com/bundle.tar.gz')).toThrow(/帳號或密碼/);
    expect(validateBundleUrl('https://github.com/avthing/taiwan-house-check/releases/download/v1/bundle.tar.gz').protocol).toBe('https:');
  });

  it('拒絕含路徑逃逸、絕對路徑或 local-only 的封裝內容', () => {
    expect(() => validateTarEntries(['./manifest.json', './poi/parks.geojson'])).not.toThrow();
    expect(() => validateTarEntries(['../escape.json'])).toThrow(/路徑逃逸/);
    expect(() => validateTarEntries(['/etc/passwd'])).toThrow(/絕對路徑/);
    expect(() => validateTarEntries(['./local-only/price-points/index.json'])).toThrow(/local-only/);
  });

  it('可從遠端下載、驗證 SHA-256 並解壓至 dist/data/<releaseId>/，第二次命中快取', async () => {
    const root = await makeTempDir();
    const releaseId = 'taipei-test';
    const srcDir = path.join(root, 'src');
    await mkdir(srcDir, { recursive: true });
    await writeFile(path.join(srcDir, 'manifest.json'), JSON.stringify(validPublicManifest(releaseId)));
    await writeFile(path.join(srcDir, 'taipei-districts.geojson'), JSON.stringify({ type: 'FeatureCollection', features: [] }));

    const bundlePath = path.join(root, 'bundle.tar.gz');
    const { bytes, sha256, buffer } = await createTarGz(srcDir, bundlePath);

    const releaseConfigPath = path.join(root, 'release.json');
    await writeFile(releaseConfigPath, JSON.stringify({
      releaseId,
      publicBundle: {
        url: 'https://example.test/releases/download/data-taipei-test/taipei-test-public.tar.gz',
        sha256,
        bytes,
      },
    }));

    let fetchCount = 0;
    const mockFetch: typeof fetch = async () => {
      fetchCount += 1;
      return new Response(new Uint8Array(buffer), { status: 200 });
    };

    const outputRootDir = path.join(root, 'dist');
    const cacheDir = path.join(root, 'cache');

    const first = await syncPublicReleaseAssets({
      releaseConfigPath,
      outputRootDir,
      cacheDir,
      fetchImpl: mockFetch,
    });
    expect(first.ok).toBe(true);
    expect(first.action).toBe('downloaded-and-extracted');
    expect(fetchCount).toBe(1);

    const extractedManifest = JSON.parse(await readFile(path.join(outputRootDir, 'data', releaseId, 'manifest.json'), 'utf8'));
    expect(extractedManifest.releaseId).toBe(releaseId);

    // 清空輸出目錄（模擬 vite build），第二次應直接命中快取而不重複下載
    await rm(outputRootDir, { recursive: true, force: true });
    const second = await syncPublicReleaseAssets({
      releaseConfigPath,
      outputRootDir,
      cacheDir,
      fetchImpl: mockFetch,
    });
    expect(second.ok).toBe(true);
    expect(second.action).toBe('extracted-from-cache');
    expect(fetchCount).toBe(1);
  });

  it('SHA-256 不符時拒絕解壓並報錯', async () => {
    const root = await makeTempDir();
    const releaseId = 'taipei-badsha';
    const releaseConfigPath = path.join(root, 'release.json');
    await writeFile(releaseConfigPath, JSON.stringify({
      releaseId,
      publicBundle: {
        url: 'https://example.test/bad.tar.gz',
        sha256: '0'.repeat(64),
      },
    }));

    const mockFetch: typeof fetch = async () => new Response(new Uint8Array([1, 2, 3]), { status: 200 });
    await expect(syncPublicReleaseAssets({
      releaseConfigPath,
      outputRootDir: path.join(root, 'dist'),
      cacheDir: path.join(root, 'cache'),
      fetchImpl: mockFetch,
    })).rejects.toThrow(/SHA-256/);
  });

  it('若封裝內夾帶 local-only 則在解壓前拒絕', async () => {
    const root = await makeTempDir();
    const releaseId = 'taipei-leak';
    const srcDir = path.join(root, 'src');
    await mkdir(path.join(srcDir, 'local-only'), { recursive: true });
    await writeFile(path.join(srcDir, 'manifest.json'), JSON.stringify(validPublicManifest(releaseId)));
    await writeFile(path.join(srcDir, 'local-only', 'secret.json'), '{}');

    const bundlePath = path.join(root, 'leak.tar.gz');
    const { bytes, sha256, buffer } = await createTarGz(srcDir, bundlePath);

    const releaseConfigPath = path.join(root, 'release.json');
    await writeFile(releaseConfigPath, JSON.stringify({
      releaseId,
      publicBundle: {
        url: 'https://example.test/leak.tar.gz',
        sha256,
        bytes,
      },
    }));

    const mockFetch: typeof fetch = async () => new Response(new Uint8Array(buffer), { status: 200 });
    await expect(syncPublicReleaseAssets({
      releaseConfigPath,
      outputRootDir: path.join(root, 'dist'),
      cacheDir: path.join(root, 'cache'),
      fetchImpl: mockFetch,
    })).rejects.toThrow(/local-only/);
  });
});

import { createHash } from 'node:crypto';
import { mkdir, mkdtemp, readFile, rm, writeFile } from 'node:fs/promises';
import os from 'node:os';
import path from 'node:path';
import { afterEach, beforeEach, describe, expect, it } from 'vitest';
import {
  assembleReleaseAssets,
  splitFileIntoShards,
  verifyShardedAsset,
} from '../scripts/assemble-release-assets';
import {
  STATIC_ASSET_MAX_BYTES,
  STATIC_ASSET_MAX_FILES,
  checkStaticAssetsDirectory,
  validateAssetEntries,
} from '../scripts/check-assets';
import { validateShardManifest } from '../worker/shard-manifest';

function sha256(buf: Uint8Array): string {
  return createHash('sha256').update(buf).digest('hex');
}

function validManifest(releaseId: string) {
  return {
    schemaVersion: 1,
    releaseId,
    layers: [
      {
        id: 'basemap',
        dataUrl: `/data/${releaseId}/taipei.pmtiles`,
        status: 'available',
        reason: null,
        usageNotice: '僅供環境概覽，勿作為買賣或建築決策依據。',
        coverage: { area: '臺北市', includedCategories: ['道路'], excludedCategories: ['門牌'], notes: null },
        importedAt: '2026-12-07T12:00:00+08:00',
        serviceType: 'pmtiles',
        sources: [
          {
            sourceName: 'OpenStreetMap / Protomaps',
            sourceUrl: 'https://www.openstreetmap.org/copyright',
            licenseId: 'ODbL-1.0',
            licenseUrl: 'https://opendatacommons.org/licenses/odbl/1-0/',
            sourceUpdatedAt: '2026-12-06',
            sourceVersion: '20261206',
          },
        ],
      },
    ],
  };
}

describe('靜態資產組裝與分片清單（3.1）', () => {
  let tmpRoot: string;

  beforeEach(async () => {
    tmpRoot = await mkdtemp(path.join(os.tmpdir(), 'thc-release-assets-'));
  });

  afterEach(async () => {
    await rm(tmpRoot, { recursive: true, force: true });
  });

  it('將合成底圖接近等分為兩片，清單欄位完整且重組雜湊等於原檔', async () => {
    const sourceBytes = Buffer.alloc(1025);
    for (let i = 0; i < sourceBytes.length; i += 1) sourceBytes[i] = (i * 31) & 0xff;
    const sourcePath = path.join(tmpRoot, 'taipei-source.pmtiles');
    await writeFile(sourcePath, sourceBytes);

    const outDir = path.join(tmpRoot, 'dist');
    const result = await splitFileIntoShards({
      sourcePath,
      outputRootDir: outDir,
      releaseId: 'taipei-20261207',
      logicalFilename: 'taipei.pmtiles',
      shardCount: 2,
    });

    expect(result.manifest.logicalFilename).toBe('taipei.pmtiles');
    expect(result.manifest.totalLength).toBe(1025);
    expect(result.manifest.sha256).toBe(sha256(sourceBytes));
    expect(result.manifest.shards).toHaveLength(2);
    expect(result.manifest.shards[0]).toMatchObject({ order: 0, offset: 0, length: 513 });
    expect(result.manifest.shards[1]).toMatchObject({ order: 1, offset: 513, length: 512 });

    const verified = await verifyShardedAsset(result.manifestPath);
    expect(verified.ok).toBe(true);
    expect(verified.totalBytes).toBe(1025);
    expect(verified.reassembledSha256).toBe(sha256(sourceBytes));

    // 手動串接兩片驗證位元組完全一致
    const part0 = await readFile(result.shardPaths[0]);
    const part1 = await readFile(result.shardPaths[1]);
    expect(Buffer.concat([part0, part1]).equals(sourceBytes)).toBe(true);
  });

  it('單檔大小邊界：剛好 26,214,400 bytes 被拒、26,214,399 bytes 通過', () => {
    const exactLimit = validateAssetEntries([{ relativePath: 'data/r1/a.shard', size: STATIC_ASSET_MAX_BYTES }]);
    expect(exactLimit.ok).toBe(false);
    expect(exactLimit.violations[0].code).toBe('asset-size-exceeded');

    const oneLess = validateAssetEntries([{ relativePath: 'data/r1/a.shard', size: STATIC_ASSET_MAX_BYTES - 1 }]);
    expect(oneLess.ok).toBe(true);
    expect(oneLess.violations).toEqual([]);
  });

  it('資產總檔數邊界：20,001 檔被拒、20,000 檔通過', () => {
    const atLimit = Array.from({ length: STATIC_ASSET_MAX_FILES }, (_, i) => ({
      relativePath: `assets/f-${i}.txt`,
      size: 1,
    }));
    expect(validateAssetEntries(atLimit).ok).toBe(true);

    const overLimit = [...atLimit, { relativePath: 'assets/f-overflow.txt', size: 1 }];
    const overResult = validateAssetEntries(overLimit);
    expect(overResult.ok).toBe(false);
    expect(overResult.violations.some((v) => v.code === 'asset-count-exceeded')).toBe(true);
  });

  it('任一片遭竄改導致雜湊不符時，分片驗證與資產目錄檢查皆拒收', async () => {
    const sourcePath = path.join(tmpRoot, 'taipei-source.pmtiles');
    await writeFile(sourcePath, Buffer.from('PMTiles-synthetic-payload-0123456789'));

    const outDir = path.join(tmpRoot, 'dist');
    const result = await splitFileIntoShards({
      sourcePath,
      outputRootDir: outDir,
      releaseId: 'taipei-001',
    });

    // 竄改第二片的第一個位元組
    const shard1 = Buffer.from(await readFile(result.shardPaths[1]));
    shard1[0] ^= 0xff;
    await writeFile(result.shardPaths[1], shard1);

    const verified = await verifyShardedAsset(result.manifestPath);
    expect(verified.ok).toBe(false);
    expect(verified.errors.some((e) => e.includes('SHA-256'))).toBe(true);

    const dirCheck = await checkStaticAssetsDirectory(outDir);
    expect(dirCheck.ok).toBe(false);
    expect(dirCheck.violations.some((v) => v.code === 'shard-verification-failed')).toBe(true);
  });

  it('分片清單驗證拒絕缺口、重疊、順序錯亂、總長不符與超限分片', () => {
    const hash = 'a'.repeat(64);
    const valid = {
      schemaVersion: 1,
      releaseId: 'taipei-001',
      logicalFilename: 'taipei.pmtiles',
      totalLength: 100,
      sha256: hash,
      shards: [
        { filename: 'taipei.part00.shard', order: 0, offset: 0, length: 50, sha256: hash },
        { filename: 'taipei.part01.shard', order: 1, offset: 50, length: 50, sha256: hash },
      ],
    };
    expect(validateShardManifest(valid)).not.toBeNull();

    // 缺口
    expect(validateShardManifest({
      ...valid,
      totalLength: 101,
      shards: [
        valid.shards[0],
        { ...valid.shards[1], offset: 51 },
      ],
    })).toBeNull();

    // 重疊
    expect(validateShardManifest({
      ...valid,
      totalLength: 99,
      shards: [
        valid.shards[0],
        { ...valid.shards[1], offset: 49 },
      ],
    })).toBeNull();

    // 順序錯亂
    expect(validateShardManifest({
      ...valid,
      shards: [
        { ...valid.shards[0], order: 1 },
        { ...valid.shards[1], order: 0 },
      ],
    })).toBeNull();

    // 單片剛好達 26,214,400 bytes
    expect(validateShardManifest({
      ...valid,
      totalLength: STATIC_ASSET_MAX_BYTES,
      shards: [{ filename: 'taipei.part00.shard', order: 0, offset: 0, length: STATIC_ASSET_MAX_BYTES, sha256: hash }],
    })).toBeNull();
  });

  it('assembleReleaseAssets 串接 2.3 公開資料閘門與分片組裝並驗證靜態資產上限', async () => {
    const releaseId = 'taipei-001';
    const stagingDir = path.join(tmpRoot, 'staging', 'publish');
    await mkdir(stagingDir, { recursive: true });
    await writeFile(path.join(stagingDir, 'manifest.json'), JSON.stringify(validManifest(releaseId)));

    const sourcePath = path.join(tmpRoot, 'synthetic.pmtiles');
    await writeFile(sourcePath, Buffer.from('0123456789abcdef'));

    const outDir = path.join(tmpRoot, 'assembled');
    const assembled = await assembleReleaseAssets({
      stagingPublishDir: stagingDir,
      outputRootDir: outDir,
      releaseId,
      basemapSourcePath: sourcePath,
    });
    expect(assembled.ok).toBe(true);
    expect(assembled.stage).toBe('complete');

    // 不合格成品（缺少授權）會在公開資料閘門階段被阻擋
    const badStaging = path.join(tmpRoot, 'bad-staging');
    await mkdir(badStaging, { recursive: true });
    const badManifest = validManifest(releaseId);
    badManifest.layers[0].sources = [];
    await writeFile(path.join(badStaging, 'manifest.json'), JSON.stringify(badManifest));

    const blocked = await assembleReleaseAssets({
      stagingPublishDir: badStaging,
      outputRootDir: path.join(tmpRoot, 'blocked-out'),
      releaseId,
      basemapSourcePath: sourcePath,
    });
    expect(blocked.ok).toBe(false);
    expect(blocked.stage).toBe('public-output-gate');
  });
});

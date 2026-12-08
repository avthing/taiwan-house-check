import { execFileSync } from 'node:child_process';
import { createHash } from 'node:crypto';
import { createReadStream } from 'node:fs';
import { access, copyFile, mkdir, readFile, rm, stat, writeFile } from 'node:fs/promises';
import path from 'node:path';
import { pathToFileURL } from 'node:url';
import { validateManifest } from '../worker/manifest.ts';
import { SHARD_MAX_BYTES, validateShardManifest } from '../worker/shard-manifest.ts';
import type { ShardEntry, ShardManifest } from '../worker/shard-manifest.ts';
import {
  DEFAULT_CURRENT_WINDOW,
  DEFAULT_PRIOR_WINDOW,
  NEWTAIPEI_DISTRICTS,
  generateSeasonalDistrictPriceFiles,
} from './aggregate-district-prices.ts';
import {
  NEWTAIPEI_ADDRESS_HEADER_NAMES,
  NEWTAIPEI_BBOX as NEWTAIPEI_ADDRESS_BBOX,
  NEWTAIPEI_DISTRICT_CODE_MAP,
  buildTaipeiAddressIndex,
} from './build-address-index.ts';
import { generateLivabilityScores } from './build-livability-scores.ts';
import { NEWTAIPEI_BBOX as NEWTAIPEI_POI_BBOX, generateTaipeiPoiLayers } from './build-poi-layers.ts';
import { NEWTAIPEI_DISTRICT_SLUG_MAP, generateLocalPricePoints } from './build-price-points.ts';
import { NEWTAIPEI_COUNTY_NAMES } from './read-taipei-districts.ts';
import { checkStaticAssetsDirectory } from './check-assets.ts';
import { TAIPEI_FLOOD_SCENARIOS, convertFloodKmlDirectory } from './convert-flood-kml.ts';
import { resolveCityPublicBundleMaxBytes, validatePublicOutputDirectory } from './public-output-gate.ts';

export type SplitFileOptions = {
  sourcePath: string;
  outputRootDir: string;
  releaseId: string;
  logicalFilename?: string;
  shardCount?: number;
};

export type SplitFileResult = {
  manifestPath: string;
  manifest: ShardManifest;
  shardPaths: string[];
};

export type ShardVerificationResult = {
  ok: boolean;
  reassembledSha256: string | null;
  expectedSha256: string | null;
  totalBytes: number;
  errors: string[];
};

export type AssembleReleaseOptions = {
  stagingPublishDir: string;
  outputRootDir: string;
  releaseId: string;
  basemapSourcePath?: string;
  basemapLogicalFilename?: string;
  shardCount?: number;
};

function sha256Buffer(buf: Uint8Array): string {
  return createHash('sha256').update(buf).digest('hex');
}

/** 計算指定檔案的 SHA-256 雜湊值。 */
export async function computeFileSha256(filePath: string): Promise<string> {
  const hash = createHash('sha256');
  await new Promise<void>((resolve, reject) => {
    const stream = createReadStream(filePath);
    stream.on('data', (chunk) => hash.update(chunk));
    stream.on('error', reject);
    stream.on('end', () => resolve());
  });
  return hash.digest('hex');
}

/** 將單一 PMTiles 原檔按位元組接近等分為版本化分片，並輸出分片清單。 */
export async function splitFileIntoShards(options: SplitFileOptions): Promise<SplitFileResult> {
  const {
    sourcePath,
    outputRootDir,
    releaseId,
    logicalFilename = 'taipei.pmtiles',
    shardCount = 2,
  } = options;

  if (!Number.isInteger(shardCount) || shardCount < 1) {
    throw new Error('分片數量必須為正整數。');
  }

  const raw = await readFile(sourcePath);
  const totalLength = raw.byteLength;
  if (totalLength === 0) {
    throw new Error('不可對空檔案進行分片。');
  }

  const baseName = logicalFilename.replace(/\.pmtiles$/i, '');
  const releaseDataDir = path.join(outputRootDir, 'data', releaseId);
  await mkdir(releaseDataDir, { recursive: true });

  const shards: ShardEntry[] = [];
  const shardPaths: string[] = [];
  let offset = 0;

  for (let order = 0; order < shardCount; order += 1) {
    const remainingBytes = totalLength - offset;
    const remainingShards = shardCount - order;
    const length = Math.ceil(remainingBytes / remainingShards);

    if (length <= 0) {
      throw new Error('檔案過小，無法切成指定數量的非空分片。');
    }
    if (length >= SHARD_MAX_BYTES) {
      throw new Error(`分片 ${order} 大小 ${length} bytes 未嚴格小於上限 ${SHARD_MAX_BYTES} bytes。`);
    }

    const slice = raw.subarray(offset, offset + length);
    const filename = `${baseName}.${releaseId}.part${String(order).padStart(2, '0')}.shard`;
    const shardPath = path.join(releaseDataDir, filename);
    await writeFile(shardPath, slice);

    shards.push({
      filename,
      order,
      offset,
      length,
      sha256: sha256Buffer(slice),
    });
    shardPaths.push(shardPath);
    offset += length;
  }

  const manifest: ShardManifest = {
    schemaVersion: 1,
    releaseId,
    logicalFilename,
    totalLength,
    sha256: sha256Buffer(raw),
    shards,
  };

  if (!validateShardManifest(manifest, releaseId, logicalFilename)) {
    throw new Error('產生的分片清單未通過結構驗證。');
  }

  const manifestPath = path.join(releaseDataDir, `${logicalFilename}.shards.json`);
  await writeFile(manifestPath, `${JSON.stringify(manifest, null, 2)}\n`, 'utf8');

  return { manifestPath, manifest, shardPaths };
}

/** 驗證分片清單與實體分片：大小上限、單片雜湊、連續性與重組後整檔雜湊。 */
export async function verifyShardedAsset(shardManifestPath: string): Promise<ShardVerificationResult> {
  const errors: string[] = [];
  let rawJson: unknown;
  try {
    rawJson = JSON.parse(await readFile(shardManifestPath, 'utf8')) as unknown;
  } catch {
    return {
      ok: false,
      reassembledSha256: null,
      expectedSha256: null,
      totalBytes: 0,
      errors: ['無法讀取或解析分片清單 JSON。'],
    };
  }

  const manifest = validateShardManifest(rawJson);
  if (!manifest) {
    return {
      ok: false,
      reassembledSha256: null,
      expectedSha256: null,
      totalBytes: 0,
      errors: ['分片清單欄位、順序、連續性、大小上限或總長驗證失敗。'],
    };
  }

  const dir = path.dirname(shardManifestPath);
  const wholeHash = createHash('sha256');
  let totalBytes = 0;

  for (const shard of manifest.shards) {
    const shardPath = path.join(dir, shard.filename);
    let fileStat;
    try {
      fileStat = await stat(shardPath);
    } catch {
      errors.push(`找不到分片檔案：${shard.filename}`);
      continue;
    }

    if (fileStat.size >= SHARD_MAX_BYTES) {
      errors.push(`分片 ${shard.filename} 大小 ${fileStat.size} bytes 未嚴格小於 ${SHARD_MAX_BYTES} bytes。`);
    }
    if (fileStat.size !== shard.length) {
      errors.push(`分片 ${shard.filename} 實際大小 ${fileStat.size} 與清單宣告 ${shard.length} 不符。`);
    }

    const bytes = await readFile(shardPath);
    const actualShardSha = sha256Buffer(bytes);
    if (actualShardSha !== shard.sha256) {
      errors.push(`分片 ${shard.filename} SHA-256 雜湊不符。`);
    }
    wholeHash.update(bytes);
    totalBytes += bytes.byteLength;
  }

  const reassembledSha256 = wholeHash.digest('hex');
  if (totalBytes !== manifest.totalLength) {
    errors.push(`重組總長度 ${totalBytes} 與清單宣告 ${manifest.totalLength} 不符。`);
  }
  if (reassembledSha256 !== manifest.sha256) {
    errors.push('重組後檔案 SHA-256 與原始檔案雜湊不符。');
  }

  return {
    ok: errors.length === 0,
    reassembledSha256,
    expectedSha256: manifest.sha256,
    totalBytes,
    errors,
  };
}

/** 執行完整發行資產組裝：先過 2.3 公開資料閘門、複製核可成品、分片底圖、再驗分片與靜態資產上限。 */
export async function assembleReleaseAssets(options: AssembleReleaseOptions) {
  const gateReport = await validatePublicOutputDirectory(options.stagingPublishDir);
  if (!gateReport.ok) {
    return {
      ok: false as const,
      stage: 'public-output-gate' as const,
      gateReport,
      errors: gateReport.violationCodes,
    };
  }

  const releaseDataDir = path.join(options.outputRootDir, 'data', options.releaseId);
  await mkdir(releaseDataDir, { recursive: true });

  for (const relPath of gateReport.approvedFiles) {
    const src = path.join(options.stagingPublishDir, relPath);
    const dest = path.join(releaseDataDir, relPath);
    await mkdir(path.dirname(dest), { recursive: true });
    await copyFile(src, dest);
  }

  let shardResult: SplitFileResult | null = null;
  let shardVerification: ShardVerificationResult | null = null;
  if (options.basemapSourcePath) {
    shardResult = await splitFileIntoShards({
      sourcePath: options.basemapSourcePath,
      outputRootDir: options.outputRootDir,
      releaseId: options.releaseId,
      logicalFilename: options.basemapLogicalFilename ?? 'taipei.pmtiles',
      shardCount: options.shardCount ?? 2,
    });
    shardVerification = await verifyShardedAsset(shardResult.manifestPath);
    if (!shardVerification.ok) {
      return {
        ok: false as const,
        stage: 'shard-verification' as const,
        gateReport,
        shardResult,
        shardVerification,
        errors: shardVerification.errors,
      };
    }
  }

  const assetLimits = await checkStaticAssetsDirectory(options.outputRootDir);
  if (!assetLimits.ok) {
    return {
      ok: false as const,
      stage: 'asset-limits' as const,
      gateReport,
      shardResult,
      shardVerification,
      assetLimits,
      errors: assetLimits.violations.map((v) => v.code),
    };
  }

  return {
    ok: true as const,
    stage: 'complete' as const,
    gateReport,
    shardResult,
    shardVerification,
    assetLimits,
    errors: [] as string[],
  };
}

async function pathExists(p: string): Promise<boolean> {
  try {
    await access(p);
    return true;
  } catch {
    return false;
  }
}

async function resolveFirstExistingPath(candidates: readonly string[]): Promise<string | null> {
  for (const candidate of candidates) {
    const resolved = path.resolve(candidate);
    if (await pathExists(resolved)) return resolved;
  }
  return null;
}

/** 新北市 release 組裝（multi-city-rollout 第一期）：與臺北同一套參數化管線，支援本機與公開封裝模式。 */
async function assembleNewTaipei(outputRootDir: string, isPublicMode: boolean) {
  const releaseId = 'newtaipei-20261206';
  const releaseDataDir = path.join(outputRootDir, 'data', releaseId);
  const logicalFilename = 'newtaipei.pmtiles';
  const basemapSourcePath = (await resolveFirstExistingPath([
    'data/cache/multi-city-rollout/newtaipei-20261206-z15.pmtiles',
    'data-incoming/ntpc/newtaipei-20261206-z15.pmtiles',
    'data/raw/ntpc/newtaipei-20261206-z15.pmtiles',
  ])) ?? path.resolve('data/cache/multi-city-rollout/newtaipei-20261206-z15.pmtiles');
  const townShpPath = path.resolve('data/raw/boundaries/7441/extracted/TOWN_MOI_1140318.shp');
  const townDbfPath = path.resolve('data/raw/boundaries/7441/extracted/TOWN_MOI_1140318.dbf');

  // 實價登錄 f_lvr_land_a.csv：支援 data-incoming/18703/<season>/extracted/ 與 data/raw/price/moi/<season>/
  const incomingMoiDir = path.resolve('data-incoming/18703');
  const defaultMoiDir = path.resolve('data/raw/price/moi');
  const hasIncomingMoi = (await Promise.all(
    DEFAULT_CURRENT_WINDOW.seasons.map((s) => pathExists(path.join(incomingMoiDir, s, 'extracted', 'f_lvr_land_a.csv'))),
  )).every(Boolean);
  const hasDefaultMoi = (await Promise.all(
    DEFAULT_CURRENT_WINDOW.seasons.map((s) => pathExists(path.join(defaultMoiDir, s, 'f_lvr_land_a.csv'))),
  )).every(Boolean);
  const moiBaseDir = hasIncomingMoi ? incomingMoiDir : defaultMoiDir;
  const moiSeasonSubdir = hasIncomingMoi ? 'extracted' : undefined;
  const hasCurrentSeasons = hasIncomingMoi || hasDefaultMoi;

  const addressCsvPath = (await resolveFirstExistingPath([
    'data-incoming/ntpc/address/ntpc-address-full.csv',
    'data/raw/ntpc/address/ntpc-address-full.csv',
    'data/raw/address/ntpc/ntpc-address-full.csv',
  ])) ?? path.resolve('data-incoming/ntpc/address/ntpc-address-full.csv');
  const ntpcLookupOptions = {
    districtCodeMap: NEWTAIPEI_DISTRICT_CODE_MAP,
    bbox: NEWTAIPEI_ADDRESS_BBOX,
    cityName: '新北市',
    headerNames: NEWTAIPEI_ADDRESS_HEADER_NAMES,
  };

  if (isPublicMode) {
    await rm(releaseDataDir, { recursive: true, force: true });
  }

  // 底圖分片（56MB → 4 片，單片 < 26,214,400 bytes）
  const split = await splitFileIntoShards({
    sourcePath: basemapSourcePath,
    outputRootDir,
    releaseId,
    logicalFilename,
    shardCount: 4,
  });

  // 1. 行政區界與區均價（18703 的 f_lvr_land_a.csv，近 4 季 vs 去年同期，算法與臺北相同）
  const hasBoundaries = (await pathExists(townShpPath)) && (await pathExists(townDbfPath));
  const priceSummary = hasCurrentSeasons && hasBoundaries
    ? await generateSeasonalDistrictPriceFiles({
      moiBaseDir,
      shpPath: townShpPath,
      dbfPath: townDbfPath,
      boundariesOutputPath: path.join(releaseDataDir, 'newtaipei-districts.geojson'),
      priceOutputPath: path.join(releaseDataDir, 'district-price.geojson'),
      csvFilename: 'f_lvr_land_a.csv',
      seasonSubdir: moiSeasonSubdir,
      districts: NEWTAIPEI_DISTRICTS,
      countyNames: NEWTAIPEI_COUNTY_NAMES,
    })
    : null;

  // 2. 新北門牌離線搜尋索引（1,995,591 筆，EPSG:3826，含逐樓層列，比照臺北去重到號）
  const hasAddressRaw = await pathExists(addressCsvPath);
  const addressStats = hasAddressRaw
    ? await buildTaipeiAddressIndex(addressCsvPath, path.join(releaseDataDir, 'search'), '20261208', {
      districtCodeMap: NEWTAIPEI_DISTRICT_CODE_MAP,
      bbox: NEWTAIPEI_ADDRESS_BBOX,
      sourceLabel: '新北市政府民政局 新北市門牌位置資料（data.ntpc.gov.tw）',
      headerNames: NEWTAIPEI_ADDRESS_HEADER_NAMES,
      spotCheck: { district: '板橋區', normRoad: '中山路1段', suffix: '161號', cityName: '新北市' },
    })
    : null;

  // 3. 逐棟成交點位與逐棟評分（與臺北一致輸出至 price-points/，嚴格排除交易編號與備註原文）
  const ntpcPricePointsDir = path.join(releaseDataDir, 'price-points');
  await rm(path.join(releaseDataDir, 'local-only'), { recursive: true, force: true });
  const pricePointsSummary = hasCurrentSeasons && hasAddressRaw
    ? await generateLocalPricePoints({
      moiBaseDir,
      addressCsvPath,
      outputDir: ntpcPricePointsDir,
      releaseId,
      urlSubdir: 'price-points',
      csvFilename: 'f_lvr_land_a.csv',
      seasonSubdir: moiSeasonSubdir,
      lookupOptions: ntpcLookupOptions,
      districts: NEWTAIPEI_DISTRICTS,
      slugMap: NEWTAIPEI_DISTRICT_SLUG_MAP,
      cityName: '新北市',
    })
    : null;

  // 4. POI 圖層（捷運出口／YouBike／加油站用已下載官方資料；公園以門牌地理編碼；公車／醫療／商店／嫌惡自新北底圖 OSM 抽取）
  const poiStagingDir = path.resolve('data/cache/multi-city-rollout/ntpc-poi-raw');
  await mkdir(poiStagingDir, { recursive: true });
  const poiStagingCandidates: Array<[string[], string]> = [
    [['data-incoming/ntpc/mrt-exits/mrt-exits-128428.csv', 'data/raw/poi/2026-12-07/mrt-exits-128428.csv'], 'mrt-exits-128428.csv'],
    [['data-incoming/ntpc/youbike/youbike-ntpc.json', 'data/raw/ntpc/youbike/youbike-ntpc.json', 'data/raw/poi/ntpc/youbike-ntpc.json'], 'youbike-ntpc.json'],
    [['data-incoming/ntpc/parks/ntpc-parks.json', 'data/raw/ntpc/parks/ntpc-parks.json', 'data/raw/poi/ntpc/ntpc-parks.json'], 'ntpc-parks.json'],
    [['data-incoming/ntpc/gas/cpc-gas-6065.xml', 'data/raw/poi/2026-12-07/cpc-gas-6065.xml'], 'cpc-gas-6065.xml'],
    [['data-incoming/ntpc/gas/cpc-lpg-16834.json', 'data/raw/poi/2026-12-07/cpc-lpg-16834.json'], 'cpc-lpg-16834.json'],
  ];
  for (const [candidates, dest] of poiStagingCandidates) {
    const resolved = await resolveFirstExistingPath(candidates);
    if (!resolved) {
      throw new Error(`找不到新北市 POI 原始檔 ${dest}（已搜尋：${candidates.join(', ')}）。`);
    }
    await copyFile(resolved, path.join(poiStagingDir, dest));
  }
  const poiResult = hasBoundaries && hasAddressRaw
    ? await generateTaipeiPoiLayers({
      poiRawDir: poiStagingDir,
      pmtilesPath: basemapSourcePath,
      townShpPath,
      townDbfPath,
      addressCsvPath,
      outputDir: path.join(releaseDataDir, 'poi'),
      countyNames: NEWTAIPEI_COUNTY_NAMES,
      bbox: NEWTAIPEI_POI_BBOX,
      cityName: '新北市',
      districts: NEWTAIPEI_DISTRICTS,
      youbikeFormat: 'ntpc',
      youbikeSource: '新北市政府交通局（YouBike 2.0 官方站點資料，data.ntpc.gov.tw）',
      parksFormat: 'ntpc-geocode',
      parksSource: '新北市政府（新北市公園基本資料，data.ntpc.gov.tw；以門牌資料地理編碼定位）',
      addressLookupOptions: ntpcLookupOptions,
      landmarks: false,
    })
    : null;
  const poiSummaryById = new Map((poiResult?.summaries ?? []).map((s) => [s.layerId, s]));

  // 5. 生活機能評分（沿用臺北定稿公式與門檻；新北淹水原始檔未取得，淹水扣分不計、標示未計分）
  const livabilitySummary = pricePointsSummary && poiResult && priceSummary
    ? await generateLivabilityScores({
      releaseDataDir,
      pricePointsDir: ntpcPricePointsDir,
      boundariesFilename: 'newtaipei-districts.geojson',
      includeFlood: false,
    })
    : null;

  const ogdlSource7441 = {
    sourceName: '內政部國土測繪中心 鄉鎮市區界線（資料集 7441）',
    sourceUrl: 'https://data.gov.tw/dataset/7441',
    licenseId: 'OGDL-Taiwan-1.0',
    licenseUrl: 'https://data.gov.tw/license',
    sourceUpdatedAt: '2025-03-18',
    sourceVersion: '1140318',
  };
  const moi18703Source = {
    sourceName: '內政部不動產交易實價查詢服務網（歷史季別批次開放下載，資料集 18703）',
    sourceUrl: 'https://data.gov.tw/dataset/18703',
    licenseId: 'OGDL-Taiwan-1.0',
    licenseUrl: 'https://data.gov.tw/license',
    sourceUpdatedAt: '2026-12-07',
    sourceVersion: `${DEFAULT_CURRENT_WINDOW.seasons.join(',')} / ${DEFAULT_PRIOR_WINDOW.seasons.join(',')}`,
  };
  const osmSource = {
    sourceName: 'OpenStreetMap contributors / Protomaps',
    sourceUrl: 'https://www.openstreetmap.org/copyright',
    licenseId: 'ODbL-1.0',
    licenseUrl: 'https://opendatacommons.org/licenses/odbl/1-0/',
    sourceUpdatedAt: '2026-12-06',
    sourceVersion: '20261206',
  };
  const ntpcAddressSource = {
    sourceName: '新北市政府民政局 新北市門牌位置資料（data.ntpc.gov.tw）',
    sourceUrl: 'https://data.ntpc.gov.tw/api/datasets/d7b568ab-3819-40c8-a6e7-a6b199443101/csv',
    licenseId: 'OGDL-Taiwan-1.0',
    licenseUrl: 'https://data.gov.tw/license',
    sourceUpdatedAt: '2026-12-08',
    sourceVersion: '20261208',
  };

  const layers = [
    {
      id: 'basemap',
      title: '新北市向量底圖',
      group: 'basemap',
      dataUrl: `/data/${releaseId}/${logicalFilename}`,
      status: 'available',
      reason: null,
      usageNotice: '僅供環境概覽與空間定位參考，實際資訊請以主管機關公開資料為準。',
      coverage: {
        area: '新北市（含外框鄰近圖磚，z0–z15）',
        includedCategories: ['道路', '水體', '公園綠地', '建物輪廓', '地名標籤'],
        excludedCategories: ['門牌', '私有權屬'],
        notes: '裁切自 Protomaps 20261206.pmtiles（bbox 121.25,24.64,122.04,25.33）。',
      },
      importedAt: '2026-12-08T00:00:00+08:00',
      serviceType: 'pmtiles',
      sources: [
        {
          sourceName: 'OpenStreetMap / Protomaps Basemaps',
          sourceUrl: 'https://www.openstreetmap.org/copyright',
          licenseId: 'ODbL-1.0',
          licenseUrl: 'https://opendatacommons.org/licenses/odbl/1-0/',
          sourceUpdatedAt: '2026-12-06T04:00:00Z',
          sourceVersion: '20261206',
        },
        {
          sourceName: 'ESA WorldCover 2020 / Daylight Landcover',
          sourceUrl: 'https://esa-worldcover.org/en/data-access',
          licenseId: 'CC-BY-4.0',
          licenseUrl: 'https://creativecommons.org/licenses/by/4.0/',
          sourceUpdatedAt: '2020-01-01',
          sourceVersion: '2020',
        },
      ],
    },
    {
      id: 'district-boundary',
      title: '行政區界',
      group: 'boundary',
      dataUrl: priceSummary ? `/data/${releaseId}/newtaipei-districts.geojson` : null,
      status: priceSummary ? 'available' : 'unavailable',
      reason: priceSummary ? null : { code: 'missing-boundary-raw', message: '本機尚未取得新北市行政區界檔案。' },
      usageNotice: '新北市 29 行政區界線僅供空間區分與概覽參考，實際行政轄區界線以主管機關公告為準。',
      coverage: {
        area: '新北市 29 行政區',
        includedCategories: ['行政區界線', '區內部標籤點'],
        excludedCategories: ['村里鄰界線'],
        notes: '擷取自內政部國土測繪中心鄉鎮市區界線（1140318）。',
      },
      importedAt: priceSummary ? '2026-12-08T00:00:00+08:00' : null,
      serviceType: priceSummary ? 'static' : 'none',
      sources: [ogdlSource7441],
    },
    {
      id: 'flood-potential',
      title: '新北市淹水潛勢圖（預計加入）',
      group: 'flood',
      dataUrl: null,
      status: 'unavailable',
      reason: {
        code: 'ntpc-flood-shp-not-downloaded',
        message: '水利署淹水潛勢 SHP 原始檔因防災資訊網機器人防護尚未取得，待檔案到位後再接，暫不提供此圖層。',
      },
      usageNotice: '本資料依水災潛勢資料公開辦法僅供防救災，不可作土地使用管制判定。水利署第三代淹水潛勢以累積雨量情境（6／12／24 小時）與 0.3 m 起深度級距呈現，與臺北市時雨量情境不同，兩者不可混用。',
      coverage: {
        area: '新北市全區（水利署第三代淹水潛勢，待原始檔到位）',
        includedCategories: ['定量降雨情境：6 小時 50–500 mm、12 小時 100–550 mm、24 小時 150–600 mm（常用發行情境 24 小時 350／450／600 mm）', '淹水深度級距：0.3 m 起'],
        excludedCategories: ['0.3 m 以下淹水範圍'],
        notes: '預計圖例：依深度級距分級著色（0.3–0.5／0.5–1.0／1.0–2.0／2.0–3.0／3.0 m 以上），情境切換方式比照臺北市版；實際級距以 SHP 屬性欄位確認後為準。來源：經濟部水利署淹水潛勢圖資（資料集 25766），縣市別 SHP 由水利署防災資訊網提供。',
      },
      importedAt: null,
      serviceType: 'none',
      sources: [
        {
          sourceName: '經濟部水利署 淹水潛勢圖資（資料集 25766）',
          sourceUrl: 'https://data.gov.tw/dataset/25766',
          licenseId: 'OGDL-Taiwan-1.0',
          licenseUrl: 'https://data.gov.tw/license',
          sourceUpdatedAt: null,
          sourceVersion: '第三代',
        },
      ],
    },
    {
      id: 'active-fault',
      title: '1/25,000 臺灣活動斷層分布圖',
      group: 'geology',
      dataUrl: '/api/wms/gsmma?LAYERS=WMS/25K_Geomap_fault_2021',
      status: 'available',
      reason: null,
      usageNotice: '本圖資為 1/25,000 比例尺活動斷層分布圖，僅供空間定位與環境參考，圖線位置不可推論安全距離或作為工程設計依據。',
      coverage: {
        area: '全臺（新北市涵蓋山腳斷層等）',
        includedCategories: ['活動斷層線與名稱'],
        excludedCategories: ['精細地籍套繪與工程安全距離'],
        notes: '由經濟部地調所公開 WMS 1.3.0 即時疊圖（圖層代碼 WMS/25K_Geomap_fault_2021），服務範圍 117–123°E、21–27°N 涵蓋新北市，已實測新北範圍有圖面。',
      },
      importedAt: '2026-12-08T00:00:00+08:00',
      serviceType: 'wms',
      sources: [
        {
          sourceName: '經濟部地質調查及礦業管理中心（資料集 5976 / WMS）',
          sourceUrl: 'https://data.gov.tw/dataset/5976',
          licenseId: 'OGDL-Taiwan-1.0',
          licenseUrl: 'https://data.gov.tw/license',
          sourceUpdatedAt: '2021-01-01',
          sourceVersion: '2021',
        },
      ],
    },
    {
      id: 'fault-sensitive-zone',
      title: '活動斷層地質敏感區',
      group: 'geology',
      dataUrl: '/api/wms/gsmma?LAYERS=WMS/Sensitive_area_fault',
      status: 'degraded',
      reason: { code: 'ntpc-not-designated', message: '官方已公告活動斷層地質敏感區目前未含山腳斷層，新北市範圍圖面可能呈透明無圖斑（實測新北範圍覆蓋率 0%）。' },
      usageNotice: '依法公告之活動斷層地質敏感區僅供參考，實際法定範圍與基地調查規定請以經濟部公告為準。',
      coverage: {
        area: '全臺已公告活動斷層地質敏感區（目前未含山腳斷層）',
        includedCategories: ['已公告活動斷層地質敏感區'],
        excludedCategories: ['尚未劃設公告之斷層敏感區'],
        notes: '由經濟部地調所公開 WMS 1.3.0 即時疊圖（圖層代碼 WMS/Sensitive_area_fault）。',
      },
      importedAt: '2026-12-08T00:00:00+08:00',
      serviceType: 'wms',
      sources: [
        {
          sourceName: '經濟部地質調查及礦業管理中心（WMS）',
          sourceUrl: 'https://geomap.gsmma.gov.tw/mapguide/mapagent/mapagent.fcgi?SERVICE=WMS&VERSION=1.3.0&REQUEST=GetCapabilities',
          licenseId: 'OGDL-Taiwan-1.0',
          licenseUrl: 'https://data.gov.tw/license',
          sourceUpdatedAt: null,
          sourceVersion: 'WMS 1.3.0',
        },
      ],
    },
    {
      id: 'soil-liquefaction',
      title: '初級土壤液化潛勢',
      group: 'geology',
      dataUrl: '/api/wms/gsmma?LAYERS=WMS/Geomap_Envi_Soil_liquefatcion_2021',
      status: 'available',
      reason: null,
      usageNotice: '本資料為 1/25,000 初級土壤液化潛勢評估，僅供區域防救災與環境概覽參考，不可用於個案設計。',
      coverage: {
        area: '新北市（初級土壤液化潛勢涵蓋範圍，實測覆蓋率約 77.4%）',
        includedCategories: ['高潛勢（紅）', '中潛勢（黃）', '低潛勢（綠）'],
        excludedCategories: ['基地鑽探與中級精細評估', '未公告潛勢之山區與丘陵地'],
        notes: '由經濟部地調所公開 WMS 1.3.0 即時疊圖（圖層代碼 WMS/Geomap_Envi_Soil_liquefatcion_2021）。',
      },
      importedAt: '2026-12-08T00:00:00+08:00',
      serviceType: 'wms',
      sources: [
        {
          sourceName: '經濟部地質調查及礦業管理中心（資料集 28708 / WMS）',
          sourceUrl: 'https://data.gov.tw/dataset/28708',
          licenseId: 'OGDL-Taiwan-1.0',
          licenseUrl: 'https://data.gov.tw/license',
          sourceUpdatedAt: '2021-01-01',
          sourceVersion: '2021',
        },
      ],
    },
    {
      id: 'district-price',
      title: '新北市各行政區住宅均價',
      group: 'price',
      dataUrl: priceSummary ? `/data/${releaseId}/district-price.geojson` : null,
      status: priceSummary ? 'available' : 'unavailable',
      reason: priceSummary ? null : { code: 'missing-price-raw', message: '本機尚未取得實價登錄原始 CSV 或行政區界檔案。' },
      usageNotice: '資料來源為內政部實價登錄、彙總為區級、僅供參考；以近 4 個完整季合併計算，已排除非住宅、純車位、純土地、窗口外舊交易、缺值與異常單價，不代表個別物件行情。',
      coverage: {
        area: '新北市 29 行政區',
        includedCategories: ['住宅用成屋買賣（近 4 季合併均價與去年同 4 季變動 %）'],
        excludedCategories: ['純車位', '純土地', '商辦／商業／工業用途', '交易日落於窗口外之紀錄', '單價缺失或異常值（<15萬或>400萬／坪）', '門牌與列級交易資料'],
        notes: priceSummary
          ? `近 4 季（${priceSummary.currentStats.period}）有效住宅 ${priceSummary.currentStats.acceptedRows} 筆；去年同 4 季（${priceSummary.priorStats?.period ?? '無'}）有效住宅 ${priceSummary.priorStats?.acceptedRows ?? 0} 筆。`
          : null,
      },
      importedAt: priceSummary ? '2026-12-08T00:00:00+08:00' : null,
      serviceType: priceSummary ? 'static' : 'none',
      sources: [moi18703Source, ogdlSource7441],
    },
    {
      id: 'district-score',
      title: '行政區環境參考分數',
      dataUrl: livabilitySummary ? `/data/${releaseId}/district-score.geojson` : null,
      status: livabilitySummary ? 'available' : 'unavailable',
      reason: livabilitySummary ? null : { code: 'missing-score-inputs', message: '本機尚未齊備逐棟成交與 POI 資料，無法計算行政區環境參考分數。' },
      usageNotice: '各行政區逐棟環境參考分數之平均，僅供環境概覽參考；分數依公開公式計算（交通、生活機能、醫療、公園加權，嫌惡設施扣分），不是房價預測，也不是適居與否的結論。新北市淹水潛勢原始檔尚未取得，淹水扣分未計入。',
      coverage: {
        area: '新北市 29 行政區',
        includedCategories: ['行政區逐棟參考分數平均（交通／生活機能／醫療／公園／嫌惡設施扣分）'],
        excludedCategories: ['淹水扣分（原始檔未取得，未計分）', '土壤液化逐棟判定（WMS 圖磚資料未納入逐棟計分）'],
        notes: livabilitySummary
          ? `以近 4 季 ${livabilitySummary.buildingCount.toLocaleString('zh-TW')} 棟逐棟建物評分平均；公式與門檻沿用臺北市定稿版，見 docs/spectra/changes/livability-categories-score/design.md。`
          : null,
      },
      importedAt: livabilitySummary ? '2026-12-08T00:00:00+08:00' : null,
      serviceType: livabilitySummary ? 'static' : 'none',
      sources: [moi18703Source, osmSource],
    },
    {
      id: 'price-points',
      title: '逐棟成交',
      group: 'price',
      dataUrl: pricePointsSummary ? `/data/${releaseId}/price-points/index.json` : null,
      status: pricePointsSummary ? 'available' : 'unavailable',
      reason: pricePointsSummary ? null : { code: 'missing-price-points-raw', message: '尚未具備近 4 季實價登錄或門牌座標資料。' },
      usageNotice: '僅顯示近 4 季住宅成屋逐棟成交彙總與環境參考分數（已去除交易編號與備註原文），預售屋因門牌不精確未納入，僅供行情與環境參考。',
      coverage: {
        area: '新北市 29 行政區（zoom ≥ 13 顯示叢集、≥ 14.5 顯示圖示、≥ 16 顯示標籤）',
        includedCategories: ['近 4 季住宅成屋逐棟成交紀錄（依門牌正規化到號合併）', '逐棟環境參考分數與各面向細項'],
        excludedCategories: ['預售屋（區段門牌）', '非住宅／純車位／純土地', '異常單價（<15萬或>400萬／坪）', '交易編號／移轉編號／備註原文'],
        notes: pricePointsSummary
          ? `近 4 季（${pricePointsSummary.stats.period}）命中 ${pricePointsSummary.stats.matchedRows} 筆（命中率 ${pricePointsSummary.stats.overallHitRateOverParseablePct}%），共 ${pricePointsSummary.stats.totalBuildings} 棟、單棟最多 ${pricePointsSummary.stats.maxTransactionsPerBuilding} 筆。`
          : null,
      },
      importedAt: pricePointsSummary ? '2026-12-08T00:00:00+08:00' : null,
      serviceType: pricePointsSummary ? 'static' : 'none',
      sources: [moi18703Source, ntpcAddressSource],
    },
    {
      id: 'poi-mrt-exits',
      title: '捷運車站出入口',
      group: 'transit',
      dataUrl: poiSummaryById.has('poi-mrt-exits') ? `/data/${releaseId}/poi/mrt-exits.geojson` : null,
      status: poiSummaryById.has('poi-mrt-exits') ? 'available' : 'unavailable',
      reason: poiSummaryById.has('poi-mrt-exits') ? null : { code: 'missing-poi-raw', message: '本機尚未取得捷運出入口資料。' },
      usageNotice: '捷運出入口位置與無障礙標示僅供參考，實際動線以捷運現場公告為準。淡海／安坑輕軌出入口尚無官方開放資料集，未納入。',
      coverage: {
        area: '新北市範圍內之捷運出入口（含環狀線）',
        includedCategories: ['捷運無障礙出口', '捷運出口'],
        excludedCategories: ['臺北市端出入口', '淡海／安坑輕軌出入口（無官方開放資料）', '即時列車時刻'],
        notes: poiSummaryById.has('poi-mrt-exits') ? `收錄新北市內 ${poiSummaryById.get('poi-mrt-exits')!.taipeiCount} 處出入口。` : null,
      },
      importedAt: poiSummaryById.has('poi-mrt-exits') ? '2026-12-08T00:00:00+08:00' : null,
      serviceType: poiSummaryById.has('poi-mrt-exits') ? 'static' : 'none',
      sources: [{
        sourceName: '臺北大眾捷運股份有限公司（資料集 128428）',
        sourceUrl: 'https://data.gov.tw/dataset/128428',
        licenseId: 'OGDL-Taiwan-1.0',
        licenseUrl: 'https://data.gov.tw/license',
        sourceUpdatedAt: '2026-12-07',
        sourceVersion: '2026-12-07',
      }],
    },
    {
      id: 'poi-youbike',
      title: 'YouBike 2.0 站點',
      group: 'transit',
      dataUrl: poiSummaryById.has('poi-youbike') ? `/data/${releaseId}/poi/youbike.geojson` : null,
      status: poiSummaryById.has('poi-youbike') ? 'available' : 'unavailable',
      reason: poiSummaryById.has('poi-youbike') ? null : { code: 'missing-poi-raw', message: '本機尚未取得 YouBike 2.0 站點資料。' },
      usageNotice: '僅顯示靜態站點位置（不含即時可借還車輛數），設站異動以新北市交通局公告為準。',
      coverage: {
        area: '新北市全區 YouBike 2.0 站點',
        includedCategories: ['YouBike 2.0 靜態站點位置'],
        excludedCategories: ['即時可借車輛數', '空位數'],
        notes: poiSummaryById.has('poi-youbike') ? `收錄新北市內 ${poiSummaryById.get('poi-youbike')!.taipeiCount} 站。` : null,
      },
      importedAt: poiSummaryById.has('poi-youbike') ? '2026-12-08T00:00:00+08:00' : null,
      serviceType: poiSummaryById.has('poi-youbike') ? 'static' : 'none',
      sources: [{
        sourceName: '新北市政府交通局（YouBike 2.0 官方站點資料，data.ntpc.gov.tw）',
        sourceUrl: 'https://data.ntpc.gov.tw/api/datasets/010e5b15-3823-4b20-b401-b1cf000550c5/json',
        licenseId: 'OGDL-Taiwan-1.0',
        licenseUrl: 'https://data.gov.tw/license',
        sourceUpdatedAt: '2026-12-08',
        sourceVersion: '2026-12-08',
      }],
    },
    {
      id: 'poi-bus-stops',
      title: '新北市公車站牌',
      group: 'transit',
      dataUrl: poiSummaryById.has('poi-bus-stops') ? `/data/${releaseId}/poi/bus-stops.geojson` : null,
      status: poiSummaryById.has('poi-bus-stops') ? 'available' : 'unavailable',
      reason: poiSummaryById.has('poi-bus-stops') ? null : { code: 'missing-poi-raw', message: '本機尚未抽取公車站牌資料。' },
      usageNotice: '站牌位置僅供參考，實際站位與路線以大臺北公車系統為準。© OpenStreetMap contributors。覆蓋不完整，缺漏處不代表不存在。',
      coverage: {
        area: '新北市範圍內之 OSM 公車站牌',
        includedCategories: ['公車站牌位置'],
        excludedCategories: ['即時公車動態', '停靠路線明細'],
        notes: poiSummaryById.has('poi-bus-stops') ? `收錄新北市內去重後 ${poiSummaryById.get('poi-bus-stops')!.taipeiCount} 處站牌。` : null,
      },
      importedAt: poiSummaryById.has('poi-bus-stops') ? '2026-12-08T00:00:00+08:00' : null,
      serviceType: poiSummaryById.has('poi-bus-stops') ? 'static' : 'none',
      sources: [osmSource],
    },
    {
      id: 'poi-medical',
      title: '醫院與診所',
      group: 'living',
      dataUrl: poiSummaryById.has('poi-medical') ? `/data/${releaseId}/poi/medical.geojson` : null,
      status: poiSummaryById.has('poi-medical') ? 'available' : 'unavailable',
      reason: poiSummaryById.has('poi-medical') ? null : { code: 'missing-poi-raw', message: '本機尚未抽取醫療院所點位。' },
      usageNotice: '營業狀態與科別以主管機關公告為準。© OpenStreetMap contributors。覆蓋不完整，缺漏處不代表不存在。',
      coverage: {
        area: '新北市範圍內之醫院與診所',
        includedCategories: ['醫院', '診所'],
        excludedCategories: ['診療科別', '即時門診與急診狀態', '電話與住址'],
        notes: poiSummaryById.has('poi-medical') ? `收錄新北市內 ${poiSummaryById.get('poi-medical')!.taipeiCount} 處醫療院所。` : null,
      },
      importedAt: poiSummaryById.has('poi-medical') ? '2026-12-08T00:00:00+08:00' : null,
      serviceType: poiSummaryById.has('poi-medical') ? 'static' : 'none',
      sources: [osmSource],
    },
    {
      id: 'poi-stores',
      title: '超商、超市與市場',
      group: 'living',
      dataUrl: poiSummaryById.has('poi-stores') ? `/data/${releaseId}/poi/stores.geojson` : null,
      status: poiSummaryById.has('poi-stores') ? 'available' : 'unavailable',
      reason: poiSummaryById.has('poi-stores') ? null : { code: 'missing-poi-raw', message: '本機尚未抽取超商超市點位。' },
      usageNotice: '店家位置僅供日常生活採買參考。© OpenStreetMap contributors。覆蓋不完整，缺漏處不代表不存在。',
      coverage: {
        area: '新北市範圍內之便利商店、超市與傳統市場',
        includedCategories: ['便利商店', '超市', '傳統市場'],
        excludedCategories: ['營業時間', '電話與住址'],
        notes: poiSummaryById.has('poi-stores') ? `收錄新北市內 ${poiSummaryById.get('poi-stores')!.taipeiCount} 處採買據點。` : null,
      },
      importedAt: poiSummaryById.has('poi-stores') ? '2026-12-08T00:00:00+08:00' : null,
      serviceType: poiSummaryById.has('poi-stores') ? 'static' : 'none',
      sources: [osmSource],
    },
    {
      id: 'poi-parks',
      title: '新北市公園',
      group: 'living',
      dataUrl: poiSummaryById.has('poi-parks') ? `/data/${releaseId}/poi/parks.geojson` : null,
      status: poiSummaryById.has('poi-parks') ? 'available' : 'unavailable',
      reason: poiSummaryById.has('poi-parks') ? null : { code: 'missing-poi-raw', message: '本機尚未取得新北市公園資料。' },
      usageNotice: '公園點位僅供綠地親近性參考，實際開放範圍與設施請以新北市政府公告為準。新北公園原始資料僅有地址，點位以門牌資料地理編碼取得，路口型地址無法定位者未收錄。',
      coverage: {
        area: '新北市全區公園、綠地與廣場',
        includedCategories: ['公園'],
        excludedCategories: ['公園多邊形邊界', '管理聯絡電話', '無法以門牌定位之路口型地址'],
        notes: poiSummaryById.has('poi-parks') ? `原始 ${poiSummaryById.get('poi-parks')!.rawCount} 筆，地理編碼成功收錄 ${poiSummaryById.get('poi-parks')!.taipeiCount} 處。` : null,
      },
      importedAt: poiSummaryById.has('poi-parks') ? '2026-12-08T00:00:00+08:00' : null,
      serviceType: poiSummaryById.has('poi-parks') ? 'static' : 'none',
      sources: [{
        sourceName: '新北市政府（新北市公園基本資料，data.ntpc.gov.tw）',
        sourceUrl: 'https://data.ntpc.gov.tw/api/datasets/5fe3a136-29cc-4695-a17e-6636a32c3342/json',
        licenseId: 'OGDL-Taiwan-1.0',
        licenseUrl: 'https://data.gov.tw/license',
        sourceUpdatedAt: '2026-12-08',
        sourceVersion: '2026-12-08',
      }],
    },
    {
      id: 'poi-fuel',
      title: '加油站與加氣站',
      group: 'nimby',
      dataUrl: poiSummaryById.has('poi-fuel') ? `/data/${releaseId}/poi/fuel.geojson` : null,
      status: poiSummaryById.has('poi-fuel') ? 'available' : 'unavailable',
      reason: poiSummaryById.has('poi-fuel') ? null : { code: 'missing-poi-raw', message: '本機尚未取得加油站與加氣站資料。' },
      usageNotice: '設施位置僅供參考，是否構成困擾因人而異。營業狀態以各業者與主管機關公告為準。部分點位來自 © OpenStreetMap contributors。覆蓋不完整，缺漏處不代表不存在。',
      coverage: {
        area: '新北市範圍內之加油站與液化石油氣加氣站',
        includedCategories: ['加油站（中油與他牌）', '中油液化石油氣加氣站'],
        excludedCategories: ['聯絡電話', '站址詳細門牌'],
        notes: poiSummaryById.has('poi-fuel') ? `收錄新北市內 ${poiSummaryById.get('poi-fuel')!.taipeiCount} 站。` : null,
      },
      importedAt: poiSummaryById.has('poi-fuel') ? '2026-12-08T00:00:00+08:00' : null,
      serviceType: poiSummaryById.has('poi-fuel') ? 'static' : 'none',
      sources: [
        {
          sourceName: '台灣中油股份有限公司（資料集 6065、16834）',
          sourceUrl: 'https://data.gov.tw/dataset/6065',
          licenseId: 'OGDL-Taiwan-1.0',
          licenseUrl: 'https://data.gov.tw/license',
          sourceUpdatedAt: '2026-12-07',
          sourceVersion: '2026-12-07',
        },
        osmSource,
      ],
    },
    {
      id: 'poi-nimby-facilities',
      title: '變電所、殯葬與廢棄物設施',
      group: 'nimby',
      dataUrl: poiSummaryById.has('poi-nimby-facilities') ? `/data/${releaseId}/poi/nimby-facilities.geojson` : null,
      status: poiSummaryById.has('poi-nimby-facilities') ? 'available' : 'unavailable',
      reason: poiSummaryById.has('poi-nimby-facilities') ? null : { code: 'missing-poi-raw', message: '本機尚未抽取鄰避設施點位。' },
      usageNotice: '設施位置僅供參考，是否構成困擾因人而異。© OpenStreetMap contributors。覆蓋不完整，缺漏處不代表不存在。',
      coverage: {
        area: '新北市範圍內之變電所、殯葬設施與焚化／廢棄物場',
        includedCategories: ['變電所', '殯葬設施（殯儀館／公墓等）', '焚化／廢棄物場'],
        excludedCategories: ['土壤及地下水污染場址（8817 需金鑰未納入）', '私人聯絡資訊'],
        notes: poiSummaryById.has('poi-nimby-facilities') ? `收錄新北市內 ${poiSummaryById.get('poi-nimby-facilities')!.taipeiCount} 處設施。` : null,
      },
      importedAt: poiSummaryById.has('poi-nimby-facilities') ? '2026-12-08T00:00:00+08:00' : null,
      serviceType: poiSummaryById.has('poi-nimby-facilities') ? 'static' : 'none',
      sources: [osmSource],
    },
    {
      id: 'address-search',
      title: '新北市門牌離線搜尋',
      group: 'search',
      dataUrl: addressStats ? `/data/${releaseId}/search/roads.json` : null,
      status: addressStats ? 'available' : 'unavailable',
      reason: addressStats ? null : { code: 'missing-address-raw', message: '本機尚未取得新北市門牌位置資料。' },
      usageNotice: '門牌位置僅供定位參考，實際以主管機關資料為準。',
      coverage: {
        area: '新北市全區門牌',
        includedCategories: ['行政區', '路街段', '巷弄號與定位座標（WGS84）'],
        excludedCategories: ['樓層與戶別', '交易價格與交易編號'],
        notes: addressStats
          ? `收錄 ${addressStats.totalRoads} 條路街段、${addressStats.uniqueAddresses.toLocaleString('zh-TW')} 筆不重複門牌（TWD97 TM2 轉 WGS84，切分為 ${addressStats.shardCount} 個分檔）。`
          : null,
      },
      importedAt: addressStats ? '2026-12-08T00:00:00+08:00' : null,
      serviceType: addressStats ? 'static' : 'none',
      sources: [ntpcAddressSource],
    },
  ];

  const manifest = {
    schemaVersion: 1,
    releaseId,
    layers,
  };
  if (!validateManifest(manifest, releaseId)) {
    throw new Error('組裝產出的新北 manifest.json 未通過 validateManifest 驗證。');
  }
  const manifestPath = path.join(releaseDataDir, 'manifest.json');
  await writeFile(manifestPath, `${JSON.stringify(manifest, null, 2)}\n`, 'utf8');
  const verification = await verifyShardedAsset(split.manifestPath);

  let publicBundle: {
    archivePath: string;
    sha256: string;
    bytes: number;
    gateCheckedFiles: number;
    assetFileCount: number;
  } | null = null;

  if (isPublicMode) {
    const maxTotalBytes = await resolveCityPublicBundleMaxBytes(releaseId);
    const gate = await validatePublicOutputDirectory(releaseDataDir, { allowLocalOnly: false, maxTotalBytes });
    if (!gate.ok) {
      console.error(JSON.stringify({ ok: false, stage: 'public-output-gate', releaseId, maxTotalBytes, totalBytes: gate.totalBytes, violationCodes: gate.violationCodes, violations: gate.violations }, null, 2));
      process.exitCode = 1;
      return;
    }
    const limits = await checkStaticAssetsDirectory(outputRootDir);
    if (!limits.ok) {
      console.error(JSON.stringify({ ok: false, stage: 'asset-limits', violations: limits.violations }, null, 2));
      process.exitCode = 1;
      return;
    }
    const bundleDir = path.resolve('data/cache/public-release');
    await mkdir(bundleDir, { recursive: true });
    const archivePath = path.join(bundleDir, `${releaseId}-public.tar.gz`);
    await rm(archivePath, { force: true });
    execFileSync('tar', ['-czf', archivePath, '-C', releaseDataDir, '.'], { stdio: 'inherit' });
    const archiveStat = await stat(archivePath);
    const archiveSha256 = await computeFileSha256(archivePath);
    publicBundle = {
      archivePath,
      sha256: archiveSha256,
      bytes: archiveStat.size,
      gateCheckedFiles: gate.checkedFiles,
      assetFileCount: limits.fileCount,
    };
  }

  console.log(JSON.stringify({
    ok: verification.ok,
    mode: isPublicMode ? 'public-newtaipei' : 'local-newtaipei',
    releaseId,
    manifestPath,
    shardManifestPath: split.manifestPath,
    totalLength: split.manifest.totalLength,
    shards: split.manifest.shards.map((s) => ({ order: s.order, filename: s.filename, offset: s.offset, length: s.length })),
    reassembledSha256: verification.reassembledSha256,
    publicBundle,
    priceCurrentStats: priceSummary?.currentStats ?? null,
    pricePriorStats: priceSummary?.priorStats ?? null,
    pricePointsStats: pricePointsSummary?.stats ?? null,
    poiSummaries: poiResult?.summaries ?? null,
    livability: livabilitySummary
      ? { buildingCount: livabilitySummary.buildingCount, districtScores: livabilitySummary.districtScores }
      : null,
    addressIndex: addressStats,
  }, null, 2));
  if (!verification.ok) process.exitCode = 1;
}

async function main() {
  const [command, ...args] = process.argv.slice(2);
  if (command === 'local-newtaipei' || command === 'public-newtaipei') {
    const isPublicMode = command === 'public-newtaipei';
    const outputRootDir = args[0]
      ? path.resolve(args[0])
      : path.resolve(isPublicMode ? 'data/cache/public-release/staging' : 'dist');
    await assembleNewTaipei(outputRootDir, isPublicMode);
    return;
  }
  if (command === 'local' || command === 'public') {
    const isPublicMode = command === 'public';
    const releaseRaw = JSON.parse(await readFile(path.resolve('release.json'), 'utf8')) as { releaseId?: string | null };
    const releaseId = releaseRaw.releaseId ?? 'taipei-20261206';
    const sourcePath = args[0] ?? path.resolve('data/cache/scaffold-and-cicd-1.2/taipei-20261206-z15.pmtiles');
    const outputRootDir = args[1]
      ? path.resolve(args[1])
      : path.resolve(isPublicMode ? 'data/cache/public-release/staging' : 'dist');
    const releaseDataDir = path.join(outputRootDir, 'data', releaseId);
    const logicalFilename = 'taipei.pmtiles';

    if (isPublicMode) {
      await rm(releaseDataDir, { recursive: true, force: true });
    }

    const split = await splitFileIntoShards({ sourcePath, outputRootDir, releaseId, logicalFilename, shardCount: 2 });

    // 1. 淹水潛勢（臺北市資料集 121550 KML → 依情境各一檔 GeoJSON）
    const floodRawDir = path.resolve('data/raw/flood/112');
    const hasFloodRaw = await pathExists(path.join(floodRawDir, TAIPEI_FLOOD_SCENARIOS[0].sourceFilename));
    const floodSummaries = hasFloodRaw ? await convertFloodKmlDirectory(floodRawDir, releaseDataDir) : [];

    // 2. 行政區界與近 4 季＋去年同 4 季實價登錄區級均價
    const moiBaseDir = path.resolve('data/raw/price/moi');
    const townShpPath = path.resolve('data/raw/boundaries/7441/extracted/TOWN_MOI_1140318.shp');
    const townDbfPath = path.resolve('data/raw/boundaries/7441/extracted/TOWN_MOI_1140318.dbf');
    const hasCurrentSeasons = (await Promise.all(
      DEFAULT_CURRENT_WINDOW.seasons.map((s) => pathExists(path.join(moiBaseDir, s, 'a_lvr_land_a.csv'))),
    )).every(Boolean);
    const hasBoundaries = (await pathExists(townShpPath)) && (await pathExists(townDbfPath));
    const priceSummary = hasCurrentSeasons && hasBoundaries
      ? await generateSeasonalDistrictPriceFiles({
        moiBaseDir,
        shpPath: townShpPath,
        dbfPath: townDbfPath,
        boundariesOutputPath: path.join(releaseDataDir, 'taipei-districts.geojson'),
        priceOutputPath: path.join(releaseDataDir, 'district-price.geojson'),
      })
      : null;

    // 3. 臺北市門牌位置 155472 離線分檔索引（search/roads.json + search/shards/s00..s63.json）
    const addressCsvPath = path.resolve('data/raw/address/155472/address-155472.csv');
    const hasAddressRaw = await pathExists(addressCsvPath);
    const addressStats = hasAddressRaw
      ? await buildTaipeiAddressIndex(addressCsvPath, path.join(releaseDataDir, 'search'), '20261202')
      : null;

    // 4. 逐棟成交點位與逐棟評分（公開與本機共用 price-points/，嚴格排除交易編號與備註原文）
    const pricePointsDir = path.join(releaseDataDir, 'price-points');
    await rm(path.join(releaseDataDir, 'local-only'), { recursive: true, force: true });

    const pricePointsSummary = hasCurrentSeasons && hasAddressRaw
      ? await generateLocalPricePoints({
        moiBaseDir,
        addressCsvPath,
        outputDir: pricePointsDir,
        releaseId,
        urlSubdir: 'price-points',
      })
      : null;

    // 5. 公開交通、醫療與生活、嫌惡設施點位圖層（poi/*.geojson）
    const poiRawDir = path.resolve('data/raw/poi/2026-12-07');
    const hasPoiRaw = (await pathExists(path.join(poiRawDir, 'mrt-exits-128428.csv'))) && hasBoundaries && hasAddressRaw;
    const poiResult = hasPoiRaw
      ? await generateTaipeiPoiLayers({
        poiRawDir,
        pmtilesPath: sourcePath,
        townShpPath: townShpPath,
        townDbfPath: townDbfPath,
        addressCsvPath,
        outputDir: path.join(releaseDataDir, 'poi'),
      })
      : null;

    // 6. 建物生活機能評分（逐棟分數嵌入 price-points；行政區平均分輸出 district-score.geojson）
    const livabilitySummary = pricePointsSummary && poiResult && priceSummary && hasFloodRaw
      ? await generateLivabilityScores({
        releaseDataDir,
        pricePointsDir,
      })
      : null;
    const poiSummaryById = new Map((poiResult?.summaries ?? []).map((s) => [s.layerId, s]));

    const layers = [
      {
        id: 'basemap',
        title: '台北市向量底圖',
        group: 'basemap',
        dataUrl: `/data/${releaseId}/${logicalFilename}`,
        status: 'available',
        reason: null,
        usageNotice: '僅供環境概覽與空間定位參考，實際資訊請以主管機關公開資料為準。',
        coverage: {
          area: '臺北市（含外框鄰近圖磚，z0–z15）',
          includedCategories: ['道路', '水體', '公園綠地', '建物輪廓', '地名標籤'],
          excludedCategories: ['門牌', '私有權屬'],
          notes: '裁切自 Protomaps 20261206.pmtiles（bbox 121.45,24.95,121.67,25.22）。',
        },
        importedAt: '2026-12-07T00:00:00+08:00',
        serviceType: 'pmtiles',
        sources: [
          {
            sourceName: 'OpenStreetMap / Protomaps Basemaps',
            sourceUrl: 'https://www.openstreetmap.org/copyright',
            licenseId: 'ODbL-1.0',
            licenseUrl: 'https://opendatacommons.org/licenses/odbl/1-0/',
            sourceUpdatedAt: '2026-12-06T04:00:00Z',
            sourceVersion: '20261206',
          },
          {
            sourceName: 'ESA WorldCover 2020 / Daylight Landcover',
            sourceUrl: 'https://esa-worldcover.org/en/data-access',
            licenseId: 'CC-BY-4.0',
            licenseUrl: 'https://creativecommons.org/licenses/by/4.0/',
            sourceUpdatedAt: '2020-01-01',
            sourceVersion: '2020',
          },
        ],
      },
      {
        id: 'district-boundary',
        title: '行政區界',
        group: 'boundary',
        dataUrl: priceSummary ? `/data/${releaseId}/taipei-districts.geojson` : null,
        status: priceSummary ? 'available' : 'unavailable',
        reason: priceSummary ? null : { code: 'missing-boundary-raw', message: '本機尚未取得臺北市行政區界檔案。' },
        usageNotice: '臺北市 12 行政區界線僅供空間區分與概覽參考，實際行政轄區界線以主管機關公告為準。',
        coverage: {
          area: '臺北市 12 行政區',
          includedCategories: ['行政區界線', '區內部標籤點'],
          excludedCategories: ['村里鄰界線'],
          notes: '擷取自內政部國土測繪中心鄉鎮市區界線（1140318）。',
        },
        importedAt: priceSummary ? '2026-12-07T00:00:00+08:00' : null,
        serviceType: priceSummary ? 'static' : 'none',
        sources: [
          {
            sourceName: '內政部國土測繪中心 鄉鎮市區界線（資料集 7441）',
            sourceUrl: 'https://data.gov.tw/dataset/7441',
            licenseId: 'OGDL-Taiwan-1.0',
            licenseUrl: 'https://data.gov.tw/license',
            sourceUpdatedAt: '2025-03-18',
            sourceVersion: '1140318',
          },
        ],
      },
      {
        id: 'flood-potential',
        title: '臺北市降雨積水模擬圖',
        group: 'flood',
        dataUrl: hasFloodRaw ? `/data/${releaseId}/${TAIPEI_FLOOD_SCENARIOS[0].outputFilename}` : null,
        ...(hasFloodRaw ? {
          scenarios: TAIPEI_FLOOD_SCENARIOS.map((s) => ({
            id: s.id,
            label: s.label,
            unit: s.unit,
            dataUrl: `/data/${releaseId}/${s.outputFilename}`,
          })),
        } : {}),
        status: hasFloodRaw ? 'available' : 'unavailable',
        reason: hasFloodRaw ? null : { code: 'missing-flood-raw', message: '本機尚未下載臺北市 121550 降雨積水模擬圖 KML。' },
        usageNotice: '本資料依水災潛勢資料公開辦法僅供防救災，不可作土地使用管制判定；來源不顯示 0.15 m（15 cm）以下積水範圍。',
        coverage: {
          area: '臺北市全區（78.8 / 100 / 130 mm/h 降雨模擬情境）',
          includedCategories: ['0.15m_0.30m', '0.30m_0.50m', '0.50m_1.00m', '1.00m_2.00m', 'Above 2.00m'],
          excludedCategories: ['0.15 m（15 cm）以下積水範圍'],
          notes: '依原始 KML 保留公尺級別與單位；北市版每 5 年更新一次。',
        },
        importedAt: hasFloodRaw ? '2026-12-07T00:00:00+08:00' : null,
        serviceType: hasFloodRaw ? 'static' : 'none',
        sources: [
          {
            sourceName: '臺北市政府工務局水利工程處（資料集 121550）',
            sourceUrl: 'https://data.gov.tw/dataset/121550',
            licenseId: 'OGDL-Taiwan-1.0',
            licenseUrl: 'https://data.gov.tw/license',
            sourceUpdatedAt: '2023-12-31',
            sourceVersion: '112年更新版',
          },
        ],
      },
      {
        id: 'active-fault',
        title: '1/25,000 臺灣活動斷層分布圖',
        group: 'geology',
        dataUrl: '/api/wms/gsmma?LAYERS=WMS/25K_Geomap_fault_2021',
        status: 'available',
        reason: null,
        usageNotice: '本圖資為 1/25,000 比例尺活動斷層分布圖，僅供空間定位與環境參考，圖線位置不可推論安全距離或作為工程設計依據。',
        coverage: {
          area: '全臺（臺北市與周邊涵蓋山腳斷層等）',
          includedCategories: ['活動斷層線與名稱'],
          excludedCategories: ['精細地籍套繪與工程安全距離'],
          notes: '由經濟部地調所公開 WMS 1.3.0 即時疊圖（圖層代碼 WMS/25K_Geomap_fault_2021）。',
        },
        importedAt: '2026-12-07T00:00:00+08:00',
        serviceType: 'wms',
        sources: [
          {
            sourceName: '經濟部地質調查及礦業管理中心（資料集 5976 / WMS）',
            sourceUrl: 'https://data.gov.tw/dataset/5976',
            licenseId: 'OGDL-Taiwan-1.0',
            licenseUrl: 'https://data.gov.tw/license',
            sourceUpdatedAt: '2021-01-01',
            sourceVersion: '2021',
          },
        ],
      },
      {
        id: 'fault-sensitive-zone',
        title: '活動斷層地質敏感區',
        group: 'geology',
        dataUrl: '/api/wms/gsmma?LAYERS=WMS/Sensitive_area_fault',
        status: 'degraded',
        reason: { code: 'taipei-not-designated', message: '官方已公告活動斷層地質敏感區目前未含山腳斷層，臺北市範圍圖面可能呈透明無圖斑。' },
        usageNotice: '依法公告之活動斷層地質敏感區僅供參考，實際法定範圍與基地調查規定請以經濟部公告為準。',
        coverage: {
          area: '全臺已公告活動斷層地質敏感區（目前未含山腳斷層）',
          includedCategories: ['已公告活動斷層地質敏感區'],
          excludedCategories: ['尚未劃設公告之斷層敏感區'],
          notes: '由經濟部地調所公開 WMS 1.3.0 即時疊圖（圖層代碼 WMS/Sensitive_area_fault）。',
        },
        importedAt: '2026-12-07T00:00:00+08:00',
        serviceType: 'wms',
        sources: [
          {
            sourceName: '經濟部地質調查及礦業管理中心（WMS）',
            sourceUrl: 'https://geomap.gsmma.gov.tw/mapguide/mapagent/mapagent.fcgi?SERVICE=WMS&VERSION=1.3.0&REQUEST=GetCapabilities',
            licenseId: 'OGDL-Taiwan-1.0',
            licenseUrl: 'https://data.gov.tw/license',
            sourceUpdatedAt: null,
            sourceVersion: 'WMS 1.3.0',
          },
        ],
      },
      {
        id: 'soil-liquefaction',
        title: '初級土壤液化潛勢',
        group: 'geology',
        dataUrl: '/api/wms/gsmma?LAYERS=WMS/Geomap_Envi_Soil_liquefatcion_2021',
        status: 'available',
        reason: null,
        usageNotice: '本資料為 1/25,000 初級土壤液化潛勢評估，僅供區域防救災與環境概覽參考，不可用於個案設計。',
        coverage: {
          area: '臺北市全區（高／中／低三級潛勢）',
          includedCategories: ['高潛勢（紅）', '中潛勢（黃）', '低潛勢（綠）'],
          excludedCategories: ['基地鑽探與中級精細評估'],
          notes: '由經濟部地調所公開 WMS 1.3.0 即時疊圖（圖層代碼 WMS/Geomap_Envi_Soil_liquefatcion_2021）。',
        },
        importedAt: '2026-12-07T00:00:00+08:00',
        serviceType: 'wms',
        sources: [
          {
            sourceName: '經濟部地質調查及礦業管理中心（資料集 28708 / WMS）',
            sourceUrl: 'https://data.gov.tw/dataset/28708',
            licenseId: 'OGDL-Taiwan-1.0',
            licenseUrl: 'https://data.gov.tw/license',
            sourceUpdatedAt: '2021-01-01',
            sourceVersion: '2021',
          },
        ],
      },
      {
        id: 'district-price',
        title: '臺北市各行政區住宅均價',
        group: 'price',
        dataUrl: priceSummary ? `/data/${releaseId}/district-price.geojson` : null,
        status: priceSummary ? 'available' : 'unavailable',
        reason: priceSummary ? null : { code: 'missing-price-raw', message: '本機尚未取得實價登錄原始 CSV 或行政區界檔案。' },
        usageNotice: '資料來源為內政部實價登錄、彙總為區級、僅供參考；以近 4 個完整季合併計算，已排除非住宅、純車位、純土地、窗口外舊交易、缺值與異常單價，不代表個別物件行情。',
        coverage: {
          area: '臺北市 12 行政區',
          includedCategories: ['住宅用成屋買賣（近 4 季合併均價與去年同 4 季變動 %）'],
          excludedCategories: ['純車位', '純土地', '商辦／商業／工業用途', '交易日落於窗口外之紀錄', '單價缺失或異常值（<15萬或>400萬／坪）', '門牌與列級交易資料'],
          notes: priceSummary
            ? `近 4 季（${priceSummary.currentStats.period}）有效住宅 ${priceSummary.currentStats.acceptedRows} 筆；去年同 4 季（${priceSummary.priorStats?.period ?? '無'}）有效住宅 ${priceSummary.priorStats?.acceptedRows ?? 0} 筆。`
            : null,
        },
        importedAt: priceSummary ? '2026-12-07T00:00:00+08:00' : null,
        serviceType: priceSummary ? 'static' : 'none',
        sources: [
          {
            sourceName: '內政部不動產交易實價查詢服務網（歷史季別批次開放下載）',
            sourceUrl: 'https://plvr.land.moi.gov.tw/DownloadOpenData',
            licenseId: 'OGDL-Taiwan-1.0',
            licenseUrl: 'https://data.gov.tw/license',
            sourceUpdatedAt: '2026-12-07',
            sourceVersion: `${DEFAULT_CURRENT_WINDOW.seasons.join(',')} / ${DEFAULT_PRIOR_WINDOW.seasons.join(',')}`,
          },
          {
            sourceName: '內政部國土測繪中心 鄉鎮市區界線（資料集 7441）',
            sourceUrl: 'https://data.gov.tw/dataset/7441',
            licenseId: 'OGDL-Taiwan-1.0',
            licenseUrl: 'https://data.gov.tw/license',
            sourceUpdatedAt: '2025-03-18',
            sourceVersion: '1140318',
          },
        ],
      },
      {
        id: 'district-score',
        title: '行政區環境參考分數',
        dataUrl: livabilitySummary ? `/data/${releaseId}/district-score.geojson` : null,
        status: livabilitySummary ? 'available' : 'unavailable',
        reason: livabilitySummary ? null : { code: 'missing-score-inputs', message: '本機尚未齊備逐棟成交、POI 與淹水資料，無法計算行政區環境參考分數。' },
        usageNotice: '各行政區逐棟環境參考分數之平均，僅供環境概覽參考；分數依公開公式計算（交通、生活機能、醫療、公園加權，淹水與嫌惡設施扣分），不是房價預測，也不是適居與否的結論。',
        coverage: {
          area: '臺北市 12 行政區',
          includedCategories: ['行政區逐棟參考分數平均（交通／生活機能／醫療／公園／自然災害扣分／嫌惡設施扣分）'],
          excludedCategories: ['土壤液化逐棟判定（WMS 圖磚資料未納入逐棟計分）'],
          notes: livabilitySummary
            ? `以近 4 季 ${livabilitySummary.buildingCount.toLocaleString('zh-TW')} 棟逐棟建物評分平均；公式與校正紀錄見 docs/spectra/changes/livability-categories-score/design.md。`
            : null,
        },
        importedAt: livabilitySummary ? '2026-12-08T00:00:00+08:00' : null,
        serviceType: livabilitySummary ? 'static' : 'none',
        sources: [
          {
            sourceName: '內政部不動產交易實價查詢服務網（歷史季別批次開放下載）',
            sourceUrl: 'https://plvr.land.moi.gov.tw/DownloadOpenData',
            licenseId: 'OGDL-Taiwan-1.0',
            licenseUrl: 'https://data.gov.tw/license',
            sourceUpdatedAt: '2026-12-07',
            sourceVersion: DEFAULT_CURRENT_WINDOW.seasons.join(','),
          },
          {
            sourceName: 'OpenStreetMap contributors / Protomaps（POI 點位）',
            sourceUrl: 'https://www.openstreetmap.org/copyright',
            licenseId: 'ODbL-1.0',
            licenseUrl: 'https://opendatacommons.org/licenses/odbl/1-0/',
            sourceUpdatedAt: '2026-12-06',
            sourceVersion: '20261206',
          },
          {
            sourceName: '臺北市政府工務局水利工程處（資料集 121550）',
            sourceUrl: 'https://data.gov.tw/dataset/121550',
            licenseId: 'OGDL-Taiwan-1.0',
            licenseUrl: 'https://data.gov.tw/license',
            sourceUpdatedAt: '2023-12-31',
            sourceVersion: '112年更新版',
          },
        ],
      },
      {
        id: 'price-points',
        title: '逐棟成交',
        group: 'price',
        dataUrl: pricePointsSummary ? `/data/${releaseId}/price-points/index.json` : null,
        status: pricePointsSummary ? 'available' : 'unavailable',
        reason: pricePointsSummary ? null : { code: 'missing-price-points-raw', message: '尚未具備近 4 季實價登錄或門牌座標資料。' },
        usageNotice: '僅顯示近 4 季住宅成屋逐棟成交彙總與環境參考分數（已去除交易編號與備註原文），預售屋因門牌不精確未納入，僅供行情與環境參考。',
        coverage: {
          area: '臺北市 12 行政區（zoom ≥ 13 顯示叢集、≥ 14.5 顯示圖示、≥ 16 顯示標籤）',
          includedCategories: ['近 4 季住宅成屋逐棟成交紀錄（依門牌正規化到號合併）', '逐棟環境參考分數與各面向細項'],
          excludedCategories: ['預售屋（區段門牌）', '非住宅／純車位／純土地', '異常單價（<15萬或>400萬／坪）', '交易編號／移轉編號／備註原文'],
          notes: pricePointsSummary
            ? `近 4 季（${pricePointsSummary.stats.period}）命中 ${pricePointsSummary.stats.matchedRows} 筆（命中率 ${pricePointsSummary.stats.overallHitRateOverParseablePct}%），共 ${pricePointsSummary.stats.totalBuildings} 棟、單棟最多 ${pricePointsSummary.stats.maxTransactionsPerBuilding} 筆。`
            : null,
        },
        importedAt: pricePointsSummary ? '2026-12-08T00:00:00+08:00' : null,
        serviceType: pricePointsSummary ? 'static' : 'none',
        sources: [
          {
            sourceName: '內政部不動產交易實價查詢服務網（歷史季別批次開放下載）',
            sourceUrl: 'https://plvr.land.moi.gov.tw/DownloadOpenData',
            licenseId: 'OGDL-Taiwan-1.0',
            licenseUrl: 'https://data.gov.tw/license',
            sourceUpdatedAt: '2026-12-07',
            sourceVersion: DEFAULT_CURRENT_WINDOW.seasons.join(','),
          },
          {
            sourceName: '臺北市民政局 臺北市門牌位置數值資料（資料集 155472）',
            sourceUrl: 'https://data.gov.tw/dataset/155472',
            licenseId: 'OGDL-Taiwan-1.0',
            licenseUrl: 'https://data.gov.tw/license',
            sourceUpdatedAt: '2026-12-02',
            sourceVersion: '20261202',
          },
        ],
      },
      {
        id: 'poi-mrt-exits',
        title: '臺北捷運出入口',
        group: 'transit',
        dataUrl: poiSummaryById.has('poi-mrt-exits') ? `/data/${releaseId}/poi/mrt-exits.geojson` : null,
        status: poiSummaryById.has('poi-mrt-exits') ? 'available' : 'unavailable',
        reason: poiSummaryById.has('poi-mrt-exits') ? null : { code: 'missing-poi-raw', message: '本機尚未取得臺北捷運出入口資料。' },
        usageNotice: '捷運出入口位置與無障礙標示僅供參考，實際動線以臺北捷運現場公告為準。',
        coverage: {
          area: '臺北市範圍內之臺北捷運出入口',
          includedCategories: ['捷運無障礙出口', '捷運出口'],
          excludedCategories: ['新北市端出入口', '即時列車時刻'],
          notes: poiSummaryById.has('poi-mrt-exits') ? `收錄臺北市內 ${poiSummaryById.get('poi-mrt-exits')!.taipeiCount} 處出入口。` : null,
        },
        importedAt: poiSummaryById.has('poi-mrt-exits') ? '2026-12-07T00:00:00+08:00' : null,
        serviceType: poiSummaryById.has('poi-mrt-exits') ? 'static' : 'none',
        sources: [{
          sourceName: '臺北大眾捷運股份有限公司（資料集 128428）',
          sourceUrl: 'https://data.gov.tw/dataset/128428',
          licenseId: 'OGDL-Taiwan-1.0',
          licenseUrl: 'https://data.gov.tw/license',
          sourceUpdatedAt: '2026-12-07',
          sourceVersion: '2026-12-07',
        }],
      },
      {
        id: 'poi-youbike',
        title: 'YouBike 2.0 站點',
        group: 'transit',
        dataUrl: poiSummaryById.has('poi-youbike') ? `/data/${releaseId}/poi/youbike.geojson` : null,
        status: poiSummaryById.has('poi-youbike') ? 'available' : 'unavailable',
        reason: poiSummaryById.has('poi-youbike') ? null : { code: 'missing-poi-raw', message: '本機尚未取得 YouBike 2.0 站點資料。' },
        usageNotice: '僅顯示靜態站點位置（不含即時可借還車輛數），設站異動以臺北市交通局公告為準。',
        coverage: {
          area: '臺北市全區 YouBike 2.0 站點',
          includedCategories: ['YouBike 2.0 靜態站點位置'],
          excludedCategories: ['即時可借車輛數', '空位數'],
          notes: poiSummaryById.has('poi-youbike') ? `收錄臺北市內 ${poiSummaryById.get('poi-youbike')!.taipeiCount} 站。` : null,
        },
        importedAt: poiSummaryById.has('poi-youbike') ? '2026-12-07T00:00:00+08:00' : null,
        serviceType: poiSummaryById.has('poi-youbike') ? 'static' : 'none',
        sources: [{
          sourceName: '臺北市政府交通局（資料集 137993）',
          sourceUrl: 'https://data.gov.tw/dataset/137993',
          licenseId: 'OGDL-Taiwan-1.0',
          licenseUrl: 'https://data.gov.tw/license',
          sourceUpdatedAt: '2026-12-07',
          sourceVersion: '2026-12-07',
        }],
      },
      {
        id: 'poi-bus-stops',
        title: '臺北市公車站牌',
        group: 'transit',
        dataUrl: poiSummaryById.has('poi-bus-stops') ? `/data/${releaseId}/poi/bus-stops.geojson` : null,
        status: poiSummaryById.has('poi-bus-stops') ? 'available' : 'unavailable',
        reason: poiSummaryById.has('poi-bus-stops') ? null : { code: 'missing-poi-raw', message: '本機尚未抽取公車站牌資料。' },
        usageNotice: '站牌位置僅供參考，實際站位與路線以大臺北公車系統為準。© OpenStreetMap contributors。覆蓋不完整，缺漏處不代表不存在。',
        coverage: {
          area: '臺北市範圍內之 OSM 公車站牌',
          includedCategories: ['公車站牌位置'],
          excludedCategories: ['即時公車動態', '停靠路線明細'],
          notes: poiSummaryById.has('poi-bus-stops') ? `收錄臺北市內去重後 ${poiSummaryById.get('poi-bus-stops')!.taipeiCount} 處站牌。` : null,
        },
        importedAt: poiSummaryById.has('poi-bus-stops') ? '2026-12-07T00:00:00+08:00' : null,
        serviceType: poiSummaryById.has('poi-bus-stops') ? 'static' : 'none',
        sources: [{
          sourceName: 'OpenStreetMap contributors / Protomaps',
          sourceUrl: 'https://www.openstreetmap.org/copyright',
          licenseId: 'ODbL-1.0',
          licenseUrl: 'https://opendatacommons.org/licenses/odbl/1-0/',
          sourceUpdatedAt: '2026-12-06',
          sourceVersion: '20261206',
        }],
      },
      {
        id: 'poi-medical',
        title: '醫院與診所',
        group: 'living',
        dataUrl: poiSummaryById.has('poi-medical') ? `/data/${releaseId}/poi/medical.geojson` : null,
        status: poiSummaryById.has('poi-medical') ? 'available' : 'unavailable',
        reason: poiSummaryById.has('poi-medical') ? null : { code: 'missing-poi-raw', message: '本機尚未抽取醫療院所點位。' },
        usageNotice: '營業狀態與科別以主管機關公告為準。© OpenStreetMap contributors。覆蓋不完整，缺漏處不代表不存在。',
        coverage: {
          area: '臺北市範圍內之醫院與診所',
          includedCategories: ['醫院', '診所'],
          excludedCategories: ['診療科別', '即時門診與急診狀態', '電話與住址'],
          notes: poiSummaryById.has('poi-medical') ? `收錄臺北市內 ${poiSummaryById.get('poi-medical')!.taipeiCount} 處醫療院所。` : null,
        },
        importedAt: poiSummaryById.has('poi-medical') ? '2026-12-07T00:00:00+08:00' : null,
        serviceType: poiSummaryById.has('poi-medical') ? 'static' : 'none',
        sources: [{
          sourceName: 'OpenStreetMap contributors / Protomaps',
          sourceUrl: 'https://www.openstreetmap.org/copyright',
          licenseId: 'ODbL-1.0',
          licenseUrl: 'https://opendatacommons.org/licenses/odbl/1-0/',
          sourceUpdatedAt: '2026-12-06',
          sourceVersion: '20261206',
        }],
      },
      {
        id: 'poi-stores',
        title: '超商、超市與市場',
        group: 'living',
        dataUrl: poiSummaryById.has('poi-stores') ? `/data/${releaseId}/poi/stores.geojson` : null,
        status: poiSummaryById.has('poi-stores') ? 'available' : 'unavailable',
        reason: poiSummaryById.has('poi-stores') ? null : { code: 'missing-poi-raw', message: '本機尚未抽取超商超市點位。' },
        usageNotice: '店家位置僅供日常生活採買參考。© OpenStreetMap contributors。覆蓋不完整，缺漏處不代表不存在。',
        coverage: {
          area: '臺北市範圍內之便利商店、超市與傳統市場',
          includedCategories: ['便利商店', '超市', '傳統市場'],
          excludedCategories: ['營業時間', '電話與住址'],
          notes: poiSummaryById.has('poi-stores') ? `收錄臺北市內 ${poiSummaryById.get('poi-stores')!.taipeiCount} 處採買據點。` : null,
        },
        importedAt: poiSummaryById.has('poi-stores') ? '2026-12-07T00:00:00+08:00' : null,
        serviceType: poiSummaryById.has('poi-stores') ? 'static' : 'none',
        sources: [{
          sourceName: 'OpenStreetMap contributors / Protomaps',
          sourceUrl: 'https://www.openstreetmap.org/copyright',
          licenseId: 'ODbL-1.0',
          licenseUrl: 'https://opendatacommons.org/licenses/odbl/1-0/',
          sourceUpdatedAt: '2026-12-06',
          sourceVersion: '20261206',
        }],
      },
      {
        id: 'poi-parks',
        title: '臺北市公園',
        group: 'living',
        dataUrl: poiSummaryById.has('poi-parks') ? `/data/${releaseId}/poi/parks.geojson` : null,
        status: poiSummaryById.has('poi-parks') ? 'available' : 'unavailable',
        reason: poiSummaryById.has('poi-parks') ? null : { code: 'missing-poi-raw', message: '本機尚未取得臺北市公園資料。' },
        usageNotice: '公園點位僅供綠地親近性參考，實際開放範圍與設施請以臺北市工務局公園處公告為準。',
        coverage: {
          area: '臺北市全區公園、綠地與廣場',
          includedCategories: ['公園', '綠地', '廣場'],
          excludedCategories: ['公園多邊形邊界', '管理聯絡電話'],
          notes: poiSummaryById.has('poi-parks') ? `收錄臺北市內 ${poiSummaryById.get('poi-parks')!.taipeiCount} 處公園綠地。` : null,
        },
        importedAt: poiSummaryById.has('poi-parks') ? '2026-12-07T00:00:00+08:00' : null,
        serviceType: poiSummaryById.has('poi-parks') ? 'static' : 'none',
        sources: [{
          sourceName: '臺北市政府工務局公園路燈工程管理處（資料集 128366）',
          sourceUrl: 'https://data.gov.tw/dataset/128366',
          licenseId: 'OGDL-Taiwan-1.0',
          licenseUrl: 'https://data.gov.tw/license',
          sourceUpdatedAt: '2026-12-07',
          sourceVersion: '2026-12-07',
        }],
      },
      {
        id: 'poi-fuel',
        title: '加油站與加氣站',
        group: 'nimby',
        dataUrl: poiSummaryById.has('poi-fuel') ? `/data/${releaseId}/poi/fuel.geojson` : null,
        status: poiSummaryById.has('poi-fuel') ? 'available' : 'unavailable',
        reason: poiSummaryById.has('poi-fuel') ? null : { code: 'missing-poi-raw', message: '本機尚未取得加油站與加氣站資料。' },
        usageNotice: '設施位置僅供參考，是否構成困擾因人而異。營業狀態以各業者與主管機關公告為準。部分點位來自 © OpenStreetMap contributors。覆蓋不完整，缺漏處不代表不存在。',
        coverage: {
          area: '臺北市範圍內之加油站與液化石油氣加氣站',
          includedCategories: ['加油站（中油與他牌）', '中油液化石油氣加氣站'],
          excludedCategories: ['聯絡電話', '站址詳細門牌'],
          notes: poiSummaryById.has('poi-fuel') ? `收錄臺北市內 ${poiSummaryById.get('poi-fuel')!.taipeiCount} 站。` : null,
        },
        importedAt: poiSummaryById.has('poi-fuel') ? '2026-12-07T00:00:00+08:00' : null,
        serviceType: poiSummaryById.has('poi-fuel') ? 'static' : 'none',
        sources: [
          {
            sourceName: '台灣中油股份有限公司（資料集 6065、16834）',
            sourceUrl: 'https://data.gov.tw/dataset/6065',
            licenseId: 'OGDL-Taiwan-1.0',
            licenseUrl: 'https://data.gov.tw/license',
            sourceUpdatedAt: '2026-12-07',
            sourceVersion: '2026-12-07',
          },
          {
            sourceName: 'OpenStreetMap contributors / Protomaps',
            sourceUrl: 'https://www.openstreetmap.org/copyright',
            licenseId: 'ODbL-1.0',
            licenseUrl: 'https://opendatacommons.org/licenses/odbl/1-0/',
            sourceUpdatedAt: '2026-12-06',
            sourceVersion: '20261206',
          },
        ],
      },
      {
        id: 'poi-nimby-facilities',
        title: '變電所、殯葬與廢棄物設施',
        group: 'nimby',
        dataUrl: poiSummaryById.has('poi-nimby-facilities') ? `/data/${releaseId}/poi/nimby-facilities.geojson` : null,
        status: poiSummaryById.has('poi-nimby-facilities') ? 'available' : 'unavailable',
        reason: poiSummaryById.has('poi-nimby-facilities') ? null : { code: 'missing-poi-raw', message: '本機尚未抽取鄰避設施點位。' },
        usageNotice: '設施位置僅供參考，是否構成困擾因人而異。© OpenStreetMap contributors。覆蓋不完整，缺漏處不代表不存在。',
        coverage: {
          area: '臺北市範圍內之變電所、殯葬設施與焚化／廢棄物場',
          includedCategories: ['變電所', '殯葬設施（殯儀館／公墓等）', '焚化／廢棄物場'],
          excludedCategories: ['土壤及地下水污染場址（8817 需金鑰未納入）', '私人聯絡資訊'],
          notes: poiSummaryById.has('poi-nimby-facilities') ? `收錄臺北市內 ${poiSummaryById.get('poi-nimby-facilities')!.taipeiCount} 處設施。` : null,
        },
        importedAt: poiSummaryById.has('poi-nimby-facilities') ? '2026-12-07T00:00:00+08:00' : null,
        serviceType: poiSummaryById.has('poi-nimby-facilities') ? 'static' : 'none',
        sources: [{
          sourceName: 'OpenStreetMap contributors / Protomaps',
          sourceUrl: 'https://www.openstreetmap.org/copyright',
          licenseId: 'ODbL-1.0',
          licenseUrl: 'https://opendatacommons.org/licenses/odbl/1-0/',
          sourceUpdatedAt: '2026-12-06',
          sourceVersion: '20261206',
        }],
      },
      {
        id: 'address-search',
        title: '臺北市門牌離線搜尋',
        group: 'search',
        dataUrl: addressStats ? `/data/${releaseId}/search/roads.json` : null,
        status: addressStats ? 'available' : 'unavailable',
        reason: addressStats ? null : { code: 'missing-address-raw', message: '本機尚未取得臺北市 155472 門牌位置數值資料。' },
        usageNotice: '門牌位置僅供定位參考，實際以主管機關資料為準。',
        coverage: {
          area: '臺北市全區門牌',
          includedCategories: ['行政區', '路街段', '巷弄號與定位座標（WGS84）'],
          excludedCategories: ['樓層與戶別', '交易價格與交易編號'],
          notes: addressStats
            ? `收錄 ${addressStats.totalRoads} 條路街段、${addressStats.uniqueAddresses.toLocaleString('zh-TW')} 筆不重複門牌（TWD97 TM2 轉 WGS84，切分為 ${addressStats.shardCount} 個分檔）。`
            : null,
        },
        importedAt: addressStats ? '2026-12-07T00:00:00+08:00' : null,
        serviceType: addressStats ? 'static' : 'none',
        sources: [
          {
            sourceName: '臺北市民政局 臺北市門牌位置數值資料（資料集 155472）',
            sourceUrl: 'https://data.gov.tw/dataset/155472',
            licenseId: 'OGDL-Taiwan-1.0',
            licenseUrl: 'https://data.gov.tw/license',
            sourceUpdatedAt: '2026-12-02',
            sourceVersion: '20261202',
          },
        ],
      },
    ];

    const manifest = {
      schemaVersion: 1,
      releaseId,
      layers,
    };
    if (!validateManifest(manifest, releaseId)) {
      throw new Error('組裝產出的 manifest.json 未通過 validateManifest 驗證。');
    }
    const manifestPath = path.join(releaseDataDir, 'manifest.json');
    await writeFile(manifestPath, `${JSON.stringify(manifest, null, 2)}\n`, 'utf8');
    const verification = await verifyShardedAsset(split.manifestPath);

    let publicBundle: {
      archivePath: string;
      sha256: string;
      bytes: number;
      gateCheckedFiles: number;
      assetFileCount: number;
    } | null = null;

    if (isPublicMode) {
      const maxTotalBytes = await resolveCityPublicBundleMaxBytes(releaseId);
      const gate = await validatePublicOutputDirectory(releaseDataDir, { allowLocalOnly: false, maxTotalBytes });
      if (!gate.ok) {
        console.error(JSON.stringify({ ok: false, stage: 'public-output-gate', releaseId, maxTotalBytes, totalBytes: gate.totalBytes, violationCodes: gate.violationCodes, violations: gate.violations }, null, 2));
        process.exitCode = 1;
        return;
      }
      const limits = await checkStaticAssetsDirectory(outputRootDir);
      if (!limits.ok) {
        console.error(JSON.stringify({ ok: false, stage: 'asset-limits', violations: limits.violations }, null, 2));
        process.exitCode = 1;
        return;
      }
      const bundleDir = path.resolve('data/cache/public-release');
      await mkdir(bundleDir, { recursive: true });
      const archivePath = path.join(bundleDir, `${releaseId}-public.tar.gz`);
      await rm(archivePath, { force: true });
      execFileSync('tar', ['-czf', archivePath, '-C', releaseDataDir, '.'], { stdio: 'inherit' });
      const archiveStat = await stat(archivePath);
      const archiveSha256 = await computeFileSha256(archivePath);
      publicBundle = {
        archivePath,
        sha256: archiveSha256,
        bytes: archiveStat.size,
        gateCheckedFiles: gate.checkedFiles,
        assetFileCount: limits.fileCount,
      };
    }

    console.log(JSON.stringify({
      ok: verification.ok,
      mode: command,
      releaseId,
      manifestPath,
      shardManifestPath: split.manifestPath,
      totalLength: split.manifest.totalLength,
      shards: split.manifest.shards.map((s) => ({ order: s.order, filename: s.filename, offset: s.offset, length: s.length })),
      reassembledSha256: verification.reassembledSha256,
      publicBundle,
      floodScenarios: floodSummaries,
      priceCurrentStats: priceSummary?.currentStats ?? null,
      pricePriorStats: priceSummary?.priorStats ?? null,
      pricePointsStats: pricePointsSummary?.stats ?? null,
      poiSummaries: poiResult?.summaries ?? null,
      poiLandmarks: poiResult?.landmarks ?? null,
      livability: livabilitySummary
        ? { buildingCount: livabilitySummary.buildingCount, districtScores: livabilitySummary.districtScores }
        : null,
      addressIndex: addressStats,
    }, null, 2));
    if (!verification.ok) process.exitCode = 1;
    return;
  }

  if (command === 'split') {
    const [sourcePath, outputRootDir, releaseId, logicalFilename = 'taipei.pmtiles'] = args;
    if (!sourcePath || !outputRootDir || !releaseId) {
      console.error('用法：node scripts/assemble-release-assets.ts split <sourcePath> <outputRootDir> <releaseId> [logicalFilename]');
      process.exitCode = 1;
      return;
    }
    const sourceSha256 = await computeFileSha256(sourcePath);
    const split = await splitFileIntoShards({ sourcePath, outputRootDir, releaseId, logicalFilename });
    const verification = await verifyShardedAsset(split.manifestPath);
    const limits = await checkStaticAssetsDirectory(outputRootDir);
    const output = {
      ok: verification.ok && limits.ok && verification.reassembledSha256 === sourceSha256,
      sourceSha256,
      reassembledSha256: verification.reassembledSha256,
      hashMatchesOriginal: verification.reassembledSha256 === sourceSha256,
      totalLength: split.manifest.totalLength,
      shards: split.manifest.shards.map((s) => ({
        order: s.order,
        filename: s.filename,
        offset: s.offset,
        length: s.length,
        sha256: s.sha256,
        underLimit: s.length < SHARD_MAX_BYTES,
      })),
      assetLimits: {
        ok: limits.ok,
        fileCount: limits.fileCount,
        maxFileBytes: limits.maxFileBytes,
      },
      errors: verification.errors,
    };
    console.log(JSON.stringify(output, null, 2));
    if (!output.ok) process.exitCode = 1;
    return;
  }

  console.error('不支援的指令，請使用 local、public、local-newtaipei、public-newtaipei 或 split。');
  process.exitCode = 1;
}

if (process.argv[1] && import.meta.url === pathToFileURL(path.resolve(process.argv[1])).href) {
  await main();
}

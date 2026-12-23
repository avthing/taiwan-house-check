import { execFileSync } from 'node:child_process';
import { createHash } from 'node:crypto';
import { createReadStream } from 'node:fs';
import { access, copyFile, mkdir, readdir, readFile, rm, stat, writeFile } from 'node:fs/promises';
import path from 'node:path';
import { pathToFileURL } from 'node:url';
import { validateManifest } from '../worker/manifest.ts';
import { SHARD_MAX_BYTES, validateShardManifest } from '../worker/shard-manifest.ts';
import type { ShardEntry, ShardManifest } from '../worker/shard-manifest.ts';
import {
  DEFAULT_CURRENT_WINDOW,
  DEFAULT_PRIOR_WINDOW,
  parseCsvRecords,
  HSINCHU_CITY_DISTRICTS,
  HSINCHU_COUNTY_DISTRICTS,
  KAOHSIUNG_DISTRICTS,
  KEELUNG_DISTRICTS,
  NEWTAIPEI_DISTRICTS,
  TAICHUNG_DISTRICTS,
  TAINAN_DISTRICTS,
  TAOYUAN_DISTRICTS,
  generateSeasonalDistrictPriceFiles,
} from './aggregate-district-prices.ts';
import {
  HSINCHU_CITY_BBOX as HSINCHU_CITY_ADDRESS_BBOX,
  HSINCHU_CITY_DISTRICT_CODE_MAP,
  HSINCHU_COUNTY_ADDRESS_HEADER_NAMES,
  HSINCHU_COUNTY_BBOX as HSINCHU_COUNTY_ADDRESS_BBOX,
  HSINCHU_COUNTY_DISTRICT_CODE_MAP,
  KAOHSIUNG_BBOX as KAOHSIUNG_ADDRESS_BBOX,
  KAOHSIUNG_DISTRICT_CODE_MAP,
  NEWTAIPEI_ADDRESS_HEADER_NAMES,
  NEWTAIPEI_BBOX as NEWTAIPEI_ADDRESS_BBOX,
  NEWTAIPEI_DISTRICT_CODE_MAP,
  TAICHUNG_ADDRESS_HEADER_NAMES,
  TAICHUNG_BBOX as TAICHUNG_ADDRESS_BBOX,
  TAICHUNG_DISTRICT_CODE_MAP,
  TAIPEI_BBOX,
  TAINAN_ADDRESS_HEADER_NAMES,
  TAINAN_BBOX as TAINAN_ADDRESS_BBOX,
  TAINAN_DISTRICT_CODE_MAP,
  TAOYUAN_BBOX as TAOYUAN_ADDRESS_BBOX,
  TAOYUAN_DISTRICT_CODE_MAP,
  buildTaipeiAddressIndex,
} from './build-address-index.ts';
import type { AddressBbox, AddressIndexOptions } from './build-address-index.ts';
import { generateLivabilityScores } from './build-livability-scores.ts';
import {
  HSINCHU_CITY_BBOX,
  HSINCHU_COUNTY_BBOX,
  KAOHSIUNG_BBOX,
  KEELUNG_BBOX,
  NEWTAIPEI_BBOX as NEWTAIPEI_POI_BBOX,
  TAICHUNG_BBOX,
  TAINAN_BBOX as TAINAN_POI_BBOX,
  TAOYUAN_BBOX as TAOYUAN_POI_BBOX,
  generateTaipeiPoiLayers,
} from './build-poi-layers.ts';
import type { PoiCityBbox } from './build-poi-layers.ts';
import {
  HSINCHU_CITY_DISTRICT_SLUG_MAP,
  HSINCHU_COUNTY_DISTRICT_SLUG_MAP,
  KAOHSIUNG_DISTRICT_SLUG_MAP,
  NEWTAIPEI_DISTRICT_SLUG_MAP,
  TAICHUNG_DISTRICT_SLUG_MAP,
  TAINAN_DISTRICT_SLUG_MAP,
  TAOYUAN_DISTRICT_SLUG_MAP,
  generateLocalPricePoints,
} from './build-price-points.ts';
import { loadSchools } from './build-school-districts-io.ts';
import { writeSchoolZones } from './build-school-zones.ts';
import {
  HSINCHU_CITY_COUNTY_NAMES,
  HSINCHU_COUNTY_COUNTY_NAMES,
  KAOHSIUNG_COUNTY_NAMES,
  KEELUNG_COUNTY_NAMES,
  NEWTAIPEI_COUNTY_NAMES,
  TAICHUNG_COUNTY_NAMES,
  TAINAN_COUNTY_NAMES,
  TAOYUAN_COUNTY_NAMES,
} from './read-taipei-districts.ts';
import { getCityConfig } from '../src/cityConfig.ts';
import { checkStaticAssetsDirectory } from './check-assets.ts';
import { TAIPEI_FLOOD_SCENARIOS, convertFloodKmlDirectory } from './convert-flood-kml.ts';
import {
  GEN3_DEPTH_CLASS_MIN_CM,
  WRA_GEN3_FLOOD_SCENARIOS,
  convertWraGen3FloodZip,
} from './convert-flood-shp.ts';
import type { FloodShpConversionSummary } from './convert-flood-shp.ts';
import {
  convertDebrisFlowShpToGeoJson,
  convertFaultGeoJson,
  convertLiquefactionGeoJson,
  convertSensitiveShpToGeoJson,
  filterGeoJsonByBbox,
} from './convert-hazard-layers.ts';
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
/** 第三代淹水潛勢 SHP zip 於 data-incoming 的位置（八市，臺北除外）。 */
const GEN3_FLOOD_ZIP_BY_CITY: Readonly<Record<string, { incomingDir: string; zipFilename: string }>> = {
  newtaipei: { incomingDir: 'ntpc', zipFilename: 'NewTaipeiCity-SHP.zip' },
  taoyuan: { incomingDir: 'taoyuan', zipFilename: 'TaoyuanCity-SHP.zip' },
  taichung: { incomingDir: 'taichung', zipFilename: 'TaichungCity-SHP.zip' },
  tainan: { incomingDir: 'tainan', zipFilename: 'TainanCity-SHP.zip' },
  kaohsiung: { incomingDir: 'kaohsiung', zipFilename: 'KaohsiungCity-SHP.zip' },
  hsinchucity: { incomingDir: 'hsinchu-city', zipFilename: 'HsinchuCity-SHP.zip' },
  hsinchucounty: { incomingDir: 'hsinchu-county', zipFilename: 'HsinchuCounty-SHP.zip' },
  keelung: { incomingDir: 'keelung', zipFilename: 'KeelungCity-SHP.zip' },
};

/**
 * 將該市第三代淹水潛勢 SHP 轉為 GeoJSON 寫入 releaseDataDir。
 * zip 不存在時回傳 null（manifest 維持 unavailable，不假裝已取得）。
 */
async function stageGen3FloodLayers(
  cityId: string,
  releaseDataDir: string,
): Promise<FloodShpConversionSummary[] | null> {
  const entry = GEN3_FLOOD_ZIP_BY_CITY[cityId];
  if (!entry) return null;
  const zipPath = path.resolve('data-incoming', entry.incomingDir, 'flood', entry.zipFilename);
  try {
    await stat(zipPath);
  } catch {
    return null;
  }
  return convertWraGen3FloodZip({
    zipPath,
    outputDir: releaseDataDir,
    extractDir: path.resolve('data/cache/flood-gen3', cityId),
  });
}

/**
 * 自然災害分級檔組裝（2026-12-10 四災進評分）：
 * 原始檔放 data-incoming/hazards/（與淹水人工放置模式相同），組裝時轉換寫入 releaseDataDir 根目錄：
 * - fault-2021.geojson（全臺，地質雲 API）→ 依城市 bbox 裁切為 hazard-fault.geojson
 * - liquefaction-2026.geojson（全臺，ArcGIS 服務）→ 依城市 bbox 裁切為 hazard-liquefaction.geojson
 * - debris-flow/（J25／J73 全臺 SHP；沙箱連不上 data.moa.gov.tw，須由瀏覽器下載放置）
 *   → 轉換時逐筆依 bbox 過濾、依 Risk 分組為 hazard-debrisflow.geojson
 * - sensitive/<city>/（每區 SHP；新竹縣市共用同一檔）→ hazard-sensitive.geojson
 * 來源缺失時該檔缺席、manifest 標 unavailable＋reason code，絕不假裝取得；
 * build-livability-scores 讀到缺檔時該災害以未提供處理（明細標「無資料」）。
 */
const HAZARD_FAULT_FILENAME = 'hazard-fault.geojson';
const HAZARD_LIQUEFACTION_FILENAME = 'hazard-liquefaction.geojson';
const HAZARD_DEBRISFLOW_FILENAME = 'hazard-debrisflow.geojson';
const HAZARD_SENSITIVE_FILENAME = 'hazard-sensitive.geojson';

/** 敏感區原始檔目錄（每區一檔；新竹縣市共用同一檔，覆蓋新竹市＋新竹縣）。 */
const HAZARD_SENSITIVE_DIR_BY_CITY: Record<string, string> = {
  taipei: 'taipei',
  newtaipei: 'newtaipei',
  keelung: 'keelung',
  taoyuan: 'taoyuan',
  hsinchucity: 'hsinchu',
  hsinchucounty: 'hsinchu',
  taichung: 'taichung',
  tainan: 'tainan',
  kaohsiung: 'kaohsiung',
};

export type HazardLayerStaging = {
  fault: boolean;
  liquefaction: boolean;
  debrisFlow: boolean;
  sensitive: boolean;
  /** 土石流來源年度與資料集編號（J25＝114 年度、J73＝115 年度；供 manifest 來源標示）。 */
  debrisFlowMeta?: { sourceYear: string; sourceId: string };
  summaries: {
    fault?: { featureCount: number; bytes: number };
    liquefaction?: { featureCount: number; bytes: number };
    debrisFlow?: { recordCount: number; polygonCount: number; bytes: number };
    sensitive?: { recordCount: number; polygonCount: number; bytes: number };
  };
};

/** 在目錄內找第一個 SHP（檔名含中文，以副檔名尋檔；prefer 命中者優先，例如 J25／J73；遞迴至多 3 層，因解壓常多一層子目錄）。 */
async function findFirstShp(dir: string, prefer?: RegExp): Promise<string | null> {
  const found: string[] = [];
  const walk = async (current: string, depth: number): Promise<void> => {
    let entries: { name: string; isDirectory: () => boolean }[];
    try {
      entries = await readdir(current, { withFileTypes: true });
    } catch {
      return;
    }
    for (const entry of entries) {
      const full = path.join(current, entry.name);
      if (entry.isDirectory()) {
        if (depth < 3) await walk(full, depth + 1);
      } else if (/\.shp$/i.test(entry.name)) {
        found.push(full);
      }
    }
  };
  await walk(dir, 0);
  found.sort();
  if (found.length === 0) return null;
  const preferred = prefer ? found.find((f) => prefer.test(path.basename(f))) : undefined;
  return preferred ?? found[0];
}

async function readShpPair(shpPath: string): Promise<{ shpBuf: Buffer; dbfBuf: Buffer }> {
  const dbfPath = shpPath.replace(/\.shp$/i, '.dbf');
  // 不讀 .prj：實測高雄敏感區 SHP 的 .prj 誤標為 WGS84（MapInfo 匯出殘留），
  // 座標系以轉換器的座標量級驗證（assertTwd97MeterCoordinates）把關。
  const [shpBuf, dbfBuf] = await Promise.all([readFile(shpPath), readFile(dbfPath)]);
  return { shpBuf, dbfBuf };
}

export async function stageHazardLayers(
  cityId: string,
  bbox: [number, number, number, number],
  releaseDataDir: string,
): Promise<HazardLayerStaging> {
  const hazardsDir = path.resolve('data-incoming', 'hazards');
  const staging: HazardLayerStaging = { fault: false, liquefaction: false, debrisFlow: false, sensitive: false, summaries: {} };
  const writeGeoJson = async (filename: string, geojson: unknown): Promise<number> => {
    const serialized = JSON.stringify(geojson);
    await writeFile(path.join(releaseDataDir, filename), serialized, 'utf8');
    return Buffer.byteLength(serialized, 'utf8');
  };

  // 1. 活動斷層：全臺 GeoJSON → 依城市 bbox 裁切（圖元為個別線段，bbox 過濾有效）。
  const faultPath = path.join(hazardsDir, 'fault-2021.geojson');
  if (await pathExists(faultPath)) {
    const input = JSON.parse(await readFile(faultPath, 'utf8')) as unknown;
    const converted = convertFaultGeoJson(input);
    const clipped = filterGeoJsonByBbox(converted.geojson, bbox);
    const bytes = await writeGeoJson(HAZARD_FAULT_FILENAME, clipped);
    staging.fault = true;
    staging.summaries.fault = { featureCount: clipped.features.length, bytes };
  }

  // 2. 土壤液化：全臺 GeoJSON → 依城市 bbox 裁切（圖元為個別多邊形）。
  const liquefactionPath = path.join(hazardsDir, 'liquefaction-2026.geojson');
  if (await pathExists(liquefactionPath)) {
    const input = JSON.parse(await readFile(liquefactionPath, 'utf8')) as unknown;
    const converted = convertLiquefactionGeoJson(input);
    const clipped = filterGeoJsonByBbox(converted.geojson, bbox);
    const bytes = await writeGeoJson(HAZARD_LIQUEFACTION_FILENAME, clipped);
    staging.liquefaction = true;
    staging.summaries.liquefaction = { featureCount: clipped.features.length, bytes };
  }

  // 3. 土石流：全臺 SHP → 轉換時逐筆依 bbox 過濾後依 Risk 分組（分組後圖元為全國檔，bbox 過濾無效，故須在分組前過濾）。
  const debrisShp = await findFirstShp(path.join(hazardsDir, 'debris-flow'), /j2[35]|j7[23]/i);
  if (debrisShp) {
    const { shpBuf, dbfBuf } = await readShpPair(debrisShp);
    const isJ73 = /j73/i.test(path.basename(debrisShp));
    const sourceYear = isJ73 ? '115 年度' : '114 年度';
    const sourceId = isJ73 ? 'J73' : 'J25';
    const { geojson, summary } = convertDebrisFlowShpToGeoJson(shpBuf, dbfBuf, { sourceYear, clipBbox: bbox });
    const bytes = await writeGeoJson(HAZARD_DEBRISFLOW_FILENAME, geojson);
    staging.debrisFlow = true;
    staging.debrisFlowMeta = { sourceYear, sourceId };
    staging.summaries.debrisFlow = { recordCount: summary.recordCount, polygonCount: summary.polygonCount, bytes };
  }

  // 4. 地質敏感區：每區 SHP（已是分區檔，不需裁切；量測只查建物所在點，跨區圖元無害）。
  const sensitiveDirName = HAZARD_SENSITIVE_DIR_BY_CITY[cityId];
  if (sensitiveDirName) {
    const sensitiveShp = await findFirstShp(path.join(hazardsDir, 'sensitive', sensitiveDirName));
    if (sensitiveShp) {
      const { shpBuf, dbfBuf } = await readShpPair(sensitiveShp);
      const { geojson, summary } = convertSensitiveShpToGeoJson(shpBuf, dbfBuf);
      const bytes = await writeGeoJson(HAZARD_SENSITIVE_FILENAME, geojson);
      staging.sensitive = true;
      staging.summaries.sensitive = { recordCount: summary.recordCount, polygonCount: summary.polygonCount, bytes };
    }
  }

  return staging;
}

const HAZARD_SOURCE_FAULT: ManifestSource = {
  sourceName: '經濟部地質調查及礦業管理中心 地質雲 活動斷層分布圖',
  sourceUrl: 'https://www.geologycloud.tw/',
  licenseId: 'OGDL-Taiwan-1.0',
  licenseUrl: 'https://data.gov.tw/license',
  sourceUpdatedAt: '2021-01-01',
  sourceVersion: '2021',
};

const HAZARD_SOURCE_LIQUEFACTION: ManifestSource = {
  sourceName: '經濟部地質調查及礦業管理中心 土壤液化潛勢圖（第 3 版）',
  sourceUrl: 'https://data.gov.tw/dataset/28708',
  licenseId: 'OGDL-Taiwan-1.0',
  licenseUrl: 'https://data.gov.tw/license',
  sourceUpdatedAt: '2026-09-24',
  sourceVersion: '第 3 版（2026-09-24；未更新縣市沿用第 2 版）',
};

const HAZARD_SOURCE_SENSITIVE: ManifestSource = {
  sourceName: '經濟部地質調查及礦業管理中心 地質敏感區（山崩與地滑類）',
  sourceUrl: 'https://data.gov.tw/dataset/27744',
  licenseId: 'OGDL-Taiwan-1.0',
  licenseUrl: 'https://data.gov.tw/license',
  sourceUpdatedAt: '2021-07-01',
  sourceVersion: '110.7 修正公告',
};

function hazardDebrisFlowSource(meta?: { sourceYear: string; sourceId: string }): ManifestSource {
  const sourceYear = meta?.sourceYear ?? '114 年度';
  const sourceId = meta?.sourceId ?? 'J25';
  return {
    sourceName: '農業部農村發展及水土保持署 土石流潛勢溪流影響範圍圖',
    sourceUrl: `https://data.moa.gov.tw/open_detail.aspx?id=${sourceId}`,
    licenseId: 'OGDL-Taiwan-1.0',
    licenseUrl: 'https://data.gov.tw/license',
    sourceUpdatedAt: null,
    sourceVersion: `${sourceYear}（${sourceId}）`,
  };
}

/** 土石流／地質敏感區靜態圖層 manifest 條目（available／unavailable 兩態共用；三流程共用）。 */
function buildHazardStaticLayerEntry(options: {
  id: 'debris-flow' | 'landslide-sensitive-zone';
  title: string;
  releaseId: string;
  staged: boolean;
  filename: string;
  source: ManifestSource;
  importedAt: string;
  usageNotice: string;
  coverageArea: string;
  includedCategories: string[];
  excludedCategories: string[];
  notes: string;
  missingCode: string;
  missingMessage: string;
}) {
  return {
    id: options.id,
    title: options.title,
    group: 'geology',
    dataUrl: options.staged ? `/data/${options.releaseId}/${options.filename}` : null,
    status: options.staged ? 'available' : 'unavailable',
    reason: options.staged ? null : { code: options.missingCode, message: options.missingMessage },
    usageNotice: options.usageNotice,
    coverage: {
      area: options.coverageArea,
      includedCategories: options.includedCategories,
      excludedCategories: options.excludedCategories,
      notes: options.notes,
    },
    importedAt: options.staged ? options.importedAt : null,
    serviceType: options.staged ? 'static' : 'none',
    sources: [options.source],
  };
}

/**
 * district-score 圖層的災害計分說明文字（三流程共用）：
 * 已計入者寫進 usageNotice（與淹水共用上限 −20、1:25,000 初級精度非個案鑑定）；
 * 未取得者列入 excludedCategories，誠實標示未計分。
 */
function buildHazardManifestText(hazard: HazardLayerStaging | null): { usageNote: string; excludedCategories: string[] } {
  if (!hazard) {
    return {
      usageNote: '',
      excludedCategories: ['活動斷層／土壤液化／土石流／地質敏感區逐棟判定（災害圖資尚未取得，未計分）'],
    };
  }
  const counted: string[] = [];
  const missing: string[] = [];
  if (hazard.fault) counted.push('活動斷層（距斷層線距離）');
  else missing.push('活動斷層逐棟判定（圖資尚未取得，未計分）');
  if (hazard.liquefaction) counted.push('土壤液化（高／中／低潛勢）');
  else missing.push('土壤液化逐棟判定（圖資尚未取得，未計分）');
  if (hazard.debrisFlow) counted.push('土石流（影響範圍內 Risk 高／中／低）');
  else missing.push('土石流逐棟判定（原始檔尚未取得，未計分）');
  if (hazard.sensitive) counted.push('山崩與地滑地質敏感區（區內扣分）');
  else missing.push('地質敏感區逐棟判定（原始檔尚未取得，未計分）');
  return {
    usageNote: counted.length > 0
      ? `自然災害扣分已計入（${counted.join('、')}，與淹水共用上限 −20 分；圖資為 1:25,000 初級精度，僅供環境參考，非個案鑑定）。`
      : '',
    excludedCategories: missing,
  };
}

/** 第三代淹水圖層的 manifest 條目（available 版；文字口徑與臺北時雨量情境嚴格區分）。 */
function buildGen3FloodManifestEntry(options: {
  releaseId: string;
  cityName: string;
  importedAt: string;
  source: ManifestSource;
  summaries: readonly FloodShpConversionSummary[];
}) {
  const depthLevels = [...new Set(options.summaries.flatMap((s) => s.depthLevels))]
    .sort((a, b) => GEN3_DEPTH_CLASS_MIN_CM[a] - GEN3_DEPTH_CLASS_MIN_CM[b]);
  const totalAreaKm2 = Math.round(options.summaries.reduce((sum, s) => sum + s.floodedAreaKm2, 0) * 1000) / 1000;
  return {
    id: 'flood-potential',
    title: `${options.cityName}淹水潛勢圖`,
    group: 'flood',
    dataUrl: `/data/${options.releaseId}/${WRA_GEN3_FLOOD_SCENARIOS[0].outputFilename}`,
    status: 'available',
    reason: null,
    usageNotice: '本資料依水災潛勢資料公開辦法僅供防救災，不可作土地使用管制判定。水利署第三代淹水潛勢以累積雨量情境（6／12／24 小時）與 0.3 m 起深度級距呈現，與臺北市時雨量情境不同，兩者不可混用。',
    coverage: {
      area: `${options.cityName}全區（水利署第三代淹水潛勢圖）`,
      includedCategories: [
        '24 小時累積雨量 200／350／500／650 mm 四種情境',
        ...depthLevels.map((d) => `淹水深度 ${d} 公尺`),
      ],
      excludedCategories: [
        '6 小時與 12 小時定量降雨情境（本版未收錄，避免不同時距情境混用）',
        '0.3 公尺以下淹水範圍（官方圖例未標示；SHP 中為涵蓋模式流域的淺淹殘餘面，不具建物層級鑑別力）',
      ],
      notes: `四情境合計淹水面積（深度 0.3 公尺以上）約 ${totalAreaKm2} 平方公里。情境定義為 24 小時累積雨量，與臺北市時雨量（mm/h）情境不同，不可直接互比。`,
    },
    importedAt: options.importedAt,
    serviceType: 'static',
    sources: [options.source],
    scenarios: WRA_GEN3_FLOOD_SCENARIOS.map((s) => ({
      id: s.id,
      label: s.label,
      unit: s.unit,
      dataUrl: `/data/${options.releaseId}/${s.outputFilename}`,
    })),
  };
}

/**
 * 生活設施補充圖層（2026-12-09 B 案：警察／消防、停車場、台鐵／高鐵、轉運站、交流道、學校、藥局、
 * 圖書館、郵局、運動）共用 manifest 條目產生器：九市結構一致，僅城市名、筆數與來源物件不同。
 * 多數僅呈現不計分；台鐵／高鐵／轉運站供交通分加分量測（2026-12-11 六運具全計入），
 * 其 usageNotice 明示計分方式與收錄範圍，不可沿用「僅呈現」文案。
 */
function buildOsmAmenityLayerEntries(options: {
  releaseId: string;
  cityName: string;
  importedAt: string | null;
  poiSummaryById: Map<string, { taipeiCount: number; rawCount: number }>;
  osmSource: ManifestSource;
}) {
  const { releaseId, cityName, importedAt, poiSummaryById, osmSource } = options;
  const defs: ReadonlyArray<{
    id: string;
    title: string;
    group: string;
    filename: string;
    area: string;
    included: readonly string[];
    excluded: readonly string[];
    unit: string;
    missingMessage: string;
    usageNotice?: string;
  }> = [
    {
      id: 'poi-public-safety', title: '警察局與消防局', group: 'living', filename: 'public-safety.geojson',
      area: '警察局與消防局', included: ['警察局（分局／派出所）', '消防局（消防分隊）'],
      excluded: ['私人聯絡資訊'], unit: '處',
      missingMessage: '本機尚未抽取警察／消防點位。',
    },
    {
      id: 'poi-parking', title: '停車場', group: 'transit', filename: 'parking.geojson',
      area: '公眾可停之停車場', included: ['公眾可停停車場（OSM amenity=parking）'],
      excluded: ['私人／顧客專用／禁止停車（OSM access=private／customers／no／permit／residents）', '私人聯絡資訊'],
      unit: '處',
      missingMessage: '本機尚未抽取停車場點位。',
      usageNotice: '僅收錄公眾可停之停車場：OSM access 標記為私人、顧客專用或禁止者已排除，未標記者依 OSM 慣例視為公眾可停。收費與營業狀態以現場公告為準。© OpenStreetMap contributors。僅呈現，不計入環境評分。',
    },
    {
      id: 'poi-rail-stations', title: '火車站與高鐵站', group: 'transit', filename: 'rail-stations.geojson',
      area: '台鐵車站與高鐵站', included: ['台鐵車站（含招呼站）', '高鐵站'],
      excluded: ['捷運／輕軌站（另有捷運圖層）', '林業鐵路／糖業鐵路／觀光車站', '未標示營運系統之車站'],
      unit: '站',
      missingMessage: '本機尚未抽取台鐵／高鐵站點位。',
      usageNotice: '台鐵站與高鐵站計入交通分加分（台鐵 ≤500m +10、≤1000m +5；高鐵 ≤500m +5、≤1000m +2，疊加封頂 100）。僅計所屬縣市境內站點，跨縣市邊界鄰近站點未計入。© OpenStreetMap contributors。覆蓋不完整，缺漏處不代表不存在。',
    },
    {
      id: 'poi-transfer-stations', title: '轉運站', group: 'transit', filename: 'transfer-stations.geojson',
      area: '公路客運轉運站與客運總站／場站', included: ['轉運站／客運總站（OSM amenity=bus_station）'],
      excluded: ['一般公車站牌（另有公車站牌圖層）'],
      unit: '站',
      missingMessage: '本機尚未抽取轉運站點位。',
      usageNotice: '轉運站／客運總站計入交通分加分（≤500m +10、≤1000m +5，與台鐵同級，疊加封頂 100）。收錄範圍為 OpenStreetMap amenity=bus_station 標記之站體（含客運總站／場站，非僅名稱含「轉運」者），登錄不完整（三鶯、鳳山、南港轉運站東站、平實、民生、仁德、善化等未登錄），缺漏處不代表不存在；僅計所屬縣市境內站點。© OpenStreetMap contributors。',
    },
    {
      id: 'poi-interchanges', title: '交流道', group: 'transit', filename: 'interchanges.geojson',
      area: '國道與快速道路交流道', included: ['國道交流道', '快速道路交流道（出口編號併入名稱）'],
      excluded: ['無名稱且無出口編號之節點', '快速道路路線本身（底圖已呈現）'],
      unit: '處',
      missingMessage: '本機尚未抽取交流道點位。',
    },
    {
      id: 'poi-schools', title: '學校與幼兒園', group: 'living', filename: 'schools.geojson',
      area: '學校與幼兒園', included: ['學校（各級學校）', '幼兒園'],
      excluded: ['私人聯絡資訊'], unit: '所',
      missingMessage: '本機尚未抽取學校點位。',
    },
    {
      id: 'poi-pharmacy', title: '藥局', group: 'living', filename: 'pharmacy.geojson',
      area: '藥局', included: ['藥局（含健保特約藥局）'],
      excluded: ['私人聯絡資訊'], unit: '家',
      missingMessage: '本機尚未抽取藥局點位。',
    },
    {
      id: 'poi-library', title: '圖書館', group: 'living', filename: 'library.geojson',
      area: '圖書館', included: ['公共圖書館與分館'],
      excluded: ['私人聯絡資訊'], unit: '館',
      missingMessage: '本機尚未抽取圖書館點位。',
    },
    {
      id: 'poi-post-office', title: '郵局', group: 'living', filename: 'post-office.geojson',
      area: '郵局', included: ['中華郵政郵局'],
      excluded: ['私人聯絡資訊'], unit: '局',
      missingMessage: '本機尚未抽取郵局點位。',
    },
    {
      id: 'poi-sports', title: '運動中心與健身房', group: 'living', filename: 'sports.geojson',
      area: '運動中心與健身房', included: ['運動中心', '健身房'],
      excluded: ['私人聯絡資訊'], unit: '處',
      missingMessage: '本機尚未抽取運動設施點位。',
    },
  ];
  return defs.map((def) => {
    const summary = poiSummaryById.get(def.id);
    const has = Boolean(summary);
    return {
      id: def.id,
      title: def.title,
      group: def.group,
      dataUrl: has ? `/data/${releaseId}/poi/${def.filename}` : null,
      status: has ? 'available' : 'unavailable',
      reason: has ? null : { code: 'missing-poi-raw', message: def.missingMessage },
      usageNotice: def.usageNotice ?? '設施位置僅供參考，營業狀態以各業者與主管機關公告為準。© OpenStreetMap contributors。覆蓋不完整，缺漏處不代表不存在。本圖層僅呈現，不計入環境評分。',
      coverage: {
        area: `${cityName}範圍內之${def.area}`,
        includedCategories: [...def.included],
        excludedCategories: [...def.excluded],
        notes: has ? `收錄${cityName}內 ${summary!.taipeiCount} ${def.unit}。` : null,
      },
      importedAt: has ? importedAt : null,
      serviceType: has ? 'static' : 'none',
      sources: [osmSource],
    };
  });
}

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
      schools: await loadSchools('newtaipei'),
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
  // 生活設施補充檔（Geofabrik PBF 擷取，2026-12-09）：九個圖層（警察／消防、停車場、台鐵／高鐵站、
  // 交流道、學校／幼兒園、藥局、圖書館、郵局、運動中心／健身房）的唯一來源；缺失時該批圖層整批
  // unavailable，其中學校與藥局為條件找房的設施條件。原始檔在時補進 staging；不在時由
  // build-poi-layers 在生成時告警（2026-12-10 九市重建即因此漏掉學校圖層）。
  const amenitiesSupplement = await resolveFirstExistingPath([
    'data/raw/poi/2026-12-07/amenities-supplement.geojson',
  ]);
  if (amenitiesSupplement) {
    await copyFile(amenitiesSupplement, path.join(poiStagingDir, 'amenities-supplement.geojson'));
  }
  // 轉運站補充檔（OSM amenity=bus_station＋public_transport=station 補漏，2026-12-11 擷取）：
  // poi-transfer-stations 圖層與交通分轉運站加分的唯一來源；缺檔時 build-poi-layers 告警。
  const busStationsSupplement = await resolveFirstExistingPath([
    'data/raw/poi/2026-12-07/bus-stations-supplement.geojson',
  ]);
  if (busStationsSupplement) {
    await copyFile(busStationsSupplement, path.join(poiStagingDir, 'bus-stations-supplement.geojson'));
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

  // 4.5 淹水潛勢圖層（水利署第三代 SHP，2026-12-09 取得；轉檔寫入 releaseDataDir 根目錄）
  const floodSummaries = await stageGen3FloodLayers('newtaipei', releaseDataDir);

  // 4.6 自然災害分級圖層（2026-12-10 四災進評分；斷層／液化裁切、土石流逐筆過濾、敏感區分區檔）
  const hazardLayers = await stageHazardLayers(
    'newtaipei',
    [NEWTAIPEI_POI_BBOX.minLng, NEWTAIPEI_POI_BBOX.minLat, NEWTAIPEI_POI_BBOX.maxLng, NEWTAIPEI_POI_BBOX.maxLat],
    releaseDataDir,
  );

  // 5. 生活機能評分（沿用臺北定稿公式與門檻；第三代淹水情境接入扣分，情境定義與臺北不同、標示未計分改為已計分）
  const livabilitySummary = pricePointsSummary && poiResult && priceSummary
    ? await generateLivabilityScores({
      releaseDataDir,
      pricePointsDir: ntpcPricePointsDir,
      boundariesFilename: 'newtaipei-districts.geojson',
      includeFlood: floodSummaries !== null,
      floodScenarios: WRA_GEN3_FLOOD_SCENARIOS,
      hazardUpdatedAt: null,
      cityId: 'newtaipei',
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

  // 學區圖層（#98）
  const schoolZones = await writeSchoolZones({
    releaseDataDir,
    releaseId,
    cityName: '新北市',
    doorplatePath: addressCsvPath,
    lookupOptions: ntpcLookupOptions,
    schools: hasAddressRaw ? await loadSchools('newtaipei') : undefined,
    addressSource: ntpcAddressSource,
  });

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
    floodSummaries
      ? buildGen3FloodManifestEntry({
        releaseId,
        cityName: '新北市',
        importedAt: '2026-12-09T00:00:00+08:00',
        source: {
          sourceName: '經濟部水利署 淹水潛勢圖資（資料集 25766）',
          sourceUrl: 'https://data.gov.tw/dataset/25766',
          licenseId: 'OGDL-Taiwan-1.0',
          licenseUrl: 'https://data.gov.tw/license',
          sourceUpdatedAt: null,
          sourceVersion: '第三代',
        },
        summaries: floodSummaries,
      })
      : {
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
      scoringDataUrl: hazardLayers.fault ? `/data/${releaseId}/${HAZARD_FAULT_FILENAME}` : null,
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
      scoringDataUrl: hazardLayers.liquefaction ? `/data/${releaseId}/${HAZARD_LIQUEFACTION_FILENAME}` : null,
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
    buildHazardStaticLayerEntry({
      id: 'debris-flow',
      title: '土石流潛勢溪流影響範圍',
      releaseId,
      staged: hazardLayers.debrisFlow,
      filename: HAZARD_DEBRISFLOW_FILENAME,
      source: hazardDebrisFlowSource(hazardLayers.debrisFlowMeta),
      importedAt: '2026-12-08T00:00:00+08:00',
      usageNotice: '本資料為土石流潛勢溪流影響範圍，僅供環境參考與防災概覽，不可用於個案鑑定；落在影響範圍內依 Risk 高／中／低扣分，範圍外為無此風險。',
      coverageArea: '新北市全區土石流潛勢溪流影響範圍',
      includedCategories: ['Risk 高（紅）', 'Risk 中（橙）', 'Risk 低（黃）'],
      excludedCategories: ['影響範圍外之建物（無此風險，不扣分）'],
      notes: `農業部農村發展及水土保持署土石流潛勢溪流影響範圍圖（${hazardLayers.debrisFlowMeta?.sourceYear ?? '114 年度'}）。`,
      missingCode: 'ntpc-debris-flow-shp-not-downloaded',
      missingMessage: '土石流潛勢溪流影響範圍 SHP 尚未取得（data.moa.gov.tw 沙箱無法連線，待瀏覽器下載放置），暫不提供此圖層與逐棟計分。',
    }),
    buildHazardStaticLayerEntry({
      id: 'landslide-sensitive-zone',
      title: '山崩與地滑地質敏感區',
      releaseId,
      staged: hazardLayers.sensitive,
      filename: HAZARD_SENSITIVE_FILENAME,
      source: HAZARD_SOURCE_SENSITIVE,
      importedAt: '2026-12-08T00:00:00+08:00',
      usageNotice: '本資料為依法公告之地質敏感區（山崩與地滑類），僅供環境參考，實際法定範圍與基地調查規定請以經濟部公告為準；區內建物扣分，區外不扣分。',
      coverageArea: '新北市全區山崩與地滑地質敏感區',
      includedCategories: ['山崩與地滑地質敏感區'],
      excludedCategories: ['敏感區範圍外之建物（無此風險，不扣分）'],
      notes: '經濟部地質調查及礦業管理中心地質敏感區（山崩與地滑類），110.7 修正公告。',
      missingCode: 'ntpc-sensitive-shp-not-downloaded',
      missingMessage: '山崩與地滑地質敏感區 SHP 尚未取得，暫不提供此圖層與逐棟計分。',
    }),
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
      usageNotice: `各行政區逐棟環境參考分數之平均，僅供環境概覽參考；分數依公開公式計算（交通、生活機能、醫療、公園加權，嫌惡設施扣分），不是房價預測，也不是適居與否的結論。${floodSummaries ? '新北市淹水扣分已計入（水利署第三代淹水潛勢 24 小時 200／350／500／650mm 情境、深度 0.3m 以上）。' : '新北市淹水潛勢原始檔尚未取得，淹水扣分未計入。'}${buildHazardManifestText(hazardLayers).usageNote}`,
      coverage: {
        area: '新北市 29 行政區',
        includedCategories: ['行政區逐棟參考分數平均（交通／生活機能／醫療／公園／嫌惡設施扣分）'],
        excludedCategories: [
          ...(floodSummaries ? [] : ['淹水扣分（原始檔未取得，未計分）']),
          ...buildHazardManifestText(hazardLayers).excludedCategories,
        ],
        notes: livabilitySummary
          ? `以近 4 季 ${livabilitySummary.buildingCount.toLocaleString('zh-TW')} 棟逐棟建物評分平均；公式與門檻沿用臺北市定稿版，見 src/livabilityScore.ts。`
          : null,
      },
      importedAt: livabilitySummary ? '2026-12-08T00:00:00+08:00' : null,
      serviceType: livabilitySummary ? 'static' : 'none',
      sources: [moi18703Source, osmSource],
    },
    ...schoolZones.layers,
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
      title: '嫌惡設施（變電所、電塔、殯葬、廢棄物、污水等）',
      group: 'nimby',
      dataUrl: poiSummaryById.has('poi-nimby-facilities') ? `/data/${releaseId}/poi/nimby-facilities.geojson` : null,
      status: poiSummaryById.has('poi-nimby-facilities') ? 'available' : 'unavailable',
      reason: poiSummaryById.has('poi-nimby-facilities') ? null : { code: 'missing-poi-raw', message: '本機尚未抽取鄰避設施點位。' },
      usageNotice: '設施位置僅供參考，是否構成困擾因人而異。© OpenStreetMap contributors。覆蓋不完整，缺漏處不代表不存在。',
      coverage: {
        area: '新北市範圍內之變電所、高壓電塔、殯葬設施、納骨塔、焚化／廢棄物場、垃圾掩埋場、污水處理廠、瓦斯儲槽／整壓站、寺廟／宮廟、矯正機關與機場',
        includedCategories: ['變電所', '高壓電塔', '殯葬設施（殯儀館／公墓等）', '納骨塔', '焚化／廢棄物場', '垃圾掩埋場', '污水處理廠', '瓦斯儲槽／整壓站', '寺廟／宮廟（是否計分由使用者設定決定，預設不計分）', '矯正機關（僅呈現不計分）', '機場（僅呈現不計分）'],
        excludedCategories: ['土壤及地下水污染場址（8817 需金鑰未納入）', '行動通信基地台（NCC 不開放精確座標）', '特種行業（無合法公開清冊）', '私人聯絡資訊'],
        notes: poiSummaryById.has('poi-nimby-facilities') ? `收錄新北市內 ${poiSummaryById.get('poi-nimby-facilities')!.taipeiCount} 處設施。` : null,
      },
      importedAt: poiSummaryById.has('poi-nimby-facilities') ? '2026-12-08T00:00:00+08:00' : null,
      serviceType: poiSummaryById.has('poi-nimby-facilities') ? 'static' : 'none',
      sources: [osmSource],
    },
    ...buildOsmAmenityLayerEntries({
      releaseId,
      cityName: '新北市',
      importedAt: '2026-12-09T00:00:00+08:00',
      poiSummaryById,
      osmSource,
    }),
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
    flood: floodSummaries,
    addressIndex: addressStats,
  }, null, 2));
  if (!verification.ok) process.exitCode = 1;
}

// ---------------------------------------------------------------------------
// 七市通用組裝（multi-city-rollout 第二批：桃園、臺中、臺南、高雄、新竹市、新竹縣、基隆）
// 比照 assembleNewTaipei 的管線與 manifest 結構，差異全部收斂在 GenericCityDescriptor：
// 有門牌檔的城市（臺南、桃園）才產門牌搜尋、逐棟成交與評分；其餘城市照新北模式標 unavailable。
// ---------------------------------------------------------------------------

type ManifestSource = {
  sourceName: string | null;
  sourceUrl: string | null;
  licenseId: string | null;
  licenseUrl: string | null;
  sourceUpdatedAt: string | null;
  sourceVersion: string | null;
};

type GenericCityDescriptor = {
  cityId: string;
  districts: readonly string[];
  countyNames: readonly string[];
  /** 18703 季檔內的縣市 CSV 檔名（如臺南 d_lvr_land_a.csv）。 */
  csvFilename: string;
  poiBbox: PoiCityBbox;
  /** 新竹市專用：實價不分區，區界合併為單一 feature 的名稱。 */
  mergedBoundaryName?: string;
  /** 門牌資料年代／覆蓋限制說明（臺中 110 年版命中率降級標示），附加於逐棟／評分／搜尋圖層說明。 */
  hitRateNote?: string;
  boundaryAreaLabel: string;
  address?: {
    csvPath: string;
    districtCodeMap: Readonly<Record<string, string>>;
    bbox: AddressBbox;
    headerNames?: AddressIndexOptions['headerNames'];
    sourceLabel: string;
    source: ManifestSource;
    indexVersion: string;
    spotCheck: { district: string; normRoad: string; suffix: string; cityName: string } | null;
    slugMap: Readonly<Record<string, string>>;
    /** CSV 檔案編碼（新竹縣為 Big5）。 */
    encoding?: string;
    /** 額外合併的同格式 CSV（新竹市三檔）。 */
    extraCsvPaths?: readonly string[];
    /** 單一「地址」欄格式（新竹市）。 */
    fullAddressColumn?: boolean;
    /** 欄位標記編碼（新竹縣 I／G／H 代號）。 */
    markerEncoding?: 'hsinchu-county';
  };
  /** 無門牌檔城市在 address-search 圖層標示的預定來源名稱（僅描述，不宣稱已取得）。 */
  addressUnavailableSourceName: string;
  /** YouBike 圖層來源；null 表示系統未開辦（基隆）。 */
  youbikeSource: ManifestSource | null;
  mrt:
    | { mode: 'taoyuan-xml'; source: ManifestSource }
    | {
      mode: 'tdx-exit';
      source: ManifestSource;
      reasonMessage: string;
      usageNotice: string;
      area: string;
      included: string[];
      excluded: string[];
      notes: string | null;
    }
    | {
      mode: 'skip';
      reasonCode: string;
      reasonMessage: string;
      usageNotice: string;
      area: string;
      included: string[];
      excluded: string[];
      notes: string | null;
    };
  parks: {
    format: 'osm' | 'geocode-osm-merge';
    staging: 'tainan-csv' | 'taoyuan-csv' | null;
    file: string | null;
    sourceLabel: string;
    sources: ManifestSource[];
    usageNotice: string;
    area: string;
    included: string[];
    excluded: string[];
  };
  wms: {
    fault: {
      status: 'available' | 'degraded';
      reason: { code: string; message: string } | null;
      usageNotice: string;
      area: string;
      notes: string;
    };
    sensitive: {
      status: 'available' | 'degraded';
      reason: { code: string; message: string } | null;
      area: string;
      notes: string;
    };
    liquefaction: { area: string; notes: string };
  };
};

const GENERIC_IMPORTED_AT = '2026-12-09T00:00:00+08:00';

const genericSource7441: ManifestSource = {
  sourceName: '內政部國土測繪中心 鄉鎮市區界線（資料集 7441）',
  sourceUrl: 'https://data.gov.tw/dataset/7441',
  licenseId: 'OGDL-Taiwan-1.0',
  licenseUrl: 'https://data.gov.tw/license',
  sourceUpdatedAt: '2025-03-18',
  sourceVersion: '1140318',
};

const genericSource18703: ManifestSource = {
  sourceName: '內政部不動產交易實價查詢服務網（歷史季別批次開放下載，資料集 18703）',
  sourceUrl: 'https://data.gov.tw/dataset/18703',
  licenseId: 'OGDL-Taiwan-1.0',
  licenseUrl: 'https://data.gov.tw/license',
  sourceUpdatedAt: '2026-12-07',
  sourceVersion: `${DEFAULT_CURRENT_WINDOW.seasons.join(',')} / ${DEFAULT_PRIOR_WINDOW.seasons.join(',')}`,
};

const genericSourceOsm: ManifestSource = {
  sourceName: 'OpenStreetMap contributors / Protomaps',
  sourceUrl: 'https://www.openstreetmap.org/copyright',
  licenseId: 'ODbL-1.0',
  licenseUrl: 'https://opendatacommons.org/licenses/odbl/1-0/',
  sourceUpdatedAt: '2026-12-06',
  sourceVersion: '20261206',
};

const genericSourceTdxTmrt: ManifestSource = {
  sourceName: '交通部運輸資料流通服務（TDX）臺中捷運出入口',
  sourceUrl: 'https://tdx.transportdata.tw/',
  licenseId: 'OGDL-Taiwan-1.0',
  licenseUrl: 'https://data.gov.tw/license',
  sourceUpdatedAt: '2026-12-09',
  sourceVersion: '20261209',
};

const genericSourceTdxKrtc: ManifestSource = {
  sourceName: '交通部運輸資料流通服務（TDX）高雄捷運出入口',
  sourceUrl: 'https://tdx.transportdata.tw/',
  licenseId: 'OGDL-Taiwan-1.0',
  licenseUrl: 'https://data.gov.tw/license',
  sourceUpdatedAt: '2026-12-09',
  sourceVersion: '20261209',
};

const genericSourceCpc: ManifestSource = {
  sourceName: '台灣中油股份有限公司（資料集 6065、16834）',
  sourceUrl: 'https://data.gov.tw/dataset/6065',
  licenseId: 'OGDL-Taiwan-1.0',
  licenseUrl: 'https://data.gov.tw/license',
  sourceUpdatedAt: '2026-12-07',
  sourceVersion: '2026-12-07',
};

const genericSourceYoubikeFeed: ManifestSource = {
  sourceName: '微笑單車股份有限公司（YouBike 官方統一站點 feed，依縣市切分）',
  sourceUrl: 'https://www.youbike.com.tw/',
  licenseId: 'OGDL-Taiwan-1.0',
  licenseUrl: 'https://data.gov.tw/license',
  sourceUpdatedAt: '2026-12-08',
  sourceVersion: '2026-12-08',
};

const genericSourceFlood: ManifestSource = {
  sourceName: '經濟部水利署 淹水潛勢圖資（資料集 25766）',
  sourceUrl: 'https://data.gov.tw/dataset/25766',
  licenseId: 'OGDL-Taiwan-1.0',
  licenseUrl: 'https://data.gov.tw/license',
  sourceUpdatedAt: null,
  sourceVersion: '第三代',
};

const genericSourceFault: ManifestSource = {
  sourceName: '經濟部地質調查及礦業管理中心（資料集 5976 / WMS）',
  sourceUrl: 'https://data.gov.tw/dataset/5976',
  licenseId: 'OGDL-Taiwan-1.0',
  licenseUrl: 'https://data.gov.tw/license',
  sourceUpdatedAt: '2021-01-01',
  sourceVersion: '2021',
};

const genericSourceSensitive: ManifestSource = {
  sourceName: '經濟部地質調查及礦業管理中心（WMS）',
  sourceUrl: 'https://geomap.gsmma.gov.tw/mapguide/mapagent/mapagent.fcgi?SERVICE=WMS&VERSION=1.3.0&REQUEST=GetCapabilities',
  licenseId: 'OGDL-Taiwan-1.0',
  licenseUrl: 'https://data.gov.tw/license',
  sourceUpdatedAt: null,
  sourceVersion: 'WMS 1.3.0',
};

const genericSourceLiquefaction: ManifestSource = {
  sourceName: '經濟部地質調查及礦業管理中心（資料集 28708 / WMS）',
  sourceUrl: 'https://data.gov.tw/dataset/28708',
  licenseId: 'OGDL-Taiwan-1.0',
  licenseUrl: 'https://data.gov.tw/license',
  sourceUpdatedAt: '2021-01-01',
  sourceVersion: '2021',
};

/** 臺南公園官方 CSV（公園名稱／所在轄區／座落位置）轉為地理編碼用的 {name, area, address} JSON。 */
async function stageTainanParks(stagingDir: string): Promise<void> {
  const text = await readFile(path.resolve('data-incoming/tainan/parks/tainan-parks-2023.csv'), 'utf8');
  const rows = parseCsvRecords(text.replace(/^\uFEFF/, ''));
  const header = rows[0] ?? [];
  const iName = header.indexOf('公園名稱');
  const iArea = header.indexOf('所在轄區');
  const iAddr = header.indexOf('座落位置');
  const parks = rows.slice(1)
    .filter((r) => (r[iName] ?? '').trim())
    .map((r) => ({
      name: (r[iName] ?? '').trim(),
      area: (r[iArea] ?? '').trim(),
      address: (r[iAddr] ?? '').trim(),
    }));
  await writeFile(path.join(stagingDir, 'tainan-parks.json'), JSON.stringify(parks), 'utf8');
}

/** 桃園公園官方 CSV（埤塘 10 筆＋特色 45 筆；區域／公園名稱／地址）轉為地理編碼用的 {name, area, address} JSON。 */
async function stageTaoyuanParks(stagingDir: string): Promise<void> {
  const parks: Array<{ name: string; area: string; address: string }> = [];
  for (const filename of ['taoyuan-parks-pond.csv', 'taoyuan-parks-featured.csv']) {
    const text = await readFile(path.resolve(`data-incoming/taoyuan/parks/${filename}`), 'utf8');
    const rows = parseCsvRecords(text.replace(/^\uFEFF/, ''));
    const header = rows[0] ?? [];
    const iName = header.indexOf('公園名稱');
    const iArea = header.indexOf('區域');
    const iAddr = header.indexOf('地址');
    for (const r of rows.slice(1)) {
      const name = (r[iName] ?? '').trim();
      if (!name) continue;
      parks.push({ name, area: (r[iArea] ?? '').trim(), address: (r[iAddr] ?? '').trim() });
    }
  }
  await writeFile(path.join(stagingDir, 'taoyuan-parks.json'), JSON.stringify(parks), 'utf8');
}

const GENERIC_CITY_DESCRIPTORS: Record<string, GenericCityDescriptor> = {
  taoyuan: {
    cityId: 'taoyuan',
    districts: TAOYUAN_DISTRICTS,
    countyNames: TAOYUAN_COUNTY_NAMES,
    csvFilename: 'h_lvr_land_a.csv',
    poiBbox: TAOYUAN_POI_BBOX,
    boundaryAreaLabel: '桃園市 13 行政區',
    address: {
      csvPath: 'data-incoming/taoyuan/address/taoyuan-address-11510.csv',
      districtCodeMap: TAOYUAN_DISTRICT_CODE_MAP,
      bbox: TAOYUAN_ADDRESS_BBOX,
      sourceLabel: '桃園市政府民政局 桃園市門牌位置資料（115 年 10 月月快照）',
      source: {
        sourceName: '桃園市政府民政局 桃園市門牌位置資料',
        sourceUrl: 'https://data.gov.tw/dataset/28619',
        licenseId: 'OGDL-Taiwan-1.0',
        licenseUrl: 'https://data.gov.tw/license',
        sourceUpdatedAt: '2026-12-08',
        sourceVersion: '20261209',
      },
      indexVersion: '20261209',
      spotCheck: { district: '桃園區', normRoad: '縣府路', suffix: '1號', cityName: '桃園市' },
      slugMap: TAOYUAN_DISTRICT_SLUG_MAP,
    },
    addressUnavailableSourceName: '桃園市政府民政局 桃園市門牌位置資料',
    youbikeSource: genericSourceYoubikeFeed,
    mrt: {
      mode: 'taoyuan-xml',
      source: {
        sourceName: '桃園大眾捷運股份有限公司（站出口開放資料 XML，2018 年版）',
        sourceUrl: 'https://www.tymetro.com.tw/',
        licenseId: 'OGDL-Taiwan-1.0',
        licenseUrl: 'https://data.gov.tw/license',
        sourceUpdatedAt: '2018-12-04',
        sourceVersion: '2018-12-04',
      },
    },
    parks: {
      format: 'geocode-osm-merge',
      staging: 'taoyuan-csv',
      file: 'taoyuan-parks.json',
      sourceLabel: '桃園市政府（埤塘與特色公園清單）與 OpenStreetMap',
      sources: [
        {
          sourceName: '桃園市政府（埤塘公園與特色公園清單，市府開放資料）',
          sourceUrl: 'https://data.tycg.gov.tw/',
          licenseId: 'OGDL-Taiwan-1.0',
          licenseUrl: 'https://data.gov.tw/license',
          sourceUpdatedAt: '2026-12-08',
          sourceVersion: '2026-12-08',
        },
        genericSourceOsm,
      ],
      usageNotice: '公園點位僅供綠地親近性參考，實際開放範圍與設施請以桃園市政府公告為準。桃園市官方僅公布 55 筆精選公園清單，本圖層以 OpenStreetMap 公園點位為主、官方清單地理編碼定位後同名去重補入。',
      area: '桃園市全區公園（OSM 為主，官方精選清單補入）',
      included: ['公園'],
      excluded: ['公園多邊形邊界', '管理聯絡電話', '官方清單中無法以門牌定位之路口型地址'],
    },
    wms: {
      fault: {
        status: 'available',
        reason: null,
        usageNotice: '本圖資為 1/25,000 比例尺活動斷層分布圖，僅供空間定位與環境參考，圖線位置不可推論安全距離或作為工程設計依據。',
        area: '全臺（桃園市涵蓋湖口斷層）',
        notes: '由經濟部地調所公開 WMS 1.3.0 即時疊圖（圖層代碼 WMS/25K_Geomap_fault_2021），服務範圍 117–123°E、21–27°N 涵蓋桃園市，實測桃園範圍斷層圖面覆蓋率約 1.26%（湖口斷層）。',
      },
      sensitive: {
        status: 'degraded',
        reason: { code: 'taoyuan-no-designated-zone', message: '官方已公告活動斷層地質敏感區目前未涵蓋桃園市範圍（實測覆蓋率 0%），圖面呈透明無圖斑屬正常，不代表當地無活動斷層。' },
        area: '全臺已公告活動斷層地質敏感區（目前未涵蓋桃園市）',
        notes: '由經濟部地調所公開 WMS 1.3.0 即時疊圖（圖層代碼 WMS/Sensitive_area_fault）。',
      },
      liquefaction: {
        area: '桃園市（初級土壤液化潛勢涵蓋範圍）',
        notes: '由經濟部地調所公開 WMS 1.3.0 即時疊圖（圖層代碼 WMS/Geomap_Envi_Soil_liquefatcion_2021）。',
      },
    },
  },
  taichung: {
    cityId: 'taichung',
    districts: TAICHUNG_DISTRICTS,
    countyNames: TAICHUNG_COUNTY_NAMES,
    csvFilename: 'b_lvr_land_a.csv',
    poiBbox: TAICHUNG_BBOX,
    boundaryAreaLabel: '臺中市 29 行政區',
    hitRateNote: '臺中市門牌原始檔為 110 年版（資料集 137998），近年新建物、新闢道路與門牌整編尚未收錄，逐棟命中率（72.71%）低於其他城市；未命中交易不以鄰近門牌猜測定位，一律不呈現，待取得新版門牌資料後更新。',
    address: {
      csvPath: 'data-incoming/taichung/address/taichung-address-110-02.csv',
      districtCodeMap: TAICHUNG_DISTRICT_CODE_MAP,
      bbox: TAICHUNG_ADDRESS_BBOX,
      headerNames: TAICHUNG_ADDRESS_HEADER_NAMES,
      sourceLabel: '臺中市政府民政局 臺中市門牌位置資料（110 年 2 月版，資料集 137998）',
      source: {
        sourceName: '臺中市政府民政局 臺中市門牌位置資料',
        sourceUrl: 'https://data.gov.tw/dataset/137998',
        licenseId: 'OGDL-Taiwan-1.0',
        licenseUrl: 'https://data.gov.tw/license',
        sourceUpdatedAt: null,
        sourceVersion: '110-02',
      },
      indexVersion: '20261209',
      spotCheck: { district: '西屯區', normRoad: '臺灣大道3段', suffix: '99號', cityName: '臺中市' },
      slugMap: TAICHUNG_DISTRICT_SLUG_MAP,
    },
    addressUnavailableSourceName: '臺中市政府民政局 門牌位置資料（臺中市政府開放資料平臺）',
    youbikeSource: genericSourceYoubikeFeed,
    mrt: {
      mode: 'tdx-exit',
      source: genericSourceTdxTmrt,
      reasonMessage: '臺中捷運出入口採用交通部 TDX 官方出入口座標（出入口級，2026-12-09 取得）；交通評分以出入口距離量測（距離衰減＋公車加分，公式同雙北）。',
      usageNotice: '捷運出入口位置僅供參考，實際出入口與無障礙動線以臺中捷運現場公告為準。',
      area: '臺中市範圍內之臺中捷運綠線出入口',
      included: ['捷運出口', '捷運無障礙出口'],
      excluded: ['規劃中路線出入口（未通車）', '即時列車時刻'],
      notes: '來源：交通部 TDX metro-station-exit（TMRT），2026-12-09 撈取，29 個出入口／18 站全覆蓋；政府資料開放授權（OGDL 第 1 版），使用時須顯名聲明。',
    },
    parks: {
      format: 'osm',
      staging: null,
      file: null,
      sourceLabel: 'OpenStreetMap / Protomaps（ODbL-1.0）',
      sources: [genericSourceOsm],
      usageNotice: '公園點位僅供綠地親近性參考，實際開放範圍與設施請以臺中市政府公告為準。臺中市公園官方清單（市府開放資料平臺）本次無法連線取得，本圖層改以 OpenStreetMap 公園點位為準，覆蓋不完整，缺漏處不代表不存在。',
      area: '臺中市全區公園（OSM 抽取）',
      included: ['公園'],
      excluded: ['公園多邊形邊界', '管理聯絡電話'],
    },
    wms: {
      fault: {
        status: 'available',
        reason: null,
        usageNotice: '本圖資為 1/25,000 比例尺活動斷層分布圖，僅供空間定位與環境參考，圖線位置不可推論安全距離或作為工程設計依據。',
        area: '全臺（臺中市涵蓋車籠埔斷層等）',
        notes: '由經濟部地調所公開 WMS 1.3.0 即時疊圖（圖層代碼 WMS/25K_Geomap_fault_2021），服務範圍 117–123°E、21–27°N 涵蓋臺中市。',
      },
      sensitive: {
        status: 'available',
        reason: null,
        area: '全臺已公告活動斷層地質敏感區（臺中市含車籠埔斷層已公告敏感區）',
        notes: '由經濟部地調所公開 WMS 1.3.0 即時疊圖（圖層代碼 WMS/Sensitive_area_fault），實測臺中範圍覆蓋率約 4.74%（車籠埔斷層已公告）。',
      },
      liquefaction: {
        area: '臺中市（初級土壤液化潛勢涵蓋範圍）',
        notes: '由經濟部地調所公開 WMS 1.3.0 即時疊圖（圖層代碼 WMS/Geomap_Envi_Soil_liquefatcion_2021）。',
      },
    },
  },
  tainan: {
    cityId: 'tainan',
    districts: TAINAN_DISTRICTS,
    countyNames: TAINAN_COUNTY_NAMES,
    csvFilename: 'd_lvr_land_a.csv',
    poiBbox: TAINAN_POI_BBOX,
    boundaryAreaLabel: '臺南市 37 行政區',
    address: {
      csvPath: 'data-incoming/tainan/address/tainan-address-114.csv',
      districtCodeMap: TAINAN_DISTRICT_CODE_MAP,
      bbox: TAINAN_ADDRESS_BBOX,
      headerNames: TAINAN_ADDRESS_HEADER_NAMES,
      sourceLabel: '臺南市政府民政局 臺南市門牌位置資料（114 年）',
      source: {
        sourceName: '臺南市政府民政局 臺南市門牌位置資料',
        sourceUrl: 'https://data.gov.tw/dataset/151937',
        licenseId: 'OGDL-Taiwan-1.0',
        licenseUrl: 'https://data.gov.tw/license',
        sourceUpdatedAt: '2026-12-08',
        sourceVersion: '20261209',
      },
      indexVersion: '20261209',
      spotCheck: { district: '安平區', normRoad: '永華路2段', suffix: '6號', cityName: '臺南市' },
      slugMap: TAINAN_DISTRICT_SLUG_MAP,
    },
    addressUnavailableSourceName: '臺南市政府民政局 臺南市門牌位置資料',
    youbikeSource: genericSourceYoubikeFeed,
    mrt: {
      mode: 'skip',
      reasonCode: 'no-metro-system',
      reasonMessage: '臺南市目前無營運中之捷運系統，本圖層不適用。',
      usageNotice: '臺南市目前無營運中之捷運系統，本圖層不適用；交通面向評分改以公車站牌為主。',
      area: '臺南市（無捷運系統，不適用）',
      included: [],
      excluded: ['捷運出入口（無捷運系統）'],
      notes: '臺南捷運尚在規劃階段，未通車營運。',
    },
    parks: {
      format: 'geocode-osm-merge',
      staging: 'tainan-csv',
      file: 'tainan-parks.json',
      sourceLabel: '臺南市政府（公園清單）與 OpenStreetMap',
      sources: [
        {
          sourceName: '臺南市政府（臺南市公園清單，2023 年）',
          sourceUrl: 'https://data.gov.tw/dataset/151937',
          licenseId: 'OGDL-Taiwan-1.0',
          licenseUrl: 'https://data.gov.tw/license',
          sourceUpdatedAt: '2023-01-01',
          sourceVersion: '2023',
        },
        genericSourceOsm,
      ],
      usageNotice: '公園點位僅供綠地親近性參考，實際開放範圍與設施請以臺南市政府公告為準。官方清單多數僅有路口型位置描述（約 15% 含門牌號），本圖層以可門牌定位者地理編碼收錄，並與 OpenStreetMap 公園點位同名去重合併。',
      area: '臺南市全區公園（官方清單地理編碼＋OSM 合併）',
      included: ['公園'],
      excluded: ['公園多邊形邊界', '管理聯絡電話', '無法以門牌定位之路口型位置描述'],
    },
    wms: {
      fault: {
        status: 'available',
        reason: null,
        usageNotice: '本圖資為 1/25,000 比例尺活動斷層分布圖，僅供空間定位與環境參考，圖線位置不可推論安全距離或作為工程設計依據。',
        area: '全臺（臺南市涵蓋新化斷層等）',
        notes: '由經濟部地調所公開 WMS 1.3.0 即時疊圖（圖層代碼 WMS/25K_Geomap_fault_2021），服務範圍 117–123°E、21–27°N 涵蓋臺南市，實測臺南範圍斷層圖面覆蓋率約 1.38%。',
      },
      sensitive: {
        status: 'available',
        reason: null,
        area: '全臺已公告活動斷層地質敏感區',
        notes: '由經濟部地調所公開 WMS 1.3.0 即時疊圖（圖層代碼 WMS/Sensitive_area_fault），實測臺南範圍覆蓋率約 0.04%。',
      },
      liquefaction: {
        area: '臺南市（初級土壤液化潛勢涵蓋範圍，實測覆蓋率約 89.66%）',
        notes: '由經濟部地調所公開 WMS 1.3.0 即時疊圖（圖層代碼 WMS/Geomap_Envi_Soil_liquefatcion_2021）。',
      },
    },
  },
  kaohsiung: {
    cityId: 'kaohsiung',
    districts: KAOHSIUNG_DISTRICTS,
    countyNames: KAOHSIUNG_COUNTY_NAMES,
    csvFilename: 'e_lvr_land_a.csv',
    poiBbox: KAOHSIUNG_BBOX,
    boundaryAreaLabel: '高雄市 38 行政區',
    address: {
      csvPath: 'data-incoming/kaohsiung/address/kaohsiung-address-115-06.csv',
      districtCodeMap: KAOHSIUNG_DISTRICT_CODE_MAP,
      bbox: KAOHSIUNG_ADDRESS_BBOX,
      sourceLabel: '高雄市政府 高雄市門牌坐標資料（115 年 6 月版，資料集 177859）',
      source: {
        sourceName: '高雄市政府 高雄市門牌坐標資料-TWD97',
        sourceUrl: 'https://data.gov.tw/dataset/177859',
        licenseId: 'OGDL-Taiwan-1.0',
        licenseUrl: 'https://data.gov.tw/license',
        sourceUpdatedAt: null,
        sourceVersion: '115-06',
      },
      indexVersion: '20261209',
      spotCheck: { district: '苓雅區', normRoad: '四維三路', suffix: '2號', cityName: '高雄市' },
      slugMap: KAOHSIUNG_DISTRICT_SLUG_MAP,
    },
    addressUnavailableSourceName: '高雄市政府 高雄市門牌位置資料（data.kcg.gov.tw，資料集 177859）',
    youbikeSource: genericSourceYoubikeFeed,
    mrt: {
      mode: 'tdx-exit',
      source: genericSourceTdxKrtc,
      reasonMessage: '高雄捷運出入口採用交通部 TDX 官方出入口座標（出入口級，2026-12-09 取得）；交通評分以出入口距離量測（距離衰減＋公車加分，公式同雙北）。',
      usageNotice: '捷運出入口位置僅供參考，實際出入口與無障礙動線以高雄捷運現場公告為準。',
      area: '高雄市範圍內之高雄捷運出入口（紅線／橘線）',
      included: ['捷運出口', '捷運無障礙出口'],
      excluded: ['輕軌出入口（TDX 本端點未提供）', '即時列車時刻'],
      notes: '來源：交通部 TDX metro-station-exit（KRTC），2026-12-09 撈取，155 個出入口／38 站；政府資料開放授權（OGDL 第 1 版），使用時須顯名聲明。',
    },
    parks: {
      format: 'osm',
      staging: null,
      file: null,
      sourceLabel: 'OpenStreetMap / Protomaps（ODbL-1.0）',
      sources: [genericSourceOsm],
      usageNotice: '公園點位僅供綠地親近性參考，實際開放範圍與設施請以高雄市政府公告為準。高雄市公園官方清單（data.kcg.gov.tw）本次無法連線取得，本圖層改以 OpenStreetMap 公園點位為準，覆蓋不完整，缺漏處不代表不存在。',
      area: '高雄市全區公園（OSM 抽取）',
      included: ['公園'],
      excluded: ['公園多邊形邊界', '管理聯絡電話'],
    },
    wms: {
      fault: {
        status: 'available',
        reason: null,
        usageNotice: '本圖資為 1/25,000 比例尺活動斷層分布圖，僅供空間定位與環境參考，圖線位置不可推論安全距離或作為工程設計依據。',
        area: '全臺（高雄市涵蓋旗山斷層等）',
        notes: '由經濟部地調所公開 WMS 1.3.0 即時疊圖（圖層代碼 WMS/25K_Geomap_fault_2021），服務範圍 117–123°E、21–27°N 涵蓋高雄市。',
      },
      sensitive: {
        status: 'available',
        reason: null,
        area: '全臺已公告活動斷層地質敏感區',
        notes: '由經濟部地調所公開 WMS 1.3.0 即時疊圖（圖層代碼 WMS/Sensitive_area_fault），實測高雄範圍覆蓋率約 0.13%。',
      },
      liquefaction: {
        area: '高雄市（初級土壤液化潛勢涵蓋範圍）',
        notes: '由經濟部地調所公開 WMS 1.3.0 即時疊圖（圖層代碼 WMS/Geomap_Envi_Soil_liquefatcion_2021）。',
      },
    },
  },
  hsinchucity: {
    cityId: 'hsinchucity',
    districts: HSINCHU_CITY_DISTRICTS,
    countyNames: HSINCHU_CITY_COUNTY_NAMES,
    csvFilename: 'o_lvr_land_a.csv',
    poiBbox: HSINCHU_CITY_BBOX,
    mergedBoundaryName: '新竹市',
    boundaryAreaLabel: '新竹市全市（實價不分區，合併為單一範圍）',
    address: {
      csvPath: 'data-incoming/hsinchu-city/address/hsinchu-city-east.csv',
      extraCsvPaths: [
        'data-incoming/hsinchu-city/address/hsinchu-city-north.csv',
        'data-incoming/hsinchu-city/address/hsinchu-city-xiangshan.csv',
      ],
      fullAddressColumn: true,
      districtCodeMap: HSINCHU_CITY_DISTRICT_CODE_MAP,
      bbox: HSINCHU_CITY_ADDRESS_BBOX,
      sourceLabel: '新竹市政府 新竹市門牌位置資料（資料集 157547，東區／北區／香山區三檔合併；座標為人工參考點）',
      source: {
        sourceName: '新竹市政府 新竹市門牌位置資料',
        sourceUrl: 'https://data.gov.tw/dataset/157547',
        licenseId: 'OGDL-Taiwan-1.0',
        licenseUrl: 'https://data.gov.tw/license',
        sourceUpdatedAt: null,
        sourceVersion: '157547',
      },
      indexVersion: '20261209',
      spotCheck: { district: '東區', normRoad: '中央路', suffix: '241號', cityName: '新竹市' },
      slugMap: HSINCHU_CITY_DISTRICT_SLUG_MAP,
    },
    addressUnavailableSourceName: '新竹市政府 新竹市門牌位置資料（新竹市政府開放資料平臺）',
    youbikeSource: genericSourceYoubikeFeed,
    mrt: {
      mode: 'skip',
      reasonCode: 'no-metro-system',
      reasonMessage: '新竹市目前無營運中之捷運系統，本圖層不適用。',
      usageNotice: '新竹市目前無營運中之捷運系統，本圖層不適用。',
      area: '新竹市（無捷運系統，不適用）',
      included: [],
      excluded: ['捷運出入口（無捷運系統）'],
      notes: '新竹輕軌尚在規劃階段，未通車營運。',
    },
    parks: {
      format: 'osm',
      staging: null,
      file: null,
      sourceLabel: 'OpenStreetMap / Protomaps（ODbL-1.0）',
      sources: [genericSourceOsm],
      usageNotice: '公園點位僅供綠地親近性參考，實際開放範圍與設施請以新竹市政府公告為準。新竹市官方僅有約 70 筆無座標之公園認養清單，本圖層以 OpenStreetMap 公園點位為準，覆蓋不完整，缺漏處不代表不存在。',
      area: '新竹市全區公園（OSM 抽取）',
      included: ['公園'],
      excluded: ['公園多邊形邊界', '管理聯絡電話'],
    },
    wms: {
      fault: {
        status: 'available',
        reason: null,
        usageNotice: '本圖資為 1/25,000 比例尺活動斷層分布圖，僅供空間定位與環境參考，圖線位置不可推論安全距離或作為工程設計依據。',
        area: '全臺（新竹市涵蓋新竹斷層等）',
        notes: '由經濟部地調所公開 WMS 1.3.0 即時疊圖（圖層代碼 WMS/25K_Geomap_fault_2021），服務範圍 117–123°E、21–27°N 涵蓋新竹市。',
      },
      sensitive: {
        status: 'available',
        reason: null,
        area: '全臺已公告活動斷層地質敏感區',
        notes: '由經濟部地調所公開 WMS 1.3.0 即時疊圖（圖層代碼 WMS/Sensitive_area_fault）。',
      },
      liquefaction: {
        area: '新竹市（初級土壤液化潛勢涵蓋範圍）',
        notes: '由經濟部地調所公開 WMS 1.3.0 即時疊圖（圖層代碼 WMS/Geomap_Envi_Soil_liquefatcion_2021）。',
      },
    },
  },
  hsinchucounty: {
    cityId: 'hsinchucounty',
    districts: HSINCHU_COUNTY_DISTRICTS,
    countyNames: HSINCHU_COUNTY_COUNTY_NAMES,
    csvFilename: 'j_lvr_land_a.csv',
    poiBbox: HSINCHU_COUNTY_BBOX,
    boundaryAreaLabel: '新竹縣 13 鄉鎮市',
    address: {
      csvPath: 'data-incoming/hsinchu-county/address/hsinchu-county-doorplate.csv',
      districtCodeMap: HSINCHU_COUNTY_DISTRICT_CODE_MAP,
      bbox: HSINCHU_COUNTY_ADDRESS_BBOX,
      headerNames: HSINCHU_COUNTY_ADDRESS_HEADER_NAMES,
      encoding: 'big5',
      markerEncoding: 'hsinchu-county',
      sourceLabel: '新竹縣政府民政處 新竹縣門牌位置資料（資料集 172380）',
      source: {
        sourceName: '新竹縣政府民政處 新竹縣門牌位置資料',
        sourceUrl: 'https://data.gov.tw/dataset/172380',
        licenseId: 'OGDL-Taiwan-1.0',
        licenseUrl: 'https://data.gov.tw/license',
        sourceUpdatedAt: null,
        sourceVersion: '172380',
      },
      indexVersion: '20261209',
      spotCheck: { district: '竹北市', normRoad: '光明六路', suffix: '10號', cityName: '新竹縣' },
      slugMap: HSINCHU_COUNTY_DISTRICT_SLUG_MAP,
    },
    addressUnavailableSourceName: '新竹縣政府民政處 新竹縣門牌位置資料（新竹縣政府開放資料）',
    youbikeSource: genericSourceYoubikeFeed,
    mrt: {
      mode: 'skip',
      reasonCode: 'no-metro-system',
      reasonMessage: '新竹縣目前無營運中之捷運系統，本圖層不適用。',
      usageNotice: '新竹縣目前無營運中之捷運系統，本圖層不適用。',
      area: '新竹縣（無捷運系統，不適用）',
      included: [],
      excluded: ['捷運出入口（無捷運系統）'],
      notes: '新竹輕軌尚在規劃階段，未通車營運。',
    },
    parks: {
      format: 'osm',
      staging: null,
      file: null,
      sourceLabel: 'OpenStreetMap / Protomaps（ODbL-1.0）',
      sources: [genericSourceOsm],
      usageNotice: '公園點位僅供綠地親近性參考，實際開放範圍與設施請以新竹縣政府公告為準。新竹縣無含座標之官方公園清單，本圖層以 OpenStreetMap 公園點位為準，覆蓋不完整，缺漏處不代表不存在。',
      area: '新竹縣全區公園（OSM 抽取）',
      included: ['公園'],
      excluded: ['公園多邊形邊界', '管理聯絡電話'],
    },
    wms: {
      fault: {
        status: 'available',
        reason: null,
        usageNotice: '本圖資為 1/25,000 比例尺活動斷層分布圖，僅供空間定位與環境參考，圖線位置不可推論安全距離或作為工程設計依據。',
        area: '全臺（新竹縣涵蓋湖口斷層、新竹斷層等）',
        notes: '由經濟部地調所公開 WMS 1.3.0 即時疊圖（圖層代碼 WMS/25K_Geomap_fault_2021），服務範圍 117–123°E、21–27°N 涵蓋新竹縣。',
      },
      sensitive: {
        status: 'available',
        reason: null,
        area: '全臺已公告活動斷層地質敏感區',
        notes: '由經濟部地調所公開 WMS 1.3.0 即時疊圖（圖層代碼 WMS/Sensitive_area_fault）。',
      },
      liquefaction: {
        area: '新竹縣（初級土壤液化潛勢涵蓋範圍）',
        notes: '由經濟部地調所公開 WMS 1.3.0 即時疊圖（圖層代碼 WMS/Geomap_Envi_Soil_liquefatcion_2021）。',
      },
    },
  },
  keelung: {
    cityId: 'keelung',
    districts: KEELUNG_DISTRICTS,
    countyNames: KEELUNG_COUNTY_NAMES,
    csvFilename: 'c_lvr_land_a.csv',
    poiBbox: KEELUNG_BBOX,
    boundaryAreaLabel: '基隆市 7 行政區',
    addressUnavailableSourceName: '基隆市政府（無官方門牌 bulk 開放資料，僅逐筆查詢介面）',
    youbikeSource: null,
    mrt: {
      mode: 'skip',
      reasonCode: 'no-metro-system',
      reasonMessage: '基隆市目前無營運中之捷運系統，本圖層不適用。',
      usageNotice: '基隆市目前無營運中之捷運系統，本圖層不適用。',
      area: '基隆市（無捷運系統，不適用）',
      included: [],
      excluded: ['捷運出入口（無捷運系統）'],
      notes: '基隆捷運尚在規劃階段，未通車營運。',
    },
    parks: {
      format: 'osm',
      staging: null,
      file: null,
      sourceLabel: 'OpenStreetMap / Protomaps（ODbL-1.0）',
      sources: [genericSourceOsm],
      usageNotice: '公園點位僅供綠地親近性參考，實際開放範圍與設施請以基隆市政府公告為準。基隆市無官方公園清單開放資料，本圖層以 OpenStreetMap 公園點位為準，覆蓋不完整，缺漏處不代表不存在。',
      area: '基隆市全區公園（OSM 抽取）',
      included: ['公園'],
      excluded: ['公園多邊形邊界', '管理聯絡電話'],
    },
    wms: {
      fault: {
        status: 'degraded',
        reason: { code: 'keelung-kanjiao-fault-not-mapped', message: '本圖層未涵蓋崁腳斷層於基隆境內段落（WMS 圖面於基隆境內為空白），不代表當地無活動斷層。' },
        usageNotice: '本圖資為 1/25,000 比例尺活動斷層分布圖，僅供空間定位與環境參考，圖線位置不可推論安全距離或作為工程設計依據。特別注意：本圖層未涵蓋崁腳斷層於基隆境內段落，不代表當地無活動斷層；基隆境內圖面空白屬圖資未描繪，不得解讀為無斷層。',
        area: '全臺（基隆市境內段落未描繪，見備註）',
        notes: '由經濟部地調所公開 WMS 1.3.0 即時疊圖（圖層代碼 WMS/25K_Geomap_fault_2021）。實測（2026-12-08）基隆境內三個測試框斷層圖面覆蓋率皆為 0%，崁腳斷層北段僅於鄰近新北市萬里區測試框出現約 0.11%；本圖層未涵蓋崁腳斷層於基隆境內段落，不代表當地無活動斷層。',
      },
      sensitive: {
        status: 'available',
        reason: null,
        area: '全臺已公告活動斷層地質敏感區',
        notes: '由經濟部地調所公開 WMS 1.3.0 即時疊圖（圖層代碼 WMS/Sensitive_area_fault）。',
      },
      liquefaction: {
        area: '基隆市（初級土壤液化潛勢涵蓋範圍，實測覆蓋率約 5.92%）',
        notes: '由經濟部地調所公開 WMS 1.3.0 即時疊圖（圖層代碼 WMS/Geomap_Envi_Soil_liquefatcion_2021）。',
      },
    },
  },
};

/** 七市通用組裝主流程（比照 assembleNewTaipei；公開模式額外量測總量並以實測 ×1.2 訂閘門額度）。 */
async function assembleGenericCity(descriptor: GenericCityDescriptor, outputRootDir: string, isPublicMode: boolean) {
  const city = getCityConfig(descriptor.cityId);
  const cityName = city.name;
  const releaseId = city.releaseId;
  const releaseDataDir = path.join(outputRootDir, 'data', releaseId);
  const logicalFilename = `${descriptor.cityId}.pmtiles`;
  const districtsFilename = `${descriptor.cityId}-districts.geojson`;
  const basemapSourcePath = path.resolve(`data/cache/multi-city-rollout/${releaseId}-z15.pmtiles`);
  const townShpPath = path.resolve('data/raw/boundaries/7441/extracted/TOWN_MOI_1140318.shp');
  const townDbfPath = path.resolve('data/raw/boundaries/7441/extracted/TOWN_MOI_1140318.dbf');
  const moiBaseDir = path.resolve('data-incoming/18703');
  const incomingDirByCity: Record<string, string> = {
    hsinchucity: 'hsinchu-city',
    hsinchucounty: 'hsinchu-county',
  };
  const incomingDir = incomingDirByCity[descriptor.cityId] ?? descriptor.cityId;

  const hasCurrentSeasons = (await Promise.all(
    DEFAULT_CURRENT_WINDOW.seasons.map((s) => pathExists(path.join(moiBaseDir, s, 'extracted', descriptor.csvFilename))),
  )).every(Boolean);
  const hasBoundaries = (await pathExists(townShpPath)) && (await pathExists(townDbfPath));

  const addressCfg = descriptor.address;
  const addressCsvPath = addressCfg ? path.resolve(addressCfg.csvPath) : '';
  const lookupOptions = addressCfg
    ? {
      districtCodeMap: addressCfg.districtCodeMap,
      bbox: addressCfg.bbox,
      cityName,
      headerNames: addressCfg.headerNames,
      encoding: addressCfg.encoding,
      extraCsvPaths: addressCfg.extraCsvPaths,
      fullAddressColumn: addressCfg.fullAddressColumn,
      markerEncoding: addressCfg.markerEncoding,
    }
    : undefined;

  if (isPublicMode) {
    await rm(releaseDataDir, { recursive: true, force: true });
  }

  // 底圖分片（目標單片約 16MB，嚴格小於 26,214,400 bytes 上限）
  const basemapStat = await stat(basemapSourcePath);
  const shardCount = Math.max(1, Math.ceil(basemapStat.size / 16_000_000));
  const split = await splitFileIntoShards({
    sourcePath: basemapSourcePath,
    outputRootDir,
    releaseId,
    logicalFilename,
    shardCount,
  });

  // 1. 行政區界與區均價（18703 對應縣市檔，近 4 季 vs 去年同期，算法與臺北／新北相同）
  const priceSummary = hasCurrentSeasons && hasBoundaries
    ? await generateSeasonalDistrictPriceFiles({
      moiBaseDir,
      shpPath: townShpPath,
      dbfPath: townDbfPath,
      boundariesOutputPath: path.join(releaseDataDir, districtsFilename),
      priceOutputPath: path.join(releaseDataDir, 'district-price.geojson'),
      csvFilename: descriptor.csvFilename,
      seasonSubdir: 'extracted',
      districts: descriptor.mergedBoundaryName ? [descriptor.mergedBoundaryName] : descriptor.districts,
      countyNames: descriptor.countyNames,
      mergedBoundaryName: descriptor.mergedBoundaryName,
    })
    : null;

  // 2. 門牌離線搜尋索引（僅有門牌實檔的城市）
  const hasAddressRaw = addressCfg ? await pathExists(addressCsvPath) : false;
  const addressStats = addressCfg && hasAddressRaw
    ? await buildTaipeiAddressIndex(addressCsvPath, path.join(releaseDataDir, 'search'), addressCfg.indexVersion, {
      districtCodeMap: addressCfg.districtCodeMap,
      bbox: addressCfg.bbox,
      sourceLabel: addressCfg.sourceLabel,
      headerNames: addressCfg.headerNames,
      spotCheck: addressCfg.spotCheck,
      encoding: addressCfg.encoding,
      extraCsvPaths: addressCfg.extraCsvPaths?.map((p) => path.resolve(p)),
      fullAddressColumn: addressCfg.fullAddressColumn,
      markerEncoding: addressCfg.markerEncoding,
    })
    : null;

  // 3. 逐棟成交點位（僅有門牌可地理編碼的城市；不以區中心點冒充）
  const pricePointsDir = path.join(releaseDataDir, 'price-points');
  await rm(path.join(releaseDataDir, 'local-only'), { recursive: true, force: true });
  const pricePointsSummary = addressCfg && hasAddressRaw && hasCurrentSeasons && lookupOptions
    ? await generateLocalPricePoints({
      moiBaseDir,
      addressCsvPath,
      outputDir: pricePointsDir,
      releaseId,
      urlSubdir: 'price-points',
      csvFilename: descriptor.csvFilename,
      seasonSubdir: 'extracted',
      lookupOptions,
      schools: await loadSchools(descriptor.cityId),
      districts: descriptor.districts,
      slugMap: addressCfg.slugMap,
      cityName,
      mergedDistrict: descriptor.mergedBoundaryName
        ? { label: descriptor.mergedBoundaryName, candidates: descriptor.districts }
        : undefined,
    })
    : null;

  const schoolZones = await writeSchoolZones({
    releaseDataDir,
    releaseId,
    cityName,
    doorplatePath: addressCsvPath,
    lookupOptions,
    schools: hasAddressRaw ? await loadSchools(descriptor.cityId) : undefined,
    // 沒有門牌設定的城市 schools 一定是 undefined，來源不會被用到。
    addressSource: descriptor.address?.source!,
  });

  // 4. POI 圖層（YouBike／加油站用已備妥官方資料；公車／醫療／商店／嫌惡自該市底圖 OSM 抽取）
  const poiStagingDir = path.resolve(`data/cache/multi-city-rollout/${descriptor.cityId}-poi-raw`);
  await mkdir(poiStagingDir, { recursive: true });
  if (descriptor.youbikeSource) {
    await copyFile(
      path.resolve(`data-incoming/${incomingDir}/youbike/youbike-${incomingDir}.json`),
      path.join(poiStagingDir, 'youbike-feed.json'),
    );
  } else {
    await writeFile(path.join(poiStagingDir, 'youbike-feed.json'), '[]', 'utf8');
  }
  await copyFile(path.resolve('data-incoming/ntpc/gas/cpc-gas-6065.xml'), path.join(poiStagingDir, 'cpc-gas-6065.xml'));
  await copyFile(path.resolve('data-incoming/ntpc/gas/cpc-lpg-16834.json'), path.join(poiStagingDir, 'cpc-lpg-16834.json'));
  if (descriptor.mrt.mode === 'taoyuan-xml') {
    await copyFile(
      path.resolve('data-incoming/taoyuan/mrt-exits/tymetro-station-exits.xml'),
      path.join(poiStagingDir, 'tymetro-station-exits.xml'),
    );
  }
  if (descriptor.parks.staging === 'tainan-csv') await stageTainanParks(poiStagingDir);
  if (descriptor.parks.staging === 'taoyuan-csv') await stageTaoyuanParks(poiStagingDir);
  // 生活設施補充檔（Geofabrik PBF 擷取，2026-12-09）：九個圖層（警察／消防、停車場、台鐵／高鐵站、
  // 交流道、學校／幼兒園、藥局、圖書館、郵局、運動中心／健身房）的唯一來源；缺失時該批圖層整批
  // unavailable，其中學校與藥局為條件找房的設施條件。原始檔在時補進 staging；不在時由
  // build-poi-layers 在生成時告警（2026-12-10 九市重建即因此漏掉學校圖層）。
  const amenitiesSupplement = await resolveFirstExistingPath([
    'data/raw/poi/2026-12-07/amenities-supplement.geojson',
  ]);
  if (amenitiesSupplement) {
    await copyFile(amenitiesSupplement, path.join(poiStagingDir, 'amenities-supplement.geojson'));
  }
  // 轉運站補充檔（OSM amenity=bus_station＋public_transport=station 補漏，2026-12-11 擷取）：
  // poi-transfer-stations 圖層與交通分轉運站加分的唯一來源；缺檔時 build-poi-layers 告警。
  const busStationsSupplement = await resolveFirstExistingPath([
    'data/raw/poi/2026-12-07/bus-stations-supplement.geojson',
  ]);
  if (busStationsSupplement) {
    await copyFile(busStationsSupplement, path.join(poiStagingDir, 'bus-stations-supplement.geojson'));
  }

  const poiResult = hasBoundaries
    ? await generateTaipeiPoiLayers({
      poiRawDir: poiStagingDir,
      pmtilesPath: basemapSourcePath,
      townShpPath,
      townDbfPath,
      addressCsvPath,
      outputDir: path.join(releaseDataDir, 'poi'),
      countyNames: descriptor.countyNames,
      bbox: descriptor.poiBbox,
      cityName,
      districts: descriptor.districts,
      youbikeFormat: 'feed',
      youbikeFile: 'youbike-feed.json',
      youbikeSource: descriptor.youbikeSource?.sourceName ?? 'YouBike 官方站點 feed',
      mrtMode: descriptor.mrt.mode === 'taoyuan-xml' ? 'taoyuan-xml' : descriptor.mrt.mode === 'tdx-exit' ? 'tdx-exit' : 'skip',
      mrtFile: 'tymetro-station-exits.xml',
      parksFormat: descriptor.parks.format,
      parksFile: descriptor.parks.file ?? undefined,
      parksSource: descriptor.parks.sourceLabel,
      addressLookupOptions: lookupOptions,
      addressLookupAvailable: Boolean(addressCfg),
      landmarks: false,
    })
    : null;
  const poiSummaryById = new Map((poiResult?.summaries ?? []).map((s) => [s.layerId, s]));

  // 4.5 淹水潛勢圖層（水利署第三代 SHP，2026-12-09 取得；轉檔寫入 releaseDataDir 根目錄）
  const floodSummaries = await stageGen3FloodLayers(descriptor.cityId, releaseDataDir);

  // 4.6 自然災害分級圖層（2026-12-10 四災進評分；斷層／液化裁切、土石流逐筆過濾、敏感區分區檔）
  const hazardLayers = await stageHazardLayers(
    descriptor.cityId,
    [descriptor.poiBbox.minLng, descriptor.poiBbox.minLat, descriptor.poiBbox.maxLng, descriptor.poiBbox.maxLat],
    releaseDataDir,
  );

  // 5. 生活機能評分（僅逐棟可地理編碼的城市；第三代淹水情境接入扣分）
  const livabilitySummary = pricePointsSummary && poiResult && priceSummary
    ? await generateLivabilityScores({
      releaseDataDir,
      pricePointsDir,
      boundariesFilename: districtsFilename,
      includeFlood: floodSummaries !== null,
      floodScenarios: WRA_GEN3_FLOOD_SCENARIOS,
      hazardUpdatedAt: null,
      tolerateMissingPoiLayers: descriptor.mrt.mode === 'skip',
      mergedDistrictLabel: descriptor.mergedBoundaryName,
      transitMode: getCityConfig(descriptor.cityId).transitScoring,
      cityId: descriptor.cityId,
    })
    : null;

  const layers = buildGenericCityLayers(descriptor, {
    releaseId,
    logicalFilename,
    bboxText: city.bbox.join(','),
    priceSummary,
    addressStats,
    pricePointsSummary,
    livabilitySummary,
    poiSummaryById,
    floodSummaries,
    hazardLayers,
    schoolZoneLayers: schoolZones.layers,
  });

  const manifest = { schemaVersion: 1, releaseId, layers };
  if (!validateManifest(manifest, releaseId)) {
    throw new Error(`組裝產出的 ${cityName} manifest.json 未通過 validateManifest 驗證。`);
  }
  const manifestPath = path.join(releaseDataDir, 'manifest.json');
  await writeFile(manifestPath, `${JSON.stringify(manifest, null, 2)}\n`, 'utf8');
  const verification = await verifyShardedAsset(split.manifestPath);

  let publicBundle: {
    archivePath: string;
    sha256: string;
    bytes: number;
    gateCheckedFiles: number;
    gateTotalBytes: number;
    publicBundleMaxBytes: number;
    assetFileCount: number;
  } | null = null;

  if (isPublicMode) {
    // 先以不設總量上限量測實測總量，再依 Barry 裁決規則（實測 × 約 1.2，向上取整至 MiB）訂該城額度並正式驗閘。
    const measured = await validatePublicOutputDirectory(releaseDataDir, {
      allowLocalOnly: false,
      maxTotalBytes: Number.MAX_SAFE_INTEGER,
    });
    if (!measured.ok) {
      console.error(JSON.stringify({ ok: false, stage: 'public-output-gate-measure', releaseId, violationCodes: measured.violationCodes, violations: measured.violations }, null, 2));
      process.exitCode = 1;
      return;
    }
    const publicBundleMaxBytes = Math.ceil((measured.totalBytes * 1.2) / 1_048_576) * 1_048_576;
    const gate = await validatePublicOutputDirectory(releaseDataDir, { allowLocalOnly: false, maxTotalBytes: publicBundleMaxBytes });
    if (!gate.ok) {
      console.error(JSON.stringify({ ok: false, stage: 'public-output-gate', releaseId, maxTotalBytes: publicBundleMaxBytes, totalBytes: gate.totalBytes, violationCodes: gate.violationCodes, violations: gate.violations }, null, 2));
      process.exitCode = 1;
      return;
    }
    const limits = await checkStaticAssetsDirectory(outputRootDir);
    if (!limits.ok) {
      console.error(JSON.stringify({ ok: false, stage: 'asset-limits', violations: limits.violations }, null, 2));
      process.exitCode = 1;
      return;
    }
    const bundleDir = path.resolve('../city-bundles');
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
      gateTotalBytes: gate.totalBytes,
      publicBundleMaxBytes,
      assetFileCount: limits.fileCount,
    };
  }

  console.log(JSON.stringify({
    ok: verification.ok,
    mode: isPublicMode ? `public-${descriptor.cityId}` : `local-${descriptor.cityId}`,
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
    flood: floodSummaries,
    addressIndex: addressStats,
  }, null, 2));
  if (!verification.ok) process.exitCode = 1;
}

type GenericManifestContext = {
  releaseId: string;
  logicalFilename: string;
  bboxText: string;
  priceSummary: Awaited<ReturnType<typeof generateSeasonalDistrictPriceFiles>> | null;
  addressStats: Awaited<ReturnType<typeof buildTaipeiAddressIndex>> | null;
  pricePointsSummary: Awaited<ReturnType<typeof generateLocalPricePoints>> | null;
  livabilitySummary: Awaited<ReturnType<typeof generateLivabilityScores>> | null;
  poiSummaryById: Map<string, { taipeiCount: number; rawCount: number }>;
  floodSummaries: FloodShpConversionSummary[] | null;
  hazardLayers: HazardLayerStaging;
  schoolZoneLayers: Awaited<ReturnType<typeof writeSchoolZones>>['layers'];
};

/** 七市共用 manifest 圖層組裝（結構比照新北 17 圖層；文字依各市資料現況自 descriptor 帶入）。 */
function buildGenericCityLayers(descriptor: GenericCityDescriptor, ctx: GenericManifestContext) {
  const city = getCityConfig(descriptor.cityId);
  const cityName = city.name;
  const { releaseId } = ctx;
  const { priceSummary, addressStats, pricePointsSummary, livabilitySummary, poiSummaryById } = ctx;
  const importedAt = GENERIC_IMPORTED_AT;
  const addressSource: ManifestSource = descriptor.address?.source ?? {
    sourceName: descriptor.addressUnavailableSourceName,
    sourceUrl: null,
    licenseId: 'OGDL-Taiwan-1.0',
    licenseUrl: 'https://data.gov.tw/license',
    sourceUpdatedAt: null,
    sourceVersion: null,
  };
  const addressUnavailableMessages: Record<string, string> = {
    kaohsiung: '高雄市門牌位置資料（data.kcg.gov.tw，資料集 177859）本次無法連線取得，暫不提供門牌離線搜尋。',
    taichung: '臺中市門牌位置資料（臺中市政府開放資料平臺）本次無法連線取得，暫不提供門牌離線搜尋。',
    hsinchucity: '新竹市門牌位置資料是否存在官方 bulk 檔尚未確認（市府開放資料平臺本次無法連線），暫不提供門牌離線搜尋。',
    hsinchucounty: '新竹縣門牌位置資料（縣府民政處開放資料）本次無法連線取得，暫不提供門牌離線搜尋。',
    keelung: '基隆市無官方門牌 bulk 開放資料（僅逐筆查詢介面），暫不提供門牌離線搜尋。',
  };
  const noPricePointsReason = {
    code: 'missing-price-points-raw',
    message: '該市門牌位置資料尚未取得，無法將實價交易地理編碼為逐棟點位；不以行政區中心點冒充逐棟位置。',
  };
  const mrtLayer = descriptor.mrt.mode === 'taoyuan-xml'
    ? {
      id: 'poi-mrt-exits',
      title: '捷運車站出入口',
      group: 'transit',
      dataUrl: poiSummaryById.has('poi-mrt-exits') ? `/data/${releaseId}/poi/mrt-exits.geojson` : null,
      status: poiSummaryById.has('poi-mrt-exits') ? 'degraded' : 'unavailable',
      reason: { code: 'station-level-precision', message: '桃園捷運官方開放資料（2018 年版）僅提供站位級座標（小數 3 位、約 100 公尺精度），非出口級座標；僅含機場線，綠線未收錄。' },
      usageNotice: '捷運出入口位置僅供參考：本市資料為站位級精度（約 100 公尺），實際出入口位置與無障礙動線以桃園捷運現場公告為準。',
      coverage: {
        area: '桃園市範圍內之桃園捷運機場線出入口（站位級座標）',
        includedCategories: ['捷運無障礙出口', '捷運出口'],
        excludedCategories: ['綠線出入口（官方資料未收錄）', '臺北市／新北市端出入口', '即時列車時刻'],
        notes: poiSummaryById.has('poi-mrt-exits') ? `收錄桃園市內 ${poiSummaryById.get('poi-mrt-exits')!.taipeiCount} 處出入口（站位級）。` : null,
      },
      importedAt: poiSummaryById.has('poi-mrt-exits') ? importedAt : null,
      serviceType: poiSummaryById.has('poi-mrt-exits') ? 'static' : 'none',
      sources: [descriptor.mrt.source],
    }
    : descriptor.mrt.mode === 'tdx-exit'
      ? {
        id: 'poi-mrt-exits',
        title: '捷運車站出入口',
        group: 'transit',
        dataUrl: poiSummaryById.has('poi-mrt-exits') ? `/data/${releaseId}/poi/mrt-exits.geojson` : null,
        status: poiSummaryById.has('poi-mrt-exits') ? 'available' : 'unavailable',
        reason: poiSummaryById.has('poi-mrt-exits') ? null : { code: 'tdx-exits-missing', message: descriptor.mrt.reasonMessage },
        usageNotice: descriptor.mrt.usageNotice,
        coverage: {
          area: descriptor.mrt.area,
          includedCategories: descriptor.mrt.included,
          excludedCategories: descriptor.mrt.excluded,
          notes: poiSummaryById.has('poi-mrt-exits') ? `收錄${cityName}內 ${poiSummaryById.get('poi-mrt-exits')!.taipeiCount} 處出入口（TDX 出入口級）。` : descriptor.mrt.notes,
        },
        importedAt: poiSummaryById.has('poi-mrt-exits') ? importedAt : null,
        serviceType: poiSummaryById.has('poi-mrt-exits') ? 'static' : 'none',
        sources: [descriptor.mrt.source],
      }
      : {
      id: 'poi-mrt-exits',
      title: '捷運車站出入口',
      group: 'transit',
      dataUrl: null,
      status: 'unavailable',
      reason: { code: descriptor.mrt.reasonCode, message: descriptor.mrt.reasonMessage },
      usageNotice: descriptor.mrt.usageNotice,
      coverage: {
        area: descriptor.mrt.area,
        includedCategories: descriptor.mrt.included,
        excludedCategories: descriptor.mrt.excluded,
        notes: descriptor.mrt.notes,
      },
      importedAt: null,
      serviceType: 'none',
      sources: [] as ManifestSource[],
    };

  return [
    {
      id: 'basemap',
      title: `${cityName}向量底圖`,
      group: 'basemap',
      dataUrl: `/data/${releaseId}/${ctx.logicalFilename}`,
      status: 'available',
      reason: null,
      usageNotice: '僅供環境概覽與空間定位參考，實際資訊請以主管機關公開資料為準。',
      coverage: {
        area: `${cityName}（含外框鄰近圖磚，z0–z15）`,
        includedCategories: ['道路', '水體', '公園綠地', '建物輪廓', '地名標籤'],
        excludedCategories: ['門牌', '私有權屬'],
        notes: `裁切自 Protomaps 20261206.pmtiles（bbox ${ctx.bboxText}）。`,
      },
      importedAt,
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
      dataUrl: priceSummary ? `/data/${releaseId}/${descriptor.cityId}-districts.geojson` : null,
      status: priceSummary ? 'available' : 'unavailable',
      reason: priceSummary ? null : { code: 'missing-boundary-raw', message: `本機尚未取得${cityName}行政區界檔案。` },
      usageNotice: `${descriptor.boundaryAreaLabel}界線僅供空間區分與概覽參考，實際行政轄區界線以主管機關公告為準。`,
      coverage: {
        area: descriptor.boundaryAreaLabel,
        includedCategories: ['行政區界線', '區內部標籤點'],
        excludedCategories: ['村里鄰界線'],
        notes: descriptor.mergedBoundaryName
          ? '擷取自內政部國土測繪中心鄉鎮市區界線（1140318）；新竹市實價登錄不分行政區，東區、北區、香山區界線合併為全市單一範圍呈現。'
          : '擷取自內政部國土測繪中心鄉鎮市區界線（1140318）。',
      },
      importedAt: priceSummary ? importedAt : null,
      serviceType: priceSummary ? 'static' : 'none',
      sources: [genericSource7441],
    },
    ctx.floodSummaries
      ? buildGen3FloodManifestEntry({
        releaseId,
        cityName,
        importedAt,
        source: genericSourceFlood,
        summaries: ctx.floodSummaries,
      })
      : {
        id: 'flood-potential',
        title: `${cityName}淹水潛勢圖（預計加入）`,
        group: 'flood',
        dataUrl: null,
        status: 'unavailable',
        reason: {
          code: `${descriptor.cityId}-flood-shp-not-downloaded`,
          message: '水利署淹水潛勢 SHP 原始檔因防災資訊網機器人防護尚未取得，待檔案到位後再接，暫不提供此圖層。',
        },
        usageNotice: '本資料依水災潛勢資料公開辦法僅供防救災，不可作土地使用管制判定。水利署第三代淹水潛勢以累積雨量情境（6／12／24 小時）與 0.3 m 起深度級距呈現，與臺北市時雨量情境不同，兩者不可混用。',
        coverage: {
          area: `${cityName}全區（水利署第三代淹水潛勢，待原始檔到位）`,
          includedCategories: ['定量降雨情境：6 小時 50–500 mm、12 小時 100–550 mm、24 小時 150–600 mm（常用發行情境 24 小時 350／450／600 mm）', '淹水深度級距：0.3 m 起'],
          excludedCategories: ['0.3 m 以下淹水範圍'],
          notes: '預計圖例：依深度級距分級著色（0.3–0.5／0.5–1.0／1.0–2.0／2.0–3.0／3.0 m 以上），情境切換方式比照臺北市版；實際級距以 SHP 屬性欄位確認後為準。來源：經濟部水利署淹水潛勢圖資（資料集 25766），縣市別 SHP 由水利署防災資訊網提供。',
        },
        importedAt: null,
        serviceType: 'none',
        sources: [genericSourceFlood],
      },
    {
      id: 'active-fault',
      title: '1/25,000 臺灣活動斷層分布圖',
      group: 'geology',
      dataUrl: '/api/wms/gsmma?LAYERS=WMS/25K_Geomap_fault_2021',
      scoringDataUrl: ctx.hazardLayers.fault ? `/data/${releaseId}/${HAZARD_FAULT_FILENAME}` : null,
      status: descriptor.wms.fault.status,
      reason: descriptor.wms.fault.reason,
      usageNotice: descriptor.wms.fault.usageNotice,
      coverage: {
        area: descriptor.wms.fault.area,
        includedCategories: ['活動斷層線與名稱'],
        excludedCategories: ['精細地籍套繪與工程安全距離'],
        notes: descriptor.wms.fault.notes,
      },
      importedAt,
      serviceType: 'wms',
      sources: [genericSourceFault],
    },
    {
      id: 'fault-sensitive-zone',
      title: '活動斷層地質敏感區',
      group: 'geology',
      dataUrl: '/api/wms/gsmma?LAYERS=WMS/Sensitive_area_fault',
      status: descriptor.wms.sensitive.status,
      reason: descriptor.wms.sensitive.reason,
      usageNotice: '依法公告之活動斷層地質敏感區僅供參考，實際法定範圍與基地調查規定請以經濟部公告為準。',
      coverage: {
        area: descriptor.wms.sensitive.area,
        includedCategories: ['已公告活動斷層地質敏感區'],
        excludedCategories: ['尚未劃設公告之斷層敏感區'],
        notes: descriptor.wms.sensitive.notes,
      },
      importedAt,
      serviceType: 'wms',
      sources: [genericSourceSensitive],
    },
    {
      id: 'soil-liquefaction',
      title: '初級土壤液化潛勢',
      group: 'geology',
      dataUrl: '/api/wms/gsmma?LAYERS=WMS/Geomap_Envi_Soil_liquefatcion_2021',
      scoringDataUrl: ctx.hazardLayers.liquefaction ? `/data/${releaseId}/${HAZARD_LIQUEFACTION_FILENAME}` : null,
      status: 'available',
      reason: null,
      usageNotice: '本資料為 1/25,000 初級土壤液化潛勢評估，僅供區域防救災與環境概覽參考，不可用於個案設計。',
      coverage: {
        area: descriptor.wms.liquefaction.area,
        includedCategories: ['高潛勢（紅）', '中潛勢（黃）', '低潛勢（綠）'],
        excludedCategories: ['基地鑽探與中級精細評估', '未公告潛勢之山區與丘陵地'],
        notes: descriptor.wms.liquefaction.notes,
      },
      importedAt,
      serviceType: 'wms',
      sources: [genericSourceLiquefaction],
    },
    buildHazardStaticLayerEntry({
      id: 'debris-flow',
      title: '土石流潛勢溪流影響範圍',
      releaseId,
      staged: ctx.hazardLayers.debrisFlow,
      filename: HAZARD_DEBRISFLOW_FILENAME,
      source: hazardDebrisFlowSource(ctx.hazardLayers.debrisFlowMeta),
      importedAt,
      usageNotice: '本資料為土石流潛勢溪流影響範圍，僅供環境參考與防災概覽，不可用於個案鑑定；落在影響範圍內依 Risk 高／中／低扣分，範圍外為無此風險。',
      coverageArea: `${cityName}全區土石流潛勢溪流影響範圍`,
      includedCategories: ['Risk 高（紅）', 'Risk 中（橙）', 'Risk 低（黃）'],
      excludedCategories: ['影響範圍外之建物（無此風險，不扣分）'],
      notes: `農業部農村發展及水土保持署土石流潛勢溪流影響範圍圖（${ctx.hazardLayers.debrisFlowMeta?.sourceYear ?? '114 年度'}）。`,
      missingCode: `${descriptor.cityId}-debris-flow-shp-not-downloaded`,
      missingMessage: '土石流潛勢溪流影響範圍 SHP 尚未取得（data.moa.gov.tw 沙箱無法連線，待瀏覽器下載放置），暫不提供此圖層與逐棟計分。',
    }),
    buildHazardStaticLayerEntry({
      id: 'landslide-sensitive-zone',
      title: '山崩與地滑地質敏感區',
      releaseId,
      staged: ctx.hazardLayers.sensitive,
      filename: HAZARD_SENSITIVE_FILENAME,
      source: HAZARD_SOURCE_SENSITIVE,
      importedAt,
      usageNotice: '本資料為依法公告之地質敏感區（山崩與地滑類），僅供環境參考，實際法定範圍與基地調查規定請以經濟部公告為準；區內建物扣分，區外不扣分。',
      coverageArea: `${cityName}全區山崩與地滑地質敏感區`,
      includedCategories: ['山崩與地滑地質敏感區'],
      excludedCategories: ['敏感區範圍外之建物（無此風險，不扣分）'],
      notes: '經濟部地質調查及礦業管理中心地質敏感區（山崩與地滑類），110.7 修正公告。',
      missingCode: `${descriptor.cityId}-sensitive-shp-not-downloaded`,
      missingMessage: '山崩與地滑地質敏感區 SHP 尚未取得，暫不提供此圖層與逐棟計分。',
    }),
    {
      id: 'district-price',
      title: descriptor.mergedBoundaryName ? `${cityName}住宅均價（全市）` : `${cityName}各行政區住宅均價`,
      group: 'price',
      dataUrl: priceSummary ? `/data/${releaseId}/district-price.geojson` : null,
      status: priceSummary ? 'available' : 'unavailable',
      reason: priceSummary ? null : { code: 'missing-price-raw', message: '本機尚未取得實價登錄原始 CSV 或行政區界檔案。' },
      usageNotice: descriptor.mergedBoundaryName
        ? '資料來源為內政部實價登錄、彙總為全市、僅供參考；以近 4 個完整季合併計算，已排除非住宅、純車位、純土地、窗口外舊交易、缺值與異常單價，不代表個別物件行情。新竹市實價登錄原始資料不含行政區欄位（全檔僅標示新竹市），區級均價無法分區計算，僅提供全市一筆均價；逐棟成交與逐棟評分已依門牌所屬行政區（東區、北區、香山區）歸類，行政區平均分以全市彙總呈現於行政區界圖層。'
        : '資料來源為內政部實價登錄、彙總為區級、僅供參考；以近 4 個完整季合併計算，已排除非住宅、純車位、純土地、窗口外舊交易、缺值與異常單價，不代表個別物件行情。',
      coverage: {
        area: descriptor.mergedBoundaryName ? '新竹市全市（單一彙總）' : descriptor.boundaryAreaLabel,
        includedCategories: ['住宅用成屋買賣（近 4 季合併均價與去年同 4 季變動 %）'],
        excludedCategories: ['純車位', '純土地', '商辦／商業／工業用途', '交易日落於窗口外之紀錄', '單價缺失或異常值（<15萬或>400萬／坪）', '門牌與列級交易資料'],
        notes: priceSummary
          ? `近 4 季（${priceSummary.currentStats.period}）有效住宅 ${priceSummary.currentStats.acceptedRows} 筆；去年同 4 季（${priceSummary.priorStats?.period ?? '無'}）有效住宅 ${priceSummary.priorStats?.acceptedRows ?? 0} 筆。`
          : null,
      },
      importedAt: priceSummary ? importedAt : null,
      serviceType: priceSummary ? 'static' : 'none',
      sources: [genericSource18703, genericSource7441],
    },
    {
      id: 'district-score',
      title: '行政區環境參考分數',
      dataUrl: livabilitySummary ? `/data/${releaseId}/district-score.geojson` : null,
      status: livabilitySummary ? 'available' : 'unavailable',
      reason: livabilitySummary ? null : noPricePointsReason,
      usageNotice: `各行政區逐棟環境參考分數之平均，僅供環境概覽參考；分數依公開公式計算（交通、生活機能、醫療、公園加權，嫌惡設施扣分），不是房價預測，也不是適居與否的結論。${ctx.floodSummaries ? `${cityName}淹水扣分已計入（水利署第三代淹水潛勢 24 小時 200／350／500／650mm 情境、深度 0.3m 以上）。` : `${cityName}淹水潛勢原始檔尚未取得，淹水扣分未計入。`}${buildHazardManifestText(ctx.hazardLayers).usageNote}${descriptor.hitRateNote ? ` ${descriptor.hitRateNote}` : ''}`,
      coverage: {
        area: descriptor.boundaryAreaLabel,
        includedCategories: ['行政區逐棟參考分數平均（交通／生活機能／醫療／公園／嫌惡設施扣分）'],
        excludedCategories: [
          ...(ctx.floodSummaries ? [] : ['淹水扣分（原始檔未取得，未計分）']),
          ...buildHazardManifestText(ctx.hazardLayers).excludedCategories,
          ...(descriptor.mrt.mode === 'skip' && descriptor.mrt.reasonCode === 'no-metro-system'
            ? ['捷運距離（無捷運系統，交通面向以公車與 YouBike 計分）']
            : []),
        ],
        notes: livabilitySummary
          ? `以近 4 季 ${livabilitySummary.buildingCount.toLocaleString('zh-TW')} 棟逐棟建物評分平均；近四季無成交建物的行政區分數為空值（不以 0 分呈現）；公式與門檻沿用臺北市定稿版，見 src/livabilityScore.ts。`
          : null,
      },
      importedAt: livabilitySummary ? importedAt : null,
      serviceType: livabilitySummary ? 'static' : 'none',
      sources: [genericSource18703, genericSourceOsm],
    },
    ...ctx.schoolZoneLayers,
    {
      id: 'price-points',
      title: '逐棟成交',
      group: 'price',
      dataUrl: pricePointsSummary ? `/data/${releaseId}/price-points/index.json` : null,
      status: pricePointsSummary ? 'available' : 'unavailable',
      reason: pricePointsSummary ? null : noPricePointsReason,
      usageNotice: '僅顯示近 4 季住宅成屋逐棟成交彙總與環境參考分數（已去除交易編號與備註原文），預售屋因門牌不精確未納入，僅供行情與環境參考。',
      coverage: {
        area: `${descriptor.boundaryAreaLabel}（zoom ≥ 13 顯示叢集、≥ 14.5 顯示圖示、≥ 16 顯示標籤）`,
        includedCategories: ['近 4 季住宅成屋逐棟成交紀錄（依門牌正規化到號合併）', '逐棟環境參考分數與各面向細項'],
        excludedCategories: ['預售屋（區段門牌）', '非住宅／純車位／純土地', '異常單價（<15萬或>400萬／坪）', '交易編號／移轉編號／備註原文'],
        notes: pricePointsSummary
          ? `近 4 季（${pricePointsSummary.stats.period}）命中 ${pricePointsSummary.stats.matchedRows} 筆（命中率 ${pricePointsSummary.stats.overallHitRateOverParseablePct}%），共 ${pricePointsSummary.stats.totalBuildings} 棟、單棟最多 ${pricePointsSummary.stats.maxTransactionsPerBuilding} 筆。${descriptor.hitRateNote ? ` ${descriptor.hitRateNote}` : ''}`
          : null,
      },
      importedAt: pricePointsSummary ? importedAt : null,
      serviceType: pricePointsSummary ? 'static' : 'none',
      sources: [genericSource18703, addressSource],
    },
    mrtLayer,
    {
      id: 'poi-youbike',
      title: 'YouBike 2.0 站點',
      group: 'transit',
      dataUrl: descriptor.youbikeSource && poiSummaryById.has('poi-youbike') ? `/data/${releaseId}/poi/youbike.geojson` : null,
      status: descriptor.youbikeSource && poiSummaryById.has('poi-youbike') ? 'available' : 'unavailable',
      reason: descriptor.youbikeSource
        ? (poiSummaryById.has('poi-youbike') ? null : { code: 'missing-poi-raw', message: '本機尚未取得 YouBike 2.0 站點資料。' })
        : { code: 'youbike-not-operating', message: '基隆市 YouBike 系統尚未開辦，官方站點 feed 於基隆市站點數為 0，本圖層不適用。' },
      usageNotice: '僅顯示靜態站點位置（不含即時可借還車輛數），設站異動以各市交通局公告為準。',
      coverage: {
        area: `${cityName}全區 YouBike 2.0 站點`,
        includedCategories: ['YouBike 2.0 靜態站點位置'],
        excludedCategories: ['即時可借車輛數', '空位數'],
        notes: poiSummaryById.has('poi-youbike') ? `收錄${cityName}內 ${poiSummaryById.get('poi-youbike')!.taipeiCount} 站。` : null,
      },
      importedAt: descriptor.youbikeSource && poiSummaryById.has('poi-youbike') ? importedAt : null,
      serviceType: descriptor.youbikeSource && poiSummaryById.has('poi-youbike') ? 'static' : 'none',
      sources: descriptor.youbikeSource ? [descriptor.youbikeSource] : [],
    },
    {
      id: 'poi-bus-stops',
      title: `${cityName}公車站牌`,
      group: 'transit',
      dataUrl: poiSummaryById.has('poi-bus-stops') ? `/data/${releaseId}/poi/bus-stops.geojson` : null,
      status: poiSummaryById.has('poi-bus-stops') ? 'available' : 'unavailable',
      reason: poiSummaryById.has('poi-bus-stops') ? null : { code: 'missing-poi-raw', message: '本機尚未抽取公車站牌資料。' },
      usageNotice: '站牌位置僅供參考，實際站位與路線以各市公車主管機關公告為準。© OpenStreetMap contributors。覆蓋不完整，缺漏處不代表不存在。',
      coverage: {
        area: `${cityName}範圍內之 OSM 公車站牌`,
        includedCategories: ['公車站牌位置'],
        excludedCategories: ['即時公車動態', '停靠路線明細'],
        notes: poiSummaryById.has('poi-bus-stops') ? `收錄${cityName}內去重後 ${poiSummaryById.get('poi-bus-stops')!.taipeiCount} 處站牌。` : null,
      },
      importedAt: poiSummaryById.has('poi-bus-stops') ? importedAt : null,
      serviceType: poiSummaryById.has('poi-bus-stops') ? 'static' : 'none',
      sources: [genericSourceOsm],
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
        area: `${cityName}範圍內之醫院與診所`,
        includedCategories: ['醫院', '診所'],
        excludedCategories: ['診療科別', '即時門診與急診狀態', '電話與住址'],
        notes: poiSummaryById.has('poi-medical') ? `收錄${cityName}內 ${poiSummaryById.get('poi-medical')!.taipeiCount} 處醫療院所。` : null,
      },
      importedAt: poiSummaryById.has('poi-medical') ? importedAt : null,
      serviceType: poiSummaryById.has('poi-medical') ? 'static' : 'none',
      sources: [genericSourceOsm],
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
        area: `${cityName}範圍內之便利商店、超市與傳統市場`,
        includedCategories: ['便利商店', '超市', '傳統市場'],
        excludedCategories: ['營業時間', '電話與住址'],
        notes: poiSummaryById.has('poi-stores') ? `收錄${cityName}內 ${poiSummaryById.get('poi-stores')!.taipeiCount} 處採買據點。` : null,
      },
      importedAt: poiSummaryById.has('poi-stores') ? importedAt : null,
      serviceType: poiSummaryById.has('poi-stores') ? 'static' : 'none',
      sources: [genericSourceOsm],
    },
    {
      id: 'poi-parks',
      title: `${cityName}公園`,
      group: 'living',
      dataUrl: poiSummaryById.has('poi-parks') ? `/data/${releaseId}/poi/parks.geojson` : null,
      status: poiSummaryById.has('poi-parks') ? 'available' : 'unavailable',
      reason: poiSummaryById.has('poi-parks') ? null : { code: 'missing-poi-raw', message: `本機尚未取得${cityName}公園資料。` },
      usageNotice: descriptor.parks.usageNotice,
      coverage: {
        area: descriptor.parks.area,
        includedCategories: descriptor.parks.included,
        excludedCategories: descriptor.parks.excluded,
        notes: poiSummaryById.has('poi-parks')
          ? (descriptor.parks.format === 'osm'
            ? `自底圖 OSM 抽取收錄 ${poiSummaryById.get('poi-parks')!.taipeiCount} 處公園點位。`
            : `官方清單 ${poiSummaryById.get('poi-parks')!.rawCount} 筆，地理編碼定位並與 OSM 同名去重合併後共收錄 ${poiSummaryById.get('poi-parks')!.taipeiCount} 處。`)
          : null,
      },
      importedAt: poiSummaryById.has('poi-parks') ? importedAt : null,
      serviceType: poiSummaryById.has('poi-parks') ? 'static' : 'none',
      sources: descriptor.parks.sources,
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
        area: `${cityName}範圍內之加油站與液化石油氣加氣站`,
        includedCategories: ['加油站（中油與他牌）', '中油液化石油氣加氣站'],
        excludedCategories: ['聯絡電話', '站址詳細門牌'],
        notes: poiSummaryById.has('poi-fuel') ? `收錄${cityName}內 ${poiSummaryById.get('poi-fuel')!.taipeiCount} 站。` : null,
      },
      importedAt: poiSummaryById.has('poi-fuel') ? importedAt : null,
      serviceType: poiSummaryById.has('poi-fuel') ? 'static' : 'none',
      sources: [genericSourceCpc, genericSourceOsm],
    },
    {
      id: 'poi-nimby-facilities',
      title: '嫌惡設施（變電所、電塔、殯葬、廢棄物、污水等）',
      group: 'nimby',
      dataUrl: poiSummaryById.has('poi-nimby-facilities') ? `/data/${releaseId}/poi/nimby-facilities.geojson` : null,
      status: poiSummaryById.has('poi-nimby-facilities') ? 'available' : 'unavailable',
      reason: poiSummaryById.has('poi-nimby-facilities') ? null : { code: 'missing-poi-raw', message: '本機尚未抽取鄰避設施點位。' },
      usageNotice: '設施位置僅供參考，是否構成困擾因人而異。© OpenStreetMap contributors。覆蓋不完整，缺漏處不代表不存在。',
      coverage: {
        area: `${cityName}範圍內之變電所、高壓電塔、殯葬設施、納骨塔、焚化／廢棄物場、垃圾掩埋場、污水處理廠、瓦斯儲槽／整壓站、寺廟／宮廟、矯正機關與機場`,
        includedCategories: ['變電所', '高壓電塔', '殯葬設施（殯儀館／公墓等）', '納骨塔', '焚化／廢棄物場', '垃圾掩埋場', '污水處理廠', '瓦斯儲槽／整壓站', '寺廟／宮廟（是否計分由使用者設定決定，預設不計分）', '矯正機關（僅呈現不計分）', '機場（僅呈現不計分）'],
        excludedCategories: ['土壤及地下水污染場址（8817 需金鑰未納入）', '行動通信基地台（NCC 不開放精確座標）', '特種行業（無合法公開清冊）', '私人聯絡資訊'],
        notes: poiSummaryById.has('poi-nimby-facilities') ? `收錄${cityName}內 ${poiSummaryById.get('poi-nimby-facilities')!.taipeiCount} 處設施。` : null,
      },
      importedAt: poiSummaryById.has('poi-nimby-facilities') ? importedAt : null,
      serviceType: poiSummaryById.has('poi-nimby-facilities') ? 'static' : 'none',
      sources: [genericSourceOsm],
    },
    ...buildOsmAmenityLayerEntries({
      releaseId,
      cityName,
      importedAt,
      poiSummaryById,
      osmSource: genericSourceOsm,
    }),
    {
      id: 'address-search',
      title: `${cityName}門牌離線搜尋`,
      group: 'search',
      dataUrl: addressStats ? `/data/${releaseId}/search/roads.json` : null,
      status: addressStats ? 'available' : 'unavailable',
      reason: addressStats ? null : { code: 'address-data-not-provided', message: addressUnavailableMessages[descriptor.cityId] ?? `${cityName}門牌位置資料尚未取得，暫不提供門牌離線搜尋。` },
      usageNotice: '門牌位置僅供定位參考，實際以主管機關資料為準。',
      coverage: {
        area: `${cityName}全區門牌`,
        includedCategories: ['行政區', '路街段', '巷弄號與定位座標（WGS84）'],
        excludedCategories: ['樓層與戶別', '交易價格與交易編號'],
        notes: addressStats
          ? `收錄 ${addressStats.totalRoads} 條路街段、${addressStats.uniqueAddresses.toLocaleString('zh-TW')} 筆不重複門牌（TWD97 TM2 轉 WGS84，切分為 ${addressStats.shardCount} 個分檔）。${descriptor.hitRateNote ? ` ${descriptor.hitRateNote}` : ''}`
          : null,
      },
      importedAt: addressStats ? importedAt : null,
      serviceType: addressStats ? 'static' : 'none',
      sources: [addressSource],
    },
  ];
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
  if (command && /^(local|public)-[a-z]+$/.test(command)) {
    const descriptor = GENERIC_CITY_DESCRIPTORS[command.replace(/^(local|public)-/, '')];
    if (descriptor) {
      const isPublicMode = command.startsWith('public-');
      const outputRootDir = args[0]
        ? path.resolve(args[0])
        : path.resolve(isPublicMode ? `data/cache/public-release/staging-${descriptor.cityId}` : 'dist');
      await assembleGenericCity(descriptor, outputRootDir, isPublicMode);
      return;
    }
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
        schools: await loadSchools('taipei'),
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
    // 6.1 自然災害分級圖層（2026-12-10 四災進評分；須在評分前寫入，build-livability-scores 讀檔餵給量測器）
    const hazardLayers = await stageHazardLayers(
      'taipei',
      [TAIPEI_BBOX.minLng, TAIPEI_BBOX.minLat, TAIPEI_BBOX.maxLng, TAIPEI_BBOX.maxLat],
      releaseDataDir,
    );
    const livabilitySummary = pricePointsSummary && poiResult && priceSummary && hasFloodRaw
      ? await generateLivabilityScores({
        releaseDataDir,
        pricePointsDir,
        cityId: 'taipei',
      })
      : null;
    const poiSummaryById = new Map((poiResult?.summaries ?? []).map((s) => [s.layerId, s]));

    const taipeiDoorplateSource = {
      sourceName: '臺北市民政局 臺北市門牌位置數值資料（資料集 155472）',
      sourceUrl: 'https://data.gov.tw/dataset/155472',
      licenseId: 'OGDL-Taiwan-1.0',
      licenseUrl: 'https://data.gov.tw/license',
      sourceUpdatedAt: '2026-12-02',
      sourceVersion: '20261202',
    };
    // 學區圖層（#98）
    const schoolZones = await writeSchoolZones({
      releaseDataDir,
      releaseId,
      cityName: '臺北市',
      doorplatePath: addressCsvPath,
      schools: hasAddressRaw ? await loadSchools('taipei') : undefined,
      addressSource: taipeiDoorplateSource,
    });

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
        scoringDataUrl: hazardLayers.fault ? `/data/${releaseId}/${HAZARD_FAULT_FILENAME}` : null,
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
        scoringDataUrl: hazardLayers.liquefaction ? `/data/${releaseId}/${HAZARD_LIQUEFACTION_FILENAME}` : null,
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
      buildHazardStaticLayerEntry({
        id: 'debris-flow',
        title: '土石流潛勢溪流影響範圍',
        releaseId,
        staged: hazardLayers.debrisFlow,
        filename: HAZARD_DEBRISFLOW_FILENAME,
        source: hazardDebrisFlowSource(hazardLayers.debrisFlowMeta),
        importedAt: '2026-12-07T00:00:00+08:00',
        usageNotice: '本資料為土石流潛勢溪流影響範圍，僅供環境參考與防災概覽，不可用於個案鑑定；落在影響範圍內依 Risk 高／中／低扣分，範圍外為無此風險。',
        coverageArea: '臺北市全區土石流潛勢溪流影響範圍',
        includedCategories: ['Risk 高（紅）', 'Risk 中（橙）', 'Risk 低（黃）'],
        excludedCategories: ['影響範圍外之建物（無此風險，不扣分）'],
        notes: `農業部農村發展及水土保持署土石流潛勢溪流影響範圍圖（${hazardLayers.debrisFlowMeta?.sourceYear ?? '114 年度'}）。`,
        missingCode: 'taipei-debris-flow-shp-not-downloaded',
        missingMessage: '土石流潛勢溪流影響範圍 SHP 尚未取得（data.moa.gov.tw 沙箱無法連線，待瀏覽器下載放置），暫不提供此圖層與逐棟計分。',
      }),
      buildHazardStaticLayerEntry({
        id: 'landslide-sensitive-zone',
        title: '山崩與地滑地質敏感區',
        releaseId,
        staged: hazardLayers.sensitive,
        filename: HAZARD_SENSITIVE_FILENAME,
        source: HAZARD_SOURCE_SENSITIVE,
        importedAt: '2026-12-07T00:00:00+08:00',
        usageNotice: '本資料為依法公告之地質敏感區（山崩與地滑類），僅供環境參考，實際法定範圍與基地調查規定請以經濟部公告為準；區內建物扣分，區外不扣分。',
        coverageArea: '臺北市全區山崩與地滑地質敏感區',
        includedCategories: ['山崩與地滑地質敏感區'],
        excludedCategories: ['敏感區範圍外之建物（無此風險，不扣分）'],
        notes: '經濟部地質調查及礦業管理中心地質敏感區（山崩與地滑類），110.7 修正公告。',
        missingCode: 'taipei-sensitive-shp-not-downloaded',
        missingMessage: '山崩與地滑地質敏感區 SHP 尚未取得，暫不提供此圖層與逐棟計分。',
      }),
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
        usageNotice: `各行政區逐棟環境參考分數之平均，僅供環境概覽參考；分數依公開公式計算（交通、生活機能、醫療、公園加權，淹水與嫌惡設施扣分），不是房價預測，也不是適居與否的結論。${buildHazardManifestText(hazardLayers).usageNote}`,
        coverage: {
          area: '臺北市 12 行政區',
          includedCategories: ['行政區逐棟參考分數平均（交通／生活機能／醫療／公園／自然災害扣分／嫌惡設施扣分）'],
          excludedCategories: buildHazardManifestText(hazardLayers).excludedCategories,
          notes: livabilitySummary
            ? `以近 4 季 ${livabilitySummary.buildingCount.toLocaleString('zh-TW')} 棟逐棟建物評分平均；公式與門檻見 src/livabilityScore.ts。`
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
      ...schoolZones.layers,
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
          taipeiDoorplateSource,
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
        title: '嫌惡設施（變電所、電塔、殯葬、廢棄物、污水等）',
        group: 'nimby',
        dataUrl: poiSummaryById.has('poi-nimby-facilities') ? `/data/${releaseId}/poi/nimby-facilities.geojson` : null,
        status: poiSummaryById.has('poi-nimby-facilities') ? 'available' : 'unavailable',
        reason: poiSummaryById.has('poi-nimby-facilities') ? null : { code: 'missing-poi-raw', message: '本機尚未抽取鄰避設施點位。' },
        usageNotice: '設施位置僅供參考，是否構成困擾因人而異。© OpenStreetMap contributors。覆蓋不完整，缺漏處不代表不存在。',
        coverage: {
          area: '臺北市範圍內之變電所、高壓電塔、殯葬設施、納骨塔、焚化／廢棄物場、垃圾掩埋場、污水處理廠、瓦斯儲槽／整壓站、寺廟／宮廟、矯正機關與機場',
          includedCategories: ['變電所', '高壓電塔', '殯葬設施（殯儀館／公墓等）', '納骨塔', '焚化／廢棄物場', '垃圾掩埋場', '污水處理廠', '瓦斯儲槽／整壓站', '寺廟／宮廟（是否計分由使用者設定決定，預設不計分）', '矯正機關（僅呈現不計分）', '機場（僅呈現不計分）'],
          excludedCategories: ['土壤及地下水污染場址（8817 需金鑰未納入）', '行動通信基地台（NCC 不開放精確座標）', '特種行業（無合法公開清冊）', '私人聯絡資訊'],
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
      ...buildOsmAmenityLayerEntries({
        releaseId,
        cityName: '臺北市',
        importedAt: '2026-12-09T00:00:00+08:00',
        poiSummaryById,
        osmSource: {
          sourceName: 'OpenStreetMap contributors / Protomaps',
          sourceUrl: 'https://www.openstreetmap.org/copyright',
          licenseId: 'ODbL-1.0',
          licenseUrl: 'https://opendatacommons.org/licenses/odbl/1-0/',
          sourceUpdatedAt: '2026-12-06',
          sourceVersion: '20261206',
        },
      }),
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

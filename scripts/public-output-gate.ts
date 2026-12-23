import { lstat, open, readdir, readFile } from 'node:fs/promises';
import path from 'node:path';
import { pathToFileURL } from 'node:url';
import { gunzipSync } from 'node:zlib';
import { z } from 'zod';
import { STATIC_ASSET_MAX_BYTES } from './check-assets.ts';
import { isPublicCommitteeName } from './committee-names.ts';

/** 公開成品允許的檔名與副檔名白名單。 */
export const PUBLIC_OUTPUT_FILENAME_PATTERN = /^[a-z0-9][a-z0-9._-]{0,127}\.(?:json|geojson|pmtiles|shard)$/;

/** 預設單檔大小嚴格上限（25 MiB = 26,214,400 bytes）。 */
export const DEFAULT_MAX_FILE_BYTES = STATIC_ASSET_MAX_BYTES;
/** 預設單城市公開輸出總大小上限（100 MiB）；城市可於 release.json 的 cities[].publicBundleMaxBytes 設定獨立額度，未設定時 fallback 本值。 */
export const DEFAULT_MAX_TOTAL_BYTES = 100 * 1024 * 1024;
/** 預設封裝解包最大允許位元組數（防壓縮炸彈）。 */
export const DEFAULT_MAX_UNCOMPRESSED_BYTES = STATIC_ASSET_MAX_BYTES - 1;

/** 禁用欄位名稱黑名單（小寫比對）：涵蓋憑證、非核可原始地址、來源列識別碼與原始列。 */
export const FORBIDDEN_FIELD_NAMES = new Set([
  'password',
  'passwd',
  'secret',
  'token',
  'api_key',
  'apikey',
  'access_token',
  'auth_token',
  'authorization',
  'private_key',
  'credential',
  'credentials',
  'cookie',
  'raw_address',
  'full_address',
  'street_address',
  'doorplate',
  'address',
  'addr',
  '門牌',
  '完整地址',
  '地址',
  'raw_row',
  'raw_record',
  'source_row_id',
  'row_id',
  'record_id',
  'original_row',
  'source_record',
  'raw_payload',
  '原始列',
]);

/** 公開 GeoJSON feature properties 預設允許白名單（僅去識別環境摘要欄位）。 */
export const DEFAULT_ALLOWED_PROPERTY_FIELDS = new Set([
  'id',
  'name',
  'category',
  'district',
  'level',
  'riskLevel',
  // 自然災害分級圖層公開去識別欄位（#14 四災進評分；皆為分級／版本詮釋資料，無門牌或個人資訊）
  'risk', // 土石流 hazard-debrisflow.geojson：high／medium／low（計分與圖層著色皆讀此欄）
  'type', // 活動斷層 hazard-fault.geojson：斷層分類
  'year', // 土壤液化 hazard-liquefaction.geojson：圖元資料年度（2021／2026）
  'kind', // 地質敏感區 hazard-sensitive.geojson：圖層種類識別
  'value',
  'unit',
  'updatedAt',
  'sourceId',
  'label',
  'count',
  'metric',
  'layer',
  // 淹水潛勢公開去識別欄位（源自北市 121550 KML）
  'scenario',
  'rainfallUnit',
  'depthLevel',
  'depthUnit',
  'minDepthCm',
  'sourceYear',
  'polygonCount',
  // 實價登錄行政區彙總與行政區界公開去識別欄位（無任何門牌或列級鍵）
  'avgPricePerPing',
  'avgPriceWanPerPing',
  'sampleCount',
  'lowSample',
  'priorAvgPricePerPing',
  'priorAvgPriceWanPerPing',
  'priorSampleCount',
  'yoyChangePct',
  'period',
  'priorPeriod',
  'labelLng',
  'labelLat',
  'bbox',
  'isSynthetic',
  // 行政區環境參考分數彙總（僅區級平均，無逐棟或門牌資訊）
  'scoreTotal',
  'scoreTotalWithTemple',
  'scoreTransit',
  'scoreLiving',
  'scoreMedical',
  'scorePark',
  // 縣市分數行政區彙總（雙分數，2026-12-11；僅區級平均與門檻版本，無逐棟資訊）
  'scoreLocalTotal',
  'scoreLocalTotalWithTemple',
  'scoreLocalTransit',
  'scoreLocalLiving',
  'scoreLocalMedical',
  'scoreLocalPark',
  'scoreThresholdVersion',
  'hazardDeduction',
  'nimbyDeduction',
  'nimbyDeductionWithTemple',
  'scoredBuildingCount',
]);

/** 僅限 poi/*.geojson 的設施點位屬性。 */
const POI_ALLOWED_PROPERTY_FIELDS = new Set([
  'id',
  'name',
  'subcategory',
  'iconKey',
  'source',
  'updatedAt',
]);

const POI_FORBIDDEN_FIELD_NAMES = new Set([...FORBIDDEN_FIELD_NAMES, 'phone', '電話', '住址', '負責人']);

/** 門牌搜尋索引（search/ 例外）仍嚴格禁止出現的交易價格、交易編號與憑證欄位。 */
const SEARCH_INDEX_FORBIDDEN_FIELDS = new Set([
  'password',
  'passwd',
  'secret',
  'token',
  'api_key',
  'apikey',
  'access_token',
  'auth_token',
  'authorization',
  'private_key',
  'credential',
  'credentials',
  'cookie',
  'raw_row',
  'raw_record',
  'source_row_id',
  'row_id',
  'record_id',
  'original_row',
  'source_record',
  'raw_payload',
  '原始列',
  'serial_number',
  'transaction_id',
  'transaction_number',
  '編號',
  '移轉編號',
  'total_price',
  'unit_price',
  'price',
  'avgpriceperping',
  'avgpricewanperping',
  '總價元',
  '單價元平方公尺',
]);

/** 本機專用輸出（local-only/）在 --allow-local-only 放行模式下，仍嚴格禁止出現的交易編號、移轉編號、備註原文與憑證欄位。 */
const LOCAL_ONLY_FORBIDDEN_FIELDS = new Set([
  'password',
  'passwd',
  'secret',
  'token',
  'api_key',
  'apikey',
  'access_token',
  'auth_token',
  'authorization',
  'private_key',
  'credential',
  'credentials',
  'cookie',
  'raw_row',
  'raw_record',
  'source_row_id',
  'row_id',
  'record_id',
  'original_row',
  'source_record',
  'raw_payload',
  '原始列',
  'serial_number',
  'serialnumber',
  'transaction_id',
  'transactionid',
  'transaction_number',
  'transfer_id',
  'transfer_number',
  '編號',
  '移轉編號',
  '交易編號',
  '備註',
  'raw_note',
  'the_note',
  'note',
  // 學區（#64）只公開校名；里、鄰僅供建置時比對
  'village',
  'villages',
  'neighbor',
  'lin',
  'lins',
  '村里',
  '里',
  '鄰',
]);

/** 學區圖層 school-zones/*.geojson（#98）：只准分區示意需要的屬性，里、鄰一律不准。 */
const SCHOOL_ZONE_ALLOWED_PROPERTY_FIELDS = new Set(['kind', 'label', 'freeLabel', 'needsConfirm', 'value']);
const SCHOOL_ZONE_FORBIDDEN_FIELD_NAMES = new Set([...FORBIDDEN_FIELD_NAMES, ...LOCAL_ONLY_FORBIDDEN_FIELDS]);

/** price-points 逐棟點位允許的 properties；清冊的地址、人名、電話欄位一律進不來。 */
const PRICE_POINTS_ALLOWED_PROPERTY_FIELDS = new Set([
  'id', 'address', 'district', 'count', 'nonSpecialCount', 'avgUnitPriceWan', 'buildingType',
  'buildingCategory', 'totalFloors', 'hasElevator', 'hasManagementOrg', 'builtYearMonth', 'ageYears',
  'ageTier', 'latest', 'latestAny', 'transactions', 'livability', 'schools', 'committeeName',
]);

/** 逐棟點位的屬性白名單，以及管理委員會名稱（#73）的值檢查。 */
function inspectPricePointProperties(value: unknown, filename: string, violations: GateViolation[]): void {
  const features = (value as { features?: unknown } | null)?.features;
  if (!Array.isArray(features)) return;
  for (const feature of features) {
    for (const [key, nested] of Object.entries((feature?.properties ?? {}) as Record<string, unknown>)) {
      if (!PRICE_POINTS_ALLOWED_PROPERTY_FIELDS.has(key)) {
        // 黑名單欄位已由 inspectLocalOnlyValue 回報，不重複列
        if (LOCAL_ONLY_FORBIDDEN_FIELDS.has(key.toLowerCase())) continue;
        violations.push({ code: 'forbidden-field-rejected', file: filename, field: key, detail: `屬性欄位不在核可白名單內：${key}` });
      } else if (key === 'committeeName' && !isPublicCommitteeName(nested)) {
        violations.push({ code: 'sensitive-value-rejected', file: filename, detail: '管理委員會名稱格式不符（可能含地址、人名或電話）。' });
      }
    }
  }
}

/** 公開 Actions artifact 僅允許的潔淨報告檔名白名單。 */
export const ALLOWED_PUBLIC_ARTIFACT_PATTERN = /^[a-z0-9][a-z0-9._-]{0,63}-report\.json$/;

export type GateViolationCode =
  | 'LOCAL_ONLY_PRESENT'
  | 'raw-path-rejected'
  | 'path-traversal-rejected'
  | 'symlink-rejected'
  | 'disallowed-filename-rejected'
  | 'unknown-container-rejected'
  | 'oversized-package-rejected'
  | 'invalid-json-rejected'
  | 'forbidden-field-rejected'
  | 'sensitive-value-rejected'
  | 'missing-license-rejected'
  | 'missing-manifest-rejected'
  | 'raw-artifact-rejected';

export type GateViolation = {
  code: GateViolationCode;
  file?: string;
  field?: string;
  detail: string;
};

export type PublicOutputGateOptions = {
  maxFileBytes?: number;
  maxTotalBytes?: number;
  maxUncompressedBytes?: number;
  allowedPropertyFields?: ReadonlySet<string>;
  allowLocalOnly?: boolean;
};

export type PublicOutputGateReport = {
  ok: boolean;
  checkedFiles: number;
  approvedFiles: string[];
  totalBytes: number;
  violationCodes: GateViolationCode[];
  violations: GateViolation[];
};

const licenseSourceSchema = z.object({
  sourceName: z.string().trim().min(1).nullable(),
  sourceUrl: z.string().trim().min(1).nullable(),
  licenseId: z.string().trim().min(1),
  licenseUrl: z.string().trim().min(1).refine((v) => {
    if (!URL.canParse(v)) return false;
    const u = new URL(v);
    return (u.protocol === 'http:' || u.protocol === 'https:') && !u.username && !u.password;
  }),
  sourceUpdatedAt: z.string().nullable(),
  sourceVersion: z.string().nullable(),
});

const manifestForGateSchema = z.object({
  schemaVersion: z.literal(1),
  releaseId: z.string().regex(/^[a-z0-9][a-z0-9_-]{0,63}$/),
  layers: z.array(z.object({
    id: z.string().regex(/^[a-z0-9][a-z0-9_-]*$/),
    dataUrl: z.string().trim().min(1).nullable(),
    status: z.enum(['available', 'degraded', 'unavailable', 'unknown']),
    usageNotice: z.string().trim().min(1),
    sources: z.array(z.unknown()),
  })),
});

/** 遮罩日誌文字中的憑證、帶金鑰 URL 與詳細門牌地址，避免敏感值外洩。 */
export function sanitizeLogText(input: string): string {
  return input
    // 帶 user:pass@ 的 URL
    .replace(/\bhttps?:\/\/[^\s/@]+:[^\s/@]+@[^\s"'<>]+/gi, '[REDACTED_URL]')
    // 帶敏感查詢參數的 URL（api_key, key, token, secret, auth, signature）
    .replace(/\b(https?:\/\/[^\s?#"'<>]+)\?[^\s"'<>]*(?:api[_-]?key|token|secret|key|auth|sig|password)=[^\s"'<>]*/gi, '$1?[REDACTED_QUERY]')
    // Authorization / Bearer / JWT / 常見金鑰前綴
    .replace(/\b(?:authorization\s*[:=]\s*(?:bearer\s+)?[^\s,;]+|bearer\s+[a-z0-9._~+/=-]+|eyJ[a-z0-9_-]+\.[a-z0-9_-]+\.[a-z0-9_-]+|(?:sk|pk|ghp|gho|cf|pat)[_-][a-z0-9_-]{6,})\b/gi, '[REDACTED_SECRET]')
    // 常見 key=value 憑證格式
    .replace(/\b(?:api[_-]?key|token|secret|password|passwd|credential)\s*[:=]\s*[^\s,;"'}]+/gi, '[REDACTED_SECRET]')
    // 台灣詳細門牌地址（縣市/區鄉鎮 + 路街段巷弄 + 號）
    .replace(/(?:[臺台]北市|新北市|桃園市|[臺台]中市|[臺台]南市|高雄市|[\p{Script=Han}]{2}[縣市])?[\p{Script=Han}]{1,4}[區鄉鎮市][\p{Script=Han}]{1,12}[路街道][\p{Script=Han}\d]{0,12}?\d+號(?:[\p{Script=Han}\d]{0,8}[樓室])?/gu, '[REDACTED_ADDRESS]');
}

/** 檢查路徑是否指向原始下載區（data/raw）或含路徑逃逸。 */
export function validateCandidatePath(rawPath: string): GateViolation | null {
  const normalized = rawPath.replace(/\\/g, '/');
  if (normalized.includes('\0') || /(^|\/)\.\.(\/|$)/.test(normalized)) {
    return {
      code: 'path-traversal-rejected',
      detail: '路徑包含不允許的向上跳脫或空字元。',
    };
  }
  if (/(^|\/)data\/raw(\/|$)/i.test(normalized) || /(^|\/)\.env(?:\.|$)/i.test(normalized)) {
    return {
      code: 'raw-path-rejected',
      detail: '禁止讀取或發布 data/raw 或環境憑證路徑。',
    };
  }
  return null;
}

/** 依檔案開頭魔術位元組偵測不允許的封裝容器或壓縮炸彈。 */
function inspectContainerHeader(
  header: Uint8Array,
  fullBuffer: Buffer,
  filename: string,
  maxUncompressedBytes: number,
): GateViolation | null {
  const isZip = header.length >= 4 && header[0] === 0x50 && header[1] === 0x4b && (header[2] === 0x03 || header[2] === 0x05);
  const is7z = header.length >= 6 && header[0] === 0x37 && header[1] === 0x7a && header[2] === 0xbc && header[3] === 0xaf;
  const isRar = header.length >= 4 && header[0] === 0x52 && header[1] === 0x61 && header[2] === 0x72 && header[3] === 0x21;
  const isBzip2 = header.length >= 3 && header[0] === 0x42 && header[1] === 0x5a && header[2] === 0x68;
  const isXz = header.length >= 6 && header[0] === 0xfd && header[1] === 0x37 && header[2] === 0x7a && header[3] === 0x58 && header[4] === 0x5a;
  const isTar = fullBuffer.length >= 265 && fullBuffer.subarray(257, 262).toString('ascii') === 'ustar';

  if (isZip || is7z || isRar || isBzip2 || isXz || isTar) {
    return {
      code: 'unknown-container-rejected',
      file: filename,
      detail: '偵測到不允許的封裝容器格式。',
    };
  }

  // GZIP 魔術位元組：檢查解包大小是否超過預算，且不允許在公開 JSON/GeoJSON 中偽裝壓縮封裝
  const isGzip = header.length >= 2 && header[0] === 0x1f && header[1] === 0x8b;
  if (isGzip) {
    try {
      const unpacked = gunzipSync(fullBuffer, { maxOutputLength: maxUncompressedBytes });
      if (unpacked.byteLength > maxUncompressedBytes) {
        return {
          code: 'oversized-package-rejected',
          file: filename,
          detail: '封裝解包大小超過預算上限。',
        };
      }
    } catch {
      return {
        code: 'oversized-package-rejected',
        file: filename,
        detail: '壓縮封裝解包失敗或超過安全解包預算。',
      };
    }
    return {
      code: 'unknown-container-rejected',
      file: filename,
      detail: '公開輸出不接受未經核可的 gzip 封裝容器。',
    };
  }

  return null;
}

/** 檢查字串是否含憑證或帶金鑰 URL（供 search/ 官方門牌索引例外使用，不含地址誤判）。 */
function containsCredentialOrKeyedUrl(value: string): boolean {
  const withoutCred = value
    .replace(/\bhttps?:\/\/[^\s/@]+:[^\s/@]+@[^\s"'<>]+/gi, '[REDACTED_URL]')
    .replace(/\b(https?:\/\/[^\s?#"'<>]+)\?[^\s"'<>]*(?:api[_-]?key|token|secret|key|auth|sig|password)=[^\s"'<>]*/gi, '$1?[REDACTED_QUERY]')
    .replace(/\b(?:authorization\s*[:=]\s*(?:bearer\s+)?[^\s,;]+|bearer\s+[a-z0-9._~+/=-]+|eyJ[a-z0-9_-]+\.[a-z0-9_-]+\.[a-z0-9_-]+|(?:sk|pk|ghp|gho|cf|pat)[_-][a-z0-9_-]{6,})\b/gi, '[REDACTED_SECRET]')
    .replace(/\b(?:api[_-]?key|token|secret|password|passwd|credential)\s*[:=]\s*[^\s,;"'}]+/gi, '[REDACTED_SECRET]');
  return withoutCred !== value;
}

/** 檢核 search/ 官方門牌索引檔：只允許純定位資料，嚴禁交易價格、交易編號與憑證。 */
function inspectSearchIndexValue(value: unknown, filename: string, violations: GateViolation[]): void {
  if (typeof value === 'string') {
    if (containsCredentialOrKeyedUrl(value)) {
      violations.push({
        code: 'sensitive-value-rejected',
        file: filename,
        detail: '搜尋索引內容包含疑似憑證或帶金鑰網址。',
      });
    }
    return;
  }
  if (Array.isArray(value)) {
    for (const item of value) inspectSearchIndexValue(item, filename, violations);
    return;
  }
  if (value && typeof value === 'object') {
    for (const [key, nested] of Object.entries(value as Record<string, unknown>)) {
      const lower = key.toLowerCase();
      if (SEARCH_INDEX_FORBIDDEN_FIELDS.has(lower) || SEARCH_INDEX_FORBIDDEN_FIELDS.has(key)) {
        violations.push({
          code: 'forbidden-field-rejected',
          file: filename,
          field: key,
          detail: `門牌搜尋索引禁止包含交易或憑證欄位：${key}`,
        });
        continue;
      }
      inspectSearchIndexValue(nested, filename, violations);
    }
  }
}

/** 檢核 local-only/ 本機專用檔：允許門牌與白名單成交摘要，但仍嚴禁交易編號、移轉編號、備註原文與憑證。 */
function inspectLocalOnlyValue(value: unknown, filename: string, violations: GateViolation[]): void {
  if (typeof value === 'string') {
    if (containsCredentialOrKeyedUrl(value)) {
      violations.push({
        code: 'sensitive-value-rejected',
        file: filename,
        detail: '本機專用檔案內容包含疑似憑證或帶金鑰網址。',
      });
    }
    return;
  }
  if (Array.isArray(value)) {
    for (const item of value) inspectLocalOnlyValue(item, filename, violations);
    return;
  }
  if (value && typeof value === 'object') {
    for (const [key, nested] of Object.entries(value as Record<string, unknown>)) {
      const lower = key.toLowerCase();
      if (LOCAL_ONLY_FORBIDDEN_FIELDS.has(lower) || LOCAL_ONLY_FORBIDDEN_FIELDS.has(key)) {
        violations.push({
          code: 'forbidden-field-rejected',
          file: filename,
          field: key,
          detail: `本機專用檔案仍禁止包含交易編號、移轉編號、備註原文或憑證欄位：${key}`,
        });
        continue;
      }
      inspectLocalOnlyValue(nested, filename, violations);
    }
  }
}

/** 偵測字串值是否包含敏感資訊（憑證、帶金鑰 URL 或門牌地址）。 */
function containsSensitiveValue(value: string): boolean {
  return sanitizeLogText(value) !== value;
}

/** 遞迴檢查 JSON／GeoJSON 物件欄位是否命中黑名單、白名單（Feature.properties）或敏感值。 */
function inspectJsonValue(
  value: unknown,
  filename: string,
  allowedPropertyFields: ReadonlySet<string>,
  forbiddenFieldNames: ReadonlySet<string>,
  inFeatureProperties: boolean,
  violations: GateViolation[],
): void {
  if (typeof value === 'string') {
    if (containsSensitiveValue(value)) {
      violations.push({
        code: 'sensitive-value-rejected',
        file: filename,
        detail: '欄位內容包含疑似憑證、帶金鑰網址或詳細門牌地址。',
      });
    }
    return;
  }

  if (Array.isArray(value)) {
    for (const item of value) {
      inspectJsonValue(item, filename, allowedPropertyFields, forbiddenFieldNames, false, violations);
    }
    return;
  }

  if (value && typeof value === 'object') {
    const record = value as Record<string, unknown>;
    const isGeoFeature = record.type === 'Feature' && typeof record.properties === 'object';
    for (const [key, nested] of Object.entries(record)) {
      const lowerKey = key.toLowerCase();
      if (forbiddenFieldNames.has(lowerKey) || forbiddenFieldNames.has(key)) {
        violations.push({
          code: 'forbidden-field-rejected',
          file: filename,
          field: key,
          detail: `偵測到禁用欄位：${key}`,
        });
        continue;
      }
      if (inFeatureProperties && !allowedPropertyFields.has(key)) {
        violations.push({
          code: 'forbidden-field-rejected',
          file: filename,
          field: key,
          detail: `屬性欄位不在核可白名單內：${key}`,
        });
        continue;
      }
      const nextInProps = isGeoFeature && key === 'properties';
      inspectJsonValue(nested, filename, allowedPropertyFields, forbiddenFieldNames, nextInProps, violations);
    }
  }
}

/** 檢核公開輸出目錄內的全部檔案：路徑、封裝大小、欄位白／黑名單與授權證據。 */
export async function validatePublicOutputDirectory(
  targetDir: string,
  options: PublicOutputGateOptions = {},
): Promise<PublicOutputGateReport> {
  const maxFileBytes = options.maxFileBytes ?? DEFAULT_MAX_FILE_BYTES;
  const maxTotalBytes = options.maxTotalBytes ?? DEFAULT_MAX_TOTAL_BYTES;
  const maxUncompressedBytes = options.maxUncompressedBytes ?? DEFAULT_MAX_UNCOMPRESSED_BYTES;
  const allowedPropertyFields = options.allowedPropertyFields ?? DEFAULT_ALLOWED_PROPERTY_FIELDS;
  const allowLocalOnly = options.allowLocalOnly ?? false;

  const violations: GateViolation[] = [];
  const approvedFiles: string[] = [];
  let checkedFiles = 0;
  let totalBytes = 0;

  const pathCheck = validateCandidatePath(targetDir);
  if (pathCheck) {
    violations.push(pathCheck);
    return finalizeReport(checkedFiles, approvedFiles, totalBytes, violations);
  }

  const resolvedRoot = path.resolve(targetDir);
  let rootStat;
  try {
    rootStat = await lstat(resolvedRoot);
  } catch {
    violations.push({
      code: 'raw-path-rejected',
      detail: '找不到指定的公開輸出目錄。',
    });
    return finalizeReport(checkedFiles, approvedFiles, totalBytes, violations);
  }

  if (rootStat.isSymbolicLink() || !rootStat.isDirectory()) {
    violations.push({
      code: 'symlink-rejected',
      detail: '公開輸出根目錄不可為符號連結或非目錄。',
    });
    return finalizeReport(checkedFiles, approvedFiles, totalBytes, violations);
  }

  const discoveredFiles: { relativePath: string; fullPath: string; size: number }[] = [];

  async function walk(currentDir: string): Promise<void> {
    const entries = await readdir(currentDir, { withFileTypes: true });
    for (const entry of entries) {
      const fullPath = path.join(currentDir, entry.name);
      const relativePath = path.relative(resolvedRoot, fullPath).split(path.sep).join('/');
      const candidateIssue = validateCandidatePath(relativePath);
      if (candidateIssue) {
        violations.push({ ...candidateIssue, file: relativePath });
        continue;
      }

      const stat = await lstat(fullPath);
      if (stat.isSymbolicLink()) {
        violations.push({
          code: 'symlink-rejected',
          file: relativePath,
          detail: '公開輸出目錄禁止包含符號連結。',
        });
        continue;
      }

      if (stat.isDirectory()) {
        const lowerName = entry.name.toLowerCase();
        if (lowerName === 'raw' || lowerName === 'cache') {
          violations.push({
            code: 'raw-path-rejected',
            file: relativePath,
            detail: '公開輸出目錄禁止包含原始或快取子目錄。',
          });
          continue;
        }
        if (lowerName === 'local-only' && !allowLocalOnly) {
          violations.push({
            code: 'LOCAL_ONLY_PRESENT',
            file: relativePath,
            detail: '偵測到本機專用 local-only/ 目錄；公開輸出閘門預設拒收，僅本機驗證可加 --allow-local-only。',
          });
          continue;
        }
        await walk(fullPath);
        continue;
      }

      if (stat.isFile()) {
        discoveredFiles.push({ relativePath, fullPath, size: stat.size });
      }
    }
  }

  await walk(resolvedRoot);

  let manifestParsed: z.infer<typeof manifestForGateSchema> | null = null;
  let hasAuthorizedAddressSearch = false;
  let hasAuthorizedPricePoints = false;
  const searchIndexFiles: string[] = [];
  const pricePointsFiles: string[] = [];
  let hasAuthorizedSchoolZones = false;
  const schoolZoneFiles: string[] = [];

  // 先把 manifest.json 排到最前面解析，以確認是否具備 address-search 的授權證據
  discoveredFiles.sort((a, b) => (a.relativePath === 'manifest.json' ? -1 : b.relativePath === 'manifest.json' ? 1 : a.relativePath.localeCompare(b.relativePath)));

  for (const file of discoveredFiles) {
    checkedFiles += 1;
    totalBytes += file.size;
    const baseName = path.posix.basename(file.relativePath);
    const isUnderSearchDir = file.relativePath.startsWith('search/');
    const isUnderPricePointsDir = file.relativePath.startsWith('price-points/');
    const isUnderLocalOnlyDir = file.relativePath === 'local-only' || file.relativePath.startsWith('local-only/') || file.relativePath.includes('/local-only/');
    const fileViolationsBefore = violations.length;

    if (isUnderLocalOnlyDir && !allowLocalOnly) {
      violations.push({
        code: 'LOCAL_ONLY_PRESENT',
        file: file.relativePath,
        detail: '偵測到本機專用 local-only/ 檔案；公開輸出閘門預設拒收。',
      });
      continue;
    }

    if (!PUBLIC_OUTPUT_FILENAME_PATTERN.test(baseName)) {
      violations.push({
        code: 'disallowed-filename-rejected',
        file: file.relativePath,
        detail: '檔名或副檔名不符合公開成品白名單。',
      });
      continue;
    }

    if (file.size >= maxFileBytes) {
      violations.push({
        code: 'oversized-package-rejected',
        file: file.relativePath,
        detail: `單檔大小 ${file.size} bytes 未嚴格小於上限 ${maxFileBytes} bytes。`,
      });
      continue;
    }

    const isJsonLike = baseName.endsWith('.json') || baseName.endsWith('.geojson');
    // 只讀檔頭判斷未知容器；JSON/GeoJSON 讀完整內容檢查欄位與封裝
    if (isJsonLike) {
      const buf = await readFile(file.fullPath);
      const containerIssue = inspectContainerHeader(buf.subarray(0, 16), buf, file.relativePath, maxUncompressedBytes);
      if (containerIssue) {
        violations.push(containerIssue);
        continue;
      }

      let parsed: unknown;
      try {
        parsed = JSON.parse(buf.toString('utf8')) as unknown;
      } catch {
        violations.push({
          code: 'invalid-json-rejected',
          file: file.relativePath,
          detail: 'JSON／GeoJSON 檔案解析失敗。',
        });
        continue;
      }

      if (isUnderLocalOnlyDir) {
        inspectLocalOnlyValue(parsed, file.relativePath, violations);
      } else if (isUnderPricePointsDir) {
        pricePointsFiles.push(file.relativePath);
        inspectLocalOnlyValue(parsed, file.relativePath, violations);
        inspectPricePointProperties(parsed, file.relativePath, violations);
      } else if (isUnderSearchDir) {
        searchIndexFiles.push(file.relativePath);
        inspectSearchIndexValue(parsed, file.relativePath, violations);
      } else if (file.relativePath.startsWith('school-zones/')) {
        schoolZoneFiles.push(file.relativePath);
        inspectJsonValue(
          parsed,
          file.relativePath,
          SCHOOL_ZONE_ALLOWED_PROPERTY_FIELDS,
          SCHOOL_ZONE_FORBIDDEN_FIELD_NAMES,
          false,
          violations,
        );
      } else {
        const isPoiGeoJson = /^poi\/[^/]+\.geojson$/.test(file.relativePath);
        inspectJsonValue(
          parsed,
          file.relativePath,
          isPoiGeoJson ? POI_ALLOWED_PROPERTY_FIELDS : allowedPropertyFields,
          isPoiGeoJson ? POI_FORBIDDEN_FIELD_NAMES : FORBIDDEN_FIELD_NAMES,
          false,
          violations,
        );
      }

      if (baseName === 'manifest.json') {
        const result = manifestForGateSchema.safeParse(parsed);
        if (!result.success) {
          violations.push({
            code: 'missing-manifest-rejected',
            file: file.relativePath,
            detail: 'manifest.json 結構不符發行契約。',
          });
        } else {
          manifestParsed = result.data;
          for (const layer of result.data.layers) {
            if (layer.dataUrl === null) continue;
            if (!allowLocalOnly && /(^|\/)local-only(\/|$)/.test(layer.dataUrl)) {
              violations.push({
                code: 'LOCAL_ONLY_PRESENT',
                file: file.relativePath,
                field: `layers.${layer.id}.dataUrl`,
                detail: `圖層 ${layer.id} 指向本機專用 local-only/ 路徑，公開輸出預設拒收。`,
              });
            }
            if (layer.sources.length === 0) {
              violations.push({
                code: 'missing-license-rejected',
                file: file.relativePath,
                field: `layers.${layer.id}.sources`,
                detail: `圖層 ${layer.id} 含公開資料路徑但缺少來源與授權資訊。`,
              });
              continue;
            }
            let allSourcesLicensed = true;
            for (const source of layer.sources) {
              const parsedSrc = licenseSourceSchema.safeParse(source);
              if (!parsedSrc.success) {
                allSourcesLicensed = false;
                violations.push({
                  code: 'missing-license-rejected',
                  file: file.relativePath,
                  field: `layers.${layer.id}.sources`,
                  detail: `圖層 ${layer.id} 來源缺少有效的 licenseId 或 licenseUrl。`,
                });
              } else if (layer.id === 'address-search' && !parsedSrc.data.sourceVersion) {
                allSourcesLicensed = false;
              }
            }
            if (layer.id === 'address-search' && allSourcesLicensed) {
              hasAuthorizedAddressSearch = true;
            }
            if (layer.id === 'price-points' && allSourcesLicensed) {
              hasAuthorizedPricePoints = true;
            }
            if (layer.id.startsWith('school-') && allSourcesLicensed) {
              hasAuthorizedSchoolZones = true;
            }
          }
        }
      }
    } else {
      // 二進位檔（.pmtiles / .shard）檢查開頭魔術位元組，避免混入未核可容器
      const fh = await open(file.fullPath, 'r');
      try {
        const header = Buffer.alloc(Math.min(512, file.size));
        await fh.read(header, 0, header.length, 0);
        const containerIssue = inspectContainerHeader(header.subarray(0, 16), header, file.relativePath, maxUncompressedBytes);
        if (containerIssue) {
          violations.push(containerIssue);
          continue;
        }
      } finally {
        await fh.close();
      }
    }

    if (violations.length === fileViolationsBefore) {
      approvedFiles.push(file.relativePath);
    }
  }

  if (searchIndexFiles.length > 0 && !hasAuthorizedAddressSearch) {
    violations.push({
      code: 'missing-license-rejected',
      file: searchIndexFiles[0],
      detail: 'search/ 門牌索引缺少 manifest.json 中具備 licenseId、licenseUrl 與 sourceVersion 的 address-search 授權證據。',
    });
  }

  if (pricePointsFiles.length > 0 && !hasAuthorizedPricePoints) {
    violations.push({
      code: 'missing-license-rejected',
      file: pricePointsFiles[0],
      detail: 'price-points/ 逐棟成交檔案缺少 manifest.json 中具備授權資訊的 price-points 圖層證據。',
    });
  }

  if (schoolZoneFiles.length > 0 && !hasAuthorizedSchoolZones) {
    violations.push({
      code: 'missing-license-rejected',
      file: schoolZoneFiles[0],
      detail: 'school-zones/ 學區分區缺少 manifest.json 中具備授權資訊的學區圖層證據。',
    });
  }

  if (totalBytes > maxTotalBytes) {
    violations.push({
      code: 'oversized-package-rejected',
      detail: `公開輸出總大小 ${totalBytes} bytes 超過上限 ${maxTotalBytes} bytes。`,
    });
  }

  if (!manifestParsed) {
    const alreadyHasManifestViolation = violations.some((v) => v.code === 'missing-manifest-rejected');
    if (!alreadyHasManifestViolation) {
      violations.push({
        code: 'missing-manifest-rejected',
        detail: '公開輸出目錄缺少合法的 manifest.json 授權清單。',
      });
    }
  }

  return finalizeReport(checkedFiles, approvedFiles, totalBytes, violations);
}

function finalizeReport(
  checkedFiles: number,
  approvedFiles: string[],
  totalBytes: number,
  violations: GateViolation[],
): PublicOutputGateReport {
  const sanitizedViolations = violations.map((v) => ({
    ...v,
    detail: sanitizeLogText(v.detail),
  }));
  const violationCodes = [...new Set(sanitizedViolations.map((v) => v.code))];
  return {
    ok: sanitizedViolations.length === 0,
    checkedFiles,
    approvedFiles: sanitizedViolations.length === 0 ? approvedFiles : [],
    totalBytes,
    violationCodes,
    violations: sanitizedViolations,
  };
}

/** 過濾公開 Actions artifact 清單，確保只含去識別報告且排除任何原始／快取檔案。 */
export function buildPublicArtifactList(candidatePaths: readonly string[]): {
  ok: boolean;
  artifacts: string[];
  rejected: string[];
} {
  const artifacts: string[] = [];
  const rejected: string[] = [];

  for (const raw of candidatePaths) {
    const normalized = raw.replace(/\\/g, '/').replace(/^\.\//, '');
    const pathIssue = validateCandidatePath(normalized);
    const isCache = /(^|\/)data\/cache(\/|$)/i.test(normalized);
    const baseName = path.posix.basename(normalized);
    if (pathIssue || isCache || !ALLOWED_PUBLIC_ARTIFACT_PATTERN.test(baseName)) {
      rejected.push(normalized);
      continue;
    }
    artifacts.push(normalized);
  }

  return {
    ok: rejected.length === 0,
    artifacts,
    rejected,
  };
}

/** 產生可安全輸出於公開 CI 日誌的遮罩摘要字串（僅含錯誤代碼與統計）。 */
export function formatSanitizedGateLog(report: PublicOutputGateReport): string {
  const payload = {
    ok: report.ok,
    checkedFiles: report.checkedFiles,
    approvedFileCount: report.approvedFiles.length,
    totalBytes: report.totalBytes,
    violationCodes: report.violationCodes,
    violations: report.violations.map((v) => ({
      code: v.code,
      file: v.file ? sanitizeLogText(v.file) : undefined,
      field: v.field ? sanitizeLogText(v.field) : undefined,
      detail: sanitizeLogText(v.detail),
    })),
  };
  return sanitizeLogText(JSON.stringify(payload));
}

export type MultiCityGateCityReport = {
  cityId: string | null;
  releaseId: string;
  ok: boolean;
  checkedFiles: number;
  approvedFileCount: number;
  totalBytes: number;
  maxTotalBytes: number;
  violationCodes: GateViolationCode[];
  violations: GateViolation[];
};

export type MultiCityGateReport = {
  ok: boolean;
  mode: 'checked' | 'no-active-release' | 'no-assembled-release';
  checkedReleases: string[];
  skippedReleases: string[];
  checkedFiles: number;
  totalBytes: number;
  violationCodes: GateViolationCode[];
  cities: MultiCityGateCityReport[];
};

type ReleaseCityEntry = {
  id?: unknown;
  releaseId?: unknown;
  publicBundleMaxBytes?: unknown;
};

function parsePositiveIntegerBytes(value: unknown): number | null {
  if (typeof value === 'number' && Number.isInteger(value) && value > 0) {
    return value;
  }
  return null;
}

/** 由 release.json 查得指定城市（依 releaseId 或 cityId）的公開閘門額度，未設定時 fallback 為 100 MiB。 */
export async function resolveCityPublicBundleMaxBytes(
  releaseIdOrCityId: string,
  releaseConfigPath = path.resolve('release.json'),
): Promise<number> {
  try {
    const releaseRaw = JSON.parse(await readFile(releaseConfigPath, 'utf8')) as {
      cities?: ReleaseCityEntry[];
    };
    if (Array.isArray(releaseRaw.cities)) {
      for (const city of releaseRaw.cities) {
        if (city?.releaseId === releaseIdOrCityId || city?.id === releaseIdOrCityId) {
          const configured = parsePositiveIntegerBytes(city?.publicBundleMaxBytes);
          if (configured !== null) return configured;
        }
      }
    }
  } catch {
    // 找不到或解析失敗時一律 fallback 回保守預設 100 MiB
  }
  return DEFAULT_MAX_TOTAL_BYTES;
}

/** 依 release.json（頂層 releaseId 與 cities 陣列）逐城讀取獨立額度並驗證所有已組裝／同步的公開城市輸出目錄。 */
export async function validateConfiguredPublicReleases(options: {
  releaseConfigPath?: string;
  outputRootDir?: string;
  allowLocalOnly?: boolean;
  maxTotalBytes?: number;
} = {}): Promise<MultiCityGateReport> {
  const releaseConfigPath = options.releaseConfigPath ?? path.resolve('release.json');
  const outputRootDir = path.resolve(options.outputRootDir ?? 'dist');
  const releaseRaw = JSON.parse(await readFile(releaseConfigPath, 'utf8')) as {
    releaseId?: unknown;
    cities?: ReleaseCityEntry[];
  };

  type TargetCity = { cityId: string | null; releaseId: string; maxTotalBytes: number };
  const targets: TargetCity[] = [];
  const seen = new Set<string>();

  if (Array.isArray(releaseRaw.cities)) {
    for (const city of releaseRaw.cities) {
      if (typeof city?.releaseId === 'string' && city.releaseId.length > 0 && !seen.has(city.releaseId)) {
        seen.add(city.releaseId);
        const configuredMax = parsePositiveIntegerBytes(city.publicBundleMaxBytes);
        targets.push({
          cityId: typeof city.id === 'string' && city.id.length > 0 ? city.id : null,
          releaseId: city.releaseId,
          maxTotalBytes: options.maxTotalBytes ?? configuredMax ?? DEFAULT_MAX_TOTAL_BYTES,
        });
      }
    }
  }

  if (typeof releaseRaw.releaseId === 'string' && releaseRaw.releaseId.length > 0 && !seen.has(releaseRaw.releaseId)) {
    seen.add(releaseRaw.releaseId);
    targets.unshift({
      cityId: null,
      releaseId: releaseRaw.releaseId,
      maxTotalBytes: options.maxTotalBytes ?? DEFAULT_MAX_TOTAL_BYTES,
    });
  }

  if (targets.length === 0) {
    return {
      ok: true,
      mode: 'no-active-release',
      checkedReleases: [],
      skippedReleases: [],
      checkedFiles: 0,
      totalBytes: 0,
      violationCodes: [],
      cities: [],
    };
  }

  const checkedReleases: string[] = [];
  const skippedReleases: string[] = [];
  const cities: MultiCityGateCityReport[] = [];
  let checkedFiles = 0;
  let totalBytes = 0;
  const violationCodeSet = new Set<GateViolationCode>();

  for (const target of targets) {
    const candidateDir = path.join(outputRootDir, 'data', target.releaseId);
    try {
      await lstat(candidateDir);
    } catch {
      skippedReleases.push(target.releaseId);
      continue;
    }
    const report = await validatePublicOutputDirectory(candidateDir, {
      allowLocalOnly: options.allowLocalOnly,
      maxTotalBytes: target.maxTotalBytes,
    });
    const cityLabel = target.cityId ? `${target.cityId}（${target.releaseId}）` : target.releaseId;
    checkedReleases.push(target.releaseId);
    checkedFiles += report.checkedFiles;
    totalBytes += report.totalBytes;
    for (const code of report.violationCodes) violationCodeSet.add(code);
    cities.push({
      cityId: target.cityId,
      releaseId: target.releaseId,
      ok: report.ok,
      checkedFiles: report.checkedFiles,
      approvedFileCount: report.approvedFiles.length,
      totalBytes: report.totalBytes,
      maxTotalBytes: target.maxTotalBytes,
      violationCodes: report.violationCodes,
      violations: report.violations.map((v) => ({
        code: v.code,
        file: v.file ? sanitizeLogText(v.file) : undefined,
        field: v.field ? sanitizeLogText(v.field) : undefined,
        detail: sanitizeLogText(
          v.code === 'oversized-package-rejected' && !v.file
            ? `城市 ${cityLabel} ${v.detail}`
            : v.detail,
        ),
      })),
    });
  }

  if (checkedReleases.length === 0) {
    return {
      ok: true,
      mode: 'no-assembled-release',
      checkedReleases,
      skippedReleases,
      checkedFiles: 0,
      totalBytes: 0,
      violationCodes: [],
      cities: [],
    };
  }

  return {
    ok: cities.every((c) => c.ok),
    mode: 'checked',
    checkedReleases,
    skippedReleases,
    checkedFiles,
    totalBytes,
    violationCodes: [...violationCodeSet],
    cities,
  };
}

async function main() {
  const cliArgs = process.argv.slice(2);
  const allowLocalOnly = cliArgs.includes('--allow-local-only');
  const positionalArgs = cliArgs.filter((arg) => arg !== '--allow-local-only');
  const targetDir = positionalArgs[0];

  if (targetDir) {
    const releaseIdCandidate = path.basename(path.resolve(targetDir));
    const maxTotalBytes = await resolveCityPublicBundleMaxBytes(releaseIdCandidate);
    const report = await validatePublicOutputDirectory(targetDir, { allowLocalOnly, maxTotalBytes });
    const summary = JSON.parse(formatSanitizedGateLog(report)) as Record<string, unknown>;
    console.log(sanitizeLogText(JSON.stringify({ ...summary, releaseId: releaseIdCandidate, maxTotalBytes })));
    if (!report.ok) process.exitCode = 1;
    return;
  }

  // 無指定目錄時，依 release.json 逐城讀取獨立額度並檢查所有已組裝／同步的公開靜態資料目錄
  const report = await validateConfiguredPublicReleases({ allowLocalOnly });
  console.log(sanitizeLogText(JSON.stringify(report)));
  if (!report.ok) process.exitCode = 1;
}

if (process.argv[1] && import.meta.url === pathToFileURL(path.resolve(process.argv[1])).href) {
  await main();
}

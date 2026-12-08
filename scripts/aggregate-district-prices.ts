import { mkdir, readFile, writeFile } from 'node:fs/promises';
import path from 'node:path';
import { pathToFileURL } from 'node:url';
import { readTaipeiDistrictBoundaries } from './read-taipei-districts.ts';
import type { DistrictBoundary } from './read-taipei-districts.ts';

/** 1 坪約等於 3.305785 平方公尺。 */
export const SQM_PER_PING = 3.305785;

/** 異常單價排除門檻（元／坪）：排除 15 萬以下特殊低價與 400 萬以上極端異常值。 */
export const MIN_VALID_PRICE_PER_PING = 150_000;
export const MAX_VALID_PRICE_PER_PING = 4_000_000;

/** 區樣本數可靠門檻：低於此數標示「樣本少，僅供參考」且不顯示與去年同期變動 %。 */
export const MIN_RELIABLE_DISTRICT_SAMPLES = 30;

/** 近 4 個完整季與前一年同 4 季預設窗口設定。 */
export const DEFAULT_CURRENT_WINDOW = {
  seasons: ['114S4', '115S1', '115S2', '115S3'] as const,
  startDate: '2025-10-01',
  endDate: '2026-09-30',
  label: '2025 Q4～2026 Q3',
} as const;

export const DEFAULT_PRIOR_WINDOW = {
  seasons: ['113S4', '114S1', '114S2', '114S3'] as const,
  startDate: '2024-10-01',
  endDate: '2025-09-30',
  label: '2024 Q4～2025 Q3',
} as const;

export const TAIPEI_DISTRICTS = [
  '中山區', '中正區', '信義區', '內湖區', '北投區', '南港區',
  '士林區', '大同區', '大安區', '文山區', '松山區', '萬華區',
] as const;

export type DateWindow = {
  startDate: string; // YYYY-MM-DD (inclusive)
  endDate: string;   // YYYY-MM-DD (inclusive)
  label: string;
};

export type DistrictWindowAggregate = {
  district: string;
  avgPricePerPing: number | null;
  avgPriceWanPerPing: number | null;
  sampleCount: number;
  lowSample: boolean;
  period: string;
  unit: '萬元／坪';
};

export type DistrictPriceWithYoy = DistrictWindowAggregate & {
  priorAvgPricePerPing: number | null;
  priorAvgPriceWanPerPing: number | null;
  priorSampleCount: number;
  priorPeriod: string | null;
  yoyChangePct: number | null;
};

export type AggregationStats = {
  totalRows: number;
  acceptedRows: number;
  excludedNonResidential: number;
  excludedMissingPrice: number;
  excludedOutlier: number;
  excludedOutOfWindow: number;
  excludedDuplicate: number;
  excludedUnknownDistrict: number;
  period: string;
};

/** 簡易 RFC 4180 CSV 解析器（支援引號內逗號與雙引號跳脫）。 */
export function parseCsvRecords(text: string): string[][] {
  const cleaned = text.replace(/^\uFEFF/, '');
  const rows: string[][] = [];
  let row: string[] = [];
  let field = '';
  let inQuotes = false;

  for (let i = 0; i < cleaned.length; i += 1) {
    const ch = cleaned[i];
    if (inQuotes) {
      if (ch === '"') {
        if (cleaned[i + 1] === '"') {
          field += '"';
          i += 1;
        } else {
          inQuotes = false;
        }
      } else {
        field += ch;
      }
      continue;
    }
    if (ch === '"') {
      inQuotes = true;
    } else if (ch === ',') {
      row.push(field.trim());
      field = '';
    } else if (ch === '\r') {
      if (cleaned[i + 1] === '\n') i += 1;
      row.push(field.trim());
      if (row.some((cell) => cell.length > 0)) rows.push(row);
      row = [];
      field = '';
    } else if (ch === '\n') {
      row.push(field.trim());
      if (row.some((cell) => cell.length > 0)) rows.push(row);
      row = [];
      field = '';
    } else {
      field += ch;
    }
  }
  row.push(field.trim());
  if (row.some((cell) => cell.length > 0)) rows.push(row);
  return rows;
}

/** 民國年月日（例如 1151015）轉西元 ISO 日期（例如 2026-10-15）。 */
export function parseRocIsoDate(raw: string): string | null {
  const digits = raw.replace(/\D/g, '');
  if (digits.length < 6 || digits.length > 7) return null;
  const rocYear = Number(digits.slice(0, digits.length - 4));
  const month = Number(digits.slice(digits.length - 4, digits.length - 2));
  const day = Number(digits.slice(digits.length - 2));
  if (!Number.isInteger(rocYear) || rocYear < 90 || rocYear > 130) return null;
  if (month < 1 || month > 12 || day < 1 || day > 31) return null;
  const year = rocYear + 1911;
  return `${year}-${String(month).padStart(2, '0')}-${String(day).padStart(2, '0')}`;
}

/** 判斷是否為「住宅用」成屋買賣交易（排除純車位、土地、商辦、工業等）。 */
function isResidentialTransaction(target: string, mainUse: string): boolean {
  const validTarget = target === '房地(土地+建物)' || target === '房地(土地+建物)+車位';
  if (!validTarget) return false;
  const normalizedUse = mainUse.trim();
  return normalizedUse === '住家用' || normalizedUse === '國民住宅' || normalizedUse === '集合住宅';
}

/** 新北市 29 行政區（順序依門牌代碼 TOWNCODE）。 */
export const NEWTAIPEI_DISTRICTS = [
  '板橋區', '三重區', '中和區', '永和區', '新莊區', '新店區', '樹林區', '鶯歌區', '三峽區', '淡水區',
  '汐止區', '瑞芳區', '土城區', '蘆洲區', '五股區', '泰山區', '林口區', '深坑區', '石碇區', '坪林區',
  '三芝區', '石門區', '八里區', '平溪區', '雙溪區', '貢寮區', '金山區', '萬里區', '烏來區',
] as const;

/** 彙總單一或多個季別 CSV（可選擇日期窗口過濾窗口外交易並跨檔去重；districts 預設臺北市 12 區）。 */
export function aggregateTaipeiDistrictPrices(
  csvInputs: string | readonly string[],
  dateWindow?: DateWindow,
  districts: readonly string[] = TAIPEI_DISTRICTS,
): {
  districts: DistrictWindowAggregate[];
  stats: AggregationStats;
} {
  const csvList = typeof csvInputs === 'string' ? [csvInputs] : csvInputs;
  const validDistrictSet = new Set<string>(districts);
  const buckets = new Map<string, number[]>();
  for (const d of districts) buckets.set(d, []);

  let totalRows = 0;
  let acceptedRows = 0;
  let excludedNonResidential = 0;
  let excludedMissingPrice = 0;
  let excludedOutlier = 0;
  let excludedOutOfWindow = 0;
  let excludedDuplicate = 0;
  let excludedUnknownDistrict = 0;
  const seenSerials = new Set<string>();
  const acceptedYearMonths: string[] = [];

  for (const csvText of csvList) {
    const rows = parseCsvRecords(csvText);
    if (rows.length < 2) continue;

    const header = rows[0];
    const idxDistrict = header.indexOf('鄉鎮市區');
    const idxTarget = header.indexOf('交易標的');
    const idxDate = header.indexOf('交易年月日');
    const idxMainUse = header.indexOf('主要用途');
    const idxUnitPriceSqm = header.indexOf('單價元平方公尺');
    const idxSerial = header.indexOf('編號');

    if (idxDistrict === -1 || idxTarget === -1 || idxMainUse === -1 || idxUnitPriceSqm === -1) {
      throw new Error('實價登錄 CSV 缺少必要欄位（鄉鎮市區、交易標的、主要用途或單價元平方公尺）。');
    }

    const startRow = rows[1]?.[idxDistrict]?.toLowerCase().includes('district') ? 2 : 1;

    for (let i = startRow; i < rows.length; i += 1) {
      const row = rows[i];
      totalRows += 1;

      if (idxSerial !== -1 && row[idxSerial]) {
        const serial = row[idxSerial];
        if (seenSerials.has(serial)) {
          excludedDuplicate += 1;
          continue;
        }
        seenSerials.add(serial);
      }

      const district = row[idxDistrict] ?? '';
      if (!validDistrictSet.has(district)) {
        excludedUnknownDistrict += 1;
        continue;
      }

      const target = row[idxTarget] ?? '';
      const mainUse = row[idxMainUse] ?? '';
      if (!isResidentialTransaction(target, mainUse)) {
        excludedNonResidential += 1;
        continue;
      }

      const isoDate = idxDate !== -1 && row[idxDate] ? parseRocIsoDate(row[idxDate]) : null;
      if (dateWindow) {
        if (!isoDate || isoDate < dateWindow.startDate || isoDate > dateWindow.endDate) {
          excludedOutOfWindow += 1;
          continue;
        }
      }

      const rawPriceSqm = (row[idxUnitPriceSqm] ?? '').replace(/,/g, '');
      const pricePerSqm = Number(rawPriceSqm);
      if (!rawPriceSqm || !Number.isFinite(pricePerSqm) || pricePerSqm <= 0) {
        excludedMissingPrice += 1;
        continue;
      }

      const pricePerPing = pricePerSqm * SQM_PER_PING;
      if (pricePerPing < MIN_VALID_PRICE_PER_PING || pricePerPing > MAX_VALID_PRICE_PER_PING) {
        excludedOutlier += 1;
        continue;
      }

      buckets.get(district)!.push(pricePerPing);
      acceptedRows += 1;
      if (isoDate) acceptedYearMonths.push(isoDate.slice(0, 7));
    }
  }

  acceptedYearMonths.sort();
  const period = dateWindow
    ? dateWindow.label
    : acceptedYearMonths.length === 0
      ? '無資料'
      : acceptedYearMonths[0] === acceptedYearMonths[acceptedYearMonths.length - 1]
        ? acceptedYearMonths[0]
        : `${acceptedYearMonths[0]}～${acceptedYearMonths[acceptedYearMonths.length - 1]}`;

  const districtAggregates: DistrictWindowAggregate[] = districts.map((district) => {
    const prices = buckets.get(district)!;
    if (prices.length === 0) {
      return {
        district,
        avgPricePerPing: null,
        avgPriceWanPerPing: null,
        sampleCount: 0,
        lowSample: true,
        period,
        unit: '萬元／坪',
      };
    }
    const mean = prices.reduce((sum, p) => sum + p, 0) / prices.length;
    const avgPricePerPing = Math.round(mean);
    const avgPriceWanPerPing = Math.round((mean / 10_000) * 100) / 100;
    return {
      district,
      avgPricePerPing,
      avgPriceWanPerPing,
      sampleCount: prices.length,
      lowSample: prices.length < MIN_RELIABLE_DISTRICT_SAMPLES,
      period,
      unit: '萬元／坪',
    };
  });

  return {
    districts: districtAggregates,
    stats: {
      totalRows,
      acceptedRows,
      excludedNonResidential,
      excludedMissingPrice,
      excludedOutlier,
      excludedOutOfWindow,
      excludedDuplicate,
      excludedUnknownDistrict,
      period,
    },
  };
}

/** 合併當期近 4 季與前一年同 4 季彙總，只在雙窗口皆達門檻時計算 YoY 變動 %。 */
export function combineCurrentAndPriorPrices(
  current: readonly DistrictWindowAggregate[],
  prior: readonly DistrictWindowAggregate[] | null,
): DistrictPriceWithYoy[] {
  const priorByDistrict = new Map((prior ?? []).map((item) => [item.district, item]));

  return current.map((cur) => {
    const prev = priorByDistrict.get(cur.district) ?? null;
    const canComputeYoy = Boolean(
      prev &&
      cur.avgPricePerPing !== null &&
      prev.avgPricePerPing !== null &&
      prev.avgPricePerPing > 0 &&
      cur.sampleCount >= MIN_RELIABLE_DISTRICT_SAMPLES &&
      prev.sampleCount >= MIN_RELIABLE_DISTRICT_SAMPLES,
    );

    const yoyChangePct = canComputeYoy && cur.avgPricePerPing !== null && prev?.avgPricePerPing
      ? Math.round(((cur.avgPricePerPing - prev.avgPricePerPing) / prev.avgPricePerPing) * 10_000) / 100
      : null;

    return {
      ...cur,
      priorAvgPricePerPing: prev?.avgPricePerPing ?? null,
      priorAvgPriceWanPerPing: prev?.avgPriceWanPerPing ?? null,
      priorSampleCount: prev?.sampleCount ?? 0,
      priorPeriod: prev?.period ?? null,
      yoyChangePct,
    };
  });
}

/** 輸出純行政區界靜態 GeoJSON（獨立圖層使用，含區內部點與 bbox）。 */
export function buildDistrictBoundariesGeoJson(boundaries: readonly DistrictBoundary[]) {
  return {
    type: 'FeatureCollection' as const,
    features: boundaries.map((b) => ({
      type: 'Feature' as const,
      id: b.district,
      properties: {
        district: b.district,
        labelLng: b.labelPoint[0],
        labelLat: b.labelPoint[1],
        bbox: b.bbox,
      },
      geometry: b.geometry,
    })),
  };
}

/** 結合 12 行政區界幾何、內部點與去識別區級均價（含 YoY），輸出公開 GeoJSON。 */
export function buildDistrictPriceGeoJson(
  boundaries: readonly DistrictBoundary[],
  aggregates: readonly DistrictPriceWithYoy[],
  period: string,
  priorPeriod: string | null = null,
  isSynthetic = false,
) {
  const byDistrict = new Map(aggregates.map((item) => [item.district, item]));
  const totalSamples = aggregates.reduce((sum, item) => sum + item.sampleCount, 0);
  const priorTotalSamples = aggregates.reduce((sum, item) => sum + item.priorSampleCount, 0);

  return {
    type: 'FeatureCollection' as const,
    metadata: {
      period,
      priorPeriod,
      totalSamples,
      priorTotalSamples,
      minReliableSamples: MIN_RELIABLE_DISTRICT_SAMPLES,
      unit: '萬元／坪',
      isSynthetic,
    },
    features: boundaries.map((boundary) => {
      const agg = byDistrict.get(boundary.district);
      return {
        type: 'Feature' as const,
        properties: {
          district: boundary.district,
          avgPricePerPing: agg?.avgPricePerPing ?? null,
          avgPriceWanPerPing: agg?.avgPriceWanPerPing ?? null,
          sampleCount: agg?.sampleCount ?? 0,
          lowSample: agg?.lowSample ?? true,
          priorAvgPricePerPing: agg?.priorAvgPricePerPing ?? null,
          priorAvgPriceWanPerPing: agg?.priorAvgPriceWanPerPing ?? null,
          priorSampleCount: agg?.priorSampleCount ?? 0,
          yoyChangePct: agg?.yoyChangePct ?? null,
          period: agg?.period ?? period,
          priorPeriod: agg?.priorPeriod ?? priorPeriod,
          unit: '萬元／坪',
          labelLng: boundary.labelPoint[0],
          labelLat: boundary.labelPoint[1],
          bbox: boundary.bbox,
        },
        geometry: boundary.geometry,
      };
    }),
  };
}

/** 讀取本機近 4 季＋去年同 4 季實價 CSV 與 7441 區界，輸出行政區界與區均價兩份去識別 GeoJSON。 */
export async function generateSeasonalDistrictPriceFiles(options: {
  moiBaseDir: string;
  shpPath: string;
  dbfPath: string;
  boundariesOutputPath: string;
  priceOutputPath: string;
  currentWindow?: { seasons: readonly string[]; startDate: string; endDate: string; label: string };
  priorWindow?: { seasons: readonly string[]; startDate: string; endDate: string; label: string };
  /** 每季資料夾內的縣市 CSV 檔名（臺北市 a_lvr_land_a.csv、新北市 f_lvr_land_a.csv）。 */
  csvFilename?: string;
  /** 季資料夾與 CSV 之間的子目錄（18703 資料集為 extracted）。 */
  seasonSubdir?: string;
  /** 目標縣市行政區清單（預設臺北市 12 區）。 */
  districts?: readonly string[];
  /** 區界 DBF 的 COUNTYNAME 篩選（預設臺北市）。 */
  countyNames?: readonly string[];
}) {
  const currentWin = options.currentWindow ?? DEFAULT_CURRENT_WINDOW;
  const priorWin = options.priorWindow ?? DEFAULT_PRIOR_WINDOW;
  const csvFilename = options.csvFilename ?? 'a_lvr_land_a.csv';
  const seasonSubdir = options.seasonSubdir ?? '';
  const districtList = options.districts ?? TAIPEI_DISTRICTS;

  const boundaries = await readTaipeiDistrictBoundaries(options.shpPath, options.dbfPath, options.countyNames);
  const currentCsvs = await Promise.all(
    currentWin.seasons.map((s) => readFile(path.join(options.moiBaseDir, s, seasonSubdir, csvFilename), 'utf8')),
  );
  const currentAgg = aggregateTaipeiDistrictPrices(currentCsvs, {
    startDate: currentWin.startDate,
    endDate: currentWin.endDate,
    label: currentWin.label,
  }, districtList);

  let priorAgg: ReturnType<typeof aggregateTaipeiDistrictPrices> | null = null;
  try {
    const priorCsvs = await Promise.all(
      priorWin.seasons.map((s) => readFile(path.join(options.moiBaseDir, s, seasonSubdir, csvFilename), 'utf8')),
    );
    priorAgg = aggregateTaipeiDistrictPrices(priorCsvs, {
      startDate: priorWin.startDate,
      endDate: priorWin.endDate,
      label: priorWin.label,
    }, districtList);
  } catch {
    priorAgg = null;
  }

  const combined = combineCurrentAndPriorPrices(currentAgg.districts, priorAgg?.districts ?? null);
  const boundariesGeoJson = buildDistrictBoundariesGeoJson(boundaries);
  const priceGeoJson = buildDistrictPriceGeoJson(
    boundaries,
    combined,
    currentAgg.stats.period,
    priorAgg?.stats.period ?? null,
    false,
  );

  await mkdir(path.dirname(options.boundariesOutputPath), { recursive: true });
  await mkdir(path.dirname(options.priceOutputPath), { recursive: true });
  const boundariesSerialized = JSON.stringify(boundariesGeoJson);
  const priceSerialized = JSON.stringify(priceGeoJson);
  await writeFile(options.boundariesOutputPath, boundariesSerialized, 'utf8');
  await writeFile(options.priceOutputPath, priceSerialized, 'utf8');

  return {
    districtCount: boundaries.length,
    boundariesBytes: Buffer.byteLength(boundariesSerialized, 'utf8'),
    priceBytes: Buffer.byteLength(priceSerialized, 'utf8'),
    currentStats: currentAgg.stats,
    priorStats: priorAgg?.stats ?? null,
    districts: combined,
  };
}

async function main() {
  const moiBaseDir = path.resolve(process.argv[2] ?? 'data/raw/price/moi');
  const shpPath = path.resolve(process.argv[3] ?? 'data/raw/boundaries/7441/extracted/TOWN_MOI_1140318.shp');
  const dbfPath = path.resolve(process.argv[4] ?? 'data/raw/boundaries/7441/extracted/TOWN_MOI_1140318.dbf');
  const outDir = path.resolve(process.argv[5] ?? 'data/cache/price-preview');

  const result = await generateSeasonalDistrictPriceFiles({
    moiBaseDir,
    shpPath,
    dbfPath,
    boundariesOutputPath: path.join(outDir, 'taipei-districts.geojson'),
    priceOutputPath: path.join(outDir, 'district-price.geojson'),
  });
  console.log(JSON.stringify({ ok: true, ...result }, null, 2));
}

if (process.argv[1] && import.meta.url === pathToFileURL(path.resolve(process.argv[1])).href) {
  await main();
}

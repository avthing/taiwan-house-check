/**
 * 房價走勢：把實價登錄各季批次檔彙總成各縣市、各行政區的逐季單價中位數與成交筆數。
 * 用法：node scripts/build-price-trends.ts [季資料夾根目錄] [輸出目錄]
 * 季資料夾根目錄下每季一個資料夾（例如 115S3/），內含各縣市的 <代碼>_lvr_land_a.csv。
 */
import { mkdir, readdir, readFile, writeFile } from 'node:fs/promises';
import path from 'node:path';
import { pathToFileURL } from 'node:url';
import { CITY_CONFIGS } from '../src/cityConfig.ts';
import {
  HSINCHU_COUNTY_DISTRICTS,
  KAOHSIUNG_DISTRICTS,
  KEELUNG_DISTRICTS,
  MAX_VALID_PRICE_PER_PING,
  MIN_RELIABLE_DISTRICT_SAMPLES,
  NEWTAIPEI_DISTRICTS,
  SQM_PER_PING,
  TAICHUNG_DISTRICTS,
  TAINAN_DISTRICTS,
  TAIPEI_DISTRICTS,
  TAOYUAN_DISTRICTS,
  isResidentialTransaction,
  parseCsvRecords,
  parseRocIsoDate,
} from './aggregate-district-prices.ts';

/**
 * 走勢專用單價下限（元／坪）。地圖行政區卡片的 15 萬下限會砍掉基隆、臺南、高雄大量正常成交，
 * 讓逐季中位數偏高、甚至趨勢反向，所以走勢另訂；上限沿用。
 */
export const TREND_MIN_PRICE_PER_PING = 30_000;

export const CITY_SOURCES: Record<string, { code: string; districts: readonly string[] }> = {
  taipei: { code: 'a', districts: TAIPEI_DISTRICTS },
  newtaipei: { code: 'f', districts: NEWTAIPEI_DISTRICTS },
  taoyuan: { code: 'h', districts: TAOYUAN_DISTRICTS },
  taichung: { code: 'b', districts: TAICHUNG_DISTRICTS },
  tainan: { code: 'd', districts: TAINAN_DISTRICTS },
  kaohsiung: { code: 'e', districts: KAOHSIUNG_DISTRICTS },
  // 新竹市實價檔不分區，「鄉鎮市區」欄一律是「新竹市」。
  hsinchucity: { code: 'o', districts: ['新竹市'] },
  hsinchucounty: { code: 'j', districts: HSINCHU_COUNTY_DISTRICTS },
  keelung: { code: 'c', districts: KEELUNG_DISTRICTS },
};

/** 115S3 → 2026Q3 */
export function seasonToQuarter(season: string): string {
  const match = /^(\d{3})S([1-4])$/.exec(season);
  if (!match) throw new Error(`季別格式錯誤：${season}`);
  return `${Number(match[1]) + 1911}Q${match[2]}`;
}

/** 起訖季之間的所有季（含頭尾），缺季也會列出。 */
export function quarterRange(first: string, last: string): string[] {
  const index = (q: string) => Number(q.slice(0, 4)) * 4 + Number(q.slice(5)) - 1;
  const out: string[] = [];
  for (let i = index(first); i <= index(last); i += 1) out.push(`${Math.floor(i / 4)}Q${(i % 4) + 1}`);
  return out;
}

export function median(values: readonly number[]): number | null {
  if (values.length === 0) return null;
  const sorted = [...values].sort((a, b) => a - b);
  const mid = sorted.length >> 1;
  return sorted.length % 2 ? sorted[mid] : (sorted[mid - 1] + sorted[mid]) / 2;
}

/**
 * csvNewestFirst：同一縣市各季 CSV，新的季在前；同一編號只採第一次出現（即最新公布版本）。
 * 依交易日歸季（不是依檔案的季別），quarters 以外的交易不計。
 */
export function aggregateTrends(
  csvNewestFirst: Iterable<string>,
  quarters: readonly string[],
  districts: readonly string[],
) {
  const quarterIndex = new Map(quarters.map((q, i) => [q, i]));
  const emptyBuckets = () => quarters.map((): number[] => []);
  const city = emptyBuckets();
  const byDistrict = new Map(districts.map((name) => [name, emptyBuckets()]));
  const seen = new Set<string>();

  for (const csv of csvNewestFirst) {
    const [header, ...rows] = parseCsvRecords(csv);
    const col = (name: string) => {
      const i = header?.indexOf(name) ?? -1;
      if (i === -1) throw new Error(`實價登錄 CSV 缺少欄位：${name}`);
      return i;
    };
    const iDistrict = col('鄉鎮市區');
    const iTarget = col('交易標的');
    const iDate = col('交易年月日');
    const iUse = col('主要用途');
    const iPrice = col('單價元平方公尺');
    const iSerial = col('編號');

    for (const row of rows) {
      const serial = row[iSerial];
      if (serial) {
        if (seen.has(serial)) continue;
        seen.add(serial);
      }
      // 英文說明列的交易標的不符住宅條件，會在這裡一併略過。
      const buckets = byDistrict.get(row[iDistrict]);
      if (!buckets || !isResidentialTransaction(row[iTarget] ?? '', row[iUse] ?? '')) continue;
      const date = parseRocIsoDate(row[iDate] ?? '');
      if (!date) continue;
      const i = quarterIndex.get(`${date.slice(0, 4)}Q${Math.ceil(Number(date.slice(5, 7)) / 3)}`);
      if (i === undefined) continue;
      const price = Number((row[iPrice] ?? '').replace(/,/g, '')) * SQM_PER_PING;
      if (!(price >= TREND_MIN_PRICE_PER_PING && price <= MAX_VALID_PRICE_PER_PING)) continue;
      buckets[i].push(price);
      city[i].push(price);
    }
  }

  const summarize = (buckets: number[][]) => ({
    median: buckets.map((b) => (b.length < MIN_RELIABLE_DISTRICT_SAMPLES ? null : Math.round(median(b)!))),
    count: buckets.map((b) => b.length),
  });
  return {
    city: summarize(city),
    districts: districts.map((name) => ({ name, ...summarize(byDistrict.get(name)!) })),
  };
}

async function main() {
  const moiDir = path.resolve(process.argv[2] ?? 'data/raw/price/moi');
  const outDir = path.resolve(process.argv[3] ?? 'public/trends');
  const seasons = (await readdir(moiDir)).filter((name) => /^\d{3}S[1-4]$/.test(name)).sort();
  if (seasons.length === 0) throw new Error(`找不到季資料夾：${moiDir}`);
  const quarters = quarterRange(seasonToQuarter(seasons[0]), seasonToQuarter(seasons.at(-1)!));
  const missing = quarters.filter((q) => !seasons.map(seasonToQuarter).includes(q));
  if (missing.length > 0) throw new Error(`缺少季別檔：${missing.join('、')}`);
  const generatedAt = new Date().toLocaleDateString('sv-SE', { timeZone: 'Asia/Taipei' });
  await mkdir(outDir, { recursive: true });

  for (const config of CITY_CONFIGS) {
    const source = CITY_SOURCES[config.id];
    const csvs = await Promise.all(
      [...seasons].reverse().map((s) => readFile(path.join(moiDir, s, `${source.code}_lvr_land_a.csv`), 'utf8')),
    );
    const data = {
      cityId: config.id,
      cityName: config.name,
      generatedAt,
      minSample: MIN_RELIABLE_DISTRICT_SAMPLES,
      incompleteQuarter: quarters.at(-1),
      quarters,
      ...aggregateTrends(csvs, quarters, source.districts),
    };
    await writeFile(path.join(outDir, `${config.id}.json`), `${JSON.stringify(data)}\n`, 'utf8');
    console.log(config.id, `區 ${data.districts.length}`, `全市各季筆數 ${data.city.count.join(',')}`);
  }
}

if (process.argv[1] && import.meta.url === pathToFileURL(path.resolve(process.argv[1])).href) {
  await main();
}

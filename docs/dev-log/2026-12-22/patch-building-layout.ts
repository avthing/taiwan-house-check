// 一次性工具（#59）：在已發布的資料包上只補 transactions[].layout，其他內容不動。
// 用法：node docs/dev-log/2026-12-22/patch-building-layout.ts <已解壓的資料包根目錄>
// 根目錄下每個子目錄是一個城市（目錄名＝cityId）。
import { execFileSync } from 'node:child_process';
import { existsSync, readFileSync, readdirSync, writeFileSync } from 'node:fs';
import path from 'node:path';
import { DEFAULT_CURRENT_WINDOW, SQM_PER_PING, parseCsvRecords, parseRocIsoDate } from '../../../scripts/aggregate-district-prices.ts';
import {
  formatFloorLabel,
  normalizeBuiltYearMonth,
  parseBuildingLayout,
  parseChineseFloorNumber,
  parseTransactionAddressToHouseNumber,
  type BuildingLayout,
} from '../../../scripts/build-price-points.ts';

const CSV_LETTER: Record<string, string> = {
  taipei: 'a', newtaipei: 'f', taoyuan: 'h', taichung: 'b', tainan: 'd',
  kaohsiung: 'e', hsinchucity: 'o', hsinchucounty: 'j',
};

type Candidate = { layout: BuildingLayout | null; district: string; address: string };
const keyOf = (...parts: unknown[]) => parts.join('|');
const round2 = (n: number) => Math.round(n * 100) / 100;
const num = (s: string | undefined) => Number((s ?? '').replace(/,/g, ''));

function loadCandidates(letter: string): Map<string, Candidate[]> {
  const map = new Map<string, Candidate[]>();
  for (const season of DEFAULT_CURRENT_WINDOW.seasons) {
    const zip = path.resolve('data/raw/price/moi', season, 'lvr_landcsv.zip');
    const text = execFileSync('unzip', ['-p', zip, `${letter}_lvr_land_a.csv`], { maxBuffer: 1 << 29 }).toString('utf8');
    const [header, ...rows] = parseCsvRecords(text);
    const col = (name: string) => {
      const i = header.indexOf(name);
      if (i === -1) throw new Error(`${season} 缺欄位：${name}`);
      return i;
    };
    const c = {
      dist: col('鄉鎮市區'), addr: col('土地位置建物門牌'), date: col('交易年月日'), floor: col('移轉層次'),
      floors: col('總樓層數'), type: col('建物型態'), built: col('建築完成年月'), area: col('建物移轉總面積平方公尺'),
      total: col('總價元'), unit: col('單價元平方公尺'),
      room: col('建物現況格局-房'), hall: col('建物現況格局-廳'), bath: col('建物現況格局-衛'),
    };
    for (const row of rows) {
      const date = parseRocIsoDate(row[c.date] ?? '');
      const area = num(row[c.area]);
      if (!date) continue;
      const key = keyOf(
        date,
        round2(num(row[c.total]) / 10_000),
        round2((num(row[c.unit]) * SQM_PER_PING) / 10_000),
        area > 0 ? round2(area / SQM_PER_PING) : null,
        formatFloorLabel(row[c.floor] ?? ''),
        parseChineseFloorNumber(row[c.floors] ?? ''),
        (row[c.type] ?? '').trim() || '其他',
        normalizeBuiltYearMonth(row[c.built] ?? ''),
      );
      const list = map.get(key) ?? [];
      list.push({
        layout: parseBuildingLayout(row[c.room] ?? '', row[c.hall] ?? '', row[c.bath] ?? ''),
        district: row[c.dist] ?? '',
        address: row[c.addr] ?? '',
      });
      map.set(key, list);
    }
  }
  return map;
}

const root = process.argv[2];
let failed = false;
for (const cityId of readdirSync(root)) {
  const dir = path.join(root, cityId, 'price-points');
  if (!existsSync(dir)) continue;
  const candidates = loadCandidates(CSV_LETTER[cityId]);
  const stats = { tx: 0, filled: 0, empty: 0, ambiguous: 0, unmatched: 0 };
  for (const file of readdirSync(dir).filter((f) => f.endsWith('.geojson'))) {
    const full = path.join(dir, file);
    const original = readFileSync(full, 'utf8');
    const data = JSON.parse(original);
    // 重新序列化必須與原檔一致，才能保證差異只有 layout。
    const newline = original.endsWith('\n') ? '\n' : '';
    if (JSON.stringify(data) + newline !== original) throw new Error(`${full} 重新序列化後與原檔不同`);
    for (const feature of data.features) {
      const { address, district, transactions } = feature.properties;
      const cityName = address.slice(0, 3);
      const own = parseTransactionAddressToHouseNumber(district, address, cityName);
      feature.properties.transactions = transactions.map((tx: Record<string, unknown>) => {
        stats.tx += 1;
        let found = candidates.get(keyOf(
          tx.date, tx.totalPriceWan, tx.unitPriceWan, tx.areaPing, tx.floor, tx.totalFloors, tx.buildingType, tx.builtYearMonth,
        )) ?? [];
        if (found.length === 0) stats.unmatched += 1;
        if (new Set(found.map((f) => JSON.stringify(f.layout))).size > 1 && own.ok) {
          const sameAddress = found.filter((f) => {
            const other = parseTransactionAddressToHouseNumber(district, f.address, cityName);
            return other.ok && other.parsed.matchKey === own.parsed.matchKey;
          });
          if (sameAddress.length > 0) found = sameAddress;
        }
        const layouts = new Set(found.map((f) => JSON.stringify(f.layout)));
        const layout = layouts.size === 1 ? found[0].layout : null;
        if (layouts.size > 1) stats.ambiguous += 1;
        else if (layout) stats.filled += 1;
        else if (found.length > 0) stats.empty += 1;
        const { ageYears, hasParking, parkingType, special, tags, ...head } = tx;
        return { ...head, layout, ageYears, hasParking, parkingType, special, tags };
      });
    }
    writeFileSync(full, JSON.stringify(data) + newline);
  }
  console.log(cityId, JSON.stringify(stats));
  if (stats.unmatched > 0) failed = true;
}
if (failed) process.exitCode = 1;

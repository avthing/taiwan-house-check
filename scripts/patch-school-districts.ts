// 一次性工具（#64、#98）：在已發布的資料包上只補雙北逐棟點位的 properties.schools，
// 以及學區圖層 school-zones/*.geojson 與 manifest 的兩筆圖層，其他內容不動。
// 用法：node scripts/patch-school-districts.ts <已解壓的資料包根目錄>
// 根目錄下每個子目錄是一個城市（目錄名＝cityId）；只處理 taipei、newtaipei，會原地改寫，請先複製一份。
// 需要 data/raw/school/ 下雙北四個 CSV 與兩市門牌 CSV。Node 22.18 之前要加 --experimental-strip-types。
import { existsSync } from 'node:fs';
import { readFile, readdir, writeFile } from 'node:fs/promises';
import path from 'node:path';
import { pathToFileURL } from 'node:url';
import {
  NEWTAIPEI_ADDRESS_HEADER_NAMES,
  NEWTAIPEI_BBOX,
  NEWTAIPEI_DISTRICT_CODE_MAP,
} from './build-address-index.ts';
import {
  loadTaipeiAddressLookup,
  resolveBuildingSchools,
  type AddressCoordEntry,
  type AddressLookupOptions,
} from './build-price-points.ts';
import { loadSchools } from './build-school-districts-io.ts';
import { upsertZoneLayers, writeSchoolZones } from './build-school-zones.ts';
import type { SchoolRule } from '../src/schoolDistrictTypes.ts';

const CITIES: Record<'taipei' | 'newtaipei', { name: string; doorplate: string; lookup?: AddressLookupOptions }> = {
  taipei: { name: '臺北市', doorplate: 'data/raw/address/155472/address-155472.csv' },
  newtaipei: {
    name: '新北市',
    doorplate: 'data/raw/ntpc/address/ntpc-address-full.csv',
    lookup: {
      districtCodeMap: NEWTAIPEI_DISTRICT_CODE_MAP,
      bbox: NEWTAIPEI_BBOX,
      cityName: '新北市',
      headerNames: NEWTAIPEI_ADDRESS_HEADER_NAMES,
    },
  },
};

export type PatchSchoolStats = {
  buildings: number;
  withSchools: number;
  needsConfirm: number;
  noData: number;
  noElementary: number;
  noJunior: number;
  unmatchedAddress: number;
};

export const emptyStats = (): PatchSchoolStats => ({
  buildings: 0, withSchools: 0, needsConfirm: 0, noData: 0, noElementary: 0, noJunior: 0, unmatchedAddress: 0,
});

/** 以公開的門牌地址反查里鄰。同一地址字串對到多個比對鍵時合併。 */
export function placesByAddress(
  exactMap: ReadonlyMap<string, AddressCoordEntry>,
): Map<string, NonNullable<AddressCoordEntry['places']>> {
  const result = new Map<string, NonNullable<AddressCoordEntry['places']>>();
  for (const { canonicalAddress, places } of exactMap.values()) {
    if (!places) continue;
    const merged = result.get(canonicalAddress);
    if (!merged) {
      result.set(canonicalAddress, places);
    } else if (merged !== places) {
      result.set(canonicalAddress, new Map([...merged, ...places].map(([village]) => [
        village, new Set([...(merged.get(village) ?? []), ...(places.get(village) ?? [])]),
      ])));
    }
  }
  return result;
}

/** 回傳只多了 properties.schools 的 GeoJSON 文字；地址對不到者填空陣列（無資料）。 */
export function patchGeoJson(
  original: string,
  places: ReadonlyMap<string, AddressCoordEntry['places']>,
  rules: readonly SchoolRule[],
  year: number,
  stats: PatchSchoolStats,
): string {
  const data = JSON.parse(original);
  // 重新序列化必須與原檔一致，才能保證差異只有 schools。
  const newline = original.endsWith('\n') ? '\n' : '';
  if (JSON.stringify(data) + newline !== original) throw new Error('重新序列化後與原檔不同');
  for (const { properties } of data.features) {
    const found = places.get(properties.address);
    const schools = resolveBuildingSchools(rules, properties.district, found, year);
    properties.schools = schools;
    const all = [...schools.elementary, ...schools.junior];
    stats.buildings += 1;
    if (!found) stats.unmatchedAddress += 1;
    if (all.length > 0) stats.withSchools += 1;
    else stats.noData += 1;
    if (all.some((m) => m.needsConfirm)) stats.needsConfirm += 1;
    if (schools.elementary.length === 0) stats.noElementary += 1;
    if (schools.junior.length === 0) stats.noJunior += 1;
  }
  return JSON.stringify(data) + newline;
}

async function main() {
  const root = process.argv[2];
  if (!root) throw new Error('用法：node scripts/patch-school-districts.ts <已解壓的資料包根目錄>');
  const schools = await loadSchools();
  if (!schools) throw new Error('缺少 data/raw/school/*.csv');
  let patched = 0;
  for (const [cityId, city] of Object.entries(CITIES) as Array<['taipei' | 'newtaipei', typeof CITIES.taipei]>) {
    const dir = path.join(root, cityId, 'price-points');
    if (!existsSync(dir)) continue;
    const { exactMap } = await loadTaipeiAddressLookup(path.resolve(city.doorplate), city.lookup);
    const places = placesByAddress(exactMap);
    const stats = emptyStats();
    for (const file of (await readdir(dir)).filter((f) => f.endsWith('.geojson'))) {
      const full = path.join(dir, file);
      await writeFile(full, patchGeoJson(await readFile(full, 'utf8'), places, schools.rules, schools.year, stats));
    }
    console.log(cityId, JSON.stringify(stats));

    const manifestPath = path.join(root, cityId, 'manifest.json');
    const manifest = JSON.parse(await readFile(manifestPath, 'utf8'));
    const addressSource = manifest.layers.find((l: { id: string }) => l.id === 'address-search')?.sources[0];
    if (!addressSource) throw new Error(`${manifestPath} 沒有 address-search 圖層的來源`);
    const zones = await writeSchoolZones({
      releaseDataDir: path.join(root, cityId),
      releaseId: manifest.releaseId,
      cityName: city.name,
      doorplatePath: city.doorplate,
      lookupOptions: city.lookup,
      schools,
      addressSource,
    });
    await writeFile(manifestPath, `${JSON.stringify(upsertZoneLayers(manifest, zones.layers), null, 2)}\n`);
    console.log(cityId, 'school-zones', JSON.stringify(zones.stats));
    patched += 1;
  }
  if (patched === 0) throw new Error(`${root} 底下沒有 taipei／newtaipei 的 price-points/`);
}

if (process.argv[1] && import.meta.url === pathToFileURL(path.resolve(process.argv[1])).href) {
  await main();
}

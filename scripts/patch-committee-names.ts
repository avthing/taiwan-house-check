// 一次性工具（#73）：在已發布的資料包上只補逐棟點位的 properties.committeeName，
// 以及 manifest 中 price-points 圖層的清冊來源，其他內容不動。
// 用法：node scripts/patch-committee-names.ts <已解壓的資料包根目錄>
// 根目錄下每個子目錄是一個城市（目錄名＝cityId）；會原地改寫，請先複製一份。
// 需要 data/raw/committee/ 的清冊 CSV。Node 22.18 之前要加 --experimental-strip-types。
import { existsSync } from 'node:fs';
import { readFile, readdir, writeFile } from 'node:fs/promises';
import path from 'node:path';
import { pathToFileURL } from 'node:url';
import { buildingKey, committeeSources, COMMITTEE_REGISTRIES, loadCommittees } from './committee-names.ts';

export type PatchCommitteeStats = { buildings: number; matched: number };

/** 回傳只多了 properties.committeeName 的 GeoJSON 文字；對不到者不加欄位。 */
export function patchCommitteeGeoJson(
  original: string,
  committees: ReadonlyMap<string, string>,
  stats: PatchCommitteeStats,
): string {
  const data = JSON.parse(original);
  // 重新序列化必須與原檔一致，才能保證差異只有 committeeName。
  const newline = original.endsWith('\n') ? '\n' : '';
  if (JSON.stringify(data) + newline !== original) throw new Error('重新序列化後與原檔不同');
  for (const { properties } of data.features) {
    delete properties.committeeName;
    const name = committees.get(buildingKey(properties.address));
    stats.buildings += 1;
    if (!name) continue;
    properties.committeeName = name;
    stats.matched += 1;
  }
  return JSON.stringify(data) + newline;
}

async function main() {
  const root = process.argv[2];
  if (!root) throw new Error('用法：node scripts/patch-committee-names.ts <已解壓的資料包根目錄>');
  let patched = 0;
  for (const cityId of Object.keys(COMMITTEE_REGISTRIES)) {
    const dir = path.join(root, cityId, 'price-points');
    if (!existsSync(dir)) continue;
    const committees = await loadCommittees(cityId);
    if (!committees) throw new Error(`缺少 ${cityId} 的管理組織清冊`);
    const stats: PatchCommitteeStats = { buildings: 0, matched: 0 };
    for (const file of (await readdir(dir)).filter((f) => f.endsWith('.geojson'))) {
      const full = path.join(dir, file);
      await writeFile(full, patchCommitteeGeoJson(await readFile(full, 'utf8'), committees, stats));
    }

    const manifestPath = path.join(root, cityId, 'manifest.json');
    const manifest = JSON.parse(await readFile(manifestPath, 'utf8'));
    const layer = manifest.layers.find((l: { id: string }) => l.id === 'price-points');
    if (!layer) throw new Error(`${manifestPath} 沒有 price-points 圖層`);
    for (const source of committeeSources(cityId, committees)) {
      layer.sources = [...layer.sources.filter((s: { sourceUrl: string }) => s.sourceUrl !== source.sourceUrl), source];
    }
    await writeFile(manifestPath, `${JSON.stringify(manifest, null, 2)}\n`);
    console.log(cityId, JSON.stringify(stats));
    patched += 1;
  }
  if (patched === 0) throw new Error(`${root} 底下沒有支援管委會名稱之縣市的 price-points/`);
}

if (process.argv[1] && import.meta.url === pathToFileURL(path.resolve(process.argv[1])).href) {
  await main();
}

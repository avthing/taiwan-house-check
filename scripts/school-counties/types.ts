import type { AddressLookupOptions } from '../build-price-points.ts';
import type { LayerEntry } from '../../worker/manifest.ts';
import type { SchoolRule } from '../../src/schoolDistrictTypes.ts';

/** 一個有學區資料的縣市。新增縣市＝在本資料夾加一個檔並登記到 index.ts。 */
export type SchoolCounty = {
  cityId: string;
  name: string;
  /** 同組縣市的學區表一起載入（雙北的表含對方的里）；行政區名會跨縣市重複，其他縣市各自一組。 */
  group: string;
  /** 門牌 CSV（相對 repo 根目錄）。 */
  doorplate: string;
  lookup?: AddressLookupOptions;
  /** 學區圖層的資料出處（寫進 manifest）。 */
  sources: LayerEntry['sources'];
  /** 原始檔不存在回 undefined；只缺一部分要丟錯。 */
  loadRules: () => Promise<SchoolRule[] | undefined>;
};

import { access } from 'node:fs/promises';
import path from 'node:path';
import { describe, expect, it } from 'vitest';
import {
  MIN_RELIABLE_DISTRICT_SAMPLES,
  SQM_PER_PING,
  aggregateTaipeiDistrictPrices,
  buildDistrictPriceGeoJson,
  combineCurrentAndPriorPrices,
} from '../scripts/aggregate-district-prices';
import {
  pointInMultiPolygon,
  readTaipeiDistrictBoundaries,
} from '../scripts/read-taipei-districts';
import type { DistrictBoundary } from '../scripts/read-taipei-districts';

const CSV_HEADER = [
  '鄉鎮市區,交易標的,土地位置建物門牌,土地移轉總面積平方公尺,都市土地使用分區,非都市土地使用分區,非都市土地使用編定,交易年月日,交易筆棟數,移轉層次,總樓層數,建物型態,主要用途,主要建材,建築完成年月,建物移轉總面積平方公尺,建物現況格局-房,建物現況格局-廳,建物現況格局-衛,建物現況格局-隔間,有無管理組織,總價元,單價元平方公尺,車位類別,車位移轉總面積平方公尺,車位總價元,備註,編號',
  'The villages and towns urban district,transaction sign,land sector position building sector house number plate,land shifting total area square meter,the use zoning,non-metro,non-metro use,transaction year month and day,pen,level,total floor,building state,main use,material,complete,building area,room,hall,health,comp,org,total price NTD,the unit price (NTD / square meter),berth,berth area,berth price,note,serial number',
].join('\n');

function makeRow(district: string, target: string, addr: string, rocDate: string, mainUse: string, unitSqm: string, serial: string): string {
  return `${district},${target},${addr},20,住,,,${rocDate},土地1建物1,三層,十二層,住宅大樓,${mainUse},鋼筋混凝土造,0950101,100,3,2,2,有,有,30000000,${unitSqm},,,,正常,${serial}`;
}

describe('實價登錄近 4 季彙總、窗口過濾與 YoY（3.2b）', () => {
  it('排除窗口外舊交易、非住宅、缺單價、異常值與重複編號，並正確計數', () => {
    const csv = [
      CSV_HEADER,
      makeRow('大安區', '房地(土地+建物)', '臺北市大安區仁愛路四段100號3樓', '1150115', '住家用', '300000', 'RP-001'),
      makeRow('大安區', '房地(土地+建物)+車位', '臺北市大安區和平東路二段50號5樓', '1150520', '住家用', '360000', 'RP-002'),
      // 重複編號應排除
      makeRow('大安區', '房地(土地+建物)+車位', '臺北市大安區和平東路二段50號5樓', '1150520', '住家用', '360000', 'RP-002'),
      // 窗口外舊交易（109年 = 2020年）應排除，不拉長期間
      makeRow('大安區', '房地(土地+建物)', '臺北市大安區忠孝東路四段9號2樓', '1090822', '住家用', '250000', 'RP-OLD'),
      // 純車位、商辦、純土地
      makeRow('大安區', '車位', '臺北市大安區忠孝東路四段1號B2', '1150110', '停車空間', '83333', 'RP-003'),
      makeRow('大安區', '房地(土地+建物)', '臺北市大安區敦化南路一段200號8樓', '1150112', '辦公用', '400000', 'RP-004'),
      makeRow('信義區', '土地', '臺北市信義區松仁路99號旁', '1150115', '住家用', '1000000', 'RP-005'),
      // 缺單價與異常值
      makeRow('信義區', '房地(土地+建物)', '臺北市信義區信義路五段7號10樓', '1150118', '住家用', '', 'RP-006'),
      makeRow('信義區', '房地(土地+建物)', '臺北市信義區吳興街10號2樓', '1150119', '住家用', '20000', 'RP-007'),
      makeRow('信義區', '房地(土地+建物)', '臺北市信義區松智路1號20樓', '1150119', '住家用', '1500000', 'RP-008'),
    ].join('\n');

    const { districts, stats } = aggregateTaipeiDistrictPrices(csv, {
      startDate: '2025-10-01',
      endDate: '2026-09-30',
      label: '2025 Q4～2026 Q3',
    });

    expect(stats.totalRows).toBe(10);
    expect(stats.acceptedRows).toBe(2);
    expect(stats.excludedDuplicate).toBe(1);
    expect(stats.excludedOutOfWindow).toBe(1);
    expect(stats.excludedNonResidential).toBe(3);
    expect(stats.excludedMissingPrice).toBe(1);
    expect(stats.excludedOutlier).toBe(2);
    expect(stats.period).toBe('2025 Q4～2026 Q3');

    const daan = districts.find((d) => d.district === '大安區')!;
    expect(daan.sampleCount).toBe(2);
    expect(daan.lowSample).toBe(true); // < 30
    expect(daan.avgPricePerPing).toBe(Math.round(((300_000 + 360_000) / 2) * SQM_PER_PING));
  });

  it('樣本門檻與 YoY 變動 %：兩窗口皆 >= 30 才計算 YoY，否則 yoyChangePct 為 null', () => {
    const curRows: string[] = [CSV_HEADER];
    const priorRows: string[] = [CSV_HEADER];
    // 大安區：當期 30 筆（330,000/sqm）、去年同期 30 筆（300,000/sqm）→ +10.00%
    for (let i = 0; i < MIN_RELIABLE_DISTRICT_SAMPLES; i += 1) {
      curRows.push(makeRow('大安區', '房地(土地+建物)', `臺北市大安區仁愛路${i}號`, '1150301', '住家用', '330000', `C-DA-${i}`));
      priorRows.push(makeRow('大安區', '房地(土地+建物)', `臺北市大安區仁愛路${i}號`, '1140301', '住家用', '300000', `P-DA-${i}`));
    }
    // 大同區：當期 29 筆（不足 30）、去年同期 30 筆 → lowSample: true, yoyChangePct: null
    for (let i = 0; i < MIN_RELIABLE_DISTRICT_SAMPLES - 1; i += 1) {
      curRows.push(makeRow('大同區', '房地(土地+建物)', `臺北市大同區迪化街${i}號`, '1150301', '住家用', '220000', `C-DT-${i}`));
    }
    for (let i = 0; i < MIN_RELIABLE_DISTRICT_SAMPLES; i += 1) {
      priorRows.push(makeRow('大同區', '房地(土地+建物)', `臺北市大同區迪化街${i}號`, '1140301', '住家用', '200000', `P-DT-${i}`));
    }

    const cur = aggregateTaipeiDistrictPrices(curRows.join('\n'), { startDate: '2025-10-01', endDate: '2026-09-30', label: '2025 Q4～2026 Q3' });
    const prev = aggregateTaipeiDistrictPrices(priorRows.join('\n'), { startDate: '2024-10-01', endDate: '2025-09-30', label: '2024 Q4～2025 Q3' });
    const combined = combineCurrentAndPriorPrices(cur.districts, prev.districts);

    const daan = combined.find((d) => d.district === '大安區')!;
    expect(daan.lowSample).toBe(false);
    expect(daan.yoyChangePct).toBe(10);

    const datong = combined.find((d) => d.district === '大同區')!;
    expect(datong.lowSample).toBe(true);
    expect(datong.yoyChangePct).toBeNull();

    // 輸出 GeoJSON 絕不含任何地址或交易編號
    const boundaries: DistrictBoundary[] = [{
      district: '大安區',
      labelPoint: [121.54, 25.03],
      bbox: [121.53, 25.02, 121.55, 25.04],
      geometry: {
        type: 'MultiPolygon',
        coordinates: [[[[121.53, 25.02], [121.55, 25.02], [121.55, 25.04], [121.53, 25.02]]]],
      },
    }];
    const serialized = JSON.stringify(buildDistrictPriceGeoJson(boundaries, combined, cur.stats.period, prev.stats.period));
    expect(serialized).not.toContain('仁愛路');
    expect(serialized).not.toContain('C-DA-0');
    expect(serialized).not.toContain('門牌');
  });

  it('12 個臺北市真實行政區界線的內部點全部嚴格落在各自多邊形內部', async () => {
    const shpPath = path.resolve('data/raw/boundaries/7441/extracted/TOWN_MOI_1140318.shp');
    const dbfPath = path.resolve('data/raw/boundaries/7441/extracted/TOWN_MOI_1140318.dbf');
    try {
      await access(shpPath);
    } catch {
      return; // CI 環境無本機原始 SHP 時略過
    }
    const boundaries = await readTaipeiDistrictBoundaries(shpPath, dbfPath);
    expect(boundaries).toHaveLength(12);
    for (const b of boundaries) {
      expect(pointInMultiPolygon(b.labelPoint, b.geometry.coordinates), `${b.district} 內部點不在多邊形內`).toBe(true);
    }
  });
});

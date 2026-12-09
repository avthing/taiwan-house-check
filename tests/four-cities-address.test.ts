import { mkdtemp, readFile, rm, writeFile } from 'node:fs/promises';
import os from 'node:os';
import path from 'node:path';
import { describe, expect, it } from 'vitest';
import {
  HSINCHU_CITY_DISTRICT_CODE_MAP,
  HSINCHU_COUNTY_ADDRESS_HEADER_NAMES,
  HSINCHU_COUNTY_DISTRICT_CODE_MAP,
  KAOHSIUNG_DISTRICT_CODE_MAP,
  TAICHUNG_DISTRICT_CODE_MAP,
  buildTaipeiAddressIndex,
  normalizeAlleyForMarkerEncoding,
  normalizeHouseNumberForFormat,
  normalizeLaneForMarkerEncoding,
  parseDoorplateFullAddress,
} from '../scripts/build-address-index';
import {
  HSINCHU_CITY_DISTRICT_SLUG_MAP,
  HSINCHU_COUNTY_DISTRICT_SLUG_MAP,
  KAOHSIUNG_DISTRICT_SLUG_MAP,
  TAICHUNG_DISTRICT_SLUG_MAP,
  buildDistrictBuildingPoints,
  loadTaipeiAddressLookup,
} from '../scripts/build-price-points';

describe('四市門牌格式解析（臺中／高雄／新竹市／新竹縣）', () => {
  it('新竹市完整地址欄拆解：路、巷、弄、號與樓層尾綴剝除', () => {
    expect(parseDoorplateFullAddress('中華路四段226巷12號')).toMatchObject({
      roadRaw: '中華路4段', lane: '226巷', alley: '', houseNumber: '12號',
    });
    expect(parseDoorplateFullAddress('三民路２巷１號')).toMatchObject({
      roadRaw: '三民路', lane: '2巷', alley: '', houseNumber: '1號',
    });
    expect(parseDoorplateFullAddress('中央路２４１號三樓')).toMatchObject({
      roadRaw: '中央路', lane: '', alley: '', houseNumber: '241號',
    });
    expect(parseDoorplateFullAddress('食品路331巷5弄9號二樓')).toMatchObject({
      roadRaw: '食品路', lane: '331巷', alley: '5弄', houseNumber: '9號',
    });
    expect(parseDoorplateFullAddress('東大路二段373號地下一層之2')).toMatchObject({
      roadRaw: '東大路2段', houseNumber: '373號',
    });
    expect(parseDoorplateFullAddress('無號碼地址')).toBeNull();
  });

  it('新竹縣標記編碼：I＝號、G＝巷、H＝弄，橫線後為樓層應剝除', () => {
    expect(normalizeHouseNumberForFormat('１３９I-二樓', 'hsinchu-county')).toBe('139號');
    expect(normalizeHouseNumberForFormat('85I-', 'hsinchu-county')).toBe('85號');
    expect(normalizeHouseNumberForFormat('12之3I-四樓', 'hsinchu-county')).toBe('12號之3');
    expect(normalizeLaneForMarkerEncoding('150G-', 'hsinchu-county')).toBe('150巷');
    expect(normalizeLaneForMarkerEncoding('忠信五G-', 'hsinchu-county')).toBe('忠信5巷');
    expect(normalizeAlleyForMarkerEncoding('15H-', 'hsinchu-county')).toBe('15弄');
    // 非標記格式（地段式門牌）不得猜測
    expect(normalizeHouseNumberForFormat('南段85I-', 'hsinchu-county')).toBeNull();
  });

  it('四市區代碼表與逐棟 slug 表行政區集合一致', () => {
    const pairs = [
      [TAICHUNG_DISTRICT_CODE_MAP, TAICHUNG_DISTRICT_SLUG_MAP, 29],
      [KAOHSIUNG_DISTRICT_CODE_MAP, KAOHSIUNG_DISTRICT_SLUG_MAP, 38],
      [HSINCHU_CITY_DISTRICT_CODE_MAP, HSINCHU_CITY_DISTRICT_SLUG_MAP, 3],
      [HSINCHU_COUNTY_DISTRICT_CODE_MAP, HSINCHU_COUNTY_DISTRICT_SLUG_MAP, 13],
    ] as const;
    for (const [codeMap, slugMap, expectedCount] of pairs) {
      const codeDistricts = [...new Set(Object.values(codeMap))].sort();
      const slugDistricts = Object.keys(slugMap).sort();
      expect(codeDistricts).toEqual(slugDistricts);
      expect(codeDistricts.length).toBe(expectedCount);
      // slug 必須唯一（檔案不可互相覆蓋）
      expect(new Set(Object.values(slugMap)).size).toBe(expectedCount);
    }
  });

  it('新竹縣 Big5 小樣本可正確解碼並建索引（標記編碼端到端）', async () => {
    // Big5 原始 bytes 以 base64 保存（repo 內保持 UTF-8 純文字），測試時還原至暫存檔
    const b64 = await readFile(path.resolve('tests/fixtures/hsinchu-county-doorplate-sample.csv.b64'), 'utf8');
    const fixtureDir = await mkdtemp(path.join(os.tmpdir(), 'thc-hsc-fixture-'));
    const fixture = path.join(fixtureDir, 'hsinchu-county-doorplate-sample.csv');
    await writeFile(fixture, Buffer.from(b64.replace(/\s+/g, ''), 'base64'));
    const outDir = await mkdtemp(path.join(os.tmpdir(), 'thc-hsc-'));
    try {
      const stats = await buildTaipeiAddressIndex(fixture, outDir, 'test', {
        districtCodeMap: HSINCHU_COUNTY_DISTRICT_CODE_MAP,
        bbox: { minLng: 120.9, maxLng: 121.45, minLat: 24.4, maxLat: 24.97 },
        sourceLabel: 'test',
        encoding: 'big5',
        headerNames: HSINCHU_COUNTY_ADDRESS_HEADER_NAMES,
        markerEncoding: 'hsinchu-county',
        spotCheck: { district: '竹北市', normRoad: '光明六路', suffix: '10號', cityName: '新竹縣' },
      });
      expect(stats.totalRawRows).toBe(3);
      expect(stats.uniqueAddresses).toBe(3);
      expect(stats.cityHallCheck?.label).toBe('新竹縣竹北市光明六路10號');
      const roads = JSON.parse(await readFile(path.join(outDir, 'roads.json'), 'utf8')) as {
        roads: { d: string; r: string }[];
      };
      expect(roads.roads.map((r) => `${r.d}${r.r}`).sort()).toEqual(['竹北市光明九路', '竹北市光明六路', '竹北市縣政九路']);
    } finally {
      await rm(outDir, { recursive: true, force: true });
      await rm(fixtureDir, { recursive: true, force: true });
    }
  });

  it('新竹市多檔合併建索引（完整地址欄端到端）', async () => {
    const fixture = path.resolve('tests/fixtures/hsinchu-city-doorplate-sample.csv');
    const outDir = await mkdtemp(path.join(os.tmpdir(), 'thc-hscc-'));
    try {
      const stats = await buildTaipeiAddressIndex(fixture, outDir, 'test', {
        districtCodeMap: HSINCHU_CITY_DISTRICT_CODE_MAP,
        bbox: { minLng: 120.86, maxLng: 121.05, minLat: 24.7, maxLat: 24.87 },
        sourceLabel: 'test',
        fullAddressColumn: true,
        spotCheck: { district: '東區', normRoad: '中央路', suffix: '241號', cityName: '新竹市' },
      });
      expect(stats.totalRawRows).toBe(3);
      expect(stats.uniqueAddresses).toBe(2); // 241號三樓與 241號同棟去重
      expect(stats.cityHallCheck?.label).toBe('新竹市東區中央路241號');
    } finally {
      await rm(outDir, { recursive: true, force: true });
    }
  });

  it('新竹市實價不分區：交易以門牌所屬行政區歸類（mergedDistrict）', async () => {
    const fixture = path.resolve('tests/fixtures/hsinchu-city-doorplate-sample.csv');
    const { exactMap } = await loadTaipeiAddressLookup(fixture, {
      districtCodeMap: HSINCHU_CITY_DISTRICT_CODE_MAP,
      bbox: { minLng: 120.86, maxLng: 121.05, minLat: 24.7, maxLat: 24.87 },
      cityName: '新竹市',
      fullAddressColumn: true,
    });
    const header = '鄉鎮市區,交易標的,土地位置建物門牌,交易年月日,總價元,單價元平方公尺,建物移轉總面積平方公尺,主要用途,建物型態,總樓層數,建築完成年月,有無電梯';
    const row = '新竹市,房地(土地+建物),新竹市新竹市中央路241號,1150105,20000000,150000,40,住家用,住宅大樓,10,0900101,有';
    const built = buildDistrictBuildingPoints({
      csvList: [`${header}\n${header}\n${row}`],
      exactMap,
      startDate: '2025-10-01',
      endDate: '2026-09-30',
      periodLabel: 'test',
      releaseId: 'hsinchucity-20261206',
      districts: ['東區', '北區', '香山區'],
      slugMap: HSINCHU_CITY_DISTRICT_SLUG_MAP,
      cityName: '新竹市',
      mergedDistrict: { label: '新竹市', candidates: ['東區', '北區', '香山區'] },
    });
    expect(built.stats.matchedRows).toBe(1);
    expect(built.stats.totalBuildings).toBe(1);
    expect(built.stats.byDistrict['新竹市'].hitRatePct).toBe(100);
    const east = built.districtFiles.get('dongqu');
    expect(east?.features[0]?.properties.address).toBe('新竹市東區中央路241號');
    expect(east?.features[0]?.properties.district).toBe('東區');
  });
});

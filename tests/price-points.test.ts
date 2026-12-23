import { describe, expect, it } from 'vitest';
import {
  BUILDING_TX_INFO_TAGS,
  SPECIAL_TRANSACTION_KEYWORDS,
  buildAddressMatchKey,
  buildDistrictBuildingPoints,
  classifyAgeTier,
  classifyBuildingCategory,
  computeAgeYears,
  extractTransactionInfoTags,
  formatFloorLabel,
  isSpecialTransaction,
  lookupExactAddressCoord,
  MAX_PLAUSIBLE_LAYOUT_COUNT,
  normalizeBuiltYearMonth,
  parseBuildingLayout,
  parseChineseFloorNumber,
  parseElevatorFlag,
  parseTransactionAddressToHouseNumber,
  resolveBuildingSchools,
  type AddressCoordEntry,
} from '../scripts/build-price-points.ts';
import type { SchoolRule } from '../src/schoolDistrictTypes.ts';

function buildCsv(rows: string[][]): string {
  const header = [
    '鄉鎮市區',
    '交易標的',
    '土地位置建物門牌',
    '交易年月日',
    '移轉層次',
    '總樓層數',
    '建物型態',
    '主要用途',
    '建築完成年月',
    '建物移轉總面積平方公尺',
    '總價元',
    '單價元平方公尺',
    '車位類別',
    '車位移轉總面積平方公尺',
    '備註',
    '編號',
    '電梯',
  ];
  const enHeader = [
    'district',
    'transaction sign',
    'land sector position building sector house number plate',
    'transaction year month and day',
    'shifting level',
    'total floor number',
    'building state',
    'main use',
    'construction to complete the years',
    'building shifting total area',
    'total price NTD',
    'the unit price (NTD / square meter)',
    'the berth category',
    'berth shifting total area square meter',
    'the note',
    'serial number',
    'elevator',
  ];
  return [header, enHeader, ...rows]
    .map((cols) => cols.map((v) => (v.includes(',') ? `"${v}"` : v)).join(','))
    .join('\n');
}

function makeExactMap(entries: Array<{
  district: string;
  roadNorm: string;
  lane?: string;
  alley?: string;
  houseNumber: string;
  lng: number;
  lat: number;
  canonicalAddress: string;
}>): Map<string, AddressCoordEntry> {
  const map = new Map<string, AddressCoordEntry>();
  for (const e of entries) {
    const key = buildAddressMatchKey(e.district, e.roadNorm, e.lane ?? '', e.alley ?? '', e.houseNumber);
    map.set(key, { lng: e.lng, lat: e.lat, canonicalAddress: e.canonicalAddress });
  }
  return map;
}

describe('build-price-points（3.1 逐棟成交正規化與建置）', () => {
  it('支援全形數字、巷弄號與之子號，並去除樓層與戶別', () => {
    const res1 = parseTransactionAddressToHouseNumber('大安區', '臺北市大安區忠孝東路四段２１６巷２７弄１之２號五樓之３');
    expect(res1.ok).toBe(true);
    if (!res1.ok) return;
    expect(res1.parsed.roadNorm).toBe('忠孝東路4段');
    expect(res1.parsed.lane).toBe('216巷');
    expect(res1.parsed.alley).toBe('27弄');
    expect(res1.parsed.houseNumber).toBe('1號之2');
    expect(res1.parsed.canonicalAddress).toBe('臺北市大安區忠孝東路四段216巷27弄1號之2');

    // 同門牌不同樓層應產生完全相同的 matchKey
    const res2 = parseTransactionAddressToHouseNumber('大安區', '台北市大安區忠孝東路4段216巷27弄1號之2十二樓');
    expect(res2.ok).toBe(true);
    if (!res2.ok) return;
    expect(res2.parsed.matchKey).toBe(res1.parsed.matchKey);
  });

  it('正確處理異常樣態：PUA 造字、命名巷、尾端標點、多門牌並列、公路名，且明確拒絕遮罩號段', () => {
    // 1. Big5 PUA 造字「公\uE16D路」→「公舘路」
    const pua = parseTransactionAddressToHouseNumber('北投區', '臺北市北投區公\uE16D路２７６巷３之１號四樓');
    expect(pua.ok).toBe(true);
    if (pua.ok) {
      expect(pua.parsed.roadNorm).toBe('公舘路');
      expect(pua.parsed.lane).toBe('276巷');
      expect(pua.parsed.houseNumber).toBe('3號之1');
    }

    // 2. 命名巷（大屯路光華1巷、中和街錫安巷）
    const namedLane = parseTransactionAddressToHouseNumber('北投區', '臺北市北投區大屯路光華１巷１８號三樓');
    expect(namedLane.ok).toBe(true);
    if (namedLane.ok) {
      expect(namedLane.parsed.roadNorm).toBe('大屯路');
      expect(namedLane.parsed.lane).toBe('光華1巷');
      expect(namedLane.parsed.houseNumber).toBe('18號');
    }

    const namedLane2 = parseTransactionAddressToHouseNumber('北投區', '臺北市北投區中和街錫安巷６６弄１９號');
    expect(namedLane2.ok).toBe(true);
    if (namedLane2.ok) {
      expect(namedLane2.parsed.roadNorm).toBe('中和街');
      expect(namedLane2.parsed.lane).toBe('錫安巷');
      expect(namedLane2.parsed.alley).toBe('66弄');
      expect(namedLane2.parsed.houseNumber).toBe('19號');
    }

    // 3. 尾端標點與缺號「30之7、」
    const trailing = parseTransactionAddressToHouseNumber('信義區', '臺北市信義區松德路30之7、');
    expect(trailing.ok).toBe(true);
    if (trailing.ok) {
      expect(trailing.parsed.houseNumber).toBe('30號之7');
    }

    // 4. 多門牌並列取首門牌
    const multi = parseTransactionAddressToHouseNumber('大安區', '臺北市大安區和平東路二段12號、14號三樓');
    expect(multi.ok).toBe(true);
    if (multi.ok) {
      expect(multi.parsed.houseNumber).toBe('12號');
    }

    // 5. 公路類路名
    const highway = parseTransactionAddressToHouseNumber('北投區', '臺北市北投區陽金公路10號二樓');
    expect(highway.ok).toBe(true);
    if (highway.ok) {
      expect(highway.parsed.roadNorm).toBe('陽金公路');
      expect(highway.parsed.houseNumber).toBe('10號');
    }

    // 6. 遮罩號段「1~30號」與純地號必須明確拒收，不可猜測
    const masked = parseTransactionAddressToHouseNumber('大安區', '臺北市大安區復興南路一段1~30號');
    expect(masked.ok).toBe(false);
    if (!masked.ok) expect(masked.reason).toBe('masked-range');

    const parcel = parseTransactionAddressToHouseNumber('大安區', '臺北市大安區仁愛段二小段123地號');
    expect(parcel.ok).toBe(false);
    if (!parcel.ok) expect(parcel.reason).toBe('land-parcel-only');
  });

  it('路名附帶冗餘詞時僅於完全同號才 fallback 命中，且不同子號（12號 vs 12號之1）保持獨立不互借', () => {
    const exactMap = makeExactMap([
      {
        district: '中正區',
        roadNorm: '八德路1段',
        houseNumber: '12號',
        lng: 121.531,
        lat: 25.045,
        canonicalAddress: '臺北市中正區八德路一段12號',
      },
    ]);

    const extraSuffix = parseTransactionAddressToHouseNumber('中正區', '臺北市中正區八德路一段光華12號五樓');
    expect(extraSuffix.ok).toBe(true);
    if (extraSuffix.ok) {
      const hit = lookupExactAddressCoord(extraSuffix.parsed, exactMap);
      expect(hit?.coord.canonicalAddress).toBe('臺北市中正區八德路一段12號');
    }

    // 12號之1 不存在於門牌表 → 嚴格未命中，不可退回 12號
    const subNum = parseTransactionAddressToHouseNumber('中正區', '臺北市中正區八德路一段12號之1五樓');
    expect(subNum.ok).toBe(true);
    if (subNum.ok) {
      expect(lookupExactAddressCoord(subNum.parsed, exactMap)).toBeNull();
    }
  });

  it('樓層轉換、屋齡推算與特殊交易關鍵字判定正確', () => {
    expect(parseChineseFloorNumber('十二層')).toBe(12);
    expect(parseChineseFloorNumber('二十三層')).toBe(23);
    expect(formatFloorLabel('五層')).toBe('5');
    expect(formatFloorLabel('五層，夾層')).toBe('5層，夾層');
    expect(computeAgeYears('0950601', '2026-06-01')).toBe(20);
    expect(computeAgeYears('', '2026-06-01')).toBeNull();

    expect(SPECIAL_TRANSACTION_KEYWORDS).toContain('親友');
    expect(SPECIAL_TRANSACTION_KEYWORDS).toContain('法拍');
    expect(SPECIAL_TRANSACTION_KEYWORDS).not.toContain('增建');
    expect(SPECIAL_TRANSACTION_KEYWORDS).not.toContain('陽台外推');
    expect(isSpecialTransaction('親友、員工、共有人或其他特殊關係間之交易；')).toBe(true);
    expect(isSpecialTransaction('毛胚屋；')).toBe(true);
    expect(isSpecialTransaction('陽台外推；其他增建；')).toBe(false);
    expect(isSpecialTransaction('一般買賣含裝潢')).toBe(false);

    expect(BUILDING_TX_INFO_TAGS).toEqual(['增建', '陽台外推']);
    expect(extractTransactionInfoTags('陽台外推；其他增建；秘密備註內容')).toEqual(['增建', '陽台外推']);
    expect(extractTransactionInfoTags('一般買賣')).toEqual([]);

    expect(classifyBuildingCategory('住宅大樓(11層含以上有電梯)')).toBe('highrise');
    expect(classifyBuildingCategory('華廈(10層含以下有電梯)')).toBe('midrise');
    expect(classifyBuildingCategory('公寓(5樓含以下無電梯)')).toBe('apartment');
    expect(classifyBuildingCategory('透天厝')).toBe('townhouse');
    expect(classifyBuildingCategory('套房')).toBe('other');

    expect(classifyAgeTier(5.2)).toBe('under10');
    expect(classifyAgeTier(15)).toBe('10to20');
    expect(classifyAgeTier(25)).toBe('20to30');
    expect(classifyAgeTier(35)).toBe('over30');
    expect(classifyAgeTier(null)).toBe('unknown');

    expect(parseElevatorFlag('有')).toBe(true);
    expect(parseElevatorFlag('無')).toBe(false);
    expect(parseElevatorFlag('')).toBeNull();
    expect(normalizeBuiltYearMonth('0940729')).toBe('09407');
    expect(normalizeBuiltYearMonth('1140605')).toBe('11406');
  });

  it('完整分組：同號不同樓層合併、不同子號獨立、未命中不產生標記、特殊交易排除於 latest 且輸出絕不含編號與備註原文', () => {
    const exactMap = makeExactMap([
      {
        district: '大安區',
        roadNorm: '仁愛路4段',
        houseNumber: '12號',
        lng: 121.551,
        lat: 25.0375,
        canonicalAddress: '臺北市大安區仁愛路四段12號',
      },
      {
        district: '大安區',
        roadNorm: '仁愛路4段',
        houseNumber: '12號之1',
        lng: 121.5512,
        lat: 25.0376,
        canonicalAddress: '臺北市大安區仁愛路四段12號之1',
      },
    ]);

    const csv = buildCsv([
      // 同棟 12號 - 正常較舊交易（含增建與陽台外推，應記為 tags 而非 special）
      ['大安區', '房地(土地+建物)+車位', '臺北市大安區仁愛路四段１２號五樓', '1150115', '五層', '十二層', '華廈(10層含以下有電梯)', '住家用', '1000115', '99.17355', '30000000', '302500', '坡道平面', '30', '陽台外推；其他增建；一般交易附冷氣秘密備註A', 'RPVNMLSECRET001', '有'],
      // 同棟 12號 - 較新但為親友特殊交易（型態為住宅大樓，同門牌不一致應取最近一筆）
      ['大安區', '房地(土地+建物)', '臺北市大安區仁愛路四段12號八樓', '1150620', '八層', '十二層', '住宅大樓(11層含以上有電梯)', '住家用', '1000115', '99.17355', '15000000', '151250', '', '0', '親友、員工特殊關係移轉秘密備註B', 'RPVNMLSECRET002', '有'],
      // 子號 12號之1 - 獨立一棟（老舊公寓無電梯）
      ['大安區', '房地(土地+建物)', '臺北市大安區仁愛路四段12之1號三樓', '1150410', '三層', '五層', '公寓(5樓含以下無電梯)', '住家用', '0700410', '80', '24000000', '300000', '', '0', '', 'RPVNMLSECRET003', '無'],
      // 未命中門牌 999號 - 不得產生標記
      ['大安區', '房地(土地+建物)', '臺北市大安區仁愛路四段999號二樓', '1150501', '二層', '七層', '華廈(10層含以下有電梯)', '住家用', '0950410', '80', '24000000', '300000', '', '0', '', 'RPVNMLSECRET004', '有'],
    ]);

    const result = buildDistrictBuildingPoints({
      csvList: [csv],
      exactMap,
      startDate: '2025-10-01',
      endDate: '2026-09-30',
      periodLabel: '2025 Q4～2026 Q3',
      releaseId: 'taipei-test',
    });

    expect(result.stats.residentialRows).toBe(4);
    expect(result.stats.parseableRows).toBe(4);
    expect(result.stats.matchedRows).toBe(3);
    expect(result.stats.totalBuildings).toBe(2);

    const daan = result.districtFiles.get('daan')!;
    expect(daan.features).toHaveLength(2);

    const b12 = daan.features.find((f) => f.properties.address === '臺北市大安區仁愛路四段12號')!;
    const b12Sub = daan.features.find((f) => f.properties.address === '臺北市大安區仁愛路四段12號之1')!;
    expect(b12).toBeDefined();
    expect(b12Sub).toBeDefined();

    // 同號合併 2 筆，依交易日新到舊排序（特殊交易排第一但不得作為 latest）
    expect(b12.properties.count).toBe(2);
    expect(b12.properties.nonSpecialCount).toBe(1);
    expect(b12.properties.transactions[0].date).toBe('2026-06-20');
    expect(b12.properties.transactions[0].special).toBe(true);
    expect(b12.properties.transactions[1].date).toBe('2026-01-15');
    expect(b12.properties.transactions[1].special).toBe(false);
    expect(b12.properties.transactions[1].tags).toEqual(['增建', '陽台外推']);
    expect(b12.properties.latestAny.date).toBe('2026-06-20');
    expect(b12.properties.latestAny.special).toBe(true);
    expect(b12.properties.transactions[1].hasParking).toBe(true);
    expect(b12.properties.transactions[1].parkingType).toBe('坡道平面');

    // latest 與 avgUnitPriceWan 排除特殊交易，取 2026-01-15 的非特殊價格
    expect(b12.properties.latest?.date).toBe('2026-01-15');
    expect(b12.properties.latest?.totalPriceWan).toBe(3000);
    expect(b12.properties.latest?.unitPriceWan).toBe(100);
    expect(b12.properties.avgUnitPriceWan).toBe(100);

    // 建物層級型態、總樓層、電梯、建築完成年月與屋齡（同門牌不一致取最近一筆）
    expect(b12.properties.buildingCategory).toBe('highrise');
    expect(b12.properties.totalFloors).toBe(12);
    expect(b12.properties.hasElevator).toBe(true);
    expect(b12.properties.builtYearMonth).toBe('10001');
    expect(b12.properties.ageTier).toBe('10to20');

    expect(b12Sub.properties.buildingCategory).toBe('apartment');
    expect(b12Sub.properties.hasElevator).toBe(false);
    expect(b12Sub.properties.ageTier).toBe('over30');

    // 嚴格白名單安全檢查：序列化輸出絕不可出現交易編號、移轉編號或備註原文
    const serialized = JSON.stringify({ daan, index: result.indexFile });
    expect(serialized).not.toContain('RPVNMLSECRET');
    expect(serialized).not.toContain('秘密備註');
    expect(serialized).not.toContain('移轉編號');
    expect(serialized).not.toContain('serial_number');
    expect(serialized).not.toContain('transaction_id');
    expect(b12.properties.id).toMatch(/^[a-f0-9]{16}$/);
  });

  it('CSV 沒有格局欄位時，每筆成交的 layout 為 null', () => {
    const result = buildDistrictBuildingPoints({
      csvList: [buildCsv([
        ['大安區', '房地(土地+建物)', '臺北市大安區仁愛路四段12號八樓', '1150620', '八層', '十二層', '住宅大樓(11層含以上有電梯)', '住家用', '1000115', '99.17355', '15000000', '151250', '', '0', '', 'S1', '有'],
      ])],
      exactMap: makeExactMap([{ district: '大安區', roadNorm: '仁愛路4段', houseNumber: '12號', lng: 121.551, lat: 25.0375, canonicalAddress: '臺北市大安區仁愛路四段12號' }]),
      startDate: '2025-10-01',
      endDate: '2026-09-30',
      periodLabel: '2025 Q4～2026 Q3',
      releaseId: 'taipei-test',
    });
    const tx = result.districtFiles.get('daan')!.features[0].properties.transactions;
    expect(tx).toHaveLength(1);
    expect(tx[0].layout).toBeNull();
  });
});

describe('build-price-points（建物現況格局）', () => {
  it('parseBuildingLayout：正常、未填、缺值、異常值與開放式', () => {
    expect(parseBuildingLayout('3', '2', '2')).toEqual({ rooms: 3, halls: 2, baths: 2 });
    expect(parseBuildingLayout(' 4 ', '2', '1')).toEqual({ rooms: 4, halls: 2, baths: 1 });
    // 三項全 0 代表原始資料未填，不是 0 房 0 廳 0 衛
    expect(parseBuildingLayout('0', '0', '0')).toBeNull();
    // 房為 0 但廳或衛不為 0（例如開放式）照原值保留
    expect(parseBuildingLayout('0', '1', '1')).toEqual({ rooms: 0, halls: 1, baths: 1 });
    expect(parseBuildingLayout('0', '0', '3')).toEqual({ rooms: 0, halls: 0, baths: 3 });
    // 缺值、非整數、負數
    expect(parseBuildingLayout('', '2', '2')).toBeNull();
    expect(parseBuildingLayout('3', '', '2')).toBeNull();
    expect(parseBuildingLayout('3', '2', '')).toBeNull();
    expect(parseBuildingLayout('3.5', '2', '2')).toBeNull();
    expect(parseBuildingLayout('-1', '2', '2')).toBeNull();
    expect(parseBuildingLayout('三', '2', '2')).toBeNull();
    // 登錄異常：任一項超過上限整筆不採用，上限本身（20）仍採用
    expect(parseBuildingLayout('65', '2', '65')).toBeNull();
    expect(parseBuildingLayout('3', '21', '2')).toBeNull();
    expect(parseBuildingLayout('20', '2', '2')).toEqual({ rooms: 20, halls: 2, baths: 2 });
    expect(MAX_PLAUSIBLE_LAYOUT_COUNT).toBe(20);
  });

  it('逐棟建置把房廳衛寫進每筆成交，未填者為 null，且輸出不含隔間或其他原始欄位', () => {
    const header = ['鄉鎮市區', '交易標的', '土地位置建物門牌', '交易年月日', '移轉層次', '總樓層數', '建物型態', '主要用途', '建築完成年月', '建物移轉總面積平方公尺', '總價元', '單價元平方公尺', '車位類別', '車位移轉總面積平方公尺', '備註', '編號', '電梯', '建物現況格局-房', '建物現況格局-廳', '建物現況格局-衛', '建物現況格局-隔間'];
    const row = (floor: string, date: string, room: string, hall: string, bath: string) => [
      '大安區', '房地(土地+建物)', `臺北市大安區仁愛路四段12號${floor}樓`, date, `${floor}層`, '十二層', '住宅大樓(11層含以上有電梯)', '住家用', '1000115', '99.17355', '30000000', '302500', '', '0', '', `SERIAL-${floor}`, '有', room, hall, bath, '有',
    ];
    const csv = [header, ['district'], row('五', '1150115', '3', '2', '2'), row('六', '1150116', '0', '0', '0'), row('七', '1150117', '0', '1', '1'), row('八', '1150118', '65', '2', '65')]
      .map((cols) => cols.join(','))
      .join('\n');

    const result = buildDistrictBuildingPoints({
      csvList: [csv],
      exactMap: makeExactMap([{ district: '大安區', roadNorm: '仁愛路4段', houseNumber: '12號', lng: 121.551, lat: 25.0375, canonicalAddress: '臺北市大安區仁愛路四段12號' }]),
      startDate: '2025-10-01',
      endDate: '2026-09-30',
      periodLabel: '2025 Q4～2026 Q3',
      releaseId: 'taipei-test',
    });
    const feature = result.districtFiles.get('daan')!.features[0];
    // 同棟四筆，依交易日由新到舊：八、七、六、五
    expect(feature.properties.transactions.map((t) => t.layout)).toEqual([
      null,
      { rooms: 0, halls: 1, baths: 1 },
      null,
      { rooms: 3, halls: 2, baths: 2 },
    ]);
    const serialized = JSON.stringify(feature);
    expect(serialized).not.toContain('隔間');
    expect(serialized).not.toContain('SERIAL');
  });
});

describe('學區附加（#64）', () => {
  const rule = (village: string, school: string): SchoolRule => ({
    level: 'elementary', school, district: '大安區', village, lins: null, kind: 'basic', needsConfirm: false,
  });

  it('同一門牌跨里且結果不同時列出全部並標需確認', () => {
    const places = new Map([['甲里', new Set([1])], ['乙里', new Set([2])]]);
    const result = resolveBuildingSchools([rule('甲里', '共有'), rule('乙里', '共有'), { ...rule('乙里', '單邊'), kind: 'shared' }], '大安區', places, 115);
    expect(result).toEqual({
      year: 115,
      elementary: [
        { name: '共有', kind: 'basic', needsConfirm: false },
        { name: '單邊', kind: 'shared', needsConfirm: true },
      ],
      junior: [],
    });
  });

  it('沒有里鄰資料時為無資料', () => {
    expect(resolveBuildingSchools([rule('甲里', '甲國小')], '大安區', undefined, 115))
      .toEqual({ year: 115, elementary: [], junior: [] });
  });
});

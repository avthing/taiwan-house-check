import { describe, expect, it } from 'vitest';
import {
  TAIPEI_BBOX,
  twd97Tm2ToWgs84,
} from '../scripts/build-address-index';
import {
  matchAddressCandidates,
  normalizeAddressQuery,
  normalizeHouseNumber,
  resolveSearchQuery,
  stripLiLinPrefix,
} from '../src/addressNormalize';
import type { AddressShardFile, RoadIndexEntry } from '../src/addressNormalize';

describe('門牌地址正規化、座標轉換與離線比對（3.4）', () => {
  it('正確轉換 TWD97 TM2 座標至 WGS84（以臺北市信義區市府路 1 號驗證）', () => {
    // 實測自 data.gov.tw 155472 臺北市政府市府路 1 號原始 TWD97 TM2 座標
    const { lng, lat } = twd97Tm2ToWgs84(306891.63355369843, 2770052.1507132701);
    expect(lat).toBeGreaterThan(25.037);
    expect(lat).toBeLessThan(25.038);
    expect(lng).toBeGreaterThan(121.563);
    expect(lng).toBeLessThan(121.565);
    expect(lat).toBeGreaterThanOrEqual(TAIPEI_BBOX.minLat);
    expect(lat).toBeLessThanOrEqual(TAIPEI_BBOX.maxLat);
    expect(lng).toBeGreaterThanOrEqual(TAIPEI_BBOX.minLng);
    expect(lng).toBeLessThanOrEqual(TAIPEI_BBOX.maxLng);
  });

  it('支援全形數字、臺／台、之／-、中文與阿拉伯數字段、省略縣市與區', () => {
    expect(normalizeAddressQuery('台北市信義區市府路１號')).toMatchObject({
      district: '信義區',
      withoutPrefix: '市府路1號',
    });
    expect(normalizeAddressQuery('臺北市大安區仁愛路四段12-1號')).toMatchObject({
      district: '大安區',
      withoutPrefix: '仁愛路4段12號之1',
    });
    expect(normalizeAddressQuery('仁愛路4段12之1號')).toMatchObject({
      district: null,
      withoutPrefix: '仁愛路4段12號之1',
    });
    expect(normalizeHouseNumber('４５號二樓')).toBe('45號');
    expect(normalizeHouseNumber('１２號之３地下一層')).toBe('12號之3');
  });

  it('離線候選比對支援路名建議與載入分片後的門牌精準定位', () => {
    const roads: RoadIndexEntry[] = [
      { id: 'r0001', d: '信義區', r: '市府路', k: '市府路', s: 's01', lng: 121.564, lat: 25.0375, n: 2 },
      { id: 'r0002', d: '大安區', r: '仁愛路四段', k: '仁愛路4段', s: 's02', lng: 121.55, lat: 25.038, n: 2 },
    ];
    const shards = new Map<string, AddressShardFile>([
      ['s01', { r0001: [['1號', 121.563784, 25.037523], ['45號', 121.5639, 25.034]] }],
      ['s02', { r0002: [['12號之1', 121.548, 25.0378], ['100號', 121.552, 25.0379]] }],
    ]);

    // 省略縣市與區、全形數字也能命中「臺北市信義區市府路1號」
    const res1 = matchAddressCandidates(roads, shards, '市府路１號');
    expect(res1[0]).toMatchObject({
      kind: 'address',
      label: '臺北市信義區市府路1號',
      lng: 121.563784,
      lat: 25.037523,
    });

    // 阿拉伯數字「4段」與「12-1號」也能命中「臺北市大安區仁愛路四段12號之1」
    const res2 = matchAddressCandidates(roads, shards, '仁愛路4段12-1號');
    expect(res2[0]).toMatchObject({
      kind: 'address',
      label: '臺北市大安區仁愛路四段12號之1',
    });

    // 僅輸入 2 字路名回傳路中心
    const res3 = matchAddressCandidates(roads, new Map(), '市府');
    expect(res3[0]).toMatchObject({
      kind: 'road',
      label: '臺北市信義區市府路',
    });
  });

  it('Barry 回報案例：地址含里／鄰段落仍能找到門牌（里段只在比對失敗時剝除）', () => {
    const tainanRoads: RoadIndexEntry[] = [
      { id: 'tn0001', d: '東區', r: '崇善東路', k: '崇善東路', s: 's01', lng: 120.2315, lat: 22.9674, n: 100 },
    ];
    const shards = new Map<string, AddressShardFile>([
      ['s01', { tn0001: [['5號', 120.2315, 22.9674]] }],
    ]);
    const opts = { cityName: '臺南市', districts: ['東區'] } as const;

    // 正式站重現（2026-12-10）：五種輸入皆應以該門牌為第 1 筆
    const queries = [
      '臺南市東區崇善東路5號',
      '701臺南市東區崇善東路5號',
      '臺南市東區崇善里崇善東路5號',
      '701臺南市東區崇善里崇善東路5號',
      '崇善東路5號',
    ];
    for (const query of queries) {
      const res = matchAddressCandidates(tainanRoads, shards, query, 8, opts);
      expect(res[0]).toMatchObject({
        kind: 'address',
        label: '臺南市東區崇善東路5號',
        lng: 120.2315,
        lat: 22.9674,
      });
    }

    // 里＋鄰同時出現也應找到
    const withLin = matchAddressCandidates(tainanRoads, shards, '臺南市東區崇善里3鄰崇善東路5號', 8, opts);
    expect(withLin[0]).toMatchObject({ kind: 'address', label: '臺南市東區崇善東路5號' });
    const withLinOnly = matchAddressCandidates(tainanRoads, shards, '臺南市東區12鄰崇善東路5號', 8, opts);
    expect(withLinOnly[0]).toMatchObject({ kind: 'address', label: '臺南市東區崇善東路5號' });

    // resolveSearchQuery 對含里查詢回傳剝除後的 effective query
    expect(resolveSearchQuery(tainanRoads, '臺南市東區崇善里崇善東路5號', ['東區'])).toMatchObject({
      district: '東區',
      withoutPrefix: '崇善東路5號',
    });
  });

  it('里／鄰剝除不得誤吃路名本身含「里」的路段（九市真實路名實測）', () => {
    // 盲目剝除會破壞的真實路名查詢：剝除函式本身不得改動它們
    expect(stripLiLinPrefix('大里路1號')).toBe('大里路1號');
    expect(stripLiLinPrefix('八里大道1號')).toBe('八里大道1號');
    expect(stripLiLinPrefix('大里一街1號')).toBe('大里一街1號');
    expect(stripLiLinPrefix('五里路1號')).toBe('五里路1號');
    expect(stripLiLinPrefix('金包里街1號')).toBe('金包里街1號');
    // 正常里／鄰段落應剝除
    expect(stripLiLinPrefix('崇善里崇善東路5號')).toBe('崇善東路5號');
    expect(stripLiLinPrefix('崇善里3鄰崇善東路5號')).toBe('崇善東路5號');
    expect(stripLiLinPrefix('12鄰崇善東路5號')).toBe('崇善東路5號');
    expect(stripLiLinPrefix('崇善東路5號')).toBe('崇善東路5號');

    // 端到端：大里路查詢不受 fallback 影響，仍精準命中門牌
    const taichungRoads: RoadIndexEntry[] = [
      { id: 'tc0001', d: '大里區', r: '大里路', k: '大里路', s: 's01', lng: 120.68, lat: 24.1, n: 100 },
    ];
    const shards = new Map<string, AddressShardFile>([
      ['s01', { tc0001: [['1號', 120.68, 24.1]] }],
    ]);
    const res = matchAddressCandidates(taichungRoads, shards, '臺中市大里區大里路1號', 8, { cityName: '臺中市', districts: ['大里區'] });
    expect(res[0]).toMatchObject({ kind: 'address', label: '臺中市大里區大里路1號' });
  });

  it('多城市回歸：臺中五權路候選標籤為臺中市（不得寫死臺北市），九市前綴皆可剝除', () => {
    const taichungRoads: RoadIndexEntry[] = [
      { id: 't0001', d: '北區', r: '五權路', k: '五權路', s: 's01', lng: 120.679, lat: 24.152, n: 100 },
      { id: 't0002', d: '北屯區', r: '北屯路', k: '北屯路', s: 's02', lng: 120.695, lat: 24.175, n: 50 },
    ];
    const shards = new Map<string, AddressShardFile>([
      ['s01', { t0001: [['100號', 120.6795, 24.1525]] }],
    ]);

    // Barry 回報案例：臺中搜尋五權路，候選必須是「臺中市北區五權路」
    const roadOnly = matchAddressCandidates(taichungRoads, new Map(), '五權路', 8, { cityName: '臺中市' });
    expect(roadOnly[0]).toMatchObject({ kind: 'road', label: '臺中市北區五權路' });
    expect(roadOnly.every((c) => !c.label.includes('臺北市'))).toBe(true);

    // 帶城市＋區前綴的完整查詢也能命中門牌，且區名「北區」不誤吃「北屯區」
    const withPrefix = matchAddressCandidates(taichungRoads, shards, '臺中市北區五權路100號', 8, { cityName: '臺中市' });
    expect(withPrefix[0]).toMatchObject({ kind: 'address', label: '臺中市北區五權路100號' });

    // 九市城市名前綴（含「台」異體）皆可剝除
    const tcDistricts = ['北區', '北屯區'];
    expect(normalizeAddressQuery('台中市北區五權路', tcDistricts)).toMatchObject({ district: '北區', withoutPrefix: '五權路' });
    expect(normalizeAddressQuery('新竹縣竹北市光明六路', ['竹北市'])).toMatchObject({ district: '竹北市', withoutPrefix: '光明六路' });
    expect(normalizeAddressQuery('基隆市仁愛區愛三路', ['仁愛區'])).toMatchObject({ district: '仁愛區', withoutPrefix: '愛三路' });
    expect(normalizeAddressQuery('高雄市左營區博愛二路', ['左營區'])).toMatchObject({ district: '左營區', withoutPrefix: '博愛二路' });

    // 臺北查詢維持正確（預設 cityName 與臺北行政區推導）
    const taipeiRoads: RoadIndexEntry[] = [
      { id: 'r0001', d: '信義區', r: '市府路', k: '市府路', s: 's01', lng: 121.564, lat: 25.0375, n: 2 },
    ];
    const tp = matchAddressCandidates(taipeiRoads, new Map(), '市府路');
    expect(tp[0]).toMatchObject({ label: '臺北市信義區市府路' });
  });
});

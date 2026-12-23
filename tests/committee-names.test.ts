import { describe, expect, it } from 'vitest';
import { buildDistrictBuildingPoints } from '../scripts/build-price-points.ts';
import { addressKeys, buildingKey, committeeDisplayName, committeeLookup, isPublicCommitteeName } from '../scripts/committee-names.ts';
import { patchCommitteeGeoJson } from '../scripts/patch-committee-names.ts';

const keys = (address: string, district = '') => addressKeys(address, district).sort();
const k = (address: string) => buildingKey(address);

describe('管理委員會名稱（#73）：清冊地址比對', () => {
  it('只做寫法統一：里鄰、樓層、全半形、臺台、段、之', () => {
    const building = k('臺北市大安區和平東路二段12號之1');
    expect(building).toBe('大安區|和平東路2段|||12之1');
    for (const raw of [
      '台北市大安區龍淵里3鄰和平東路2段12之1號二樓',
      '臺北市大安區和平東路二段１２號之１，地下一層',
      '臺北市大安區和平東路二段12-1號4樓之2',
    ]) expect(keys(raw)).toEqual([building]);
  });

  it('舊制市、鄉名稱視為同名的區；清冊缺行政區時用欄位', () => {
    expect(keys('台北縣八里鄉龍米路2段200巷12號', '八里區')).toEqual([k('新北市八里區龍米路二段200巷12號')]);
    expect(keys('中正路125號', '八里區')).toEqual([k('新北市八里區中正路125號')]);
  });

  it('展開明列的多個門牌，沿用前面的路巷弄', () => {
    expect(keys('臺北市中山區吉林路51巷弄6、8、10號')).toEqual(
      ['6號', '8號', '10號'].map((n) => k(`臺北市中山區吉林路51巷${n}`)).sort());
    expect(keys('東區自由路95巷38弄16，18號及20巷2號')).toEqual(
      ['95巷38弄16號', '95巷38弄18號', '20巷2號'].map((n) => k(`新竹市東區自由路${n}`)).sort());
  });

  it('不展開區間、不補弄、不猜看不懂的寫法', () => {
    expect(keys('臺北市中山區林森北路281至289號')).toEqual([]);
    expect(keys('臺北市中山區林森北路281~289、291號')).toEqual([k('臺北市中山區林森北路291號')]);
    // 「185-197」分不出是區間還是之號
    expect(keys('新北市淡水區中正路185-197號')).toEqual([]);
    // 「2、6弄」沒有門牌號
    expect(keys('臺北市信義區忠孝東路四段553巷2、6弄號')).toEqual([]);
    expect(keys('臺北市大安區和平東路二段118巷52弄25號')).not.toContain(k('臺北市大安區和平東路二段118巷25號'));
    expect(keys('東區(門牌整編後:介壽一路47號)-介壽路66巷47號等')).toEqual([]);
    expect(keys('香山區中山路670巷20號(郵寄地址:中山路670巷12弄11號)')).toEqual([k('新竹市香山區中山路670巷20號')]);
  });

  it('子號簡寫分不出主號或之號時整列不採用', () => {
    for (const raw of [
      '泰山區泰林路二段332－1.2號',
      '五股區成泰路四段24－1.2.3.4號',
      '板橋市四維路174－1.2.3號',
      '中和區中正路2-1.2.3號',
      '中和區中正路1-1.2號',
      '中和區中正路12號之1、2號',
      '中和區中正路47之1至8,9號',
      '中和區中正路5-12.13號',
    ]) expect(keys(raw)).toEqual([]);
    expect(keys('中和區中正路94,96,96之1,98號')).toEqual(
      ['94號', '96號', '96號之1', '98號'].map((n) => k(`新北市中和區中正路${n}`)).sort());
    expect(keys('中和區中正路47,47之1至8,49號')).toEqual(
      ['47號', '49號'].map((n) => k(`新北市中和區中正路${n}`)).sort());
  });

  it('跨巷弄的區間清掉前面待定的號與路巷弄', () => {
    expect(keys('臺北市大安區和平東路10巷2、4至6弄8、10號')).toEqual([]);
    expect(keys('臺北市大安區和平東路10巷3號、4至6弄8、10號')).toEqual([k('臺北市大安區和平東路10巷3號')]);
  });

  it('沒有分隔符的相連門牌不猜', () => {
    expect(keys('中和區興南路2段54巷1.3號56.58號')).toEqual([]);
  });

  it('清掉名稱裡的控制字元', () => {
    expect(committeeDisplayName('\u007f米勒居8社區管理委員會')).toBe('米勒居8社區管理委員會');
    expect(isPublicCommitteeName('\u007f米勒居8社區管理委員會')).toBe(false);
    // 造字（私用區）字元在別人的裝置顯示不出來，名稱會缺字
    expect(committeeDisplayName('清\uf088公寓大廈管理委員會')).toBe('');
  });

  it('路名含「等」不被截掉', () => {
    expect(keys('新北市新店區平等街3號等')).toEqual([k('新北市新店區平等街3號')]);
    expect(k('新北市新店區平等街3號')).toBe('新店區|平等街|||3');
  });

  it('名稱只收管理委員會／管委會，不含地址與人名', () => {
    expect(committeeDisplayName('太平洋大廈管理委員會(補登報備資料)')).toBe('太平洋大廈管理委員會');
    for (const name of ['王小明管理負責人', '中山路5號大廈管理委員會', '溫州街七十六號管理委員會', '三民住易', '漢?大廈管理委員會']) {
      expect(committeeDisplayName(name)).toBe('');
    }
  });

  it('同一門牌有兩個不同組織時不收', () => {
    const row = (name: string, address = '臺北市大安區新生南路三段7號') => ({ district: '大安區', name, address });
    expect(committeeLookup([row('海屋大廈管理委員會'), row('海屋大廈管理委員會')]).size).toBe(1);
    expect(committeeLookup([row('海屋大廈管理委員會'), row('新生大廈管理委員會')]).size).toBe(0);
    expect(committeeLookup([row('海屋大廈管理委員會'), row('陳大文管理負責人')]).size).toBe(0);
  });

  it('資料包補欄位：只多 committeeName，對不到不加欄位', () => {
    const address = '臺北市大安區新生南路三段7號';
    const feature = (a: string) => ({ type: 'Feature', properties: { id: a, address: a }, geometry: null });
    const original = JSON.stringify({ type: 'FeatureCollection', features: [feature(address), feature('臺北市大安區新生南路三段9號')] });
    const stats = { buildings: 0, matched: 0 };
    const patched = JSON.parse(patchCommitteeGeoJson(original, new Map([[k(address), '海屋大廈管理委員會']]), stats));
    expect(stats).toEqual({ buildings: 2, matched: 1 });
    expect(patched.features[0].properties.committeeName).toBe('海屋大廈管理委員會');
    expect(patched.features[1].properties).not.toHaveProperty('committeeName');
    delete patched.features[0].properties.committeeName;
    expect(JSON.stringify(patched)).toBe(original);
  });

  it('重建管線同樣帶上 committeeName', () => {
    const csv = [
      '鄉鎮市區,交易標的,土地位置建物門牌,交易年月日,主要用途,總價元,單價元平方公尺',
      '大安區,房地(土地+建物),臺北市大安區新生南路三段7號三樓,1150101,住家用,20000000,250000',
    ].join('\n');
    const build = (committees?: Map<string, string>) => buildDistrictBuildingPoints({
      csvList: [csv],
      exactMap: new Map([['大安區|新生南路3段|||7號', { lng: 121.53, lat: 25.02, canonicalAddress: '臺北市大安區新生南路三段7號' }]]),
      startDate: '2025-01-01', endDate: '2027-01-01', periodLabel: 't', releaseId: 't', committees,
    }).districtFiles.get('daan')!.features[0].properties;
    expect(build(new Map([[k('臺北市大安區新生南路三段7號'), '海屋大廈管理委員會']])).committeeName).toBe('海屋大廈管理委員會');
    expect(build()).not.toHaveProperty('committeeName');
  });
});

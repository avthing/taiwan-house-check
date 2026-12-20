import { afterEach, describe, expect, it, vi } from 'vitest';
import { CITY_CONFIGS } from '../src/cityConfig';
import { createDefaultFinderCriteria } from '../src/conditionFinder';
import { createDefaultNimbyDisplayFilter } from '../src/nimbyDisplayFilter';
import { createDefaultSearchFilter } from '../src/searchFilter';
import { ageBand, areaBand, distanceBand, scoreBand, sortedList, totalPriceBand, unitPriceBand } from '../src/analytics/bands';
import { createFilterReporter, exploreFilterKey, finderFilterKey, serializeExploreFilters, serializeFinderFilters } from '../src/analytics/filters';

const defaultExplore = () => ({
  searchFilter: createDefaultSearchFilter(),
  nimbyDisplayFilter: createDefaultNimbyDisplayFilter(),
});
const defaultFinder = () => ({
  ...createDefaultFinderCriteria(),
  cities: CITY_CONFIGS.map(({ id }) => id),
});

afterEach(() => vi.useRealTimers());

describe('篩選分級', () => {
  it.each([[0, '<=20'], [20, '<=20'], [20.01, '<=30'], [30, '<=30'], [40, '<=40'], [60, '<=60'],
    [80, '<=80'], [80.01, '>80'], [-1, undefined], [NaN, undefined], [null, undefined]] as const)(
    '權狀坪數 %s → %s', (input, expected) => expect(areaBand(input)).toBe(expected),
  );

  it.each([[0, '0-500'], [499, '0-500'], [500, '500-1000'], [1523, '1500-2000'],
    [4999, '4500-5000'], [5000, '5000+'], [9900, '5000+'], [null, undefined],
    [-1, undefined], [Infinity, undefined]] as const)('總價 %s → %s', (input, expected) => {
    expect(totalPriceBand(input)).toBe(expected);
  });

  it.each([[0, '0-10'], [9.9, '0-10'], [10, '10-20'], [99, '90-100'], [100, '100+'],
    [125, '100+'], [null, undefined], [NaN, undefined]] as const)('單價 %s → %s', (input, expected) => {
    expect(unitPriceBand(input)).toBe(expected);
  });

  it.each([[300, '<=300'], [301, '<=500'], [500, '<=500'], [501, '<=800'], [800, '<=800'],
    [801, '<=1000'], [1000, '<=1000'], [1001, '>1000'], [null, undefined], [-1, undefined]] as const)(
    '距離 %s → %s', (input, expected) => expect(distanceBand(input)).toBe(expected),
  );

  it.each([[5, '<=5'], [5.1, '<=10'], [10, '<=10'], [20, '<=20'], [30, '<=30'], [30.1, '>30'],
    [0, '<=5'], [-1, undefined], [NaN, undefined], [Infinity, undefined], [null, undefined]] as const)(
    '屋齡 %s → %s', (input, expected) => expect(ageBand(input)).toBe(expected),
  );

  it('評分以 10 分為一格且清單穩定排序', () => {
    expect(scoreBand(86)).toBe('80-90');
    expect(sortedList(['school', 'park', 'park', 'clinic'])).toBe('clinic,park,school');
  });
});

describe('只序列化分級與白名單條件', () => {
  it('探查頁既有預設與找房預設不產生事件', () => {
    expect(serializeExploreFilters(defaultExplore())).toBeNull();
    expect(serializeFinderFilters(defaultFinder(), 'finder')).toBeNull();
    expect(serializeFinderFilters(defaultFinder(), 'quick')).toBeNull();
  });

  it('只有探索傳送坪數級距，精確數值只參與本機比較', () => {
    const filters = defaultExplore();
    expect(serializeExploreFilters(filters)).toBeNull();
    const bounds = { areaMin: 23.45, areaMax: 37.89 };
    Object.assign(filters.searchFilter, bounds);
    const event = serializeExploreFilters(filters);
    expect(event).toStrictEqual({ surface: 'explore', areaMin: '<=30', areaMax: '<=40' });
    expect(JSON.stringify(event)).not.toMatch(/23[.]45|37[.]89/);
    const key = exploreFilterKey(filters);
    filters.searchFilter.areaMin = 24;
    expect(exploreFilterKey(filters)).not.toBe(key);
    for (const surface of ['finder', 'quick'] as const) {
      expect(serializeFinderFilters({ ...defaultFinder(), ...bounds }, surface)).toBeNull();
    }
  });

  it('探索傳送屋齡級距與新耐震條件，沿用 post921Only', () => {
    const filters = defaultExplore();
    Object.assign(filters.searchFilter, { ageMin: 5.1, ageMax: 30.1, post921Only: true, newSeismic: true });
    expect(serializeExploreFilters(filters)).toStrictEqual({
      surface: 'explore', ageMin: '<=10', ageMax: '>30', post921Only: true, newSeismic: true,
    });
  });

  it.each(['finder', 'quick'] as const)('%s 傳送屋齡級距與 921 後完工、新耐震條件', (surface) => {
    const criteria = { ...defaultFinder(), ageMin: 3.5, ageMax: 18.2, post921: true, newSeismic: true };
    expect(serializeFinderFilters(criteria, surface)).toStrictEqual({
      surface, ageMin: '<=5', ageMax: '<=20', post921: true, newSeismic: true,
    });
  });

  it('略過預設與無效的屋齡條件，保留有效的零年屋齡', () => {
    const explore = defaultExplore();
    Object.assign(explore.searchFilter, { ageMin: -1, unitMax: 65 });
    expect(serializeExploreFilters(explore)).toStrictEqual({ surface: 'explore', unitMax: '60-70' });
    const finder = { ...defaultFinder(), ageMin: 0, ageMax: NaN };
    expect(serializeFinderFilters(finder, 'finder')).toStrictEqual({ surface: 'finder', ageMin: '<=5' });
    expect(serializeFinderFilters({ ...finder, ageMin: null }, 'finder')).toBeNull();
  });

  it.each(['ageMin', 'ageMax'] as const)('探索與找房的 %s 在同級距內改動也會改變比較鍵', (field) => {
    const explore = defaultExplore();
    const firstExplore = { ...explore, searchFilter: { ...explore.searchFilter, [field]: 6 } };
    const nextExplore = { ...explore, searchFilter: { ...explore.searchFilter, [field]: 7 } };
    expect(exploreFilterKey(firstExplore)).not.toBe(exploreFilterKey(nextExplore));
    const finder = defaultFinder();
    expect(finderFilterKey({ ...finder, [field]: 6 })).not.toBe(finderFilterKey({ ...finder, [field]: 7 }));
  });

  it('整合三種 store 條件、不上傳精確數值與其他資料', () => {
    const filters = defaultExplore();
    filters.searchFilter = {
      ...filters.searchFilter, totalMin: 1537, totalMax: 5237, categories: ['other', 'apartment'],
      unitMin: 53.25, minScore: 86, post921Only: true,
    };
    filters.nimbyDisplayFilter = { hidden: [] };
    expect(serializeExploreFilters(filters)).toEqual({
      surface: 'explore', totalMin: '1500-2000', totalMax: '5000+', unitMin: '50-60', score: '80-90', post921Only: true,
      categories: 'apartment,other', nimbyHidden: '',
    });
    const body = JSON.stringify(serializeExploreFilters(filters));
    for (const value of ['1537', '5237', '53.25', '86']) expect(body).not.toContain(value);
  });

  it('探索傳送環境條件的距離級距、排序過的設施與布林，設施距離只在有勾設施時送', () => {
    const filters = defaultExplore();
    Object.assign(filters.searchFilter, {
      mrtMaxM: 432, busMaxM: 219, facilities: ['park', 'clinic'], facilityDistanceM: 742, excludeNimby: true, excludeHazard: true,
    });
    const props = serializeExploreFilters(filters);
    expect(props).toStrictEqual({
      surface: 'explore', mrt: '<=500', bus: '<=300', facilityDistance: '<=800', facilities: 'clinic,park',
      excludeNimby: true, excludeHazard: true,
    });
    expect(JSON.stringify(props)).not.toMatch(/432|219|742/);

    const noFacility = defaultExplore();
    Object.assign(noFacility.searchFilter, { facilityDistanceM: 800, mrtMaxM: 300 });
    expect(serializeExploreFilters(noFacility)).toStrictEqual({ surface: 'explore', mrt: '<=300' });
  });

  it('找房保留表面、布林與排序過的枚舉，價錢和距離只有分級', () => {
    const criteria = {
      ...defaultFinder(), cities: ['tainan', 'kaohsiung'], totalPriceMax: 2173, unitPriceMax: 73.2,
      mrtMaxM: 432, busMaxM: 219, facilityDistanceM: 742, facilities: ['school', 'clinic'] as const, excludeNimby: true,
      address: '不在白名單',
    };
    const props = serializeFinderFilters({ ...criteria, facilities: [...criteria.facilities] }, 'finder');
    expect(props).toEqual({
      surface: 'finder', cities: 'kaohsiung,tainan', totalMax: '2000-2500', unitMax: '70-80',
      mrt: '<=500', bus: '<=300', facilityDistance: '<=800', facilities: 'clinic,school', excludeNimby: true,
    });
    expect(JSON.stringify(props)).not.toMatch(/2173|73\.2|432|219|742|address|不在白名單/);
  });

  it('同一分級內的條件修改也重新計時，回到預設會取消，兩秒穩定後只送一次', () => {
    vi.useFakeTimers();
    const emit = vi.fn();
    const reporter = createFilterReporter(emit);
    const first = defaultExplore();
    first.searchFilter.totalMax = 1537;
    const next = defaultExplore();
    next.searchFilter.totalMax = 1563;
    expect(exploreFilterKey(first)).not.toBe(exploreFilterKey(next));
    reporter.schedule('explore', serializeExploreFilters(first));
    vi.advanceTimersByTime(1999);
    reporter.schedule('explore', serializeExploreFilters(next));
    vi.advanceTimersByTime(1999);
    expect(emit).not.toHaveBeenCalled();
    vi.advanceTimersByTime(1);
    expect(emit).toHaveBeenCalledExactlyOnceWith({ surface: 'explore', totalMax: '1500-2000' });
    reporter.schedule('explore', serializeExploreFilters(first));
    reporter.schedule('explore', serializeExploreFilters(defaultExplore()));
    vi.advanceTimersByTime(2000);
    expect(emit).toHaveBeenCalledTimes(1);
    reporter.schedule('explore', serializeExploreFilters(first));
    reporter.clear();
    vi.advanceTimersByTime(2000);
    expect(emit).toHaveBeenCalledTimes(1);
  });
});

import { describe, expect, it } from 'vitest';
import {
  AGE_PRESETS, DEFAULT_AGE_RANGE, getBuildingAgeYears, isNewSeismicGeneration,
  isPost921Completed, matchBuildingAge, toggleAgePreset, validateAgeRange,
} from '../src/buildingAgeFilter';

describe('屋齡與完工時間', () => {
  it.each([
    ['08809', false, false], ['08810', true, false], ['09112', true, false], ['09201', true, true],
    ['', false, false], [null, false, false], ['完工10201', false, false], ['09213', false, false],
  ])('完工年月 %s 的 921 與耐震世代判斷', (month, after921, seismic) => {
    expect(isPost921Completed(month)).toBe(after921);
    expect(isNewSeismicGeneration(month)).toBe(seismic);
  });

  it('快選互斥，重按取消，手填相同數值時可重新選中快選', () => {
    const [five, ten, twenty, thirty] = AGE_PRESETS;
    expect(toggleAgePreset(five, ten)).toMatchObject({ ageMin: null, ageMax: 10 });
    expect(toggleAgePreset(ten, twenty)).toMatchObject({ ageMin: null, ageMax: 20 });
    expect(toggleAgePreset(twenty, thirty)).toMatchObject({ ageMin: 30, ageMax: null });
    expect(toggleAgePreset(thirty, thirty)).toMatchObject(DEFAULT_AGE_RANGE);
    expect(toggleAgePreset({ ...five, ageRangeCustom: true }, five)).toMatchObject({ ageMin: null, ageMax: 5 });
  });

  it('自訂限制整數 0 到 60，屋齡上下限都含邊界', () => {
    expect(validateAgeRange({ ageMin: 0, ageMax: 60 })).toBeNull();
    expect(validateAgeRange({ ageMin: 1.5, ageMax: 60 })).toContain('整數');
    expect(validateAgeRange({ ageMin: 0, ageMax: 61 })).toContain('整數');
    expect(validateAgeRange({ ageMin: 10, ageMax: 5 })).toContain('不可大於');
    const criteria = { ageMin: 5, ageMax: 5, post921: true, newSeismic: true };
    expect(matchBuildingAge({ builtYearMonth: '11001', ageYears: 5 }, criteria)).toBe('match');
    expect(matchBuildingAge({ builtYearMonth: '11001', ageYears: 5.1 }, criteria)).toBe('miss');
    expect(matchBuildingAge({ builtYearMonth: null, ageYears: 5 }, criteria)).toBe('unknown');
    expect(matchBuildingAge({ builtYearMonth: '11001' }, criteria)).toBe('unknown');
  });

  it('有屋齡用既有屋齡，缺值時可用原始交易日補算，缺完工年月維持不明', () => {
    const building = {
      builtYearMonth: '11001',
      transactions: [{ date: '2026-01-01' }],
      latestAny: { date: '2025-01-01' },
    };
    expect(getBuildingAgeYears({ ...building, ageYears: 3 })).toBe(3);
    expect(getBuildingAgeYears(building)).toBe(5);
    expect(getBuildingAgeYears({ ...building, builtYearMonth: '110' })).toBe(4.6);
    expect(getBuildingAgeYears({ ...building, builtYearMonth: null, ageYears: 3 })).toBeNull();
  });
});

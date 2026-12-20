import { describe, expect, it } from 'vitest';
import { WHATS_NEW } from '../src/whatsNew';
import { compareVersions, pickUnseen } from '../src/whatsNewLogic';

describe('compareVersions', () => {
  it('依主版、次版、修訂版的數值比較', () => {
    expect(compareVersions('0.8.0', '0.8.0')).toBe(0);
    expect(compareVersions('1.0.0', '0.99.99')).toBeGreaterThan(0);
    expect(compareVersions('0.9.0', '0.10.0')).toBeLessThan(0);
    expect(compareVersions('0.5.11', '0.5.2')).toBeGreaterThan(0);
  });

  it.each(['', 'v0.8.0', '0.8', '0.8.1.1', '0.-1.0', '0.8.x', '0.8.0-beta', ' 0.8.0'])(
    '不接受格式錯誤的「%s」', (invalid) => {
      expect(compareVersions(invalid, '0.8.0')).toBeNaN();
      expect(compareVersions('0.8.0', invalid)).toBeNaN();
    },
  );
});

describe('pickUnseen', () => {
  const entries = ['0.8.0', '0.10.0', '0.7.0', '0.9.0'].map((version) => ({
    version, date: '2026-12-18', items: ['更新說明'],
  }));

  it.each([null, '無效', '0.10.0', '1.0.0'])('上次版本為 %s 時沒有要顯示的更新', (lastSeen) => {
    expect(pickUnseen(entries, lastSeen)).toEqual([]);
  });

  it('只取上次版本之後的更新', () => {
    expect(pickUnseen(entries, '0.9.0')).toEqual([entries[1]]);
  });

  it('超過三版時先排序再取最新三版', () => {
    expect(pickUnseen(entries, '0.6.0').map((e) => e.version)).toEqual(['0.10.0', '0.9.0', '0.8.0']);
  });

  it('可指定筆數上限', () => {
    expect(pickUnseen(entries, '0.6.0', 2)).toEqual([entries[1], entries[3]]);
    expect(pickUnseen(entries, '0.6.0', 0)).toEqual([]);
  });
});

it('更新紀錄版本不重複、由新到舊，日期有效且每版有一到四句白話說明', () => {
  expect(WHATS_NEW.length).toBeGreaterThan(0);
  WHATS_NEW.forEach(({ version, date, items }, index) => {
    expect(version).toMatch(/^\d+\.\d+\.\d+$/);
    if (index) expect(compareVersions(WHATS_NEW[index - 1].version, version)).toBeGreaterThan(0);
    expect(date).toMatch(/^\d{4}-\d{2}-\d{2}$/);
    expect(new Date(date).toISOString().slice(0, 10)).toBe(date);
    expect(items.length).toBeGreaterThanOrEqual(1);
    expect(items.length).toBeLessThanOrEqual(4);
    for (const item of items) {
      expect(item.trim()).not.toBe('');
      expect(item).not.toMatch(/#\d+|sf\w+|https?:/i);
    }
  });
});

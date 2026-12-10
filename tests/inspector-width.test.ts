import { describe, expect, it } from 'vitest';
import {
  INSPECTOR_WIDTH_DEFAULT,
  INSPECTOR_WIDTH_MAX,
  INSPECTOR_WIDTH_MIN,
  clampInspectorWidth,
  loadInspectorWidth,
  saveInspectorWidth,
} from '../src/inspectorWidth';

function fakeStorage(initial: Record<string, string> = {}) {
  const map = new Map(Object.entries(initial));
  return {
    getItem: (k: string) => map.get(k) ?? null,
    setItem: (k: string, v: string) => { map.set(k, v); },
    dump: () => Object.fromEntries(map),
  };
}

describe('檢視面板拖曳寬度（320～640px、預設 380px、記 localStorage）', () => {
  it('夾住：低於下限回 320、高於上限回 640、非數字回預設、取整', () => {
    expect(clampInspectorWidth(100)).toBe(INSPECTOR_WIDTH_MIN);
    expect(clampInspectorWidth(1000)).toBe(INSPECTOR_WIDTH_MAX);
    expect(clampInspectorWidth(NaN)).toBe(INSPECTOR_WIDTH_DEFAULT);
    expect(clampInspectorWidth(Infinity)).toBe(INSPECTOR_WIDTH_DEFAULT);
    expect(clampInspectorWidth(480.6)).toBe(481);
    expect(clampInspectorWidth(380)).toBe(380);
  });

  it('讀取：無值回預設、合法值沿用、越界夾住、損壞內容回預設', () => {
    expect(loadInspectorWidth(fakeStorage())).toBe(INSPECTOR_WIDTH_DEFAULT);
    expect(loadInspectorWidth(fakeStorage({ 'taiwan-house-check.inspectorWidth': '500' }))).toBe(500);
    expect(loadInspectorWidth(fakeStorage({ 'taiwan-house-check.inspectorWidth': '100' }))).toBe(320);
    expect(loadInspectorWidth(fakeStorage({ 'taiwan-house-check.inspectorWidth': '999' }))).toBe(640);
    expect(loadInspectorWidth(fakeStorage({ 'taiwan-house-check.inspectorWidth': 'abc' }))).toBe(380);
  });

  it('寫入：存入夾住後的值；storage 寫入失敗時不拋錯', () => {
    const storage = fakeStorage();
    saveInspectorWidth(700, storage);
    expect(storage.dump()['taiwan-house-check.inspectorWidth']).toBe('640');
    expect(() =>
      saveInspectorWidth(400, {
        setItem: () => { throw new Error('quota'); },
      }),
    ).not.toThrow();
  });
});

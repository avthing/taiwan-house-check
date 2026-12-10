// @vitest-environment jsdom

import { beforeEach, describe, expect, it } from 'vitest';
import {
  loadModePreference,
  MODE_STORAGE_KEY,
  parseMode,
  saveModePreference,
} from '../src/modePreference';

beforeEach(() => {
  window.localStorage.clear();
});

describe('parseMode', () => {
  it('只接受 novice／expert，其餘回傳 null', () => {
    expect(parseMode('novice')).toBe('novice');
    expect(parseMode('expert')).toBe('expert');
    expect(parseMode('boss')).toBeNull();
    expect(parseMode('')).toBeNull();
    expect(parseMode(null)).toBeNull();
    expect(parseMode(undefined)).toBeNull();
  });
});

describe('模式偏好 localStorage', () => {
  it('未設定時回傳 null', () => {
    expect(loadModePreference()).toBeNull();
  });

  it('存取往返：兩種模式皆可保存與還原', () => {
    saveModePreference('expert');
    expect(loadModePreference()).toBe('expert');
    expect(window.localStorage.getItem(MODE_STORAGE_KEY)).toBe('expert');
    saveModePreference('novice');
    expect(loadModePreference()).toBe('novice');
  });

  it('非法儲存值回傳 null（不拋錯、不回退到奇怪狀態）', () => {
    window.localStorage.setItem(MODE_STORAGE_KEY, 'boss');
    expect(loadModePreference()).toBeNull();
  });
});

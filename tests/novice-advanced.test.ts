// @vitest-environment jsdom

import { afterEach, describe, expect, it } from 'vitest';
import {
  NOVICE_ADVANCED_STORAGE_KEY,
  loadNoviceAdvancedOpen,
  saveNoviceAdvancedOpen,
} from '../src/noviceAdvanced';

afterEach(() => {
  window.localStorage.removeItem(NOVICE_ADVANCED_STORAGE_KEY);
});

describe('noviceAdvanced', () => {
  it('未設定時預設收合（false）', () => {
    expect(loadNoviceAdvancedOpen()).toBe(false);
  });

  it('保存展開後讀回 true，保存收合後讀回 false', () => {
    saveNoviceAdvancedOpen(true);
    expect(loadNoviceAdvancedOpen()).toBe(true);
    saveNoviceAdvancedOpen(false);
    expect(loadNoviceAdvancedOpen()).toBe(false);
  });
});

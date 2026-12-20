// @vitest-environment jsdom

import { act } from 'react';
import { createRoot, type Root } from 'react-dom/client';
import { afterEach, beforeEach, expect, it, vi } from 'vitest';
import { CONSENT_KEY, setConsent } from '../src/consent/consent';
import { WhatsNewDialog } from '../src/WhatsNewDialog';

// 模擬下一次發版：最上面多一筆 0.9.0。
vi.mock('../src/whatsNew', () => ({
  WHATS_NEW: [
    { version: '0.9.0', date: '2027-01-05', items: ['新功能一'] },
    { version: '0.8.0', date: '2026-12-18', items: ['舊功能'] },
  ],
}));

const seenKey = 'taiwan-house-check.whats-new-seen';
let host: HTMLDivElement;
let root: Root;

beforeEach(() => {
  vi.stubGlobal('IS_REACT_ACT_ENVIRONMENT', true);
  localStorage.clear();
  host = document.createElement('div');
  document.body.append(host);
  root = createRoot(host);
});

afterEach(() => {
  act(() => root.unmount());
  host.remove();
  vi.unstubAllGlobals();
  localStorage.clear();
});

function render() {
  act(() => root.render(<WhatsNewDialog />));
}

it('老訪客（已回答過匿名統計、沒有看過紀錄）在第一次發版時看到更新，且只看上線後的版本', () => {
  setConsent('denied');
  render();
  const dialog = host.querySelector('dialog')!;
  expect(dialog).not.toBeNull();
  expect([...dialog.querySelectorAll('h3')].map((el) => el.textContent)).toEqual(['v0.9.0・2027-01-05']);
  expect(localStorage.getItem(seenKey)).toBe('0.8.2');
});

it('老訪客關閉後記下最新版本，下次不再提示', () => {
  setConsent('granted');
  render();
  act(() => [...host.querySelectorAll('button')].find((b) => b.textContent === '知道了')!.click());
  expect(localStorage.getItem(seenKey)).toBe('0.9.0');
  act(() => root.render(null));
  render();
  expect(host.querySelector('dialog')).toBeNull();
});

it('新訪客（沒有同意紀錄也沒有看過紀錄）不彈，只記下目前版本', () => {
  expect(localStorage.getItem(CONSENT_KEY)).toBeNull();
  render();
  expect(host.querySelector('dialog')).toBeNull();
  expect(localStorage.getItem(seenKey)).toBe('0.9.0');
});

it('紀錄損壞的老訪客同樣從上線前的版本算起', () => {
  setConsent('denied');
  localStorage.setItem(seenKey, '壞掉的紀錄');
  render();
  expect(host.querySelector('dialog')).not.toBeNull();
});

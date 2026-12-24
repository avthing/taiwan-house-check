// @vitest-environment jsdom

import { act } from 'react';
import { createRoot, type Root } from 'react-dom/client';
import { afterEach, beforeEach, expect, it, vi } from 'vitest';
import { CONSENT_KEY, setConsent } from '../src/consent/consent';
import { ConsentBanner } from '../src/consent/ConsentControls';
import { SettingsPanel } from '../src/SettingsPanel';
import { WHATS_NEW, type WhatsNewEntry } from '../src/whatsNew';
import { WhatsNewDialog } from '../src/WhatsNewDialog';

const seenKey = 'taiwan-house-check.whats-new-seen';
const current = WHATS_NEW[0].version;
const previous = WHATS_NEW[1].version;
let host: HTMLDivElement;
let root: Root;

beforeEach(() => {
  vi.stubGlobal('IS_REACT_ACT_ENVIRONMENT', true);
  localStorage.clear();
  setConsent('denied');
  host = document.createElement('div');
  document.body.append(host);
  root = createRoot(host);
});

afterEach(() => {
  act(() => root.unmount());
  host.remove();
  vi.restoreAllMocks();
  vi.unstubAllGlobals();
  localStorage.clear();
});

function renderAuto() {
  act(() => root.render(<><ConsentBanner inMap /><WhatsNewDialog /></>));
}

function button(text: string) {
  return [...host.querySelectorAll('button')].find((b) => b.textContent === text)!;
}

function escape() {
  act(() => {
    window.dispatchEvent(new KeyboardEvent('keydown', { key: 'Escape', cancelable: true }));
  });
}

function expectEntries(entries: readonly WhatsNewEntry[]) {
  const dialog = host.querySelector('[role="dialog"][aria-labelledby]')!;
  expect(dialog.getAttribute('aria-modal')).toBe('true');
  expect([...dialog.querySelectorAll('h3')].map((el) => el.textContent))
    .toEqual(entries.map((e) => `v${e.version}・${e.date}`));
  expect([...dialog.querySelectorAll('li')].map((el) => el.textContent))
    .toEqual(entries.flatMap((e) => e.items));
}

it.each([null, '壞掉的紀錄'])('新訪客（沒有同意紀錄）首次造訪或紀錄無效（%s）只記下目前版本', (value) => {
  localStorage.removeItem(CONSENT_KEY);
  if (value) localStorage.setItem(seenKey, value);
  renderAuto();
  expect(host.querySelector('dialog')).toBeNull();
  expect(localStorage.getItem(seenKey)).toBe(current);
});

it.each([current, '99.0.0'])('已看過 %s，不再提示也不回寫較舊版本', (version) => {
  localStorage.setItem(seenKey, version);
  renderAuto();
  expect(host.querySelector('dialog')).toBeNull();
  expect(localStorage.getItem(seenKey)).toBe(version);
});

it('落後一版只顯示該版，可原地展開全部，按「知道了」才記錄並歸還焦點', () => {
  localStorage.setItem(seenKey, previous);
  host.tabIndex = -1;
  host.focus();
  renderAuto();
  const dialog = host.querySelector('dialog')!;
  expect(document.getElementById(dialog.getAttribute('aria-labelledby')!)?.textContent).toBe('網站更新了');
  expectEntries(WHATS_NEW.slice(0, 1));
  expect(document.activeElement).toBe(button('知道了'));
  expect(host.querySelector('a[href*="CHANGELOG"]')).toBeNull();
  act(() => button('看全部更新紀錄').click());
  expectEntries(WHATS_NEW);
  const dev = host.querySelector<HTMLAnchorElement>('a[href*="CHANGELOG"]')!;
  expect(dev.href).toBe('https://github.com/avthing/taiwan-house-check/blob/main/CHANGELOG.md');
  expect(dev.target).toBe('_blank');
  expect(dev.rel).toBe('noreferrer noopener');
  expect(localStorage.getItem(seenKey)).toBe(previous);
  act(() => button('知道了').click());
  expect(host.querySelector('dialog')).toBeNull();
  expect(localStorage.getItem(seenKey)).toBe(current);
  expect(document.activeElement).toBe(host);
  act(() => root.render(null));
  renderAuto();
  expect(host.querySelector('dialog')).toBeNull();
});

it('焦點到達對話框兩端時，會回到另一端的控制項', () => {
  localStorage.setItem(seenKey, previous);
  renderAuto();
  const dialog = host.querySelector('dialog')!;
  const [start, end] = dialog.querySelectorAll<HTMLElement>('span[tabindex]');
  end.focus();
  expect(document.activeElement).toBe(dialog.querySelector('[role="region"]'));
  start.focus();
  expect(document.activeElement).toBe(button('知道了'));
});

it('落後多版只列最新三版，Esc 關閉並寫入目前版本', () => {
  localStorage.setItem(seenKey, '0.0.0');
  renderAuto();
  expectEntries(WHATS_NEW.slice(0, 3));
  escape();
  expect(host.querySelector('dialog')).toBeNull();
  expect(localStorage.getItem(seenKey)).toBe(current);
});

it('點內容不會關閉，點遮罩關閉並寫入目前版本', () => {
  localStorage.setItem(seenKey, previous);
  renderAuto();
  act(() => host.querySelector('li')!.click());
  expectEntries(WHATS_NEW.slice(0, 1));
  act(() => host.querySelector('dialog')!.click());
  expect(host.querySelector('dialog')).toBeNull();
  expect(localStorage.getItem(seenKey)).toBe(current);
});

it.each(['同意', '不用了'])('等使用者按「%s」處理完橫幅才彈出', (choice) => {
  localStorage.removeItem(CONSENT_KEY);
  localStorage.setItem(seenKey, previous);
  renderAuto();
  expect(host.querySelector('dialog')).toBeNull();
  expect(localStorage.getItem(seenKey)).toBe(previous);
  act(() => button(choice).click());
  expectEntries(WHATS_NEW.slice(0, 1));
});

it.each(['getItem', 'setItem'] as const)('儲存空間 %s 失敗時不彈窗也不崩潰', (method) => {
  localStorage.setItem(seenKey, previous);
  const read = localStorage.getItem.bind(localStorage);
  vi.spyOn(Storage.prototype, method).mockImplementation((...[key]) => {
    if (key === seenKey) throw new Error('禁止存取');
    return read(key);
  });
  renderAuto();
  expect(host.querySelector('dialog')).toBeNull();
});

it('即使橫幅尚未處理也能從設定看全部紀錄，Esc 只關最上層且不改已讀版本', () => {
  localStorage.removeItem(CONSENT_KEY);
  localStorage.setItem(seenKey, previous);
  const close = vi.fn();
  act(() => root.render(
    <SettingsPanel open includeTempleNimby={false} onIncludeTempleNimbyChange={vi.fn()} onClose={close} />,
  ));
  const trigger = button('更新紀錄');
  trigger.focus();
  act(() => trigger.click());
  expectEntries(WHATS_NEW);
  expect(document.activeElement).toBe(button('知道了'));
  escape();
  expect(host.querySelector('dialog[aria-labelledby]')).toBeNull(); // 設定視窗本身也是 dialog
  expect(close).not.toHaveBeenCalled();
  expect(document.activeElement).toBe(trigger);
  expect(localStorage.getItem(seenKey)).toBe(previous);
  escape();
  expect(close).toHaveBeenCalledOnce();
});

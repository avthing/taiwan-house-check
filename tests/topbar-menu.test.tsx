// @vitest-environment jsdom
import { act } from 'react';
import { createRoot } from 'react-dom/client';
import type { Root } from 'react-dom/client';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { TopBar } from '../src/TopBar';

(globalThis as { IS_REACT_ACT_ENVIRONMENT?: boolean }).IS_REACT_ACT_ENVIRONMENT = true;

let host: HTMLDivElement;
let root: Root;
const onOpenGuide = vi.fn();
const onOpenFeedback = vi.fn();

beforeEach(() => {
  host = document.body.appendChild(document.createElement('div'));
  root = createRoot(host);
});
afterEach(() => {
  act(() => root.unmount());
  host.remove();
  vi.clearAllMocks();
});

const render = (mode: 'novice' | 'expert') => act(() => root.render(
  <TopBar cityId="taipei" mode={mode} addressSearchSlot={null} onCityChange={() => {}} onOpenSettings={() => {}}
    onOpenFeedback={onOpenFeedback} onOpenGuide={onOpenGuide} onModeChange={() => {}} />,
));
const trigger = () => host.querySelector<HTMLButtonElement>('[aria-haspopup="menu"]')!;
const items = () => [...host.querySelectorAll<HTMLElement>('[role="menuitem"]')];
const press = (key: string) => act(() => {
  document.activeElement!.dispatchEvent(new KeyboardEvent('keydown', { key, bubbles: true }));
});

describe('頂欄「更多」選單', () => {
  it.each(['novice', 'expert'] as const)('%s 模式：回饋留在外面，低頻項目收進選單', (mode) => {
    render(mode);
    expect(host.querySelector('[aria-label="意見回饋"]')).not.toBeNull();
    expect(items()).toEqual([]);
    act(() => trigger().click());
    expect(items().map((el) => el.textContent)).toEqual(['使用說明', '網站介紹', '資料來源', '隱私聲明']);
    expect(items().map((el) => el.getAttribute('href'))).toEqual([null, '/intro', '/sources', '/privacy']);
  });

  it('方向鍵循環移動，Esc 關閉並把焦點還給按鈕', () => {
    render('novice');
    act(() => trigger().click());
    expect(document.activeElement).toBe(items()[0]);
    press('ArrowUp');
    expect(document.activeElement).toBe(items()[3]);
    press('ArrowDown');
    expect(document.activeElement).toBe(items()[0]);
    press('Escape');
    expect(items()).toEqual([]);
    expect(document.activeElement).toBe(trigger());
  });

  it('點外面關閉；選「使用說明」開啟引導並關閉選單', () => {
    render('novice');
    act(() => trigger().click());
    act(() => { document.body.dispatchEvent(new Event('pointerdown', { bubbles: true })); });
    expect(items()).toEqual([]);
    act(() => trigger().click());
    act(() => items()[0].click());
    expect(onOpenGuide).toHaveBeenCalledOnce();
    expect(items()).toEqual([]);
  });
});

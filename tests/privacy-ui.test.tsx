/** @vitest-environment jsdom */
import { act } from 'react';
import { createRoot } from 'react-dom/client';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { ConsentBanner } from '../src/consent/ConsentControls';
import { getConsent } from '../src/consent/consent';
import { PrivacyPage } from '../src/privacy/PrivacyPage';
import { SettingsPanel } from '../src/SettingsPanel';
import { TopBar } from '../src/TopBar';

const track = vi.hoisted(() => vi.fn());
vi.mock('../src/analytics/track', () => ({ track }));

let node: HTMLElement;
let root: ReturnType<typeof createRoot>;

beforeEach(() => {
  vi.stubGlobal('IS_REACT_ACT_ENVIRONMENT', true);
  track.mockClear();
  localStorage.clear();
  node = document.createElement('div');
  document.body.append(node);
  root = createRoot(node);
});

afterEach(() => {
  act(() => root.unmount());
  node.remove();
  vi.unstubAllGlobals();
});

describe('匿名統計介面', () => {
  it.each([['同意', 'granted'], ['不用了', 'denied']] as const)('選擇「%s」後立即收起橫幅', (label, choice) => {
    act(() => root.render(<ConsentBanner />));
    const banner = node.querySelector('[role="region"]');
    expect(banner?.getAttribute('aria-label')).toBe('匿名使用統計');
    expect(banner?.querySelector('a')?.getAttribute('href')).toBe('/privacy');
    const button = Array.from(node.querySelectorAll('button')).find((button) => button.textContent === label);
    button?.focus();
    expect(document.activeElement).toBe(button);
    act(() => button?.click());
    expect(getConsent()).toBe(choice);
    expect(node.querySelector('[role="region"]')).toBeNull();
  });

  it('GPC 隱藏橫幅，隱私頁開關可手動同意和撤回', () => {
    vi.stubGlobal('navigator', { globalPrivacyControl: true });
    act(() => root.render(<ConsentBanner />));
    expect(node.textContent).toBe('');
    act(() => root.render(<PrivacyPage />));
    const control = node.querySelector<HTMLInputElement>('[role="switch"]')!;
    expect(node.querySelector('h1')?.textContent).toBe('隱私聲明');
    expect(node.textContent).toContain('不同意');
    expect(control.checked).toBe(false);
    expect(track).not.toHaveBeenCalled();
    act(() => control.click());
    expect(control.checked).toBe(true);
    expect(getConsent()).toBe('granted');
    expect(track).toHaveBeenCalledExactlyOnceWith('page_view', { page: 'privacy' });
    act(() => control.click());
    expect(node.textContent).toContain('不同意');
    expect(getConsent()).toBe('denied');
    expect(track).toHaveBeenCalledTimes(1);
  });

  it('設定面板與橫幅即時共享選擇，並提供隱私聲明連結', () => {
    act(() => root.render(
      <>
        <ConsentBanner />
        <SettingsPanel open includeTempleNimby={false} onIncludeTempleNimbyChange={() => {}} onClose={() => {}} />
        <TopBar cityId="taipei" mode="novice" addressSearchSlot={null}
          onOpenSettings={() => {}} onOpenFeedback={() => {}} onOpenGuide={() => {}}
          onModeChange={() => {}} onCityChange={() => {}}
        />
      </>,
    ));
    const settings = node.querySelector('[aria-label="隱私設定"]')!;
    const control = settings.querySelector<HTMLInputElement>('[role="switch"]')!;
    expect(settings.textContent).toContain('尚未選擇');
    expect(settings.querySelector('a')?.getAttribute('href')).toBe('/privacy');
    act(() => node.querySelector<HTMLButtonElement>('header [aria-haspopup="menu"]')!.click());
    expect(node.querySelector('header a[href="/privacy"]')?.textContent).toBe('隱私聲明');
    act(() => control.click());
    expect(control.checked).toBe(true);
    expect(node.querySelector('[role="region"]')).toBeNull();
  });
});

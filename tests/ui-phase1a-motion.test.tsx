// @vitest-environment jsdom

import { act } from 'react';
import { createRoot } from 'react-dom/client';
import { afterEach, describe, expect, it, vi } from 'vitest';
import { CityLoadingOverlay } from '../src/CityLoadingOverlay';
import { AnimatedFinderRow, FinderMotionProvider } from '../src/motion/AnimatedFinderRow';
import { FinderLoadingVisual } from '../src/motion/FinderMotion';
import { ScoreNumber } from '../src/motion/ScoreNumber';
import { COUNT_UP_DURATION_MS, countUpValue } from '../src/motion/countUp';
import { prefersReducedMotion } from '../src/motion/reducedMotion';

function mockMotionPreference(matches: boolean) {
  vi.stubGlobal('matchMedia', vi.fn(() => ({
    matches,
    addEventListener: vi.fn(),
    removeEventListener: vi.fn(),
    addListener: vi.fn(),
    removeListener: vi.fn(),
  })));
}

afterEach(() => {
  vi.unstubAllGlobals();
  vi.restoreAllMocks();
});

describe('風格 A 動效', () => {
  it('計數從零開始、接近終點時放慢，且不超過實際分數', () => {
    expect(countUpValue(88, -1)).toBe(0);
    expect(countUpValue(88, 0)).toBe(0);
    const halfway = countUpValue(88, COUNT_UP_DURATION_MS / 2);
    expect(halfway).toBeGreaterThan(44);
    expect(halfway).toBeLessThan(88);
    expect(countUpValue(88.5, COUNT_UP_DURATION_MS)).toBe(88.5);
    expect(countUpValue(0, COUNT_UP_DURATION_MS / 2)).toBe(0);
  });

  it('減少動態偏好可讀取，缺少媒體查詢時採靜態呈現', () => {
    mockMotionPreference(false);
    expect(prefersReducedMotion()).toBe(false);
    mockMotionPreference(true);
    expect(prefersReducedMotion()).toBe(true);
    vi.stubGlobal('matchMedia', undefined);
    expect(prefersReducedMotion()).toBe(true);
  });

  it('減少動態時 Motion 結果列和評分直接呈現最終狀態，城市載入走靜態備援', () => {
    mockMotionPreference(true);
    vi.stubGlobal('IS_REACT_ACT_ENVIRONMENT', true);
    const host = document.createElement('div');
    const root = createRoot(host);
    try {
      act(() => root.render(
        <>
          <FinderMotionProvider>
            <ol><AnimatedFinderRow delay={0.36} className="row">推薦地點</AnimatedFinderRow></ol>
          </FinderMotionProvider>
          <ScoreNumber value={51} selection="building-a" />
          <CityLoadingOverlay cityName="臺北市" error={false} onRetry={vi.fn()} />
        </>,
      ));
      const row = host.querySelector('li');
      expect(row?.textContent).toBe('推薦地點');
      expect(row?.style.opacity).toBe('1');
      expect(row?.style.transform).not.toContain('translate');
      expect(host.querySelector('strong')?.textContent).toBe('51');
      expect(host.querySelector('[data-score-counting]')).toBeNull();
      const overlay = host.querySelector('[data-testid="city-loading-overlay"]');
      expect(overlay?.querySelector('.layer-spinner')).not.toBeNull();
      expect(overlay?.querySelector('canvas')).toBeNull();
    } finally {
      act(() => root.unmount());
    }
  });

  it('進度條依實際載入城市數更新，進度未知時只顯示三張骨架', () => {
    mockMotionPreference(true);
    vi.stubGlobal('IS_REACT_ACT_ENVIRONMENT', true);
    const host = document.createElement('div');
    const root = createRoot(host);
    try {
      act(() => root.render(<FinderLoadingVisual />));
      expect(host.querySelector('progress')).toBeNull();
      expect(host.querySelectorAll('.finder-skeletons > div')).toHaveLength(3);
      act(() => root.render(<FinderLoadingVisual loaded={2} total={5} />));
      const progress = host.querySelector('progress');
      expect(progress?.value).toBe(2);
      expect(progress?.max).toBe(5);
    } finally {
      act(() => root.unmount());
    }
  });
});

// @vitest-environment jsdom

import { act } from 'react';
import { createRoot } from 'react-dom/client';
import type { Root } from 'react-dom/client';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import {
  GUIDE_IDLE,
  advanceGuide,
  endGuide,
  startGuide,
} from '../src/guideTourLogic';
import type { GuideSignals } from '../src/guideTourLogic';
import { GuideTour } from '../src/GuideTour';
import { IntroPage, isDegradedViewport, prefersReducedMotion } from '../src/intro/IntroPage';

/**
 * 封面介紹頁＋問號引導測試（2026-12-11 新增）：
 * 引導步驟只在實際操作訊號變化時推進、跳過即結束；
 * 介紹頁渲染與進地圖連結；reduced-motion 靜態路徑不掛 canvas。
 */

function signals(partial: Partial<GuideSignals> = {}): GuideSignals {
  return {
    selectedBuildingId: null,
    enabledLayerIds: new Set(['district-boundary', 'price-points']),
    finderStatus: 'idle',
    ...partial,
  };
}

describe('問號引導推進邏輯', () => {
  it('點問號才開始，未操作不推進', () => {
    const started = startGuide(signals());
    expect(started.phase).toBe('active');
    // 訊號沒變：停在第 1 步
    expect(advanceGuide(started, signals())).toEqual(started);
    // 只開圖層但還沒點建物：不跳步
    expect(
      advanceGuide(started, signals({ enabledLayerIds: new Set(['district-boundary', 'price-points', 'flood']) })),
    ).toEqual(started);
  });

  it('三步依序以實際操作推進，最後完成', () => {
    let state = startGuide(signals());
    state = advanceGuide(state, signals({ selectedBuildingId: 'b-1' }));
    expect(state).toMatchObject({ phase: 'active', stepIndex: 1 });

    // 第 2 步：關閉圖層不算，要新開一個
    const afterClose = advanceGuide(
      state,
      signals({ selectedBuildingId: 'b-1', enabledLayerIds: new Set(['price-points']) }),
    );
    expect(afterClose).toMatchObject({ phase: 'active', stepIndex: 1 });

    state = advanceGuide(
      state,
      signals({
        selectedBuildingId: 'b-1',
        enabledLayerIds: new Set(['district-boundary', 'price-points', 'flood']),
      }),
    );
    expect(state).toMatchObject({ phase: 'active', stepIndex: 2 });

    // 第 3 步：按下搜尋（loading）即完成
    state = advanceGuide(
      state,
      signals({
        selectedBuildingId: 'b-1',
        enabledLayerIds: new Set(['district-boundary', 'price-points', 'flood']),
        finderStatus: 'loading',
      }),
    );
    expect(state.phase).toBe('done');
  });

  it('開始前已選建物時，要選到不同建物才算完成第 1 步', () => {
    const started = startGuide(signals({ selectedBuildingId: 'b-1' }));
    expect(advanceGuide(started, signals({ selectedBuildingId: 'b-1' }))).toEqual(started);
    expect(advanceGuide(started, signals({ selectedBuildingId: 'b-2' }))).toMatchObject({
      phase: 'active',
      stepIndex: 1,
    });
  });

  it('跳過回到 idle，idle 不被訊號推進', () => {
    const started = startGuide(signals());
    expect(endGuide()).toEqual(GUIDE_IDLE);
    expect(advanceGuide(GUIDE_IDLE, signals({ selectedBuildingId: 'b-1' }))).toEqual(GUIDE_IDLE);
    expect(started.phase).toBe('active');
  });
});

describe('GuideTour 提示卡', () => {
  let container: HTMLDivElement;
  let root: Root;

  beforeEach(() => {
    container = document.createElement('div');
    document.body.append(container);
    root = createRoot(container);
  });

  afterEach(() => {
    act(() => root.unmount());
    container.remove();
  });

  it('idle 不渲染；active 顯示步驟與跳過按鈕；done 顯示完成', () => {
    const onEnd = vi.fn();
    act(() => root.render(<GuideTour state={GUIDE_IDLE} onEnd={onEnd} />));
    expect(container.textContent).toBe('');

    act(() => root.render(<GuideTour state={startGuide(signals())} onEnd={onEnd} />));
    expect(container.textContent).toContain('第 1 步：點一棟建物');
    expect(container.textContent).toContain('1 / 3');
    const skip = [...container.querySelectorAll('button')].find((b) => b.textContent === '跳過引導');
    expect(skip).toBeTruthy();
    act(() => skip!.click());
    expect(onEnd).toHaveBeenCalledTimes(1);

    act(() => root.render(<GuideTour state={{ phase: 'done' }} onEnd={onEnd} />));
    expect(container.textContent).toContain('引導完成');
  });

  it('進入步驟時通知外層切換分頁', () => {
    const onStepEnter = vi.fn();
    const step2 = advanceGuide(startGuide(signals()), signals({ selectedBuildingId: 'b-1' }));
    act(() => root.render(<GuideTour state={step2} onEnd={vi.fn()} onStepEnter={onStepEnter} />));
    expect(onStepEnter).toHaveBeenCalledWith('layer');
  });
});

describe('介紹頁', () => {
  let container: HTMLDivElement;
  let root: Root;
  const originalMatchMedia = window.matchMedia;

  beforeEach(() => {
    container = document.createElement('div');
    document.body.append(container);
    root = createRoot(container);
  });

  afterEach(() => {
    act(() => root.unmount());
    container.remove();
    window.matchMedia = originalMatchMedia;
  });

  function stubMatchMedia(reduced: boolean) {
    window.matchMedia = vi.fn((query: string) => ({
      matches: query.includes('prefers-reduced-motion') ? reduced : false,
      media: query,
      addEventListener: vi.fn(),
      removeEventListener: vi.fn(),
      addListener: vi.fn(),
      removeListener: vi.fn(),
      dispatchEvent: vi.fn(),
      onchange: null,
    })) as unknown as typeof window.matchMedia;
  }

  it('reduced-motion：靜態完整內容、無 canvas、進地圖連結指向 /map', () => {
    stubMatchMedia(true);
    expect(prefersReducedMotion()).toBe(true);
    act(() => root.render(<IntroPage />));
    expect(container.querySelector('canvas')).toBeNull();
    expect(container.textContent).toContain('先找地點');
    expect(container.textContent).toContain('房仲不會主動講的事');
    expect(container.textContent).toContain('48,893');
    // 生活圈四站靜態版完整呈現（雙北→台中→台南高雄→全臺）
    for (const stop of ['第一站・雙北', '第二站・台中', '第三站・台南高雄', '最後一站・全臺']) {
      expect(container.textContent).toContain(stop);
    }
    const mapLinks = [...container.querySelectorAll('a')].filter((a) => a.getAttribute('href') === '/map');
    // 首屏 header、hero、結尾至少三個進地圖入口
    expect(mapLinks.length).toBeGreaterThanOrEqual(3);
    expect(container.textContent).not.toContain('您');
  });

  it('手機寬度判定為降級', () => {
    stubMatchMedia(false);
    const originalWidth = window.innerWidth;
    Object.defineProperty(window, 'innerWidth', { value: 390, configurable: true });
    expect(isDegradedViewport()).toBe(true);
    Object.defineProperty(window, 'innerWidth', { value: 1440, configurable: true });
    expect(isDegradedViewport()).toBe(false);
    Object.defineProperty(window, 'innerWidth', { value: originalWidth, configurable: true });
  });
});

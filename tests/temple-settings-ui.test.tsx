// @vitest-environment jsdom

import { act } from 'react';
import { createRoot } from 'react-dom/client';
import type { Root } from 'react-dom/client';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { SettingsPanel } from '../src/SettingsPanel';
import { LivabilityScorePanel } from '../src/LivabilityScorePanel';
import { buildLivabilityScore, DEFAULT_LIVABILITY_WEIGHTS } from '../src/livabilityScore';
import type { LivabilityMeasurements } from '../src/livabilityScore';
import {
  INCLUDE_TEMPLE_NIMBY_STORAGE_KEY,
  LIVABILITY_WEIGHTS_STORAGE_KEY,
  loadIncludeTempleNimby,
  loadLivabilityWeights,
  saveIncludeTempleNimby,
  saveLivabilityWeights,
} from '../src/scoringPreferences';
import { mapStore, resetMapStore, useMapStore } from '../src/store/mapStore';

function sampleMeasurements(): LivabilityMeasurements {
  return {
    transit: { mrtNearestName: '捷運忠孝復興站', mrtDistanceM: 250, busNearestName: '仁愛敦化路口', busDistanceM: 80, busBonus: 10 },
    living: { storeCount500: 12, nearestName: '全家便利商店', nearestDistanceM: 60 },
    medical: { nearestName: '某診所', nearestKind: 'clinic', nearestDistanceM: 300, hospitalDistanceM: 1200, clinicDistanceM: 300 },
    park: { nearestName: '敦安公園', nearestDistanceM: 200, count800: 9 },
    hazard: { worstScenario: null, depthLevel: null, minDepthCm: null, deduction: 0, liquefactionScored: false },
    nimby: {
      nearestName: '測試宮',
      nearestKind: '寺廟／宮廟',
      distanceM: 80,
      standardDistanceM: null,
      towerDistanceM: null,
      templeDistanceM: 80,
      deduction: 0,
    },
  };
}

describe('設定頁與寺廟計分偏好', () => {
  let container: HTMLDivElement;
  let root: Root;

  beforeEach(() => {
    container = document.createElement('div');
    document.body.append(container);
    root = createRoot(container);
    window.localStorage.removeItem(INCLUDE_TEMPLE_NIMBY_STORAGE_KEY);
    window.localStorage.removeItem(LIVABILITY_WEIGHTS_STORAGE_KEY);
    resetMapStore('');
  });

  afterEach(() => {
    act(() => root.unmount());
    container.remove();
    window.localStorage.removeItem(INCLUDE_TEMPLE_NIMBY_STORAGE_KEY);
    window.localStorage.removeItem(LIVABILITY_WEIGHTS_STORAGE_KEY);
    resetMapStore('');
  });

  it('設定面板含「評分偏好」區塊與寺廟開關，撥動時回呼新值', () => {
    const onChange = vi.fn();
    act(() => {
      root.render(
        <SettingsPanel
          open
          includeTempleNimby={false}
          onIncludeTempleNimbyChange={onChange}
          onClose={() => {}}
        />,
      );
    });
    expect(container.textContent).toContain('評分偏好');
    expect(container.textContent).toContain('將寺廟／宮廟列入嫌惡設施計分');
    const toggle = container.querySelector<HTMLInputElement>('input[role="switch"]');
    expect(toggle).not.toBeNull();
    expect(toggle?.checked).toBe(false);
    act(() => {
      toggle?.click();
    });
    expect(onChange).toHaveBeenCalledWith(true);
  });

  it('設定面板未開啟時不渲染', () => {
    act(() => {
      root.render(
        <SettingsPanel
          open={false}
          includeTempleNimby={false}
          onIncludeTempleNimbyChange={() => {}}
          onClose={() => {}}
        />,
      );
    });
    expect(container.textContent).toBe('');
  });

  it('偏好存 localStorage 後重新讀取仍在（重新進站沿用）', () => {
    expect(loadIncludeTempleNimby()).toBe(false);
    saveIncludeTempleNimby(true);
    expect(window.localStorage.getItem(INCLUDE_TEMPLE_NIMBY_STORAGE_KEY)).toBe('1');
    expect(loadIncludeTempleNimby()).toBe(true);
    saveIncludeTempleNimby(false);
    expect(loadIncludeTempleNimby()).toBe(false);
  });

  it('評分面板依偏好切換總分：預設不列入寺廟、開啟後顯示列入分數', () => {
    const score = buildLivabilityScore(sampleMeasurements(), {});
    expect(score.scoreWithTemple).toBe(score.score - 8);

    act(() => {
      root.render(<LivabilityScorePanel score={score} includeTempleNimby={false} />);
    });
    expect(container.querySelector('[data-testid="livability-total"]')?.textContent).toBe(String(score.score));

    act(() => {
      root.render(<LivabilityScorePanel score={score} includeTempleNimby />);
    });
    expect(container.querySelector('[data-testid="livability-total"]')?.textContent).toBe(String(score.scoreWithTemple));
  });

  it('設定頁含權重滑桿（與寺廟開關同在「評分偏好」區），撥動時回呼新值', () => {
    const onChange = vi.fn();
    act(() => {
      root.render(
        <SettingsPanel
          open
          includeTempleNimby={false}
          onIncludeTempleNimbyChange={() => {}}
          livabilityWeights={{ ...DEFAULT_LIVABILITY_WEIGHTS }}
          onLivabilityWeightsChange={onChange}
          onClose={() => {}}
        />,
      );
    });
    expect(container.textContent).toContain('權重調整（預設）');
    const transitSlider = container.querySelector<HTMLInputElement>('input[aria-label="交通權重"]');
    expect(transitSlider).not.toBeNull();
    expect(transitSlider?.value).toBe('30');
    expect(container.querySelector<HTMLInputElement>('input[aria-label="生活機能權重"]')?.value).toBe('25');
    expect(container.querySelector<HTMLInputElement>('input[aria-label="醫療權重"]')?.value).toBe('15');
    expect(container.querySelector<HTMLInputElement>('input[aria-label="公園權重"]')?.value).toBe('10');
    act(() => {
      const nativeSetter = Object.getOwnPropertyDescriptor(window.HTMLInputElement.prototype, 'value')!.set!;
      nativeSetter.call(transitSlider!, '0');
      transitSlider!.dispatchEvent(new Event('input', { bubbles: true }));
    });
    expect(onChange).toHaveBeenCalledWith({ transit: 0, living: 25, medical: 15, park: 10 });
  });

  it('權重已自訂時顯示「回復預設權重」，按下回呼預設權重', () => {
    const onChange = vi.fn();
    act(() => {
      root.render(
        <SettingsPanel
          open
          includeTempleNimby={false}
          onIncludeTempleNimbyChange={() => {}}
          livabilityWeights={{ transit: 0, living: 25, medical: 15, park: 10 }}
          onLivabilityWeightsChange={onChange}
          onClose={() => {}}
        />,
      );
    });
    expect(container.textContent).toContain('權重調整（已自訂）');
    const reset = [...container.querySelectorAll('button')].find((b) => b.textContent?.includes('回復預設權重'));
    expect(reset).toBeDefined();
    act(() => {
      reset!.dispatchEvent(new MouseEvent('click', { bubbles: true }));
    });
    expect(onChange).toHaveBeenCalledWith({ ...DEFAULT_LIVABILITY_WEIGHTS });
  });

  it('設定頁含「評分方式」區：給分標準與「為何附近有超商分數仍偏低」說明', () => {
    act(() => {
      root.render(
        <SettingsPanel
          open
          includeTempleNimby={false}
          onIncludeTempleNimbyChange={() => {}}
          onClose={() => {}}
        />,
      );
    });
    expect(container.textContent).toContain('評分方式');
    expect(container.textContent).toContain('500 公尺內超商／超市／市場總家數');
    expect(container.textContent).toContain('為何附近明明有超商，分數卻偏低');
    // 圖表化後：階梯長條標籤與 FAQ 關鍵數字（中位數 19 家、1–4 家僅 20 分）
    expect(container.textContent).toContain('≥31 家');
    expect(container.textContent).toContain('中位數 19 家');
    expect(container.textContent).toContain('1–4 家時全國口徑此項僅 20 分');
    expect(container.textContent).toContain('全國分數與縣市分數');
  });

  it('權重偏好存 localStorage 後重新讀取仍在（重新進站沿用）；格式不符時退回預設', () => {
    expect(loadLivabilityWeights()).toEqual({ ...DEFAULT_LIVABILITY_WEIGHTS });
    saveLivabilityWeights({ transit: 0, living: 25, medical: 15, park: 10 });
    expect(window.localStorage.getItem(LIVABILITY_WEIGHTS_STORAGE_KEY)).toBe(
      JSON.stringify({ transit: 0, living: 25, medical: 15, park: 10 }),
    );
    expect(loadLivabilityWeights()).toEqual({ transit: 0, living: 25, medical: 15, park: 10 });
    window.localStorage.setItem(LIVABILITY_WEIGHTS_STORAGE_KEY, '{"transit":999}');
    expect(loadLivabilityWeights()).toEqual({ ...DEFAULT_LIVABILITY_WEIGHTS });
  });

  it('設定頁調整權重滑桿後評分面板總分即時重算（store 連動）', async () => {
    const score = buildLivabilityScore(sampleMeasurements(), {});
    function SettingsAndPanel() {
      const weights = useMapStore((s) => s.livabilityWeights);
      return (
        <>
          <SettingsPanel
            open
            includeTempleNimby={false}
            onIncludeTempleNimbyChange={() => {}}
            livabilityWeights={weights}
            onLivabilityWeightsChange={(next) => mapStore.getState().setLivabilityWeights(next)}
            onClose={() => {}}
          />
          <LivabilityScorePanel score={score} weights={weights} />
        </>
      );
    }
    await act(async () => {
      root.render(<SettingsAndPanel />);
    });
    const totalEl = container.querySelector('[data-testid="livability-total"]')!;
    const before = Number(totalEl.textContent);
    const slider = container.querySelector<HTMLInputElement>('input[aria-label="交通權重"]')!;
    expect(slider).toBeTruthy();
    await act(async () => {
      const nativeSetter = Object.getOwnPropertyDescriptor(window.HTMLInputElement.prototype, 'value')!.set!;
      nativeSetter.call(slider, '0');
      slider.dispatchEvent(new Event('input', { bubbles: true }));
    });
    const after = Number(container.querySelector('[data-testid="livability-total"]')!.textContent);
    // 交通原為滿分面向，權重歸零後總分應下降（重新正規化其餘面向）
    expect(after).toBeLessThan(before);
    expect(container.textContent).toContain('已自訂');
    expect(loadLivabilityWeights().transit).toBe(0);
  });
});

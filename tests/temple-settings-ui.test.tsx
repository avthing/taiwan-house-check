// @vitest-environment jsdom

import { act } from 'react';
import { createRoot } from 'react-dom/client';
import type { Root } from 'react-dom/client';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { SettingsPanel } from '../src/SettingsPanel';
import { LivabilityScorePanel } from '../src/LivabilityScorePanel';
import { buildLivabilityScore } from '../src/livabilityScore';
import type { LivabilityMeasurements } from '../src/livabilityScore';
import {
  INCLUDE_TEMPLE_NIMBY_STORAGE_KEY,
  loadIncludeTempleNimby,
  saveIncludeTempleNimby,
} from '../src/scoringPreferences';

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
  });

  afterEach(() => {
    act(() => root.unmount());
    container.remove();
    window.localStorage.removeItem(INCLUDE_TEMPLE_NIMBY_STORAGE_KEY);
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
});

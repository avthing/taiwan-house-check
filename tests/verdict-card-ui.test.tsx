// @vitest-environment jsdom

import { act } from 'react';
import { createRoot } from 'react-dom/client';
import type { Root } from 'react-dom/client';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { VerdictCard } from '../src/VerdictCard';
import { buildLivabilityScore } from '../src/livabilityScore';
import type { BuildingLivabilityScore, LivabilityItem, LivabilityMeasurements } from '../src/livabilityScore';
import type { BuildingPointProperties } from '../src/buildingPointsTypes';

function livabilityScore(items: LivabilityItem[]): BuildingLivabilityScore {
  return {
    score: 80,
    items,
    measurements: {} as BuildingLivabilityScore['measurements'],
    weights: { transit: 30, living: 25, medical: 15, park: 10 },
  };
}

function building(score: BuildingLivabilityScore | null): BuildingPointProperties {
  return {
    id: 'bldg-test-01',
    address: '臺北市大同區錦西街 46 號',
    district: '大同區',
    livability: score ?? undefined,
  } as BuildingPointProperties;
}

function itemsWithHazard(): LivabilityItem[] {
  const mk = (
    key: LivabilityItem['key'],
    label: string,
    points: number | null,
  ): LivabilityItem => ({
    key,
    label,
    nearest: null,
    distanceM: null,
    points,
    scored: true,
    detail: null,
    updatedAt: null,
  });
  return [
    mk('transit', '交通', 100),
    mk('living', '生活機能', 80),
    mk('medical', '醫療', 60),
    mk('park', '公園', 40),
    mk('hazard', '自然災害', -20),
    mk('nimby', '嫌惡設施', -8),
  ];
}

let container: HTMLDivElement;
let root: Root;

beforeEach(() => {
  container = document.createElement('div');
  document.body.appendChild(container);
  root = createRoot(container);
});

afterEach(() => {
  act(() => {
    root.unmount();
  });
  container.remove();
});

function renderCard(score: BuildingLivabilityScore | null) {
  act(() => {
    root.render(
      <VerdictCard building={building(score)} onClose={vi.fn()}>
        <div data-testid="full-details">完整明細內容</div>
      </VerdictCard>,
    );
  });
}

describe('VerdictCard', () => {
  it('顯示大總分、動態三項與一句摘要', () => {
    renderCard(livabilityScore(itemsWithHazard()));
    expect(container.querySelector('[data-testid="verdict-total"]')?.textContent).toBe('51');
    expect(container.querySelector('[data-testid="verdict-summary"]')?.textContent).toBe(
      '交通最加分，自然災害扣最多',
    );
    // 三項：交通 +37.5、生活 +25、自然災害 −20
    expect(container.querySelector('[data-testid="verdict-factor-transit"]')?.textContent).toBe('+37.5');
    expect(container.querySelector('[data-testid="verdict-factor-living"]')?.textContent).toBe('+25');
    expect(container.querySelector('[data-testid="verdict-factor-hazard"]')?.textContent).toBe('-20');
    expect(container.querySelector('[data-testid="verdict-factor-nimby"]')).toBeNull();
    expect(container.textContent).toContain('臺北市大同區錦西街 46 號');
  });

  it('前三項附一句話原因（只陳述量測事實）', () => {
    const measurements: LivabilityMeasurements = {
      transit: { mrtNearestName: '捷運忠孝復興站', mrtDistanceM: 250, busNearestName: '仁愛敦化路口', busDistanceM: 80, busBonus: 10 },
      living: { storeCount500: 12, nearestName: '全家便利商店', nearestDistanceM: 60 },
      medical: { nearestName: '某診所', nearestKind: 'clinic', nearestDistanceM: 300, hospitalDistanceM: 1200, clinicDistanceM: 300 },
      park: { nearestName: '敦安公園', nearestDistanceM: 200, count800: 9 },
      hazard: { worstScenario: null, depthLevel: null, minDepthCm: null, deduction: 0, liquefactionScored: false },
      nimby: { nearestName: '中油加油站', nearestKind: '加油站', distanceM: 450, deduction: 3 },
    };
    const score = buildLivabilityScore(measurements, {});
    renderCard(score);
    // 前三項（交通、生活機能、醫療）各附一句話原因
    expect(container.textContent).toContain('最近捷運出入口「捷運忠孝復興站」約 250 公尺；公車站 80 公尺內，加 10 分');
    expect(container.textContent).toContain('500 公尺內超商／超市／市場共 12 家');
    expect(container.textContent).toContain('最近診所「某診所」約 300 公尺');
    expect(container.textContent).toContain('僅供環境參考，不含價格資訊。');
  });

  it('無環境分數時顯示無分數說明、不顯示總分', () => {
    renderCard(null);
    expect(container.querySelector('[data-testid="verdict-total"]')).toBeNull();
    expect(container.textContent).toContain('目前沒有環境分數');
  });

  it('「查看完整明細」展開後才顯示完整明細內容', () => {
    renderCard(livabilityScore(itemsWithHazard()));
    expect(container.querySelector('[data-testid="full-details"]')).toBeNull();
    const toggle = [...container.querySelectorAll('button')].find((b) =>
      b.textContent?.includes('查看完整明細'),
    );
    expect(toggle).toBeDefined();
    act(() => {
      toggle!.dispatchEvent(new MouseEvent('click', { bubbles: true }));
    });
    expect(container.querySelector('[data-testid="full-details"]')?.textContent).toBe('完整明細內容');
    expect(toggle!.textContent).toContain('收合完整明細');
  });
});

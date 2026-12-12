// @vitest-environment jsdom

import { act } from 'react';
import { createRoot } from 'react-dom/client';
import type { Root } from 'react-dom/client';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { LocationScorePanel } from '../src/LocationScorePanel';
import { buildLivabilityScore } from '../src/livabilityScore';
import type { LivabilityMeasurements } from '../src/livabilityScore';
import { markUnavailableFactors } from '../src/locationScore';

const POINT = { lng: 121.545, lat: 25.042, label: '臺北市大安區測試路99號' };

function sampleMeasurements(): LivabilityMeasurements {
  return {
    transit: { mrtNearestName: '測試站', mrtDistanceM: 250, busNearestName: '測試站牌', busDistanceM: 80, busBonus: 10 },
    living: { storeCount500: 12, nearestName: '測試超商', nearestDistanceM: 60 },
    medical: { nearestName: '測試醫院', nearestKind: 'hospital', nearestDistanceM: 900, hospitalDistanceM: 900, clinicDistanceM: null },
    park: { nearestName: '測試公園', nearestDistanceM: 200, count800: 5 },
    hazard: { worstScenario: null, depthLevel: null, minDepthCm: null, deduction: 0, liquefactionScored: false },
    nimby: { nearestName: '測試變電所', nearestKind: '變電所', distanceM: 800, standardDistanceM: 800, towerDistanceM: null, deduction: 0 },
  };
}

let host: HTMLDivElement;
let root: Root;

beforeEach(() => {
  vi.stubGlobal('IS_REACT_ACT_ENVIRONMENT', true);
  host = document.createElement('div');
  document.body.append(host);
  root = createRoot(host);
});

afterEach(async () => {
  await act(() => root.unmount());
  host.remove();
  vi.unstubAllGlobals();
});

describe('位置環境評分面板（LocationScorePanel）', () => {
  it('ready：頂部縮成一句「僅環境評分，不含價格資訊。」、總分與因子，且不含任何價格資訊', async () => {
    const score = buildLivabilityScore(sampleMeasurements(), {});
    await act(async () => {
      root.render(
        <LocationScorePanel
          point={POINT}
          district="大安區"
          status="ready"
          score={score}
          poiSummary={[]}
          onClose={() => {}}
        />,
      );
    });
    const panel = host.querySelector('[data-location-score-panel="true"]');
    expect(panel).toBeTruthy();
    expect(host.querySelector('[data-testid="location-score-notice"]')?.textContent).toBe('僅環境評分，不含價格資訊。');
    expect(panel!.textContent).not.toContain('五種自然災害');
    expect(panel!.textContent).toContain('臺北市大安區測試路99號');
    expect(host.querySelector('[data-testid="livability-total"]')?.textContent).toBe(String(score.score));
    // 不得出現價格或成交資訊
    expect(panel!.textContent).not.toContain('萬／坪');
    expect(panel!.textContent).not.toContain('成交明細');
    expect(panel!.textContent).not.toContain('總價');
  });

  it('周邊設施：新手模式顯示速覽，專家模式預設收合', async () => {
    const score = buildLivabilityScore(sampleMeasurements(), {});
    const poiSummary = [
      { layerId: 'poi-schools', title: '學校', counts: [2, 5, 9] },
      { layerId: 'poi-pharmacy', title: '藥局', counts: [1, 3, 6] },
    ];
    await act(async () => {
      root.render(
        <LocationScorePanel
          point={POINT}
          district="大安區"
          status="ready"
          score={score}
          poiSummary={poiSummary}
          mode="novice"
          onClose={() => {}}
        />,
      );
    });
    expect(host.querySelector('[data-location-score-panel="true"]')).toBeTruthy();
    const overview = host.querySelector('details');
    expect(overview?.querySelector('summary')?.textContent).toBe('周邊設施新手速覽');
    expect(overview?.textContent).toContain('2 類生活設施中，2 類 500 公尺內就有，0 類要走遠一點');
    expect(overview?.querySelector('[role="img"]')).toBeNull();

    await act(async () => {
      root.render(
        <LocationScorePanel
          point={POINT}
          district="大安區"
          status="ready"
          score={score}
          poiSummary={poiSummary}
          mode="expert"
          onClose={() => {}}
        />,
      );
    });
    const details = host.querySelector('details');
    expect(details).toBeTruthy();
    expect(details!.textContent).toContain('周邊設施（直線距離）');
    expect(details!.textContent).toContain('學校');
    expect(details!.open).toBe(false);
  });

  it('outside：顯示不在涵蓋範圍訊息，且不渲染分數', async () => {
    await act(async () => {
      root.render(
        <LocationScorePanel
          point={{ lng: 120.0, lat: 24.0, label: null }}
          district={null}
          status="outside"
          score={null}
          onClose={() => {}}
        />,
      );
    });
    const panel = host.querySelector('[data-location-score-panel="true"]');
    expect(panel).toBeTruthy();
    expect(panel!.textContent).toContain('不在目前城市的資料涵蓋範圍內');
    expect(host.querySelector('[data-testid="livability-total"]')).toBeNull();
  });

  it('自然災害資料全數未提供時：自然災害標為未計入並列出註記', async () => {
    const raw = buildLivabilityScore(sampleMeasurements(), {});
    const marked = markUnavailableFactors(raw, { hazardAvailable: false });
    await act(async () => {
      root.render(
        <LocationScorePanel
          point={POINT}
          district="大安區"
          status="ready"
          score={marked}
          poiSummary={[]}
          onClose={() => {}}
        />,
      );
    });
    const panel = host.querySelector('[data-location-score-panel="true"]');
    expect(panel!.textContent).toContain('未計入因子');
    expect(panel!.textContent).toContain('自然災害：資料未提供，未計入總分');
    // 總分與未標記前相同（原本即未扣分）
    expect(host.querySelector('[data-testid="livability-total"]')?.textContent).toBe(String(raw.score));
  });

  it('point 為 null 時不渲染', async () => {
    await act(async () => {
      root.render(
        <LocationScorePanel
          point={null}
          district={null}
          status="loading"
          score={null}
          onClose={() => {}}
        />,
      );
    });
    expect(host.querySelector('[data-location-score-panel="true"]')).toBeNull();
  });
});

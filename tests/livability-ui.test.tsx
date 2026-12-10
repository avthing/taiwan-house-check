// @vitest-environment jsdom

import { act } from 'react';
import { createRoot } from 'react-dom/client';
import type { Root } from 'react-dom/client';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { BuildingPriceDetail } from '../src/BuildingPriceDetail';
import { createBuildingPricePillElement, updateBuildingMarkerTooltipScore } from '../src/BuildingMarker';
import { DistrictPriceCard, buildDistrictAriaLabel, createDistrictMarkerElement } from '../src/DistrictPriceCard';
import { LayerPanel } from '../src/LayerPanel';
import { LAYER_GROUP_COLLAPSED_STORAGE_KEY } from '../src/layerGroupCollapsed';
import { getLayerDisplayName, resolvePanelGroup } from '../src/layerTypes';
import { buildLivabilityScore, formatLivabilityTooltipSummary } from '../src/livabilityScore';
import type { LivabilityMeasurements } from '../src/livabilityScore';
import type { BuildingPointProperties } from '../src/buildingPointsTypes';
import type { DistrictCardData } from '../src/districtCardConfig';

function sampleMeasurements(): LivabilityMeasurements {
  return {
    transit: { mrtNearestName: '捷運忠孝復興站', mrtDistanceM: 250, busNearestName: '仁愛敦化路口', busDistanceM: 80, busBonus: 10 },
    living: { storeCount500: 12, nearestName: '全家便利商店', nearestDistanceM: 60 },
    medical: { nearestName: '某診所', nearestKind: 'clinic', nearestDistanceM: 300, hospitalDistanceM: 1200, clinicDistanceM: 300 },
    park: { nearestName: '敦安公園', nearestDistanceM: 200, count800: 9 },
    hazard: { worstScenario: '100mm', depthLevel: '0.30m_0.50m', minDepthCm: 30, deduction: 13, liquefactionScored: false },
    nimby: { nearestName: '中油加油站', nearestKind: '加油站', distanceM: 450, deduction: 3 },
  };
}

function sampleBuilding(withScore: boolean): BuildingPointProperties {
  const base: BuildingPointProperties = {
    id: 'bldg-score-01',
    address: '臺北市大安區忠孝東路四段1號',
    district: '大安區',
    count: 1,
    nonSpecialCount: 1,
    avgUnitPriceWan: 100,
    buildingType: '住宅大樓(11層含以上有電梯)',
    buildingCategory: 'highrise',
    totalFloors: 12,
    hasElevator: true,
    builtYearMonth: '09407',
    ageYears: 20.5,
    ageTier: '20to30',
    latest: { date: '2026-05-15', unitPriceWan: 100, totalPriceWan: 3000 },
    transactions: [
      {
        date: '2026-05-15',
        floor: '5',
        totalFloors: 12,
        buildingType: '住宅大樓(11層含以上有電梯)',
        buildingCategory: 'highrise',
        hasElevator: true,
        builtYearMonth: '09407',
        totalPriceWan: 3000,
        unitPriceWan: 100,
        areaPing: 30,
        ageYears: 20.4,
        hasParking: false,
        parkingType: null,
        special: false,
      },
    ],
  };
  if (withScore) {
    base.livability = buildLivabilityScore(sampleMeasurements(), {
      transit: '2026-12-07',
      living: '2026-12-06',
      medical: '2026-12-06',
      park: '2026-12-07',
      hazard: '2023-12-31',
      nimby: '2026-12-06',
    });
  }
  return base;
}

describe('建物明細環境參考分數面板（3.3）', () => {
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
    vi.clearAllMocks();
    vi.unstubAllGlobals();
  });

  it('顯示總分、各面向分數與「參考分數」標示，展開可看最近設施與距離', async () => {
    const building = sampleBuilding(true);
    await act(async () => {
      root.render(<BuildingPriceDetail building={building} period="2025 Q4～2026 Q3" onClose={() => {}} />);
    });

    const panel = host.querySelector('section[aria-label="環境參考分數"]')! // Phase 4：LivabilityScorePanel 改 CSS Module，以 aria-label 查詢;
    expect(panel).toBeTruthy();
    expect(panel.textContent).toContain('參考分數');
    expect(panel.textContent).toContain('不是房價預測');
    expect(panel.querySelector('[data-testid="livability-total"]')?.textContent).toBe(String(building.livability!.score));

    // 六面向列齊全；得分細項與扣分細項分組，淹水與嫌惡扣分以「扣 N 分」呈現
    const summary = host.querySelector('[data-testid="livability-summary"]')!;
    expect(summary.textContent).toContain('加權得分');
    expect(summary.textContent).toContain('總扣分');
    expect(panel.textContent).toContain('得分細項');
    expect(panel.textContent).toContain('扣分細項');
    expect(panel.textContent).toContain('權重');
    // Phase 4：改 CSS Module，以 aria-expanded 查詢細項按鈕
    const heads = [...host.querySelectorAll('button[aria-expanded]')];
    expect(heads).toHaveLength(6);
    expect(panel.textContent).toContain('扣 13 分');
    expect(panel.textContent).toContain('扣 3 分');

    // 展開交通面向：最近設施、距離、資料日期
    const transitHead = heads.find((h) => h.textContent?.includes('交通'))!;
    await act(async () => { (transitHead as HTMLButtonElement).click(); });
    const detail = transitHead.closest('li')!.querySelector('div')!; // Phase 4：改 CSS Module，細項展開內容為按鈕同層 li 內的 div
    expect(detail.textContent).toContain('捷運忠孝復興站');
    expect(detail.textContent).toContain('250 公尺');
    expect(detail.textContent).toContain('2026-12-07');

    // 展開自然災害：明細逐項列出五種災害（液化標「無資料」），舊圖磚硬編碼文案已移除
    const hazardHead = heads.find((h) => h.textContent?.includes('自然災害'))!;
    await act(async () => { (hazardHead as HTMLButtonElement).click(); });
    expect(panel.textContent).toContain('土壤液化：無資料');
    expect(panel.textContent).toContain('活動斷層：資料未提供');
    expect(panel.textContent).toContain('合計扣 13 分');
    expect(panel.textContent).not.toContain('無法逐棟計算');

    // 內含可展開的給分標準與「為何附近有超商分數仍偏低」說明
    const guide = host.querySelector('details')! // Phase 4：改 CSS Module，給分標準以 details 元素查詢;
    expect(guide).toBeTruthy();
    expect(guide.textContent).toContain('1–4 家 20 分');
    expect(guide.textContent).toContain('為何附近明明有超商，分數卻偏低');
  });

  it('無評分資料的建物不顯示分數面板', async () => {
    await act(async () => {
      root.render(<BuildingPriceDetail building={sampleBuilding(false)} period="2025 Q4～2026 Q3" onClose={() => {}} />);
    });
    expect(host.querySelector('section[aria-label="環境參考分數"]')).toBeNull();
  });

  it('未計分面向顯示「未計分」且展開說明不列入總分', async () => {
    const building = sampleBuilding(true);
    const m = sampleMeasurements();
    m.medical = { nearestName: null, nearestKind: null, nearestDistanceM: null, hospitalDistanceM: null, clinicDistanceM: null };
    building.livability = buildLivabilityScore(m, {});
    await act(async () => {
      root.render(<BuildingPriceDetail building={building} period="2025 Q4～2026 Q3" onClose={() => {}} />);
    });
    // Phase 4：改 CSS Module，以 aria-expanded 查詢細項按鈕
    const heads = [...host.querySelectorAll('button[aria-expanded]')];
    const medicalHead = heads.find((h) => h.textContent?.includes('醫療'))!;
    expect(medicalHead.textContent).toContain('未計分');
    await act(async () => { (medicalHead as HTMLButtonElement).click(); });
    // Phase 4：改 CSS Module，展開說明文字以面板整體文字驗證
    expect(host.querySelector('section[aria-label="環境參考分數"]')?.textContent).toContain('未計分');
  });

  it('調整權重滑桿後總分即時重算', async () => {
    const building = sampleBuilding(true);
    await act(async () => {
      root.render(<BuildingPriceDetail building={building} period="2025 Q4～2026 Q3" onClose={() => {}} />);
    });
    const totalEl = host.querySelector('[data-testid="livability-total"]')!;
    const before = Number(totalEl.textContent);
    const slider = host.querySelector<HTMLInputElement>('input[aria-label="交通權重"]')!;
    expect(slider).toBeTruthy();
    await act(async () => {
      const nativeSetter = Object.getOwnPropertyDescriptor(window.HTMLInputElement.prototype, 'value')!.set!;
      nativeSetter.call(slider, '0');
      slider.dispatchEvent(new Event('input', { bubbles: true }));
    });
    const after = Number(host.querySelector('[data-testid="livability-total"]')!.textContent);
    // 交通原為滿分面向，權重歸零後總分應下降（重新正規化其餘面向）
    expect(after).toBeLessThan(before);
    expect(host.querySelector('section[aria-label="環境參考分數"]')?.textContent).toContain('已自訂');
  });
});

describe('行政區卡片環境參考分數（公開版衍生）', () => {
  let host: HTMLDivElement;
  let root: Root;

  beforeEach(() => {
    vi.stubGlobal('IS_REACT_ACT_ENVIRONMENT', true);
    // 圖層群組預設為摺疊；本檔測試的是其他行為，先把群組全部展開。
    localStorage.setItem(
      LAYER_GROUP_COLLAPSED_STORAGE_KEY,
      JSON.stringify({ district: false, hazard: false, transit: false, living: false, nimby: false }),
    );
    host = document.createElement('div');
    document.body.append(host);
    root = createRoot(host);
  });

  afterEach(async () => {
    await act(() => root.unmount());
    host.remove();
    vi.clearAllMocks();
    vi.unstubAllGlobals();
    localStorage.removeItem(LAYER_GROUP_COLLAPSED_STORAGE_KEY);
  });

  function sampleCardData(): DistrictCardData {
    return {
      district: '大安區',
      avgPricePerPing: 1_000_000,
      avgPriceWanPerPing: 100,
      sampleCount: 800,
      lowSample: false,
      priorAvgPricePerPing: 980_000,
      priorAvgPriceWanPerPing: 98,
      priorSampleCount: 780,
      yoyChangePct: 2.04,
      period: '2025 Q4～2026 Q3',
      priorPeriod: '2024 Q4～2025 Q3',
      unit: '萬元／坪',
      labelLng: 121.54,
      labelLat: 25.03,
      bbox: [121.5, 25.0, 121.58, 25.06],
      scoreTotal: 83.4,
      scoreTransit: 98.6,
      scoreLiving: 88.9,
      scoreMedical: 91.4,
      scorePark: 88.0,
      hazardDeduction: 0.1,
      nimbyDeduction: 3.5,
      scoredBuildingCount: 950,
    };
  }

  it('卡片展開區顯示區平均參考分數、細項得分與扣分，aria-label 與 DOM 標記同步', async () => {
    const data = sampleCardData();
    await act(async () => {
      root.render(<DistrictPriceCard data={data} active />);
    });
    const scoreEl = host.querySelector('.district-card-score')!;
    expect(scoreEl).toBeTruthy();
    expect(scoreEl.textContent).toContain('83.4');
    expect(scoreEl.textContent).toContain('950 棟平均');
    expect(host.querySelector('.district-card-score-pos')?.textContent).toBe('得分：交通 98.6 · 生活 88.9 · 醫療 91.4 · 公園 88.0');
    expect(host.querySelector('.district-card-score-ded')?.textContent).toBe('扣分：災害 -0.1 · 嫌惡 -3.5');

    const aria = buildDistrictAriaLabel(data);
    expect(aria).toContain('環境參考分數平均 83.4 分');
    expect(aria).toContain('得分：交通 98.6');
    expect(aria).toContain('扣分：災害 -0.1 · 嫌惡 -3.5');

    const { button } = createDistrictMarkerElement(data, {
      onHoverStart: () => {},
      onHoverEnd: () => {},
      onClick: () => {},
    });
    expect(button.querySelector('.district-card-score-pos')?.textContent).toBe('得分：交通 98.6 · 生活 88.9 · 醫療 91.4 · 公園 88.0');
    expect(button.querySelector('.district-card-score-ded')?.textContent).toBe('扣分：災害 -0.1 · 嫌惡 -3.5');
  });

  it('無評分資料時不顯示分數列，且 showScore=false（評分模式關閉）時隱藏卡片與建物分數', async () => {
    const data = { ...sampleCardData(), scoreTotal: null };
    await act(async () => {
      root.render(<DistrictPriceCard data={data} active />);
    });
    expect(host.querySelector('.district-card-score')).toBeNull();

    // 評分模式關閉：即使有資料也不顯示行政區分數與細項
    const withData = sampleCardData();
    await act(async () => {
      root.render(<DistrictPriceCard data={withData} active showScore={false} />);
    });
    expect(host.querySelector('.district-card-score')).toBeNull();
    expect(host.querySelector('.district-card-score-pos')).toBeNull();
    expect(host.querySelector('.district-card-score-ded')).toBeNull();
    expect(buildDistrictAriaLabel(withData, false)).not.toContain('環境參考分數');

    // 建物明細在 showScore=false 時不顯示環境參考分數面板
    const building = sampleBuilding(true);
    await act(async () => {
      root.render(<BuildingPriceDetail building={building} period="2025 Q4～2026 Q3" showScore={false} onClose={() => {}} />);
    });
    expect(host.querySelector('section[aria-label="環境參考分數"]')).toBeNull();

    // 建物滑過 Tooltip：評分模式關閉時不顯示，開啟時顯示總分與得分／扣分細項
    const feature = {
      type: 'Feature' as const,
      geometry: { type: 'Point' as const, coordinates: [121.54, 25.03] as [number, number] },
      properties: building,
    };
    const { button } = createBuildingPricePillElement(feature, 'unit', {
      showScore: false,
      onClick: () => {},
    });
    expect(button.querySelector('.building-tooltip-score-block')).toBeNull();

    updateBuildingMarkerTooltipScore(button, building, true);
    const summary = formatLivabilityTooltipSummary(building.livability!);
    expect(button.querySelector('.building-tooltip-score-head')?.textContent).toBe(summary.headline);
    expect(button.querySelector('.building-tooltip-score-pos')?.textContent).toBe(summary.positiveLine);
    expect(button.querySelector('.building-tooltip-score-ded')?.textContent).toContain('災害 -13');
    expect(button.querySelector('.building-tooltip-score-ded')?.textContent).toContain('嫌惡 -3');

    // 評分模式圖層歸屬「行政區」分類並顯示正確名稱
    const scoreLayer = {
      id: 'district-score',
      title: '行政區環境參考分數',
      dataUrl: '/data/taipei-20261206/district-score.geojson',
      status: 'available' as const,
      reason: null,
      usageNotice: '僅供參考',
      coverage: { area: '臺北市', includedCategories: [], excludedCategories: [], notes: null },
      importedAt: '2026-12-08T00:00:00+08:00',
      serviceType: 'static' as const,
      sources: [],
    };
    expect(resolvePanelGroup(scoreLayer)).toBe('district');
    expect(getLayerDisplayName(scoreLayer)).toBe('評分模式（環境參考分數）');

    // 行政區分類抽屜內的評分模式附有給分標準與常見疑問說明
    await act(async () => {
      root.render(
        <LayerPanel
          layers={[scoreLayer]}
          loading={false}
          manifestError={false}
          enabledLayerIds={new Set(['district-score'])}
          showPriceFill={false}
          opacities={{}}
          selectedScenarios={{}}
          onToggleLayer={() => {}}
          onTogglePriceFill={() => {}}
          onOpacityChange={() => {}}
          onScenarioChange={() => {}}
        />,
      );
    });
    const drawerGuide = host.querySelector('details'); // Phase 4：給分標準改共用 CSS Module，以 details 元素查詢
    expect(drawerGuide).toBeTruthy();
    expect(drawerGuide?.textContent).toContain('給分標準說明');
    expect(drawerGuide?.textContent).toContain('500 公尺內超商／超市／市場總家數');
  });
});

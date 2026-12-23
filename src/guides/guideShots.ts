/** 指南頁地圖截圖的尺寸與步驟文字；圖檔由 scripts/guide-screenshots.ts 產生。 */

export const GUIDE_SHOT_SIZES = {
  desktop: { cssWidth: 1200, cssHeight: 750, scale: 1 },
  mobile: { cssWidth: 390, cssHeight: 760, scale: 1.5 },
} as const;

/** 手機版地圖的斷點（與 AppShell.module.css 一致）。 */
export const GUIDE_SHOT_MOBILE_QUERY = '(max-width: 899px)';

export type GuideShotStep = {
  /** public/guide-shots/<shot>-desktop.webp 與 -mobile.webp。 */
  shot: string;
  title: string;
  /** 一句白話；手機操作不同時用 mobileText。 */
  text: string;
  mobileText?: string;
};

const OPEN_LAYERS: GuideShotStep = {
  shot: 'open-layers',
  title: '開圖層面板',
  text: '在地圖左上方點「全部圖層」。',
  mobileText: '點地圖左上的「工作區」，再點「全部圖層」。',
};

function layerSteps(shot: string, check: string, legend: string): GuideShotStep[] {
  return [
    OPEN_LAYERS,
    { shot: `${shot}-check`, title: '勾圖層', text: check },
    { shot: `${shot}-legend`, title: '看圖例', text: legend },
  ];
}

export const GUIDE_INDEX_STEPS: readonly GuideShotStep[] = layerSteps(
  'liquefaction',
  '展開分類，勾選想看的圖層（圖中示範土壤液化）。',
  '勾好後，圖層下方的圖例會說明每個顏色的意思。',
);

export const GUIDE_STEPS: Readonly<Record<string, readonly GuideShotStep[]>> = {
  'buying-checklist': layerSteps(
    'overview',
    '展開「自然現象」，勾土壤液化、淹水模擬和活動斷層。',
    '對照圖例看顏色；一次開太多看不清楚時，一層一層看。',
  ),
  'soil-liquefaction': layerSteps(
    'liquefaction',
    '展開「自然現象」，勾「初級土壤液化潛勢」。',
    '紅色是高潛勢、黃色中潛勢、綠色低潛勢。',
  ),
  'flood-potential': layerSteps(
    'flood',
    '展開「自然現象」，勾「降雨積水模擬圖」，再選降雨情境。',
    '依圖例對照地圖顏色，看模擬的積水深度。',
  ),
  'active-fault': layerSteps(
    'fault',
    '展開「自然現象」，勾活動斷層分布圖和地質敏感區。',
    '紅線是活動斷層，色塊是敏感區（圖為臺中市；臺北、新北沒有公告敏感區）。',
  ),
  'nimby-facilities': layerSteps(
    'nimby',
    '展開「嫌惡設施」，勾想看的設施類型。',
    '往下捲看圖例，對照地圖上的圖示是哪一種設施。',
  ),
  'school-district': layerSteps(
    'school',
    '展開「行政區」，勾「國小學區」（要看國中就改勾「國中學區」）。',
    '色塊是推算的學區範圍，點色塊看校名。',
  ),
  'earthquake-921': [
    {
      shot: 'age-open',
      title: '開篩選面板',
      text: '921 是篩選條件，不是圖層：點左上方的「篩選條件」。',
      mobileText: '921 是篩選條件，不是圖層：點左上的「工作區」，就在「篩選條件」分頁。',
    },
    { shot: 'age-check', title: '勾條件', text: '勾「921 後完工」。' },
    { shot: 'age-result', title: '看結果', text: '下方顯示符合的棟數，地圖只留下符合的建物。' },
  ],
};

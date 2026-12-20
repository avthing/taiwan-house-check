/**
 * 地圖內問號互動引導（2026-12-11 Barry 拍板）：
 * - 只在使用者點問號 icon 時開始，不自動跳出。
 * - 輕量 3 步：點建物看結論卡 → 開一個圖層 → 用條件找房。
 * - 每一步必須使用者實際操作才進下一步（action-gated），
 *   本模組只負責狀態推進，訊號由 TaipeiMap 傳入：
 *   選取建物 id、已啟用圖層集合、條件找房狀態。
 * - 完成或跳過後回到 idle，不自動再跳（要再看就再點問號）。
 */

export type GuideStepId = 'building' | 'layer' | 'finder';

export type GuideStep = {
  id: GuideStepId;
  title: string;
  hint: string;
};

export const GUIDE_STEPS: readonly GuideStep[] = [
  {
    id: 'building',
    title: '第 1 步：點一棟建物',
    hint: '把地圖放大到街道層級，點任意一棟建物圖示，右邊會出現結論卡，先看總分和加減分最大的項目。',
  },
  {
    id: 'layer',
    title: '第 2 步：開一個圖層',
    hint: '左邊「全部圖層」已經幫你打開了，隨便勾一個你關心的圖層，例如淹水潛勢或嫌惡設施，看它在地圖上長什麼樣子。',
  },
  {
    id: 'finder',
    title: '第 3 步：用篩選條件找房',
    hint: '左邊「篩選條件」設定預算和條件，地圖會立刻跟著篩；再按「推薦前 10 名」，系統會從你選的縣市逐棟資料裡挑出最符合的地點給你。',
  },
];

export type GuideSignals = {
  /** 目前選取建物 id（未選取為 null）。 */
  selectedBuildingId: string | null;
  /** 目前已啟用圖層 id 集合。 */
  enabledLayerIds: ReadonlySet<string>;
  /** 條件找房狀態（idle／loading／done／error）。 */
  finderStatus: string;
};

export type GuideState =
  | { phase: 'idle' }
  | {
      phase: 'active';
      stepIndex: number;
      /** 進入目前步驟當下的訊號快照，推進判斷以「相對快照的變化」為準。 */
      baseline: GuideSignals;
    }
  | { phase: 'done' };

export const GUIDE_IDLE: GuideState = { phase: 'idle' };

function snapshot(signals: GuideSignals): GuideSignals {
  return {
    selectedBuildingId: signals.selectedBuildingId,
    enabledLayerIds: new Set(signals.enabledLayerIds),
    finderStatus: signals.finderStatus,
  };
}

/** 點問號開始引導：從第 1 步開始，記錄當下訊號為基準。 */
export function startGuide(signals: GuideSignals): GuideState {
  return { phase: 'active', stepIndex: 0, baseline: snapshot(signals) };
}

/** 跳過／結束引導：回到 idle，之後不自動再跳。 */
export function endGuide(): GuideState {
  return GUIDE_IDLE;
}

/**
 * 目前步驟是否已被使用者的實際操作完成。
 * - building：選取了與基準不同的建物（基準為 null 時選到任何一棟都算）。
 * - layer：有圖層從未啟用變成啟用（相對基準新增）。
 * - finder：找房狀態從基準的非 loading 變成 loading／done（真的按下搜尋）。
 */
export function isStepSatisfied(state: GuideState, signals: GuideSignals): boolean {
  if (state.phase !== 'active') return false;
  const step = GUIDE_STEPS[state.stepIndex];
  const base = state.baseline;
  switch (step.id) {
    case 'building':
      return signals.selectedBuildingId !== null
        && signals.selectedBuildingId !== base.selectedBuildingId;
    case 'layer': {
      for (const id of signals.enabledLayerIds) {
        if (!base.enabledLayerIds.has(id)) return true;
      }
      return false;
    }
    case 'finder':
      return base.finderStatus !== 'loading'
        && (signals.finderStatus === 'loading' || signals.finderStatus === 'done')
        && signals.finderStatus !== base.finderStatus;
    default:
      return false;
  }
}

/**
 * 訊號變化時推進狀態：目前步驟完成才進下一步（並以當下訊號重設基準），
 * 最後一步完成進 done；未完成維持原狀態。
 */
export function advanceGuide(state: GuideState, signals: GuideSignals): GuideState {
  if (state.phase !== 'active') return state;
  if (!isStepSatisfied(state, signals)) return state;
  if (state.stepIndex >= GUIDE_STEPS.length - 1) return { phase: 'done' };
  return {
    phase: 'active',
    stepIndex: state.stepIndex + 1,
    baseline: snapshot(signals),
  };
}

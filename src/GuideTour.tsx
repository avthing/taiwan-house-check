import { useEffect, useRef } from 'react';
import { GUIDE_STEPS } from './guideTourLogic';
import type { GuideState, GuideStepId } from './guideTourLogic';
import styles from './GuideTour.module.css';

export type GuideTourProps = {
  state: GuideState;
  /** 跳過／結束（回到 idle）。 */
  onEnd: () => void;
  /** 進入某一步時通知外層（例如幫使用者把工作區切到對應分頁）。 */
  onStepEnter?: (stepId: GuideStepId) => void;
};

/**
 * 問號引導提示卡（2026-12-11）：只在使用者點問號後出現，
 * 每步等使用者實際操作完成才推進（推進邏輯在 guideTourLogic.ts，
 * 由 TaipeiMap 餵訊號）。卡片固定在畫面下方中央避開左右面板，手機版貼頂欄下方
 * 兩側但不全屏遮擋，地圖與面板仍可操作。
 */
export function GuideTour({ state, onEnd, onStepEnter }: GuideTourProps) {
  const enteredStepRef = useRef<string | null>(null);

  const activeStepId = state.phase === 'active' ? GUIDE_STEPS[state.stepIndex].id : null;

  useEffect(() => {
    if (activeStepId && enteredStepRef.current !== activeStepId) {
      enteredStepRef.current = activeStepId;
      onStepEnter?.(activeStepId);
    }
    if (state.phase === 'idle') enteredStepRef.current = null;
  }, [activeStepId, state.phase, onStepEnter]);

  if (state.phase === 'idle') return null;

  if (state.phase === 'done') {
    return (
      <div className={styles.card} role="status" aria-label="引導完成">
        <p className={styles.title}>引導完成</p>
        <p className={styles.hint}>
          三個基本操作都跑過了。之後想重看，點上方「更多」裡的「使用說明」就可以再來一次。
        </p>
        <div className={styles.actions}>
          <button type="button" className={styles.primaryBtn} onClick={onEnd}>
            知道了
          </button>
        </div>
      </div>
    );
  }

  const step = GUIDE_STEPS[state.stepIndex];
  return (
    <div className={styles.card} role="status" aria-label={`新手引導 ${step.title}`}>
      <div className={styles.progress} aria-hidden="true">
        {GUIDE_STEPS.map((s, i) => (
          <span
            key={s.id}
            className={`${styles.dot}${i === state.stepIndex ? ` ${styles.dotActive}` : ''}${i < state.stepIndex ? ` ${styles.dotDone}` : ''}`}
          />
        ))}
        <span className={styles.progressText}>
          {state.stepIndex + 1} / {GUIDE_STEPS.length}
        </span>
      </div>
      <p className={styles.title}>{step.title}</p>
      <p className={styles.hint}>{step.hint}</p>
      <div className={styles.actions}>
        <button type="button" className={styles.skipBtn} onClick={onEnd}>
          跳過引導
        </button>
      </div>
    </div>
  );
}

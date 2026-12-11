import { describe, expect, it } from 'vitest';
import { LIVING_STEPS, WEIGHT_SEGMENTS } from '../src/ScoringGuide';
import { DEFAULT_LIVABILITY_WEIGHTS, LIVING_COUNT_BANDS } from '../src/livabilityScore';

/**
 * ScoringGuide 圖表數字與公式常數一致性（2026-12-11 預覽驗證後補）：
 * 說明圖表是寫死數字呈現，改公式常數時本測試會先失敗，提醒同步 ScoringGuide。
 */
describe('ScoringGuide 數字與公式常數一致', () => {
  it('權重橫條：預設權重與實佔比例對齊 DEFAULT_LIVABILITY_WEIGHTS', () => {
    const presets = [
      DEFAULT_LIVABILITY_WEIGHTS.transit,
      DEFAULT_LIVABILITY_WEIGHTS.living,
      DEFAULT_LIVABILITY_WEIGHTS.medical,
      DEFAULT_LIVABILITY_WEIGHTS.park,
    ];
    const total = presets.reduce((sum, w) => sum + w, 0);
    expect(WEIGHT_SEGMENTS.map((seg) => seg.preset)).toEqual(presets);
    expect(WEIGHT_SEGMENTS.map((seg) => seg.share)).toEqual(
      presets.map((w) => (w / total) * 100),
    );
  });

  it('生活機能階梯：家數級距與分數對齊 LIVING_COUNT_BANDS（全國門檻）', () => {
    expect(LIVING_STEPS).toHaveLength(LIVING_COUNT_BANDS.length);
    LIVING_COUNT_BANDS.forEach((band, index) => {
      const step = LIVING_STEPS[index];
      expect(step.points).toBe(band.points);
      const prevMax = index === 0 ? -1 : LIVING_COUNT_BANDS[index - 1].maxCount;
      const expectedLabel =
        band.maxCount === 0
          ? '0 家'
          : Number.isFinite(band.maxCount)
            ? `${prevMax + 1}–${band.maxCount} 家`
            : `≥${prevMax + 1} 家`;
      expect(step.label).toBe(expectedLabel);
    });
  });
});

import { useLayoutEffect, useRef } from 'react';
import type { ComponentPropsWithoutRef } from 'react';
import { COUNT_UP_DURATION_MS, countUpValue } from './countUp';
import { useReducedMotionPreference } from './reducedMotion';

type ScoreNumberProps = ComponentPropsWithoutRef<'strong'> & {
  value: number;
  selection: string | object;
};

export function ScoreNumber({ value, selection, ...props }: ScoreNumberProps) {
  const displayRef = useRef<HTMLSpanElement>(null);
  const reduced = useReducedMotionPreference();

  useLayoutEffect(() => {
    const display = displayRef.current;
    if (!display || reduced || value === 0) return;

    let start: number | undefined;
    let frame: number;
    function tick(now: number) {
      start ??= now;
      const elapsed = now - start;
      if (elapsed >= COUNT_UP_DURATION_MS) {
        display?.removeAttribute('data-score-counting');
        return;
      }
      display?.setAttribute('data-score-counting', String(countUpValue(value, elapsed)));
      frame = requestAnimationFrame(tick);
    }
    display.setAttribute('data-score-counting', '0');
    frame = requestAnimationFrame(tick);
    return () => {
      cancelAnimationFrame(frame);
      display.removeAttribute('data-score-counting');
    };
  }, [reduced, selection, value]);

  return (
    <strong {...props}>
      <span data-score-final="">{value}</span>
      <span ref={displayRef} aria-hidden="true" />
    </strong>
  );
}

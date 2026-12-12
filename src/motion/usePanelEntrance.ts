import { useLayoutEffect, useRef } from 'react';
import { useReducedMotionPreference } from './reducedMotion';

export function usePanelEntrance(selection: string | undefined) {
  const contentRef = useRef<HTMLElement>(null);
  const reduced = useReducedMotionPreference();

  useLayoutEffect(() => {
    const content = contentRef.current;
    if (selection === undefined || reduced || !content?.animate) return;
    const style = getComputedStyle(content);
    const animation = content.animate(
      [{ opacity: 0, transform: 'translateX(12px)' }, { opacity: 1, transform: 'translateX(0)' }],
      {
        duration: Number.parseFloat(style.getPropertyValue('--duration-panel')) || 220,
        easing: style.getPropertyValue('--ease-out').trim() || 'cubic-bezier(.2,.8,.2,1)',
      },
    );
    return () => animation.cancel();
  }, [selection, reduced]);

  return contentRef;
}

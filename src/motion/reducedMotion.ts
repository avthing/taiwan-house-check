import { useSyncExternalStore } from 'react';

const query = '(prefers-reduced-motion: reduce)';

export function prefersReducedMotion(): boolean {
  return typeof window === 'undefined' || !window.matchMedia || window.matchMedia(query).matches;
}

function subscribe(onChange: () => void): () => void {
  const media = typeof window !== 'undefined' ? window.matchMedia?.(query) : undefined;
  media?.addEventListener?.('change', onChange);
  return () => media?.removeEventListener?.('change', onChange);
}

export function useReducedMotionPreference(): boolean {
  return useSyncExternalStore(subscribe, prefersReducedMotion, () => true);
}

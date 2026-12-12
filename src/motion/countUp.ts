export const COUNT_UP_DURATION_MS = 450;

export function countUpValue(target: number, elapsedMs: number): number {
  if (elapsedMs <= 0) return 0;
  if (elapsedMs >= COUNT_UP_DURATION_MS) return target;
  const remaining = 1 - elapsedMs / COUNT_UP_DURATION_MS;
  const value = Math.round(target * (1 - remaining ** 3));
  return target >= 0 ? Math.min(value, target) : Math.max(value, target);
}

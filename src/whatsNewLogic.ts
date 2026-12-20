import type { WhatsNewEntry } from './whatsNew';

/** 更新彈窗上線前的最後一版：已使用過本站、但沒有「上次看過的版本」的老訪客，以它為起點。 */
export const PRE_POPUP_VERSION = '0.8.2';

const versionPattern = /^(0|[1-9]\d*)\.(0|[1-9]\d*)\.(0|[1-9]\d*)$/;

export function compareVersions(a: string, b: string): number {
  if (!versionPattern.test(a) || !versionPattern.test(b)) return NaN;
  const left = a.split('.').map(BigInt);
  const right = b.split('.').map(BigInt);
  for (let i = 0; i < left.length; i++) {
    if (left[i] !== right[i]) return left[i] > right[i] ? 1 : -1;
  }
  return 0;
}

export function pickUnseen(entries: readonly WhatsNewEntry[], lastSeen: string | null, max = 3) {
  if (lastSeen === null || max <= 0) return [];
  return entries
    .filter((entry) => compareVersions(entry.version, lastSeen) > 0)
    .sort((a, b) => compareVersions(b.version, a.version))
    .slice(0, max);
}

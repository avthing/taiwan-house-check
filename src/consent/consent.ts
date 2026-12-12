import { useSyncExternalStore } from 'react';

export const CONSENT_KEY = 'taiwan-house-check.consent.v1';
export const VISITOR_KEY = 'taiwan-house-check.vid';

export type ConsentChoice = 'granted' | 'denied';
type StoredConsent = { choice: ConsentChoice; at: string };
type PrivacySignals = { globalPrivacyControl?: boolean; doNotTrack?: string | null };

export function hasPrivacySignal(signals?: PrivacySignals): boolean {
  return signals?.globalPrivacyControl === true || signals?.doNotTrack === '1';
}

export function resolveConsent(raw: string | null, signals?: PrivacySignals): ConsentChoice | null {
  try {
    const value = JSON.parse(raw ?? 'null') as Partial<StoredConsent> | null;
    if ((value?.choice === 'granted' || value?.choice === 'denied') &&
        typeof value.at === 'string' && Number.isFinite(Date.parse(value.at))) {
      return value.choice;
    }
  } catch {
    // 格式錯誤時依瀏覽器偏好判斷。
  }
  return hasPrivacySignal(signals) ? 'denied' : null;
}

function privacySignals(): PrivacySignals | undefined {
  return typeof navigator === 'undefined' ? undefined : navigator;
}

export function getBrowserStorage(): Storage | undefined {
  try {
    return typeof window === 'undefined' ? undefined : window.localStorage;
  } catch {
    return undefined;
  }
}

const listeners = new Set<() => void>();
let temporaryChoice: ConsentChoice | undefined;

export function getConsent(): ConsentChoice | null {
  if (temporaryChoice) return temporaryChoice;
  try {
    return resolveConsent(getBrowserStorage()?.getItem(CONSENT_KEY) ?? null, privacySignals());
  } catch {
    return resolveConsent(null, privacySignals());
  }
}

function clearVisitorUnlessGranted(): void {
  if (getConsent() === 'granted') return;
  try {
    getBrowserStorage()?.removeItem(VISITOR_KEY);
  } catch {
    // 瀏覽器可能關閉網站儲存。
  }
}

export function setConsent(choice: ConsentChoice): void {
  temporaryChoice = choice;
  try {
    const storage = getBrowserStorage();
    if (storage) {
      const value: StoredConsent = { choice, at: new Date().toISOString() };
      storage.setItem(CONSENT_KEY, JSON.stringify(value));
      temporaryChoice = undefined;
    }
  } catch {
    // 儲存失敗時選擇仍會在目前頁面生效。
  }
  clearVisitorUnlessGranted();
  listeners.forEach((listener) => listener());
}

export function subscribeConsent(listener: () => void): () => void {
  listeners.add(listener);
  return () => { listeners.delete(listener); };
}

if (typeof window !== 'undefined') {
  clearVisitorUnlessGranted();
  window.addEventListener('storage', (event) => {
    if (event.storageArea !== getBrowserStorage()) return;
    if (event.key === CONSENT_KEY || event.key === null) {
      temporaryChoice = undefined;
      clearVisitorUnlessGranted();
      listeners.forEach((listener) => listener());
    } else if (event.key === VISITOR_KEY && event.newValue !== null) {
      clearVisitorUnlessGranted();
    }
  });
}

export function useConsent(): ConsentChoice | null {
  return useSyncExternalStore(subscribeConsent, getConsent, () => null);
}

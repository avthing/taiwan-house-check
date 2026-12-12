import { getBrowserStorage, getConsent, VISITOR_KEY } from '../consent/consent';
import { VISITOR_ID_PATTERN } from './events';
import type { AnalyticsEvents } from './events';

export const VISITOR_MAX_AGE_MS = 90 * 24 * 60 * 60 * 1000;
const BEACON_PAGES = new Set(['/', '/map', '/map/', '/index.html', '/intro', '/intro/', '/intro.html',
  '/sources', '/sources/', '/sources.html', '/privacy', '/privacy/', '/privacy.html']);

export function getVisitorId(now = Date.now()): string | undefined {
  if (getConsent() !== 'granted') return undefined;
  const storage = getBrowserStorage();
  if (!storage) return undefined;

  try {
    const raw = storage.getItem(VISITOR_KEY);
    let visitor: { id?: unknown; at?: unknown } | null = null;
    try {
      visitor = JSON.parse(raw ?? 'null');
    } catch {
      // 舊資料格式不合法時重新建立。
    }
    if (typeof visitor?.id === 'string' && VISITOR_ID_PATTERN.test(visitor.id) && typeof visitor.at === 'number' &&
        visitor.at <= now && now - visitor.at < VISITOR_MAX_AGE_MS) {
      return visitor.id;
    }
    const id = crypto.randomUUID();
    storage.setItem(VISITOR_KEY, JSON.stringify({ id, at: now }));
    return id;
  } catch {
    return undefined;
  }
}

export function track<Name extends keyof AnalyticsEvents>(name: Name, props: AnalyticsEvents[Name]): void {
  const id = getVisitorId();
  if (!id || getConsent() !== 'granted') return;
  const body = JSON.stringify({ id, name, props });

  // Beacon 固定附帶 Cookie 與一般 referrer，只在停用 Cookie、網址不含地圖參數時使用。
  if (navigator.cookieEnabled === false && !location.search && BEACON_PAGES.has(location.pathname)) {
    try {
      if (navigator.sendBeacon?.('/api/e', new Blob([body], { type: 'application/json' }))) return;
    } catch {
      // 由 keepalive 請求接手。
    }
  }

  void fetch('/api/e', {
    method: 'POST',
    headers: { 'Content-Type': 'application/json' },
    body,
    credentials: 'omit',
    referrerPolicy: 'origin',
    keepalive: true,
  }).catch(() => {});
}

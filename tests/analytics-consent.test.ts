/** @vitest-environment jsdom */
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { CONSENT_KEY, getConsent, resolveConsent, setConsent, VISITOR_KEY } from '../src/consent/consent';
import { getVisitorId, track, VISITOR_MAX_AGE_MS } from '../src/analytics/track';

const day = 24 * 60 * 60 * 1000;
const now = Date.UTC(2026, 11, 12);
const sendBeacon = vi.fn(() => true);
const fetchEvent = vi.fn(async () => new Response(null, { status: 204 }));
const savedConsent = (choice: string) => JSON.stringify({ choice, at: new Date(now).toISOString() });

beforeEach(() => {
  window.localStorage.clear();
  sendBeacon.mockClear();
  fetchEvent.mockClear();
  vi.stubGlobal('fetch', fetchEvent);
  vi.stubGlobal('navigator', { sendBeacon, cookieEnabled: false });
});

afterEach(() => {
  vi.unstubAllGlobals();
});

describe('匿名統計同意狀態', () => {
  it('比較事件在未同意時不傳，授權後也只送來源及縣市', () => {
    const trackComparison = () => {
      track('compare_add', { city: 'taipei', source: 'building' });
      track('compare_open', { city: 'taipei' });
      track('compare_share', { city: 'taipei' });
    };
    trackComparison();
    setConsent('denied');
    trackComparison();
    expect(fetchEvent).not.toHaveBeenCalled();
    expect(sendBeacon).not.toHaveBeenCalled();
    setConsent('granted');
    history.replaceState(null, '', '/map?cmpA=121.5450,25.0420&cmpB=121.5500,25.0420');
    try {
      trackComparison();
      expect(fetchEvent).toHaveBeenCalledTimes(3);
      expect(sendBeacon).not.toHaveBeenCalled();
      expect(fetchEvent.mock.calls.map((call) => JSON.parse((call as unknown as [string, RequestInit])[1].body as string).props))
        .toEqual([{ city: 'taipei', source: 'building' }, { city: 'taipei' }, { city: 'taipei' }]);
      expect(fetchEvent).toHaveBeenCalledWith('/api/e', expect.objectContaining({ referrerPolicy: 'origin' }));
    } finally {
      history.replaceState(null, '', '/');
    }
  });

  it('支援未選、同意、拒絕和瀏覽器隱私偏好', () => {
    expect(getConsent()).toBeNull();
    expect(localStorage.getItem(CONSENT_KEY)).toBeNull();
    expect(resolveConsent(null, { globalPrivacyControl: true })).toBe('denied');
    expect(resolveConsent(null, { doNotTrack: '1' })).toBe('denied');
    expect(resolveConsent(null, { doNotTrack: '0' })).toBeNull();
    expect(resolveConsent('{"choice":"granted"}', { doNotTrack: '1' })).toBe('denied');
    expect(resolveConsent(savedConsent('granted'), { globalPrivacyControl: true })).toBe('granted');
    expect(resolveConsent(savedConsent('denied'), {})).toBe('denied');
    setConsent('granted');
    expect(getConsent()).toBe('granted');
    const record = JSON.parse(localStorage.getItem(CONSENT_KEY)!);
    expect(record.choice).toBe('granted');
    expect(new Date(record.at).toISOString()).toBe(record.at);
    setConsent('denied');
    expect(getConsent()).toBe('denied');
  });

  it('未選與拒絕時兩種傳輸皆不執行，撤回後清除 ID', () => {
    track('page_view', { page: 'map' });
    expect(localStorage.getItem(VISITOR_KEY)).toBeNull();
    setConsent('granted');
    expect(getVisitorId(now)).toBeDefined();
    setConsent('denied');
    track('mode_change', { mode: 'novice' });
    expect(localStorage.getItem(VISITOR_KEY)).toBeNull();
    expect(sendBeacon).not.toHaveBeenCalled();
    expect(fetchEvent).not.toHaveBeenCalled();
  });

  it('跨分頁變更時撤回並清除 ID', () => {
    setConsent('granted');
    getVisitorId(now);
    localStorage.setItem(CONSENT_KEY, savedConsent('denied'));
    window.dispatchEvent(new StorageEvent('storage', { key: CONSENT_KEY, storageArea: localStorage }));
    expect(getConsent()).toBe('denied');
    expect(localStorage.getItem(VISITOR_KEY)).toBeNull();
  });

  it('ID 在 89 天時保留，在第 90 天起換新；91 天前的舊 ID 也換新', () => {
    setConsent('granted');
    const original = getVisitorId(now - 89 * day);
    expect(getVisitorId(now)).toBe(original);
    expect(getVisitorId(now + day)).not.toBe(original);
    localStorage.setItem(VISITOR_KEY, JSON.stringify({ id: original, at: now - 91 * day }));
    expect(getVisitorId(now)).not.toBe(original);
    expect(VISITOR_MAX_AGE_MS).toBe(90 * day);
    expect(JSON.parse(localStorage.getItem(VISITOR_KEY)!).at).toBe(now);
  });

  it('停用 Cookie 且沒有網址參數時使用 JSON Beacon；排程失敗改用 keepalive', () => {
    setConsent('granted');
    track('page_view', { page: 'map' });
    expect(sendBeacon).toHaveBeenCalledWith('/api/e', expect.objectContaining({ type: 'application/json' }));
    expect(fetchEvent).not.toHaveBeenCalled();
    sendBeacon.mockReturnValueOnce(false);
    track('building_open', { city: 'taipei', district: '中山區', category: 'highrise' });
    expect(fetchEvent).toHaveBeenCalledWith('/api/e', expect.objectContaining({
      keepalive: true, credentials: 'omit', referrerPolicy: 'origin',
    }));
  });

  it('可使用 Cookie 或網址有地圖參數時，只用不帶憑證的 keepalive', () => {
    setConsent('granted');
    vi.stubGlobal('navigator', { sendBeacon, cookieEnabled: true });
    track('location_score_open', { city: 'tainan' });
    vi.stubGlobal('navigator', { sendBeacon, cookieEnabled: false });
    history.replaceState(null, '', '/map?c=1,2,3');
    try {
      track('city_change', { city: 'tainan' });
    } finally {
      history.replaceState(null, '', '/');
    }
    expect(sendBeacon).not.toHaveBeenCalled();
    expect(fetchEvent).toHaveBeenCalledTimes(2);
    expect(fetchEvent).toHaveBeenCalledWith('/api/e', expect.objectContaining({
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({
        id: JSON.parse(localStorage.getItem(VISITOR_KEY)!).id,
        name: 'location_score_open',
        props: { city: 'tainan' },
      }),
      credentials: 'omit',
    }));
  });
});

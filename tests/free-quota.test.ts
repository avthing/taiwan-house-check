import { describe, expect, it, vi } from 'vitest';
import { createWorker } from '../worker';
import { evaluateFreeQuota } from '../worker/free-quota';
import type { FreeQuotaEvidence } from '../worker/free-quota';
import { freeQuotaFixture } from './fixtures/free-quota';

describe('免費配額判斷', () => {
  const now = Date.parse('2026-12-06T12:00:00Z');

  it('證據完整且各上界在安全預算內才開啟發布與圖資', () => {
    expect(evaluateFreeQuota({
      ...freeQuotaFixture(now),
      otherStoragePeakBytes: 7_500_000_000,
      otherClassA: 898_000,
      otherClassB: 5_796_000,
      otherBuckets: 89_999,
    }, now)).toEqual({ canPublish: true, canServeData: true, reason: null });
  });

  it.each<[string, Partial<FreeQuotaEvidence>, string]>([
    ['需要付款方式', { paymentMethodRequired: true }, 'paid'],
    ['不是 Workers Free', { workersFree: false }, 'paid'],
    ['零支出未證實', { zeroCostVerified: false }, 'unverified'],
    ['R2 非私有 Standard', { privateStandardBucket: false }, 'unverified'],
    ['帳戶上界未證實', { accountCapsEnforced: false }, 'unverified'],
    ['工作流上界未證實', { workflowCapsEnforced: false }, 'unverified'],
    ['已過期', { validUntil: new Date(now).toISOString() }, 'expired'],
    ['查核日期尚未到', { verifiedAt: new Date(now + 1).toISOString() }, 'expired'],
    ['有效期間過長', { validUntil: '2027-02-06T12:00:00Z' }, 'expired'],
    ['儲存空間超過安全額度', { otherStoragePeakBytes: 7_500_000_001 }, 'over-budget'],
    ['寫入含工作流超過安全額度', { otherClassA: 898_001 }, 'over-budget'],
    ['讀取含公開與工作流超過安全額度', { otherClassB: 5_796_001 }, 'over-budget'],
    ['bucket 數量超過安全額度', { otherBuckets: 90_000 }, 'over-budget'],
    ['用量為負數', { otherClassB: -1 }, 'unverified'],
  ])('%s 時兩者均停用', (_name, overrides, reason) => {
    expect(evaluateFreeQuota({ ...freeQuotaFixture(now), ...overrides }, now)).toEqual({
      canPublish: false, canServeData: false, reason,
    });
  });

  it('缺資料與無效數值均停用', () => {
    for (const evidence of [null, {}, { ...freeQuotaFixture(now), otherClassA: NaN }]) {
      expect(evaluateFreeQuota(evidence, now)).toEqual({ canPublish: false, canServeData: false, reason: 'unverified' });
    }
  });
});

describe('未取得免費資格時的 HTTP 行為', () => {
  const id = 'taipei-001';
  const app = createWorker({ releaseId: id });

  it.each([
    ['缺證據', undefined],
    ['證據 JSON 損毀', '{'],
    ['需要付款方式', JSON.stringify({ ...freeQuotaFixture(), paymentMethodRequired: true })],
    ['配額上界未證實', JSON.stringify({ ...freeQuotaFixture(), accountCapsEnforced: false })],
    ['超過帳戶預算', JSON.stringify({ ...freeQuotaFixture(), otherClassA: 1_000_000 })],
  ])('%s 時健康端點正常、清單與目前版本圖資停用', async (_name, evidence) => {
    const get = vi.fn();
    const env = { RELEASES: { get }, FREE_QUOTA_EVIDENCE: evidence };
    expect((await app.request('/api/health', {}, env)).status).toBe(200);
    expect((await app.request('/api/layers', {}, env)).status).toBe(503);
    expect((await app.request(`/api/releases/${id}/manifest.json`, {}, env)).status).toBe(503);
    expect((await app.request(`/api/releases/${id}/taipei.pmtiles`, { headers: { Range: 'bytes=0-3' } }, env)).status).toBe(503);
    expect(get).not.toHaveBeenCalled();
  });
});

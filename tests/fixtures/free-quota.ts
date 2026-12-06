import type { FreeQuotaEvidence } from '../../worker/free-quota';

export function freeQuotaFixture(now = Date.now()): FreeQuotaEvidence {
  return {
    verifiedAt: new Date(now - 60_000).toISOString(),
    validUntil: new Date(now + 60 * 60_000).toISOString(),
    workersFree: true,
    privateStandardBucket: true,
    zeroCostVerified: true,
    paymentMethodRequired: false,
    accountCapsEnforced: true,
    workflowCapsEnforced: true,
    otherStoragePeakBytes: 0,
    otherClassA: 0,
    otherClassB: 0,
    otherBuckets: 0,
  };
}

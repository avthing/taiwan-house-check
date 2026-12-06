import { z } from 'zod';

export const freeQuotaBudget = {
  // 帳期以最多涵蓋 32 個 UTC 日期估算，每日最多 100,000 次公開 Worker 請求。
  publicClassB: 32 * 100_000,
  workflowClassA: 2_000,
  workflowClassB: 4_000,
  bytesPerRelease: 500_000_000,
  simultaneousReleases: 3,
  maxAccountStorageBytes: 9_000_000_000,
  maxAccountClassA: 900_000,
  maxAccountClassB: 9_000_000,
  maxAccountBuckets: 90_000,
} as const;

const count = z.int().nonnegative();
const evidenceSchema = z.strictObject({
  verifiedAt: z.iso.datetime(),
  validUntil: z.iso.datetime(),
  workersFree: z.boolean(),
  privateStandardBucket: z.boolean(),
  zeroCostVerified: z.boolean(),
  paymentMethodRequired: z.boolean(),
  accountCapsEnforced: z.boolean(),
  workflowCapsEnforced: z.boolean(),
  otherStoragePeakBytes: count,
  otherClassA: count,
  otherClassB: count,
  otherBuckets: count,
});

export type FreeQuotaEvidence = z.infer<typeof evidenceSchema>;

type DisabledReason = 'unverified' | 'expired' | 'paid' | 'over-budget';

function disabled(reason: DisabledReason) {
  return { canPublish: false, canServeData: false, reason } as const;
}

export function evaluateFreeQuota(input: unknown, now = Date.now()) {
  const parsed = evidenceSchema.safeParse(input);
  if (!parsed.success || !Number.isFinite(now)) return disabled('unverified');

  const evidence = parsed.data;
  const start = Date.parse(evidence.verifiedAt);
  const end = Date.parse(evidence.validUntil);
  const maxEvidenceAge = 31 * 24 * 60 * 60 * 1_000;
  if (start > now || end <= now || end - start > maxEvidenceAge) return disabled('expired');
  if (!evidence.workersFree || evidence.paymentMethodRequired) return disabled('paid');
  if (!evidence.zeroCostVerified || !evidence.privateStandardBucket || !evidence.accountCapsEnforced || !evidence.workflowCapsEnforced) {
    return disabled('unverified');
  }

  const budget = freeQuotaBudget;
  if (
    evidence.otherStoragePeakBytes + budget.bytesPerRelease * budget.simultaneousReleases > budget.maxAccountStorageBytes ||
    evidence.otherClassA + budget.workflowClassA > budget.maxAccountClassA ||
    evidence.otherClassB + budget.workflowClassB + budget.publicClassB > budget.maxAccountClassB ||
    evidence.otherBuckets + 1 > budget.maxAccountBuckets
  ) {
    return disabled('over-budget');
  }
  return { canPublish: true, canServeData: true, reason: null } as const;
}

export function readFreeQuotaEvidence(value: string | undefined): unknown {
  if (!value) return null;
  try {
    return JSON.parse(value) as unknown;
  } catch {
    return null;
  }
}

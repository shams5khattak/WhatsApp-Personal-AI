import assert from 'node:assert/strict';
import test from 'node:test';
import type { Firestore } from 'firebase-admin/firestore';
import { claimAutomationOccurrence, settleAutomationOccurrence } from './automationLeasePersistence.ts';

function fakeFirestore(initial: Record<string, Record<string, unknown>> = {}) {
  const records = new Map(Object.entries(initial));
  let transactionTail: Promise<void> = Promise.resolve();
  const firestore = {
    collection: (_name: string) => ({ doc: (id: string) => ({ id }) }),
    runTransaction: async <T>(callback: (transaction: {
      get: (ref: { id: string }) => Promise<{ id: string; exists: boolean; data: () => Record<string, unknown> | undefined }>;
      set: (ref: { id: string }, value: Record<string, unknown>, options?: { merge?: boolean }) => void;
    }) => Promise<T>) => {
      const previous = transactionTail;
      let release!: () => void;
      transactionTail = new Promise<void>((resolve) => { release = resolve; });
      await previous;
      try {
      const writes: Array<{ id: string; value: Record<string, unknown>; merge: boolean }> = [];
      const result = await callback({
        get: async (ref) => {
          const data = records.get(ref.id);
          return { id: ref.id, exists: data !== undefined, data: () => data };
        },
        set: (ref, value, options) => writes.push({ id: ref.id, value, merge: options?.merge === true }),
      });
      for (const write of writes) {
        const previous = records.get(write.id) ?? {};
        records.set(write.id, write.merge ? { ...previous, ...write.value } : write.value);
      }
      return result;
      } finally {
        release();
      }
    },
  };
  return { firestore: firestore as unknown as Firestore, records };
}

test('claims a scheduled occurrence once and rejects a second live claim', async () => {
  const fake = fakeFirestore();
  const args = { uid: 'owner_a', ruleId: 'rule_a', occurrenceKey: 'occ_1', nowMs: 1_000_000, firestore: fake.firestore };
  const first = await claimAutomationOccurrence({ ...args, workerId: 'worker_1' });
  const second = await claimAutomationOccurrence({ ...args, workerId: 'worker_2', nowMs: 1_001_000 });
  assert.equal(first.claimed, true);
  assert.equal(first.attemptNumber, 1);
  assert.equal(second.reason, 'already_claimed');
});

test('expired lease can be reclaimed and stale worker cannot settle it', async () => {
  const fake = fakeFirestore();
  const args = { uid: 'owner_a', ruleId: 'rule_a', occurrenceKey: 'occ_1', leaseMs: 5_000, firestore: fake.firestore };
  const first = await claimAutomationOccurrence({ ...args, workerId: 'worker_1', nowMs: 1_000_000 });
  const second = await claimAutomationOccurrence({ ...args, workerId: 'worker_2', nowMs: 1_006_000 });
  assert.equal(second.attemptNumber, 2);
  assert.equal(await settleAutomationOccurrence({ uid: 'owner_a', leaseId: first.leaseId, workerToken: first.workerToken!, settlement: { state: 'completed' }, nowMs: 1_007_000, firestore: fake.firestore }), false);
  assert.equal(await settleAutomationOccurrence({ uid: 'owner_a', leaseId: second.leaseId, workerToken: second.workerToken!, settlement: { state: 'completed' }, nowMs: 1_007_000, firestore: fake.firestore }), true);
});

test('retryable lease waits until persisted retry time', async () => {
  const fake = fakeFirestore();
  const args = { uid: 'owner_a', ruleId: 'rule_a', occurrenceKey: 'occ_2', firestore: fake.firestore };
  const claim = await claimAutomationOccurrence({ ...args, workerId: 'worker_1', nowMs: 2_000_000 });
  assert.equal(await settleAutomationOccurrence({ uid: 'owner_a', leaseId: claim.leaseId, workerToken: claim.workerToken!, settlement: { state: 'retryable', errorMessage: 'temporary', nextAttemptAtMs: 2_100_000 }, nowMs: 2_001_000, firestore: fake.firestore }), true);
  const early = await claimAutomationOccurrence({ ...args, workerId: 'worker_2', nowMs: 2_050_000 });
  const due = await claimAutomationOccurrence({ ...args, workerId: 'worker_2', nowMs: 2_101_000 });
  assert.equal(early.reason, 'not_due');
  assert.equal(due.attemptNumber, 2);
});

test('terminal occurrence cannot be claimed again', async () => {
  const fake = fakeFirestore();
  const args = { uid: 'owner_a', ruleId: 'rule_a', occurrenceKey: 'occ_3', firestore: fake.firestore };
  const claim = await claimAutomationOccurrence({ ...args, workerId: 'worker_1', nowMs: 3_000_000 });
  await settleAutomationOccurrence({ uid: 'owner_a', leaseId: claim.leaseId, workerToken: claim.workerToken!, settlement: { state: 'failed' }, nowMs: 3_001_000, firestore: fake.firestore });
  const again = await claimAutomationOccurrence({ ...args, workerId: 'worker_2', nowMs: 4_000_000 });
  assert.equal(again.reason, 'terminal');
});

test('rejects a lease record owned by another account', async () => {
  const fake = fakeFirestore();
  const claim = await claimAutomationOccurrence({ uid: 'owner_a', ruleId: 'rule_a', occurrenceKey: 'occ_4', workerId: 'worker_1', firestore: fake.firestore });
  const foreign = fake.records.get(claim.leaseId)!;
  fake.records.set(claim.leaseId, { ...foreign, ownerId: 'owner_b' });
  await assert.rejects(claimAutomationOccurrence({ uid: 'owner_a', ruleId: 'rule_a', occurrenceKey: 'occ_4', workerId: 'worker_2', firestore: fake.firestore }), /AUTOMATION_LEASE_OWNER_MISMATCH/);
});


test('settlement rejects a stale or mismatched worker token', async () => {
  const fake = fakeFirestore();
  const claim = await claimAutomationOccurrence({
    uid: 'owner_a', ruleId: 'rule_token', occurrenceKey: 'occ_token',
    workerId: 'worker_1', nowMs: 5_000_000, firestore: fake.firestore,
  });
  assert.equal(await settleAutomationOccurrence({
    uid: 'owner_a', leaseId: claim.leaseId, workerToken: 'not-the-token',
    settlement: { state: 'completed' }, nowMs: 5_001_000, firestore: fake.firestore,
  }), false);
  assert.equal(await settleAutomationOccurrence({
    uid: 'owner_a', leaseId: claim.leaseId, workerToken: claim.workerToken!,
    settlement: { state: 'completed' }, nowMs: 5_001_000, firestore: fake.firestore,
  }), true);
});

test('settlement rejects a lease after its expiry', async () => {
  const fake = fakeFirestore();
  const claim = await claimAutomationOccurrence({
    uid: 'owner_a', ruleId: 'rule_expired', occurrenceKey: 'occ_expired',
    workerId: 'worker_1', leaseMs: 5_000, nowMs: 6_000_000, firestore: fake.firestore,
  });
  assert.equal(await settleAutomationOccurrence({
    uid: 'owner_a', leaseId: claim.leaseId, workerToken: claim.workerToken!,
    settlement: { state: 'completed' }, nowMs: 6_006_000, firestore: fake.firestore,
  }), false);
});

test('claim refuses further work after the configured attempt limit', async () => {
  const fake = fakeFirestore();
  const args = {
    uid: 'owner_a', ruleId: 'rule_limit', occurrenceKey: 'occ_limit',
    leaseMs: 5_000, maxAttempts: 1, firestore: fake.firestore,
  };
  const first = await claimAutomationOccurrence({ ...args, workerId: 'worker_1', nowMs: 7_000_000 });
  const second = await claimAutomationOccurrence({ ...args, workerId: 'worker_2', nowMs: 7_006_000 });
  assert.equal(first.claimed, true);
  assert.equal(second.reason, 'attempts_exhausted');
  assert.equal(second.attemptNumber, 1);
});

test('settlement cannot be performed by a different owner', async () => {
  const fake = fakeFirestore();
  const claim = await claimAutomationOccurrence({
    uid: 'owner_a', ruleId: 'rule_owner', occurrenceKey: 'occ_owner',
    workerId: 'worker_1', nowMs: 8_000_000, firestore: fake.firestore,
  });
  await assert.rejects(settleAutomationOccurrence({
    uid: 'owner_b', leaseId: claim.leaseId, workerToken: claim.workerToken!,
    settlement: { state: 'completed' }, nowMs: 8_001_000, firestore: fake.firestore,
  }), /AUTOMATION_LEASE_OWNER_MISMATCH/);
});


test('non-finite lease policy values fall back to safe bounded defaults', async () => {
  const fake = fakeFirestore();
  const claim = await claimAutomationOccurrence({
    uid: 'owner_a', ruleId: 'rule_nan', occurrenceKey: 'occ_nan',
    workerId: 'worker_1', nowMs: 9_000_000, leaseMs: Number.NaN,
    maxAttempts: Number.NaN, firestore: fake.firestore,
  });
  assert.equal(claim.claimed, true);
  assert.equal(claim.attemptNumber, 1);
  assert.equal(Date.parse(claim.leaseExpiresAt!) - 9_000_000, 60_000);
});

test('retryable settlement requires a finite retry timestamp', async () => {
  const fake = fakeFirestore();
  const claim = await claimAutomationOccurrence({
    uid: 'owner_a', ruleId: 'rule_retry_time', occurrenceKey: 'occ_retry_time',
    workerId: 'worker_1', nowMs: 10_000_000, firestore: fake.firestore,
  });
  await assert.rejects(settleAutomationOccurrence({
    uid: 'owner_a', leaseId: claim.leaseId, workerToken: claim.workerToken!,
    settlement: { state: 'retryable', nextAttemptAtMs: Number.NaN },
    nowMs: 10_001_000, firestore: fake.firestore,
  }), /INVALID_AUTOMATION_LEASE_RETRY_TIME/);
});


test('concurrent workers cannot claim the same occurrence twice', async () => {
  const fake = fakeFirestore();
  const base = {
    uid: 'owner_concurrent', ruleId: 'rule_concurrent',
    occurrenceKey: 'occ_concurrent', nowMs: 11_000_000,
    firestore: fake.firestore,
  };
  const [first, second] = await Promise.all([
    claimAutomationOccurrence({ ...base, workerId: 'worker_a' }),
    claimAutomationOccurrence({ ...base, workerId: 'worker_b' }),
  ]);
  assert.equal([first, second].filter((claim) => claim.claimed).length, 1);
  assert.ok([first.reason, second.reason].includes('already_claimed'));
});


test('retry delay is capped to a bounded thirty-day window', async () => {
  const fake = fakeFirestore();
  const nowMs = 12_000_000;
  const claim = await claimAutomationOccurrence({
    uid: 'owner_a', ruleId: 'rule_retry_cap', occurrenceKey: 'occ_retry_cap',
    workerId: 'worker_1', nowMs, firestore: fake.firestore,
  });
  assert.equal(await settleAutomationOccurrence({
    uid: 'owner_a', leaseId: claim.leaseId, workerToken: claim.workerToken!,
    settlement: { state: 'retryable', nextAttemptAtMs: nowMs + 365 * 24 * 60 * 60_000 },
    nowMs: nowMs + 1_000, firestore: fake.firestore,
  }), true);
  const stored = fake.records.get(claim.leaseId)!;
  const nextAttemptAt = (stored.nextAttemptAt as { toMillis: () => number }).toMillis();
  assert.equal(nextAttemptAt, nowMs + 1_000 + 30 * 24 * 60 * 60_000);
});


test('a later worker cannot raise the persisted occurrence attempt ceiling', async () => {
  const fake = fakeFirestore();
  const args = {
    uid: 'owner_a', ruleId: 'rule_pinned_limit', occurrenceKey: 'occ_pinned_limit',
    leaseMs: 5_000, maxAttempts: 1, firestore: fake.firestore,
  };
  const first = await claimAutomationOccurrence({ ...args, workerId: 'worker_1', nowMs: 13_000_000 });
  const second = await claimAutomationOccurrence({
    ...args, maxAttempts: 10, workerId: 'worker_2', nowMs: 13_006_000,
  });
  assert.equal(first.claimed, true);
  assert.equal(second.reason, 'attempts_exhausted');
  assert.equal(second.attemptNumber, 1);
});

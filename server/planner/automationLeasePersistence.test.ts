import assert from 'node:assert/strict';
import test from 'node:test';
import type { Firestore } from 'firebase-admin/firestore';
import { claimAutomationOccurrence, settleAutomationOccurrence } from './automationLeasePersistence.ts';

function fakeFirestore(initial: Record<string, Record<string, unknown>> = {}) {
  const records = new Map(Object.entries(initial));
  const firestore = {
    collection: (_name: string) => ({ doc: (id: string) => ({ id }) }),
    runTransaction: async <T>(callback: (transaction: {
      get: (ref: { id: string }) => Promise<{ id: string; exists: boolean; data: () => Record<string, unknown> | undefined }>;
      set: (ref: { id: string }, value: Record<string, unknown>, options?: { merge?: boolean }) => void;
    }) => Promise<T>) => {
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

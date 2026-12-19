import assert from 'node:assert/strict';
import test from 'node:test';
import type { Firestore } from 'firebase-admin/firestore';
import { createDefaultAiState, type UserAiState } from './quotaService.ts';
import { loadUserAiQuotaState, updateUserAiQuotaState } from './quotaPersistence.ts';

function fakeFirestore(initial?: unknown) {
  let stored = initial;
  const ref = {
    get: async () => ({
      exists: stored !== undefined,
      data: () => stored,
    }),
  };
  const transaction = {
    get: async () => ({
      exists: stored !== undefined,
      data: () => stored,
    }),
    set: (_ref: unknown, value: unknown) => {
      stored = value;
    },
  };
  let transactionTail = Promise.resolve();
  const firestore = {
    collection: (name: string) => {
      assert.equal(name, 'aiQuotaStates');
      return { doc: (uid: string) => {
        assert.ok(uid.length > 0);
        return ref;
      } };
    },
    runTransaction: async <T>(callback: (tx: typeof transaction) => Promise<T>) => {
      const current = transactionTail.then(() => callback(transaction));
      transactionTail = current.then(() => undefined, () => undefined);
      return current;
    },
  };
  return { firestore: firestore as unknown as Firestore, read: () => stored };
}

test('quota persistence returns a fresh default state when no snapshot exists', async () => {
  const fake = fakeFirestore();
  const state = await loadUserAiQuotaState('quota-user-a', createDefaultAiState, fake.firestore);
  assert.equal(state.preferences.aiProvider, 'gemini');
  assert.equal(state.usage.requestsToday, 0);
});

test('quota persistence writes and reloads an owner-bound transactional snapshot', async () => {
  const fake = fakeFirestore();
  const uid = 'quota-user-b';
  const result = await updateUserAiQuotaState(
    uid,
    createDefaultAiState,
    (current) => {
      current.usage.requestsToday = 7;
      return { state: current, result: 'saved' };
    },
    fake.firestore,
  );
  assert.equal(result, 'saved');

  const envelope = fake.read() as { ownerId: string; schemaVersion: number };
  assert.equal(envelope.ownerId, uid);
  assert.equal(envelope.schemaVersion, 1);

  const reloaded = await loadUserAiQuotaState(uid, createDefaultAiState, fake.firestore);
  assert.equal(reloaded.usage.requestsToday, 7);
});

test('quota persistence rejects an owner mismatch instead of loading foreign state', async () => {
  const fake = fakeFirestore({
    ownerId: 'somebody-else',
    schemaVersion: 1,
    state: createDefaultAiState(),
  });
  await assert.rejects(
    loadUserAiQuotaState('quota-user-c', createDefaultAiState, fake.firestore),
    /QUOTA_OWNER_MISMATCH/,
  );
});

test('quota persistence rejects malformed user IDs before accessing Firestore', async () => {
  const fake = fakeFirestore();
  await assert.rejects(
    loadUserAiQuotaState('bad/user/id', createDefaultAiState, fake.firestore),
    /INVALID_QUOTA_OWNER/,
  );
});


test('quota persistence preserves concurrent increments through serialized transactions', async () => {
  const fake = fakeFirestore();
  const uid = 'quota-concurrent-user';
  await Promise.all(
    Array.from({ length: 30 }, () =>
      updateUserAiQuotaState(
        uid,
        createDefaultAiState,
        (current) => {
          current.usage.requestsToday += 1;
          return { state: current, result: current.usage.requestsToday };
        },
        fake.firestore,
      ),
    ),
  );
  const reloaded = await loadUserAiQuotaState(uid, createDefaultAiState, fake.firestore);
  assert.equal(reloaded.usage.requestsToday, 30);
});

import assert from 'node:assert/strict';
import test from 'node:test';
import type { Firestore } from 'firebase-admin/firestore';
import { applyUserAiPreferencesToState, createDefaultAiState, getUserAiUsage, replaceUserAiState, resetProviderStoreForTests, type UserAiState } from './quotaService.ts';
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

test('persisted provider usage and cooldowns hydrate correctly after a cold start', async () => {
  const fake = fakeFirestore();
  const uid = 'quota-cold-start-user';
  await updateUserAiQuotaState(
    uid,
    createDefaultAiState,
    (current) => {
      current.preferences.aiProvider = 'groq';
      current.usage.provider = 'groq';
      current.usage.requestsToday = 9;
      current.perProvider.groq.requestsToday = 9;
      current.perProvider.groq.estimatedInputTokens = 1200;
      current.perProvider.groq.cooldownUntil = '2026-12-20T00:00:00.000Z';
      current.perProvider.groq.cooldownReason = 'Provider rate limit';
      current.providerMeta.groq.consecutiveFailures = 2;
      current.providerMeta.groq.recentErrors = ['rate limited'];
      current.diagnosticLogs = [{
        id: 'diag_persisted', timestamp: '2026-12-19T10:00:00.000Z',
        taskType: 'chat', requestedProvider: 'groq', requestedModel: 'llama-3.3-70b-versatile',
        actualProvider: 'groq', actualModel: 'llama-3.3-70b-versatile', fallbackTriggered: false,
        fallbackReason: null, latencyMs: 0, inputTokens: 0, outputTokens: 0, success: false,
        errorCode: 'RATE_LIMITED', errorSummary: 'rate limited',
      } as UserAiState['diagnosticLogs'][number]];
      return { state: current, result: undefined };
    },
    fake.firestore,
  );

  resetProviderStoreForTests(uid);
  const restored = await loadUserAiQuotaState(uid, createDefaultAiState, fake.firestore);
  replaceUserAiState(uid, restored);
  const usage = getUserAiUsage(uid);
  assert.equal(usage.provider, 'groq');
  assert.equal(usage.requestsToday, 9);
  assert.equal(usage.byProvider?.groq?.estimatedInputTokens, 1200);
  assert.equal(usage.byProvider?.groq?.cooldownReason, 'Provider rate limit');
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

test('quota persistence rejects a malformed state envelope instead of hydrating partial data', async () => {
  const fake = fakeFirestore({
    ownerId: 'quota-malformed-user',
    schemaVersion: 1,
    state: { preferences: {}, usage: {}, perProvider: {}, providerMeta: {}, diagnosticLogs: [], utcDayKey: '2026-12-19' },
  });
  await assert.rejects(
    loadUserAiQuotaState('quota-malformed-user', createDefaultAiState, fake.firestore),
    /QUOTA_STATE_INVALID/,
  );
});

test('quota persistence rejects unsupported schema versions', async () => {
  const fake = fakeFirestore({
    ownerId: 'quota-old-schema-user',
    schemaVersion: 999,
    state: createDefaultAiState(),
  });
  await assert.rejects(
    loadUserAiQuotaState('quota-old-schema-user', createDefaultAiState, fake.firestore),
    /QUOTA_SCHEMA_UNSUPPORTED/,
  );
});

test('provider preferences can be validated and committed against the latest transactional quota state', async () => {
  const fake = fakeFirestore();
  const uid = 'quota-preferences-user';
  const result = await updateUserAiQuotaState(
    uid,
    createDefaultAiState,
    (current) => {
      const prefs = applyUserAiPreferencesToState(
        current,
        {
          aiProvider: 'groq',
          routingMode: 'automatic_free',
          allowProviderFallback: true,
          freeOnlyMode: true,
          monthlySpendLimitUsd: 0,
        },
        () => undefined,
      );
      return { state: current, result: { prefs, state: current } };
    },
    fake.firestore,
  );
  assert.equal(result.prefs.aiProvider, 'groq');
  assert.equal(result.prefs.routingMode, 'automatic_free');
  assert.equal(result.state.usage.provider, 'groq');

  const restored = await loadUserAiQuotaState(uid, createDefaultAiState, fake.firestore);
  assert.equal(restored.preferences.aiProvider, 'groq');
  assert.equal(restored.preferences.allowProviderFallback, true);
  assert.equal(restored.usage.provider, 'groq');
});

test('transactional provider preference updates still reject paid mode', async () => {
  const fake = fakeFirestore();
  await assert.rejects(
    updateUserAiQuotaState(
      'quota-paid-mode-user',
      createDefaultAiState,
      (current) => {
        const prefs = applyUserAiPreferencesToState(
          current,
          { freeOnlyMode: false },
          () => undefined,
        );
        return { state: current, result: prefs };
      },
      fake.firestore,
    ),
    (error: unknown) => error instanceof Error && (error as Error & { code?: unknown }).code === 'PAID_MODE_DISABLED',
  );
});

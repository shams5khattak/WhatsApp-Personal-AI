import assert from 'node:assert/strict';
import test from 'node:test';
import type { Firestore } from 'firebase-admin/firestore';
import { loadUserAiQuotaState } from './quotaPersistence.ts';
import { createDefaultAiState } from './quotaService.ts';
import { persistProviderFailureEvent, persistProviderUsageEvent } from './quotaEventPersistence.ts';

function fakeFirestore() {
  let stored: unknown;
  const ref = {
    get: async () => ({ exists: stored !== undefined, data: () => stored }),
  };
  const transaction = {
    get: async () => ({ exists: stored !== undefined, data: () => stored }),
    set: (_ref: unknown, value: unknown) => { stored = value; },
  };
  let tail = Promise.resolve();
  const firestore = {
    collection: (name: string) => {
      assert.equal(name, 'aiQuotaStates');
      return { doc: (uid: string) => { assert.ok(uid); return ref; } };
    },
    runTransaction: async <T>(callback: (tx: typeof transaction) => Promise<T>) => {
      const result = tail.then(() => callback(transaction));
      tail = result.then(() => undefined, () => undefined);
      return result;
    },
  };
  return { firestore: firestore as unknown as Firestore };
}

test('durable provider usage events preserve concurrent request and token increments', async () => {
  const previous = process.env.VERCEL;
  process.env.VERCEL = '1';
  try {
    const fake = fakeFirestore();
    const uid = 'quota-events-concurrent';
    await Promise.all(Array.from({ length: 24 }, (_, index) =>
      persistProviderUsageEvent({
        uid,
        provider: 'groq',
        model: 'llama-test',
        inputTokens: index + 1,
        outputTokens: 2,
        fallbackTriggered: index % 2 === 0,
      }, fake.firestore),
    ));
    const state = await loadUserAiQuotaState(uid, createDefaultAiState, fake.firestore);
    assert.equal(state.usage.requestsToday, 24);
    assert.equal(state.perProvider.groq.requestsToday, 24);
    assert.equal(state.perProvider.groq.estimatedInputTokens, 300);
    assert.equal(state.perProvider.groq.estimatedOutputTokens, 48);
    assert.equal(state.usage.fallbackUsedCount, 12);
    assert.equal(state.providerMeta.groq.fallbackUsageCount, 12);
  } finally {
    if (previous === undefined) delete process.env.VERCEL;
    else process.env.VERCEL = previous;
  }
});

test('durable provider failures persist error history and quota cooldowns', async () => {
  const previous = process.env.VERCEL;
  process.env.VERCEL = '1';
  try {
    const fake = fakeFirestore();
    const uid = 'quota-events-failure';
    await persistProviderFailureEvent({
      uid,
      provider: 'sambanova',
      message: 'Rate limit exceeded',
      code: 'QUOTA_EXCEEDED',
      statusCode: 429,
      cooldownUntil: '2026-12-20T00:00:00.000Z',
      requestedModel: 'free-model',
    }, fake.firestore);
    const state = await loadUserAiQuotaState(uid, createDefaultAiState, fake.firestore);
    assert.equal(state.providerMeta.sambanova.consecutiveFailures, 1);
    assert.equal(state.providerMeta.sambanova.recentErrors.length, 1);
    assert.equal(state.perProvider.sambanova.lastError, 'Rate limit exceeded');
    assert.equal(state.perProvider.sambanova.cooldownUntil, '2026-12-20T00:00:00.000Z');
  } finally {
    if (previous === undefined) delete process.env.VERCEL;
    else process.env.VERCEL = previous;
  }
});

test('durable Cloudflare usage enforces the daily free Neuron ceiling', async () => {
  const previous = process.env.VERCEL;
  process.env.VERCEL = '1';
  try {
    const fake = fakeFirestore();
    const uid = 'quota-events-cloudflare';
    await persistProviderUsageEvent({
      uid,
      provider: 'cloudflare',
      model: 'workers-ai-model',
      inputTokens: 10,
      outputTokens: 10,
      explicitNeuronsUsed: 10_000,
    }, fake.firestore);
    const state = await loadUserAiQuotaState(uid, createDefaultAiState, fake.firestore);
    assert.equal(state.perProvider.cloudflare.neuronsUsedToday, 10_000);
    assert.equal(state.perProvider.cloudflare.verificationStatus, 'quota_exhausted');
    assert.equal(state.perProvider.cloudflare.requestsRemaining, 0);
    assert.ok(state.perProvider.cloudflare.cooldownUntil);
  } finally {
    if (previous === undefined) delete process.env.VERCEL;
    else process.env.VERCEL = previous;
  }
});

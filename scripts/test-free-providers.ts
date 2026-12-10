import 'dotenv/config';
import assert from 'node:assert/strict';
import fs from 'node:fs';
import path from 'node:path';
import type { GoogleGenAI } from '@google/genai';
import {
  buildCandidateModels,
  GEMINI_FALLBACK_MODEL,
  GEMINI_MODEL,
  GEMINI_SECONDARY_FALLBACK_MODEL,
  generateContentWithFallback,
  sanitizeGeminiConfigForModel,
} from '../server/ai/geminiClient.ts';
import {
  ALL_FREE_PROVIDERS_EXHAUSTED_MESSAGE,
  assertFreeOnlyEligible,
  CLOUDFLARE_DAILY_FREE_NEURONS_LIMIT,
  getExcludedPaidProviders,
  getProviderCatalog,
  getRoutingDiagnostics,
  getUserAiUsage,
  hydrateUserAiPreferencesFromPersisted,
  ProviderServiceError,
  recordProviderUsage,
  resetAdapterCachesForTests,
  resetProviderStoreForTests,
  runUnifiedCompletion,
  selectEligibleFreeProvidersForTask,
  setUserAiPreferences,
  testProviderConnection,
  type FetchLike,
} from '../server/ai/providerRegistry.ts';
import {
  getOrCreateUserAiState,
  markProviderCooldown,
  refreshQuotaWindowsAndCooldowns,
  runWithProviderQuotaLock,
} from '../server/ai/quotaService.ts';
import { coerceFreeAiProviderId } from '../src/types/system.ts';

const SAVED_ENV_KEYS = [
  'GEMINI_API_KEY',
  'GROQ_API_KEY',
  'SAMBANOVA_API_KEY',
  'CLOUDFLARE_ACCOUNT_ID',
  'CLOUDFLARE_API_TOKEN',
  'OPENROUTER_API_KEY',
] as const;

function snapshotEnv(): Record<string, string | undefined> {
  const out: Record<string, string | undefined> = {};
  for (const k of SAVED_ENV_KEYS) {
    out[k] = process.env[k];
  }
  return out;
}

function restoreEnv(saved: Record<string, string | undefined>) {
  for (const k of SAVED_ENV_KEYS) {
    if (saved[k] === undefined) delete process.env[k];
    else process.env[k] = saved[k];
  }
}

function clearProviderEnv() {
  for (const k of SAVED_ENV_KEYS) {
    delete process.env[k];
  }
}

async function test1_GeminiPrimaryFallbackAndSanitization() {
  console.log('1. [UNIT] Gemini 4 Primary, Fallback Chain, Parameter Sanitization & 401 Fail-Fast...');
  assert.equal(GEMINI_MODEL, 'gemini-4-hydrogen');
  assert.deepEqual(buildCandidateModels(GEMINI_MODEL), [
    'gemini-4-hydrogen',
    GEMINI_FALLBACK_MODEL,
    GEMINI_SECONDARY_FALLBACK_MODEL,
  ]);

  const g4Config = sanitizeGeminiConfigForModel('gemini-4-hydrogen', {
    temperature: 0.7,
    topP: 0.9,
    topK: 40,
    candidateCount: 2,
    systemInstruction: 'Speak English or Urdu.',
    thinkingConfig: { thinkingBudget: 1024 } as unknown as Record<string, unknown>,
  } as Record<string, unknown>) as Record<string, unknown>;
  assert.equal(g4Config.temperature, undefined);
  assert.equal(g4Config.topP, undefined);
  assert.equal(g4Config.topK, undefined);
  assert.equal(g4Config.candidateCount, undefined);
  assert.equal(g4Config.systemInstruction, 'Speak English or Urdu.');
  assert.equal((g4Config.thinkingConfig as Record<string, unknown>).thinkingBudget, undefined);

  const attemptedModels: string[] = [];
  const mockAi = {
    models: {
      generateContent: async (req: { model: string }) => {
        attemptedModels.push(req.model);
        if (req.model === 'gemini-4-hydrogen') {
          throw new Error('503 Service Unavailable: model overloaded');
        }
        return { text: 'Assalam-o-Alaikum from fallback!' };
      },
    },
  } as unknown as GoogleGenAI;

  const fallbackRes = await generateContentWithFallback(
    mockAi,
    { contents: 'Hello' },
    'Unit Test Gemini Fallback',
    { maxRetries: 1, baseDelayMs: 0 },
  );
  assert.equal(fallbackRes.requestedModel, 'gemini-4-hydrogen');
  assert.equal(fallbackRes.modelUsed, 'gemini-3.1-flash-lite');
  assert.equal(fallbackRes.retryCount, 1);
  assert.deepEqual(attemptedModels, [
    'gemini-4-hydrogen',
    'gemini-4-hydrogen',
    'gemini-3.1-flash-lite',
  ]);

  const invalidCalls: string[] = [];
  const invalidAi = {
    models: {
      generateContent: async (req: { model: string }) => {
        invalidCalls.push(req.model);
        throw new Error('401 API_KEY_INVALID');
      },
    },
  } as unknown as GoogleGenAI;

  await assert.rejects(() =>
    generateContentWithFallback(invalidAi, { contents: 'Hello' }, 'Invalid Key Test', {
      maxRetries: 2,
      baseDelayMs: 0,
    }),
  );
  assert.deepEqual(invalidCalls, ['gemini-4-hydrogen']);
}

async function test2_GroqAdapterAndRateLimitHeaders() {
  console.log('2. [UNIT] Groq Adapter & x-ratelimit-* Header Parsing...');
  const uid = 'uid_test_groq';
  resetProviderStoreForTests(uid);
  const saved = snapshotEnv();
  clearProviderEnv();
  process.env.GROQ_API_KEY = 'gsk_unit_test_key_123456';

  try {
    const groqFetch: FetchLike = async () =>
      new Response(
        JSON.stringify({
          choices: [{ message: { content: 'Handled via Groq free tier.' } }],
          usage: { prompt_tokens: 42, completion_tokens: 18 },
        }),
        {
          status: 200,
          headers: {
            'Content-Type': 'application/json',
            'x-ratelimit-limit-requests': '30',
            'x-ratelimit-remaining-requests': '29',
            'x-ratelimit-remaining-tokens': '5800',
            'x-ratelimit-reset-requests': '45s',
          },
        },
      );

    const res = await runUnifiedCompletion({
      uid,
      provider: 'groq',
      model: 'openai/gpt-oss-20b',
      routingMode: 'manual',
      messages: [{ role: 'user', content: 'Say hello' }],
      fetchImpl: groqFetch,
      retryBaseDelayMs: 1,
    });
    assert.equal(res.providerUsed, 'groq');
    assert.equal(res.modelUsed, 'openai/gpt-oss-20b');
    assert.equal(res.estimatedCostUsd, 0);

    const groqEntry = getProviderCatalog(uid).find((p) => p.id === 'groq')!;
    assert.equal(groqEntry.verificationStatus, 'verified');
    assert.ok(groqEntry.health);
    assert.match(groqEntry.health.quota.quotaLabel, /29 \/ 30 req remaining/);
    assert.equal(groqEntry.health.quota.rateLimitRemainingTokens, 5800);
    assert.ok(groqEntry.health.quota.rateLimitResetAt);
  } finally {
    restoreEnv(saved);
  }
}

async function test3_SambaNovaAdapterAndVerificationGating() {
  console.log('3. [UNIT] SambaNova Cloud Verification Gate & 402 Billing Block...');
  const uid = 'uid_test_sambanova';
  resetProviderStoreForTests(uid);
  const saved = snapshotEnv();
  clearProviderEnv();
  process.env.SAMBANOVA_API_KEY = 'sn_unit_test_key_123456';
  process.env.GROQ_API_KEY = 'gsk_unit_test_key_123456';

  try {
    // Unverified SambaNova is NOT eligible for automatic_free routing
    const beforeVerify = selectEligibleFreeProvidersForTask({
      uid,
      routingMode: 'automatic_free',
    });
    assert.equal(beforeVerify.includes('sambanova'), false);
    assert.equal(beforeVerify.includes('groq'), true);

    // Run live discovery + zero-cost probe via testProviderConnection
    const verifyFetch: FetchLike = async (url) => {
      if (String(url).endsWith('/models')) {
        return new Response(JSON.stringify({ data: [{ id: 'Meta-Llama-3.3-70B-Instruct' }] }), {
          status: 200,
          headers: { 'Content-Type': 'application/json' },
        });
      }
      return new Response(
        JSON.stringify({
          choices: [{ message: { content: 'OK' } }],
          usage: { prompt_tokens: 8, completion_tokens: 2 },
        }),
        {
          status: 200,
          headers: { 'x-ratelimit-remaining-requests': '40' },
        },
      );
    };

    const testRes = await testProviderConnection({
      uid,
      providerId: 'sambanova',
      fetchImpl: verifyFetch,
    });
    assert.equal(testRes.ok, true);
    assert.equal(testRes.verificationStatus, 'verified');

    const afterVerify = selectEligibleFreeProvidersForTask({
      uid,
      routingMode: 'automatic_free',
    });
    assert.equal(afterVerify.includes('sambanova'), true);

    // HTTP 402 billing required marks SambaNova unavailable/paid_blocked and removes from auto-routing
    const billingBlocked = await testProviderConnection({
      uid,
      providerId: 'sambanova',
      fetchImpl: async (url) => {
        if (String(url).endsWith('/models')) {
          return new Response(JSON.stringify({ data: [{ id: 'Meta-Llama-3.3-70B-Instruct' }] }), {
            status: 200,
          });
        }
        return new Response(JSON.stringify({ error: 'Payment Required: billing setup needed' }), {
          status: 402,
        });
      },
    });
    assert.equal(billingBlocked.ok, false);
    assert.equal(billingBlocked.verificationStatus, 'unavailable');
    assert.equal(billingBlocked.eligibilityStatus, 'paid_blocked');

    const after402 = selectEligibleFreeProvidersForTask({
      uid,
      routingMode: 'automatic_free',
    });
    assert.equal(after402.includes('sambanova'), false);
  } finally {
    restoreEnv(saved);
  }
}

async function test4_CloudflareNeuronsCapAndUtcReset() {
  console.log('4. [UNIT] Cloudflare 10,000 Neurons/Day Cap & UTC Midnight Reset...');
  const uid = 'uid_test_cf';
  resetProviderStoreForTests(uid);
  const saved = snapshotEnv();
  clearProviderEnv();
  process.env.CLOUDFLARE_ACCOUNT_ID = 'cf_acc_12345';
  process.env.CLOUDFLARE_API_TOKEN = 'cf_tok_12345';

  try {
    recordProviderUsage({
      uid,
      provider: 'cloudflare',
      model: '@cf/meta/llama-3.1-8b-instruct-fast',
      inputTokens: 100,
      outputTokens: 50,
      explicitNeuronsUsed: CLOUDFLARE_DAILY_FREE_NEURONS_LIMIT,
    });
    assert.equal(getUserAiUsage(uid).neuronsUsedToday, CLOUDFLARE_DAILY_FREE_NEURONS_LIMIT);

    await assert.rejects(
      () =>
        runUnifiedCompletion({
          uid,
          provider: 'cloudflare',
          model: '@cf/meta/llama-3.1-8b-instruct-fast',
          routingMode: 'manual',
          allowFallback: false,
          messages: [{ role: 'user', content: 'After neuron exhaustion' }],
        }),
      (err: unknown) =>
        err instanceof ProviderServiceError &&
        err.statusCode === 429 &&
        (err.code === 'NEURON_LIMIT_REACHED' || err.code === 'QUOTA_EXCEEDED'),
    );

    // Advance clock to next UTC day -> Neurons and cooldown reset cleanly
    const state = getOrCreateUserAiState(uid);
    const tomorrow = new Date(Date.now() + 2 * 24 * 60 * 60_000);
    refreshQuotaWindowsAndCooldowns(state, tomorrow);
    assert.equal(state.perProvider.cloudflare.neuronsUsedToday, 0);
    assert.equal(state.perProvider.cloudflare.cooldownUntil, null);
    assert.equal(state.perProvider.cloudflare.verificationStatus, 'verified');
  } finally {
    restoreEnv(saved);
  }
}

async function test5_OpenRouterLiveZeroCostPricingValidation() {
  console.log('5. [UNIT] OpenRouter Live /api/v1/models Zero-Cost Pricing Validation...');
  const uid = 'uid_test_openrouter';
  resetProviderStoreForTests(uid);
  resetAdapterCachesForTests();
  const saved = snapshotEnv();
  clearProviderEnv();
  process.env.OPENROUTER_API_KEY = 'sk-or-v1-test_key_123456';

  try {
    // Live pricing returns prompt > 0 -> MUST block even if slug ends with :free
    const paidPricingFetch: FetchLike = async (url) => {
      if (String(url).includes('/api/v1/models')) {
        return new Response(
          JSON.stringify({
            data: [
              {
                id: 'meta-llama/llama-3.3-70b-instruct:free',
                pricing: { prompt: '0.0002', completion: '0.0005' },
              },
            ],
          }),
          { status: 200, headers: { 'Content-Type': 'application/json' } },
        );
      }
      throw new Error('Should not execute paid completion');
    };

    await assert.rejects(
      () =>
        runUnifiedCompletion({
          uid,
          provider: 'openrouter',
          model: 'meta-llama/llama-3.3-70b-instruct:free',
          routingMode: 'manual',
          allowFallback: false,
          messages: [{ role: 'user', content: 'Test pricing guard' }],
          fetchImpl: paidPricingFetch,
        }),
      (err: unknown) =>
        err instanceof ProviderServiceError &&
        err.statusCode === 403 &&
        err.code === 'PAID_MODEL_BLOCKED_FREE_ONLY',
    );

    // Reset cache and UID store -> return prompt: 0 & completion: 0 -> succeeds at $0.00
    resetAdapterCachesForTests();
    resetProviderStoreForTests(uid);
    const freePricingFetch: FetchLike = async (url) => {
      if (String(url).includes('/api/v1/models')) {
        return new Response(
          JSON.stringify({
            data: [
              {
                id: 'qwen/qwen3-coder:free',
                pricing: { prompt: '0', completion: '0' },
              },
            ],
          }),
          { status: 200 },
        );
      }
      return new Response(
        JSON.stringify({
          choices: [{ message: { content: 'Verified zero-cost OpenRouter response.' } }],
          usage: { prompt_tokens: 20, completion_tokens: 10 },
        }),
        { status: 200 },
      );
    };

    const okRes = await runUnifiedCompletion({
      uid,
      provider: 'openrouter',
      model: 'qwen/qwen3-coder:free',
      routingMode: 'manual',
      messages: [{ role: 'user', content: 'Hello OpenRouter free' }],
      fetchImpl: freePricingFetch,
    });
    assert.equal(okRes.providerUsed, 'openrouter');
    assert.equal(okRes.estimatedCostUsd, 0);
  } finally {
    restoreEnv(saved);
  }
}

async function test6_RemovedAlibabaAndAmazonRejected() {
  console.log('6. [UNIT] Verifying Alibaba / DashScope / Amazon AI Completely Removed & Blocked...');
  const uid = 'uid_test_removed_providers';
  resetProviderStoreForTests(uid);

  for (const removed of ['alibaba', 'dashscope', 'amazon', 'bedrock']) {
    assert.equal(coerceFreeAiProviderId(removed).provider, 'gemini');
    assert.equal(coerceFreeAiProviderId(removed).coercedFromRemoved, true);
    assert.throws(
      () => assertFreeOnlyEligible(removed),
      (err: unknown) =>
        err instanceof ProviderServiceError &&
        err.statusCode === 403 &&
        err.code === 'PAID_MODEL_BLOCKED_FREE_ONLY',
    );
    assert.throws(
      () => setUserAiPreferences(uid, { aiProvider: removed }),
      (err: unknown) => err instanceof ProviderServiceError && err.statusCode >= 400,
    );
  }
}

async function test7_MissingOptionalKeysGraceful() {
  console.log('7. [UNIT] Missing Optional Provider Keys Handled Gracefully...');
  const uid = 'uid_test_missing';
  resetProviderStoreForTests(uid);
  const saved = snapshotEnv();
  clearProviderEnv();

  try {
    const catalog = getProviderCatalog(uid);
    assert.deepEqual(
      catalog.map((p) => p.id),
      ['gemini', 'groq', 'sambanova', 'cloudflare', 'openrouter'],
    );
    assert.ok(catalog.every((p) => !p.configured && p.eligibilityStatus === 'not_configured'));

    const res = await testProviderConnection({ uid, providerId: 'openrouter' });
    assert.equal(res.ok, false);
    assert.equal(res.eligibilityStatus, 'not_configured');
  } finally {
    restoreEnv(saved);
  }
}

async function test8_FailFastOn401VsBoundedRetryOn503() {
  console.log('8. [UNIT] Zero Retries on 401/403 vs Bounded Retry on Transient 503...');
  const uid = 'uid_test_retry';
  resetProviderStoreForTests(uid);
  const saved = snapshotEnv();
  clearProviderEnv();
  process.env.GROQ_API_KEY = 'gsk_unit_test_retry';

  try {
    let authAttempts = 0;
    await assert.rejects(
      () =>
        runUnifiedCompletion({
          uid,
          provider: 'groq',
          model: 'openai/gpt-oss-20b',
          routingMode: 'manual',
          allowFallback: false,
          maxTransientRetries: 2,
          retryBaseDelayMs: 1,
          messages: [{ role: 'user', content: 'Hello' }],
          fetchImpl: async () => {
            authAttempts += 1;
            return new Response(JSON.stringify({ error: 'Invalid API key' }), { status: 401 });
          },
        }),
      (err: unknown) => err instanceof ProviderServiceError && err.code === 'API_KEY_INVALID',
    );
    assert.equal(authAttempts, 1, '401 invalid credentials must NOT trigger transient retries');

    resetProviderStoreForTests(uid);
    let transientAttempts = 0;
    const retryRes = await runUnifiedCompletion({
      uid,
      provider: 'groq',
      model: 'openai/gpt-oss-20b',
      routingMode: 'manual',
      allowFallback: false,
      maxTransientRetries: 1,
      retryBaseDelayMs: 1,
      messages: [{ role: 'user', content: 'Hello retry' }],
      fetchImpl: async () => {
        transientAttempts += 1;
        if (transientAttempts === 1) {
          return new Response('Service Unavailable', { status: 503 });
        }
        return new Response(
          JSON.stringify({
            choices: [{ message: { content: 'Recovered on retry 1!' } }],
            usage: { prompt_tokens: 10, completion_tokens: 5 },
          }),
          { status: 200 },
        );
      },
    });
    assert.equal(transientAttempts, 2);
    assert.equal(retryRes.text, 'Recovered on retry 1!');
  } finally {
    restoreEnv(saved);
  }
}

async function test9_PaidAndRemovedProviderBlockingAndLegacyMigration() {
  console.log('9. [UNIT] Blocking Paid Models & Removed Providers (nvidia/cohere) + Legacy Coercion...');
  const uid = 'uid_test_block';
  resetProviderStoreForTests(uid);

  assert.equal(getExcludedPaidProviders()[0]?.id, 'xai-grok');
  assert.equal(coerceFreeAiProviderId('nvidia').coercedFromRemoved, true);
  assert.equal(coerceFreeAiProviderId('cohere').coercedFromRemoved, true);
  assert.equal(coerceFreeAiProviderId('xai-grok').coercedFromPaid, true);

  for (const [provider, model] of [
    ['xai-grok', 'grok-3'],
    ['nvidia', 'meta/llama-3.1-8b-instruct'],
    ['cohere', 'command-a-03-2025'],
    ['gemini', 'gemini-4-carbon'],
    ['gemini', 'gemini-4-neon'],
    ['openrouter', 'anthropic/claude-3.5-sonnet'],
    ['groq', 'unverified-paid-model'],
  ]) {
    assert.throws(
      () => assertFreeOnlyEligible(provider, model),
      (err: unknown) =>
        err instanceof ProviderServiceError &&
        err.statusCode === 403 &&
        err.code === 'PAID_MODEL_BLOCKED_FREE_ONLY',
    );
  }

  for (const legacyId of ['xai-grok', 'nvidia', 'cohere']) {
    const hydrated = hydrateUserAiPreferencesFromPersisted(uid, {
      aiProvider: legacyId,
      monthlySpendLimitUsd: 25,
    });
    assert.equal(hydrated.prefs.aiProvider, 'gemini');
    assert.equal(hydrated.prefs.aiModel, 'gemini-4-hydrogen');
    assert.equal(hydrated.prefs.monthlySpendLimitUsd, 0);
    assert.equal(hydrated.prefs.freeOnlyMode, true);
  }
}

async function test10_CooldownSkipsExhaustedProviderWithoutHammering() {
  console.log('10. [UNIT] HTTP 429 Cooldown Skips Exhausted Provider Without Hammering...');
  const uid = 'uid_test_cooldown';
  resetProviderStoreForTests(uid);
  const saved = snapshotEnv();
  clearProviderEnv();
  process.env.GROQ_API_KEY = 'gsk_unit_cd';
  process.env.OPENROUTER_API_KEY = 'sk-or-v1-unit_cd';

  try {
    setUserAiPreferences(uid, {
      aiProvider: 'groq',
      routingMode: 'automatic_free',
      providerPriorityOrder: ['groq', 'openrouter', 'gemini', 'sambanova', 'cloudflare'],
    });

    let groqHits = 0;
    let orHits = 0;
    const fetchImpl: FetchLike = async (url) => {
      const target = String(url);
      if (target.includes('groq.com')) {
        groqHits += 1;
        return new Response(JSON.stringify({ error: 'rate limit' }), {
          status: 429,
          headers: { 'retry-after': '120' },
        });
      }
      if (target.includes('openrouter.ai/api/v1/models')) {
        return new Response(
          JSON.stringify({
            data: [{ id: 'meta-llama/llama-3.3-70b-instruct:free', pricing: { prompt: '0', completion: '0' } }],
          }),
          { status: 200 },
        );
      }
      orHits += 1;
      return new Response(
        JSON.stringify({
          choices: [{ message: { content: 'Handled by OpenRouter free.' } }],
          usage: { prompt_tokens: 15, completion_tokens: 8 },
        }),
        { status: 200 },
      );
    };

    const r1 = await runUnifiedCompletion({
      uid,
      routingMode: 'automatic_free',
      messages: [{ role: 'user', content: 'Request 1' }],
      fetchImpl,
      retryBaseDelayMs: 1,
    });
    assert.equal(r1.providerUsed, 'openrouter');
    assert.equal(r1.fallbackTriggered, true);
    assert.equal(groqHits, 1);

    // Second request MUST NOT hit Groq at all because Groq is in cooldown
    const r2 = await runUnifiedCompletion({
      uid,
      routingMode: 'automatic_free',
      messages: [{ role: 'user', content: 'Request 2' }],
      fetchImpl,
      retryBaseDelayMs: 1,
    });
    assert.equal(r2.providerUsed, 'openrouter');
    assert.equal(groqHits, 1, 'Exhausted provider in cooldown must not be hammered on subsequent calls');
    assert.equal(orHits, 2);
  } finally {
    restoreEnv(saved);
  }
}

async function test11_CustomPriorityOrderRespected() {
  console.log('11. [UNIT] Custom providerPriorityOrder Respected in Automatic Mode...');
  const uid = 'uid_test_priority';
  resetProviderStoreForTests(uid);
  const saved = snapshotEnv();
  clearProviderEnv();
  process.env.GROQ_API_KEY = 'gsk_prio';
  process.env.CLOUDFLARE_ACCOUNT_ID = 'cf_acc_prio';
  process.env.CLOUDFLARE_API_TOKEN = 'cf_tok_prio';

  try {
    setUserAiPreferences(uid, {
      routingMode: 'automatic_free',
      providerPriorityOrder: ['cloudflare', 'groq', 'gemini', 'sambanova', 'openrouter'],
    });
    const order = selectEligibleFreeProvidersForTask({
      uid,
      routingMode: 'automatic_free',
    });
    assert.equal(order[0], 'cloudflare');
    assert.equal(order[1], 'groq');
  } finally {
    restoreEnv(saved);
  }
}

async function test12_CooldownExpiryAutoReEnablesProvider() {
  console.log('12. [UNIT] Cooldown Expiry Automatically Re-Enables Provider...');
  const uid = 'uid_test_re_enable';
  resetProviderStoreForTests(uid);
  const saved = snapshotEnv();
  clearProviderEnv();
  process.env.GROQ_API_KEY = 'gsk_reenable';

  try {
    markProviderCooldown({
      uid,
      provider: 'groq',
      reason: 'Short rate limit',
      cooldownUntil: new Date(Date.now() - 2000).toISOString(),
    });
    const state = getOrCreateUserAiState(uid);
    refreshQuotaWindowsAndCooldowns(state, new Date());
    assert.equal(state.perProvider.groq.cooldownUntil, null);
    assert.equal(state.perProvider.groq.verificationStatus, 'verified');
    assert.equal(selectEligibleFreeProvidersForTask({ uid, routingMode: 'automatic_free' }).includes('groq'), true);
  } finally {
    restoreEnv(saved);
  }
}

async function test13_ConcurrentAtomicQuotaReservation() {
  console.log('13. [UNIT] Concurrent Atomic Quota Lock Prevents Cloudflare Race Overflow...');
  const uid = 'uid_test_atomic_lock';
  resetProviderStoreForTests(uid);
  const saved = snapshotEnv();
  clearProviderEnv();
  process.env.CLOUDFLARE_ACCOUNT_ID = 'cf_acc_atomic';
  process.env.CLOUDFLARE_API_TOKEN = 'cf_tok_atomic';

  try {
    recordProviderUsage({
      uid,
      provider: 'cloudflare',
      model: '@cf/meta/llama-3.1-8b-instruct-fast',
      inputTokens: 10,
      outputTokens: 10,
      explicitNeuronsUsed: 9998,
    });

    const slowFetch: FetchLike = async () => {
      await new Promise((r) => setTimeout(r, 10));
      return new Response(
        JSON.stringify({
          choices: [{ message: { content: 'CF OK' } }],
          usage: { prompt_tokens: 100, completion_tokens: 100 },
        }),
        { status: 200 },
      );
    };

    const results = await Promise.allSettled([
      runWithProviderQuotaLock(uid, async () =>
        runUnifiedCompletion({
          uid,
          provider: 'cloudflare',
          model: '@cf/meta/llama-3.1-8b-instruct-fast',
          routingMode: 'manual',
          allowFallback: false,
          messages: [{ role: 'user', content: 'Concurrent 1' }],
          fetchImpl: slowFetch,
        }),
      ),
      runWithProviderQuotaLock(uid, async () =>
        runUnifiedCompletion({
          uid,
          provider: 'cloudflare',
          model: '@cf/meta/llama-3.1-8b-instruct-fast',
          routingMode: 'manual',
          allowFallback: false,
          messages: [{ role: 'user', content: 'Concurrent 2' }],
          fetchImpl: slowFetch,
        }),
      ),
    ]);

    const fulfilled = results.filter((r) => r.status === 'fulfilled');
    const rejected = results.filter((r) => r.status === 'rejected');
    assert.equal(fulfilled.length, 1, 'Exactly one request should fit within remaining 2 Neurons');
    assert.equal(rejected.length, 1, 'Second concurrent request must fail atomically at cap');
  } finally {
    restoreEnv(saved);
  }
}

async function test14_PrivacyConsentAndClientSecretAudit() {
  console.log('14. [SECURITY] Third-Party Privacy Consent Block & Zero Client Secrets Audit...');
  const uid = 'uid_test_privacy';
  resetProviderStoreForTests(uid);
  const saved = snapshotEnv();
  clearProviderEnv();
  process.env.GROQ_API_KEY = 'gsk_privacy_test';

  try {
    setUserAiPreferences(uid, {
      aiProvider: 'groq',
      routingMode: 'manual',
      allowThirdPartyProviders: false,
    });

    await assert.rejects(
      () =>
        runUnifiedCompletion({
          uid,
          provider: 'groq',
          model: 'openai/gpt-oss-20b',
          messages: [{ role: 'user', content: 'Private test' }],
        }),
      (err: unknown) =>
        err instanceof ProviderServiceError &&
        err.statusCode === 403 &&
        err.code === 'THIRD_PARTY_PROCESSING_DISABLED',
    );
  } finally {
    restoreEnv(saved);
  }

  const scanDirs = [path.resolve('src'), path.resolve('android')];
  const forbiddenSecrets = [
    /AIza[0-9A-Za-z\-_]{35}/,
    /gsk_[0-9A-Za-z]{20,}/,
    /xai-[0-9A-Za-z]{20,}/,
    /sk-or-v1-[0-9A-Za-z]{20,}/,
    /nvapi-[0-9A-Za-z\-_]{20,}/,
    /(GEMINI|XAI|GROQ|OPENROUTER|CLOUDFLARE|SAMBANOVA|ALIBABA_DASHSCOPE|NVIDIA|COHERE)_(API_KEY|API_TOKEN)\s*=/,
  ];
  const walk = (dir: string) => {
    if (!fs.existsSync(dir)) return;
    for (const entry of fs.readdirSync(dir, { withFileTypes: true })) {
      if (['node_modules', '.gradle', 'build', 'dist'].includes(entry.name)) continue;
      const full = path.join(dir, entry.name);
      if (entry.isDirectory()) walk(full);
      else {
        const content = fs.readFileSync(full, 'utf8');
        for (const pat of forbiddenSecrets) {
          assert.equal(pat.test(content), false, `Forbidden secret pattern ${pat} found in ${full}`);
        }
      }
    }
  };
  scanDirs.forEach(walk);
}

async function test15_AllProvidersExhaustedMessageAndDiagnostics() {
  console.log('15. [UNIT] All Providers Exhausted Exact Message & Routing Diagnostics Logs...');
  const uid = 'uid_test_exhausted';
  resetProviderStoreForTests(uid);
  const saved = snapshotEnv();
  clearProviderEnv();
  process.env.GROQ_API_KEY = 'gsk_exhaust';

  try {
    setUserAiPreferences(uid, {
      routingMode: 'automatic_free',
    });

    await assert.rejects(
      () =>
        runUnifiedCompletion({
          uid,
          routingMode: 'automatic_free',
          messages: [{ role: 'user', content: 'Exhaust everything' }],
          fetchImpl: async () => new Response(JSON.stringify({ error: 'quota reached' }), { status: 429 }),
          retryBaseDelayMs: 1,
        }),
      (err: unknown) =>
        err instanceof ProviderServiceError &&
        err.statusCode === 429 &&
        err.code === 'ALL_FREE_PROVIDERS_EXHAUSTED' &&
        err.message === ALL_FREE_PROVIDERS_EXHAUSTED_MESSAGE,
    );

    const diagnostics = getRoutingDiagnostics(uid);
    assert.ok(diagnostics.length >= 1);
    assert.equal(diagnostics[0].actualProvider, 'groq');
    assert.equal(diagnostics[0].success, false);
    assert.equal(diagnostics[0].errorCode, 'QUOTA_EXCEEDED');
  } finally {
    restoreEnv(saved);
  }
}

async function main() {
  await test1_GeminiPrimaryFallbackAndSanitization();
  await test2_GroqAdapterAndRateLimitHeaders();
  await test3_SambaNovaAdapterAndVerificationGating();
  await test4_CloudflareNeuronsCapAndUtcReset();
  await test5_OpenRouterLiveZeroCostPricingValidation();
  await test6_RemovedAlibabaAndAmazonRejected();
  await test7_MissingOptionalKeysGraceful();
  await test8_FailFastOn401VsBoundedRetryOn503();
  await test9_PaidAndRemovedProviderBlockingAndLegacyMigration();
  await test10_CooldownSkipsExhaustedProviderWithoutHammering();
  await test11_CustomPriorityOrderRespected();
  await test12_CooldownExpiryAutoReEnablesProvider();
  await test13_ConcurrentAtomicQuotaReservation();
  await test14_PrivacyConsentAndClientSecretAudit();
  await test15_AllProvidersExhaustedMessageAndDiagnostics();
  console.log('ALL 15 FREE-ONLY MULTI-PROVIDER ROUTER & QUOTA TESTS PASSED');
}

main().catch((err) => {
  console.error('Free-only provider tests failed:', err);
  process.exit(1);
});

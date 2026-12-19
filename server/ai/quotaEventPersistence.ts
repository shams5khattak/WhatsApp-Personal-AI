import type { Firestore } from 'firebase-admin/firestore';
import type { AiProviderId } from '../../src/types/system.ts';
import { updateUserAiQuotaState } from './quotaPersistence.ts';
import { createDefaultAiState, estimateCloudflareNeurons, nextUtcMidnightIso, refreshQuotaWindowsAndCooldowns } from './quotaService.ts';
import { CLOUDFLARE_DAILY_FREE_NEURONS_LIMIT, PROVIDER_DEFINITIONS } from './providerDefinitions.ts';

type UsageEvent = {
  uid: string;
  provider: AiProviderId;
  model: string;
  requestedModel?: string | null;
  inputTokens: number;
  outputTokens: number;
  latencyMs?: number;
  fallbackTriggered?: boolean;
  explicitNeuronsUsed?: number | null;
  headerMeta?: {
    requestsLimit?: number | null;
    rateLimitRemainingRequests?: number | null;
    rateLimitRemainingTokens?: number | null;
    rateLimitResetAt?: string | null;
    quotaLabel?: string | null;
  };
};

type FailureEvent = {
  uid: string;
  provider: AiProviderId;
  message: string;
  code?: string;
  statusCode?: number;
  cooldownUntil?: string | null;
  requestedModel?: string | null;
};

function isServerlessVercel(): boolean {
  return process.env.VERCEL === '1';
}

/**
 * Atomically applies one successful provider request to the durable quota
 * snapshot. The transaction updater is pure with respect to external systems,
 * so Firestore may safely retry it under concurrent load.
 */
export async function persistProviderUsageEvent(event: UsageEvent, firestore?: Firestore): Promise<void> {
  if (!isServerlessVercel()) return;
  const inputTokens = Math.max(0, Math.round(event.inputTokens));
  const outputTokens = Math.max(0, Math.round(event.outputTokens));

  await updateUserAiQuotaState(event.uid, createDefaultAiState, (state) => {
    refreshQuotaWindowsAndCooldowns(state);
    const counter = state.perProvider[event.provider];
    const meta = state.providerMeta[event.provider];
    const now = new Date().toISOString();

    counter.requestsToday += 1;
    counter.estimatedInputTokens += inputTokens;
    counter.estimatedOutputTokens += outputTokens;
    counter.lastSuccessAt = now;
    counter.lastVerifiedAt = counter.lastVerifiedAt ?? now;
    counter.lastError = null;
    counter.cooldownUntil = null;
    counter.cooldownReason = null;
    counter.lastLatencyMs = event.latencyMs ?? counter.lastLatencyMs;
    counter.requestedModel = event.requestedModel ?? event.model;
    counter.actualModel = event.model;
    meta.consecutiveFailures = 0;

    if (event.fallbackTriggered) {
      meta.fallbackUsageCount += 1;
      state.usage.fallbackUsedCount += 1;
    }

    const headers = event.headerMeta;
    if (headers?.requestsLimit != null) counter.requestsLimit = headers.requestsLimit;
    if (headers?.rateLimitRemainingRequests != null) {
      counter.rateLimitRemainingRequests = headers.rateLimitRemainingRequests;
      counter.requestsRemaining = headers.rateLimitRemainingRequests;
    }
    if (headers?.rateLimitRemainingTokens != null) counter.rateLimitRemainingTokens = headers.rateLimitRemainingTokens;
    if (headers?.rateLimitResetAt != null) counter.rateLimitResetAt = headers.rateLimitResetAt;

    if (event.provider === 'cloudflare') {
      const neurons = typeof event.explicitNeuronsUsed === 'number' && event.explicitNeuronsUsed >= 0
        ? Math.round(event.explicitNeuronsUsed)
        : estimateCloudflareNeurons(event.model, inputTokens, outputTokens);
      counter.neuronsUsedToday = (counter.neuronsUsedToday ?? 0) + neurons;
      state.usage.neuronsUsedToday = counter.neuronsUsedToday;
      counter.neuronsDailyLimit = CLOUDFLARE_DAILY_FREE_NEURONS_LIMIT;
      counter.quotaLabel = headers?.quotaLabel ??
        `${counter.neuronsUsedToday.toLocaleString()} / ${CLOUDFLARE_DAILY_FREE_NEURONS_LIMIT.toLocaleString()} Neurons today (UTC)`;
      if (counter.neuronsUsedToday >= CLOUDFLARE_DAILY_FREE_NEURONS_LIMIT) {
        counter.cooldownUntil = nextUtcMidnightIso();
        counter.cooldownReason = `Cloudflare daily free Neuron cap (${CLOUDFLARE_DAILY_FREE_NEURONS_LIMIT.toLocaleString()}) reached.`;
        counter.rateLimitResetAt = counter.cooldownUntil;
        counter.verificationStatus = 'quota_exhausted';
        counter.requestsRemaining = 0;
        counter.rateLimitRemainingRequests = 0;
      }
    } else if (headers?.quotaLabel) {
      counter.quotaLabel = headers.quotaLabel;
    }

    state.usage.provider = event.provider;
    state.usage.model = event.model;
    state.usage.requestsToday += 1;
    state.usage.estimatedInputTokens += inputTokens;
    state.usage.estimatedOutputTokens += outputTokens;
    state.usage.estimatedSpendUsdMonth = 0;
    state.usage.quotaLabel = counter.quotaLabel;
    state.usage.lastError = null;
    return { state, result: undefined };
  }, firestore);
}

/** Atomically persists provider failures and quota/billing cooldown metadata. */
export async function persistProviderFailureEvent(event: FailureEvent, firestore?: Firestore): Promise<void> {
  if (!isServerlessVercel()) return;
  await updateUserAiQuotaState(event.uid, createDefaultAiState, (state) => {
    refreshQuotaWindowsAndCooldowns(state);
    const counter = state.perProvider[event.provider];
    const meta = state.providerMeta[event.provider];
    const now = new Date().toISOString();
    counter.lastFailureAt = now;
    counter.lastError = event.message;
    counter.requestedModel = event.requestedModel ?? counter.requestedModel;
    meta.consecutiveFailures += 1;
    meta.recentErrors = [`${now}: ${event.message}`, ...meta.recentErrors].slice(0, 8);
    state.usage.lastError = event.message;

    if (event.statusCode === 429 || event.code === 'QUOTA_EXCEEDED' || event.code === 'NEURON_LIMIT_REACHED') {
      const fallbackCooldown = PROVIDER_DEFINITIONS[event.provider].resetWindowRule === 'daily_utc'
        ? new Date(Date.UTC(new Date().getUTCFullYear(), new Date().getUTCMonth(), new Date().getUTCDate() + 1)).toISOString()
        : new Date(Date.now() + 60_000).toISOString();
      counter.cooldownUntil = event.cooldownUntil ?? fallbackCooldown;
      counter.cooldownReason = event.message.slice(0, 220);
      counter.rateLimitResetAt = counter.cooldownUntil;
      counter.verificationStatus = 'quota_exhausted';
      counter.requestsRemaining = 0;
      counter.rateLimitRemainingRequests = 0;
    } else if (event.code === 'PAID_MODEL_BLOCKED_FREE_ONLY' || event.code === 'API_KEY_INVALID') {
      counter.cooldownUntil = new Date(Date.now() + 12 * 60 * 60_000).toISOString();
      counter.cooldownReason = event.message.slice(0, 220);
      counter.rateLimitResetAt = counter.cooldownUntil;
      counter.verificationStatus = 'unavailable';
    }
    return { state, result: undefined };
  }, firestore);
}

import {
  ALLOWED_AI_PROVIDERS,
  DEFAULT_PROVIDER_PRIORITY_ORDER,
  coerceFreeAiProviderId,
  normalizeProviderPriorityOrder,
  type AiProviderCatalogEntry,
  type AiProviderEligibilityStatus,
  type AiProviderHealthState,
  type AiProviderId,
  type AiProviderPreferences,
  type AiProviderQuotaStatus,
  type AiProviderUsageCounter,
  type AiProviderUsageSummary,
  type AiProviderVerificationStatus,
  type AiRoutingDiagnosticEntry,
  type AiRoutingMode,
  type AiTaskType,
} from '../../src/types/system.ts';
import { GEMINI_MODEL } from './geminiClient.ts';
import {
  CLOUDFLARE_DAILY_FREE_NEURONS_LIMIT,
  PROVIDER_DEFINITIONS,
  ProviderServiceError,
  isProviderConfigured,
} from './providerDefinitions.ts';

export interface UserAiState {
  preferences: AiProviderPreferences;
  usage: AiProviderUsageSummary;
  perProvider: Record<AiProviderId, AiProviderUsageCounter>;
  providerMeta: Record<
    AiProviderId,
    {
      consecutiveFailures: number;
      fallbackUsageCount: number;
      recentErrors: string[];
    }
  >;
  diagnosticLogs: AiRoutingDiagnosticEntry[];
  utcDayKey: string;
}

const userAiStore = new Map<string, UserAiState>();
const userQuotaLocks = new Map<string, Promise<unknown>>();
const MAX_DIAGNOSTIC_LOGS = 100;

export function currentUtcDayKey(now = new Date()): string {
  return now.toISOString().slice(0, 10);
}

export function nextUtcMidnightIso(now = new Date()): string {
  const next = new Date(Date.UTC(now.getUTCFullYear(), now.getUTCMonth(), now.getUTCDate() + 1, 0, 0, 0, 0));
  return next.toISOString();
}

export function runWithProviderQuotaLock<T>(
  uid: string | undefined,
  fn: () => Promise<T>,
): Promise<T> {
  if (!uid) {
    return fn();
  }
  const previous = userQuotaLocks.get(uid) ?? Promise.resolve();
  let release!: () => void;
  const current = new Promise<void>((resolve) => {
    release = resolve;
  });
  const chained = previous.then(() => current);
  userQuotaLocks.set(uid, chained);

  return previous
    .catch(() => undefined)
    .then(() => fn())
    .finally(() => {
      release();
      if (userQuotaLocks.get(uid) === chained) {
        userQuotaLocks.delete(uid);
      }
    });
}

function defaultVerificationStatus(provider: AiProviderId): AiProviderVerificationStatus {
  if (!isProviderConfigured(provider)) return 'unverified';
  const def = PROVIDER_DEFINITIONS[provider];
  return def.requiresVerificationForAutoRouting ? 'unverified' : 'verified';
}

function createEmptyCounter(provider: AiProviderId): AiProviderUsageCounter {
  const def = PROVIDER_DEFINITIONS[provider];
  const isCf = provider === 'cloudflare';
  return {
    requestsToday: 0,
    requestsLimit: null,
    requestsRemaining: null,
    estimatedInputTokens: 0,
    estimatedOutputTokens: 0,
    neuronsUsedToday: isCf ? 0 : null,
    neuronsDailyLimit: isCf ? CLOUDFLARE_DAILY_FREE_NEURONS_LIMIT : null,
    quotaLabel: isCf
      ? `0 / ${CLOUDFLARE_DAILY_FREE_NEURONS_LIMIT.toLocaleString()} Neurons today (UTC)`
      : def.starterQuotaOnly
        ? 'Starter quota allocation (verification required)'
        : 'Quota information unavailable',
    resetWindowRule: def.resetWindowRule,
    rateLimitRemainingRequests: null,
    rateLimitRemainingTokens: null,
    rateLimitResetAt: isCf ? nextUtcMidnightIso() : null,
    cooldownUntil: null,
    cooldownReason: null,
    verificationStatus: defaultVerificationStatus(provider),
    lastVerifiedAt: null,
    lastError: null,
    lastLatencyMs: null,
    lastSuccessAt: null,
    lastFailureAt: null,
    requestedModel: null,
    actualModel: null,
  };
}

function createDefaultPerProviderCounters(): Record<AiProviderId, AiProviderUsageCounter> {
  return {
    gemini: createEmptyCounter('gemini'),
    groq: createEmptyCounter('groq'),
    sambanova: createEmptyCounter('sambanova'),
    cloudflare: createEmptyCounter('cloudflare'),
    openrouter: createEmptyCounter('openrouter'),
  };
}

function createDefaultMeta(): Record<
  AiProviderId,
  { consecutiveFailures: number; fallbackUsageCount: number; recentErrors: string[] }
> {
  return {
    gemini: { consecutiveFailures: 0, fallbackUsageCount: 0, recentErrors: [] },
    groq: { consecutiveFailures: 0, fallbackUsageCount: 0, recentErrors: [] },
    sambanova: { consecutiveFailures: 0, fallbackUsageCount: 0, recentErrors: [] },
    cloudflare: { consecutiveFailures: 0, fallbackUsageCount: 0, recentErrors: [] },
    openrouter: { consecutiveFailures: 0, fallbackUsageCount: 0, recentErrors: [] },
  };
}

export function createDefaultAiState(): UserAiState {
  return {
    preferences: {
      aiProvider: 'gemini',
      aiModel: GEMINI_MODEL,
      routingMode: 'manual',
      allowProviderFallback: false,
      disabledProviders: [],
      providerPriorityOrder: [...DEFAULT_PROVIDER_PRIORITY_ORDER],
      allowThirdPartyProviders: true,
      freeOnlyMode: true,
      monthlySpendLimitUsd: 0,
      updatedAt: null,
    },
    usage: {
      provider: 'gemini',
      model: GEMINI_MODEL,
      routingMode: 'manual',
      freeOnlyMode: true,
      allowThirdPartyProviders: true,
      providerPriorityOrder: [...DEFAULT_PROVIDER_PRIORITY_ORDER],
      requestsToday: 0,
      estimatedInputTokens: 0,
      estimatedOutputTokens: 0,
      neuronsUsedToday: 0,
      neuronsDailyLimit: CLOUDFLARE_DAILY_FREE_NEURONS_LIMIT,
      quotaLabel: 'Quota information unavailable',
      estimatedSpendUsdMonth: 0,
      monthlySpendLimitUsd: 0,
      fallbackUsedCount: 0,
      lastError: null,
    },
    perProvider: createDefaultPerProviderCounters(),
    providerMeta: createDefaultMeta(),
    diagnosticLogs: [],
    utcDayKey: currentUtcDayKey(),
  };
}

export function refreshQuotaWindowsAndCooldowns(state: UserAiState, now = new Date()): void {
  const nowMs = now.getTime();
  const today = currentUtcDayKey(now);

  if (state.utcDayKey !== today) {
    state.utcDayKey = today;
    state.usage.requestsToday = 0;
    state.usage.neuronsUsedToday = 0;
    for (const id of ALLOWED_AI_PROVIDERS) {
      const c = state.perProvider[id];
      const def = PROVIDER_DEFINITIONS[id];
      c.requestsToday = 0;
      if (id === 'cloudflare') {
        c.neuronsUsedToday = 0;
        c.rateLimitResetAt = nextUtcMidnightIso(now);
        c.quotaLabel = `0 / ${CLOUDFLARE_DAILY_FREE_NEURONS_LIMIT.toLocaleString()} Neurons today (UTC)`;
        if (c.cooldownReason?.toLowerCase().includes('neuron')) {
          c.cooldownUntil = null;
          c.cooldownReason = null;
          c.verificationStatus = isProviderConfigured(id) ? 'verified' : 'unverified';
        }
      } else if (def.resetWindowRule === 'daily_utc') {
        c.rateLimitResetAt = nextUtcMidnightIso(now);
        if (c.verificationStatus === 'quota_exhausted') {
          c.cooldownUntil = null;
          c.cooldownReason = null;
          c.verificationStatus = isProviderConfigured(id) ? 'verified' : 'unverified';
        }
      }
    }
  }

  // Auto re-enable providers whose cooldown window has expired
  for (const id of ALLOWED_AI_PROVIDERS) {
    const c = state.perProvider[id];
    const configured = isProviderConfigured(id);
    if (c.cooldownUntil) {
      const untilMs = new Date(c.cooldownUntil).getTime();
      if (Number.isFinite(untilMs) && nowMs >= untilMs) {
        c.cooldownUntil = null;
        c.cooldownReason = null;
        if (c.verificationStatus === 'quota_exhausted') {
          c.verificationStatus = configured
            ? PROVIDER_DEFINITIONS[id].starterQuotaOnly
              ? 'starter_quota'
              : 'verified'
            : 'unverified';
        }
        state.providerMeta[id].consecutiveFailures = 0;
      }
    } else if (!configured && c.verificationStatus !== 'unverified') {
      c.verificationStatus = 'unverified';
    } else if (
      configured &&
      !PROVIDER_DEFINITIONS[id].requiresVerificationForAutoRouting &&
      c.verificationStatus === 'unverified'
    ) {
      c.verificationStatus = 'verified';
    }
  }
}

export function getOrCreateUserAiState(uid: string): UserAiState {
  let entry = userAiStore.get(uid);
  if (!entry) {
    if (userAiStore.size >= 500) {
      const oldest = userAiStore.keys().next().value;
      if (oldest) userAiStore.delete(oldest);
    }
    entry = createDefaultAiState();
    userAiStore.set(uid, entry);
  }
  refreshQuotaWindowsAndCooldowns(entry);
  return entry;
}

export function replaceUserAiState(uid: string, state: UserAiState): void {
  userAiStore.set(uid, structuredClone(state));
}

export function resetProviderStoreForTests(uid?: string): void {
  if (uid) {
    userAiStore.delete(uid);
    userQuotaLocks.delete(uid);
  } else {
    userAiStore.clear();
    userQuotaLocks.clear();
  }
}

export function isProviderInCooldown(uid: string, provider: AiProviderId, now = new Date()): {
  inCooldown: boolean;
  cooldownUntil: string | null;
  reason: string | null;
} {
  const state = getOrCreateUserAiState(uid);
  refreshQuotaWindowsAndCooldowns(state, now);
  const c = state.perProvider[provider];
  if (!c.cooldownUntil) {
    return { inCooldown: false, cooldownUntil: null, reason: null };
  }
  const untilMs = new Date(c.cooldownUntil).getTime();
  if (Number.isFinite(untilMs) && now.getTime() < untilMs) {
    return {
      inCooldown: true,
      cooldownUntil: c.cooldownUntil,
      reason: c.cooldownReason,
    };
  }
  return { inCooldown: false, cooldownUntil: null, reason: null };
}

export function markProviderCooldown(params: {
  uid: string;
  provider: AiProviderId;
  reason: string;
  cooldownUntil?: string | null;
  exhausted?: boolean;
  billingUnavailable?: boolean;
}): void {
  const state = getOrCreateUserAiState(params.uid);
  const c = state.perProvider[params.provider];
  const def = PROVIDER_DEFINITIONS[params.provider];
  const fallbackCooldown =
    def.resetWindowRule === 'daily_utc'
      ? nextUtcMidnightIso()
      : new Date(Date.now() + 60_000).toISOString();
  const resolvedUntil = params.cooldownUntil ?? fallbackCooldown;
  c.cooldownUntil = resolvedUntil;
  c.cooldownReason = params.reason.slice(0, 220);
  c.rateLimitResetAt = resolvedUntil;
  if (params.billingUnavailable) {
    c.verificationStatus = 'unavailable';
  } else if (params.exhausted !== false) {
    c.verificationStatus = 'quota_exhausted';
    c.requestsRemaining = 0;
    c.rateLimitRemainingRequests = 0;
  }
}

export function markProviderVerification(params: {
  uid: string;
  provider: AiProviderId;
  status: AiProviderVerificationStatus;
  verifiedAt?: string | null;
  quotaLabel?: string;
  requestsLimit?: number | null;
  requestsRemaining?: number | null;
  rateLimitRemainingRequests?: number | null;
  rateLimitRemainingTokens?: number | null;
  rateLimitResetAt?: string | null;
}): void {
  const state = getOrCreateUserAiState(params.uid);
  const c = state.perProvider[params.provider];
  c.verificationStatus = params.status;
  c.lastVerifiedAt = params.verifiedAt ?? new Date().toISOString();
  if (params.status === 'verified' || params.status === 'starter_quota') {
    c.cooldownUntil = null;
    c.cooldownReason = null;
    c.lastError = null;
    state.providerMeta[params.provider].consecutiveFailures = 0;
  }
  if (params.quotaLabel) c.quotaLabel = params.quotaLabel;
  if (params.requestsLimit !== undefined) c.requestsLimit = params.requestsLimit;
  if (params.requestsRemaining !== undefined) c.requestsRemaining = params.requestsRemaining;
  if (params.rateLimitRemainingRequests !== undefined) {
    c.rateLimitRemainingRequests = params.rateLimitRemainingRequests;
  }
  if (params.rateLimitRemainingTokens !== undefined) {
    c.rateLimitRemainingTokens = params.rateLimitRemainingTokens;
  }
  if (params.rateLimitResetAt !== undefined) {
    c.rateLimitResetAt = params.rateLimitResetAt;
  }
}

export function estimateCloudflareNeurons(
  model: string,
  inputTokens: number,
  outputTokens: number,
): number {
  const is70B = model.includes('70b') || model.includes('32b');
  const perThousand = is70B ? 22 : 6;
  return Math.max(1, Math.ceil(((inputTokens + outputTokens * 2) / 1000) * perThousand));
}

export function isProviderAutoRoutingEligible(
  id: AiProviderId,
  prefs: AiProviderPreferences,
  counter: AiProviderUsageCounter,
): boolean {
  if (!isProviderConfigured(id)) return false;
  if (prefs.disabledProviders.includes(id)) return false;
  if (!prefs.allowThirdPartyProviders && id !== 'gemini') return false;
  const def = PROVIDER_DEFINITIONS[id];
  if (def.requiresVerificationForAutoRouting) {
    if (counter.verificationStatus !== 'verified' && counter.verificationStatus !== 'starter_quota') {
      return false;
    }
  }
  if (
    counter.verificationStatus === 'unavailable' ||
    counter.verificationStatus === 'quota_exhausted'
  ) {
    return false;
  }
  if (counter.cooldownUntil) {
    const ms = new Date(counter.cooldownUntil).getTime();
    if (Number.isFinite(ms) && ms > Date.now()) {
      return false;
    }
  }
  if (id === 'cloudflare' && (counter.neuronsUsedToday ?? 0) >= CLOUDFLARE_DAILY_FREE_NEURONS_LIMIT) {
    return false;
  }
  return true;
}

export function computeEligibilityStatus(
  id: AiProviderId,
  configured: boolean,
  counter: AiProviderUsageCounter,
): AiProviderEligibilityStatus {
  if (!configured) return 'not_configured';
  if (counter.verificationStatus === 'unavailable') {
    return counter.cooldownReason?.toLowerCase().includes('billing') ||
      counter.cooldownReason?.toLowerCase().includes('credit') ||
      counter.cooldownReason?.toLowerCase().includes('paid')
      ? 'paid_blocked'
      : 'unavailable';
  }
  if (counter.verificationStatus === 'quota_exhausted') {
    return 'quota_exhausted';
  }
  if (counter.cooldownUntil) {
    const ms = new Date(counter.cooldownUntil).getTime();
    if (Number.isFinite(ms) && ms > Date.now()) {
      return 'quota_exhausted';
    }
  }
  if (id === 'cloudflare' && (counter.neuronsUsedToday ?? 0) >= CLOUDFLARE_DAILY_FREE_NEURONS_LIMIT) {
    return 'quota_exhausted';
  }
  if (PROVIDER_DEFINITIONS[id].starterQuotaOnly) {
    return 'starter_quota';
  }
  if (id === 'cloudflare' || id === 'openrouter' || id === 'groq' || id === 'sambanova') {
    return counter.verificationStatus === 'verified' ? 'free_limited' : 'unavailable';
  }
  return 'free_verified';
}

export function buildHealthState(
  id: AiProviderId,
  prefs: AiProviderPreferences,
  counter: AiProviderUsageCounter,
  meta: { consecutiveFailures: number; fallbackUsageCount: number; recentErrors: string[] },
): AiProviderHealthState {
  const configured = isProviderConfigured(id);
  const enabled = !prefs.disabledProviders.includes(id);
  const eligibilityStatus = computeEligibilityStatus(id, configured, counter);
  const inCooldown = Boolean(
    counter.cooldownUntil && new Date(counter.cooldownUntil).getTime() > Date.now(),
  );
  const available =
    configured &&
    enabled &&
    !inCooldown &&
    eligibilityStatus !== 'unavailable' &&
    eligibilityStatus !== 'paid_blocked' &&
    eligibilityStatus !== 'quota_exhausted';

  const quota: AiProviderQuotaStatus = {
    requestsToday: counter.requestsToday,
    requestsLimit: counter.requestsLimit,
    requestsRemaining: counter.requestsRemaining,
    estimatedInputTokens: counter.estimatedInputTokens,
    estimatedOutputTokens: counter.estimatedOutputTokens,
    neuronsUsedToday: counter.neuronsUsedToday,
    neuronsDailyLimit: counter.neuronsDailyLimit,
    rateLimitRemainingRequests: counter.rateLimitRemainingRequests,
    rateLimitRemainingTokens: counter.rateLimitRemainingTokens,
    rateLimitResetAt: counter.rateLimitResetAt,
    resetWindowRule: counter.resetWindowRule,
    quotaLabel: counter.quotaLabel || 'Quota information unavailable',
  };

  return {
    providerId: id,
    configured,
    available,
    enabled,
    eligibilityStatus,
    verificationStatus: counter.verificationStatus,
    lastVerifiedAt: counter.lastVerifiedAt,
    cooldownUntil: counter.cooldownUntil,
    cooldownReason: counter.cooldownReason,
    consecutiveFailures: meta.consecutiveFailures,
    fallbackUsageCount: meta.fallbackUsageCount,
    recentErrors: [...meta.recentErrors],
    lastSuccessAt: counter.lastSuccessAt,
    lastFailureAt: counter.lastFailureAt,
    lastError: counter.lastError,
    lastLatencyMs: counter.lastLatencyMs,
    requestedModel: counter.requestedModel,
    actualModel: counter.actualModel,
    quota,
  };
}

export function getProviderCatalog(uid?: string): AiProviderCatalogEntry[] {
  const state = uid ? getOrCreateUserAiState(uid) : null;
  const prefs = state?.preferences ?? createDefaultAiState().preferences;

  const order = normalizeProviderPriorityOrder(prefs.providerPriorityOrder);
  return order.map((id) => {
    const def = PROVIDER_DEFINITIONS[id];
    const counter = state?.perProvider[id] ?? createEmptyCounter(id);
    const meta = state?.providerMeta[id] ?? {
      consecutiveFailures: 0,
      fallbackUsageCount: 0,
      recentErrors: [],
    };
    const health = buildHealthState(id, prefs, counter, meta);
    return {
      id: def.id,
      displayName: def.displayName,
      configured: health.configured,
      enabled: health.enabled,
      keyConfiguredLabel: def.keyLabel,
      billingTier: def.billingTier,
      eligibilityStatus: health.eligibilityStatus,
      verificationStatus: counter.verificationStatus,
      lastVerifiedAt: counter.lastVerifiedAt,
      cooldownUntil: counter.cooldownUntil,
      cooldownReason: counter.cooldownReason,
      supportsFreeTier: def.supportsFreeTier,
      starterQuotaOnly: def.starterQuotaOnly,
      autoRoutingEligible: isProviderAutoRoutingEligible(id, prefs, counter),
      pricingDisclosure: def.pricingDisclosure,
      rateLimitDisclosure: def.rateLimitDisclosure,
      privacyDisclosure: def.privacyDisclosure,
      capabilities: { ...def.capabilities },
      defaultModel: def.defaultModel,
      models: def.models.map((m) => ({ ...m })),
      health,
    };
  });
}

export function getUserAiPreferences(uid: string): AiProviderPreferences {
  const prefs = getOrCreateUserAiState(uid).preferences;
  return {
    ...prefs,
    disabledProviders: [...prefs.disabledProviders],
    providerPriorityOrder: [...prefs.providerPriorityOrder],
  };
}

export function getUserAiUsage(uid: string): AiProviderUsageSummary {
  const state = getOrCreateUserAiState(uid);
  const byProvider: Partial<Record<AiProviderId, AiProviderUsageCounter>> = {};
  for (const id of ALLOWED_AI_PROVIDERS) {
    byProvider[id] = { ...state.perProvider[id] };
  }
  const activeCounter = state.perProvider[state.preferences.aiProvider];
  return {
    ...state.usage,
    routingMode: state.preferences.routingMode,
    allowThirdPartyProviders: state.preferences.allowThirdPartyProviders,
    providerPriorityOrder: [...state.preferences.providerPriorityOrder],
    freeOnlyMode: true,
    monthlySpendLimitUsd: 0,
    neuronsUsedToday: state.perProvider.cloudflare.neuronsUsedToday,
    neuronsDailyLimit: CLOUDFLARE_DAILY_FREE_NEURONS_LIMIT,
    quotaLabel: activeCounter.quotaLabel || 'Quota information unavailable',
    byProvider,
  };
}

export function recordRoutingDiagnostic(
  uid: string | undefined,
  entry: Omit<AiRoutingDiagnosticEntry, 'id' | 'timestamp'>,
): void {
  if (!uid) return;
  const state = getOrCreateUserAiState(uid);
  const full: AiRoutingDiagnosticEntry = {
    ...entry,
    id: `diag_${Date.now()}_${Math.random().toString(36).slice(2, 7)}`,
    timestamp: new Date().toISOString(),
  };
  state.diagnosticLogs = [full, ...state.diagnosticLogs].slice(0, MAX_DIAGNOSTIC_LOGS);
}

export function getRoutingDiagnostics(uid: string): AiRoutingDiagnosticEntry[] {
  const state = getOrCreateUserAiState(uid);
  return state.diagnosticLogs.map((d) => ({ ...d }));
}

export function recordProviderUsage(params: {
  uid: string;
  provider: AiProviderId;
  model: string;
  requestedModel?: string | null;
  inputTokens: number;
  outputTokens: number;
  latencyMs?: number;
  fallbackTriggered?: boolean;
  headerMeta?: {
    requestsLimit?: number | null;
    rateLimitRemainingRequests?: number | null;
    rateLimitRemainingTokens?: number | null;
    rateLimitResetAt?: string | null;
    quotaLabel?: string | null;
  };
  explicitNeuronsUsed?: number | null;
}): number {
  const state = getOrCreateUserAiState(params.uid);
  const counter = state.perProvider[params.provider];
  const meta = state.providerMeta[params.provider];
  const def = PROVIDER_DEFINITIONS[params.provider];
  const now = new Date().toISOString();
  const inTok = Math.max(0, Math.round(params.inputTokens));
  const outTok = Math.max(0, Math.round(params.outputTokens));

  counter.requestsToday += 1;
  counter.estimatedInputTokens += inTok;
  counter.estimatedOutputTokens += outTok;
  counter.lastSuccessAt = now;
  counter.lastVerifiedAt = counter.lastVerifiedAt ?? now;
  counter.lastError = null;
  counter.cooldownUntil = null;
  counter.cooldownReason = null;
  counter.verificationStatus = def.starterQuotaOnly ? 'starter_quota' : 'verified';
  counter.lastLatencyMs = params.latencyMs ?? counter.lastLatencyMs;
  counter.requestedModel = params.requestedModel ?? params.model;
  counter.actualModel = params.model;
  meta.consecutiveFailures = 0;

  if (params.fallbackTriggered) {
    meta.fallbackUsageCount += 1;
  }

  const headerMeta = params.headerMeta;
  if (headerMeta?.requestsLimit !== undefined && headerMeta.requestsLimit !== null) {
    counter.requestsLimit = headerMeta.requestsLimit;
  }
  if (headerMeta?.rateLimitRemainingRequests !== undefined && headerMeta.rateLimitRemainingRequests !== null) {
    counter.rateLimitRemainingRequests = headerMeta.rateLimitRemainingRequests;
    counter.requestsRemaining = headerMeta.rateLimitRemainingRequests;
  }
  if (headerMeta?.rateLimitRemainingTokens !== undefined && headerMeta.rateLimitRemainingTokens !== null) {
    counter.rateLimitRemainingTokens = headerMeta.rateLimitRemainingTokens;
  }
  if (headerMeta?.rateLimitResetAt !== undefined && headerMeta.rateLimitResetAt !== null) {
    counter.rateLimitResetAt = headerMeta.rateLimitResetAt;
  }

  if (params.provider === 'cloudflare') {
    const neuronsDelta =
      typeof params.explicitNeuronsUsed === 'number' && params.explicitNeuronsUsed >= 0
        ? Math.round(params.explicitNeuronsUsed)
        : estimateCloudflareNeurons(params.model, inTok, outTok);
    counter.neuronsUsedToday = (counter.neuronsUsedToday ?? 0) + neuronsDelta;
    counter.neuronsDailyLimit = CLOUDFLARE_DAILY_FREE_NEURONS_LIMIT;
    counter.rateLimitResetAt = counter.rateLimitResetAt ?? nextUtcMidnightIso();
    counter.quotaLabel = `${counter.neuronsUsedToday.toLocaleString()} / ${CLOUDFLARE_DAILY_FREE_NEURONS_LIMIT.toLocaleString()} Neurons today (UTC)`;
    state.usage.neuronsUsedToday = counter.neuronsUsedToday;
    if (counter.neuronsUsedToday >= CLOUDFLARE_DAILY_FREE_NEURONS_LIMIT) {
      markProviderCooldown({
        uid: params.uid,
        provider: 'cloudflare',
        reason: `Cloudflare daily free Neuron cap (${CLOUDFLARE_DAILY_FREE_NEURONS_LIMIT.toLocaleString()}) reached.`,
        cooldownUntil: nextUtcMidnightIso(),
      });
    }
  } else if (headerMeta?.quotaLabel) {
    counter.quotaLabel = headerMeta.quotaLabel;
  } else if (def.starterQuotaOnly) {
    counter.quotaLabel = `${counter.requestsToday} starter-quota call(s) tracked (provider remaining quota unavailable)`;
  } else {
    counter.quotaLabel = 'Quota information unavailable';
  }

  state.usage.provider = params.provider;
  state.usage.model = params.model;
  state.usage.requestsToday += 1;
  state.usage.estimatedInputTokens += inTok;
  state.usage.estimatedOutputTokens += outTok;
  state.usage.estimatedSpendUsdMonth = 0;
  state.usage.quotaLabel = counter.quotaLabel;
  if (params.fallbackTriggered) {
    state.usage.fallbackUsedCount += 1;
  }
  state.usage.lastError = null;
  return 0;
}

export function recordProviderFailure(
  uid: string,
  provider: AiProviderId,
  err: Error | { message: string; code?: string; statusCode?: number; cooldownUntil?: string | null },
  requestedModel?: string | null,
): void {
  const state = getOrCreateUserAiState(uid);
  const counter = state.perProvider[provider];
  const meta = state.providerMeta[provider];
  const now = new Date().toISOString();
  counter.lastFailureAt = now;
  counter.lastError = err.message;
  counter.requestedModel = requestedModel ?? counter.requestedModel;
  meta.consecutiveFailures += 1;
  meta.recentErrors = [`${now}: ${err.message}`, ...meta.recentErrors].slice(0, 8);
  state.usage.lastError = err.message;

  const code = 'code' in err ? err.code : undefined;
  const statusCode = 'statusCode' in err ? err.statusCode : undefined;
  const cooldownUntil = 'cooldownUntil' in err ? err.cooldownUntil : undefined;

  if (statusCode === 429 || code === 'QUOTA_EXCEEDED' || code === 'NEURON_LIMIT_REACHED') {
    markProviderCooldown({
      uid,
      provider,
      reason: err.message,
      cooldownUntil: cooldownUntil ?? undefined,
      exhausted: true,
    });
  } else if (code === 'PAID_MODEL_BLOCKED_FREE_ONLY' || code === 'API_KEY_INVALID') {
    markProviderCooldown({
      uid,
      provider,
      reason: err.message,
      cooldownUntil: new Date(Date.now() + 12 * 3600_000).toISOString(),
      exhausted: false,
      billingUnavailable: true,
    });
  }
}

export function applyUserAiPreferencesToState(
  state: UserAiState,
  patch: Partial<{
    aiProvider: unknown;
    aiModel: unknown;
    routingMode: unknown;
    allowProviderFallback: unknown;
    disabledProviders: unknown;
    providerPriorityOrder: unknown;
    allowThirdPartyProviders: unknown;
    freeOnlyMode: unknown;
    monthlySpendLimitUsd: unknown;
  }>,
  assertEligibleFn: (providerInput: unknown, modelId?: string | null) => void,
): AiProviderPreferences {
    aiProvider: unknown;
    aiModel: unknown;
    routingMode: unknown;
    allowProviderFallback: unknown;
    disabledProviders: unknown;
    providerPriorityOrder: unknown;
    allowThirdPartyProviders: unknown;
    freeOnlyMode: unknown;
    monthlySpendLimitUsd: unknown;
  }>,
  assertEligibleFn: (providerInput: unknown, modelId?: string | null) => void,
): AiProviderPreferences {
  const currentState = state;
  const current = currentState.preferences;

  if (patch.freeOnlyMode === false) {
    throw new ProviderServiceError(
      'Paid API mode cannot be enabled. Strict Free-Only API Policy is active.',
      403,
      'PAID_MODE_DISABLED',
      current.aiProvider,
      false,
    );
  }

  let nextProvider = current.aiProvider;
  if (patch.aiProvider !== undefined) {
    if (typeof patch.aiProvider !== 'string') {
      throw new ProviderServiceError(
        'Invalid AI provider value.',
        400,
        'INVALID_PROVIDER',
        current.aiProvider,
        false,
      );
    }
    const normalized = patch.aiProvider.trim().toLowerCase();
    if (normalized === 'xai-grok') {
      throw new ProviderServiceError(
        'xAI Grok is paid-only (no free tier) and is excluded under Free-Only API Policy.',
        403,
        'PAID_MODEL_BLOCKED_FREE_ONLY',
        current.aiProvider,
        false,
      );
    }
    if (!ALLOWED_AI_PROVIDERS.includes(normalized as AiProviderId)) {
      throw new ProviderServiceError(
        `Invalid AI provider. Allowed free providers: ${ALLOWED_AI_PROVIDERS.join(', ')}.`,
        400,
        'INVALID_PROVIDER',
        current.aiProvider,
        false,
      );
    }
    nextProvider = normalized as AiProviderId;
  }

  const def = PROVIDER_DEFINITIONS[nextProvider];
  let nextModel = nextProvider !== current.aiProvider ? def.defaultModel : current.aiModel;
  if (patch.aiModel !== undefined) {
    if (typeof patch.aiModel !== 'string' || !patch.aiModel.trim()) {
      throw new ProviderServiceError(
        'aiModel must be a non-empty string.',
        400,
        'INVALID_MODEL',
        nextProvider,
        false,
      );
    }
    const candidate = patch.aiModel.trim().slice(0, 120);
    assertEligibleFn(nextProvider, candidate);
    nextModel = candidate;
  } else if (!def.models.some((m) => m.id === nextModel)) {
    nextModel = def.defaultModel;
  }

  let nextRoutingMode: AiRoutingMode = current.routingMode;
  if (patch.routingMode !== undefined) {
    if (patch.routingMode !== 'manual' && patch.routingMode !== 'automatic_free') {
      throw new ProviderServiceError(
        'routingMode must be "manual" or "automatic_free".',
        400,
        'INVALID_PREFERENCE',
        nextProvider,
        false,
      );
    }
    nextRoutingMode = patch.routingMode;
  }

  let nextFallback = current.allowProviderFallback;
  if (patch.allowProviderFallback !== undefined) {
    if (typeof patch.allowProviderFallback !== 'boolean') {
      throw new ProviderServiceError(
        'allowProviderFallback must be a boolean.',
        400,
        'INVALID_PREFERENCE',
        nextProvider,
        false,
      );
    }
    nextFallback = patch.allowProviderFallback;
  }

  let nextDisabled = current.disabledProviders;
  if (patch.disabledProviders !== undefined) {
    if (!Array.isArray(patch.disabledProviders)) {
      throw new ProviderServiceError(
        'disabledProviders must be an array of free provider IDs.',
        400,
        'INVALID_PREFERENCE',
        nextProvider,
        false,
      );
    }
    nextDisabled = Array.from(
      new Set(
        patch.disabledProviders
          .filter((item): item is string => typeof item === 'string')
          .map((item) => item.trim().toLowerCase())
          .filter((item): item is AiProviderId =>
            (ALLOWED_AI_PROVIDERS as ReadonlyArray<string>).includes(item),
          ),
      ),
    );
  }

  let nextPriorityOrder = current.providerPriorityOrder;
  if (patch.providerPriorityOrder !== undefined) {
    if (!Array.isArray(patch.providerPriorityOrder)) {
      throw new ProviderServiceError(
        'providerPriorityOrder must be an array of free provider IDs.',
        400,
        'INVALID_PREFERENCE',
        nextProvider,
        false,
      );
    }
    nextPriorityOrder = normalizeProviderPriorityOrder(patch.providerPriorityOrder);
  }

  let nextAllowThirdParty = current.allowThirdPartyProviders;
  if (patch.allowThirdPartyProviders !== undefined) {
    if (typeof patch.allowThirdPartyProviders !== 'boolean') {
      throw new ProviderServiceError(
        'allowThirdPartyProviders must be a boolean.',
        400,
        'INVALID_PREFERENCE',
        nextProvider,
        false,
      );
    }
    nextAllowThirdParty = patch.allowThirdPartyProviders;
  }

  if (patch.monthlySpendLimitUsd !== undefined) {
    if (
      typeof patch.monthlySpendLimitUsd !== 'number' ||
      Number.isNaN(patch.monthlySpendLimitUsd) ||
      patch.monthlySpendLimitUsd < 0 ||
      patch.monthlySpendLimitUsd > 500
    ) {
      throw new ProviderServiceError(
        'monthlySpendLimitUsd must be 0 under Free-Only API Policy.',
        400,
        'INVALID_SPEND_CAP',
        nextProvider,
        false,
      );
    }
    if (patch.monthlySpendLimitUsd > 0) {
      throw new ProviderServiceError(
        'Paid spend limits above $0.00 are disabled under Free-Only API Policy.',
        403,
        'PAID_MODE_DISABLED',
        nextProvider,
        false,
      );
    }
  }

  const updated: AiProviderPreferences = {
    aiProvider: nextProvider,
    aiModel: nextModel,
    routingMode: nextRoutingMode,
    allowProviderFallback: nextFallback,
    disabledProviders: nextDisabled,
    providerPriorityOrder: nextPriorityOrder,
    allowThirdPartyProviders: nextAllowThirdParty,
    freeOnlyMode: true,
    monthlySpendLimitUsd: 0,
    updatedAt: new Date().toISOString(),
  };
  currentState.preferences = updated;
  currentState.usage.provider = nextProvider;
  state.usage.model = nextModel;
  state.usage.routingMode = nextRoutingMode;
  state.usage.allowThirdPartyProviders = nextAllowThirdParty;
  state.usage.providerPriorityOrder = [...nextPriorityOrder];
  state.usage.freeOnlyMode = true;
  state.usage.monthlySpendLimitUsd = 0;

  return {
    ...updated,
    disabledProviders: [...updated.disabledProviders],
    providerPriorityOrder: [...updated.providerPriorityOrder],
  };

}

export function setUserAiPreferences(
  uid: string,
  patch: Partial<{
    aiProvider: unknown;
    aiModel: unknown;
    routingMode: unknown;
    allowProviderFallback: unknown;
    disabledProviders: unknown;
    providerPriorityOrder: unknown;
    allowThirdPartyProviders: unknown;
    freeOnlyMode: unknown;
    monthlySpendLimitUsd: unknown;
  }>,
  assertEligibleFn: (providerInput: unknown, modelId?: string | null) => void,
): AiProviderPreferences {
  return applyUserAiPreferencesToState(getOrCreateUserAiState(uid), patch, assertEligibleFn);
}

export function hydrateUserAiPreferencesFromPersisted(
  uid: string,
  raw: Record<string, unknown>,
  assertEligibleFn: (providerInput: unknown, modelId?: string | null) => void,
): { prefs: AiProviderPreferences; coercedFromPaid: boolean } {
  const { provider, coercedFromPaid, coercedFromRemoved } = coerceFreeAiProviderId(raw.aiProvider);
  const def = PROVIDER_DEFINITIONS[provider];
  const rawModelStr = typeof raw.aiModel === 'string' ? raw.aiModel.trim() : '';
  const candidateModel =
    rawModelStr && def.models.some((m) => m.id === rawModelStr) ? rawModelStr : def.defaultModel;

  const routingMode: AiRoutingMode =
    raw.aiRoutingMode === 'automatic_free' || raw.routingMode === 'automatic_free'
      ? 'automatic_free'
      : 'manual';

  const disabledProviders = Array.isArray(raw.disabledProviders)
    ? raw.disabledProviders
        .filter((x): x is string => typeof x === 'string')
        .map((x) => x.trim().toLowerCase())
        .filter((x): x is AiProviderId => (ALLOWED_AI_PROVIDERS as ReadonlyArray<string>).includes(x))
    : [];

  const providerPriorityOrder = normalizeProviderPriorityOrder(raw.providerPriorityOrder);
  const allowThirdPartyProviders =
    typeof raw.allowThirdPartyProviders === 'boolean' ? raw.allowThirdPartyProviders : true;

  const updated = setUserAiPreferences(
    uid,
    {
      aiProvider: provider,
      aiModel: candidateModel,
      routingMode,
      allowProviderFallback: Boolean(raw.allowProviderFallback),
      disabledProviders,
      providerPriorityOrder,
      allowThirdPartyProviders,
      freeOnlyMode: true,
      monthlySpendLimitUsd: 0,
    },
    assertEligibleFn,
  );

  if (coercedFromPaid) {
    getOrCreateUserAiState(uid).usage.lastError =
      'Legacy paid provider (xAI Grok) automatically switched to free-tier Google Gemini.';
  } else if (coercedFromRemoved) {
    getOrCreateUserAiState(uid).usage.lastError =
      'Removed legacy AI provider automatically switched to free-tier Google Gemini.';
  }

  return { prefs: updated, coercedFromPaid };
}

export const AUTO_TASK_ROUTING_ORDER: Record<AiTaskType, AiProviderId[]> = {
  general_conversation: ['gemini', 'groq', 'sambanova', 'cloudflare', 'openrouter'],
  smart_reply: ['gemini', 'groq', 'sambanova', 'cloudflare', 'openrouter'],
  summary: ['gemini', 'groq', 'sambanova', 'cloudflare', 'openrouter'],
  reasoning: ['gemini', 'groq', 'sambanova', 'openrouter', 'cloudflare'],
  classification: ['gemini', 'groq', 'cloudflare', 'sambanova', 'openrouter'],
  embeddings: ['gemini'],
};

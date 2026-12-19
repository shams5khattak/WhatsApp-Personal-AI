import {
  ALLOWED_AI_PROVIDERS,
  EXCLUDED_PAID_PROVIDERS,
  normalizeProviderPriorityOrder,
  type AiProviderCatalogEntry,
  type AiProviderEligibilityStatus,
  type AiProviderId,
  type AiProviderModelInfo,
  type AiProviderPreferences,
  type AiProviderUsageSummary,
  type AiRoutingDiagnosticEntry,
  type AiRoutingMode,
  type AiTaskType,
} from '../../src/types/system.ts';
import {
  classifyGeminiError,
  GEMINI_MODEL,
  generateContentWithFallback,
  getGeminiClient,
  sanitizeGeminiConfigForModel,
} from './geminiClient.ts';
import { detectUnsupportedLanguageOrScript, UNSUPPORTED_LANGUAGE_REPLY } from './languagePolicy.ts';
import { persistProviderFailureEvent, persistProviderUsageEvent } from './quotaEventPersistence.ts';
import {
  callOpenAiCompatibleProvider,
  classifyOpenAiCompatibleHttpError,
  discoverAndVerifyProviderAdapter,
  estimateCharsTokens,
  parseRateLimitHeaders,
  resetAdapterCachesForTests,
  streamOpenAiCompatibleProvider,
} from './providerAdapters.ts';
import {
  CLOUDFLARE_DAILY_FREE_NEURONS_LIMIT,
  PAID_GEMINI_MODELS,
  PROVIDER_DEFINITIONS,
  ProviderServiceError,
  isProviderConfigured,
  type FetchLike,
  type UnifiedChatMessage,
  type UnifiedTextResult,
  type UnifiedToolDefinition,
} from './providerDefinitions.ts';
import {
  AUTO_TASK_ROUTING_ORDER,
  computeEligibilityStatus,
  createDefaultAiState,
  getOrCreateUserAiState,
  applyUserAiPreferencesToState,
  replaceUserAiState,
  getProviderCatalog,
  getRoutingDiagnostics,
  getUserAiPreferences,
  getUserAiUsage,
  hydrateUserAiPreferencesFromPersisted as hydrateFromQuotaStore,
  isProviderAutoRoutingEligible,
  isProviderInCooldown,
  markProviderCooldown,
  markProviderVerification,
  nextUtcMidnightIso,
  recordProviderFailure,
  recordProviderUsage,
  recordRoutingDiagnostic,
  resetProviderStoreForTests,
  runWithProviderQuotaLock,
} from './quotaService.ts';

export {
  CLOUDFLARE_DAILY_FREE_NEURONS_LIMIT,
  ProviderServiceError,
  classifyOpenAiCompatibleHttpError,
  getProviderCatalog,
  getRoutingDiagnostics,
  getUserAiPreferences,
  getUserAiUsage,
  isProviderConfigured,
  recordProviderFailure,
  recordProviderUsage,
  recordRoutingDiagnostic,
  resetAdapterCachesForTests,
  resetProviderStoreForTests,
  type FetchLike,
  type UnifiedChatMessage,
  type UnifiedTextResult,
  type UnifiedToolDefinition,
};

export const ALL_FREE_PROVIDERS_EXHAUSTED_MESSAGE =
  'All currently available free AI providers have reached their limits. Please try again after quota reset.';

export function getExcludedPaidProviders() {
  return [...EXCLUDED_PAID_PROVIDERS];
}

/**
 * Strict Free-Only Gate: executed BEFORE any AI call.
 * Blocks paid-only providers (e.g. xai-grok), removed providers (nvidia/cohere),
 * paid Gemini tiers, paid OpenRouter models, and non-allowlisted models.
 */
export function assertFreeOnlyEligible(providerInput: unknown, modelId?: string | null): void {
  const rawProvider = typeof providerInput === 'string' ? providerInput.trim().toLowerCase() : '';
  if (rawProvider === 'xai-grok') {
    throw new ProviderServiceError(
      'xAI Grok is paid-only with no free API tier and is permanently blocked under Free-Only API Policy.',
      403,
      'PAID_MODEL_BLOCKED_FREE_ONLY',
      'gemini',
      false,
    );
  }
  if (!ALLOWED_AI_PROVIDERS.includes(rawProvider as AiProviderId)) {
    throw new ProviderServiceError(
      `Provider "${String(providerInput)}" is not in the approved free-tier provider registry.`,
      403,
      'PAID_MODEL_BLOCKED_FREE_ONLY',
      'gemini',
      false,
    );
  }

  const provider = rawProvider as AiProviderId;
  const candidateModel = (modelId ?? '').trim();
  if (!candidateModel) return;

  const lowerModel = candidateModel.toLowerCase();
  if (provider === 'gemini' && PAID_GEMINI_MODELS.has(lowerModel)) {
    throw new ProviderServiceError(
      `Model "${candidateModel}" requires a paid Gemini API key and is blocked under Free-Only API Policy.`,
      403,
      'PAID_MODEL_BLOCKED_FREE_ONLY',
      'gemini',
      false,
    );
  }

  if (provider === 'openrouter' && candidateModel !== 'openrouter/free' && !lowerModel.endsWith(':free')) {
    throw new ProviderServiceError(
      `OpenRouter model "${candidateModel}" is not a :free model and is blocked under Free-Only API Policy.`,
      403,
      'PAID_MODEL_BLOCKED_FREE_ONLY',
      'openrouter',
      false,
    );
  }

  const def = PROVIDER_DEFINITIONS[provider];
  const matched = def.models.find((m) => m.id === candidateModel);
  if (!matched) {
    throw new ProviderServiceError(
      `Model "${candidateModel}" is not verified on the free-only allowlist for ${def.displayName}.`,
      403,
      'PAID_MODEL_BLOCKED_FREE_ONLY',
      provider,
      false,
    );
  }
  if (!matched.isFreeTierEligible || matched.inputPricePer1MUsd > 0 || matched.outputPricePer1MUsd > 0) {
    throw new ProviderServiceError(
      `Model "${candidateModel}" requires billing and is blocked under Free-Only API Policy.`,
      403,
      'PAID_MODEL_BLOCKED_FREE_ONLY',
      provider,
      false,
    );
  }
}

export function resolveModelInfo(
  provider: AiProviderId,
  requestedModel?: string | null,
): AiProviderModelInfo {
  const def = PROVIDER_DEFINITIONS[provider];
  if (requestedModel) {
    const exact = def.models.find((m) => m.id === requestedModel.trim());
    if (exact) return exact;
  }
  return def.models[0];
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
): AiProviderPreferences {
  return applyUserAiPreferencesToState(getOrCreateUserAiState(uid), patch, assertFreeOnlyEligible);
}

export function hydrateUserAiPreferencesFromPersisted(
  uid: string,
  raw: Record<string, unknown>,
): { prefs: AiProviderPreferences; coercedFromPaid: boolean } {
  return hydrateFromQuotaStore(uid, raw, assertFreeOnlyEligible);
}

export function estimateUsageCostUsd(
  _provider: AiProviderId,
  _modelId: string,
  _inputTokens: number,
  _outputTokens: number,
): number {
  return 0;
}

export function assertWithinSpendCap(uid: string, provider: string, modelId: string): void {
  assertFreeOnlyEligible(provider, modelId);
  const typedProvider = provider as AiProviderId;
  const state = getOrCreateUserAiState(uid);

  if (state.preferences.disabledProviders.includes(typedProvider)) {
    throw new ProviderServiceError(
      `${PROVIDER_DEFINITIONS[typedProvider].displayName} is currently disabled in your preferences.`,
      400,
      'PROVIDER_DISABLED',
      typedProvider,
      false,
    );
  }

  if (!state.preferences.allowThirdPartyProviders && typedProvider !== 'gemini') {
    throw new ProviderServiceError(
      `Third-party AI processing is disabled in Privacy Settings. Enable Third-Party AI Processing or switch to Google Gemini.`,
      403,
      'THIRD_PARTY_PROCESSING_DISABLED',
      typedProvider,
      false,
    );
  }

  const cooldown = isProviderInCooldown(uid, typedProvider);
  if (cooldown.inCooldown) {
    throw new ProviderServiceError(
      `${PROVIDER_DEFINITIONS[typedProvider].displayName} is in quota cooldown until ${cooldown.cooldownUntil}.`,
      429,
      'QUOTA_EXCEEDED',
      typedProvider,
      true,
      cooldown.cooldownUntil,
    );
  }

  if (typedProvider === 'cloudflare') {
    const used = state.perProvider.cloudflare.neuronsUsedToday ?? 0;
    if (used >= CLOUDFLARE_DAILY_FREE_NEURONS_LIMIT) {
      const resetAt = nextUtcMidnightIso();
      markProviderCooldown({
        uid,
        provider: 'cloudflare',
        reason: `Cloudflare Workers AI daily free cap (${CLOUDFLARE_DAILY_FREE_NEURONS_LIMIT.toLocaleString()} Neurons/day) reached.`,
        cooldownUntil: resetAt,
      });
      throw new ProviderServiceError(
        `Cloudflare Workers AI daily free cap (${CLOUDFLARE_DAILY_FREE_NEURONS_LIMIT.toLocaleString()} Neurons/day, resets 00:00 UTC) reached.`,
        429,
        'NEURON_LIMIT_REACHED',
        'cloudflare',
        true,
        resetAt,
      );
    }
  }
}

/**
 * Selects eligible free providers for the given task & requirements,
 * honoring user-defined providerPriorityOrder, cooldown windows,
 * third-party privacy consent, and SambaNova free-access verification gates.
 */
export function selectEligibleFreeProvidersForTask(params: {
  uid?: string;
  taskType?: AiTaskType;
  requiresTools?: boolean;
  requiresJson?: boolean;
  requiresStreaming?: boolean;
  explicitProvider?: AiProviderId;
  allowFallback?: boolean;
  routingMode?: AiRoutingMode;
}): AiProviderId[] {
  const prefs = params.uid ? getUserAiPreferences(params.uid) : createDefaultAiState().preferences;
  const state = params.uid ? getOrCreateUserAiState(params.uid) : null;
  const mode = params.routingMode ?? prefs.routingMode;
  const primaryProvider = params.explicitProvider ?? prefs.aiProvider;
  const allowFallback = params.allowFallback ?? prefs.allowProviderFallback;
  const taskType = params.taskType ?? 'general_conversation';

  const userOrder = normalizeProviderPriorityOrder(prefs.providerPriorityOrder);
  const taskRanked = AUTO_TASK_ROUTING_ORDER[taskType];
  const mergedOrder = Array.from(new Set<AiProviderId>([...userOrder, ...taskRanked]));

  const isEligible = (id: AiProviderId): boolean => {
    if (prefs.disabledProviders.includes(id)) return false;
    if (!prefs.allowThirdPartyProviders && id !== 'gemini') return false;
    if (!isProviderConfigured(id)) return false;
    const def = PROVIDER_DEFINITIONS[id];
    if (params.requiresTools && !def.capabilities.toolCalling) return false;
    if (params.requiresJson && !def.capabilities.structuredJson) return false;
    if (params.requiresStreaming && !def.capabilities.streaming) return false;

    if (state) {
      const counter = state.perProvider[id];
      if (!isProviderAutoRoutingEligible(id, prefs, counter)) {
        return false;
      }
    }
    return true;
  };

  if (mode === 'manual') {
    const out: AiProviderId[] = [primaryProvider];
    if (allowFallback) {
      for (const candidate of mergedOrder) {
        if (candidate === primaryProvider) continue;
        if (isEligible(candidate)) out.push(candidate);
      }
    }
    return Array.from(new Set(out));
  }

  // Automatic Free Provider Mode: obey configured priority order (putting explicit preference first if eligible & manual-selected)
  const ordered = params.explicitProvider
    ? Array.from(new Set<AiProviderId>([primaryProvider, ...mergedOrder]))
    : mergedOrder;

  const eligible: AiProviderId[] = [];
  for (const id of ordered) {
    if (isEligible(id)) {
      eligible.push(id);
    }
  }
  return eligible;
}

function sleepMs(ms: number): Promise<void> {
  if (ms <= 0) return Promise.resolve();
  return new Promise((resolve) => setTimeout(resolve, ms));
}

function isTransientRetryableError(err: ProviderServiceError): boolean {
  return (
    err.code === 'MODEL_OVERLOADED' ||
    err.code === 'REQUEST_TIMEOUT' ||
    err.code === 'NETWORK_ERROR'
  );
}

function isQuotaOrCooldownError(err: ProviderServiceError): boolean {
  return (
    err.statusCode === 429 ||
    err.code === 'QUOTA_EXCEEDED' ||
    err.code === 'NEURON_LIMIT_REACHED' ||
    err.code === 'ALL_FREE_PROVIDERS_EXHAUSTED'
  );
}

export async function runUnifiedCompletion(params: {
  uid?: string;
  provider?: AiProviderId | string;
  model?: string;
  taskType?: AiTaskType;
  routingMode?: AiRoutingMode;
  allowFallback?: boolean;
  systemInstruction?: string;
  messages: UnifiedChatMessage[];
  jsonMode?: boolean;
  temperature?: number;
  tools?: UnifiedToolDefinition[];
  fetchImpl?: FetchLike;
  maxTransientRetries?: number;
  retryBaseDelayMs?: number;
}): Promise<UnifiedTextResult> {
  const uid = params.uid;
  const prefs = uid ? getUserAiPreferences(uid) : null;
  const rawRequestedProvider = params.provider ?? prefs?.aiProvider ?? 'gemini';

  assertFreeOnlyEligible(rawRequestedProvider, params.model);
  const selectedProvider = rawRequestedProvider as AiProviderId;
  const requestedModelInput =
    params.model ?? (selectedProvider === prefs?.aiProvider ? prefs?.aiModel : undefined);
  const selectedModel = resolveModelInfo(selectedProvider, requestedModelInput).id;
  assertFreeOnlyEligible(selectedProvider, selectedModel);

  const routingMode = params.routingMode ?? prefs?.routingMode ?? 'manual';
  const allowFallback = params.allowFallback ?? prefs?.allowProviderFallback ?? false;
  const taskType = params.taskType ?? 'general_conversation';
  const maxTransientRetries = Math.max(0, Math.min(2, params.maxTransientRetries ?? 1));
  const retryBaseDelayMs = params.retryBaseDelayMs ?? 120;

  if (prefs && !prefs.allowThirdPartyProviders && selectedProvider !== 'gemini' && routingMode === 'manual') {
    throw new ProviderServiceError(
      'Third-party AI processing is disabled in Privacy Settings. Enable Third-Party AI Processing or switch to Google Gemini.',
      403,
      'THIRD_PARTY_PROCESSING_DISABLED',
      selectedProvider,
      false,
    );
  }

  // Enforce 3-language policy on user prompt inputs before calling any external provider
  const combinedUserText = params.messages
    .filter((m) => m.role === 'user')
    .map((m) => m.content ?? '')
    .join('\n');
  if (combinedUserText && detectUnsupportedLanguageOrScript(combinedUserText).unsupported) {
    return {
      text: UNSUPPORTED_LANGUAGE_REPLY,
      providerUsed: selectedProvider,
      requestedProvider: selectedProvider,
      requestedModel: selectedModel,
      modelUsed: 'language-policy-guard',
      inputTokens: 0,
      outputTokens: 0,
      estimatedCostUsd: 0,
      fallbackTriggered: false,
      fallbackReason: null,
      toolCalls: [],
    };
  }

  const executeGeminiForModel = async (
    targetModel: string,
    isCrossProviderFallback: boolean,
    crossReason: string | null,
  ): Promise<UnifiedTextResult> => {
    const started = Date.now();
    const ai = getGeminiClient();
    const promptText = params.messages
      .map((m) => `${m.role.toUpperCase()}: ${m.content ?? ''}`)
      .join('\n\n');
    const sanitizedConfig = sanitizeGeminiConfigForModel(targetModel, {
      ...(params.systemInstruction ? { systemInstruction: params.systemInstruction } : {}),
      ...(params.temperature !== undefined ? { temperature: params.temperature } : { temperature: 0.25 }),
      ...(params.jsonMode ? { responseMimeType: 'application/json' } : {}),
    });

    const { response, modelUsed, requestedModel, fallbackReason } = await generateContentWithFallback(
      ai,
      {
        contents: promptText,
        config: sanitizedConfig,
      },
      'Gemini unified completion',
      { primaryModel: targetModel },
    );
    const text = (response.text ?? '').trim();
    const inputTokens = estimateCharsTokens(promptText);
    const outputTokens = estimateCharsTokens(text);
    const latencyMs = Date.now() - started;
    const fbTriggered = isCrossProviderFallback || modelUsed !== requestedModel;

    await runWithProviderQuotaLock(uid, async () => {
      if (uid) {
        const usageEvent = {
          uid,
          provider: 'gemini' as const,
          model: modelUsed,
          requestedModel,
          inputTokens,
          outputTokens,
          latencyMs,
          fallbackTriggered: fbTriggered,
        };
        recordProviderUsage(usageEvent);
        await persistProviderUsageEvent(usageEvent);
        recordRoutingDiagnostic(uid, {
          taskType,
          requestedProvider: selectedProvider,
          requestedModel: selectedModel,
          actualProvider: 'gemini',
          actualModel: modelUsed,
          fallbackTriggered: fbTriggered,
          fallbackReason: isCrossProviderFallback ? crossReason : fallbackReason,
          latencyMs,
          inputTokens,
          outputTokens,
          success: true,
        });
      }
    });

    return {
      text,
      providerUsed: 'gemini',
      requestedProvider: selectedProvider,
      requestedModel: isCrossProviderFallback ? selectedModel : requestedModel,
      modelUsed,
      inputTokens,
      outputTokens,
      estimatedCostUsd: 0,
      fallbackTriggered: fbTriggered,
      fallbackReason: isCrossProviderFallback ? crossReason : fallbackReason,
      toolCalls: [],
    };
  };

  if (routingMode === 'manual' && uid && !allowFallback) {
    await runWithProviderQuotaLock(uid, async () => {
      assertWithinSpendCap(uid, selectedProvider, selectedModel);
    });
  }

  let candidates = selectEligibleFreeProvidersForTask({
    uid,
    taskType,
    requiresTools: Boolean(params.tools && params.tools.length > 0),
    requiresJson: params.jsonMode,
    explicitProvider: params.provider ? selectedProvider : undefined,
    allowFallback,
    routingMode,
  });

  if (routingMode === 'automatic_free' && candidates.length === 0) {
    // Check if third-party lock blocked everything else and Gemini itself is configured/available or in cooldown
    if (prefs && !prefs.allowThirdPartyProviders && !isProviderConfigured('gemini')) {
      throw new ProviderServiceError(
        'Third-party AI processing is disabled and primary Google Gemini is not configured.',
        403,
        'THIRD_PARTY_PROCESSING_DISABLED',
        'gemini',
        false,
      );
    }
    throw new ProviderServiceError(
      ALL_FREE_PROVIDERS_EXHAUSTED_MESSAGE,
      429,
      'ALL_FREE_PROVIDERS_EXHAUSTED',
      selectedProvider,
      false,
    );
  }

  const allMessages: UnifiedChatMessage[] = params.systemInstruction
    ? [{ role: 'system', content: params.systemInstruction }, ...params.messages]
    : [...params.messages];

  let lastErr: ProviderServiceError | null = null;
  let failureReasonSummary: string | null = null;
  let quotaErrorCount = 0;

  for (let i = 0; i < candidates.length; i++) {
    const candidateProvider = candidates[i];
    const isPrimaryCandidate = candidateProvider === selectedProvider;
    const candidateModel = isPrimaryCandidate
      ? selectedModel
      : PROVIDER_DEFINITIONS[candidateProvider].defaultModel;

    // Pre-flight atomic guard under per-UID lock
    try {
      if (uid) {
        await runWithProviderQuotaLock(uid, async () => {
          assertWithinSpendCap(uid, candidateProvider, candidateModel);
        });
      }
    } catch (preErr) {
      const providerErr =
        preErr instanceof ProviderServiceError
          ? preErr
          : new ProviderServiceError('Provider unavailable', 503, 'UPSTREAM_ERROR', candidateProvider, false);
      lastErr = providerErr;
      if (isQuotaOrCooldownError(providerErr)) {
        quotaErrorCount += 1;
      }
      if (!failureReasonSummary) {
        failureReasonSummary = `${PROVIDER_DEFINITIONS[candidateProvider].displayName} skipped (${providerErr.code}).`;
      }
      const canContinue =
        routingMode === 'automatic_free' ||
        (allowFallback && providerErr.code !== 'THIRD_PARTY_PROCESSING_DISABLED');
      if (!canContinue || i === candidates.length - 1) {
        if ((routingMode === 'automatic_free' || allowFallback) && quotaErrorCount > 0) {
          throw new ProviderServiceError(
            ALL_FREE_PROVIDERS_EXHAUSTED_MESSAGE,
            429,
            'ALL_FREE_PROVIDERS_EXHAUSTED',
            selectedProvider,
            false,
          );
        }
        throw providerErr;
      }
      continue;
    }

    let attempt = 0;
    while (attempt <= maxTransientRetries) {
      const started = Date.now();
      try {
        if (candidateProvider === 'gemini') {
          try {
            return await executeGeminiForModel(
              candidateModel,
              candidateProvider !== selectedProvider,
              failureReasonSummary,
            );
          } catch (err) {
            const classified = classifyGeminiError(err);
            throw new ProviderServiceError(
              classified.message,
              classified.statusCode,
              classified.code,
              'gemini',
              classified.statusCode === 429 ||
                classified.statusCode >= 503 ||
                classified.statusCode === 504,
            );
          }
        }

        const res = await callOpenAiCompatibleProvider({
          provider: candidateProvider,
          model: candidateModel,
          messages: allMessages,
          tools: params.tools,
          jsonMode: params.jsonMode,
          temperature: params.temperature,
          fetchImpl: params.fetchImpl,
        });

        const latencyMs = Date.now() - started;
        const isCrossFallback = candidateProvider !== selectedProvider;
        const headerMeta = parseRateLimitHeaders(candidateProvider, res.headers);

        await runWithProviderQuotaLock(uid, async () => {
          if (uid) {
            const usageEvent = {
              uid,
              provider: candidateProvider,
              model: candidateModel,
              requestedModel: selectedModel,
              inputTokens: res.inputTokens,
              outputTokens: res.outputTokens,
              latencyMs,
              fallbackTriggered: isCrossFallback,
              headerMeta,
            };
            recordProviderUsage(usageEvent);
            await persistProviderUsageEvent(usageEvent);
            recordRoutingDiagnostic(uid, {
              taskType,
              requestedProvider: selectedProvider,
              requestedModel: selectedModel,
              actualProvider: candidateProvider,
              actualModel: candidateModel,
              fallbackTriggered: isCrossFallback,
              fallbackReason: isCrossFallback ? failureReasonSummary : null,
              latencyMs,
              inputTokens: res.inputTokens,
              outputTokens: res.outputTokens,
              success: true,
            });
          }
        });

        return {
          text: res.text,
          providerUsed: candidateProvider,
          requestedProvider: selectedProvider,
          requestedModel: selectedModel,
          modelUsed: candidateModel,
          inputTokens: res.inputTokens,
          outputTokens: res.outputTokens,
          estimatedCostUsd: 0,
          fallbackTriggered: isCrossFallback,
          fallbackReason: isCrossFallback ? failureReasonSummary : null,
          toolCalls: res.toolCalls,
        };
      } catch (err) {
        const providerErr =
          err instanceof ProviderServiceError
            ? err
            : new ProviderServiceError(
                err instanceof Error ? err.message : 'Provider call failed.',
                502,
                'UPSTREAM_ERROR',
                candidateProvider,
                false,
              );

        // Retry ONLY transient 5xx / timeout / network errors (never 401/403/400/429/404)
        if (isTransientRetryableError(providerErr) && attempt < maxTransientRetries) {
          attempt += 1;
          await sleepMs(retryBaseDelayMs * Math.pow(2, attempt - 1));
          continue;
        }

        lastErr = providerErr;
        if (isQuotaOrCooldownError(providerErr)) {
          quotaErrorCount += 1;
        }
        if (!failureReasonSummary) {
          failureReasonSummary = `${PROVIDER_DEFINITIONS[candidateProvider].displayName} (${candidateModel}) failed (${providerErr.code}); switched to free fallback.`;
        }

        await runWithProviderQuotaLock(uid, async () => {
          if (uid) {
            recordProviderFailure(uid, candidateProvider, providerErr, candidateModel);
            await persistProviderFailureEvent({
              uid,
              provider: candidateProvider,
              message: providerErr.message,
              code: providerErr.code,
              statusCode: providerErr.statusCode,
              cooldownUntil: providerErr.cooldownUntil,
              requestedModel: candidateModel,
            });
            recordRoutingDiagnostic(uid, {
              taskType,
              requestedProvider: selectedProvider,
              requestedModel: selectedModel,
              actualProvider: candidateProvider,
              actualModel: candidateModel,
              fallbackTriggered: candidateProvider !== selectedProvider,
              fallbackReason: failureReasonSummary,
              latencyMs: Date.now() - started,
              inputTokens: 0,
              outputTokens: 0,
              success: false,
              errorCode: providerErr.code,
              errorSummary: providerErr.message.slice(0, 180),
            });
          }
        });

        // Invalid key or policy violations fail fast in manual mode unless auto-routing across other providers
        const canSwitchProvider =
          routingMode === 'automatic_free' || (allowFallback && providerErr.retryable);
        if (!canSwitchProvider || i === candidates.length - 1) {
          if ((routingMode === 'automatic_free' || allowFallback) && quotaErrorCount > 0 && candidates.length > 0 && quotaErrorCount >= candidates.length) {
            throw new ProviderServiceError(
              ALL_FREE_PROVIDERS_EXHAUSTED_MESSAGE,
              429,
              'ALL_FREE_PROVIDERS_EXHAUSTED',
              selectedProvider,
              false,
            );
          }
          throw providerErr;
        }
        break;
      }
    }
  }

  if (quotaErrorCount > 0) {
    throw new ProviderServiceError(
      ALL_FREE_PROVIDERS_EXHAUSTED_MESSAGE,
      429,
      'ALL_FREE_PROVIDERS_EXHAUSTED',
      selectedProvider,
      false,
    );
  }

  throw (
    lastErr ??
    new ProviderServiceError(
      'No eligible free AI provider available.',
      503,
      'UPSTREAM_ERROR',
      selectedProvider,
      false,
    )
  );
}

export async function runUnifiedStreamingCompletion(params: {
  uid?: string;
  provider?: AiProviderId | string;
  model?: string;
  taskType?: AiTaskType;
  routingMode?: AiRoutingMode;
  allowFallback?: boolean;
  systemInstruction?: string;
  messages: UnifiedChatMessage[];
  temperature?: number;
  tools?: UnifiedToolDefinition[];
  onDelta: (delta: string) => void;
  fetchImpl?: FetchLike;
}): Promise<UnifiedTextResult> {
  const uid = params.uid;
  const prefs = uid ? getUserAiPreferences(uid) : null;
  const rawRequestedProvider = params.provider ?? prefs?.aiProvider ?? 'gemini';

  assertFreeOnlyEligible(rawRequestedProvider, params.model);
  const selectedProvider = rawRequestedProvider as AiProviderId;
  const requestedModelInput =
    params.model ?? (selectedProvider === prefs?.aiProvider ? prefs?.aiModel : undefined);
  const selectedModel = resolveModelInfo(selectedProvider, requestedModelInput).id;
  assertFreeOnlyEligible(selectedProvider, selectedModel);

  const routingMode = params.routingMode ?? prefs?.routingMode ?? 'manual';
  const allowFallback = params.allowFallback ?? prefs?.allowProviderFallback ?? false;

  if (selectedProvider === 'gemini' && routingMode === 'manual') {
    throw new ProviderServiceError(
      'Direct Gemini streaming should use assistantEngine native function streaming.',
      400,
      'USE_GEMINI_NATIVE_STREAM',
      'gemini',
      false,
    );
  }

  if (uid) {
    await runWithProviderQuotaLock(uid, async () => {
      assertWithinSpendCap(uid, selectedProvider, selectedModel);
    });
  }

  const allMessages: UnifiedChatMessage[] = params.systemInstruction
    ? [{ role: 'system', content: params.systemInstruction }, ...params.messages]
    : [...params.messages];

  const started = Date.now();
  try {
    if (selectedProvider === 'gemini') {
      const single = await runUnifiedCompletion({
        uid,
        provider: selectedProvider,
        model: selectedModel,
        taskType: params.taskType,
        routingMode,
        allowFallback,
        systemInstruction: params.systemInstruction,
        messages: params.messages,
        temperature: params.temperature,
        tools: params.tools,
        fetchImpl: params.fetchImpl,
      });
      if (single.text) params.onDelta(single.text);
      return single;
    }

    const streamed = await streamOpenAiCompatibleProvider({
      provider: selectedProvider,
      model: selectedModel,
      messages: allMessages,
      tools: params.tools,
      temperature: params.temperature,
      onDelta: params.onDelta,
      fetchImpl: params.fetchImpl,
    });
    const latencyMs = Date.now() - started;
    const headerMeta = parseRateLimitHeaders(selectedProvider, streamed.headers);

    await runWithProviderQuotaLock(uid, async () => {
      if (uid) {
        const usageEvent = {
          uid,
          provider: selectedProvider,
          model: selectedModel,
          requestedModel: selectedModel,
          inputTokens: streamed.inputTokens,
          outputTokens: streamed.outputTokens,
          latencyMs,
          fallbackTriggered: false,
          headerMeta,
        };
        recordProviderUsage(usageEvent);
        await persistProviderUsageEvent(usageEvent);
        recordRoutingDiagnostic(uid, {
          taskType: params.taskType ?? 'general_conversation',
          requestedProvider: selectedProvider,
          requestedModel: selectedModel,
          actualProvider: selectedProvider,
          actualModel: selectedModel,
          fallbackTriggered: false,
          fallbackReason: null,
          latencyMs,
          inputTokens: streamed.inputTokens,
          outputTokens: streamed.outputTokens,
          success: true,
        });
      }
    });

    return {
      text: streamed.text,
      providerUsed: selectedProvider,
      requestedProvider: selectedProvider,
      requestedModel: selectedModel,
      modelUsed: selectedModel,
      inputTokens: streamed.inputTokens,
      outputTokens: streamed.outputTokens,
      estimatedCostUsd: 0,
      fallbackTriggered: false,
      fallbackReason: null,
      toolCalls: streamed.toolCalls,
    };
  } catch (err) {
    const providerErr =
      err instanceof ProviderServiceError
        ? err
        : new ProviderServiceError(
            err instanceof Error ? err.message : 'Streaming call failed.',
            502,
            'UPSTREAM_ERROR',
            selectedProvider,
            false,
          );
    await runWithProviderQuotaLock(uid, async () => {
      if (uid) {
        recordProviderFailure(uid, selectedProvider, providerErr, selectedModel);
        await persistProviderFailureEvent({
          uid,
          provider: selectedProvider,
          message: providerErr.message,
          code: providerErr.code,
          statusCode: providerErr.statusCode,
          cooldownUntil: providerErr.cooldownUntil,
          requestedModel: selectedModel,
        });
      }
    });

    const candidates = selectEligibleFreeProvidersForTask({
      uid,
      taskType: params.taskType,
      requiresTools: Boolean(params.tools && params.tools.length > 0),
      explicitProvider: selectedProvider,
      allowFallback,
      routingMode,
    }).filter((id) => id !== selectedProvider);

    const canSwitch = routingMode === 'automatic_free' || (allowFallback && providerErr.retryable);
    if (!canSwitch || candidates.length === 0) {
      if ((routingMode === 'automatic_free' || allowFallback) && isQuotaOrCooldownError(providerErr)) {
        throw new ProviderServiceError(
          ALL_FREE_PROVIDERS_EXHAUSTED_MESSAGE,
          429,
          'ALL_FREE_PROVIDERS_EXHAUSTED',
          selectedProvider,
          false,
        );
      }
      throw providerErr;
    }

    const fallbackProvider = candidates[0];
    const fallbackResult = await runUnifiedCompletion({
      uid,
      provider: fallbackProvider,
      model: PROVIDER_DEFINITIONS[fallbackProvider].defaultModel,
      routingMode: 'manual',
      allowFallback: false,
      systemInstruction: params.systemInstruction,
      messages: params.messages,
      temperature: params.temperature,
      tools: params.tools,
      fetchImpl: params.fetchImpl,
    });
    if (fallbackResult.text) {
      params.onDelta(fallbackResult.text);
    }
    return {
      ...fallbackResult,
      requestedProvider: selectedProvider,
      requestedModel: selectedModel,
      fallbackTriggered: true,
      fallbackReason: `${PROVIDER_DEFINITIONS[selectedProvider].displayName} failed (${providerErr.code}); switched to free fallback ${PROVIDER_DEFINITIONS[fallbackProvider].displayName}.`,
    };
  }
}

export async function discoverAndVerifyProvider(params: {
  uid: string;
  providerId: string;
  fetchImpl?: FetchLike;
}): Promise<{
  ok: boolean;
  providerId: AiProviderId;
  configured: boolean;
  available: boolean;
  eligibilityStatus: AiProviderEligibilityStatus;
  verificationStatus: 'verified' | 'unverified' | 'unavailable' | 'starter_quota' | 'quota_exhausted';
  latencyMs: number | null;
  modelTested: string;
  discoveredModels: string[];
  quotaLabel: string;
  error: string | null;
}> {
  assertFreeOnlyEligible(params.providerId);
  const providerId = params.providerId as AiProviderId;
  const def = PROVIDER_DEFINITIONS[providerId];
  const state = getOrCreateUserAiState(params.uid);
  const counter = state.perProvider[providerId];

  if (!isProviderConfigured(providerId)) {
    return {
      ok: false,
      providerId,
      configured: false,
      available: false,
      eligibilityStatus: 'not_configured',
      verificationStatus: 'unverified',
      latencyMs: null,
      modelTested: def.defaultModel,
      discoveredModels: [],
      quotaLabel: counter.quotaLabel,
      error: `${def.displayName} is not configured (${def.envVars.join(' / ')} not set on server).`,
    };
  }

  try {
    const adapterRes = await discoverAndVerifyProviderAdapter({
      providerId,
      fetchImpl: params.fetchImpl,
    });

    await runWithProviderQuotaLock(params.uid, async () => {
      markProviderVerification({
        uid: params.uid,
        provider: providerId,
        status: adapterRes.verificationStatus,
        quotaLabel: adapterRes.quotaLabel,
        requestsLimit: adapterRes.headerMeta?.requestsLimit ?? undefined,
        requestsRemaining: adapterRes.headerMeta?.rateLimitRemainingRequests ?? undefined,
        rateLimitRemainingRequests: adapterRes.headerMeta?.rateLimitRemainingRequests ?? undefined,
        rateLimitRemainingTokens: adapterRes.headerMeta?.rateLimitRemainingTokens ?? undefined,
        rateLimitResetAt: adapterRes.headerMeta?.rateLimitResetAt ?? undefined,
      });
      counter.lastSuccessAt = new Date().toISOString();
      counter.lastLatencyMs = adapterRes.latencyMs;
      counter.requestedModel = adapterRes.modelTested;
      counter.actualModel = adapterRes.modelTested;
    });

    return {
      ok: true,
      providerId,
      configured: true,
      available: true,
      eligibilityStatus: computeEligibilityStatus(providerId, true, counter),
      verificationStatus: counter.verificationStatus,
      latencyMs: adapterRes.latencyMs,
      modelTested: adapterRes.modelTested,
      discoveredModels: adapterRes.discoveredModels,
      quotaLabel: counter.quotaLabel,
      error: null,
    };
  } catch (err) {
    const providerErr =
      err instanceof ProviderServiceError
        ? err
        : err instanceof Error
          ? new ProviderServiceError(err.message, 502, 'UPSTREAM_ERROR', providerId, false)
          : new ProviderServiceError('Connection test failed.', 502, 'UPSTREAM_ERROR', providerId, false);

    await runWithProviderQuotaLock(params.uid, async () => {
      recordProviderFailure(params.uid, providerId, providerErr, def.defaultModel);
      await persistProviderFailureEvent({
        uid: params.uid,
        provider: providerId,
        message: providerErr.message,
        code: providerErr.code,
        statusCode: providerErr.statusCode,
        cooldownUntil: providerErr.cooldownUntil,
        requestedModel: def.defaultModel,
      });
      if (providerErr.code === 'PAID_MODEL_BLOCKED_FREE_ONLY' || providerErr.code === 'API_KEY_INVALID') {
        counter.verificationStatus = 'unavailable';
      }
    });

    return {
      ok: false,
      providerId,
      configured: true,
      available: false,
      eligibilityStatus: computeEligibilityStatus(providerId, true, counter),
      verificationStatus: counter.verificationStatus,
      latencyMs: null,
      modelTested: def.defaultModel,
      discoveredModels: [],
      quotaLabel: counter.quotaLabel,
      error: providerErr.message,
    };
  }
}

export const testProviderConnection = discoverAndVerifyProvider;

export function buildUnifiedToolDefinitionsFromGeminiDeclarations(
  declarations: ReadonlyArray<{ name?: string; description?: string; parameters?: unknown }>,
): UnifiedToolDefinition[] {
  return declarations
    .filter((d): d is { name: string; description?: string; parameters?: unknown } => Boolean(d.name))
    .map((d) => ({
      name: d.name,
      description: d.description ?? '',
      parameters: convertGeminiSchemaToJsonSchema(d.parameters),
    }));
}

function convertGeminiSchemaToJsonSchema(node: unknown): Record<string, unknown> {
  if (!node || typeof node !== 'object') return { type: 'object', properties: {} };
  const obj = node as Record<string, unknown>;
  const out: Record<string, unknown> = {};

  if (typeof obj.type === 'string') {
    out.type = obj.type.toLowerCase();
  }
  if (typeof obj.description === 'string') {
    out.description = obj.description;
  }
  if (Array.isArray(obj.enum)) {
    out.enum = obj.enum;
  }
  if (Array.isArray(obj.required)) {
    out.required = obj.required;
  }
  if (obj.properties && typeof obj.properties === 'object') {
    const nextProps: Record<string, unknown> = {};
    for (const [k, v] of Object.entries(obj.properties as Record<string, unknown>)) {
      nextProps[k] = convertGeminiSchemaToJsonSchema(v);
    }
    out.properties = nextProps;
  }
  if (obj.items && typeof obj.items === 'object') {
    out.items = convertGeminiSchemaToJsonSchema(obj.items);
  }
  return out;
}

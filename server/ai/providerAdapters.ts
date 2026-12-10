import { type AiProviderId, type AiProviderVerificationStatus } from '../../src/types/system.ts';
import {
  GEMINI_MODEL,
  generateContentWithFallback,
  getGeminiClient,
} from './geminiClient.ts';
import {
  PROVIDER_DEFINITIONS,
  ProviderServiceError,
  getProviderApiKey,
  getProviderChatEndpoint,
  isProviderConfigured,
  type FetchLike,
  type UnifiedChatMessage,
  type UnifiedToolDefinition,
} from './providerDefinitions.ts';
import { nextUtcMidnightIso } from './quotaService.ts';

interface OpenRouterPricingRecord {
  id: string;
  promptUsd: number;
  completionUsd: number;
}

const OPENROUTER_PRICING_TTL_MS = 5 * 60_000;
let openRouterPricingCache: {
  fetchedAt: number;
  models: Map<string, OpenRouterPricingRecord>;
} | null = null;

export function resetAdapterCachesForTests(): void {
  openRouterPricingCache = null;
}

export function estimateCharsTokens(text: string): number {
  return Math.max(1, Math.ceil(text.length / 4));
}

export function buildOpenAiToolsPayload(tools?: UnifiedToolDefinition[]) {
  if (!tools || tools.length === 0) return undefined;
  return tools.map((t) => ({
    type: 'function' as const,
    function: {
      name: t.name,
      description: t.description,
      parameters: t.parameters,
    },
  }));
}

function parseResetDurationToIso(raw: string | null): string | null {
  if (!raw) return null;
  const trimmed = raw.trim();
  if (!trimmed) return null;

  // Numeric seconds (e.g. Retry-After: 45 or x-ratelimit-reset: 15)
  if (/^\d+(\.\d+)?$/.test(trimmed)) {
    const secs = Number(trimmed);
    if (secs > 1_600_000_000) {
      return new Date(secs * 1000).toISOString();
    }
    return new Date(Date.now() + Math.max(1, Math.ceil(secs)) * 1000).toISOString();
  }

  // Compound durations like "1m30s", "12s", "500ms"
  const match = trimmed.match(/^(?:(\d+)h)?(?:(\d+)m)?(?:(\d+(?:\.\d+)?)s)?(?:(\d+)ms)?$/i);
  if (match && (match[1] || match[2] || match[3] || match[4])) {
    const h = Number(match[1] ?? 0);
    const m = Number(match[2] ?? 0);
    const s = Number(match[3] ?? 0);
    const ms = Number(match[4] ?? 0);
    const totalMs = Math.max(1000, h * 3600_000 + m * 60_000 + s * 1000 + ms);
    return new Date(Date.now() + totalMs).toISOString();
  }

  const parsedDate = new Date(trimmed);
  if (!Number.isNaN(parsedDate.getTime())) {
    return parsedDate.toISOString();
  }
  return trimmed.slice(0, 48);
}

export function parseRateLimitHeaders(
  provider: AiProviderId,
  headers: Headers | undefined,
): {
  requestsLimit: number | null;
  rateLimitRemainingRequests: number | null;
  rateLimitRemainingTokens: number | null;
  rateLimitResetAt: string | null;
  quotaLabel: string | null;
} {
  if (!headers) {
    return {
      requestsLimit: null,
      rateLimitRemainingRequests: null,
      rateLimitRemainingTokens: null,
      rateLimitResetAt: null,
      quotaLabel: null,
    };
  }
  const limitReqRaw =
    headers.get('x-ratelimit-limit-requests') ??
    headers.get('x-ratelimit-limit') ??
    headers.get('ratelimit-limit');
  const remReqRaw =
    headers.get('x-ratelimit-remaining-requests') ??
    headers.get('x-ratelimit-remaining') ??
    headers.get('ratelimit-remaining');
  const remTokRaw =
    headers.get('x-ratelimit-remaining-tokens') ??
    headers.get('x-ratelimit-remaining-token');
  const resetRaw =
    headers.get('retry-after') ??
    headers.get('x-ratelimit-reset-requests') ??
    headers.get('x-ratelimit-reset');

  const requestsLimit =
    limitReqRaw !== null && Number.isFinite(Number(limitReqRaw)) ? Number(limitReqRaw) : null;
  const remReq =
    remReqRaw !== null && Number.isFinite(Number(remReqRaw)) ? Number(remReqRaw) : null;
  const remTok =
    remTokRaw !== null && Number.isFinite(Number(remTokRaw)) ? Number(remTokRaw) : null;
  const resetAt = parseResetDurationToIso(resetRaw);

  const parts: string[] = [];
  if (remReq !== null) {
    parts.push(
      requestsLimit !== null
        ? `${remReq} / ${requestsLimit} req remaining`
        : `${remReq} req remaining`,
    );
  }
  if (remTok !== null) parts.push(`${remTok.toLocaleString()} tokens remaining`);

  return {
    requestsLimit,
    rateLimitRemainingRequests: remReq,
    rateLimitRemainingTokens: remTok,
    rateLimitResetAt:
      resetAt ??
      (PROVIDER_DEFINITIONS[provider].resetWindowRule === 'daily_utc' ? nextUtcMidnightIso() : null),
    quotaLabel: parts.length > 0 ? parts.join(' · ') : null,
  };
}

export function classifyOpenAiCompatibleHttpError(
  provider: AiProviderId,
  status: number,
  bodyText: string,
  headers?: Headers,
): ProviderServiceError {
  const def = PROVIDER_DEFINITIONS[provider];
  const lower = bodyText.toLowerCase();
  const headerMeta = parseRateLimitHeaders(provider, headers);
  const cooldownUntil = headerMeta.rateLimitResetAt;

  if (
    status === 401 ||
    status === 403 ||
    lower.includes('invalid api key') ||
    lower.includes('invalid_api_key') ||
    lower.includes('unauthorized') ||
    lower.includes('authentication')
  ) {
    return new ProviderServiceError(
      `${def.displayName} rejected server credentials (${def.envVars.join(' / ')}). Verify the secret in Settings > Secrets.`,
      502,
      'API_KEY_INVALID',
      provider,
      false,
    );
  }
  if (
    status === 402 ||
    lower.includes('insufficient_quota') ||
    lower.includes('arrearage') ||
    lower.includes('free quota exhausted') ||
    lower.includes('credits') ||
    lower.includes('payment required') ||
    lower.includes('billing')
  ) {
    return new ProviderServiceError(
      `${def.displayName} requires paid billing/credits or exhausted its free starter quota; blocked under Free-Only API Policy.`,
      403,
      'PAID_MODEL_BLOCKED_FREE_ONLY',
      provider,
      true,
      cooldownUntil,
    );
  }
  if (status === 404 || lower.includes('model_not_found') || lower.includes('does not exist')) {
    return new ProviderServiceError(
      `Requested free model on ${def.displayName} was not found or is unavailable.`,
      502,
      'MODEL_UNAVAILABLE',
      provider,
      false,
    );
  }
  if (status === 400) {
    return new ProviderServiceError(
      `${def.displayName} rejected the request parameters (HTTP 400).`,
      400,
      'BAD_REQUEST',
      provider,
      false,
    );
  }
  if (
    status === 429 ||
    lower.includes('rate limit') ||
    lower.includes('rate_limit') ||
    lower.includes('quota') ||
    lower.includes('too many requests')
  ) {
    return new ProviderServiceError(
      `${def.displayName} free-tier rate limit or quota reached. Rotating to another free provider or waiting for reset.`,
      429,
      'QUOTA_EXCEEDED',
      provider,
      true,
      cooldownUntil ?? new Date(Date.now() + 60_000).toISOString(),
    );
  }
  if (status >= 500) {
    return new ProviderServiceError(
      `${def.displayName} is temporarily unavailable (HTTP ${status}).`,
      503,
      'MODEL_OVERLOADED',
      provider,
      true,
    );
  }
  return new ProviderServiceError(
    `${def.displayName} returned HTTP ${status}.`,
    502,
    'UPSTREAM_ERROR',
    provider,
    false,
  );
}

export async function fetchOpenRouterPricingCatalog(params: {
  apiKey: string;
  fetchImpl?: FetchLike;
  forceRefresh?: boolean;
}): Promise<Map<string, OpenRouterPricingRecord>> {
  const { apiKey, fetchImpl = fetch, forceRefresh = false } = params;
  if (
    !forceRefresh &&
    openRouterPricingCache &&
    Date.now() - openRouterPricingCache.fetchedAt < OPENROUTER_PRICING_TTL_MS
  ) {
    return openRouterPricingCache.models;
  }

  const controller = new AbortController();
  const timer = setTimeout(() => controller.abort(), 8_000);
  try {
    const res = await fetchImpl('https://openrouter.ai/api/v1/models', {
      method: 'GET',
      headers: {
        Authorization: `Bearer ${apiKey}`,
      },
      signal: controller.signal,
    });
    if (!res.ok) {
      throw classifyOpenAiCompatibleHttpError(
        'openrouter',
        res.status,
        await res.text().catch(() => ''),
        res.headers,
      );
    }
    const body = (await res.json()) as {
      data?: Array<{
        id?: string;
        pricing?: { prompt?: string | number; completion?: string | number };
      }>;
    };
    const models = new Map<string, OpenRouterPricingRecord>();
    for (const item of body.data ?? []) {
      if (!item.id) continue;
      const promptUsd = Number(item.pricing?.prompt ?? '0');
      const completionUsd = Number(item.pricing?.completion ?? '0');
      models.set(item.id, {
        id: item.id,
        promptUsd: Number.isFinite(promptUsd) ? promptUsd : 1,
        completionUsd: Number.isFinite(completionUsd) ? completionUsd : 1,
      });
    }
    openRouterPricingCache = {
      fetchedAt: Date.now(),
      models,
    };
    return models;
  } finally {
    clearTimeout(timer);
  }
}

export async function verifyOpenRouterModelIsZeroCost(params: {
  model: string;
  apiKey: string;
  fetchImpl?: FetchLike;
}): Promise<void> {
  const { model, apiKey, fetchImpl } = params;
  if (model !== 'openrouter/free' && !model.toLowerCase().endsWith(':free')) {
    throw new ProviderServiceError(
      `OpenRouter model "${model}" is not a :free model and is blocked under Free-Only API Policy.`,
      403,
      'PAID_MODEL_BLOCKED_FREE_ONLY',
      'openrouter',
      false,
    );
  }
  try {
    const pricingMap = await fetchOpenRouterPricingCatalog({ apiKey, fetchImpl });
    if (pricingMap.size > 0 && pricingMap.has(model)) {
      const rec = pricingMap.get(model)!;
      if (rec.promptUsd > 0 || rec.completionUsd > 0) {
        throw new ProviderServiceError(
          `OpenRouter model "${model}" reports non-zero pricing ($${rec.promptUsd}/$${rec.completionUsd}) and is blocked under Free-Only API Policy.`,
          403,
          'PAID_MODEL_BLOCKED_FREE_ONLY',
          'openrouter',
          false,
        );
      }
    }
  } catch (err) {
    if (err instanceof ProviderServiceError && err.code === 'PAID_MODEL_BLOCKED_FREE_ONLY') {
      throw err;
    }
    // Live /models catalog check is best-effort when OpenRouter static suffix & allowlist already enforce :free
  }
}

export async function callOpenAiCompatibleProvider(params: {
  provider: Exclude<AiProviderId, 'gemini'>;
  model: string;
  messages: UnifiedChatMessage[];
  tools?: UnifiedToolDefinition[];
  jsonMode?: boolean;
  temperature?: number;
  maxTokens?: number;
  fetchImpl?: FetchLike;
}): Promise<{
  text: string;
  toolCalls: Array<{ id: string; name: string; args: Record<string, unknown> }>;
  inputTokens: number;
  outputTokens: number;
  headers: Headers;
}> {
  const {
    provider,
    model,
    messages,
    tools,
    jsonMode = false,
    temperature = 0.25,
    maxTokens,
  } = params;
  const fetchFn = params.fetchImpl ?? fetch;
  const def = PROVIDER_DEFINITIONS[provider];
  const apiKey = getProviderApiKey(provider);

  if (!apiKey) {
    throw new ProviderServiceError(
      `${def.displayName} is not configured (${def.envVars.join(' / ')} missing on server).`,
      503,
      'PROVIDER_KEY_MISSING',
      provider,
      true,
    );
  }

  if (provider === 'openrouter') {
    await verifyOpenRouterModelIsZeroCost({
      model,
      apiKey,
      fetchImpl: fetchFn,
    });
  }

  const endpointUrl = getProviderChatEndpoint(provider);
  const headers: Record<string, string> = {
    'Content-Type': 'application/json',
    Authorization: `Bearer ${apiKey}`,
  };
  if (provider === 'openrouter') {
    const appUrl = process.env.APP_URL?.trim();
    if (appUrl && appUrl !== 'MY_APP_URL') {
      headers['HTTP-Referer'] = appUrl;
    }
    headers['X-Title'] = 'WhatsApp Personal AI';
  }

  const payload: Record<string, unknown> = {
    model,
    messages,
    temperature,
    stream: false,
  };
  if (typeof maxTokens === 'number' && maxTokens > 0) {
    payload.max_tokens = Math.floor(maxTokens);
  }
  if (jsonMode && def.capabilities.structuredJson) {
    payload.response_format = { type: 'json_object' };
  }
  const openAiTools = def.capabilities.toolCalling ? buildOpenAiToolsPayload(tools) : undefined;
  if (openAiTools) {
    payload.tools = openAiTools;
    payload.tool_choice = 'auto';
  }

  const controller = new AbortController();
  const timer = setTimeout(() => controller.abort(), 16_000);
  try {
    const res = await fetchFn(endpointUrl, {
      method: 'POST',
      headers,
      body: JSON.stringify(payload),
      signal: controller.signal,
    });

    if (!res.ok) {
      const errText = await res.text().catch(() => '');
      throw classifyOpenAiCompatibleHttpError(provider, res.status, errText, res.headers);
    }

    const data = (await res.json()) as {
      choices?: Array<{
        message?: {
          content?: string | null;
          tool_calls?: Array<{
            id?: string;
            function?: { name?: string; arguments?: string };
          }>;
        };
      }>;
      usage?: { prompt_tokens?: number; completion_tokens?: number };
    };

    const msg = data.choices?.[0]?.message;
    const text = typeof msg?.content === 'string' ? msg.content.trim() : '';
    const rawToolCalls = Array.isArray(msg?.tool_calls) ? msg.tool_calls : [];
    const parsedCalls: Array<{ id: string; name: string; args: Record<string, unknown> }> = [];

    for (const tc of rawToolCalls) {
      const name = tc.function?.name;
      if (!name) continue;
      let args: Record<string, unknown> = {};
      if (typeof tc.function?.arguments === 'string' && tc.function.arguments.trim()) {
        try {
          const obj = JSON.parse(tc.function.arguments) as unknown;
          if (obj && typeof obj === 'object' && !Array.isArray(obj)) {
            args = obj as Record<string, unknown>;
          }
        } catch {
          args = {};
        }
      }
      parsedCalls.push({
        id: tc.id || `call_${parsedCalls.length + 1}`,
        name,
        args,
      });
    }

    const promptChars = messages.reduce((acc, m) => acc + (m.content?.length ?? 0), 0);
    return {
      text,
      toolCalls: parsedCalls,
      inputTokens: data.usage?.prompt_tokens ?? estimateCharsTokens(String(promptChars)),
      outputTokens: data.usage?.completion_tokens ?? estimateCharsTokens(text),
      headers: res.headers,
    };
  } catch (err) {
    if (err instanceof ProviderServiceError) throw err;
    if (err instanceof Error && err.name === 'AbortError') {
      throw new ProviderServiceError(
        `${def.displayName} request timed out.`,
        504,
        'REQUEST_TIMEOUT',
        provider,
        true,
      );
    }
    throw new ProviderServiceError(
      `Network error connecting to ${def.displayName}.`,
      503,
      'NETWORK_ERROR',
      provider,
      true,
    );
  } finally {
    clearTimeout(timer);
  }
}

export async function streamOpenAiCompatibleProvider(params: {
  provider: Exclude<AiProviderId, 'gemini'>;
  model: string;
  messages: UnifiedChatMessage[];
  tools?: UnifiedToolDefinition[];
  temperature?: number;
  onDelta: (delta: string) => void;
  fetchImpl?: FetchLike;
}): Promise<{
  text: string;
  toolCalls: Array<{ id: string; name: string; args: Record<string, unknown> }>;
  inputTokens: number;
  outputTokens: number;
  headers: Headers;
}> {
  const { provider, model, messages, tools, temperature = 0.25, onDelta } = params;
  const fetchFn = params.fetchImpl ?? fetch;
  const def = PROVIDER_DEFINITIONS[provider];
  const apiKey = getProviderApiKey(provider);

  if (!apiKey) {
    throw new ProviderServiceError(
      `${def.displayName} is not configured (${def.envVars.join(' / ')} missing on server).`,
      503,
      'PROVIDER_KEY_MISSING',
      provider,
      true,
    );
  }

  if (provider === 'openrouter') {
    await verifyOpenRouterModelIsZeroCost({
      model,
      apiKey,
      fetchImpl: fetchFn,
    });
  }

  const endpointUrl = getProviderChatEndpoint(provider);
  const headers: Record<string, string> = {
    'Content-Type': 'application/json',
    Authorization: `Bearer ${apiKey}`,
  };
  if (provider === 'openrouter') {
    const appUrl = process.env.APP_URL?.trim();
    if (appUrl && appUrl !== 'MY_APP_URL') headers['HTTP-Referer'] = appUrl;
    headers['X-Title'] = 'WhatsApp Personal AI';
  }

  const payload: Record<string, unknown> = {
    model,
    messages,
    temperature,
    stream: true,
  };
  const openAiTools = def.capabilities.toolCalling ? buildOpenAiToolsPayload(tools) : undefined;
  if (openAiTools) {
    payload.tools = openAiTools;
    payload.tool_choice = 'auto';
  }

  const controller = new AbortController();
  const timer = setTimeout(() => controller.abort(), 20_000);
  try {
    const res = await fetchFn(endpointUrl, {
      method: 'POST',
      headers,
      body: JSON.stringify(payload),
      signal: controller.signal,
    });

    if (!res.ok || !res.body) {
      const errText = await res.text().catch(() => '');
      throw classifyOpenAiCompatibleHttpError(provider, res.status, errText, res.headers);
    }

    const reader = res.body.getReader();
    const decoder = new TextDecoder();
    let buffer = '';
    let fullText = '';
    const toolAcc = new Map<number, { id: string; name: string; argsJson: string }>();

    while (true) {
      const { value, done } = await reader.read();
      if (done) break;
      buffer += decoder.decode(value, { stream: true });
      const lines = buffer.split('\n');
      buffer = lines.pop() ?? '';

      for (const rawLine of lines) {
        const line = rawLine.trim();
        if (!line.startsWith('data:')) continue;
        const dataStr = line.slice(5).trim();
        if (!dataStr || dataStr === '[DONE]') continue;
        try {
          const parsed = JSON.parse(dataStr) as {
            choices?: Array<{
              delta?: {
                content?: string | null;
                tool_calls?: Array<{
                  index?: number;
                  id?: string;
                  function?: { name?: string; arguments?: string };
                }>;
              };
            }>;
          };
          const delta = parsed.choices?.[0]?.delta;
          if (typeof delta?.content === 'string' && delta.content) {
            fullText += delta.content;
            onDelta(delta.content);
          }
          if (Array.isArray(delta?.tool_calls)) {
            for (const tc of delta.tool_calls) {
              const idx = tc.index ?? 0;
              const prev = toolAcc.get(idx) ?? {
                id: tc.id || `call_${idx + 1}`,
                name: '',
                argsJson: '',
              };
              if (tc.id) prev.id = tc.id;
              if (tc.function?.name) prev.name += tc.function.name;
              if (tc.function?.arguments) prev.argsJson += tc.function.arguments;
              toolAcc.set(idx, prev);
            }
          }
        } catch {
          // Ignore malformed SSE keepalive chunk
        }
      }
    }

    const parsedCalls: Array<{ id: string; name: string; args: Record<string, unknown> }> = [];
    for (const tc of toolAcc.values()) {
      if (!tc.name) continue;
      let args: Record<string, unknown> = {};
      try {
        const obj = JSON.parse(tc.argsJson || '{}') as unknown;
        if (obj && typeof obj === 'object' && !Array.isArray(obj)) {
          args = obj as Record<string, unknown>;
        }
      } catch {
        args = {};
      }
      parsedCalls.push({ id: tc.id, name: tc.name, args });
    }

    const promptChars = messages.reduce((acc, m) => acc + (m.content?.length ?? 0), 0);
    return {
      text: fullText.trim(),
      toolCalls: parsedCalls,
      inputTokens: estimateCharsTokens(String(promptChars)),
      outputTokens: estimateCharsTokens(fullText),
      headers: res.headers,
    };
  } catch (err) {
    if (err instanceof ProviderServiceError) throw err;
    if (err instanceof Error && err.name === 'AbortError') {
      throw new ProviderServiceError(
        `${def.displayName} streaming timed out.`,
        504,
        'REQUEST_TIMEOUT',
        provider,
        true,
      );
    }
    throw new ProviderServiceError(
      `Network error streaming from ${def.displayName}.`,
      503,
      'NETWORK_ERROR',
      provider,
      true,
    );
  } finally {
    clearTimeout(timer);
  }
}

export async function discoverAndVerifyProviderAdapter(params: {
  providerId: AiProviderId;
  fetchImpl?: FetchLike;
}): Promise<{
  ok: boolean;
  verificationStatus: AiProviderVerificationStatus;
  latencyMs: number;
  modelTested: string;
  discoveredModels: string[];
  quotaLabel: string;
  headerMeta?: ReturnType<typeof parseRateLimitHeaders>;
  error: string | null;
}> {
  const { providerId, fetchImpl = fetch } = params;
  const def = PROVIDER_DEFINITIONS[providerId];

  if (!isProviderConfigured(providerId)) {
    return {
      ok: false,
      verificationStatus: 'unverified',
      latencyMs: 0,
      modelTested: def.defaultModel,
      discoveredModels: [],
      quotaLabel: 'Quota information unavailable',
      error: `${def.displayName} is not configured (${def.envVars.join(' / ')} not set on server).`,
    };
  }

  const started = Date.now();
  if (providerId === 'gemini') {
    const ai = getGeminiClient();
    const { modelUsed } = await generateContentWithFallback(
      ai,
      { contents: 'Reply with OK.' },
      'Gemini connection check',
      { primaryModel: GEMINI_MODEL, allowFallback: false, maxRetries: 0 },
    );
    return {
      ok: true,
      verificationStatus: 'verified',
      latencyMs: Date.now() - started,
      modelTested: modelUsed,
      discoveredModels: def.models.map((m) => m.id),
      quotaLabel: 'Quota information unavailable',
      error: null,
    };
  }

  const apiKey = getProviderApiKey(providerId)!;
  const accountId = process.env.CLOUDFLARE_ACCOUNT_ID?.trim() || null;
  const url = def.healthCheckUrl ? def.healthCheckUrl(accountId) : def.endpointUrl;
  const controller = new AbortController();
  const timer = setTimeout(() => controller.abort(), 10_000);
  let res: Response;
  try {
    res = await fetchImpl(url, {
      method: 'GET',
      headers: { Authorization: `Bearer ${apiKey}` },
      signal: controller.signal,
    });
  } finally {
    clearTimeout(timer);
  }

  if (!res.ok) {
    const body = await res.text().catch(() => '');
    throw classifyOpenAiCompatibleHttpError(providerId, res.status, body, res.headers);
  }

  const headerMeta = parseRateLimitHeaders(providerId, res.headers);
  let discoveredModels: string[] = [];
  let quotaLabel = headerMeta.quotaLabel || 'Quota information unavailable';

  if (providerId === 'openrouter') {
    const keyInfo = (await res.json().catch(() => null)) as {
      data?: { is_free_tier?: boolean; limit_remaining?: number | null };
    } | null;
    const pricingMap = await fetchOpenRouterPricingCatalog({
      apiKey,
      fetchImpl,
      forceRefresh: true,
    });
    discoveredModels = Array.from(pricingMap.values())
      .filter((m) => m.promptUsd === 0 && m.completionUsd === 0)
      .map((m) => m.id)
      .slice(0, 25);
    const rem = keyInfo?.data?.limit_remaining;
    quotaLabel =
      typeof rem === 'number'
        ? `OpenRouter key verified (limit remaining: ${rem})`
        : 'OpenRouter free-tier key verified (20 RPM · 50–1,000 RPD)';
  } else {
    const modelsJson = (await res.json().catch(() => null)) as {
      data?: Array<{ id?: string }>;
      result?: Array<{ name?: string; id?: string }>;
    } | null;
    if (Array.isArray(modelsJson?.data)) {
      discoveredModels = modelsJson.data.map((m) => m.id || '').filter(Boolean).slice(0, 25);
    } else if (Array.isArray(modelsJson?.result)) {
      discoveredModels = modelsJson.result
        .map((m) => m.name || m.id || '')
        .filter(Boolean)
        .slice(0, 25);
    }
  }

  // For SambaNova Cloud, run a minimal zero-cost probe to verify actual free inference access without paid billing (402)
  if (providerId === 'sambanova') {
    const probeRes = await callOpenAiCompatibleProvider({
      provider: providerId,
      model: def.defaultModel,
      messages: [{ role: 'user', content: 'Reply OK' }],
      temperature: 0,
      maxTokens: 4,
      fetchImpl,
    });
    const probeMeta = parseRateLimitHeaders(providerId, probeRes.headers);
    if (probeMeta.quotaLabel) {
      quotaLabel = probeMeta.quotaLabel;
    } else {
      quotaLabel = 'SambaNova free tier verified active';
    }
    return {
      ok: true,
      verificationStatus: 'verified',
      latencyMs: Date.now() - started,
      modelTested: def.defaultModel,
      discoveredModels,
      quotaLabel,
      headerMeta: probeMeta.quotaLabel ? probeMeta : headerMeta,
      error: null,
    };
  }

  return {
    ok: true,
    verificationStatus: 'verified',
    latencyMs: Date.now() - started,
    modelTested: def.defaultModel,
    discoveredModels,
    quotaLabel,
    headerMeta,
    error: null,
  };
}

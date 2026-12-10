import {
  GoogleGenAI,
  type GenerateContentParameters,
  type GenerateContentResponse,
} from '@google/genai';

// Verified Free-Tier-Eligible @google/genai Models (never pass paid-only Gemini 4 Pro/Carbon/Neon)
export const GEMINI_MODEL = 'gemini-4-hydrogen';
export const GEMINI_FALLBACK_MODEL = 'gemini-3.1-flash-lite';
export const GEMINI_SECONDARY_FALLBACK_MODEL = 'gemini-3.5-flash-lite';
export const GEMINI_PRIMARY_TIMEOUT_MS = 12_000;
export const GEMINI_FALLBACK_TIMEOUT_MS = 15_000;
export const GEMINI_MAX_TRANSIENT_RETRIES = 2;

let cachedClient: GoogleGenAI | null = null;
let cachedKey: string | undefined;

export function isGeminiConfigured(): boolean {
  const key = process.env.GEMINI_API_KEY?.trim();
  return Boolean(key && key !== 'MY_GEMINI_API_KEY');
}

export function getGeminiClient(): GoogleGenAI {
  const key = process.env.GEMINI_API_KEY?.trim();
  if (!key || key === 'MY_GEMINI_API_KEY') {
    throw new GeminiServiceError(
      'Gemini API key is not configured on the server.',
      503,
      'API_KEY_MISSING',
    );
  }
  if (!cachedClient || cachedKey !== key) {
    cachedClient = new GoogleGenAI({
      apiKey: key,
      httpOptions: {
        headers: {
          'User-Agent': 'aistudio-build',
        },
      },
    });
    cachedKey = key;
  }
  return cachedClient;
}

export class GeminiServiceError extends Error {
  public readonly statusCode: number;
  public readonly code: string;

  constructor(message: string, statusCode: number, code: string) {
    super(message);
    this.name = 'GeminiServiceError';
    this.statusCode = statusCode;
    this.code = code;
  }
}

export async function withTimeout<T>(
  promise: Promise<T>,
  timeoutMs: number = GEMINI_FALLBACK_TIMEOUT_MS,
  operationName: string = 'AI request',
): Promise<T> {
  let timer: ReturnType<typeof setTimeout> | undefined;
  try {
    return await Promise.race([
      promise,
      new Promise<never>((_, reject) => {
        timer = setTimeout(() => {
          reject(
            new GeminiServiceError(
              `${operationName} timed out after ${Math.round(timeoutMs / 1000)} seconds. Please retry.`,
              504,
              'REQUEST_TIMEOUT',
            ),
          );
        }, timeoutMs);
      }),
    ]);
  } finally {
    if (timer) {
      clearTimeout(timer);
    }
  }
}

/**
 * Gemini 4 series rejects deprecated sampling parameters (`temperature`, `topP`, `topK`, `candidateCount`)
 * and `thinkingBudget`. Strip them cleanly when targeting `gemini-4-*`.
 */
export function sanitizeGeminiConfigForModel(
  model: string,
  config?: GenerateContentParameters['config'],
): GenerateContentParameters['config'] | undefined {
  if (!config) return undefined;
  const normalizedModel = model.trim().toLowerCase();
  if (!normalizedModel.startsWith('gemini-4')) {
    return config;
  }
  const cloned: Record<string, unknown> = { ...(config as Record<string, unknown>) };
  delete cloned.temperature;
  delete cloned.topP;
  delete cloned.topK;
  delete cloned.candidateCount;
  if (cloned.thinkingConfig && typeof cloned.thinkingConfig === 'object') {
    const tc = { ...(cloned.thinkingConfig as Record<string, unknown>) };
    delete tc.thinkingBudget;
    cloned.thinkingConfig = tc;
  }
  return cloned as GenerateContentParameters['config'];
}

function isPermanentNonRetryableError(err: unknown): boolean {
  if (err instanceof GeminiServiceError) {
    return err.code === 'API_KEY_INVALID' || err.code === 'API_KEY_MISSING';
  }
  const msg = (err instanceof Error ? err.message : String(err)).toLowerCase();
  return (
    msg.includes('api_key_invalid') ||
    msg.includes('api key not valid') ||
    msg.includes('permission_denied') ||
    msg.includes('invalid_argument') ||
    msg.includes(' 400') ||
    msg.includes('"code":400') ||
    msg.includes(' 401') ||
    msg.includes('"code":401') ||
    msg.includes(' 403') ||
    msg.includes('"code":403')
  );
}

function isTransientRetryableSameModel(err: unknown): boolean {
  if (isPermanentNonRetryableError(err)) return false;
  if (err instanceof GeminiServiceError) {
    return (
      err.code === 'REQUEST_TIMEOUT' ||
      err.code === 'MODEL_OVERLOADED' ||
      err.code === 'QUOTA_EXCEEDED' ||
      err.code === 'NETWORK_ERROR'
    );
  }
  const msg = (err instanceof Error ? err.message : String(err)).toLowerCase();
  if (msg.includes('not_found') || msg.includes('404')) {
    return false;
  }
  return (
    msg.includes('429') ||
    msg.includes('resource_exhausted') ||
    msg.includes('503') ||
    msg.includes('unavailable') ||
    msg.includes('high demand') ||
    msg.includes('overloaded') ||
    msg.includes('timed out') ||
    msg.includes('timeout') ||
    msg.includes('econnreset') ||
    msg.includes('fetch failed') ||
    msg.includes('network')
  );
}

function shouldTryFallbackModel(err: unknown): boolean {
  if (isPermanentNonRetryableError(err)) return false;
  if (err instanceof GeminiServiceError) {
    return (
      err.code === 'REQUEST_TIMEOUT' ||
      err.code === 'MODEL_OVERLOADED' ||
      err.code === 'QUOTA_EXCEEDED' ||
      err.code === 'MODEL_UNAVAILABLE' ||
      err.code === 'NETWORK_ERROR'
    );
  }
  const msg = (err instanceof Error ? err.message : String(err)).toLowerCase();
  return (
    msg.includes('503') ||
    msg.includes('unavailable') ||
    msg.includes('high demand') ||
    msg.includes('overloaded') ||
    msg.includes('timed out') ||
    msg.includes('429') ||
    msg.includes('resource_exhausted') ||
    msg.includes('quota') ||
    msg.includes('404') ||
    msg.includes('not_found') ||
    msg.includes('network') ||
    msg.includes('fetch failed')
  );
}

export function buildCandidateModels(primary: string): string[] {
  const ordered = [primary, GEMINI_FALLBACK_MODEL, GEMINI_SECONDARY_FALLBACK_MODEL];
  return Array.from(new Set(ordered.map((m) => m.trim()).filter(Boolean)));
}

function defaultSleep(ms: number): Promise<void> {
  return new Promise((resolve) => setTimeout(resolve, ms));
}

function describeFailureReason(err: unknown): string {
  if (err instanceof GeminiServiceError) return `${err.code}: ${err.message}`;
  const classified = classifyGeminiError(err);
  return `${classified.code}: ${classified.message}`;
}

export interface GeminiExecutionOptions {
  primaryModel?: string;
  allowFallback?: boolean;
  maxRetries?: number;
  baseDelayMs?: number;
  sleepFn?: (ms: number) => Promise<void>;
}

export interface GeminiExecutionMetadata {
  requestedModel: string;
  modelUsed: string;
  primaryFailureReason: string | null;
  fallbackReason: string | null;
  retryCount: number;
}

export async function generateContentWithFallback(
  ai: GoogleGenAI,
  request: Omit<GenerateContentParameters, 'model'>,
  operationName: string,
  options?: GeminiExecutionOptions,
): Promise<GeminiExecutionMetadata & { response: GenerateContentResponse }> {
  const primary = (options?.primaryModel || GEMINI_MODEL).trim();
  const allowFallback = options?.allowFallback ?? true;
  const maxRetries = Math.max(0, Math.min(2, options?.maxRetries ?? GEMINI_MAX_TRANSIENT_RETRIES));
  const baseDelayMs = Math.max(0, options?.baseDelayMs ?? 350);
  const sleep = options?.sleepFn ?? defaultSleep;
  const candidates = allowFallback ? buildCandidateModels(primary) : [primary];

  let lastErr: unknown;
  let primaryFailureReason: string | null = null;
  let retryCount = 0;

  for (let i = 0; i < candidates.length; i++) {
    const model = candidates[i];
    const timeoutMs = i === 0 ? GEMINI_PRIMARY_TIMEOUT_MS : GEMINI_FALLBACK_TIMEOUT_MS;
    const sanitizedConfig = sanitizeGeminiConfigForModel(model, request.config);

    for (let attempt = 0; attempt <= maxRetries; attempt++) {
      try {
        const response = await withTimeout(
          ai.models.generateContent({
            ...request,
            ...(sanitizedConfig ? { config: sanitizedConfig } : {}),
            model,
          }),
          timeoutMs,
          operationName,
        );
        const fallbackReason =
          model !== primary
            ? `Gemini primary model (${primary}) failed (${primaryFailureReason ?? 'temporary unavailability'}); completed with ${model}.`
            : null;
        return {
          response,
          requestedModel: primary,
          modelUsed: model,
          primaryFailureReason,
          fallbackReason,
          retryCount,
        };
      } catch (err) {
        lastErr = err;
        if (i === 0 && !primaryFailureReason) {
          primaryFailureReason = describeFailureReason(err);
        }
        if (attempt < maxRetries && isTransientRetryableSameModel(err)) {
          retryCount += 1;
          const backoffMs = baseDelayMs > 0 ? baseDelayMs * 2 ** attempt + Math.floor(Math.random() * 80) : 0;
          if (backoffMs > 0) await sleep(backoffMs);
          continue;
        }
        break;
      }
    }

    if (!allowFallback || !shouldTryFallbackModel(lastErr) || i === candidates.length - 1) {
      throw lastErr;
    }
  }
  throw lastErr;
}

export async function generateContentStreamWithFallback(
  ai: GoogleGenAI,
  request: Omit<GenerateContentParameters, 'model'>,
  operationName: string,
  options?: GeminiExecutionOptions,
): Promise<
  GeminiExecutionMetadata & {
    stream: AsyncGenerator<GenerateContentResponse, void, unknown>;
  }
> {
  const primary = (options?.primaryModel || GEMINI_MODEL).trim();
  const allowFallback = options?.allowFallback ?? true;
  const maxRetries = Math.max(0, Math.min(2, options?.maxRetries ?? GEMINI_MAX_TRANSIENT_RETRIES));
  const baseDelayMs = Math.max(0, options?.baseDelayMs ?? 350);
  const sleep = options?.sleepFn ?? defaultSleep;
  const candidates = allowFallback ? buildCandidateModels(primary) : [primary];

  let lastErr: unknown;
  let primaryFailureReason: string | null = null;
  let retryCount = 0;

  for (let i = 0; i < candidates.length; i++) {
    const model = candidates[i];
    const timeoutMs = i === 0 ? GEMINI_PRIMARY_TIMEOUT_MS : GEMINI_FALLBACK_TIMEOUT_MS;
    const sanitizedConfig = sanitizeGeminiConfigForModel(model, request.config);

    for (let attempt = 0; attempt <= maxRetries; attempt++) {
      try {
        const stream = await withTimeout(
          ai.models.generateContentStream({
            ...request,
            ...(sanitizedConfig ? { config: sanitizedConfig } : {}),
            model,
          }),
          timeoutMs,
          operationName,
        );
        const fallbackReason =
          model !== primary
            ? `Gemini primary model (${primary}) failed (${primaryFailureReason ?? 'temporary unavailability'}); completed with ${model}.`
            : null;
        return {
          stream,
          requestedModel: primary,
          modelUsed: model,
          primaryFailureReason,
          fallbackReason,
          retryCount,
        };
      } catch (err) {
        lastErr = err;
        if (i === 0 && !primaryFailureReason) {
          primaryFailureReason = describeFailureReason(err);
        }
        if (attempt < maxRetries && isTransientRetryableSameModel(err)) {
          retryCount += 1;
          const backoffMs = baseDelayMs > 0 ? baseDelayMs * 2 ** attempt + Math.floor(Math.random() * 80) : 0;
          if (backoffMs > 0) await sleep(backoffMs);
          continue;
        }
        break;
      }
    }

    if (!allowFallback || !shouldTryFallbackModel(lastErr) || i === candidates.length - 1) {
      throw lastErr;
    }
  }
  throw lastErr;
}

export function classifyGeminiError(err: unknown): GeminiServiceError {
  if (err instanceof GeminiServiceError) {
    return err;
  }

  const rawMessage = err instanceof Error ? err.message : String(err);
  const normalized = rawMessage.toLowerCase();

  if (
    normalized.includes('resource_exhausted') ||
    normalized.includes('quota') ||
    normalized.includes('429') ||
    normalized.includes('rate limit')
  ) {
    return new GeminiServiceError(
      'Gemini API free-tier quota or rate limit was reached. Please wait a moment before retrying.',
      429,
      'QUOTA_EXCEEDED',
    );
  }

  if (
    normalized.includes('permission_denied') ||
    normalized.includes('api_key_invalid') ||
    normalized.includes('api key not valid') ||
    normalized.includes('401') ||
    normalized.includes('403')
  ) {
    return new GeminiServiceError(
      'Gemini API credentials were rejected. Check GEMINI_API_KEY in Settings > Secrets.',
      502,
      'API_KEY_INVALID',
    );
  }

  if (normalized.includes('invalid_argument') || normalized.includes(' 400')) {
    return new GeminiServiceError(
      'Gemini request parameters were rejected by the model endpoint.',
      400,
      'INVALID_REQUEST',
    );
  }

  if (normalized.includes('not_found') || normalized.includes('404')) {
    return new GeminiServiceError(
      `Configured Gemini model (${GEMINI_MODEL}) is unavailable right now.`,
      502,
      'MODEL_UNAVAILABLE',
    );
  }

  if (
    normalized.includes('503') ||
    normalized.includes('unavailable') ||
    normalized.includes('high demand')
  ) {
    return new GeminiServiceError(
      'Gemini AI service is temporarily experiencing high demand. Please retry shortly.',
      503,
      'MODEL_OVERLOADED',
    );
  }

  if (
    normalized.includes('fetch failed') ||
    normalized.includes('econnreset') ||
    normalized.includes('enotfound') ||
    normalized.includes('network')
  ) {
    return new GeminiServiceError(
      'Network error while reaching the Gemini API. Please retry shortly.',
      503,
      'NETWORK_ERROR',
    );
  }

  return new GeminiServiceError(
    'Unable to process AI request due to an upstream service error.',
    502,
    'UPSTREAM_ERROR',
  );
}

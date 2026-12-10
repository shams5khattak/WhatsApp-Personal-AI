import {
  type AiProviderCapabilities,
  type AiProviderId,
  type AiProviderModelInfo,
  type AiResetWindowRule,
} from '../../src/types/system.ts';
import { GEMINI_FALLBACK_MODEL, GEMINI_MODEL, GEMINI_SECONDARY_FALLBACK_MODEL, isGeminiConfigured } from './geminiClient.ts';

export class ProviderServiceError extends Error {
  public readonly statusCode: number;
  public readonly code: string;
  public readonly provider: AiProviderId;
  public readonly retryable: boolean;
  public readonly cooldownUntil?: string | null;

  constructor(
    message: string,
    statusCode: number,
    code: string,
    provider: AiProviderId,
    retryable = false,
    cooldownUntil?: string | null,
  ) {
    super(message);
    this.name = 'ProviderServiceError';
    this.statusCode = statusCode;
    this.code = code;
    this.provider = provider;
    this.retryable = retryable;
    this.cooldownUntil = cooldownUntil ?? null;
  }
}

export const CLOUDFLARE_DAILY_FREE_NEURONS_LIMIT = 10_000;

export type FetchLike = typeof fetch;

export interface UnifiedChatMessage {
  role: 'system' | 'user' | 'assistant' | 'tool';
  content: string | null;
  tool_call_id?: string;
  name?: string;
  tool_calls?: Array<{
    id: string;
    type: 'function';
    function: { name: string; arguments: string };
  }>;
}

export interface UnifiedToolDefinition {
  name: string;
  description: string;
  parameters: Record<string, unknown>;
}

export interface UnifiedTextResult {
  text: string;
  providerUsed: AiProviderId;
  requestedProvider: AiProviderId;
  requestedModel: string;
  modelUsed: string;
  inputTokens: number;
  outputTokens: number;
  estimatedCostUsd: number;
  fallbackTriggered: boolean;
  fallbackReason: string | null;
  toolCalls: Array<{ id: string; name: string; args: Record<string, unknown> }>;
}

export interface ProviderDefinition {
  id: AiProviderId;
  displayName: string;
  envVars: string[];
  keyLabel: string;
  endpointUrl: string;
  healthCheckUrl?: (accountId?: string | null) => string;
  billingTier: 'free-only' | 'free-and-paid' | 'starter-quota';
  supportsFreeTier: boolean;
  starterQuotaOnly: boolean;
  requiresVerificationForAutoRouting: boolean;
  resetWindowRule: AiResetWindowRule;
  pricingDisclosure: string;
  rateLimitDisclosure: string;
  privacyDisclosure: string;
  capabilities: AiProviderCapabilities;
  defaultModel: string;
  models: AiProviderModelInfo[];
}

export function getCloudflareEndpoint(_model?: string): string {
  const accountId = process.env.CLOUDFLARE_ACCOUNT_ID?.trim() || 'missing-account';
  return `https://api.cloudflare.com/client/v4/accounts/${accountId}/ai/v1/chat/completions`;
}

export const PROVIDER_DEFINITIONS: Record<AiProviderId, ProviderDefinition> = {
  gemini: {
    id: 'gemini',
    displayName: 'Google Gemini (Primary Free Tier)',
    envVars: ['GEMINI_API_KEY'],
    keyLabel: 'GEMINI_API_KEY (server env)',
    endpointUrl: 'https://generativelanguage.googleapis.com',
    billingTier: 'free-and-paid',
    supportsFreeTier: true,
    starterQuotaOnly: false,
    requiresVerificationForAutoRouting: false,
    resetWindowRule: 'daily_utc',
    pricingDisclosure:
      'Free tier available via Google AI Studio API ($0/1M for free-eligible Hydrogen & Flash Lite models). Paid-only Gemini models are hard-blocked.',
    rateLimitDisclosure:
      'Free-tier RPM/RPD/TPM limits apply per Google AI Studio project and model.',
    privacyDisclosure:
      'Primary Google AI Studio Free Tier engine; API keys stay exclusively on the server.',
    capabilities: {
      chat: true,
      streaming: true,
      structuredJson: true,
      toolCalling: true,
      vision: true,
      embeddings: false,
      audioTranscription: true,
      tts: true,
      maxContextWindow: 1_000_000,
    },
    defaultModel: GEMINI_MODEL,
    models: [
      {
        id: GEMINI_MODEL,
        label: 'Gemini 4 Hydrogen (Default · Free Tier)',
        contextWindow: 1_000_000,
        isFreeTierEligible: true,
        inputPricePer1MUsd: 0,
        outputPricePer1MUsd: 0,
        pricingSummary: 'Free Tier ($0.00)',
        supportedTasks: ['general_conversation', 'reasoning', 'classification', 'smart_reply', 'summary'],
      },
      {
        id: GEMINI_FALLBACK_MODEL,
        label: 'Gemini 3.1 Flash Lite (Fast Backup · Free Tier)',
        contextWindow: 1_000_000,
        isFreeTierEligible: true,
        inputPricePer1MUsd: 0,
        outputPricePer1MUsd: 0,
        pricingSummary: 'Free Tier ($0.00)',
        supportedTasks: ['general_conversation', 'classification', 'smart_reply', 'summary'],
      },
      {
        id: GEMINI_SECONDARY_FALLBACK_MODEL,
        label: 'Gemini 3.5 Flash Lite (Secondary Backup · Free Tier)',
        contextWindow: 1_000_000,
        isFreeTierEligible: true,
        inputPricePer1MUsd: 0,
        outputPricePer1MUsd: 0,
        pricingSummary: 'Free Tier ($0.00)',
        supportedTasks: ['general_conversation', 'classification', 'smart_reply', 'summary'],
      },
    ],
  },
  groq: {
    id: 'groq',
    displayName: 'Groq Free Plan (LPU)',
    envVars: ['GROQ_API_KEY'],
    keyLabel: 'GROQ_API_KEY (server env)',
    endpointUrl: 'https://api.groq.com/openai/v1/chat/completions',
    healthCheckUrl: () => 'https://api.groq.com/openai/v1/models',
    billingTier: 'free-and-paid',
    supportsFreeTier: true,
    starterQuotaOnly: false,
    requiresVerificationForAutoRouting: false,
    resetWindowRule: 'sliding_headers',
    pricingDisclosure:
      'Groq Free Plan enabled ($0.00). Requests stop or rotate cleanly when rate-limit headers or 429 quota limits are reached.',
    rateLimitDisclosure:
      'Live x-ratelimit-* headers parsed automatically; Free Plan limits vary by model (~30 RPM, ~1k RPD).',
    privacyDisclosure:
      'Third-party LPU provider using server-side GROQ_API_KEY only (requires Third-Party Processing enabled).',
    capabilities: {
      chat: true,
      streaming: true,
      structuredJson: true,
      toolCalling: true,
      vision: false,
      embeddings: false,
      audioTranscription: false,
      tts: false,
      maxContextWindow: 128_000,
    },
    defaultModel: 'openai/gpt-oss-20b',
    models: [
      {
        id: 'openai/gpt-oss-20b',
        label: 'GPT-OSS 20B (Groq Free Plan)',
        contextWindow: 128_000,
        isFreeTierEligible: true,
        inputPricePer1MUsd: 0,
        outputPricePer1MUsd: 0,
        pricingSummary: 'Free Plan ($0.00 · Rate Limited)',
        supportedTasks: ['general_conversation', 'classification', 'smart_reply', 'summary'],
      },
      {
        id: 'openai/gpt-oss-120b',
        label: 'GPT-OSS 120B (Groq Free Plan)',
        contextWindow: 128_000,
        isFreeTierEligible: true,
        inputPricePer1MUsd: 0,
        outputPricePer1MUsd: 0,
        pricingSummary: 'Free Plan ($0.00 · Rate Limited)',
        supportedTasks: ['general_conversation', 'reasoning', 'smart_reply', 'summary'],
      },
      {
        id: 'llama-3.3-70b-versatile',
        label: 'Llama 3.3 70B Versatile (Groq Free Plan)',
        contextWindow: 128_000,
        isFreeTierEligible: true,
        inputPricePer1MUsd: 0,
        outputPricePer1MUsd: 0,
        pricingSummary: 'Free Plan ($0.00 · Rate Limited)',
        supportedTasks: ['general_conversation', 'reasoning', 'smart_reply', 'summary'],
      },
      {
        id: 'llama-3.1-8b-instant',
        label: 'Llama 3.1 8B Instant (Groq Free Plan)',
        contextWindow: 128_000,
        isFreeTierEligible: true,
        inputPricePer1MUsd: 0,
        outputPricePer1MUsd: 0,
        pricingSummary: 'Free Plan ($0.00 · High RPM)',
        supportedTasks: ['classification', 'smart_reply'],
      },
    ],
  },
  sambanova: {
    id: 'sambanova',
    displayName: 'SambaNova Cloud (Free Tier)',
    envVars: ['SAMBANOVA_API_KEY'],
    keyLabel: 'SAMBANOVA_API_KEY (server env)',
    endpointUrl: 'https://api.sambanova.ai/v1/chat/completions',
    healthCheckUrl: () => 'https://api.sambanova.ai/v1/models',
    billingTier: 'free-and-paid',
    supportsFreeTier: true,
    starterQuotaOnly: false,
    requiresVerificationForAutoRouting: true,
    resetWindowRule: 'sliding_headers',
    pricingDisclosure:
      'SambaNova Cloud free developer access ($0.00). Auto-routing unlocks only after live verification confirms free access without paid billing.',
    rateLimitDisclosure:
      'Free tier RPM/RPD caps apply per model; rate-limit headers & 429 cooldowns tracked dynamically.',
    privacyDisclosure:
      'Third-party RDU inference provider using server-side SAMBANOVA_API_KEY only.',
    capabilities: {
      chat: true,
      streaming: true,
      structuredJson: true,
      toolCalling: true,
      vision: false,
      embeddings: false,
      audioTranscription: false,
      tts: false,
      maxContextWindow: 128_000,
    },
    defaultModel: 'Meta-Llama-3.3-70B-Instruct',
    models: [
      {
        id: 'Meta-Llama-3.3-70B-Instruct',
        label: 'Llama 3.3 70B Instruct (SambaNova Free)',
        contextWindow: 128_000,
        isFreeTierEligible: true,
        inputPricePer1MUsd: 0,
        outputPricePer1MUsd: 0,
        pricingSummary: 'Free Developer Tier ($0.00)',
        supportedTasks: ['general_conversation', 'reasoning', 'smart_reply', 'summary'],
      },
      {
        id: 'Meta-Llama-3.1-8B-Instruct',
        label: 'Llama 3.1 8B Instruct (SambaNova Free)',
        contextWindow: 128_000,
        isFreeTierEligible: true,
        inputPricePer1MUsd: 0,
        outputPricePer1MUsd: 0,
        pricingSummary: 'Free Developer Tier ($0.00)',
        supportedTasks: ['general_conversation', 'classification', 'smart_reply'],
      },
      {
        id: 'Qwen2.5-72B-Instruct',
        label: 'Qwen 2.5 72B Instruct (SambaNova Free)',
        contextWindow: 32_768,
        isFreeTierEligible: true,
        inputPricePer1MUsd: 0,
        outputPricePer1MUsd: 0,
        pricingSummary: 'Free Developer Tier ($0.00)',
        supportedTasks: ['general_conversation', 'reasoning', 'smart_reply', 'summary'],
      },
      {
        id: 'DeepSeek-R1-Distill-Llama-70B',
        label: 'DeepSeek R1 Distill Llama 70B (SambaNova Free)',
        contextWindow: 128_000,
        isFreeTierEligible: true,
        inputPricePer1MUsd: 0,
        outputPricePer1MUsd: 0,
        pricingSummary: 'Free Developer Tier ($0.00)',
        supportedTasks: ['reasoning', 'summary'],
      },
    ],
  },
  cloudflare: {
    id: 'cloudflare',
    displayName: 'Cloudflare Workers AI (Free Neurons)',
    envVars: ['CLOUDFLARE_ACCOUNT_ID', 'CLOUDFLARE_API_TOKEN'],
    keyLabel: 'CLOUDFLARE_ACCOUNT_ID + CLOUDFLARE_API_TOKEN',
    endpointUrl: 'https://api.cloudflare.com/client/v4/accounts/{accountId}/ai/v1/chat/completions',
    healthCheckUrl: (accountId) =>
      `https://api.cloudflare.com/client/v4/accounts/${accountId}/ai/models/search?per_page=10`,
    billingTier: 'free-only',
    supportsFreeTier: true,
    starterQuotaOnly: false,
    requiresVerificationForAutoRouting: false,
    resetWindowRule: 'daily_utc',
    pricingDisclosure:
      'Free tier strictly capped at 10,000 Neurons/day (resets 00:00 UTC). Blocked before overage billing can trigger.',
    rateLimitDisclosure:
      'Neurons tracked separately from tokens/requests. Requests rotate or pause at 10,000 daily Neurons.',
    privacyDisclosure:
      'Third-party Cloudflare Workers AI endpoint using server-side CLOUDFLARE_ACCOUNT_ID and CLOUDFLARE_API_TOKEN only.',
    capabilities: {
      chat: true,
      streaming: true,
      structuredJson: true,
      toolCalling: false,
      vision: false,
      embeddings: false,
      audioTranscription: false,
      tts: false,
      maxContextWindow: 128_000,
    },
    defaultModel: '@cf/meta/llama-3.1-8b-instruct-fast',
    models: [
      {
        id: '@cf/meta/llama-3.1-8b-instruct-fast',
        label: 'Llama 3.1 8B Instruct Fast (Free Neurons)',
        contextWindow: 128_000,
        isFreeTierEligible: true,
        inputPricePer1MUsd: 0,
        outputPricePer1MUsd: 0,
        pricingSummary: '10,000 Free Neurons/day (00:00 UTC reset)',
        supportedTasks: ['general_conversation', 'classification', 'smart_reply', 'summary'],
      },
      {
        id: '@cf/meta/llama-3.3-70b-instruct-fp8-fast',
        label: 'Llama 3.3 70B FP8 Fast (Free Neurons)',
        contextWindow: 128_000,
        isFreeTierEligible: true,
        inputPricePer1MUsd: 0,
        outputPricePer1MUsd: 0,
        pricingSummary: '10,000 Free Neurons/day (higher Neuron burn)',
        supportedTasks: ['general_conversation', 'reasoning', 'smart_reply', 'summary'],
      },
      {
        id: '@cf/qwen/qwen2.5-coder-32b-instruct',
        label: 'Qwen 2.5 Coder 32B (Free Neurons)',
        contextWindow: 32_768,
        isFreeTierEligible: true,
        inputPricePer1MUsd: 0,
        outputPricePer1MUsd: 0,
        pricingSummary: '10,000 Free Neurons/day',
        supportedTasks: ['reasoning', 'classification', 'summary'],
      },
    ],
  },
  openrouter: {
    id: 'openrouter',
    displayName: 'OpenRouter Free Models (:free)',
    envVars: ['OPENROUTER_API_KEY'],
    keyLabel: 'OPENROUTER_API_KEY (server env)',
    endpointUrl: 'https://openrouter.ai/api/v1/chat/completions',
    healthCheckUrl: () => 'https://openrouter.ai/api/v1/key',
    billingTier: 'free-and-paid',
    supportsFreeTier: true,
    starterQuotaOnly: false,
    requiresVerificationForAutoRouting: false,
    resetWindowRule: 'daily_utc',
    pricingDisclosure:
      'Restricted strictly to :free and openrouter/free models verified at $0.00 prompt & completion pricing via OpenRouter /models.',
    rateLimitDisclosure:
      '20 RPM; 50 RPD (<$10 lifetime credits) or 1,000 RPD (>=$10 lifetime credits), resetting 00:00 UTC.',
    privacyDisclosure:
      'Third-party OpenRouter gateway using server-side OPENROUTER_API_KEY only.',
    capabilities: {
      chat: true,
      streaming: true,
      structuredJson: true,
      toolCalling: true,
      vision: false,
      embeddings: false,
      audioTranscription: false,
      tts: false,
      maxContextWindow: 128_000,
    },
    defaultModel: 'openrouter/free',
    models: [
      {
        id: 'openrouter/free',
        label: 'OpenRouter Free Auto-Router (openrouter/free)',
        contextWindow: 128_000,
        isFreeTierEligible: true,
        inputPricePer1MUsd: 0,
        outputPricePer1MUsd: 0,
        pricingSummary: '$0.00 (20 RPM · 50–1,000 RPD)',
        supportedTasks: ['general_conversation', 'reasoning', 'classification', 'smart_reply', 'summary'],
      },
      {
        id: 'google/gemma-4-31b-it:free',
        label: 'Gemma 4 31B IT (:free)',
        contextWindow: 128_000,
        isFreeTierEligible: true,
        inputPricePer1MUsd: 0,
        outputPricePer1MUsd: 0,
        pricingSummary: '$0.00 (:free tier)',
        supportedTasks: ['general_conversation', 'reasoning', 'smart_reply', 'summary'],
      },
      {
        id: 'meta-llama/llama-3.3-70b-instruct:free',
        label: 'Llama 3.3 70B Instruct (:free)',
        contextWindow: 128_000,
        isFreeTierEligible: true,
        inputPricePer1MUsd: 0,
        outputPricePer1MUsd: 0,
        pricingSummary: '$0.00 (:free tier)',
        supportedTasks: ['general_conversation', 'smart_reply', 'summary'],
      },
      {
        id: 'qwen/qwen3-coder:free',
        label: 'Qwen3 Coder (:free)',
        contextWindow: 128_000,
        isFreeTierEligible: true,
        inputPricePer1MUsd: 0,
        outputPricePer1MUsd: 0,
        pricingSummary: '$0.00 (:free tier)',
        supportedTasks: ['general_conversation', 'reasoning', 'summary'],
      },
    ],
  },
};

export const PAID_GEMINI_MODELS = new Set([
  'gemini-4-carbon',
  'gemini-4-neon',
  'gemini-4-argon',
  'gemini-3-pro-image',
  'gemini-nano-banana-2.1',
  'gemini-3.1-flash-lite-image',
  'gemini-omni-1.2-flash',
  'genie-4',
  'lyria-3-clip-preview',
  'lyria-3-pro-preview',
]);

export function isProviderConfigured(provider: AiProviderId): boolean {
  if (provider === 'gemini') return isGeminiConfigured();
  if (provider === 'cloudflare') {
    const acct = process.env.CLOUDFLARE_ACCOUNT_ID?.trim();
    const token = process.env.CLOUDFLARE_API_TOKEN?.trim();
    return Boolean(acct && acct.length >= 8 && token && token.length >= 6);
  }
  const def = PROVIDER_DEFINITIONS[provider];
  const val = process.env[def.envVars[0]]?.trim();
  return Boolean(val && val.length >= 6);
}

export function getProviderApiKey(provider: AiProviderId): string | null {
  if (provider === 'gemini') {
    const val = process.env.GEMINI_API_KEY?.trim();
    return val && val !== 'MY_GEMINI_API_KEY' ? val : null;
  }
  if (provider === 'cloudflare') {
    const acct = process.env.CLOUDFLARE_ACCOUNT_ID?.trim();
    const token = process.env.CLOUDFLARE_API_TOKEN?.trim();
    return acct && acct.length >= 8 && token && token.length >= 6 ? token : null;
  }
  const def = PROVIDER_DEFINITIONS[provider];
  const val = process.env[def.envVars[0]]?.trim();
  return val && val.length >= 6 ? val : null;
}

export function getProviderChatEndpoint(provider: Exclude<AiProviderId, 'gemini'>): string {
  if (provider === 'cloudflare') {
    return getCloudflareEndpoint();
  }
  return PROVIDER_DEFINITIONS[provider].endpointUrl;
}

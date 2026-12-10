import { GoogleGenAI } from '@google/genai';
import type {
  CloudVoiceCatalogEntry,
  EnglishAccentOption,
  PreferredLanguage,
  SpeechSegmentInfo,
  VoiceGenderFilter,
  VoiceTtsResponse,
} from '../../src/types/system.ts';
import type { QuotaTracker } from './assistantEngine.ts';
import {
  classifyGeminiError,
  GeminiServiceError,
  isGeminiConfigured,
  withTimeout,
} from './geminiClient.ts';
import {
  containsDevanagari,
  detectUnsupportedLanguageOrScript,
  UNSUPPORTED_LANGUAGE_REPLY,
} from './languagePolicy.ts';
import {
  normalizeRomanUrduForSpeech,
  normalizeUrduScriptForSpeech,
  prepareSpeechTextForTts,
  resolveSpeechLanguageSummary,
  segmentMixedLanguageSpeech,
} from './romanUrduSpeech.ts';

export const TTS_MODEL = 'gemini-3.8-flash-lite-tts';
export const MAX_TTS_TEXT_CHARS = 1800;

export const PAKISTANI_URDU_ACCENT_NOTE =
  'Gemini 3.8 Flash Lite TTS uses multilingual cloud voices prompted for natural Pakistani Urdu, Roman Urdu, and English rhythm. Dedicated offline native ur-PK OS voices depend on each Android or browser speech engine installation.';

export const CLOUD_VOICE_CATALOG: CloudVoiceCatalogEntry[] = [
  {
    id: 'Kore',
    label: 'Kore (Cloud · Clear Female)',
    gender: 'female',
    provider: 'gemini-3.8-flash-lite-tts',
    languages: ['English', 'Urdu (اردو)', 'Roman Urdu'],
    accentDisclosure: 'Multilingual Gemini cloud voice with Pakistani Urdu pronunciation guidance',
  },
  {
    id: 'Zephyr',
    label: 'Zephyr (Cloud · Warm Female)',
    gender: 'female',
    provider: 'gemini-3.8-flash-lite-tts',
    languages: ['English', 'Urdu (اردو)', 'Roman Urdu'],
    accentDisclosure: 'Multilingual Gemini cloud voice with Pakistani Urdu pronunciation guidance',
  },
  {
    id: 'Puck',
    label: 'Puck (Cloud · Crisp Male)',
    gender: 'male',
    provider: 'gemini-3.8-flash-lite-tts',
    languages: ['English', 'Urdu (اردو)', 'Roman Urdu'],
    accentDisclosure: 'Multilingual Gemini cloud voice with Pakistani Urdu pronunciation guidance',
  },
  {
    id: 'Charon',
    label: 'Charon (Cloud · Calm Male)',
    gender: 'male',
    provider: 'gemini-3.8-flash-lite-tts',
    languages: ['English', 'Urdu (اردو)', 'Roman Urdu'],
    accentDisclosure: 'Multilingual Gemini cloud voice with Pakistani Urdu pronunciation guidance',
  },
  {
    id: 'Fenrir',
    label: 'Fenrir (Cloud · Steady Male)',
    gender: 'male',
    provider: 'gemini-3.8-flash-lite-tts',
    languages: ['English', 'Urdu (اردو)', 'Roman Urdu'],
    accentDisclosure: 'Multilingual Gemini cloud voice with Pakistani Urdu pronunciation guidance',
  },
];

const VALID_CLOUD_VOICE_IDS = new Set(CLOUD_VOICE_CATALOG.map((v) => v.id));

let cachedTtsClient: GoogleGenAI | null = null;
let cachedTtsKey: string | undefined;

/**
 * Dedicated module-scope GoogleGenAI client configured with apiVersion: "v1beta"
 * required for speechMetadata and speechConfig on @google/genai >= 3.0.0.
 */
export function getGeminiTtsClient(): GoogleGenAI {
  const key = process.env.GEMINI_API_KEY?.trim();
  if (!key || key === 'MY_GEMINI_API_KEY') {
    throw new GeminiServiceError(
      'Gemini API key is not configured on the server.',
      503,
      'API_KEY_MISSING',
    );
  }
  if (!cachedTtsClient || cachedTtsKey !== key) {
    cachedTtsClient = new GoogleGenAI({
      apiKey: key,
      apiVersion: 'v1beta',
      httpOptions: {
        headers: {
          'User-Agent': 'aistudio-build',
        },
      },
    });
    cachedTtsKey = key;
  }
  return cachedTtsClient;
}

export function selectCloudVoiceName(params: {
  urduVoiceId?: string | null;
  voiceGender?: VoiceGenderFilter;
}): string {
  if (params.urduVoiceId && VALID_CLOUD_VOICE_IDS.has(params.urduVoiceId)) {
    const requested = CLOUD_VOICE_CATALOG.find((v) => v.id === params.urduVoiceId);
    if (
      requested &&
      (!params.voiceGender || params.voiceGender === 'any' || requested.gender === params.voiceGender)
    ) {
      return requested.id;
    }
    if (!params.voiceGender || params.voiceGender === 'any') {
      return params.urduVoiceId;
    }
  }
  if (params.voiceGender === 'male') return 'Puck';
  return 'Kore';
}

function buildSpeechStyleDirective(params: {
  languageSummary: string;
  englishAccent: EnglishAccentOption;
  speechRate: number;
}): string {
  const paceHint =
    params.speechRate <= 0.85
      ? 'Speak slowly, calmly, and clearly with distinct pauses at commas and periods.'
      : params.speechRate >= 1.2
        ? 'Speak crisply at a brisk, natural conversational pace while keeping every word clear.'
        : 'Speak at a natural, balanced conversational pace with clear sentence rhythm.';

  const accentHint =
    params.englishAccent === 'en-GB'
      ? 'Use clear British English pronunciation for English segments.'
      : params.englishAccent === 'en-US'
        ? 'Use clear American English pronunciation for English segments.'
        : 'Use clear, neutral international English for English segments.';

  if (params.languageSummary === 'Urdu') {
    return `Clear, respectful Pakistani Urdu personal secretary. Pronounce Urdu words accurately with authentic Urdu rhythm and sentence pauses. ${paceHint}`;
  }
  if (params.languageSummary === 'Roman Urdu') {
    return `Clear, helpful Pakistani Roman Urdu speaker. Read phonetic Roman Urdu naturally as spoken in Pakistan without converting into English spelling pronunciation or Hindi. ${paceHint}`;
  }
  if (params.languageSummary.startsWith('Mixed')) {
    return `Bilingual Pakistani personal assistant fluent in English and Urdu/Roman Urdu. Transition smoothly between English words and natural Pakistani Urdu / Roman Urdu pronunciation. ${accentHint} ${paceHint}`;
  }
  return `Clear, helpful personal AI secretary. ${accentHint} ${paceHint}`;
}

/**
 * Concatenates multiple RIFF WAV buffers cleanly by stripping the 44-byte header
 * from every buffer after the first and updating RIFF/data chunk sizes.
 */
export function concatWavBuffers(buffers: Buffer[]): Buffer {
  if (buffers.length === 0) return Buffer.alloc(0);
  if (buffers.length === 1) return buffers[0];

  const first = buffers[0];
  if (first.length < 44) return Buffer.concat(buffers);

  const pcmParts: Buffer[] = [first.subarray(44)];
  for (let i = 1; i < buffers.length; i++) {
    const buf = buffers[i];
    pcmParts.push(buf.length > 44 ? buf.subarray(44) : buf);
  }
  const combinedPcm = Buffer.concat(pcmParts);
  const header = Buffer.from(first.subarray(0, 44));
  header.writeUInt32LE(36 + combinedPcm.length, 4);
  header.writeUInt32LE(combinedPcm.length, 40);
  return Buffer.concat([header, combinedPcm]);
}

export async function synthesizeSpeechAudio(params: {
  text: unknown;
  responseLanguage?: PreferredLanguage;
  urduVoiceId?: string | null;
  englishAccent?: EnglishAccentOption;
  voiceGender?: VoiceGenderFilter;
  speechRate?: number;
  quotaTracker: QuotaTracker;
}): Promise<VoiceTtsResponse> {
  const startedAt = Date.now();

  if (!isGeminiConfigured()) {
    throw new GeminiServiceError(
      'Gemini API key is not configured on the server for cloud TTS.',
      503,
      'API_KEY_MISSING',
    );
  }

  const rawText = typeof params.text === 'string' ? params.text.trim() : '';
  if (!rawText || rawText.length > MAX_TTS_TEXT_CHARS) {
    throw new GeminiServiceError(
      `TTS text must be a non-empty string up to ${MAX_TTS_TEXT_CHARS} characters.`,
      400,
      'INVALID_TTS_INPUT',
    );
  }

  if (containsDevanagari(rawText) || detectUnsupportedLanguageOrScript(rawText).unsupported) {
    throw new GeminiServiceError(
      UNSUPPORTED_LANGUAGE_REPLY,
      400,
      'UNSUPPORTED_LANGUAGE_FOR_TTS',
    );
  }

  const cleanSpokenBase = prepareSpeechTextForTts(rawText);
  if (!cleanSpokenBase) {
    throw new GeminiServiceError(
      'Text contained no speakable words after removing formatting artifacts.',
      400,
      'INVALID_TTS_INPUT',
    );
  }

  const responseLanguage: PreferredLanguage = params.responseLanguage ?? 'auto';
  const englishAccent: EnglishAccentOption = params.englishAccent ?? 'auto';
  const voiceGender: VoiceGenderFilter = params.voiceGender ?? 'any';
  const speechRate =
    typeof params.speechRate === 'number' && !Number.isNaN(params.speechRate)
      ? Math.min(1.5, Math.max(0.7, params.speechRate))
      : 1.0;

  const segments: SpeechSegmentInfo[] = segmentMixedLanguageSpeech(rawText, responseLanguage);
  const normalizedSpeechText =
    segments.length > 0
      ? segments.map((s) => s.spokenText).join(' ')
      : responseLanguage === 'ur'
        ? normalizeUrduScriptForSpeech(cleanSpokenBase)
        : responseLanguage === 'roman-ur'
          ? normalizeRomanUrduForSpeech(cleanSpokenBase)
          : cleanSpokenBase;

  const detectedLanguage = resolveSpeechLanguageSummary(segments, cleanSpokenBase, responseLanguage);
  const voiceName = selectCloudVoiceName({
    urduVoiceId: params.urduVoiceId,
    voiceGender,
  });
  const style = buildSpeechStyleDirective({
    languageSummary: detectedLanguage,
    englishAccent,
    speechRate,
  });

  const quota = params.quotaTracker.consumeQuota(1);
  if (!quota.allowed) {
    throw classifyGeminiError(new Error('RESOURCE_EXHAUSTED: Daily quota limit reached.'));
  }

  try {
    const ttsAi = getGeminiTtsClient();
    const response = await withTimeout(
      ttsAi.models.generateContent({
        model: TTS_MODEL,
        contents: [
          {
            role: 'user',
            parts: [
              {
                text: normalizedSpeechText,
                speechMetadata: {
                  style,
                },
              },
            ],
          },
        ],
        config: {
          responseModalities: ['AUDIO'],
          speechConfig: {
            voiceConfig: {
              prebuiltVoiceConfig: {
                voiceName,
              },
            },
          },
        },
      }),
      18_000,
      'Gemini speech synthesis',
    );

    const inlinePart = response.candidates?.[0]?.content?.parts?.find((p) => p.inlineData?.data);
    const base64Audio = inlinePart?.inlineData?.data;
    if (!base64Audio) {
      throw new GeminiServiceError(
        'Gemini TTS returned no audio payload.',
        502,
        'TTS_EMPTY_AUDIO',
      );
    }

    return {
      audioBase64: base64Audio,
      mimeType: 'audio/wav',
      model: TTS_MODEL,
      voiceName,
      detectedLanguage,
      normalizedSpeechText,
      segments,
      latencyMs: Date.now() - startedAt,
      quota: params.quotaTracker.getSnapshot(),
    };
  } catch (err) {
    throw classifyGeminiError(err);
  }
}

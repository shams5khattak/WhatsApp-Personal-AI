import type { PreferredLanguage, VoiceTranscribeResponse } from '../../src/types/system.ts';
import { safeTrim } from '../../src/utils/safeString.ts';
import type { QuotaTracker } from './assistantEngine.ts';
import {
  classifyGeminiError,
  generateContentWithFallback,
  GeminiServiceError,
  getGeminiClient,
  withTimeout,
} from './geminiClient.ts';
import {
  ALLOWED_LANGUAGES_SET,
  containsDevanagari,
  detectAllowedLanguageLabel,
  detectUnsupportedLanguageOrScript,
  UNSUPPORTED_LANGUAGE_REPLY,
} from './languagePolicy.ts';

export const TRANSCRIPTION_MODEL = 'gemini-3.5-transcribe';
export const MAX_AUDIO_BYTES = 4 * 1024 * 1024; // 4 MB decoded audio limit
export const MIN_AUDIO_BYTES = 256;

export const SUPPORTED_AUDIO_MIME_TYPES = [
  'audio/webm',
  'audio/mp4',
  'audio/ogg',
  'audio/wav',
  'audio/mpeg',
];

const SUPPORTED_MIME_SET: ReadonlySet<string> = new Set(SUPPORTED_AUDIO_MIME_TYPES);

export function normalizeAudioMimeType(rawMime: unknown): string | null {
  if (typeof rawMime !== 'string') return null;
  const base = rawMime.split(';')[0]?.trim().toLowerCase() ?? '';
  if (base === 'audio/mp3') return 'audio/mpeg';
  if (base === 'audio/x-wav' || base === 'audio/wave') return 'audio/wav';
  return SUPPORTED_MIME_SET.has(base) ? base : null;
}

export function validateAudioPayload(
  audioBase64: unknown,
  mimeType: unknown,
): { cleanBase64: string; normalizedMime: string; byteLength: number } {
  const normalizedMime = normalizeAudioMimeType(mimeType);
  if (!normalizedMime) {
    throw new GeminiServiceError(
      `Unsupported audio format. Supported MIME types: ${SUPPORTED_AUDIO_MIME_TYPES.join(', ')}.`,
      400,
      'UNSUPPORTED_AUDIO_MIME',
    );
  }

  if (typeof audioBase64 !== 'string' || audioBase64.trim().length === 0) {
    throw new GeminiServiceError(
      'Audio recording is empty. Please speak clearly and record again.',
      400,
      'EMPTY_AUDIO',
    );
  }

  const trimmed = audioBase64.trim();
  const commaIdx = trimmed.indexOf(',');
  const cleanBase64 =
    trimmed.startsWith('data:') && commaIdx !== -1
      ? trimmed.slice(commaIdx + 1).replace(/\s+/g, '')
      : trimmed.replace(/\s+/g, '');

  if (!/^[A-Za-z0-9+/=]+$/.test(cleanBase64)) {
    throw new GeminiServiceError('Invalid base64 audio payload.', 400, 'INVALID_AUDIO');
  }

  const decoded = Buffer.from(cleanBase64, 'base64');
  if (decoded.length < MIN_AUDIO_BYTES) {
    throw new GeminiServiceError(
      'Recording is too short or silent. Please hold recording while speaking.',
      400,
      'EMPTY_AUDIO',
    );
  }
  if (decoded.length > MAX_AUDIO_BYTES) {
    throw new GeminiServiceError(
      `Audio exceeds maximum allowed size of ${Math.round(MAX_AUDIO_BYTES / (1024 * 1024))} MB.`,
      413,
      'AUDIO_TOO_LARGE',
    );
  }

  return {
    cleanBase64,
    normalizedMime,
    byteLength: decoded.length,
  };
}

function isSilentWavBuffer(buf: Buffer): boolean {
  if (
    buf.length <= 44 ||
    buf.subarray(0, 4).toString('ascii') !== 'RIFF' ||
    buf.subarray(8, 12).toString('ascii') !== 'WAVE'
  ) {
    return false;
  }
  const bitsPerSample = buf.readUInt16LE(34);
  if (bitsPerSample !== 16) return false;
  let maxSample = 0;
  for (let i = 44; i + 1 < buf.length; i += 2) {
    const sample = Math.abs(buf.readInt16LE(i));
    if (sample > maxSample) {
      maxSample = sample;
      if (maxSample >= 24) return false;
    }
  }
  return true;
}

function buildTranscriptionInstruction(preferredLanguage: PreferredLanguage): string {
  const hintMap: Record<PreferredLanguage, string> = {
    auto: 'Allowed output languages ONLY: English, Urdu (اردو script), Roman Urdu (Latin script), or natural English+Urdu / English+Roman Urdu.',
    en: 'Target output language: English.',
    ur: 'Target output language: Urdu (standard اردو script).',
    'roman-ur':
      'Target output language: natural Roman Urdu (Latin script) — NEVER Devanagari.',
  };

  return `Transcribe spoken audio accurately.
${hintMap[preferredLanguage]}
Rules:
1. Supported output languages are ONLY English, Urdu (اردو), and Roman Urdu (Latin script). NEVER output Hindi Devanagari script (अ-ह).
2. CRITICAL HINDI/URDU RULE: If the speaker speaks Hindi OR speaks Urdu that an ASR system might write in Hindi/Devanagari script, understand the full spoken meaning and express it semantically into natural Roman Urdu (Latin script) by default—or standard Urdu (اردو script) ONLY when Target output language is explicitly Urdu. Preserve Urdu vocabulary and intended meaning (paigham, waqt, subah, shukriya, khuda hafiz) rather than substituting formal Hindi words, and preserve all names, numbers, dates, times, and message text. Prefix the output with [HINDI_TO_ROMAN_URDU] when Hindi speech was semantically converted.
3. If audio is noisy, unclear, or ambiguous, prefix the output with [LOW_CONFIDENCE] alongside your best allowed-language transcript.
4. Output ONLY the optional marker(s) and transcript with no quotes or commentary.
5. If the speaker is clearly speaking a completely unrelated unsupported language (e.g., Spanish, French, Chinese, Arabic, German), output: [UNSUPPORTED_LANGUAGE]
6. If the audio is silent, contains no spoken words, or is unintelligible (NEVER output timestamps like 00:00 or words like silence), output strictly: [EMPTY_AUDIO]`;
}

// Deterministic Devanagari -> Roman Urdu safety fallback so Devanagari can NEVER leak to callers
const DEVANAGARI_DIGRAPHS: Array<[RegExp, string]> = [
  [/क्ष/g, 'ksh'],
  [/त्र/g, 'tr'],
  [/ज्ञ/g, 'gy'],
  [/श्र/g, 'shr'],
  [/ख़/g, 'kh'],
  [/ग़/g, 'gh'],
  [/ज़/g, 'z'],
  [/फ़/g, 'f'],
  [/क़/g, 'q'],
  [/ड़/g, 'r'],
  [/ढ़/g, 'rh'],
];

const DEVANAGARI_CHAR_MAP: Record<string, string> = {
  अ: 'a', आ: 'aa', इ: 'i', ई: 'ee', उ: 'u', ऊ: 'oo', ए: 'e', ऐ: 'ai', ओ: 'o', औ: 'au', ऋ: 'ri',
  'ा': 'a', 'ि': 'i', 'ी': 'ee', 'ु': 'u', 'ू': 'oo', 'े': 'e', 'ै': 'ai', 'ो': 'o', 'ौ': 'au',
  'ं': 'n', 'ँ': 'n', 'ः': 'h', '्': '', '।': '.',
  क: 'k', ख: 'kh', ग: 'g', घ: 'gh', ङ: 'n',
  च: 'ch', छ: 'chh', ज: 'j', झ: 'jh', ञ: 'n',
  ट: 't', ठ: 'th', ड: 'd', ढ: 'dh', ण: 'n',
  त: 't', थ: 'th', द: 'd', ध: 'dh', न: 'n',
  प: 'p', फ: 'ph', ब: 'b', भ: 'bh', म: 'm',
  य: 'y', र: 'r', ल: 'l', व: 'w', श: 'sh', ष: 'sh', स: 's', ह: 'h',
  '०': '0', '१': '1', '२': '2', '३': '3', '४': '4', '५': '5', '६': '6', '७': '7', '८': '8', '९': '9',
};

export function transliterateDevanagariFallback(input: string): string {
  let out = input;
  for (const [pattern, replacement] of DEVANAGARI_DIGRAPHS) {
    out = out.replace(pattern, replacement);
  }
  let mapped = '';
  for (const ch of out) {
    mapped += DEVANAGARI_CHAR_MAP[ch] ?? ch;
  }
  return mapped.replace(/[\u0900-\u097F]/g, '').replace(/\s+/g, ' ').trim();
}

const HINDI_LEXICAL_MARKERS_REGEX =
  /\b(namaste|namaskar|dhanyavaad|kripya|samachar|prayas|pratiksha|vishwas|shubhkamnayein|bhasha|mahila|purush|kaksha|adhyapak|kripaya|aavashyak|sahayata)\b/i;

export function looksLikeHindiOrMisclassifiedDevanagari(text: string): boolean {
  return containsDevanagari(text) || HINDI_LEXICAL_MARKERS_REGEX.test(text);
}

export async function normalizeSpokenHindiTranscript(params: {
  transcript: string;
  preferredLanguage?: PreferredLanguage;
  quotaTracker?: QuotaTracker;
}): Promise<{
  transcript: string;
  convertedFromHindi: boolean;
  confidence: number;
  requiresClarification: boolean;
  clarificationReason: string | null;
}> {
  const raw = safeTrim(params?.transcript);
  if (!raw) {
    return {
      transcript: '',
      convertedFromHindi: false,
      confidence: 0,
      requiresClarification: true,
      clarificationReason: 'No speech text was captured.',
    };
  }

  const needsConversion = looksLikeHindiOrMisclassifiedDevanagari(raw);
  if (!needsConversion) {
    return {
      transcript: raw,
      convertedFromHindi: false,
      confidence: 0.92,
      requiresClarification: false,
      clarificationReason: null,
    };
  }

  // Always default spoken Hindi / Devanagari recovery to natural Roman Urdu unless user explicitly chose 'ur' or 'en'
  const target =
    params.preferredLanguage === 'ur'
      ? 'Urdu (standard اردو script)'
      : params.preferredLanguage === 'en'
        ? 'natural English'
        : 'natural Pakistani Roman Urdu (Latin script)';

  try {
    if (params.quotaTracker) {
      const quota = params.quotaTracker.consumeQuota(1);
      if (!quota.allowed) {
        throw classifyGeminiError(new Error('RESOURCE_EXHAUSTED: Daily quota limit reached.'));
      }
    }
    const ai = getGeminiClient();
    const { response: res } = await generateContentWithFallback(
      ai,
      {
        contents: `You are normalizing spoken speech recognition output for a Pakistani personal AI assistant.
Task: Perform SEMANTIC conversion (by meaning, NOT naive letter-by-letter transliteration) into ${target}.
Rules:
1. Understand the user's real spoken intent. If Urdu speech was misclassified into Hindi/Devanagari by speech recognition (e.g., "पैग़ाम", "वक़्त", "शुक्रिया", "सुबह", "याद दिलाना"), restore natural Pakistani Urdu/Roman Urdu wording without replacing Urdu concepts with formal Hindi terms.
2. If the speaker used formal Hindi words (e.g., "नमस्ते", "धन्यवाद", "कृपया", "सहायता"), convert their meaning naturally into conversational Pakistani Roman Urdu (e.g., "Salam", "Shukriya", "Meherbani", "Madad").
3. Preserve all personal names, phone numbers, dates, and times accurately.
4. NEVER output Devanagari script (अ-ह).
5. Output ONLY the converted text with zero quotes, markdown, or commentary.

Spoken transcript: ${raw}`,
      },
      'Speech language normalization',
    );
    const candidate = (res.text ?? '').replace(/^["']|["']$/g, '').trim();
    if (candidate && !containsDevanagari(candidate)) {
      return {
        transcript: candidate,
        convertedFromHindi: true,
        confidence: 0.9,
        requiresClarification: false,
        clarificationReason: null,
      };
    }
  } catch {
    // Fall through cleanly to deterministic Roman Urdu fallback when offline/unavailable
  }

  const fallback = containsDevanagari(raw) ? transliterateDevanagariFallback(raw) : raw;
  const lowConfidence = fallback.length < 3 || containsDevanagari(raw);
  return {
    transcript: fallback || 'Audio unclear',
    convertedFromHindi: true,
    confidence: lowConfidence ? 0.55 : 0.72,
    requiresClarification: lowConfidence,
    clarificationReason: lowConfidence
      ? 'Spoken command used fallback script normalization. Please confirm names and wording before sending.'
      : null,
  };
}

export async function transcribeSpeechAudio(params: {
  audioBase64: unknown;
  mimeType: unknown;
  preferredLanguage?: PreferredLanguage;
  quotaTracker: QuotaTracker;
}): Promise<VoiceTranscribeResponse> {
  const startedAt = Date.now();
  const { audioBase64, mimeType, preferredLanguage = 'auto', quotaTracker } = params;
  const safeHint: PreferredLanguage = ALLOWED_LANGUAGES_SET.has(preferredLanguage)
    ? preferredLanguage
    : 'auto';

  const { cleanBase64, normalizedMime } = validateAudioPayload(audioBase64, mimeType);

  if (normalizedMime === 'audio/wav') {
    const rawWav = Buffer.from(cleanBase64, 'base64');
    if (isSilentWavBuffer(rawWav)) {
      return {
        transcript: '',
        detectedLanguage: 'None',
        model: 'pcm-silence-gate',
        emptyAudio: true,
        convertedFromHindi: false,
        confidence: 0,
        requiresClarification: false,
        clarificationReason: null,
        latencyMs: Date.now() - startedAt,
        quota: quotaTracker.getSnapshot(),
      };
    }
  }

  const quota = quotaTracker.consumeQuota(1);
  if (!quota.allowed) {
    throw classifyGeminiError(new Error('RESOURCE_EXHAUSTED: Daily quota limit reached.'));
  }

  const ai = getGeminiClient();
  const contents = {
    parts: [
      {
        inlineData: {
          mimeType: normalizedMime,
          data: cleanBase64,
        },
      },
      {
        text: buildTranscriptionInstruction(safeHint),
      },
    ],
  };

  let modelUsed = TRANSCRIPTION_MODEL;
  let rawText = '';

  try {
    try {
      const response = await withTimeout(
        ai.models.generateContent({
          model: TRANSCRIPTION_MODEL,
          contents,
        }),
        10_000,
        'Speech transcription',
      );
      rawText = (response.text ?? '').trim();
    } catch (primaryErr) {
      const msg = (
        primaryErr instanceof Error ? primaryErr.message : String(primaryErr)
      ).toLowerCase();
      const shouldFallback =
        (primaryErr instanceof GeminiServiceError &&
          (primaryErr.code === 'REQUEST_TIMEOUT' ||
            primaryErr.code === 'MODEL_OVERLOADED' ||
            primaryErr.code === 'QUOTA_EXCEEDED' ||
            primaryErr.code === 'MODEL_UNAVAILABLE')) ||
        msg.includes('503') ||
        msg.includes('unavailable') ||
        msg.includes('high demand') ||
        msg.includes('429') ||
        msg.includes('resource_exhausted') ||
        msg.includes('quota') ||
        msg.includes('404') ||
        msg.includes('not_found');

      if (!shouldFallback) {
        throw primaryErr;
      }

      const fallback = await generateContentWithFallback(
        ai,
        { contents },
        'Speech transcription',
      );
      modelUsed = fallback.modelUsed;
      rawText = (fallback.response.text ?? '').trim();
    }
  } catch (err) {
    throw classifyGeminiError(err);
  }

  let normalizedOut = rawText.replace(/^["']|["']$/g, '').trim();
  const convertedTag = /\[HINDI_TO_ROMAN_URDU\]/i.test(normalizedOut);
  const lowConfidenceTag = /\[LOW_CONFIDENCE\]/i.test(normalizedOut);
  normalizedOut = normalizedOut
    .replace(/\[HINDI_TO_ROMAN_URDU\]/gi, '')
    .replace(/\[LOW_CONFIDENCE\]/gi, '')
    .trim();

  const isEmpty =
    normalizedOut.length === 0 ||
    normalizedOut.toUpperCase().includes('[EMPTY_AUDIO]') ||
    /^(\d{1,2}:\d{2}(:\d{2})?(\.\d+)?|[\[(]?\s*(silence|no\s+audio|empty)\s*[\])]?)$/i.test(
      normalizedOut,
    );

  if (isEmpty) {
    return {
      transcript: '',
      detectedLanguage: 'None',
      model: modelUsed,
      emptyAudio: true,
      convertedFromHindi: false,
      confidence: 0,
      requiresClarification: false,
      clarificationReason: null,
      latencyMs: Date.now() - startedAt,
      quota: quotaTracker.getSnapshot(),
    };
  }

  // If spoken audio produced Devanagari script, convert cleanly to Roman Urdu (NEVER return Devanagari)
  let convertedFromHindi = convertedTag;
  let confidence = lowConfidenceTag ? 0.55 : 0.92;
  let requiresClarification = lowConfidenceTag;
  let clarificationReason: string | null = lowConfidenceTag
    ? 'Audio confidence was low. Please review or edit the transcript before sending.'
    : null;

  if (containsDevanagari(normalizedOut)) {
    const converted = await normalizeSpokenHindiTranscript({
      transcript: normalizedOut,
      preferredLanguage: safeHint,
      quotaTracker,
    });
    normalizedOut = converted.transcript;
    convertedFromHindi = true;
    confidence = Math.min(confidence, converted.confidence);
    requiresClarification = requiresClarification || converted.requiresClarification;
    clarificationReason = clarificationReason ?? converted.clarificationReason;
  }

  const unsupportedCheck =
    normalizedOut.toUpperCase().includes('[UNSUPPORTED_LANGUAGE]') ||
    containsDevanagari(normalizedOut) ||
    detectUnsupportedLanguageOrScript(normalizedOut).unsupported;

  if (unsupportedCheck) {
    return {
      transcript: '',
      detectedLanguage: 'Unsupported',
      model: modelUsed,
      emptyAudio: false,
      unsupportedLanguage: true,
      convertedFromHindi: false,
      confidence: 0.9,
      requiresClarification: false,
      clarificationReason: null,
      latencyMs: Date.now() - startedAt,
      quota: quotaTracker.getSnapshot(),
    };
  }

  return {
    transcript: normalizedOut,
    detectedLanguage: convertedFromHindi
      ? safeHint === 'ur'
        ? 'Urdu'
        : 'Roman Urdu'
      : detectAllowedLanguageLabel(normalizedOut, safeHint),
    model: modelUsed,
    emptyAudio: false,
    convertedFromHindi,
    confidence,
    requiresClarification,
    clarificationReason,
    latencyMs: Date.now() - startedAt,
    quota: quotaTracker.getSnapshot(),
  };
}

export { UNSUPPORTED_LANGUAGE_REPLY };

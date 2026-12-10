import type { PreferredLanguage } from '../../src/types/system.ts';
import { safeTrim } from '../../src/utils/safeString.ts';

export const UNSUPPORTED_LANGUAGE_REPLY =
  'Currently, I support only English, Urdu, and Roman Urdu.';

export const ALLOWED_LANGUAGES_SET: ReadonlySet<PreferredLanguage> = new Set([
  'auto',
  'en',
  'ur',
  'roman-ur',
]);

// Unsupported scripts: Devanagari (Hindi), CJK, Hangul, Japanese Kana, Cyrillic, Greek, Bengali, Tamil, Thai
const UNSUPPORTED_SCRIPT_REGEX =
  /[\u0900-\u097F\u0980-\u09FF\u0B80-\u0BFF\u0E00-\u0E7F\u0400-\u04FF\u0370-\u03FF\u3040-\u30FF\u4E00-\u9FFF\uAC00-\uD7AF]/;

// Explicit requests to use/translate/respond in prohibited languages
const UNSUPPORTED_LANGUAGE_REQUEST_REGEX =
  /\b(speak|reply|answer|respond|write|translate|talk|chat)(?:\s+\w+){0,3}\s+(in|to)\s+(hindi|arabic|spanish|french|chinese|mandarin|german|italian|portuguese|russian|turkish|japanese|korean|bengali|punjabi|pashto|sindhi)\b|\b(hindi\s+mein|hindi\s+me|arabi\s+mein|french\s+mein|spanish\s+mein|chinese\s+mein)\b/i;

// Common Spanish/French/German markers & diacritics not used in English, Urdu, or Roman Urdu
const NON_ALLOWED_PHRASE_REGEX =
  /[¿¡ñçß]|^\s*(hola|buenos\s+dias|como\s+estas|bonjour|merci\s+beaucoup|comment\s+allez|guten\s+tag|wie\s+geht|gracias|por\s+favor|je\s+suis|ich\s+bin)\b|\b(por\s+favor|habla\s+en\s+espa[nñ]ol|espa[nñ]ol|buenos\s+d[ií]as|c[oó]mo\s+est[aá]s|merci\s+beaucoup|je\s+ne\s+sais\s+pas|guten\s+morgen|wie\s+geht\s+es)\b/i;

const URDU_SCRIPT_REGEX = /[\u0600-\u06FF]/;

const ROMAN_URDU_MARKERS = [
  'kal',
  'aaj',
  'subah',
  'shaam',
  'raat',
  'baje',
  'yaad',
  'dilana',
  'dila',
  'mujhe',
  'mera',
  'meri',
  'mere',
  'aap',
  'kya',
  'hai',
  'hain',
  'hoon',
  'karo',
  'kardo',
  'karna',
  'bhejo',
  'bhejna',
  'dikhao',
  'kholo',
  'tayyar',
  'tamam',
  'shukriya',
  'salam',
  'assalam',
  'alaikum',
  'wa',
  'theek',
  'zaroor',
  'batayein',
  'madad',
  'chahiye',
  'jana',
  'mein',
  'kaam',
  'waqt',
  'kis',
  'ko',
  'ke',
  'ki',
  'se',
  'ka',
  'par',
  'pe',
  'nahi',
  'haan',
  'ji',
];

const ROMAN_URDU_REGEX = new RegExp(`\\b(${ROMAN_URDU_MARKERS.join('|')})\\b`, 'i');

export function containsDevanagari(text: unknown): boolean {
  const safe = safeTrim(text);
  return safe ? /[\u0900-\u097F]/.test(safe) : false;
}

export function detectUnsupportedLanguageOrScript(text: unknown): {
  unsupported: boolean;
  reason?: string;
} {
  const trimmed = safeTrim(text);
  if (!trimmed) return { unsupported: false };

  if (containsDevanagari(trimmed)) {
    return { unsupported: true, reason: 'Devanagari/Hindi script is not supported.' };
  }
  if (UNSUPPORTED_SCRIPT_REGEX.test(trimmed)) {
    return { unsupported: true, reason: 'Unsupported writing script detected.' };
  }
  if (UNSUPPORTED_LANGUAGE_REQUEST_REGEX.test(trimmed)) {
    return { unsupported: true, reason: 'Requested language is outside English, Urdu, and Roman Urdu.' };
  }
  if (NON_ALLOWED_PHRASE_REGEX.test(trimmed)) {
    return { unsupported: true, reason: 'Unsupported language phrase detected.' };
  }
  return { unsupported: false };
}

export function sanitizeNoDevanagariReply(text: unknown): string {
  const safe = typeof text === 'string' ? text : safeTrim(text);
  if (containsDevanagari(safe)) {
    return UNSUPPORTED_LANGUAGE_REPLY;
  }
  return safe;
}

export function detectAllowedLanguageLabel(
  text: unknown,
  hint: PreferredLanguage = 'auto',
): string {
  const trimmed = safeTrim(text);
  if (!trimmed) {
    if (hint === 'ur') return 'Urdu';
    if (hint === 'roman-ur') return 'Roman Urdu';
    return 'English';
  }

  const hasUrdu = URDU_SCRIPT_REGEX.test(trimmed);
  const hasLatin = /[A-Za-z]/.test(trimmed);
  const hasRomanUrdu = ROMAN_URDU_REGEX.test(trimmed);

  if (hasUrdu && hasLatin) return 'Mixed Urdu-English';
  if (hasUrdu) return 'Urdu';
  if (hasRomanUrdu) {
    // Check if English words are also significantly present
    const englishMarkers = /\b(please|remind|message|open|settings|status|pending|tasks|prepare|whatsapp|meeting|check|show|hello|hi|today|tomorrow|sharp|page)\b/i;
    return englishMarkers.test(trimmed) ? 'Mixed English-Roman Urdu' : 'Roman Urdu';
  }

  if (hint === 'roman-ur') return 'Roman Urdu';
  if (hint === 'ur') return 'Urdu';
  return 'English';
}

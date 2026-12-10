import type { PreferredLanguage, SpeechSegmentInfo } from '../../src/types/system.ts';
import { safeTrim } from '../../src/utils/safeString.ts';
import { prepareSpeechTextForTts } from '../../src/utils/speechTextNormalizer.ts';
import { containsDevanagari, detectAllowedLanguageLabel } from './languagePolicy.ts';

export { prepareSpeechTextForTts };

const URDU_SCRIPT_CHAR_REGEX = /[\u0600-\u06FF\u0750-\u077F\uFB50-\uFDFF\uFE70-\uFEFF]/;
const DEVANAGARI_REGEX = /[\u0900-\u097F]/;

// Pronunciation normalization strictly for TTS audio synthesis (never shown to user in UI)
const ROMAN_URDU_PRONUNCIATION_MAP: Array<[RegExp, string]> = [
  [/\bassalam[\s-]*o[\s-]*alaikum\b/gi, 'assalaam o alaikum'],
  [/\bsalam\b/gi, 'salaam'],
  [/\bkhuda hafiz\b/gi, 'khudaa haafiz'],
  [/\binshallah\b/gi, 'in shaa Allaah'],
  [/\bmashallah\b/gi, 'maa shaa Allaah'],
  [/\bshukriya\b/gi, 'shukriyaa'],
  [/\bmujhe\b/gi, 'mujh-ay'],
  [/\btumhe\b/gi, 'tumh-ay'],
  [/\baapko\b/gi, 'aap ko'],
  [/\baapka\b/gi, 'aap kaa'],
  [/\baapki\b/gi, 'aap kee'],
  [/\baapke\b/gi, 'aap kay'],
  [/\bchahiye\b/gi, 'chaahiye'],
  [/\btayyar\b/gi, 'taiyaar'],
  [/\bkardo\b/gi, 'kar do'],
  [/\bkarden\b/gi, 'kar dein'],
  [/\bkarna\b/gi, 'karnaa'],
  [/\bbatayein\b/gi, 'bataayein'],
  [/\bbatao\b/gi, 'bataao'],
  [/\bbhejo\b/gi, 'bhej-o'],
  [/\bbhejna\b/gi, 'bhejnaa'],
  [/\bdikhao\b/gi, 'dikhaa-o'],
  [/\bkholo\b/gi, 'khol-o'],
  [/\byaad dilana\b/gi, 'yaad dilaanaa'],
  [/\bpaigham\b/gi, 'paighaam'],
  [/\bsubah\b/gi, 'subah'],
  [/\bshaam\b/gi, 'shaam'],
  [/\bbaje\b/gi, 'bajay'],
  [/\bkyun\b/gi, 'kyoon'],
  [/\bkaise\b/gi, 'kaisay'],
  [/\bkahan\b/gi, 'kahaan'],
  [/\byahan\b/gi, 'yahaan'],
  [/\bwahan\b/gi, 'wahaan'],
  [/\bnahi\b/gi, 'naheen'],
  [/\bbohot\b/gi, 'bohat'],
  [/\bbahut\b/gi, 'bohat'],
  [/\baccha\b/gi, 'achhaa'],
  [/\bacha\b/gi, 'achhaa'],
  [/\bzaroor\b/gi, 'zaroor'],
  [/\btheek\b/gi, 'theek'],
  [/\bwaqt\b/gi, 'waqt'],
  [/\btamam\b/gi, 'tamaam'],
  [/\bkya\b/gi, 'kyaa'],
  [/\bhoon\b/gi, 'hoon'],
  [/\bhain\b/gi, 'hain'],
];

const ROMAN_URDU_WORDS_SET = new Set([
  'kal', 'aaj', 'subah', 'shaam', 'raat', 'baje', 'yaad', 'dilana', 'dila',
  'mujhe', 'mera', 'meri', 'mere', 'aap', 'aapko', 'aapka', 'kya', 'hai',
  'hain', 'hoon', 'karo', 'kardo', 'karna', 'karden', 'bhejo', 'bhejna',
  'dikhao', 'kholo', 'tayyar', 'tamam', 'shukriya', 'salam', 'assalam',
  'alaikum', 'theek', 'zaroor', 'batayein', 'batao', 'madad', 'chahiye',
  'mein', 'kaam', 'waqt', 'ko', 'ke', 'ki', 'se', 'ka', 'par', 'pe',
  'nahi', 'haan', 'ji', 'paigham', 'abhi', 'phir', 'jaldi', 'bohat', 'bohot',
  'bahut', 'kyun', 'kaise', 'kahan', 'yahan', 'wahan', 'inshallah', 'mashallah',
  'khuda', 'hafiz', 'aur', 'lekin', 'agar', 'phir', 'bilkul', 'samajh',
]);

export function containsUrduArabicScript(text: unknown): boolean {
  const safe = safeTrim(text);
  return safe ? URDU_SCRIPT_CHAR_REGEX.test(safe) : false;
}

/**
 * Normalizes Roman Urdu words strictly for cleaner TTS pronunciation and pauses.
 * Original text for display MUST never be mutated by this helper.
 */
export function normalizeRomanUrduForSpeech(text: unknown): string {
  const trimmed = safeTrim(text);
  if (!trimmed) return '';
  let out = trimmed
    .replace(/\u200B|\u200C|\u200D/g, '') // remove hidden zero-width markers
    .replace(/([A-Za-z0-9])\s*\n+\s*/g, '$1. ')
    .replace(/\s*\n+\s*/g, '۔ ')
    .replace(/\s*,\s*/g, ', ')
    .replace(/\s*؛\s*/g, '; ')
    .replace(/\s+/g, ' ')
    .trim();

  for (const [pattern, phonetic] of ROMAN_URDU_PRONUNCIATION_MAP) {
    out = out.replace(pattern, phonetic);
  }
  return out;
}

/**
 * Formats Urdu (Arabic-script) sentences with natural punctuation pause hints
 * without converting vocabulary into Hindi or Devanagari.
 */
export function normalizeUrduScriptForSpeech(text: unknown): string {
  const trimmed = safeTrim(text);
  if (!trimmed) return '';
  return trimmed
    .replace(/\r?\n+/g, ' ۔ ')
    .replace(/،\s*/g, '، ')
    .replace(/۔\s*/g, '۔ ')
    .replace(/\s+/g, ' ')
    .trim();
}

function classifyLatinClauseLanguage(
  clause: string,
  responsePref: PreferredLanguage,
): 'en' | 'roman-ur' {
  const words = clause
    .toLowerCase()
    .replace(/[^a-z0-9'\s-]/g, ' ')
    .split(/\s+/)
    .filter(Boolean);

  if (words.length === 0) {
    return responsePref === 'roman-ur' ? 'roman-ur' : 'en';
  }

  let romanCount = 0;
  for (const w of words) {
    if (ROMAN_URDU_WORDS_SET.has(w)) {
      romanCount += 1;
    }
  }

  if (romanCount >= 2 || (romanCount >= 1 && romanCount / words.length >= 0.22)) {
    return 'roman-ur';
  }
  if (romanCount === 0 && responsePref === 'roman-ur' && words.length <= 2) {
    return 'roman-ur';
  }
  return 'en';
}

/**
 * Splits text at script transitions (Urdu Arabic script vs Latin) and clause punctuation,
 * labeling each chunk with language and text direction so mixed English + Urdu and
 * English + Roman Urdu phrases speak cleanly without Devanagari.
 */
export function segmentMixedLanguageSpeech(
  rawText: unknown,
  responsePref: PreferredLanguage = 'auto',
): SpeechSegmentInfo[] {
  const trimmedRaw = safeTrim(rawText);
  if (!trimmedRaw || containsDevanagari(trimmedRaw) || DEVANAGARI_REGEX.test(trimmedRaw)) {
    return [];
  }
  const clean = prepareSpeechTextForTts(trimmedRaw);
  if (!clean) {
    return [];
  }

  // First split cleanly on Arabic/Urdu script runs vs non-Arabic runs
  const scriptChunks: Array<{ text: string; isUrduScript: boolean }> = [];
  let current = '';
  let currentIsUrdu: boolean | null = null;

  for (const ch of clean) {
    const isUrduChar = URDU_SCRIPT_CHAR_REGEX.test(ch);
    const isNeutral = /[\s0-9.,!?;:()\-–—'"،۔؟]/.test(ch);

    if (currentIsUrdu === null) {
      if (!isNeutral || isUrduChar) {
        currentIsUrdu = isUrduChar;
      }
      current += ch;
      continue;
    }

    if (isNeutral || isUrduChar === currentIsUrdu) {
      current += ch;
    } else {
      if (current.trim()) {
        scriptChunks.push({ text: current.trim(), isUrduScript: currentIsUrdu });
      }
      current = ch;
      currentIsUrdu = isUrduChar;
    }
  }
  if (current.trim()) {
    scriptChunks.push({ text: current.trim(), isUrduScript: Boolean(currentIsUrdu) });
  }

  const segments: SpeechSegmentInfo[] = [];

  for (const chunk of scriptChunks) {
    if (chunk.isUrduScript) {
      segments.push({
        text: chunk.text,
        spokenText: normalizeUrduScriptForSpeech(chunk.text),
        language: 'ur',
        direction: 'rtl',
      });
      continue;
    }

    // Sub-split Latin chunks on strong sentence/clause boundaries for Mixed English + Roman Urdu
    const clauses = chunk.text
      .split(/(?<=[.!?;])\s+/)
      .map((s) => s.trim())
      .filter(Boolean);

    for (const clause of clauses) {
      const lang = classifyLatinClauseLanguage(clause, responsePref);
      const spokenText =
        lang === 'roman-ur' ? normalizeRomanUrduForSpeech(clause) : clause;
      segments.push({
        text: clause,
        spokenText,
        language: lang,
        direction: 'ltr',
      });
    }
  }

  return segments;
}

export function resolveSpeechLanguageSummary(
  segments: SpeechSegmentInfo[],
  fallbackText: string,
  responsePref: PreferredLanguage = 'auto',
): string {
  const langs = new Set(segments.map((s) => s.language));
  if (langs.has('ur') && langs.has('en')) return 'Mixed Urdu-English';
  if (langs.has('roman-ur') && langs.has('en')) return 'Mixed English-Roman Urdu';
  if (langs.has('ur')) return 'Urdu';
  if (langs.has('roman-ur')) return 'Roman Urdu';
  return detectAllowedLanguageLabel(fallbackText, responsePref);
}

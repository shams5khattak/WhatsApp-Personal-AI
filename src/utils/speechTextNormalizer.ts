/**
 * Natural, Expressive TTS Speech Normalization Utility.
 *
 * Strictly separates visual UI text (which stays rich and untouched) from
 * spoken audio text passed to Cloud TTS or Browser/Android SpeechSynthesis.
 *
 * Strips Markdown tokens, code blocks, raw JSON blocks, HTML tags, URLs,
 * internal stage directions like [pause] or [laughs], underscores, dividers,
 * pipe tables, and emoji pictographs while mapping dashes, ellipses, and line
 * breaks into natural conversational pauses.
 */

const INTERNAL_STAGE_CUE_REGEX =
  /\[\s*(?:pause|long\s+pause|short\s+pause|sigh|sighs|laugh|laughs|chuckle|chuckles|whisper|whispers|gasp|gasps|music|applause|cough|clears?\s+throat|beat|silence)[^\]]*\]/gi;

const PAREN_STAGE_CUE_REGEX =
  /\(\s*(?:pause|sighs?|laughs?|chuckles?|whispers?|clears?\s+throat)\s*\)/gi;

const HTML_TAG_REGEX = /<\/?[a-zA-Z][^>]{0,120}>/g;

const EMOJI_AND_PICTOGRAPH_REGEX =
  /[\p{Extended_Pictographic}\p{Emoji_Presentation}\uFE0E\uFE0F\u200B\u200C\u200D\u2060]/gu;

export function prepareSpeechTextForTts(rawText: string): string {
  if (!rawText || typeof rawText !== 'string') return '';

  let text = rawText.trim();
  if (!text) return '';

  // 1. Remove fenced code blocks completely so JSON/code syntax is never spoken
  text = text.replace(/```[\s\S]*?```/g, ', ');

  // 2. Replace Markdown links [label](url) with just "label"
  text = text.replace(/\[([^\]]+)\]\((?:https?:\/\/|mailto:|tel:)[^)]+\)/gi, '$1');

  // 3. Remove bare URLs
  text = text.replace(/\bhttps?:\/\/[^\s)]+/gi, '');

  // 4. Remove inline code backticks while keeping readable words inside
  text = text.replace(/`([^`]+)`/g, '$1');

  // 5. Remove internal speech stage cues & XML/SSML/HTML tags
  text = text.replace(INTERNAL_STAGE_CUE_REGEX, ', ');
  text = text.replace(PAREN_STAGE_CUE_REGEX, ', ');
  text = text.replace(HTML_TAG_REGEX, ' ');

  // 6. Strip standalone JSON objects/arrays if embedded in prose
  text = text.replace(/\{[^{}]*"[^"]+"\s*:[^{}]*\}/g, ' ');

  // 7. Process line by line to normalize headings, dividers, tables, blockquotes, and bullets
  const lines = text.split(/\r?\n/);
  const spokenLines: string[] = [];

  for (const rawLine of lines) {
    let line = typeof rawLine === 'string' ? rawLine.trim() : '';
    if (!line) continue;

    // Skip Markdown horizontal dividers or table alignment rows
    if (/^[-*_=\s]{3,}$/.test(line)) continue;
    if (/^\|?[\s:|-]{3,}\|?$/.test(line)) continue;

    // Strip Markdown heading hashes, blockquotes, bullet markers, and numbered list punctuation
    line = line
      .replace(/^#{1,6}\s+/, '')
      .replace(/^>\s?/, '')
      .replace(/^[-*•+]\s+/, '')
      .replace(/^(\d+)[.)]\s+/, '$1, ');

    // Convert Markdown pipe table cells into comma-separated spoken clauses
    if (line.includes('|')) {
      line = line
        .split('|')
        .map((cell) => (typeof cell === 'string' ? cell.trim() : ''))
        .filter(Boolean)
        .join(', ');
    }

    if (!line) continue;

    // Add natural clause/sentence ending for line breaks if line lacks terminal punctuation
    if (!/[.!?،۔؟,:;]$/.test(line)) {
      line = `${line}.`;
    }
    spokenLines.push(line);
  }

  text = spokenLines.join(' ');

  // 8. Strip Markdown emphasis & formatting markers without breaking hyphenated words
  text = text
    .replace(/\*\*\*([^*]+)\*\*\*/g, '$1')
    .replace(/\*\*([^*]+)\*\*/g, '$1')
    .replace(/__([^_]+)__/g, '$1')
    .replace(/~~([^~]+)~~/g, '$1')
    .replace(/(^|\s)\*([^*\n]+)\*(?=\s|[.,!?;:]|$)/g, '$1$2')
    .replace(/(^|\s)_([^_\n]+)_(?=\s|[.,!?;:]|$)/g, '$1$2');

  // 9. Remove emojis, pictographs, and hidden zero-width joiners
  text = text.replace(EMOJI_AND_PICTOGRAPH_REGEX, ' ');

  // 10. Convert dashes, ellipses, and underscores into natural pauses/spaces
  text = text
    .replace(/\s*[—–]+\s*/g, ', ')
    .replace(/\s+--+\s+/g, ', ')
    .replace(/\s+-\s+/g, ', ')
    .replace(/\.{3,}|…/g, ', ')
    .replace(/_/g, ' ');

  // 11. Strip stray formatting/bracket symbols that TTS engines read literally
  text = text.replace(/[*#~`^|\\<>{}[\]]+/g, ' ');

  // 12. Collapse repeated punctuation & whitespace cleanly while keeping Urdu/English rhythm
  text = text
    .replace(/\s*,\s*(?:,\s*)+/g, ', ')
    .replace(/\.\s*\.(?:\s*\.)+/g, '.')
    .replace(/([,;:])\s*\./g, '$1')
    .replace(/\s+([.,!?;:،۔؟])/g, '$1')
    .replace(/([.,!?;:])(?=[A-Za-z0-9\u0600-\u06FF])/g, '$1 ')
    .replace(/^[,.;:\s]+/, '')
    .replace(/\s+/g, ' ')
    .trim();

  return text;
}

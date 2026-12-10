/**
 * Safe runtime string validation and trimming utilities shared across
 * Web UI, Firestore persistence, and Express backend AI services.
 *
 * Prevents runtime crashes like:
 *   TypeError: Cannot read properties of undefined (reading 'trim')
 * when values arrive as undefined, null, objects, arrays, or numbers.
 */

export function safeTrim(
  value: unknown,
  fallbackOrMaxLength: string | number = '',
): string {
  const fallback = typeof fallbackOrMaxLength === 'string' ? fallbackOrMaxLength : '';
  if (typeof value !== 'string') return fallback;
  const trimmed = value.trim();
  if (typeof fallbackOrMaxLength === 'number' && fallbackOrMaxLength > 0) {
    return trimmed.slice(0, fallbackOrMaxLength);
  }
  return trimmed;
}

export function safeOptionalTrim(value: unknown, maxLength?: number): string | null {
  if (typeof value !== 'string') return null;
  const trimmed = value.trim();
  if (!trimmed) return null;
  return typeof maxLength === 'number' && maxLength > 0
    ? trimmed.slice(0, maxLength)
    : trimmed;
}

export function requireTrimmedString(
  value: unknown,
  fieldName: string,
  maxLength?: number,
): string {
  if (typeof value !== 'string') {
    throw new TypeError(`Field "${fieldName}" must be a string.`);
  }
  const trimmed = value.trim();
  if (!trimmed) {
    throw new Error(`Field "${fieldName}" cannot be empty.`);
  }
  return typeof maxLength === 'number' && maxLength > 0
    ? trimmed.slice(0, maxLength)
    : trimmed;
}

export function safeTrimArray(
  values: unknown,
  maxItems = 20,
  maxItemLength = 128,
): string[] {
  if (!Array.isArray(values)) return [];
  const out: string[] = [];
  for (const item of values) {
    if (typeof item !== 'string') continue;
    const trimmed = item.trim().slice(0, maxItemLength);
    if (!trimmed) continue;
    out.push(trimmed);
    if (out.length >= maxItems) break;
  }
  return out;
}

import { safeTrim } from '../../src/utils/safeString.ts';
import type { TaskRecurrence } from '../../src/types/system.ts';

export interface ParsedNaturalSchedule {
  scheduledDate: string | null;
  scheduledTime: string | null;
  recurrence: TaskRecurrence;
  repeatIntervalDays: number | null;
  timezone: string;
  detectedLanguage: 'English' | 'Urdu' | 'Roman Urdu';
  confidence: number;
  notes: string[];
}

export function normalizeTimezone(raw?: unknown): string {
  const candidate = safeTrim(raw, 80) || 'UTC';
  try {
    new Intl.DateTimeFormat('en-US', { timeZone: candidate }).format(new Date());
    return candidate;
  } catch {
    return 'UTC';
  }
}

export function getLocalDateAndTime(
  epochMs: number,
  timezone: string,
): { date: string; time: string; weekdayIndex: number } {
  const tz = normalizeTimezone(timezone);
  const dt = new Date(epochMs);
  const parts = new Intl.DateTimeFormat('en-CA', {
    timeZone: tz,
    year: 'numeric',
    month: '2-digit',
    day: '2-digit',
    hour: '2-digit',
    minute: '2-digit',
    hour12: false,
  }).formatToParts(dt);

  const map = new Map(parts.map((p) => [p.type, p.value]));
  const year = map.get('year') ?? '2026';
  const month = map.get('month') ?? '01';
  const day = map.get('day') ?? '01';
  let hour = map.get('hour') ?? '00';
  if (hour === '24') hour = '00';
  const minute = map.get('minute') ?? '00';

  const weekdayName = new Intl.DateTimeFormat('en-US', {
    timeZone: tz,
    weekday: 'short',
  })
    .format(dt)
    .toLowerCase();
  const weekdayMap: Record<string, number> = {
    sun: 0,
    mon: 1,
    tue: 2,
    wed: 3,
    thu: 4,
    fri: 5,
    sat: 6,
  };
  const weekdayIndex = weekdayMap[weekdayName.slice(0, 3)] ?? dt.getUTCDay();

  return {
    date: `${year}-${month}-${day}`,
    time: `${hour}:${minute}`,
    weekdayIndex,
  };
}

/**
 * Computes an accurate UTC ISO timestamp for a local YYYY-MM-DD + HH:MM in an IANA timezone.
 */
export function computeTriggerIsoFromLocal(
  dateStr: string,
  timeStr: string,
  timezone: string,
): string {
  const tz = normalizeTimezone(timezone);
  if (!/^\d{4}-\d{2}-\d{2}$/.test(dateStr) || !/^\d{2}:\d{2}$/.test(timeStr)) {
    return new Date(Date.now() + 60 * 60 * 1000).toISOString();
  }
  const [y, m, d] = dateStr.split('-').map(Number);
  const [hh, mm] = timeStr.split(':').map(Number);
  const targetAsUtc = Date.UTC(y, m - 1, d, hh, mm, 0, 0);

  let guess = targetAsUtc;
  for (let i = 0; i < 3; i++) {
    const local = getLocalDateAndTime(guess, tz);
    const [ly, lm, ld] = local.date.split('-').map(Number);
    const [lhh, lmm] = local.time.split(':').map(Number);
    const localAsUtc = Date.UTC(ly, lm - 1, ld, lhh, lmm, 0, 0);
    const diff = targetAsUtc - localAsUtc;
    if (diff === 0) break;
    guess += diff;
  }
  return new Date(guess).toISOString();
}

export function addDaysToIsoDate(dateStr: string, deltaDays: number): string {
  const [y, m, d] = dateStr.split('-').map(Number);
  const utc = Date.UTC(y, m - 1, d + deltaDays, 12, 0, 0);
  return new Date(utc).toISOString().slice(0, 10);
}

export function computeNextRecurrenceDate(
  currentDate: string,
  recurrence: TaskRecurrence,
  repeatIntervalDays?: number | null,
): string | null {
  if (recurrence === 'none') return null;
  if (recurrence === 'daily') return addDaysToIsoDate(currentDate, 1);
  if (recurrence === 'weekly') return addDaysToIsoDate(currentDate, 7);
  if (recurrence === 'custom_days') {
    const days = Math.max(1, Math.min(365, Math.floor(repeatIntervalDays || 2)));
    return addDaysToIsoDate(currentDate, days);
  }
  if (recurrence === 'weekdays') {
    let next = addDaysToIsoDate(currentDate, 1);
    for (let i = 0; i < 7; i++) {
      const dow = new Date(`${next}T12:00:00Z`).getUTCDay();
      if (dow !== 0 && dow !== 6) return next;
      next = addDaysToIsoDate(next, 1);
    }
    return next;
  }
  if (recurrence === 'monthly') {
    const [y, m, d] = currentDate.split('-').map(Number);
    const nextMonth = new Date(Date.UTC(y, m, Math.min(d, 28), 12, 0, 0));
    return nextMonth.toISOString().slice(0, 10);
  }
  return null;
}

export function isWithinQuietHours(
  nowMs: number,
  timezone: string,
  startHhMm?: string | null,
  endHhMm?: string | null,
): boolean {
  if (!startHhMm || !endHhMm) return false;
  if (!/^\d{2}:\d{2}$/.test(startHhMm) || !/^\d{2}:\d{2}$/.test(endHhMm)) return false;
  const { time } = getLocalDateAndTime(nowMs, timezone);
  const toMins = (t: string) => {
    const [h, m] = t.split(':').map(Number);
    return h * 60 + m;
  };
  const cur = toMins(time);
  const start = toMins(startHhMm);
  const end = toMins(endHhMm);
  if (start === end) return false;
  if (start < end) {
    return cur >= start && cur < end;
  }
  // Overnight quiet hours e.g. 22:00 -> 07:00
  return cur >= start || cur < end;
}

function pad2(n: number): string {
  return String(n).padStart(2, '0');
}

function normalizeHourWithPeriod(
  rawHour: number,
  periodHint?: string | null,
): number | null {
  if (rawHour < 0 || rawHour > 23) return null;
  const hint = (periodHint || '').toLowerCase();
  if (/(pm|shaam|sham|raat|night|evening|شام|رات|دوپہر|dopahar)/.test(hint)) {
    if (rawHour === 12) return 12;
    if (rawHour < 12) return rawHour + 12;
  }
  if (/(am|subah|suba|morning|fajr|صبح)/.test(hint)) {
    if (rawHour === 12) return 0;
    return rawHour;
  }
  return rawHour;
}

/**
 * Deterministic multilingual schedule parser for English, Urdu, and Roman Urdu.
 */
export function parseNaturalLanguageSchedule(
  rawText: string,
  options?: { nowMs?: number; timezone?: string },
): ParsedNaturalSchedule {
  const text = safeTrim(rawText, 600);
  const nowMs = options?.nowMs ?? Date.now();
  const timezone = normalizeTimezone(options?.timezone);
  const localNow = getLocalDateAndTime(nowMs, timezone);
  const notes: string[] = [];

  const hasUrduScript = /[\u0600-\u06ff]/.test(text);
  const hasRomanUrduMarkers =
    /\b(aaj|kal|parso|subah|suba|shaam|sham|raat|dopahar|baje|yaad|karwana|rakhna|rozana|har\s+roz|baad|minute|ghante|hafte)\b/i.test(
      text,
    );
  const detectedLanguage: 'English' | 'Urdu' | 'Roman Urdu' = hasUrduScript
    ? 'Urdu'
    : hasRomanUrduMarkers
      ? 'Roman Urdu'
      : 'English';

  let scheduledDate: string | null = null;
  let scheduledTime: string | null = null;
  let recurrence: TaskRecurrence = 'none';
  let repeatIntervalDays: number | null = null;

  // 1. Relative minute/hour offsets ("in 30 minutes", "15 minute baad", "2 ghante baad", "30 منٹ بعد")
  const relMinMatch =
    text.match(/\b(?:in|after)\s+(\d{1,3})\s*(?:min(?:ute)?s?|m)\b/i) ??
    text.match(/(\d{1,3})\s*(?:min(?:ute)?s?|منٹ)\s*(?:baad|ke\s+baad|mein|بعد)/i);
  const relHourMatch =
    text.match(/\b(?:in|after)\s+(\d{1,2})\s*(?:hours?|hrs?|h)\b/i) ??
    text.match(/(\d{1,2})\s*(?:ghante|ghanta|گھنٹے|گھنٹہ)\s*(?:baad|ke\s+baad|mein|بعد)/i);

  if (relMinMatch) {
    const mins = Math.max(1, Math.min(720, Number(relMinMatch[1])));
    const target = getLocalDateAndTime(nowMs + mins * 60_000, timezone);
    scheduledDate = target.date;
    scheduledTime = target.time;
    notes.push(`Relative offset +${mins} minute(s)`);
  } else if (relHourMatch) {
    const hrs = Math.max(1, Math.min(72, Number(relHourMatch[1])));
    const target = getLocalDateAndTime(nowMs + hrs * 3_600_000, timezone);
    scheduledDate = target.date;
    scheduledTime = target.time;
    notes.push(`Relative offset +${hrs} hour(s)`);
  }

  // 2. Explicit YYYY-MM-DD date
  if (!scheduledDate) {
    const isoMatch = text.match(/\b(20\d{2}-\d{2}-\d{2})\b/);
    if (isoMatch) {
      scheduledDate = isoMatch[1];
      notes.push(`Explicit ISO date ${scheduledDate}`);
    }
  }

  // 3. Multilingual relative day markers (EN / UR / Roman UR)
  if (!scheduledDate) {
    if (
      /\b(day\s+after\s+tomorrow|parso|parson)\b/i.test(text) ||
      text.includes('پرسوں')
    ) {
      scheduledDate = addDaysToIsoDate(localNow.date, 2);
      notes.push('Day after tomorrow / parso');
    } else if (/\b(tomorrow|kal)\b/i.test(text) || text.includes('کل')) {
      scheduledDate = addDaysToIsoDate(localNow.date, 1);
      notes.push('Tomorrow / kal');
    } else if (
      /\b(today|tonight|aaj)\b/i.test(text) ||
      text.includes('آج')
    ) {
      scheduledDate = localNow.date;
      notes.push('Today / aaj');
    }
  }

  // 4. Weekday mentions (EN / Roman UR)
  if (!scheduledDate) {
    const weekdayTargets: Array<{ regex: RegExp; dow: number; label: string }> = [
      { regex: /\b(sunday|itwar)\b/i, dow: 0, label: 'Sunday' },
      { regex: /\b(monday|peer|pir)\b/i, dow: 1, label: 'Monday' },
      { regex: /\b(tuesday|mangal)\b/i, dow: 2, label: 'Tuesday' },
      { regex: /\b(wednesday|budh)\b/i, dow: 3, label: 'Wednesday' },
      { regex: /\b(thursday|jumerat|jumeraat)\b/i, dow: 4, label: 'Thursday' },
      { regex: /\b(friday|juma|jumma)\b/i, dow: 5, label: 'Friday' },
      { regex: /\b(saturday|hafta)\b/i, dow: 6, label: 'Saturday' },
    ];
    for (const wd of weekdayTargets) {
      if (wd.regex.test(text)) {
        const delta = (wd.dow - localNow.weekdayIndex + 7) % 7 || 7;
        scheduledDate = addDaysToIsoDate(localNow.date, delta);
        notes.push(`Next ${wd.label}`);
        break;
      }
    }
  }

  // 5. Explicit time extraction across English, Urdu, Roman Urdu
  if (!scheduledTime) {
    const periodContextMatch = text.match(
      /\b(subah|suba|morning|fajr|dopahar|afternoon|shaam|sham|evening|raat|night)\b|صبح|دوپہر|شام|رات/i,
    );
    const contextPeriod = periodContextMatch ? periodContextMatch[0] : '';

    // 5a. Numeric HH:MM am/pm or 24-hour
    const timeMatch =
      text.match(/\b(\d{1,2}):(\d{2})\s*(am|pm|baje|بجے)?\b/i) ??
      text.match(/\b(\d{1,2})\s*(am|pm|baje|بجے)\b/i) ??
      text.match(/(?:subah|suba|shaam|sham|raat|dopahar|at|بجے|صبح|شام|رات)\s*(\d{1,2})(?::(\d{2}))?\b/i);

    if (timeMatch) {
      const rawH = Number(timeMatch[1]);
      const rawM = timeMatch[2] && /^\d+$/.test(timeMatch[2]) ? Number(timeMatch[2]) : 0;
      const explicitSuffix =
        (timeMatch[3] && !/^\d+$/.test(timeMatch[3]) ? timeMatch[3] : '') ||
        (timeMatch[2] && !/^\d+$/.test(timeMatch[2]) ? timeMatch[2] : '') ||
        contextPeriod;

      if (rawM >= 0 && rawM <= 59) {
        const h24 = normalizeHourWithPeriod(rawH, explicitSuffix);
        if (h24 !== null) {
          scheduledTime = `${pad2(h24)}:${pad2(rawM)}`;
          notes.push(`Parsed time ${scheduledTime}`);
        }
      }
    }
  }

  // If date was missing but time was present and unambiguous, leave date null unless "tonight/subah" implied today,
  // or keep explicit rule: let callers decide default if needed.
  if (!scheduledDate && /\b(tonight)\b/i.test(text)) {
    scheduledDate = localNow.date;
  }

  // 6. Recurrence detection (EN / UR / Roman UR)
  if (/\b(weekdays?|mon(?:day)?\s*(?:to|-)\s*fri(?:day)?)\b/i.test(text)) {
    recurrence = 'weekdays';
  } else if (
    /\b(every\s+day|daily|har\s+roz|rozana|har\s+din)\b/i.test(text) ||
    text.includes('روزانہ') ||
    text.includes('ہر روز')
  ) {
    recurrence = 'daily';
  } else if (
    /\b(every\s+week|weekly|har\s+hafte|haftawar)\b/i.test(text) ||
    text.includes('ہفتہ وار')
  ) {
    recurrence = 'weekly';
  } else if (
    /\b(every\s+month|monthly|har\s+mahine|mahana)\b/i.test(text) ||
    text.includes('ماہانہ')
  ) {
    recurrence = 'monthly';
  } else {
    const customDays = text.match(/\bevery\s+(\d{1,3})\s+days?\b|\bhar\s+(\d{1,3})\s+din\b/i);
    if (customDays) {
      const n = Number(customDays[1] || customDays[2]);
      if (n >= 1 && n <= 365) {
        recurrence = 'custom_days';
        repeatIntervalDays = n;
      }
    }
  }

  const confidence =
    scheduledDate && scheduledTime ? 0.94 : scheduledDate || scheduledTime ? 0.72 : 0.35;

  return {
    scheduledDate,
    scheduledTime,
    recurrence,
    repeatIntervalDays,
    timezone,
    detectedLanguage,
    confidence,
    notes,
  };
}

import crypto from 'crypto';
import { safeTrim } from '../../src/utils/safeString.ts';
import type {
  AutomationActionType,
  AutomationExecutionRecord,
  AutomationExecutionStatus,
  AutomationRuleRecord,
  AutomationTriggerType,
  CommunicationEventRecord,
  CommunicationPriority,
  ContactType,
  PlannerDashboardSummary,
  ReminderDeliveryStatus,
  ReminderRecurrence,
  ReminderRecord,
  ReminderStatus,
  TaskCategory,
  TaskPriority,
  TaskRecord,
  TaskRecurrence,
  TaskStatisticsSummary,
  TaskStatus,
} from '../../src/types/system.ts';
import {
  computeNextRecurrenceDate,
  computeTriggerIsoFromLocal,
  getLocalDateAndTime,
  isWithinQuietHours,
  normalizeTimezone,
} from './nlScheduleParser.ts';

const MAX_TASKS_PER_USER = 400;
const MAX_REMINDERS_PER_USER = 300;
const MAX_RULES_PER_USER = 100;
const MAX_EXECUTIONS_PER_USER = 300;

export class PlannerError extends Error {
  public readonly statusCode: number;
  public readonly code: string;

  constructor(message: string, statusCode: number, code: string) {
    super(message);
    this.name = 'PlannerError';
    this.statusCode = statusCode;
    this.code = code;
  }
}

interface UserPlannerStore {
  tasks: Map<string, TaskRecord>;
  taskDedupKeys: Map<string, string>;
  reminders: Map<string, ReminderRecord>;
  reminderDedupKeys: Map<string, string>;
  deliveredOccurrences: Set<string>;
  rules: Map<string, AutomationRuleRecord>;
  executions: AutomationExecutionRecord[];
  ruleDedupTimestamps: Map<string, number>;
}

const stores = new Map<string, UserPlannerStore>();

function getStore(uid: string): UserPlannerStore {
  let store = stores.get(uid);
  if (!store) {
    if (stores.size >= 500) {
      const oldest = stores.keys().next().value;
      if (oldest) stores.delete(oldest);
    }
    store = {
      tasks: new Map(),
      taskDedupKeys: new Map(),
      reminders: new Map(),
      reminderDedupKeys: new Map(),
      deliveredOccurrences: new Set(),
      rules: new Map(),
      executions: [],
      ruleDedupTimestamps: new Map(),
    };
    stores.set(uid, store);
  }
  return store;
}

export function resetPlannerStoreForTests(uid?: string): void {
  if (uid) {
    stores.delete(uid);
  } else {
    stores.clear();
  }
}

export function getActivePlannerUids(): string[] {
  return Array.from(stores.keys());
}

const VALID_PRIORITIES = new Set<TaskPriority>(['critical', 'high', 'normal', 'low']);
const VALID_CATEGORIES = new Set<TaskCategory>([
  'work',
  'personal',
  'whatsapp_followup',
  'finance',
  'health',
  'study',
  'general',
]);
const VALID_TASK_STATUSES = new Set<TaskStatus>(['pending', 'in_progress', 'completed', 'cancelled']);
const VALID_RECURRENCES = new Set<TaskRecurrence>([
  'none',
  'daily',
  'weekly',
  'monthly',
  'weekdays',
  'custom_days',
]);
const VALID_TRIGGER_TYPES = new Set<AutomationTriggerType>([
  'whatsapp_message_received',
  'whatsapp_missed_call',
  'keyword_match',
  'high_priority_event',
  'task_overdue',
  'scheduled_routine',
  'daily_digest',
]);
const VALID_ACTION_TYPES = new Set<AutomationActionType>([
  'prepare_whatsapp_reply_draft',
  'create_followup_task',
  'create_smart_reminder',
  'prepare_daily_digest',
  'flag_for_approval',
]);

function isIsoDate(val: unknown): val is string {
  return typeof val === 'string' && /^\d{4}-\d{2}-\d{2}$/.test(val.trim());
}

function isTime24(val: unknown): val is string {
  return typeof val === 'string' && /^([01]\d|2[0-3]):[0-5]\d$/.test(val.trim());
}

function normalizeAutomationSchedule(triggerType: AutomationTriggerType, raw: unknown): string | null {
  if (triggerType !== 'scheduled_routine' && triggerType !== 'daily_digest') return null;
  if (!isTime24(raw)) {
    throw new PlannerError(
      'Scheduled routines and daily digests require a local HH:MM time.',
      400,
      'INVALID_AUTOMATION_SCHEDULE',
    );
  }
  return raw.trim();
}

/** Daily schedule semantics: due at or after the configured local time, once per local calendar day. */
export function isAutomationScheduleDue(rule: AutomationRuleRecord, nowMs = Date.now()): boolean {
  if (!rule.enabled || (rule.triggerType !== 'scheduled_routine' && rule.triggerType !== 'daily_digest')) {
    return false;
  }
  if (!isTime24(rule.scheduleCronOrTime) || !Number.isFinite(nowMs)) return false;
  const localNow = getLocalDateAndTime(nowMs, rule.timezone);
  if (localNow.time < rule.scheduleCronOrTime) return false;
  if (!rule.lastRunAt) return true;
  const lastRunMs = Date.parse(rule.lastRunAt);
  if (!Number.isFinite(lastRunMs)) return true;
  return getLocalDateAndTime(lastRunMs, rule.timezone).date !== localNow.date;
}

function validIdOrNull(val: unknown): string | null {
  const s = safeTrim(val, 128);
  return s && /^[a-zA-Z0-9_\-]+$/.test(s) ? s : null;
}

export function isTaskOverdue(task: TaskRecord, nowMs = Date.now()): boolean {
  if (task.status === 'completed' || task.status === 'cancelled') return false;
  if (!task.dueDate || !isIsoDate(task.dueDate)) return false;
  const dueTime = task.dueTime && isTime24(task.dueTime) ? task.dueTime : '23:59';
  const deadlineMs = Date.parse(computeTriggerIsoFromLocal(task.dueDate, dueTime, task.timezone));
  return Number.isFinite(deadlineMs) && nowMs > deadlineMs;
}

// ============================================================================
// 1. TASKS MANAGEMENT ENGINE
// ============================================================================

export function createTask(
  uid: string,
  input: {
    id?: string;
    title: unknown;
    description?: unknown;
    priority?: unknown;
    category?: unknown;
    dueDate?: unknown;
    dueTime?: unknown;
    timezone?: unknown;
    recurrence?: unknown;
    repeatIntervalDays?: unknown;
    sourceEventId?: unknown;
    sourceSuggestionId?: unknown;
    contactId?: unknown;
    contactName?: unknown;
    dedupKey?: unknown;
  },
): { task: TaskRecord; duplicate: boolean } {
  const store = getStore(uid);
  const title = safeTrim(input.title, 160);
  if (!title) {
    throw new PlannerError('Task title is required (1–160 characters).', 400, 'INVALID_TASK_TITLE');
  }

  const dedupKey = safeTrim(input.dedupKey, 128) || null;
  if (dedupKey && store.taskDedupKeys.has(dedupKey)) {
    const existing = store.tasks.get(store.taskDedupKeys.get(dedupKey)!);
    if (existing && existing.status !== 'cancelled') {
      return { task: existing, duplicate: true };
    }
  }

  const priority: TaskPriority = VALID_PRIORITIES.has(input.priority as TaskPriority)
    ? (input.priority as TaskPriority)
    : 'normal';
  const category: TaskCategory = VALID_CATEGORIES.has(input.category as TaskCategory)
    ? (input.category as TaskCategory)
    : 'general';
  const recurrence: TaskRecurrence = VALID_RECURRENCES.has(input.recurrence as TaskRecurrence)
    ? (input.recurrence as TaskRecurrence)
    : 'none';
  const repeatIntervalDays =
    recurrence === 'custom_days'
      ? Math.max(1, Math.min(365, Math.floor(Number(input.repeatIntervalDays) || 2)))
      : null;

  const dueDate =
    input.dueDate === null || input.dueDate === undefined || input.dueDate === ''
      ? null
      : isIsoDate(input.dueDate)
        ? input.dueDate.trim()
        : (() => {
            throw new PlannerError('dueDate must be YYYY-MM-DD.', 400, 'INVALID_DUE_DATE');
          })();

  const dueTime =
    input.dueTime === null || input.dueTime === undefined || input.dueTime === ''
      ? null
      : isTime24(input.dueTime)
        ? input.dueTime.trim()
        : (() => {
            throw new PlannerError('dueTime must be 24-hour HH:MM.', 400, 'INVALID_DUE_TIME');
          })();

  const nowIso = new Date().toISOString();
  const id = validIdOrNull(input.id) ?? `tsk_${Date.now()}_${crypto.randomBytes(4).toString('hex')}`;

  const task: TaskRecord = {
    id,
    ownerId: uid,
    title,
    description: safeTrim(input.description, 1000),
    priority,
    category,
    status: 'pending',
    dueDate,
    dueTime,
    timezone: normalizeTimezone(input.timezone),
    recurrence,
    repeatIntervalDays,
    sourceEventId: validIdOrNull(input.sourceEventId),
    sourceSuggestionId: validIdOrNull(input.sourceSuggestionId),
    contactId: validIdOrNull(input.contactId),
    contactName: safeTrim(input.contactName, 100) || null,
    dedupKey,
    completedAt: null,
    createdAt: nowIso,
    updatedAt: nowIso,
  };

  if (store.tasks.size >= MAX_TASKS_PER_USER) {
    const oldest = store.tasks.keys().next().value;
    if (oldest) store.tasks.delete(oldest);
  }
  store.tasks.set(task.id, task);
  if (dedupKey) {
    store.taskDedupKeys.set(dedupKey, task.id);
  }

  return { task, duplicate: false };
}

export function listTasks(
  uid: string,
  options?: {
    status?: string;
    priority?: string;
    category?: string;
    query?: string;
    overdueOnly?: boolean;
    nowMs?: number;
  },
): TaskRecord[] {
  const store = getStore(uid);
  const nowMs = options?.nowMs ?? Date.now();
  const q = safeTrim(options?.query, 120).toLowerCase();
  const priorityOrder: Record<TaskPriority, number> = {
    critical: 0,
    high: 1,
    normal: 2,
    low: 3,
  };

  return Array.from(store.tasks.values())
    .filter((t) => t.ownerId === uid)
    .filter((t) => {
      if (options?.status && options.status !== 'all' && t.status !== options.status) return false;
      if (options?.priority && options.priority !== 'all' && t.priority !== options.priority) {
        return false;
      }
      if (options?.category && options.category !== 'all' && t.category !== options.category) {
        return false;
      }
      if (options?.overdueOnly && !isTaskOverdue(t, nowMs)) return false;
      if (q) {
        const hay = `${t.title} ${t.description} ${t.contactName ?? ''} ${t.category}`.toLowerCase();
        if (!hay.includes(q)) return false;
      }
      return true;
    })
    .sort((a, b) => {
      if (a.status === 'completed' && b.status !== 'completed') return 1;
      if (b.status === 'completed' && a.status !== 'completed') return -1;
      const pDiff = priorityOrder[a.priority] - priorityOrder[b.priority];
      if (pDiff !== 0) return pDiff;
      if (a.dueDate && b.dueDate && a.dueDate !== b.dueDate) {
        return a.dueDate.localeCompare(b.dueDate);
      }
      return b.updatedAt.localeCompare(a.updatedAt);
    });
}

export function updateTask(
  uid: string,
  taskId: string,
  patch: Record<string, unknown>,
): TaskRecord {
  const store = getStore(uid);
  const existing = store.tasks.get(taskId);
  if (!existing || existing.ownerId !== uid) {
    throw new PlannerError('Task not found for this verified user.', 404, 'TASK_NOT_FOUND');
  }
  if (existing.status === 'cancelled') {
    throw new PlannerError('Cancelled tasks cannot be modified.', 409, 'TASK_TERMINAL_LOCK');
  }

  const title = patch.title !== undefined ? safeTrim(patch.title, 160) : existing.title;
  if (!title) {
    throw new PlannerError('Task title cannot be empty.', 400, 'INVALID_TASK_TITLE');
  }

  let dueDate = existing.dueDate;
  if (patch.dueDate !== undefined) {
    if (patch.dueDate === null || patch.dueDate === '') {
      dueDate = null;
    } else if (isIsoDate(patch.dueDate)) {
      dueDate = patch.dueDate.trim();
    } else {
      throw new PlannerError('dueDate must be YYYY-MM-DD.', 400, 'INVALID_DUE_DATE');
    }
  }

  let dueTime = existing.dueTime;
  if (patch.dueTime !== undefined) {
    if (patch.dueTime === null || patch.dueTime === '') {
      dueTime = null;
    } else if (isTime24(patch.dueTime)) {
      dueTime = patch.dueTime.trim();
    } else {
      throw new PlannerError('dueTime must be HH:MM.', 400, 'INVALID_DUE_TIME');
    }
  }

  const nextStatus: TaskStatus =
    patch.status !== undefined && VALID_TASK_STATUSES.has(patch.status as TaskStatus)
      ? (patch.status as TaskStatus)
      : existing.status;

  const recurrence: TaskRecurrence =
    patch.recurrence !== undefined && VALID_RECURRENCES.has(patch.recurrence as TaskRecurrence)
      ? (patch.recurrence as TaskRecurrence)
      : existing.recurrence;

  const nowIso = new Date().toISOString();
  const updated: TaskRecord = {
    ...existing,
    title,
    description:
      patch.description !== undefined ? safeTrim(patch.description, 1000) : existing.description,
    priority: VALID_PRIORITIES.has(patch.priority as TaskPriority)
      ? (patch.priority as TaskPriority)
      : existing.priority,
    category: VALID_CATEGORIES.has(patch.category as TaskCategory)
      ? (patch.category as TaskCategory)
      : existing.category,
    status: nextStatus,
    dueDate,
    dueTime,
    timezone: patch.timezone !== undefined ? normalizeTimezone(patch.timezone) : existing.timezone,
    recurrence,
    repeatIntervalDays:
      recurrence === 'custom_days'
        ? Math.max(
            1,
            Math.min(365, Math.floor(Number(patch.repeatIntervalDays ?? existing.repeatIntervalDays) || 2)),
          )
        : null,
    completedAt:
      nextStatus === 'completed'
        ? existing.completedAt ?? nowIso
        : nextStatus === 'pending' || nextStatus === 'in_progress'
          ? null
          : existing.completedAt,
    updatedAt: nowIso,
  };

  store.tasks.set(taskId, updated);
  return updated;
}

export function completeTask(
  uid: string,
  taskId: string,
  nowMs = Date.now(),
): { completedTask: TaskRecord; nextOccurrence: TaskRecord | null } {
  const store = getStore(uid);
  const existing = store.tasks.get(taskId);
  if (!existing || existing.ownerId !== uid) {
    throw new PlannerError('Task not found for this verified user.', 404, 'TASK_NOT_FOUND');
  }
  if (existing.status === 'cancelled') {
    throw new PlannerError('Cancelled tasks cannot be completed.', 409, 'TASK_TERMINAL_LOCK');
  }

  const completedIso = new Date(nowMs).toISOString();
  const completedTask: TaskRecord = {
    ...existing,
    status: 'completed',
    completedAt: existing.completedAt ?? completedIso,
    updatedAt: completedIso,
  };
  store.tasks.set(taskId, completedTask);

  let nextOccurrence: TaskRecord | null = null;
  if (existing.recurrence !== 'none' && existing.status !== 'completed') {
    const baseDate = existing.dueDate || getLocalDateAndTime(nowMs, existing.timezone).date;
    const nextDate = computeNextRecurrenceDate(
      baseDate,
      existing.recurrence,
      existing.repeatIntervalDays,
    );
    if (nextDate) {
      const nextDedup = `task_rec_${existing.id}_${nextDate}`;
      const spawned = createTask(uid, {
        title: existing.title,
        description: existing.description,
        priority: existing.priority,
        category: existing.category,
        dueDate: nextDate,
        dueTime: existing.dueTime,
        timezone: existing.timezone,
        recurrence: existing.recurrence,
        repeatIntervalDays: existing.repeatIntervalDays,
        contactId: existing.contactId,
        contactName: existing.contactName,
        dedupKey: nextDedup,
      });
      if (!spawned.duplicate) {
        nextOccurrence = spawned.task;
      }
    }
  }

  return { completedTask, nextOccurrence };
}

export function deleteTask(uid: string, taskId: string): boolean {
  const store = getStore(uid);
  const existing = store.tasks.get(taskId);
  if (!existing || existing.ownerId !== uid) return false;
  store.tasks.delete(taskId);
  if (existing.dedupKey && store.taskDedupKeys.get(existing.dedupKey) === taskId) {
    store.taskDedupKeys.delete(existing.dedupKey);
  }
  return true;
}

export function computeTaskStatistics(uid: string, nowMs = Date.now()): TaskStatisticsSummary {
  const store = getStore(uid);
  const all = Array.from(store.tasks.values()).filter((t) => t.ownerId === uid);
  const todayLocal = getLocalDateAndTime(nowMs, 'UTC').date;
  const sevenDaysAgoMs = nowMs - 7 * 86_400_000;

  const byCategory: Record<TaskCategory, number> = {
    work: 0,
    personal: 0,
    whatsapp_followup: 0,
    finance: 0,
    health: 0,
    study: 0,
    general: 0,
  };
  const byPriority: Record<TaskPriority, number> = {
    critical: 0,
    high: 0,
    normal: 0,
    low: 0,
  };

  let pendingCount = 0;
  let inProgressCount = 0;
  let completedCount = 0;
  let cancelledCount = 0;
  let overdueCount = 0;
  let dueTodayCount = 0;
  let completedLast7Days = 0;

  for (const t of all) {
    byCategory[t.category] = (byCategory[t.category] ?? 0) + 1;
    byPriority[t.priority] = (byPriority[t.priority] ?? 0) + 1;
    if (t.status === 'pending') pendingCount += 1;
    if (t.status === 'in_progress') inProgressCount += 1;
    if (t.status === 'completed') {
      completedCount += 1;
      if (t.completedAt) {
        const ms = Date.parse(t.completedAt);
        if (Number.isFinite(ms) && ms >= sevenDaysAgoMs) {
          completedLast7Days += 1;
        }
      }
    }
    if (t.status === 'cancelled') cancelledCount += 1;
    if (isTaskOverdue(t, nowMs)) overdueCount += 1;
    const localToday = getLocalDateAndTime(nowMs, t.timezone).date || todayLocal;
    if (t.dueDate === localToday && t.status !== 'completed' && t.status !== 'cancelled') {
      dueTodayCount += 1;
    }
  }

  const actionableTotal = all.length - cancelledCount;
  const completionRatePercent =
    actionableTotal > 0 ? Math.round((completedCount / actionableTotal) * 100) : 0;

  return {
    totalCount: all.length,
    pendingCount,
    inProgressCount,
    completedCount,
    cancelledCount,
    overdueCount,
    dueTodayCount,
    completionRatePercent,
    completedLast7Days,
    byCategory,
    byPriority,
  };
}

// ============================================================================
// 2. SMART REMINDERS & CATCH-UP SCHEDULER ENGINE
// ============================================================================

export function createReminder(
  uid: string,
  input: {
    id?: string;
    title: unknown;
    message?: unknown;
    scheduledDate: unknown;
    scheduledTime: unknown;
    timezone?: unknown;
    recurrence?: unknown;
    repeatIntervalDays?: unknown;
    dedupKey?: unknown;
    sourceEventId?: unknown;
    sourceTaskId?: unknown;
    contactId?: unknown;
    contactName?: unknown;
  },
): { reminder: ReminderRecord; duplicate: boolean } {
  const store = getStore(uid);
  const title = safeTrim(input.title, 160);
  if (!title) {
    throw new PlannerError('Reminder title is required.', 400, 'INVALID_REMINDER_TITLE');
  }
  if (!isIsoDate(input.scheduledDate)) {
    throw new PlannerError('scheduledDate must be YYYY-MM-DD.', 400, 'INVALID_DATE');
  }
  if (!isTime24(input.scheduledTime)) {
    throw new PlannerError('scheduledTime must be 24-hour HH:MM.', 400, 'INVALID_TIME');
  }

  const scheduledDate = input.scheduledDate.trim();
  const scheduledTime = input.scheduledTime.trim();
  const timezone = normalizeTimezone(input.timezone);
  const recurrence: ReminderRecurrence = VALID_RECURRENCES.has(
    input.recurrence as ReminderRecurrence,
  )
    ? (input.recurrence as ReminderRecurrence)
    : 'none';
  const repeatIntervalDays =
    recurrence === 'custom_days'
      ? Math.max(1, Math.min(365, Math.floor(Number(input.repeatIntervalDays) || 2)))
      : null;

  const autoDedup = `rem_${title.toLowerCase().replace(/[^a-z0-9]+/g, '_').slice(0, 48)}_${scheduledDate}_${scheduledTime}_${recurrence}`;
  const dedupKey = safeTrim(input.dedupKey, 128) || autoDedup;

  if (store.reminderDedupKeys.has(dedupKey)) {
    const existing = store.reminders.get(store.reminderDedupKeys.get(dedupKey)!);
    if (existing && existing.status !== 'cancelled') {
      return { reminder: existing, duplicate: true };
    }
  }

  const nowIso = new Date().toISOString();
  const nextTriggerAt = computeTriggerIsoFromLocal(scheduledDate, scheduledTime, timezone);
  const id = validIdOrNull(input.id) ?? `rem_${Date.now()}_${crypto.randomBytes(4).toString('hex')}`;

  const reminder: ReminderRecord = {
    id,
    ownerId: uid,
    title,
    message: safeTrim(input.message, 600) || title,
    scheduledDate,
    scheduledTime,
    timezone,
    recurrence,
    repeatIntervalDays,
    status: 'upcoming',
    deliveryStatus: 'pending',
    snoozeMinutes: null,
    snoozedUntil: null,
    nextTriggerAt,
    lastTriggeredAt: null,
    dedupKey,
    sourceEventId: validIdOrNull(input.sourceEventId),
    sourceTaskId: validIdOrNull(input.sourceTaskId),
    contactId: validIdOrNull(input.contactId),
    contactName: safeTrim(input.contactName, 100) || null,
    createdAt: nowIso,
    updatedAt: nowIso,
  };

  if (store.reminders.size >= MAX_REMINDERS_PER_USER) {
    const oldest = store.reminders.keys().next().value;
    if (oldest) store.reminders.delete(oldest);
  }
  store.reminders.set(reminder.id, reminder);
  store.reminderDedupKeys.set(dedupKey, reminder.id);

  return { reminder, duplicate: false };
}

export function listReminders(
  uid: string,
  options?: { filter?: string },
): ReminderRecord[] {
  const store = getStore(uid);
  const filter = safeTrim(options?.filter, 40) || 'all';
  return Array.from(store.reminders.values())
    .filter((r) => r.ownerId === uid)
    .filter((r) => {
      if (filter === 'upcoming') return r.status === 'upcoming' || r.status === 'snoozed';
      if (filter === 'triggered') return r.status === 'triggered';
      if (filter === 'completed') return r.status === 'completed' || r.status === 'cancelled';
      return true;
    })
    .sort((a, b) => a.nextTriggerAt.localeCompare(b.nextTriggerAt));
}

export function snoozeReminder(
  uid: string,
  reminderId: string,
  snoozeMinutes: number,
  nowMs = Date.now(),
): ReminderRecord {
  const store = getStore(uid);
  const existing = store.reminders.get(reminderId);
  if (!existing || existing.ownerId !== uid) {
    throw new PlannerError('Reminder not found for this verified user.', 404, 'REMINDER_NOT_FOUND');
  }
  if (existing.status === 'completed' || existing.status === 'cancelled') {
    throw new PlannerError(
      'Completed or cancelled reminders cannot be snoozed.',
      409,
      'REMINDER_TERMINAL_LOCK',
    );
  }
  const mins = Math.max(1, Math.min(10080, Math.floor(Number(snoozeMinutes) || 15)));
  const snoozedUntilIso = new Date(nowMs + mins * 60_000).toISOString();
  const localTarget = getLocalDateAndTime(nowMs + mins * 60_000, existing.timezone);

  const updated: ReminderRecord = {
    ...existing,
    scheduledDate: localTarget.date,
    scheduledTime: localTarget.time,
    status: 'snoozed',
    deliveryStatus: 'snoozed',
    snoozeMinutes: mins,
    snoozedUntil: snoozedUntilIso,
    nextTriggerAt: snoozedUntilIso,
    updatedAt: new Date(nowMs).toISOString(),
  };
  store.reminders.set(reminderId, updated);
  return updated;
}

export function rescheduleReminder(
  uid: string,
  reminderId: string,
  scheduledDate: unknown,
  scheduledTime: unknown,
  timezone?: unknown,
): ReminderRecord {
  const store = getStore(uid);
  const existing = store.reminders.get(reminderId);
  if (!existing || existing.ownerId !== uid) {
    throw new PlannerError('Reminder not found for this verified user.', 404, 'REMINDER_NOT_FOUND');
  }
  if (existing.status === 'completed' || existing.status === 'cancelled') {
    throw new PlannerError(
      'Completed or cancelled reminders cannot be rescheduled.',
      409,
      'REMINDER_TERMINAL_LOCK',
    );
  }
  if (!isIsoDate(scheduledDate) || !isTime24(scheduledTime)) {
    throw new PlannerError(
      'Valid scheduledDate (YYYY-MM-DD) and scheduledTime (HH:MM) are required.',
      400,
      'INVALID_SCHEDULE',
    );
  }
  const tz = timezone !== undefined ? normalizeTimezone(timezone) : existing.timezone;
  const nextTriggerAt = computeTriggerIsoFromLocal(scheduledDate.trim(), scheduledTime.trim(), tz);
  const updated: ReminderRecord = {
    ...existing,
    scheduledDate: scheduledDate.trim(),
    scheduledTime: scheduledTime.trim(),
    timezone: tz,
    status: 'upcoming',
    deliveryStatus: 'pending',
    snoozeMinutes: null,
    snoozedUntil: null,
    nextTriggerAt,
    updatedAt: new Date().toISOString(),
  };
  store.reminders.set(reminderId, updated);
  return updated;
}

export function updateReminder(
  uid: string,
  reminderId: string,
  patch: Record<string, unknown>,
): ReminderRecord {
  const store = getStore(uid);
  const existing = store.reminders.get(reminderId);
  if (!existing || existing.ownerId !== uid) {
    throw new PlannerError('Reminder not found for this verified user.', 404, 'REMINDER_NOT_FOUND');
  }
  if (existing.status === 'completed' || existing.status === 'cancelled') {
    throw new PlannerError(
      'Completed or cancelled reminders cannot be edited.',
      409,
      'REMINDER_TERMINAL_LOCK',
    );
  }

  const nextDate = patch.scheduledDate !== undefined ? patch.scheduledDate : existing.scheduledDate;
  const nextTime = patch.scheduledTime !== undefined ? patch.scheduledTime : existing.scheduledTime;
  if (!isIsoDate(nextDate) || !isTime24(nextTime)) {
    throw new PlannerError('Valid date and time are required.', 400, 'INVALID_SCHEDULE');
  }
  const tz = patch.timezone !== undefined ? normalizeTimezone(patch.timezone) : existing.timezone;
  const nextStatus: ReminderStatus =
    patch.status === 'cancelled' || patch.status === 'completed' || patch.status === 'upcoming'
      ? patch.status
      : existing.status;

  const recurrence: ReminderRecurrence =
    patch.recurrence !== undefined && VALID_RECURRENCES.has(patch.recurrence as ReminderRecurrence)
      ? (patch.recurrence as ReminderRecurrence)
      : existing.recurrence;

  const updated: ReminderRecord = {
    ...existing,
    title: patch.title !== undefined ? safeTrim(patch.title, 160) || existing.title : existing.title,
    message:
      patch.message !== undefined ? safeTrim(patch.message, 600) || existing.message : existing.message,
    scheduledDate: String(nextDate).trim(),
    scheduledTime: String(nextTime).trim(),
    timezone: tz,
    recurrence,
    repeatIntervalDays:
      recurrence === 'custom_days'
        ? Math.max(
            1,
            Math.min(365, Math.floor(Number(patch.repeatIntervalDays ?? existing.repeatIntervalDays) || 2)),
          )
        : null,
    status: nextStatus,
    deliveryStatus:
      nextStatus === 'cancelled'
        ? 'cancelled'
        : nextStatus === 'completed'
          ? 'completed'
          : existing.deliveryStatus,
    nextTriggerAt: computeTriggerIsoFromLocal(String(nextDate).trim(), String(nextTime).trim(), tz),
    updatedAt: new Date().toISOString(),
  };

  store.reminders.set(reminderId, updated);
  return updated;
}

export function completeReminder(
  uid: string,
  reminderId: string,
  nowMs = Date.now(),
): { completedReminder: ReminderRecord; nextOccurrence: ReminderRecord | null } {
  const store = getStore(uid);
  const existing = store.reminders.get(reminderId);
  if (!existing || existing.ownerId !== uid) {
    throw new PlannerError('Reminder not found for this verified user.', 404, 'REMINDER_NOT_FOUND');
  }
  if (existing.status === 'cancelled') {
    throw new PlannerError('Cancelled reminders cannot be completed.', 409, 'REMINDER_TERMINAL_LOCK');
  }

  const nowIso = new Date(nowMs).toISOString();
  const completedReminder: ReminderRecord = {
    ...existing,
    status: 'completed',
    deliveryStatus: 'completed',
    updatedAt: nowIso,
  };
  store.reminders.set(reminderId, completedReminder);

  let nextOccurrence: ReminderRecord | null = null;
  if (existing.recurrence !== 'none' && existing.status !== 'completed') {
    const nextDate = computeNextRecurrenceDate(
      existing.scheduledDate,
      existing.recurrence,
      existing.repeatIntervalDays,
    );
    if (nextDate) {
      const created = createReminder(uid, {
        title: existing.title,
        message: existing.message,
        scheduledDate: nextDate,
        scheduledTime: existing.scheduledTime,
        timezone: existing.timezone,
        recurrence: existing.recurrence,
        repeatIntervalDays: existing.repeatIntervalDays,
        dedupKey: `${existing.dedupKey}_next_${nextDate}`,
        sourceEventId: existing.sourceEventId,
        sourceTaskId: existing.sourceTaskId,
        contactId: existing.contactId,
        contactName: existing.contactName,
      });
      if (!created.duplicate) {
        nextOccurrence = created.reminder;
      }
    }
  }

  return { completedReminder, nextOccurrence };
}

export function updateReminderDeliveryStatus(
  uid: string,
  reminderId: string,
  deliveryStatus: ReminderDeliveryStatus,
): ReminderRecord {
  const store = getStore(uid);
  const existing = store.reminders.get(reminderId);
  if (!existing || existing.ownerId !== uid) {
    throw new PlannerError('Reminder not found for this verified user.', 404, 'REMINDER_NOT_FOUND');
  }
  const updated: ReminderRecord = {
    ...existing,
    deliveryStatus,
    updatedAt: new Date().toISOString(),
  };
  store.reminders.set(reminderId, updated);
  return updated;
}

export function deleteReminder(uid: string, reminderId: string): boolean {
  const store = getStore(uid);
  const existing = store.reminders.get(reminderId);
  if (!existing || existing.ownerId !== uid) return false;
  store.reminders.delete(reminderId);
  if (store.reminderDedupKeys.get(existing.dedupKey) === reminderId) {
    store.reminderDedupKeys.delete(existing.dedupKey);
  }
  return true;
}

/**
 * Reconciles due & missed reminders safely after downtime or app restart, preventing duplicates
 * and honoring Emergency Pause + notification permission honesty.
 */
export function reconcileUserReminders(
  uid: string,
  options?: { nowMs?: number; permissionGranted?: boolean; emergencyPaused?: boolean },
): {
  triggeredNow: ReminderRecord[];
  missedCatchups: ReminderRecord[];
  spawnedRecurrences: ReminderRecord[];
  skippedPaused: boolean;
} {
  if (options?.emergencyPaused) {
    return { triggeredNow: [], missedCatchups: [], spawnedRecurrences: [], skippedPaused: true };
  }

  const store = getStore(uid);
  const nowMs = options?.nowMs ?? Date.now();
  const nowIso = new Date(nowMs).toISOString();
  const triggeredNow: ReminderRecord[] = [];
  const missedCatchups: ReminderRecord[] = [];
  const spawnedRecurrences: ReminderRecord[] = [];

  for (const rem of Array.from(store.reminders.values())) {
    if (rem.ownerId !== uid) continue;
    if (rem.status !== 'upcoming' && rem.status !== 'snoozed') continue;
    const dueMs = Date.parse(rem.nextTriggerAt);
    if (!Number.isFinite(dueMs) || dueMs > nowMs) continue;

    const occurrenceKey = `${rem.id}:${rem.nextTriggerAt}`;
    if (store.deliveredOccurrences.has(occurrenceKey)) {
      continue;
    }
    store.deliveredOccurrences.add(occurrenceKey);

    const lagMs = nowMs - dueMs;
    const isCatchup = lagMs > 120_000;
    const deliveryStatus: ReminderDeliveryStatus =
      options?.permissionGranted === false
        ? 'permission_blocked'
        : isCatchup
          ? 'missed_catchup'
          : 'delivered';

    const updated: ReminderRecord = {
      ...rem,
      status: 'triggered',
      deliveryStatus,
      lastTriggeredAt: nowIso,
      updatedAt: nowIso,
    };
    store.reminders.set(rem.id, updated);
    triggeredNow.push(updated);
    if (isCatchup) missedCatchups.push(updated);

    if (rem.recurrence !== 'none') {
      const nextDate = computeNextRecurrenceDate(
        rem.scheduledDate,
        rem.recurrence,
        rem.repeatIntervalDays,
      );
      if (nextDate) {
        const spawned = createReminder(uid, {
          title: rem.title,
          message: rem.message,
          scheduledDate: nextDate,
          scheduledTime: rem.scheduledTime,
          timezone: rem.timezone,
          recurrence: rem.recurrence,
          repeatIntervalDays: rem.repeatIntervalDays,
          dedupKey: `${rem.dedupKey}_next_${nextDate}`,
          sourceEventId: rem.sourceEventId,
          sourceTaskId: rem.sourceTaskId,
          contactId: rem.contactId,
          contactName: rem.contactName,
        });
        if (!spawned.duplicate) {
          spawnedRecurrences.push(spawned.reminder);
        }
      }
    }
  }

  return { triggeredNow, missedCatchups, spawnedRecurrences, skippedPaused: false };
}

// ============================================================================
// 3. USER-APPROVED AUTOMATION RULES & EXECUTION ENGINE
// ============================================================================

export function createAutomationRule(
  uid: string,
  input: {
    id?: string;
    name: unknown;
    description?: unknown;
    enabled?: unknown;
    triggerType: unknown;
    conditionSenderMatch?: unknown;
    conditionKeywords?: unknown;
    conditionMinPriority?: unknown;
    conditionContactType?: unknown;
    quietHoursStart?: unknown;
    quietHoursEnd?: unknown;
    actionType: unknown;
    actionDelayMinutes?: unknown;
    actionTemplate?: unknown;
    requiresUserApproval?: unknown;
    maxRetries?: unknown;
    dedupWindowMinutes?: unknown;
    scheduleCronOrTime?: unknown;
    timezone?: unknown;
  },
): AutomationRuleRecord {
  const store = getStore(uid);
  const name = safeTrim(input.name, 120);
  if (!name) {
    throw new PlannerError('Automation rule name is required.', 400, 'INVALID_RULE_NAME');
  }
  if (!VALID_TRIGGER_TYPES.has(input.triggerType as AutomationTriggerType)) {
    throw new PlannerError('Invalid triggerType.', 400, 'INVALID_TRIGGER_TYPE');
  }
  if (!VALID_ACTION_TYPES.has(input.actionType as AutomationActionType)) {
    throw new PlannerError('Invalid actionType.', 400, 'INVALID_ACTION_TYPE');
  }

  const actionType = input.actionType as AutomationActionType;
  const triggerType = input.triggerType as AutomationTriggerType;
  if (
    (triggerType === 'scheduled_routine' || triggerType === 'daily_digest') &&
    actionType === 'prepare_whatsapp_reply_draft'
  ) {
    throw new PlannerError(
      'Scheduled automations cannot prepare WhatsApp replies without a source message event.',
      400,
      'SCHEDULED_ACTION_REQUIRES_EVENT',
    );
  }
  // Critical safety rule: WhatsApp message replies MUST ALWAYS require explicit user approval
  const requiresUserApproval =
    actionType === 'prepare_whatsapp_reply_draft'
      ? true
      : typeof input.requiresUserApproval === 'boolean'
        ? input.requiresUserApproval
        : true;

  const conditionKeywords = Array.isArray(input.conditionKeywords)
    ? input.conditionKeywords
        .map((k) => safeTrim(k, 60).toLowerCase())
        .filter((k) => k.length > 0)
        .slice(0, 10)
    : [];

  const minPriority =
    VALID_PRIORITIES.has(input.conditionMinPriority as CommunicationPriority)
      ? (input.conditionMinPriority as CommunicationPriority)
      : null;

  const validContactTypes = new Set<ContactType>([
    'personal',
    'work',
    'family',
    'client',
    'other',
  ]);
  const conditionContactType = validContactTypes.has(input.conditionContactType as ContactType)
    ? (input.conditionContactType as ContactType)
    : null;

  const quietHoursStart = isTime24(input.quietHoursStart) ? input.quietHoursStart.trim() : null;
  const quietHoursEnd = isTime24(input.quietHoursEnd) ? input.quietHoursEnd.trim() : null;

  const nowIso = new Date().toISOString();
  const id = validIdOrNull(input.id) ?? `rule_${Date.now()}_${crypto.randomBytes(4).toString('hex')}`;

  const rule: AutomationRuleRecord = {
    id,
    ownerId: uid,
    name,
    description: safeTrim(input.description, 400),
    enabled: typeof input.enabled === 'boolean' ? input.enabled : true,
    triggerType: input.triggerType as AutomationTriggerType,
    conditionSenderMatch: safeTrim(input.conditionSenderMatch, 100) || null,
    conditionKeywords,
    conditionMinPriority: minPriority,
    conditionContactType,
    quietHoursStart,
    quietHoursEnd,
    actionType,
    actionDelayMinutes: Math.max(0, Math.min(10080, Math.floor(Number(input.actionDelayMinutes) || 0))),
    actionTemplate: safeTrim(input.actionTemplate, 600) || name,
    requiresUserApproval,
    maxRetries: Math.max(0, Math.min(5, Math.floor(Number(input.maxRetries ?? 2)))),
    retryCount: 0,
    dedupWindowMinutes: Math.max(
      0,
      Math.min(10080, Math.floor(Number(input.dedupWindowMinutes ?? 15))),
    ),
    scheduleCronOrTime: normalizeAutomationSchedule(input.triggerType as AutomationTriggerType, input.scheduleCronOrTime),
    timezone: normalizeTimezone(input.timezone),
    lastRunAt: null,
    lastStatus: 'never_run',
    lastError: null,
    runCount: 0,
    createdAt: nowIso,
    updatedAt: nowIso,
  };

  if (store.rules.size >= MAX_RULES_PER_USER) {
    const oldest = store.rules.keys().next().value;
    if (oldest) store.rules.delete(oldest);
  }
  store.rules.set(rule.id, rule);
  return rule;
}

export function listAutomationRules(uid: string): AutomationRuleRecord[] {
  const store = getStore(uid);
  return Array.from(store.rules.values())
    .filter((r) => r.ownerId === uid)
    .sort((a, b) => b.updatedAt.localeCompare(a.updatedAt));
}

export function listAutomationExecutions(uid: string, limit = 60): AutomationExecutionRecord[] {
  const store = getStore(uid);
  return store.executions
    .filter((e) => e.ownerId === uid)
    .slice(0, Math.max(1, Math.min(200, limit)));
}

export function toggleAutomationRule(
  uid: string,
  ruleId: string,
  enabled: boolean,
): AutomationRuleRecord {
  const store = getStore(uid);
  const existing = store.rules.get(ruleId);
  if (!existing || existing.ownerId !== uid) {
    throw new PlannerError('Automation rule not found.', 404, 'RULE_NOT_FOUND');
  }
  const updated: AutomationRuleRecord = {
    ...existing,
    enabled,
    updatedAt: new Date().toISOString(),
  };
  store.rules.set(ruleId, updated);
  return updated;
}

export function updateAutomationRule(
  uid: string,
  ruleId: string,
  patch: Record<string, unknown>,
): AutomationRuleRecord {
  const store = getStore(uid);
  const existing = store.rules.get(ruleId);
  if (!existing || existing.ownerId !== uid) {
    throw new PlannerError('Automation rule not found.', 404, 'RULE_NOT_FOUND');
  }
  const nextAction = VALID_ACTION_TYPES.has(patch.actionType as AutomationActionType)
    ? (patch.actionType as AutomationActionType)
    : existing.actionType;
  const nextTrigger = VALID_TRIGGER_TYPES.has(patch.triggerType as AutomationTriggerType)
    ? (patch.triggerType as AutomationTriggerType)
    : existing.triggerType;
  const nextSchedule = patch.scheduleCronOrTime !== undefined
    ? normalizeAutomationSchedule(nextTrigger, patch.scheduleCronOrTime)
    : normalizeAutomationSchedule(nextTrigger, existing.scheduleCronOrTime);
  if (
    (nextTrigger === 'scheduled_routine' || nextTrigger === 'daily_digest') &&
    nextAction === 'prepare_whatsapp_reply_draft'
  ) {
    throw new PlannerError(
      'Scheduled automations cannot prepare WhatsApp replies without a source message event.',
      400,
      'SCHEDULED_ACTION_REQUIRES_EVENT',
    );
  }

  const updated: AutomationRuleRecord = {
    ...existing,
    name: patch.name !== undefined ? safeTrim(patch.name, 120) || existing.name : existing.name,
    description:
      patch.description !== undefined ? safeTrim(patch.description, 400) : existing.description,
    enabled: typeof patch.enabled === 'boolean' ? patch.enabled : existing.enabled,
    triggerType: nextTrigger,
    conditionSenderMatch:
      patch.conditionSenderMatch !== undefined
        ? safeTrim(patch.conditionSenderMatch, 100) || null
        : existing.conditionSenderMatch,
    conditionKeywords: Array.isArray(patch.conditionKeywords)
      ? patch.conditionKeywords
          .map((k) => safeTrim(k, 60).toLowerCase())
          .filter(Boolean)
          .slice(0, 10)
      : existing.conditionKeywords,
    conditionMinPriority:
      patch.conditionMinPriority === null
        ? null
        : VALID_PRIORITIES.has(patch.conditionMinPriority as CommunicationPriority)
          ? (patch.conditionMinPriority as CommunicationPriority)
          : existing.conditionMinPriority,
    quietHoursStart:
      patch.quietHoursStart !== undefined
        ? isTime24(patch.quietHoursStart)
          ? patch.quietHoursStart.trim()
          : null
        : existing.quietHoursStart,
    quietHoursEnd:
      patch.quietHoursEnd !== undefined
        ? isTime24(patch.quietHoursEnd)
          ? patch.quietHoursEnd.trim()
          : null
        : existing.quietHoursEnd,
    actionType: nextAction,
    actionDelayMinutes:
      patch.actionDelayMinutes !== undefined
        ? Math.max(0, Math.min(10080, Math.floor(Number(patch.actionDelayMinutes) || 0)))
        : existing.actionDelayMinutes,
    actionTemplate:
      patch.actionTemplate !== undefined
        ? safeTrim(patch.actionTemplate, 600) || existing.actionTemplate
        : existing.actionTemplate,
    requiresUserApproval:
      nextAction === 'prepare_whatsapp_reply_draft'
        ? true
        : typeof patch.requiresUserApproval === 'boolean'
          ? patch.requiresUserApproval
          : existing.requiresUserApproval,
    maxRetries:
      patch.maxRetries !== undefined
        ? Math.max(0, Math.min(5, Math.floor(Number(patch.maxRetries) || 0)))
        : existing.maxRetries,
    dedupWindowMinutes:
      patch.dedupWindowMinutes !== undefined
        ? Math.max(0, Math.min(10080, Math.floor(Number(patch.dedupWindowMinutes) || 0)))
        : existing.dedupWindowMinutes,
    scheduleCronOrTime: nextSchedule,
    timezone: patch.timezone !== undefined ? normalizeTimezone(patch.timezone) : existing.timezone,
    updatedAt: new Date().toISOString(),
  };
  store.rules.set(ruleId, updated);
  return updated;
}

export function deleteAutomationRule(uid: string, ruleId: string): boolean {
  const store = getStore(uid);
  const existing = store.rules.get(ruleId);
  if (!existing || existing.ownerId !== uid) return false;
  store.rules.delete(ruleId);
  return true;
}

function priorityRank(p: CommunicationPriority): number {
  if (p === 'critical') return 4;
  if (p === 'high') return 3;
  if (p === 'normal') return 2;
  return 1;
}

function recordExecution(
  store: UserPlannerStore,
  entry: AutomationExecutionRecord,
  rule: AutomationRuleRecord,
): AutomationExecutionRecord {
  store.executions = [entry, ...store.executions].slice(0, MAX_EXECUTIONS_PER_USER);
  store.rules.set(rule.id, {
    ...rule,
    lastRunAt: entry.executedAt,
    lastStatus: entry.status,
    lastError: entry.errorMessage,
    runCount: entry.status === 'success' || entry.status === 'awaiting_approval' ? rule.runCount + 1 : rule.runCount,
    retryCount:
      entry.status === 'retrying'
        ? Math.min(rule.maxRetries, rule.retryCount + 1)
        : entry.status === 'success' || entry.status === 'awaiting_approval'
          ? 0
          : rule.retryCount,
    updatedAt: entry.executedAt,
  });
  return entry;
}

export function executeAutomationRule(params: {
  uid: string;
  ruleId: string;
  emergencyPaused: boolean;
  sourceEvent?: CommunicationEventRecord;
  sourceEntityId?: string;
  nowMs?: number;
  simulateFailureOnce?: boolean;
  onPrepareReplyDraft?: (info: {
    rule: AutomationRuleRecord;
    event?: CommunicationEventRecord;
    draftText: string;
  }) => string | null;
}): AutomationExecutionRecord {
  const {
    uid,
    ruleId,
    emergencyPaused,
    sourceEvent,
    sourceEntityId,
    nowMs = Date.now(),
    simulateFailureOnce = false,
    onPrepareReplyDraft,
  } = params;
  const store = getStore(uid);
  const rule = store.rules.get(ruleId);
  if (!rule || rule.ownerId !== uid) {
    throw new PlannerError('Automation rule not found.', 404, 'RULE_NOT_FOUND');
  }

  const nowIso = new Date(nowMs).toISOString();
  const baseDedup = `${rule.id}:${sourceEvent?.id ?? sourceEntityId ?? rule.triggerType}`;

  const mkExec = (
    status: AutomationExecutionStatus,
    summary: string,
    extra?: {
      createdEntityId?: string | null;
      errorMessage?: string | null;
      attemptNumber?: number;
    },
  ): AutomationExecutionRecord =>
    recordExecution(
      store,
      {
        id: `exec_${nowMs}_${crypto.randomBytes(4).toString('hex')}`,
        ownerId: uid,
        ruleId: rule.id,
        ruleName: rule.name,
        triggerType: rule.triggerType,
        actionType: rule.actionType,
        status,
        attemptNumber: extra?.attemptNumber ?? 1,
        dedupKey: `${baseDedup}:${nowMs}`,
        sourceEntityId: sourceEvent?.id ?? sourceEntityId ?? null,
        createdEntityId: extra?.createdEntityId ?? null,
        summary: summary.slice(0, 300),
        errorMessage: extra?.errorMessage ? extra.errorMessage.slice(0, 240) : null,
        executedAt: nowIso,
        createdAt: nowIso,
      },
      rule,
    );

  // 1. Emergency Pause check ALWAYS wins
  if (emergencyPaused) {
    return mkExec('skipped_paused', 'Blocked immediately because Emergency Pause is active.');
  }

  // 2. Quiet Hours check
  if (isWithinQuietHours(nowMs, rule.timezone, rule.quietHoursStart, rule.quietHoursEnd)) {
    return mkExec(
      'skipped_quiet_hours',
      `Skipped during configured quiet hours (${rule.quietHoursStart}–${rule.quietHoursEnd} ${rule.timezone}).`,
    );
  }

  // 3. Deduplication window check
  if (rule.dedupWindowMinutes > 0) {
    const lastExecMs = store.ruleDedupTimestamps.get(baseDedup);
    if (lastExecMs !== undefined && nowMs - lastExecMs < rule.dedupWindowMinutes * 60_000) {
      return mkExec(
        'skipped_duplicate',
        `Deduplicated within ${rule.dedupWindowMinutes}m window to prevent repeat trigger.`,
      );
    }
  }

  // 4. Failure / retry simulation or handling
  if (simulateFailureOnce) {
    const attempt = rule.retryCount + 1;
    const canRetry = attempt <= rule.maxRetries;
    return mkExec(
      canRetry ? 'retrying' : 'failed',
      canRetry
        ? `Transient execution error (attempt ${attempt}/${rule.maxRetries}); queued for retry.`
        : `Execution failed after exhausting ${rule.maxRetries} retry attempt(s).`,
      { attemptNumber: attempt, errorMessage: 'Simulated transient automation handler failure' },
    );
  }

  store.ruleDedupTimestamps.set(baseDedup, nowMs);

  const senderLabel = sourceEvent?.matchedContactName || sourceEvent?.senderName || 'WhatsApp Contact';
  const renderedTemplate = rule.actionTemplate
    .replace(/\{\{sender\}\}/gi, senderLabel)
    .replace(/\{\{message\}\}/gi, sourceEvent?.summary ?? '');

  // 5. Execute safe Phase 8 action
  if (rule.actionType === 'prepare_whatsapp_reply_draft') {
    const draftId = onPrepareReplyDraft?.({
      rule,
      event: sourceEvent,
      draftText: renderedTemplate || `Hi ${senderLabel}, I received your message and will follow up shortly.`,
    }) ?? null;
    return mkExec(
      'awaiting_approval',
      `Prepared WhatsApp reply draft for ${senderLabel}. Auto-sending is disabled; awaiting explicit approval.`,
      { createdEntityId: draftId },
    );
  }

  if (rule.actionType === 'create_followup_task') {
    const localDue = getLocalDateAndTime(nowMs + rule.actionDelayMinutes * 60_000, rule.timezone);
    const { task } = createTask(uid, {
      title: (renderedTemplate || `Follow up with ${senderLabel}`).slice(0, 160),
      description: sourceEvent ? `Triggered by WhatsApp ${sourceEvent.eventType} from ${senderLabel}` : rule.description,
      priority: sourceEvent?.priority ?? 'high',
      category: 'whatsapp_followup',
      dueDate: localDue.date,
      dueTime: localDue.time,
      timezone: rule.timezone,
      sourceEventId: sourceEvent?.id ?? null,
      contactId: sourceEvent?.matchedContactId ?? null,
      contactName: senderLabel,
      dedupKey: `auto_task_${baseDedup}`,
    });
    return mkExec('success', `Created follow-up task "${task.title}".`, {
      createdEntityId: task.id,
    });
  }

  if (rule.actionType === 'create_smart_reminder') {
    const triggerMs = nowMs + Math.max(1, rule.actionDelayMinutes || 15) * 60_000;
    const localTarget = getLocalDateAndTime(triggerMs, rule.timezone);
    const { reminder } = createReminder(uid, {
      title: (renderedTemplate || `Reminder: ${senderLabel}`).slice(0, 160),
      message: sourceEvent?.summary || rule.description || renderedTemplate,
      scheduledDate: localTarget.date,
      scheduledTime: localTarget.time,
      timezone: rule.timezone,
      sourceEventId: sourceEvent?.id ?? null,
      contactId: sourceEvent?.matchedContactId ?? null,
      contactName: senderLabel,
      dedupKey: `auto_rem_${baseDedup}_${localTarget.date}`,
    });
    return mkExec('success', `Scheduled smart reminder "${reminder.title}" (${localTarget.date} ${localTarget.time}).`, {
      createdEntityId: reminder.id,
    });
  }

  if (rule.actionType === 'prepare_daily_digest') {
    const stats = computeTaskStatistics(uid, nowMs);
    const upcomingCount = listReminders(uid, { filter: 'upcoming' }).length;
    return mkExec(
      'success',
      `Daily digest prepared: ${stats.pendingCount} pending, ${stats.overdueCount} overdue task(s), ${upcomingCount} upcoming reminder(s).`,
    );
  }

  return mkExec('awaiting_approval', `Flagged "${senderLabel}" event for user review and approval.`);
}

export function evaluateAutomationRulesForEvent(params: {
  uid: string;
  event: CommunicationEventRecord;
  emergencyPaused: boolean;
  contactType?: ContactType | null;
  nowMs?: number;
  onPrepareReplyDraft?: (info: {
    rule: AutomationRuleRecord;
    event?: CommunicationEventRecord;
    draftText: string;
  }) => string | null;
}): AutomationExecutionRecord[] {
  const { uid, event, emergencyPaused, contactType, nowMs = Date.now(), onPrepareReplyDraft } = params;
  const rules = listAutomationRules(uid).filter((r) => r.enabled);
  const executions: AutomationExecutionRecord[] = [];

  for (const rule of rules) {
    // Match trigger type
    const matchesTrigger =
      (rule.triggerType === 'whatsapp_message_received' && event.eventType === 'message') ||
      (rule.triggerType === 'whatsapp_missed_call' && event.eventType === 'missed_call') ||
      (rule.triggerType === 'high_priority_event' &&
        (event.priority === 'critical' || event.priority === 'high')) ||
      rule.triggerType === 'keyword_match';

    if (!matchesTrigger) continue;

    if (rule.conditionSenderMatch) {
      const senderHay = `${event.senderName} ${event.matchedContactName ?? ''}`.toLowerCase();
      if (!senderHay.includes(rule.conditionSenderMatch.toLowerCase())) continue;
    }

    if (rule.conditionKeywords.length > 0) {
      const msgLower = `${event.messageText} ${event.summary}`.toLowerCase();
      if (!rule.conditionKeywords.some((kw) => msgLower.includes(kw))) continue;
    }

    if (rule.conditionMinPriority) {
      if (priorityRank(event.priority) < priorityRank(rule.conditionMinPriority)) continue;
    }

    if (rule.conditionContactType && contactType && rule.conditionContactType !== contactType) {
      continue;
    }

    executions.push(
      executeAutomationRule({
        uid,
        ruleId: rule.id,
        emergencyPaused,
        sourceEvent: event,
        nowMs,
        onPrepareReplyDraft,
      }),
    );
  }

  return executions;
}

// ============================================================================
// 4. PLANNER DASHBOARD AGGREGATOR & CLIENT SYNC HYDRATION
// ============================================================================

export function buildPlannerDashboard(
  uid: string,
  emergencyPause: boolean,
  nowMs = Date.now(),
): PlannerDashboardSummary {
  const stats = computeTaskStatistics(uid, nowMs);
  const allTasks = listTasks(uid, { nowMs });
  const localToday = getLocalDateAndTime(nowMs, 'UTC').date;

  const todaysTasks = allTasks.filter((t) => {
    if (t.status === 'cancelled' || t.status === 'completed') return false;
    const tzToday = getLocalDateAndTime(nowMs, t.timezone).date || localToday;
    return t.dueDate === tzToday;
  });
  const overdueTasks = allTasks.filter((t) => isTaskOverdue(t, nowMs));
  const completedTasks = allTasks
    .filter((t) => t.status === 'completed')
    .sort((a, b) => (b.completedAt ?? b.updatedAt).localeCompare(a.completedAt ?? a.updatedAt));

  const allReminders = listReminders(uid, { filter: 'all' });
  const upcomingReminders = allReminders.filter(
    (r) => r.status === 'upcoming' || r.status === 'snoozed',
  );
  const dueOrMissedReminders = allReminders.filter(
    (r) => r.status === 'triggered' || r.deliveryStatus === 'missed_catchup' || r.deliveryStatus === 'permission_blocked',
  );

  const activeAutomations = listAutomationRules(uid).filter((r) => r.enabled);
  const recentExecutions = listAutomationExecutions(uid, 20);

  const aiInsights: string[] = [];
  if (emergencyPause) {
    aiInsights.push(
      'Emergency Pause is active — all scheduled routines, automation executions, and reminder dispatches are paused.',
    );
  }
  if (overdueTasks.length > 0) {
    aiInsights.push(
      `${overdueTasks.length} overdue task(s) need attention (${overdueTasks[0].title}).`,
    );
  }
  if (dueOrMissedReminders.length > 0) {
    aiInsights.push(
      `${dueOrMissedReminders.length} reminder alert(s) triggered or awaiting catch-up acknowledgment.`,
    );
  }
  if (aiInsights.length === 0) {
    if (stats.totalCount === 0 && upcomingReminders.length === 0) {
      aiInsights.push(
        'No active tasks or reminders yet. Add a task, create a smart reminder, or convert a WhatsApp action suggestion.',
      );
    } else {
      aiInsights.push(
        `${stats.completionRatePercent}% completion rate (${stats.completedLast7Days} completed in the last 7 days) across ${activeAutomations.length} active automation rule(s).`,
      );
    }
  }

  return {
    stats,
    todaysTasks,
    overdueTasks,
    completedTasks,
    upcomingReminders,
    dueOrMissedReminders,
    activeAutomations,
    recentExecutions,
    aiInsights,
    emergencyPause,
  };
}

/** Replaces a user's in-memory planner snapshot from their trusted persistence source. */
export function replacePlannerStoreFromClient(params: {
  uid: string;
  tasks?: unknown[];
  reminders?: unknown[];
  automationRules?: unknown[];
  automationExecutions?: unknown[];
}): void {
  stores.delete(params.uid);
  hydratePlannerStoreFromClient(params);
}

export function hydratePlannerStoreFromClient(params: {
  uid: string;
  tasks?: unknown[];
  reminders?: unknown[];
  automationRules?: unknown[];
  automationExecutions?: unknown[];
}): void {
  const { uid, tasks = [], reminders = [], automationRules = [], automationExecutions = [] } = params;
  const store = getStore(uid);

  if (Array.isArray(tasks)) {
    for (const raw of tasks.slice(0, MAX_TASKS_PER_USER)) {
      if (!raw || typeof raw !== 'object') continue;
      const t = raw as TaskRecord;
      if (t.ownerId === uid && t.id && t.title && !store.tasks.has(t.id)) {
        store.tasks.set(t.id, t);
        if (t.dedupKey) store.taskDedupKeys.set(t.dedupKey, t.id);
      }
    }
  }

  if (Array.isArray(reminders)) {
    for (const raw of reminders.slice(0, MAX_REMINDERS_PER_USER)) {
      if (!raw || typeof raw !== 'object') continue;
      const r = raw as ReminderRecord;
      if (r.ownerId === uid && r.id && r.title && !store.reminders.has(r.id)) {
        store.reminders.set(r.id, r);
        if (r.dedupKey) store.reminderDedupKeys.set(r.dedupKey, r.id);
      }
    }
  }

  if (Array.isArray(automationRules)) {
    for (const raw of automationRules.slice(0, MAX_RULES_PER_USER)) {
      if (!raw || typeof raw !== 'object') continue;
      const rule = raw as AutomationRuleRecord;
      if (rule.ownerId === uid && rule.id && rule.name && !store.rules.has(rule.id)) {
        store.rules.set(rule.id, rule);
      }
    }
  }

  if (Array.isArray(automationExecutions)) {
    const existingIds = new Set(store.executions.map((e) => e.id));
    for (const raw of automationExecutions.slice(0, MAX_EXECUTIONS_PER_USER)) {
      if (!raw || typeof raw !== 'object') continue;
      const ex = raw as AutomationExecutionRecord;
      if (ex.ownerId === uid && ex.id && !existingIds.has(ex.id)) {
        store.executions.push(ex);
        existingIds.add(ex.id);
      }
    }
    store.executions.sort((a, b) => b.executedAt.localeCompare(a.executedAt));
    store.executions = store.executions.slice(0, MAX_EXECUTIONS_PER_USER);
  }
}

export function startBackgroundPlannerScheduler(options: {
  isEmergencyPaused: (uid: string) => boolean;
  onRemindersTriggered?: (uid: string, triggered: ReminderRecord[]) => void;
  intervalMs?: number;
}): { stop: () => void } {
  const intervalMs = Math.max(5_000, options.intervalMs ?? 30_000);
  const timer = setInterval(() => {
    const nowMs = Date.now();
    for (const uid of getActivePlannerUids()) {
      const paused = options.isEmergencyPaused(uid);
      if (paused) continue;
      const outcome = reconcileUserReminders(uid, {
        nowMs,
        emergencyPaused: paused,
      });
      if (outcome.triggeredNow.length > 0) {
        options.onRemindersTriggered?.(uid, outcome.triggeredNow);
      }
    }
  }, intervalMs);

  // Never keep Node test processes alive solely due to the scheduler interval
  if (typeof timer.unref === 'function') {
    timer.unref();
  }

  return {
    stop: () => clearInterval(timer),
  };
}

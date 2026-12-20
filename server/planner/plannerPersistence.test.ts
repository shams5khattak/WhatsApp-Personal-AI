import assert from 'node:assert/strict';
import test from 'node:test';
import {
  createTask,
  createReminder,
  createAutomationRule,
  updateAutomationRule,
  isAutomationScheduleDue,
  reconcileUserReminders,
  listTasks,
  replacePlannerStoreFromClient,
  resetPlannerStoreForTests,
} from './plannerService.ts';

test('replacing a planner snapshot removes stale in-memory records', () => {
  const uid = 'planner-persistence-test-user';
  resetPlannerStoreForTests(uid);

  const first = createTask(uid, { title: 'Old task' }).task;
  const persistedTask = { ...first, id: 'persisted_task', title: 'Persisted task' };

  replacePlannerStoreFromClient({
    uid,
    tasks: [persistedTask],
    reminders: [],
    automationRules: [],
    automationExecutions: [],
  });

  const tasks = listTasks(uid);
  assert.equal(tasks.length, 1);
  assert.equal(tasks[0]?.id, 'persisted_task');
  assert.equal(tasks[0]?.title, 'Persisted task');

  resetPlannerStoreForTests(uid);
});


test('reminder reconciliation marks overdue reminders as catch-up and is idempotent', () => {
  const uid = 'planner-reminder-catchup-test';
  resetPlannerStoreForTests(uid);
  const { reminder } = createReminder(uid, {
    id: 'catchup_reminder',
    title: 'Catch-up reminder',
    scheduledDate: '2020-01-01',
    scheduledTime: '09:00',
    timezone: 'UTC',
  });

  const first = reconcileUserReminders(uid, {
    nowMs: Date.parse('2020-01-01T12:00:00.000Z'),
  });
  assert.equal(first.missedCatchups.length, 1);
  assert.equal(first.triggeredNow[0]?.id, reminder.id);
  assert.equal(first.triggeredNow[0]?.deliveryStatus, 'missed_catchup');

  const second = reconcileUserReminders(uid, {
    nowMs: Date.parse('2020-01-01T12:01:00.000Z'),
  });
  assert.equal(second.triggeredNow.length, 0);
  assert.equal(second.missedCatchups.length, 0);
  resetPlannerStoreForTests(uid);
});

test('reminder reconciliation honors Emergency Pause without consuming due reminders', () => {
  const uid = 'planner-reminder-pause-test';
  resetPlannerStoreForTests(uid);
  const { reminder } = createReminder(uid, {
    id: 'paused_reminder',
    title: 'Paused reminder',
    scheduledDate: '2020-01-01',
    scheduledTime: '09:00',
    timezone: 'UTC',
  });

  const paused = reconcileUserReminders(uid, {
    nowMs: Date.parse('2020-01-01T09:00:00.000Z'),
    emergencyPaused: true,
  });
  assert.equal(paused.skippedPaused, true);
  assert.equal(paused.triggeredNow.length, 0);

  const resumed = reconcileUserReminders(uid, {
    nowMs: Date.parse('2020-01-01T09:00:00.000Z'),
  });
  assert.equal(resumed.triggeredNow[0]?.id, reminder.id);
  resetPlannerStoreForTests(uid);
});

test('reminder reconciliation records missing notification permission honestly', () => {
  const uid = 'planner-reminder-permission-test';
  resetPlannerStoreForTests(uid);
  createReminder(uid, {
    id: 'permission_reminder',
    title: 'Permission reminder',
    scheduledDate: '2020-01-01',
    scheduledTime: '09:00',
    timezone: 'UTC',
  });

  const outcome = reconcileUserReminders(uid, {
    nowMs: Date.parse('2020-01-01T09:00:00.000Z'),
    permissionGranted: false,
  });
  assert.equal(outcome.triggeredNow[0]?.deliveryStatus, 'permission_blocked');
  resetPlannerStoreForTests(uid);
});

test('scheduled automation requires a valid local HH:MM time', () => {
  const uid = 'automation-schedule-validation-test';
  resetPlannerStoreForTests(uid);
  assert.throws(() => createAutomationRule(uid, {
    name: 'Invalid schedule',
    triggerType: 'scheduled_routine',
    actionType: 'prepare_daily_digest',
    scheduleCronOrTime: 'every morning',
    timezone: 'UTC',
  }), (error: unknown) => error instanceof Error && (error as Error & { code?: string }).code === 'INVALID_AUTOMATION_SCHEDULE');
  const rule = createAutomationRule(uid, {
    name: 'Daily digest',
    triggerType: 'daily_digest',
    actionType: 'prepare_daily_digest',
    scheduleCronOrTime: '09:30',
    timezone: 'UTC',
  });
  assert.equal(rule.scheduleCronOrTime, '09:30');
  resetPlannerStoreForTests(uid);
});

test('scheduled automations reject WhatsApp reply drafts without a source message', () => {
  const uid = 'automation-scheduled-reply-safety-test';
  resetPlannerStoreForTests(uid);
  assert.throws(() => createAutomationRule(uid, {
    name: 'Unsafe scheduled reply',
    triggerType: 'scheduled_routine',
    actionType: 'prepare_whatsapp_reply_draft',
    scheduleCronOrTime: '10:00',
    timezone: 'UTC',
  }), (error: unknown) =>
    error instanceof Error &&
    (error as Error & { code?: string }).code === 'SCHEDULED_ACTION_REQUIRES_EVENT'
  );

  const rule = createAutomationRule(uid, {
    name: 'Safe daily digest',
    triggerType: 'daily_digest',
    actionType: 'prepare_daily_digest',
    scheduleCronOrTime: '10:00',
    timezone: 'UTC',
  });
  assert.throws(() => updateAutomationRule(uid, rule.id, {
    actionType: 'prepare_whatsapp_reply_draft',
  }), (error: unknown) =>
    error instanceof Error &&
    (error as Error & { code?: string }).code === 'SCHEDULED_ACTION_REQUIRES_EVENT'
  );
  resetPlannerStoreForTests(uid);
});

test('daily automation is due after local time once per local calendar day', () => {
  const uid = 'automation-schedule-due-test';
  resetPlannerStoreForTests(uid);
  const rule = createAutomationRule(uid, {
    name: 'Daily routine',
    triggerType: 'scheduled_routine',
    actionType: 'create_followup_task',
    scheduleCronOrTime: '09:30',
    timezone: 'Asia/Karachi',
  });
  const before = Date.parse('2026-12-18T04:29:00.000Z');
  const after = Date.parse('2026-12-18T04:30:00.000Z');
  assert.equal(isAutomationScheduleDue(rule, before), false);
  assert.equal(isAutomationScheduleDue(rule, after), true);
  assert.equal(isAutomationScheduleDue({ ...rule, lastRunAt: new Date(after).toISOString() }, after + 60_000), false);
  const nextDay = Date.parse('2026-12-19T04:30:00.000Z');
  assert.equal(isAutomationScheduleDue({ ...rule, lastRunAt: new Date(after).toISOString() }, nextDay), true);
  resetPlannerStoreForTests(uid);
});

test('scheduled task deduplication survives a Firestore-style cold-start hydration', () => {
  const uid = 'planner-task-dedup-hydration-test';
  resetPlannerStoreForTests(uid);
  const dedupKey = 'auto_task_rule_daily_2026-12-20';
  const first = createTask(uid, {
    title: 'Daily follow-up',
    dedupKey,
  }).task;

  replacePlannerStoreFromClient({
    uid,
    tasks: [first],
    reminders: [],
    automationRules: [],
    automationExecutions: [],
  });

  const retried = createTask(uid, {
    title: 'Daily follow-up',
    dedupKey,
  });
  assert.equal(retried.duplicate, true);
  assert.equal(retried.task.id, first.id);
  resetPlannerStoreForTests(uid);
});

test('scheduled reminder deduplication survives a Firestore-style cold-start hydration', () => {
  const uid = 'planner-reminder-dedup-hydration-test';
  resetPlannerStoreForTests(uid);
  const dedupKey = 'auto_rem_rule_daily_2026-12-20';
  const first = createReminder(uid, {
    title: 'Daily check-in',
    scheduledDate: '2026-12-20',
    scheduledTime: '10:00',
    timezone: 'Asia/Karachi',
    dedupKey,
  }).reminder;

  replacePlannerStoreFromClient({
    uid,
    tasks: [],
    reminders: [first],
    automationRules: [],
    automationExecutions: [],
  });

  const retried = createReminder(uid, {
    title: 'Daily check-in',
    scheduledDate: '2026-12-20',
    scheduledTime: '10:00',
    timezone: 'Asia/Karachi',
    dedupKey,
  });
  assert.equal(retried.duplicate, true);
  assert.equal(retried.reminder.id, first.id);
  resetPlannerStoreForTests(uid);
});

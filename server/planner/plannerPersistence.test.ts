import assert from 'node:assert/strict';
import test from 'node:test';
import {
  createTask,
  createReminder,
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

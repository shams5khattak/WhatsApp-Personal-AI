import assert from 'node:assert/strict';
import test from 'node:test';
import {
  createTask,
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

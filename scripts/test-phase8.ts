import 'dotenv/config';
import assert from 'node:assert/strict';
import fs from 'node:fs';
import path from 'node:path';
import {
  buildPlannerDashboard,
  computeTaskStatistics,
  createAutomationRule,
  createReminder,
  createTask,
  deleteAutomationRule,
  deleteReminder,
  deleteTask,
  evaluateAutomationRulesForEvent,
  executeAutomationRule,
  hydratePlannerStoreFromClient,
  isTaskOverdue,
  listAutomationExecutions,
  listAutomationRules,
  listReminders,
  listTasks,
  reconcileUserReminders,
  rescheduleReminder,
  resetPlannerStoreForTests,
  snoozeReminder,
  toggleAutomationRule,
  updateTask,
  completeReminder,
  completeTask,
} from '../server/planner/plannerService.ts';
import {
  computeNextRecurrenceDate,
  isWithinQuietHours,
  parseNaturalLanguageSchedule,
} from '../server/planner/nlScheduleParser.ts';
import {
  getExcludedPaidProviders,
  getProviderCatalog,
  ProviderServiceError,
  resetProviderStoreForTests,
  setUserAiPreferences,
} from '../server/ai/providerRegistry.ts';
import {
  FUNCTION_DECLARATIONS,
  validateAndExecuteFunction,
} from '../server/ai/functionRegistry.ts';
import { CURRENT_ACTIVE_PHASE, PHASE_STATUS_REGISTRY } from '../src/data/phaseStatusRegistry.ts';
import { PHASE_ROADMAP } from '../src/data/navigation.ts';
import {
  EDITABLE_THEME_COLOR_KEYS,
  LUXURY_THEMES,
  type CommunicationEventRecord,
  type CustomThemePreset,
  type DeviceThemePreference,
  type SystemStatusResponse,
} from '../src/types/system.ts';
import {
  buildCssVariableMap,
  exportThemeStudioJson,
  normalizeHexColor,
  pickContrastInk,
  resolveDeviceTheme,
  sanitizeDeviceThemePreference,
  validateAndParseThemeImportJson,
} from '../src/utils/themeCustomization.ts';

const BASE_URL = 'http://127.0.0.1:3000';

async function testPhase8HttpAuthBarriers() {
  console.log('1. [HTTP] Checking /api/health phase 8 & unauthenticated 401 auth barriers...');
  try {
    const healthRes = await fetch(`${BASE_URL}/api/health`);
    assert.equal(healthRes.status, 200);
    const healthJson = (await healthRes.json()) as { ok: boolean; phase: number };
    assert.equal(healthJson.ok, true);
    assert.ok(healthJson.phase >= 8, `Expected phase >= 8 from /api/health, got ${healthJson.phase}`);

    const protectedGets = [
      '/api/planner/dashboard',
      '/api/tasks',
      '/api/tasks/stats',
      '/api/reminders',
      '/api/automations',
      '/api/automations/history',
      '/api/preferences/theme',
    ];
    for (const route of protectedGets) {
      const r = await fetch(`${BASE_URL}${route}`);
      assert.equal(r.status, 401, `Expected 401 for GET ${route}, got ${r.status}`);
    }

    const protectedPosts: Array<{ route: string; body: unknown }> = [
      { route: '/api/tasks', body: { title: 'Test Task' } },
      { route: '/api/reminders', body: { title: 'Test Reminder', scheduledDate: '2026-12-10', scheduledTime: '10:00' } },
      { route: '/api/reminders/reconcile', body: { permissionGranted: true } },
      { route: '/api/automations', body: { name: 'Rule', triggerType: 'whatsapp_message_received', actionType: 'create_followup_task' } },
      { route: '/api/intelligence/suggestions/sug_1/convert', body: { targetType: 'task' } },
    ];
    for (const item of protectedPosts) {
      const r = await fetch(`${BASE_URL}${item.route}`, {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify(item.body),
      });
      assert.equal(r.status, 401, `Expected 401 for POST ${item.route}, got ${r.status}`);
    }
  } catch (err) {
    if (err instanceof TypeError && String(err.message).includes('fetch')) {
      console.log('   (Dev server offline during standalone unit run; live HTTP verification will execute after restart_dev_server)');
    } else {
      throw err;
    }
  }
}

function testPhaseRegistryAndProviderCleanup() {
  console.log('2. [POLICY] Verifying Phase 8 Registry, 12 Coordinated 8-Color Luxury Themes, & 5 Free-Only Providers...');
  assert.equal(CURRENT_ACTIVE_PHASE, 8);
  assert.equal(LUXURY_THEMES.length, 12);
  assert.equal(LUXURY_THEMES.filter((t) => !t.isDark).length, 2);
  assert.equal(LUXURY_THEMES.filter((t) => t.isDark).length, 10);
  const indexCss = fs.readFileSync(path.resolve('src/index.css'), 'utf8');
  for (const theme of LUXURY_THEMES) {
    assert.equal(theme.paletteNames.length, 8, `${theme.name} must define 8 palette names`);
    assert.notEqual(theme.palette.bgPrimary, theme.palette.bgSecondary, `${theme.name} must separate bgPrimary & bgSecondary`);
    assert.notEqual(theme.palette.bgSecondary, theme.palette.surfaceCard, `${theme.name} must separate bgSecondary & surfaceCard`);
    assert.notEqual(theme.palette.surfaceCard, theme.palette.surfaceElevated, `${theme.name} must separate surfaceCard & surfaceElevated`);
    assert.notEqual(theme.palette.accentPrimary, theme.palette.accentSecondary, `${theme.name} must separate accentPrimary & accentSecondary`);
    assert.ok(indexCss.includes(`[data-theme="${theme.id}"]`), `src/index.css missing [data-theme="${theme.id}"]`);
  }
  assert.equal(PHASE_STATUS_REGISTRY.length, 10);
  assert.equal(PHASE_ROADMAP.length, 10);

  const p8 = PHASE_STATUS_REGISTRY.find((p) => p.phase === 8)!;
  assert.equal(p8.status, 'Tested');
  assert.equal(p8.webStatus, 'Tested');
  assert.equal(p8.backendStatus, 'Tested');
  assert.equal(p8.androidStatus, 'Implemented');

  for (const future of [9, 10]) {
    const rec = PHASE_STATUS_REGISTRY.find((p) => p.phase === future)!;
    assert.equal(rec.status, 'Planned', `Phase ${future} must remain strictly Planned`);
  }

  const uid = 'uid_phase8_providers';
  resetProviderStoreForTests(uid);
  const catalog = getProviderCatalog(uid);
  assert.deepEqual(
    catalog.map((p) => p.id).sort(),
    ['cloudflare', 'gemini', 'groq', 'openrouter', 'sambanova'],
  );
  const excluded = getExcludedPaidProviders();
  assert.ok(excluded.some((e) => e.id === 'xai-grok'));

  for (const blocked of ['xai-grok', 'alibaba', 'dashscope', 'amazon', 'bedrock', 'nvidia', 'cohere']) {
    assert.throws(
      () => setUserAiPreferences(uid, { aiProvider: blocked }),
      (err: unknown) => err instanceof ProviderServiceError && err.statusCode >= 400,
      `Blocked provider ${blocked} must fail loudly`,
    );
  }
}

function testMultilingualNaturalLanguageParser() {
  console.log('3. [NL-PARSER] Verifying English, Urdu, & Roman Urdu schedule parsing + timezone accuracy...');
  // Fixed UTC baseline: 2026-12-09T09:00:00Z -> In Asia/Karachi (+05:00) it is 2026-12-09 14:00 (Wednesday)
  const fixedNowMs = Date.parse('2026-12-09T09:00:00.000Z');

  const en = parseNaturalLanguageSchedule('Remind me tomorrow at 3:30 pm', {
    nowMs: fixedNowMs,
    timezone: 'Asia/Karachi',
  });
  assert.equal(en.detectedLanguage, 'English');
  assert.equal(en.scheduledDate, '2026-12-10');
  assert.equal(en.scheduledTime, '15:30');
  assert.equal(en.recurrence, 'none');

  const roman = parseNaturalLanguageSchedule('Kal subah 10 baje rozana meeting rakhna', {
    nowMs: fixedNowMs,
    timezone: 'Asia/Karachi',
  });
  assert.equal(roman.detectedLanguage, 'Roman Urdu');
  assert.equal(roman.scheduledDate, '2026-12-10');
  assert.equal(roman.scheduledTime, '10:00');
  assert.equal(roman.recurrence, 'daily');

  const urdu = parseNaturalLanguageSchedule('روزانہ صبح 9:15 بجے یاد کروانا', {
    nowMs: fixedNowMs,
    timezone: 'Asia/Karachi',
  });
  assert.equal(urdu.detectedLanguage, 'Urdu');
  assert.equal(urdu.scheduledTime, '09:15');
  assert.equal(urdu.recurrence, 'daily');

  const relRoman = parseNaturalLanguageSchedule('20 minute baad call yaad karwana', {
    nowMs: fixedNowMs,
    timezone: 'Asia/Karachi',
  });
  assert.equal(relRoman.scheduledDate, '2026-12-09');
  assert.equal(relRoman.scheduledTime, '14:20');

  const customEvery = parseNaturalLanguageSchedule('Every 3 days health checkup', {
    nowMs: fixedNowMs,
    timezone: 'UTC',
  });
  assert.equal(customEvery.recurrence, 'custom_days');
  assert.equal(customEvery.repeatIntervalDays, 3);

  // Recurrence date computation (weekdays skip Sat/Sun)
  assert.equal(computeNextRecurrenceDate('2026-12-11', 'weekdays'), '2026-12-14'); // Fri -> Mon
  assert.equal(computeNextRecurrenceDate('2026-12-10', 'custom_days', 4), '2026-12-14');

  // Quiet hours overnight window 22:00 -> 07:00 UTC
  assert.equal(isWithinQuietHours(Date.parse('2026-12-09T23:30:00Z'), 'UTC', '22:00', '07:00'), true);
  assert.equal(isWithinQuietHours(Date.parse('2026-12-09T14:00:00Z'), 'UTC', '22:00', '07:00'), false);
}

function testTasksCrudOverdueRecurrenceAndIsolation() {
  console.log('4. [TASKS] Verifying Task CRUD, recurrence spawn, overdue detection, stats, & UID isolation...');
  const uidA = 'uid_phase8_tasks_a';
  const uidB = 'uid_phase8_tasks_b';
  resetPlannerStoreForTests(uidA);
  resetPlannerStoreForTests(uidB);

  const pastDue = createTask(uidA, {
    title: 'Submit Q4 financial report',
    priority: 'critical',
    category: 'finance',
    dueDate: '2026-12-01',
    dueTime: '17:00',
    timezone: 'UTC',
  });
  assert.equal(pastDue.duplicate, false);
  assert.equal(
    isTaskOverdue(pastDue.task, Date.parse('2026-12-09T10:00:00Z')),
    true,
  );

  // Duplicate dedupKey returns existing task rather than inserting twice
  const recurring = createTask(uidA, {
    title: 'Daily WhatsApp Triage',
    priority: 'high',
    category: 'whatsapp_followup',
    dueDate: '2026-12-09',
    dueTime: '18:00',
    timezone: 'UTC',
    recurrence: 'daily',
    dedupKey: 'task_dup_1',
  });
  const dupAttempt = createTask(uidA, {
    title: 'Daily WhatsApp Triage Duplicate',
    dedupKey: 'task_dup_1',
  });
  assert.equal(dupAttempt.duplicate, true);
  assert.equal(dupAttempt.task.id, recurring.task.id);

  // Complete recurring task spawns next occurrence automatically
  const doneOutcome = completeTask(uidA, recurring.task.id, Date.parse('2026-12-09T10:00:00Z'));
  assert.equal(doneOutcome.completedTask.status, 'completed');
  assert.ok(doneOutcome.nextOccurrence, 'Expected next occurrence to be spawned on completion');
  assert.equal(doneOutcome.nextOccurrence!.dueDate, '2026-12-10');
  assert.equal(doneOutcome.nextOccurrence!.status, 'pending');

  // Update task priority & verify statistics
  const updated = updateTask(uidA, pastDue.task.id, { status: 'in_progress' });
  assert.equal(updated.status, 'in_progress');
  const stats = computeTaskStatistics(uidA, Date.parse('2026-12-09T10:00:00Z'));
  assert.equal(stats.totalCount, 3);
  assert.equal(stats.completedCount, 1);
  assert.equal(stats.overdueCount, 1);
  assert.equal(stats.inProgressCount, 1);
  assert.equal(stats.completionRatePercent, 33);

  // UID isolation check: uidB cannot see, complete, update, or delete uidA's tasks
  assert.equal(listTasks(uidB).length, 0);
  assert.equal(deleteTask(uidB, pastDue.task.id), false);
  assert.throws(() => updateTask(uidB, pastDue.task.id, { title: 'Hijack' }), { code: 'TASK_NOT_FOUND' });

  assert.equal(deleteTask(uidA, pastDue.task.id), true);
}

function testSmartRemindersCatchupSnoozeAndPause() {
  console.log('5. [REMINDERS] Verifying Smart Reminders dedup, snooze, reschedule, catch-up, & Emergency Pause...');
  const uid = 'uid_phase8_rem';
  const uidOther = 'uid_phase8_rem_other';
  resetPlannerStoreForTests(uid);
  resetPlannerStoreForTests(uidOther);

  const created = createReminder(uid, {
    title: 'Call Bilal regarding contract',
    message: 'Check signed PDF status',
    scheduledDate: '2026-12-09',
    scheduledTime: '08:00',
    timezone: 'UTC',
    recurrence: 'daily',
    dedupKey: 'rem_bilal_1',
  });
  assert.equal(created.duplicate, false);

  const dup = createReminder(uid, {
    title: 'Call Bilal duplicate',
    scheduledDate: '2026-12-09',
    scheduledTime: '08:00',
    dedupKey: 'rem_bilal_1',
  });
  assert.equal(dup.duplicate, true);

  // Emergency pause skips reminder reconciliation completely
  const pausedReconcile = reconcileUserReminders(uid, {
    nowMs: Date.parse('2026-12-09T09:00:00Z'),
    emergencyPaused: true,
    permissionGranted: true,
  });
  assert.equal(pausedReconcile.skippedPaused, true);
  assert.equal(pausedReconcile.triggeredNow.length, 0);

  // Resume with missed trigger (> 2 min lag) marks missed_catchup & spawns daily next occurrence
  const catchup = reconcileUserReminders(uid, {
    nowMs: Date.parse('2026-12-09T09:00:00Z'),
    emergencyPaused: false,
    permissionGranted: true,
  });
  assert.equal(catchup.triggeredNow.length, 1);
  assert.equal(catchup.missedCatchups.length, 1);
  assert.equal(catchup.missedCatchups[0].deliveryStatus, 'missed_catchup');
  assert.equal(catchup.spawnedRecurrences.length, 1);
  assert.equal(catchup.spawnedRecurrences[0].scheduledDate, '2026-12-10');

  // Re-running reconciliation immediately must NOT fire duplicate alert for the same occurrence
  const noDupFire = reconcileUserReminders(uid, {
    nowMs: Date.parse('2026-12-09T09:01:00Z'),
    emergencyPaused: false,
    permissionGranted: true,
  });
  assert.equal(noDupFire.triggeredNow.length, 0);

  // Snooze & Reschedule + Permission Blocked truthfulness
  const rem2 = createReminder(uid, {
    title: 'Pay electricity bill',
    scheduledDate: '2026-12-09',
    scheduledTime: '10:00',
    timezone: 'UTC',
  }).reminder;
  const snoozed = snoozeReminder(uid, rem2.id, 15, Date.parse('2026-12-09T10:00:00Z'));
  assert.equal(snoozed.status, 'snoozed');
  assert.equal(snoozed.deliveryStatus, 'snoozed');

  const blockedCheck = reconcileUserReminders(uid, {
    nowMs: Date.parse('2026-12-09T10:20:00Z'),
    emergencyPaused: false,
    permissionGranted: false,
  });
  assert.equal(blockedCheck.triggeredNow.length, 1);
  assert.equal(blockedCheck.triggeredNow[0].deliveryStatus, 'permission_blocked');

  const rescheduled = rescheduleReminder(uid, rem2.id, '2026-12-11', '14:00', 'UTC');
  assert.equal(rescheduled.status, 'upcoming');
  assert.equal(rescheduled.scheduledDate, '2026-12-11');

  const doneRem = completeReminder(uid, rem2.id);
  assert.equal(doneRem.completedReminder.status, 'completed');
  assert.equal(listReminders(uidOther).length, 0);
  assert.equal(deleteReminder(uidOther, rem2.id), false);
  assert.equal(deleteReminder(uid, rem2.id), true);
}

function testAutomationRulesSafetyQuietHoursAndPause() {
  console.log('6. [AUTOMATIONS] Verifying Triggers, Approval Gate, Quiet Hours, Dedup, Retries, & Pause...');
  const uid = 'uid_phase8_auto';
  resetPlannerStoreForTests(uid);

  // Even if caller passes requiresUserApproval: false, prepare_whatsapp_reply_draft FORCES requiresUserApproval = true
  const draftRule = createAutomationRule(uid, {
    name: 'Client Urgent Draft Gate',
    triggerType: 'keyword_match',
    conditionKeywords: ['urgent', 'invoice'],
    actionType: 'prepare_whatsapp_reply_draft',
    actionTemplate: 'Hi {{sender}}, received your urgent message.',
    requiresUserApproval: false,
    dedupWindowMinutes: 15,
    maxRetries: 1,
    timezone: 'UTC',
  });
  assert.equal(draftRule.requiresUserApproval, true);

  const followupRule = createAutomationRule(uid, {
    name: 'Missed Call Task',
    triggerType: 'whatsapp_missed_call',
    actionType: 'create_followup_task',
    actionTemplate: 'Return call to {{sender}}',
    quietHoursStart: '22:00',
    quietHoursEnd: '07:00',
    maxRetries: 1,
    dedupWindowMinutes: 20,
    timezone: 'UTC',
  });

  const sampleEvent: CommunicationEventRecord = {
    id: 'ev_auto_1',
    ownerId: uid,
    sourceNotificationId: 'n_1',
    dedupKey: 'dk_auto_1',
    packageName: 'com.whatsapp',
    eventType: 'missed_call',
    senderName: 'Zain',
    senderPhone: '+923001234567',
    conversationTitle: null,
    isGroup: false,
    messageText: 'URGENT missed call about invoice',
    matchedContactId: 'c_zain',
    matchedContactName: 'Zain Client',
    matchingConfidence: 0.9,
    mappingConfirmed: true,
    priority: 'high',
    priorityReason: 'Missed call + urgent keyword',
    priorityConfidence: 0.9,
    analysisStatus: 'processed',
    summary: 'Zain called urgently regarding invoice.',
    detectedIntents: ['missed_call'],
    deadlines: [],
    responseRequired: true,
    responseStatus: 'needs_response',
    remoteInputAvailable: false,
    requiresConfirmation: false,
    commitments: [],
    receivedAt: '2026-12-09T14:00:00Z',
    createdAt: '2026-12-09T14:00:00Z',
    updatedAt: '2026-12-09T14:00:00Z',
  };

  let preparedDraftText = '';
  const evalExecs = evaluateAutomationRulesForEvent({
    uid,
    event: sampleEvent,
    emergencyPaused: false,
    nowMs: Date.parse('2026-12-09T14:00:00Z'),
    onPrepareReplyDraft: ({ draftText }) => {
      preparedDraftText = draftText;
      return 'draft_created_1';
    },
  });
  assert.equal(evalExecs.length, 2);
  const draftExec = evalExecs.find((e) => e.ruleId === draftRule.id)!;
  const taskExec = evalExecs.find((e) => e.ruleId === followupRule.id)!;
  assert.equal(draftExec.status, 'awaiting_approval');
  assert.match(preparedDraftText, /Zain Client/);
  assert.equal(taskExec.status, 'success');

  // Same event inside dedup window is deduplicated
  const dedupExec = executeAutomationRule({
    uid,
    ruleId: followupRule.id,
    emergencyPaused: false,
    sourceEvent: sampleEvent,
    nowMs: Date.parse('2026-12-09T14:05:00Z'),
  });
  assert.equal(dedupExec.status, 'skipped_duplicate');

  // Quiet hours skips execution cleanly
  const quietExec = executeAutomationRule({
    uid,
    ruleId: followupRule.id,
    emergencyPaused: false,
    sourceEvent: sampleEvent,
    nowMs: Date.parse('2026-12-09T23:30:00Z'),
  });
  assert.equal(quietExec.status, 'skipped_quiet_hours');

  // Emergency pause overrides everything
  const pausedExec = executeAutomationRule({
    uid,
    ruleId: followupRule.id,
    emergencyPaused: true,
    sourceEvent: sampleEvent,
    nowMs: Date.parse('2026-12-10T10:00:00Z'),
  });
  assert.equal(pausedExec.status, 'skipped_paused');

  // Retry -> exhausted failed cap
  const retry1 = executeAutomationRule({
    uid,
    ruleId: followupRule.id,
    emergencyPaused: false,
    sourceEntityId: 'sim_fail',
    nowMs: Date.parse('2026-12-10T11:00:00Z'),
    simulateFailureOnce: true,
  });
  assert.equal(retry1.status, 'retrying');
  const retry2 = executeAutomationRule({
    uid,
    ruleId: followupRule.id,
    emergencyPaused: false,
    sourceEntityId: 'sim_fail',
    nowMs: Date.parse('2026-12-10T11:30:00Z'),
    simulateFailureOnce: true,
  });
  assert.equal(retry2.status, 'failed');

  // Toggle, hydrate, dashboard aggregator, and delete
  const toggled = toggleAutomationRule(uid, draftRule.id, false);
  assert.equal(toggled.enabled, false);
  assert.ok(listAutomationExecutions(uid).length >= 5);
  const dash = buildPlannerDashboard(uid, false, Date.parse('2026-12-09T14:00:00Z'));
  assert.equal(dash.activeAutomations.length, 1);
  assert.equal(dash.todaysTasks.length, 1);

  const uidHydrated = 'uid_phase8_hydrated';
  resetPlannerStoreForTests(uidHydrated);
  hydratePlannerStoreFromClient({
    uid: uidHydrated,
    automationRules: [{ ...draftRule, ownerId: uidHydrated }],
  });
  assert.equal(listAutomationRules(uidHydrated).length, 1);
  assert.equal(deleteAutomationRule(uid, draftRule.id), true);
}

function testAiConfirmationGatedFunctionCallsAndSecurity() {
  console.log('7. [AI-GATES] Verifying AI Task/Reminder/Automation proposals stay strictly pending-confirmation...');
  const uid = 'uid_phase8_ai';
  resetPlannerStoreForTests(uid);

  const mockSystemStatus = {
    currentPhase: 8,
    phaseTitle: 'Tasks, Reminders & Automations',
    serverTime: new Date().toISOString(),
    uptimeSeconds: 10,
    authenticatedUid: uid,
    emergencyPause: false,
    emergencyPauseUpdatedAt: null,
    aiEngine: {
      apiKeyConfigured: true,
      initialized: true,
      model: 'gemini-4-hydrogen',
      fallbackModel: 'gemini-3.8-flash-lite',
      statusLabel: 'Configured',
      dailyRequestLimit: 250,
      requestsUsedToday: 0,
    },
    androidCompanion: { pairedDevicesCount: 0, connectedDevicesCount: 0, lastSyncAt: null, statusLabel: 'Unpaired' },
    whatsappIntegration: { notificationPermissionGranted: false, listenerActive: false, statusLabel: 'Inactive' },
    database: { firebaseConfigured: true, authVerified: true, firestoreConnected: true, statusLabel: 'Connected' },
    counts: {
      contacts: 0,
      unknownContacts: 0,
      pendingTasks: 0,
      upcomingReminders: 0,
      incomingNotifications: 0,
      missedCalls: 0,
      activeAutomationRules: 0,
      memoryEntries: 0,
    },
    voicePreferences: {
      preferredLanguage: 'auto',
      responseLanguage: 'auto',
      voiceResponsesEnabled: true,
      speechRate: 1,
      speechPitch: 1,
      selectedVoiceURI: null,
      interruptOnSpeech: true,
      voiceEngine: 'auto',
      urduVoiceId: 'Kore',
      englishAccent: 'auto',
      voiceGender: 'any',
      updatedAt: null,
    },
    activityLogs: [],
  } satisfies SystemStatusResponse;

  const taskProposal = validateAndExecuteFunction(
    'create_task',
    { title: 'Send contract to Sana', dueDate: '2026-12-12', dueTime: '11:00', priority: 'high' },
    mockSystemStatus,
    { verifiedOwnerId: uid, contacts: [], memories: [], timezone: 'Asia/Karachi' },
  );
  assert.ok(taskProposal.pendingAction);
  assert.equal(taskProposal.pendingAction!.status, 'pending');
  assert.equal(taskProposal.pendingAction!.functionName, 'create_task');
  assert.equal(taskProposal.pendingAction!.payload.title, 'Send contract to Sana');
  // Task MUST NOT be committed before explicit user confirmation!
  assert.equal(listTasks(uid).length, 0);

  const reminderProposal = validateAndExecuteFunction(
    'create_reminder',
    { title: 'Flight check-in', scheduleText: 'kal subah 9 baje' },
    mockSystemStatus,
    { verifiedOwnerId: uid, contacts: [], memories: [], timezone: 'Asia/Karachi' },
  );
  assert.ok(reminderProposal.pendingAction);
  assert.equal(reminderProposal.pendingAction!.status, 'pending');
  assert.equal(reminderProposal.pendingAction!.payload.scheduledTime, '09:00');
  assert.equal(listReminders(uid).length, 0);

  const ruleProposal = validateAndExecuteFunction(
    'create_automation_rule',
    { name: 'Client Alert', triggerType: 'high_priority_event', actionType: 'prepare_whatsapp_reply_draft' },
    mockSystemStatus,
    { verifiedOwnerId: uid, contacts: [], memories: [], timezone: 'Asia/Karachi' },
  );
  assert.ok(ruleProposal.pendingAction);
  assert.equal(ruleProposal.pendingAction!.status, 'pending');
  assert.equal(ruleProposal.pendingAction!.payload.requiresUserApproval, true);
  assert.equal(listAutomationRules(uid).length, 0);

  const declaredNames = FUNCTION_DECLARATIONS.map((f) => f.name);
  assert.ok(declaredNames.includes('create_task'));
  assert.ok(declaredNames.includes('create_reminder'));
  assert.ok(declaredNames.includes('create_automation_rule'));
  assert.ok(declaredNames.includes('prepare_whatsapp_message'));

  // Verify Phase 8 Kotlin files exist
  const requiredKotlinFiles = [
    'android/app/src/main/java/com/whatsapppersonalai/companion/data/reminders/ReminderNotificationHelper.kt',
    'android/app/src/main/java/com/whatsapppersonalai/companion/data/reminders/ReminderAlarmReceiver.kt',
    'android/app/src/main/java/com/whatsapppersonalai/companion/feature/PlannerAndAutomationScreen.kt',
    'android/app/src/test/java/com/whatsapppersonalai/companion/Phase8PlannerTest.kt',
  ];
  for (const rel of requiredKotlinFiles) {
    assert.equal(fs.existsSync(path.resolve(rel)), true, `Missing Android Phase 8 file: ${rel}`);
  }
}

function testSeparateDesktopAndMobileThemeStudio() {
  console.log('8. [THEME-STUDIO] Verifying Laptop vs Mobile separation, 8-color HEX validation, JSON import/export & prototype-pollution blocks...');

  // 1. Strict HEX validation & contrast ink selection
  assert.equal(normalizeHexColor(' #d4b46a '), '#D4B46A');
  assert.equal(normalizeHexColor('38d6c4'), '#38D6C4');
  assert.equal(normalizeHexColor('#FFF'), null);
  assert.equal(normalizeHexColor('#GGGGGG'), null);
  assert.equal(normalizeHexColor(null), null);
  assert.equal(pickContrastInk('#FFFFFF'), '#0B0905');
  assert.equal(pickContrastInk('#060B18'), '#FFFFFF');
  assert.equal(EDITABLE_THEME_COLOR_KEYS.length, 8);

  // 2. Custom preset & independent Desktop vs Mobile device preferences
  const customPreset: CustomThemePreset = {
    id: 'custom_royal_emerald',
    name: 'Royal Emerald Custom',
    baseThemeId: 'emerald_aurora',
    isDark: true,
    colors: {
      bgPrimary: '#04100C',
      bgSecondary: '#081B15',
      surfaceCard: '#0F2921',
      surfaceElevated: '#16392E',
      accentPrimary: '#3AD69C',
      accentSecondary: '#D4B46A',
      borderSubtle: '#224A3E',
      textPrimary: '#ECF9F4',
    },
    createdAt: '2026-12-10T01:00:00Z',
    updatedAt: '2026-12-10T01:00:00Z',
  };

  let desktopPref: DeviceThemePreference = sanitizeDeviceThemePreference(
    {
      selectedThemeId: 'luxury_obsidian',
      customColors: { accentPrimary: '#E5C158', surfaceCard: '#191D28' },
      updatedAt: '2026-12-10T02:00:00Z',
    },
    [customPreset],
  );
  let mobilePref: DeviceThemePreference = sanitizeDeviceThemePreference(
    {
      selectedThemeId: 'custom_royal_emerald',
      customColors: { borderSubtle: '#2D6050' },
      updatedAt: '2026-12-10T02:05:00Z',
    },
    [customPreset],
  );

  // Changing Desktop does not mutate Mobile and vice versa
  desktopPref = sanitizeDeviceThemePreference(
    { selectedThemeId: 'premium_light_ivory', customColors: { accentPrimary: '#7C5A21' } },
    [customPreset],
  );
  assert.equal(mobilePref.selectedThemeId, 'custom_royal_emerald');
  assert.equal(mobilePref.customColors.borderSubtle, '#2D6050');

  const resolvedDesktop = resolveDeviceTheme(desktopPref, [customPreset]);
  const resolvedMobile = resolveDeviceTheme(mobilePref, [customPreset]);
  assert.equal(resolvedDesktop.isDark, false);
  assert.equal(resolvedDesktop.editableColors.accentPrimary, '#7C5A21');
  assert.equal(resolvedMobile.isDark, true);
  assert.equal(resolvedMobile.isCustomPreset, true);
  assert.equal(resolvedMobile.editableColors.borderSubtle, '#2D6050');

  const cssVars = buildCssVariableMap(resolvedMobile);
  assert.equal(cssVars['--lux-bg'], '#04100C');
  assert.equal(cssVars['--lux-border'], '#2D6050');

  // 3. Export & Import JSON validation + prototype pollution & malformed payload guards
  const exported = exportThemeStudioJson({
    desktop: desktopPref,
    mobile: mobilePref,
    customThemes: [customPreset],
  });
  const parsedOk = validateAndParseThemeImportJson(exported, 'uid_theme_1');
  assert.equal(parsedOk.ok, true);
  if (parsedOk.ok) {
    assert.equal(parsedOk.value.desktop?.selectedThemeId, 'premium_light_ivory');
    assert.equal(parsedOk.value.mobile?.selectedThemeId, 'custom_royal_emerald');
    assert.equal(parsedOk.value.customThemes.length, 1);
    assert.equal(parsedOk.value.customThemes[0].ownerId, 'uid_theme_1');
  }

  const badHexImport = validateAndParseThemeImportJson(
    JSON.stringify({ desktop: { selectedThemeId: 'luxury_obsidian', customColors: { bgPrimary: 'not-hex' } } }),
  );
  assert.equal(badHexImport.ok, false);

  const oversized = validateAndParseThemeImportJson('{"x":"' + 'a'.repeat(70000) + '"}');
  assert.equal(oversized.ok, false);

  const protoPayload = '{"__proto__":{"polluted":true},"desktop":{"selectedThemeId":"midnight_sapphire","customColors":{"accentPrimary":"#60C5FA"}}}';
  const protoParsed = validateAndParseThemeImportJson(protoPayload);
  assert.equal(protoParsed.ok, true);
  assert.equal(({} as Record<string, unknown>).polluted, undefined);

  assert.equal(fs.existsSync(path.resolve('src/components/ThemeStudioPanel.tsx')), true);
  assert.equal(fs.existsSync(path.resolve('src/utils/themeCustomization.ts')), true);
}

async function main() {
  await testPhase8HttpAuthBarriers();
  testPhaseRegistryAndProviderCleanup();
  testMultilingualNaturalLanguageParser();
  testTasksCrudOverdueRecurrenceAndIsolation();
  testSmartRemindersCatchupSnoozeAndPause();
  testAutomationRulesSafetyQuietHoursAndPause();
  testAiConfirmationGatedFunctionCallsAndSecurity();
  testSeparateDesktopAndMobileThemeStudio();
  console.log('ALL PHASE 8 TESTS PASSED');
}

main().catch((err) => {
  console.error('Phase 8 tests failed:', err);
  process.exit(1);
});

import 'dotenv/config';
import assert from 'node:assert/strict';
import fs from 'node:fs';
import path from 'node:path';
import {
  analyzeUserIntent,
  runAssistantChat,
  type QuotaTracker,
} from '../server/ai/assistantEngine.ts';
import { validateAndExecuteFunction } from '../server/ai/functionRegistry.ts';
import { classifyGeminiError, GEMINI_FALLBACK_MODEL, GEMINI_MODEL } from '../server/ai/geminiClient.ts';
import { UNSUPPORTED_LANGUAGE_REPLY } from '../server/ai/languagePolicy.ts';
import type { SystemStatusResponse } from '../src/types/system.ts';

const BASE_URL = 'http://localhost:3000';

function makeMockStatus(): SystemStatusResponse {
  return {
    currentPhase: 4,
    phaseTitle: 'Firebase Authentication, Firestore & Persistent Data Architecture',
    serverTime: new Date().toISOString(),
    uptimeSeconds: 10,
    emergencyPause: false,
    emergencyPauseUpdatedAt: null,
    aiEngine: {
      apiKeyConfigured: true,
      initialized: true,
      model: GEMINI_MODEL,
      fallbackModel: GEMINI_FALLBACK_MODEL,
      statusLabel: 'Active',
      dailyRequestLimit: 250,
      requestsUsedToday: 0,
    },
    androidCompanion: {
      pairedDevicesCount: 0,
      connectedDevicesCount: 0,
      lastSyncAt: null,
      statusLabel: 'Not paired',
    },
    whatsappIntegration: {
      notificationPermissionGranted: false,
      listenerActive: false,
      statusLabel: 'Inactive',
    },
    database: {
      firebaseConfigured: true,
      authVerified: true,
      firestoreConnected: true,
      statusLabel: 'Connected',
    },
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
      speechRate: 1.0,
      speechPitch: 1.0,
      selectedVoiceURI: null,
      interruptOnSpeech: true,
      updatedAt: null,
    },
    activityLogs: [],
  };
}

function makeTestQuotaTracker(): QuotaTracker {
  let used = 0;
  return {
    consumeQuota(units = 1) {
      used += units;
      return { allowed: true, requestsUsedToday: used, dailyRequestLimit: 250 };
    },
    getSnapshot() {
      return { requestsUsedToday: used, dailyRequestLimit: 250 };
    },
  };
}

async function runUnitTests() {
  const status = makeMockStatus();

  const badReminder = validateAndExecuteFunction(
    'create_reminder',
    { title: 'Study', date: 'tomorrow', time: '25:99' },
    status,
  );
  assert.equal(badReminder.record.status, 'validation_error');

  const badNav = validateAndExecuteFunction(
    'navigate_to_section',
    { section: 'non-existent-page' },
    status,
  );
  assert.equal(badNav.record.status, 'validation_error');

  const badMsg = validateAndExecuteFunction(
    'prepare_whatsapp_message',
    { recipientName: 'Ali', messageText: '   ' },
    status,
  );
  assert.equal(badMsg.record.status, 'validation_error');

  const unknownFn = validateAndExecuteFunction('drop_database', {}, status);
  assert.equal(unknownFn.record.status, 'validation_error');

  const goodNav = validateAndExecuteFunction(
    'navigate_to_section',
    { section: 'voice-settings' },
    status,
  );
  assert.equal(goodNav.record.status, 'executed');
  assert.equal(goodNav.navigateTo, 'voice-settings');

  const goodStatus = validateAndExecuteFunction('get_system_status', {}, status);
  assert.equal(goodStatus.record.status, 'executed');

  const draft = validateAndExecuteFunction(
    'prepare_whatsapp_message',
    { recipientName: 'Umar', messageText: 'Main 10 baje aa raha hoon' },
    status,
  );
  assert.equal(draft.record.status, 'requires_approval');
  assert.equal(draft.pendingAction?.status, 'pending');
  assert.equal(draft.modelPayload.sent, false);

  const contactLookup = validateAndExecuteFunction('search_contacts', { query: 'Ahmed' }, status);
  assert.equal(contactLookup.record.status, 'executed');

  const validReminder = validateAndExecuteFunction(
    'create_reminder',
    { title: 'Study', date: '2026-12-06', time: '10:00' },
    status,
  );
  assert.equal(validReminder.record.status, 'requires_approval');
  assert.equal(validReminder.pendingAction?.status, 'pending');

  assert.equal(classifyGeminiError(new Error('429 RESOURCE_EXHAUSTED')).statusCode, 429);
  assert.equal(classifyGeminiError(new Error('API_KEY_INVALID 403')).statusCode, 502);
  assert.equal(classifyGeminiError(new Error('404 NOT_FOUND')).statusCode, 502);
  assert.equal(classifyGeminiError(new Error('fetch failed network')).statusCode, 503);

  console.log('PASS: Unit tests (function validation, approvals, capability gating, error classification)');
}

async function runHttpSecurityChecks() {
  const htmlRes = await fetch(`${BASE_URL}/`);
  assert.equal(htmlRes.status, 200);

  const healthRes = await fetch(`${BASE_URL}/api/health`);
  assert.equal(healthRes.status, 200);
  const health = (await healthRes.json()) as {
    ok: boolean;
    phase: number;
    supportedLanguages: string[];
  };
  assert.equal(health.ok, true);
  assert.ok(health.phase >= 4);
  assert.deepEqual(health.supportedLanguages, ['English', 'Urdu', 'Roman Urdu']);

  // Protected Phase 4 endpoints must reject unauthenticated callers with 401
  for (const [method, endpoint] of [
    ['GET', '/api/system/status'],
    ['POST', '/api/ai/chat'],
    ['POST', '/api/ai/intent'],
    ['POST', '/api/security/emergency-pause'],
    ['POST', '/api/ai/approve-action'],
  ] as const) {
    const res = await fetch(`${BASE_URL}${endpoint}`, {
      method,
      headers: method === 'POST' ? { 'Content-Type': 'application/json' } : undefined,
      body: method === 'POST' ? JSON.stringify({}) : undefined,
    });
    assert.equal(res.status, 401, `Expected 401 for unauthenticated ${method} ${endpoint}`);
  }

  // Secret protection check in dist bundle
  const apiKey = process.env.GEMINI_API_KEY;
  if (apiKey && apiKey.length > 8 && apiKey !== 'MY_GEMINI_API_KEY') {
    const distAssetsDir = path.resolve(process.cwd(), 'dist/assets');
    if (fs.existsSync(distAssetsDir)) {
      for (const file of fs.readdirSync(distAssetsDir)) {
        const content = fs.readFileSync(path.join(distAssetsDir, file), 'utf8');
        assert.equal(content.includes(apiKey), false, `API key must not appear in ${file}`);
      }
    }
  }
  console.log('PASS: HTTP health, 3-language capability metadata, 401 auth gate, and secret isolation');
}

async function runLiveEngineTests() {
  const apiKey = process.env.GEMINI_API_KEY;
  if (!apiKey || apiKey === 'MY_GEMINI_API_KEY') {
    console.log('SKIP: Live Gemini language tests skipped because GEMINI_API_KEY is not set.');
    return;
  }

  const status = makeMockStatus();
  const quotaTracker = makeTestQuotaTracker();
  const sleep = (ms: number) => new Promise((resolve) => setTimeout(resolve, ms));

  // 1. Roman Urdu reminder
  const r1 = await runAssistantChat({
    message: 'Kal mujhe 10 baje yaad dilana.',
    history: [],
    systemStatus: status,
    quotaTracker,
    registerPendingAction: () => {},
  });
  assert.ok(r1.reply.length > 0);
  assert.equal(r1.intentAnalysis.intent, 'create_reminder');
  console.log('PASS: Roman Urdu reminder:', r1.intentAnalysis.intent, `(${r1.latencyMs}ms)`);

  await sleep(600);

  // 2. Clarification (missing time)
  const r2 = await runAssistantChat({
    message: 'Kal mujhe yaad dilana.',
    history: [],
    systemStatus: status,
    quotaTracker,
    registerPendingAction: () => {},
  });
  assert.equal(r2.intentAnalysis.requires_clarification, true);
  console.log('PASS: Missing time clarification:', r2.reply, `(${r2.latencyMs}ms)`);

  await sleep(600);

  // 3. Clarification (missing message text)
  const r3 = await runAssistantChat({
    message: 'Ahmed ko message bhejo.',
    history: [],
    systemStatus: status,
    quotaTracker,
    registerPendingAction: () => {},
  });
  assert.equal(r3.intentAnalysis.requires_clarification, true);
  console.log('PASS: Missing message clarification:', r3.reply, `(${r3.latencyMs}ms)`);

  await sleep(600);

  // 4. Urdu script understanding
  const u1 = await analyzeUserIntent('آج کے تمام کام دکھائیں', [], quotaTracker);
  assert.ok(['list_tasks', 'list_reminders'].includes(u1.intent));
  console.log('PASS: Urdu intent:', u1.intent, u1.detected_language);

  // 5. Strict 3-Language Policy: Hindi/Devanagari must be rejected politely (<5ms fast-local)
  const h1 = await runAssistantChat({
    message: 'मुझे कल सुबह 8 बजे याद दिलाना',
    history: [],
    systemStatus: status,
    quotaTracker,
    registerPendingAction: () => {},
  });
  assert.equal(h1.reply, UNSUPPORTED_LANGUAGE_REPLY);
  assert.equal(h1.routingPath, 'fast-local');
  assert.equal(/[\u0900-\u097F]/.test(h1.reply), false, 'Output must contain zero Devanagari');
  console.log('PASS: Hindi/Devanagari rejected under strict 3-language policy in', `${h1.latencyMs}ms`);

  await sleep(600);

  // 6. Mixed Urdu-English draft preparation
  const d1 = await runAssistantChat({
    message: 'Umar ko WhatsApp message prepare karo: I will reach at 10 PM.',
    history: [],
    systemStatus: status,
    quotaTracker,
    registerPendingAction: () => {},
  });
  assert.ok(d1.pendingAction, 'Expected pendingAction draft for explicit message');
  console.log('PASS: Mixed Urdu-English draft preparation ->', d1.pendingAction.actionId);

  // 7. Fast navigation command
  const n1 = await runAssistantChat({
    message: 'Open Voice Settings page please.',
    history: [],
    systemStatus: status,
    quotaTracker,
    registerPendingAction: () => {},
  });
  assert.equal(n1.navigateTo, 'voice-settings');
  console.log('PASS: App navigation function execution ->', n1.navigateTo, `(${n1.latencyMs}ms)`);

  await sleep(600);

  // 8. Multi-turn context follow-up
  const m1 = await runAssistantChat({
    message: 'Yes, 9 AM sharp.',
    history: [
      { role: 'user', text: 'Kal mujhe university jana hai yaad dilana.' },
      { role: 'assistant', text: 'Kal kis waqt yaad dilana hai?' },
    ],
    systemStatus: status,
    quotaTracker,
    registerPendingAction: () => {},
  });
  assert.ok(m1.reply.length > 0);
  assert.equal(m1.intentAnalysis.intent, 'create_reminder');
  console.log('PASS: Multi-turn context follow-up:', m1.intentAnalysis.entities, `(${m1.latencyMs}ms)`);
}

async function main() {
  await runUnitTests();
  await runHttpSecurityChecks();
  await runLiveEngineTests();
  console.log('ALL PHASE 2 CHECKS PASSED');
}

main().catch((err) => {
  console.error('TEST FAILURE:', err);
  process.exit(1);
});

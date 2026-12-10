import 'dotenv/config';
import assert from 'node:assert/strict';
import fs from 'node:fs';
import path from 'node:path';
import {
  runAssistantChat,
  runAssistantChatStream,
  type QuotaTracker,
} from '../server/ai/assistantEngine.ts';
import { GEMINI_FALLBACK_MODEL, GEMINI_MODEL } from '../server/ai/geminiClient.ts';
import {
  detectUnsupportedLanguageOrScript,
  sanitizeNoDevanagariReply,
  UNSUPPORTED_LANGUAGE_REPLY,
} from '../server/ai/languagePolicy.ts';
import { readFirebaseProjectMeta, verifyFirebaseBearerToken } from '../server/firebaseAdmin.ts';
import {
  ALLOWED_PREFERRED_LANGUAGES,
  type SystemStatusResponse,
} from '../src/types/system.ts';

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

function makeQuota(): QuotaTracker {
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

function percentile(values: number[], p: number): number {
  if (values.length === 0) return 0;
  const sorted = [...values].sort((a, b) => a - b);
  const idx = Math.min(sorted.length - 1, Math.max(0, Math.ceil((p / 100) * sorted.length) - 1));
  return sorted[idx];
}

async function verifyAuthAndBackendProtection() {
  // 1. Firebase config presence
  const meta = readFirebaseProjectMeta();
  assert.equal(meta.configured, true, 'firebase-applet-config.json must be configured');
  assert.ok(meta.projectId, 'Firebase projectId missing');
  assert.ok(meta.firestoreDatabaseId, 'Firestore databaseId missing');

  // 2. Verify verifyFirebaseBearerToken rejects missing & forged tokens
  await assert.rejects(() => verifyFirebaseBearerToken(undefined), { statusCode: 401 });
  await assert.rejects(
    () => verifyFirebaseBearerToken('Bearer forged.header.signature'),
    { statusCode: 401 },
  );

  // 3. Verify all protected Express endpoints return 401 for unauthenticated & forged Bearer tokens
  const protectedRoutes: Array<[string, string]> = [
    ['GET', '/api/auth/session'],
    ['POST', '/api/auth/audit'],
    ['GET', '/api/system/status'],
    ['POST', '/api/preferences/sync'],
    ['POST', '/api/security/emergency-pause'],
    ['POST', '/api/preferences/voice'],
    ['POST', '/api/security/reset-session'],
    ['POST', '/api/voice/transcribe'],
    ['POST', '/api/voice/respond'],
    ['POST', '/api/ai/intent'],
    ['POST', '/api/ai/chat'],
    ['POST', '/api/ai/chat/stream'],
    ['POST', '/api/ai/approve-action'],
  ];

  for (const [method, route] of protectedRoutes) {
    const unauth = await fetch(`${BASE_URL}${route}`, {
      method,
      headers: method === 'POST' ? { 'Content-Type': 'application/json' } : undefined,
      body: method === 'POST' ? JSON.stringify({}) : undefined,
    });
    assert.equal(unauth.status, 401, `Unauthenticated ${method} ${route} must return 401`);

    const forged = await fetch(`${BASE_URL}${route}`, {
      method,
      headers: {
        Authorization: 'Bearer forged.jwt.token',
        ...(method === 'POST' ? { 'Content-Type': 'application/json' } : {}),
      },
      body: method === 'POST' ? JSON.stringify({}) : undefined,
    });
    assert.equal(forged.status, 401, `Forged JWT ${method} ${route} must return 401`);
  }

  // 4. Verify public /api/health returns phase 4 & zero secrets
  const healthRes = await fetch(`${BASE_URL}/api/health`);
  assert.equal(healthRes.status, 200);
  const health = (await healthRes.json()) as {
    ok: boolean;
    phase: number;
    firebaseConfigured: boolean;
    supportedLanguages: string[];
  };
  assert.equal(health.ok, true);
  assert.ok(health.phase >= 4, `Expected phase >= 4, got ${health.phase}`);
  assert.equal(health.firebaseConfigured, true);
  assert.deepEqual(health.supportedLanguages, ['English', 'Urdu', 'Roman Urdu']);

  // Ensure no Hindi option remains in types or dist
  assert.equal((ALLOWED_PREFERRED_LANGUAGES as readonly string[]).includes('hi'), false);
  const distDir = path.join(process.cwd(), 'dist/assets');
  if (fs.existsSync(distDir)) {
    const apiKey = process.env.GEMINI_API_KEY;
    for (const file of fs.readdirSync(distDir)) {
      const content = fs.readFileSync(path.join(distDir, file), 'utf8');
      if (apiKey && apiKey.length > 8) {
        assert.equal(content.includes(apiKey), false, `GEMINI_API_KEY leaked in ${file}`);
      }
    }
  }

  console.log('PASS: Phase 4 Firebase Auth verification & 13/13 Express endpoints protected (401)');
}

function verifyStrictLanguagePolicyUnit() {
  // Allowed inputs must NOT trigger unsupported detection
  for (const allowed of [
    'Good morning, please open reminders.',
    'Assalam o alaikum, kal subah 10 baje yaad dilana.',
    'آج کے تمام کام دکھائیں',
    'Umar ko WhatsApp message tayyar karo: I am on my way.',
    'براہ کرم Voice Settings open کریں',
  ]) {
    assert.equal(
      detectUnsupportedLanguageOrScript(allowed).unsupported,
      false,
      `Allowed input flagged as unsupported: ${allowed}`,
    );
  }

  // Unsupported scripts & explicit unsupported language requests MUST trigger rejection
  for (const disallowed of [
    'मुझे कल सुबह याद दिलाना',
    'हिंदी में जवाब दो',
    'Speak to me in Hindi please',
    'Hola, ¿cómo estás?',
    'Reply in Spanish',
    'Bonjour comment allez-vous',
    'Please translate this to French',
    'こんにちは',
    'Привет, как дела',
  ]) {
    assert.equal(
      detectUnsupportedLanguageOrScript(disallowed).unsupported,
      true,
      `Disallowed input failed rejection: ${disallowed}`,
    );
  }

  assert.equal(sanitizeNoDevanagariReply('नमस्ते'), UNSUPPORTED_LANGUAGE_REPLY);
  console.log('PASS: Strict 3-language policy unit suite (English, Urdu, Roman Urdu ONLY)');
}

async function verifyPerformanceAndStreaming() {
  const status = makeMockStatus();
  const quota = makeQuota();

  // Fast deterministic routes (<50ms)
  const fastPrompts = [
    'Hello!',
    'Assalam o alaikum',
    'Open Voice Settings',
    'System status dikhao',
    'मुझे हिंदी में बताओ',
    'Hola amigo, reply in Spanish',
  ];
  const fastLatencies: number[] = [];
  for (const prompt of fastPrompts) {
    const res = await runAssistantChat({
      message: prompt,
      history: [],
      systemStatus: status,
      quotaTracker: quota,
      registerPendingAction: () => {},
    });
    assert.equal(res.routingPath, 'fast-local', `Expected fast-local for "${prompt}"`);
    assert.ok((res.latencyMs ?? 0) < 50, `Fast route exceeded 50ms: ${res.latencyMs}ms`);
    fastLatencies.push(res.latencyMs ?? 0);
  }
  console.log(
    `PASS: Fast-local deterministic routes (${fastLatencies.length} runs): p50=${percentile(fastLatencies, 50)}ms, p95=${percentile(fastLatencies, 95)}ms`,
  );

  const apiKey = process.env.GEMINI_API_KEY;
  if (!apiKey || apiKey === 'MY_GEMINI_API_KEY') {
    console.log('SKIP: Live Gemini latency & streaming benchmark skipped (missing GEMINI_API_KEY).');
    return;
  }

  // Live Gemini single-pass + streaming + tool-calling latency measurements
  const geminiLatencies: number[] = [];
  let firstDeltaMs = 0;
  let deltaCount = 0;
  const streamStart = Date.now();

  const streamed = await runAssistantChatStream({
    message: 'Give me a concise 2-sentence productivity tip in Roman Urdu.',
    history: [],
    systemStatus: status,
    quotaTracker: quota,
    registerPendingAction: () => {},
    onDelta: () => {
      deltaCount += 1;
      if (firstDeltaMs === 0) firstDeltaMs = Date.now() - streamStart;
    },
  });
  assert.ok(deltaCount > 0, 'Expected streaming deltas');
  assert.ok(streamed.reply.length > 0);
  assert.equal(/[\u0900-\u097F]/.test(streamed.reply), false);
  geminiLatencies.push(streamed.latencyMs ?? Date.now() - streamStart);

  const livePrompts = [
    'What can you help me organize today?',
    'آج کے تمام زیر التوا کام دکھائیں',
    'Kal subah 10 baje Ahmed ko call yaad dilana.',
    'Umar ko WhatsApp message tayyar karo: I will arrive at 6 PM.',
  ];
  for (const prompt of livePrompts) {
    const res = await runAssistantChat({
      message: prompt,
      history: [],
      systemStatus: status,
      quotaTracker: quota,
      registerPendingAction: () => {},
    });
    assert.ok(res.reply.length > 0);
    assert.equal(/[\u0900-\u097F]/.test(res.reply), false);
    geminiLatencies.push(res.latencyMs ?? 0);
  }

  console.log(
    `PASS: Live Gemini streaming + optimized single-pass (${geminiLatencies.length} runs): TTFT=${firstDeltaMs}ms, p50=${percentile(geminiLatencies, 50)}ms, p95=${percentile(geminiLatencies, 95)}ms (model: ${GEMINI_MODEL})`,
  );
}

async function main() {
  verifyStrictLanguagePolicyUnit();
  await verifyAuthAndBackendProtection();
  await verifyPerformanceAndStreaming();
  console.log('ALL PHASE 4 CHECKS PASSED');
}

main().catch((err) => {
  console.error('PHASE 4 TEST FAILURE:', err);
  process.exit(1);
});

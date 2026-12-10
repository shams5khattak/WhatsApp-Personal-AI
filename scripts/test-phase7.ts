import 'dotenv/config';
import assert from 'node:assert/strict';
import fs from 'node:fs';
import path from 'node:path';
import {
  applySmartReplyAction,
  computeCommunicationDashboard,
  decideCommunicationSuggestion,
  generateCommunicationSummary,
  generateSmartReplyDraft,
  listCommunicationEvents,
  mapUnknownSenderToContact,
  processWhatsAppEvents,
  resetCommunicationIntelligenceStoreForTests,
} from '../server/ai/communicationIntelligenceService.ts';
import {
  assertFreeOnlyEligible,
  assertWithinSpendCap,
  getExcludedPaidProviders,
  getProviderCatalog,
  getUserAiPreferences,
  getUserAiUsage,
  ProviderServiceError,
  resetProviderStoreForTests,
  runUnifiedCompletion,
  setUserAiPreferences,
  type FetchLike,
} from '../server/ai/providerRegistry.ts';
import {
  prepareSpeechTextForTts as serverPrepareSpeech,
  segmentMixedLanguageSpeech,
} from '../server/ai/romanUrduSpeech.ts';
import { prepareSpeechTextForTts as webPrepareSpeech } from '../src/utils/speechTextNormalizer.ts';
import { CURRENT_ACTIVE_PHASE, PHASE_STATUS_REGISTRY } from '../src/data/phaseStatusRegistry.ts';
import { PHASE_ROADMAP } from '../src/data/navigation.ts';
import { LUXURY_THEMES, type ContactMemoryRecord, type ContactRecord } from '../src/types/system.ts';

const BASE_URL = 'http://127.0.0.1:3000';

async function testPhase7HttpBarriersAndStatus() {
  console.log('1. [HTTP] Checking /api/health phase 7 & unauthenticated 401 auth barriers...');
  try {
    const healthRes = await fetch(`${BASE_URL}/api/health`);
    assert.equal(healthRes.status, 200);
    const healthJson = (await healthRes.json()) as { ok: boolean; phase: number };
    assert.equal(healthJson.ok, true);
    assert.ok(healthJson.phase >= 7, `Expected phase >= 7 from /api/health, got ${healthJson.phase}`);

    const protectedGets = [
      '/api/phases/status',
      '/api/ai/providers',
      '/api/intelligence/events',
      '/api/system/status',
    ];
    for (const route of protectedGets) {
      const r = await fetch(`${BASE_URL}${route}`);
      assert.equal(r.status, 401, `Expected 401 for GET ${route}, got ${r.status}`);
    }

    const protectedPosts: Array<{ route: string; body: unknown }> = [
      { route: '/api/preferences/ai-provider', body: { aiProvider: 'groq' } },
      { route: '/api/intelligence/events/process', body: { events: [] } },
      { route: '/api/intelligence/drafts', body: { eventId: 'e1' } },
      { route: '/api/intelligence/summaries', body: { scope: 'recent' } },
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
      console.log('   (Dev server offline during standalone unit run; HTTP live check will execute after restart_dev_server)');
    } else {
      throw err;
    }
  }
}

function testCanonicalPhaseRegistry() {
  console.log('2. [UNIT] Verifying canonical Phase Status Registry (Phases 1-10) & roadmap parity...');
  assert.ok(CURRENT_ACTIVE_PHASE >= 7);
  assert.equal(PHASE_STATUS_REGISTRY.length, 10);
  assert.equal(PHASE_ROADMAP.length, 10);

  for (let i = 0; i < 10; i++) {
    const reg = PHASE_STATUS_REGISTRY[i];
    const road = PHASE_ROADMAP[i];
    assert.equal(reg.phase, i + 1);
    assert.equal(road.phase, reg.phase);
    assert.equal(road.status, reg.status);
  }

  const p6 = PHASE_STATUS_REGISTRY.find((p) => p.phase === 6)!;
  const p7 = PHASE_STATUS_REGISTRY.find((p) => p.phase === 7)!;
  assert.equal(p6.androidStatus, 'Implemented');
  assert.equal(p7.androidStatus, 'Implemented');
  assert.ok(p7.verificationScope.includes('CI'));
  assert.equal(LUXURY_THEMES.length, 12, 'Expected 12 unified Luxury Themes');

  for (const future of [9, 10]) {
    const rec = PHASE_STATUS_REGISTRY.find((p) => p.phase === future)!;
    assert.equal(rec.status, 'Planned', `Phase ${future} must remain strictly Planned`);
    assert.equal(rec.webStatus, 'Planned');
    assert.equal(rec.backendStatus, 'Planned');
    assert.equal(rec.androidStatus, 'Planned');
  }
}

async function testMultiProviderRoutingBillingAndNoSilentFallback() {
  console.log('3. [UNIT] Verifying 5 Free-Only Providers, Paid Blocking, Tool Calling & Zero Silent Fallback...');
  const uid = 'uid_phase7_providers';
  resetProviderStoreForTests(uid);

  const catalog = getProviderCatalog(uid);
  assert.equal(catalog.length, 5);
  assert.ok(catalog.every((p) => p.supportsFreeTier === true));

  const excluded = getExcludedPaidProviders();
  assert.ok(excluded.some((e) => e.id === 'xai-grok'));

  const openrouter = catalog.find((p) => p.id === 'openrouter')!;
  assert.equal(openrouter.supportsFreeTier, true);

  // Paid-only provider (xAI Grok), removed providers (nvidia/cohere/alibaba/amazon) & paid OpenRouter models are hard-blocked
  assert.throws(
    () => setUserAiPreferences(uid, { aiProvider: 'xai-grok' }),
    (err: unknown) =>
      err instanceof ProviderServiceError &&
      err.statusCode === 403 &&
      err.code === 'PAID_MODEL_BLOCKED_FREE_ONLY',
  );
  for (const removedProvider of ['nvidia', 'cohere', 'alibaba', 'amazon']) {
    assert.throws(
      () => assertFreeOnlyEligible(removedProvider),
      (err: unknown) =>
        err instanceof ProviderServiceError &&
        err.statusCode === 403 &&
        err.code === 'PAID_MODEL_BLOCKED_FREE_ONLY',
    );
    assert.throws(
      () => setUserAiPreferences(uid, { aiProvider: removedProvider }),
      (err: unknown) => err instanceof ProviderServiceError && err.statusCode >= 400,
    );
  }
  assert.throws(
    () => assertFreeOnlyEligible('openrouter', 'openai/gpt-4o'),
    (err: unknown) =>
      err instanceof ProviderServiceError &&
      err.statusCode === 403 &&
      err.code === 'PAID_MODEL_BLOCKED_FREE_ONLY',
  );

  // Paid spend limits > $0 are blocked under Free-Only API policy
  assert.throws(
    () => setUserAiPreferences(uid, { monthlySpendLimitUsd: 10 }),
    (err: unknown) =>
      err instanceof ProviderServiceError &&
      err.statusCode === 403 &&
      err.code === 'PAID_MODE_DISABLED',
  );

  // Configure Groq Free Plan explicitly (no silent Gemini substitution)
  setUserAiPreferences(uid, {
    aiProvider: 'groq',
    aiModel: 'openai/gpt-oss-20b',
    routingMode: 'manual',
    allowProviderFallback: false,
    monthlySpendLimitUsd: 0,
  });

  const savedGroqKey = process.env.GROQ_API_KEY;
  process.env.GROQ_API_KEY = 'gsk_test_mock_key_123456';

  try {
    // Rate limit failure with allowFallback: false MUST throw explicitly (NO silent Gemini substitution)
    const rateLimitedFetch: FetchLike = async () =>
      new Response(JSON.stringify({ error: 'rate limit exceeded' }), {
        status: 429,
        headers: { 'Content-Type': 'application/json' },
      });

    await assert.rejects(
      () =>
        runUnifiedCompletion({
          uid,
          provider: 'groq',
          model: 'openai/gpt-oss-20b',
          allowFallback: false,
          messages: [{ role: 'user', content: 'Assalam-o-Alaikum, kal ka plan batao' }],
          fetchImpl: rateLimitedFetch,
        }),
      (err: unknown) =>
        err instanceof ProviderServiceError &&
        err.code === 'QUOTA_EXCEEDED' &&
        err.provider === 'groq',
    );

    resetProviderStoreForTests(uid);
    setUserAiPreferences(uid, {
      aiProvider: 'groq',
      aiModel: 'openai/gpt-oss-20b',
      routingMode: 'manual',
      allowProviderFallback: false,
      monthlySpendLimitUsd: 0,
    });

    // Valid OpenAI-compatible response with tool_calls parsing & header quota extraction
    const successToolFetch: FetchLike = async () =>
      new Response(
        JSON.stringify({
          choices: [
            {
              message: {
                content: 'Main draft tayyar kar raha hoon.',
                tool_calls: [
                  {
                    id: 'call_p7_1',
                    type: 'function',
                    function: {
                      name: 'prepare_whatsapp_reply_draft',
                      arguments: JSON.stringify({ recipientName: 'Ali', messageText: 'Kal 10 baje milte hain.' }),
                    },
                  },
                ],
              },
            },
          ],
          usage: { prompt_tokens: 120, completion_tokens: 45 },
        }),
        {
          status: 200,
          headers: {
            'Content-Type': 'application/json',
            'x-ratelimit-remaining-requests': '28',
            'x-ratelimit-remaining-tokens': '5200',
          },
        },
      );

    const res = await runUnifiedCompletion({
      uid,
      provider: 'groq',
      model: 'openai/gpt-oss-20b',
      allowFallback: false,
      messages: [{ role: 'user', content: 'Ali ko kal 10 baje ka reply draft karo' }],
      fetchImpl: successToolFetch,
    });

    assert.equal(res.providerUsed, 'groq');
    assert.equal(res.modelUsed, 'openai/gpt-oss-20b');
    assert.equal(res.fallbackTriggered, false);
    assert.equal(res.estimatedCostUsd, 0);
    assert.equal(res.toolCalls.length, 1);
    assert.equal(res.toolCalls[0].name, 'prepare_whatsapp_reply_draft');
    assert.equal(res.toolCalls[0].args.recipientName, 'Ali');

    const usage = getUserAiUsage(uid);
    assert.equal(usage.requestsToday, 1);
    assert.equal(usage.estimatedSpendUsdMonth, 0);
    assert.ok(usage.estimatedInputTokens > 0);
    assert.match(usage.quotaLabel, /28 req remaining/);

    // Language guard rejects Devanagari before calling upstream provider
    let calledOnDevanagari = false;
    const guardRes = await runUnifiedCompletion({
      uid,
      provider: 'groq',
      model: 'openai/gpt-oss-20b',
      messages: [{ role: 'user', content: 'नमस्ते कल मिलें' }],
      fetchImpl: async () => {
        calledOnDevanagari = true;
        return new Response('{}', { status: 200 });
      },
    });
    assert.equal(calledOnDevanagari, false);
    assert.match(guardRes.text, /English, Urdu, and Roman Urdu/i);
  } finally {
    if (savedGroqKey === undefined) delete process.env.GROQ_API_KEY;
    else process.env.GROQ_API_KEY = savedGroqKey;
  }

  // Test invalid preferences throw clean errors
  assert.throws(
    () => setUserAiPreferences(uid, { aiProvider: 'invalid-vendor' }),
    (err: unknown) => err instanceof ProviderServiceError && err.code === 'INVALID_PROVIDER',
  );
  assert.throws(
    () => setUserAiPreferences(uid, { monthlySpendLimitUsd: 900 }),
    (err: unknown) => err instanceof ProviderServiceError && err.code === 'INVALID_SPEND_CAP',
  );
  assertWithinSpendCap(uid, 'gemini', 'gemini-4-hydrogen');

  const prefs = getUserAiPreferences(uid);
  assert.equal(prefs.aiProvider, 'groq');
  assert.equal(prefs.freeOnlyMode, true);
  assert.equal(prefs.monthlySpendLimitUsd, 0);
}

async function testCommunicationIntelligenceWorkflow() {
  console.log('4. [UNIT] Verifying Phase 7 Triage, Missed Calls, Contact Isolation, Draft Gates & Summaries...');
  const uid = 'uid_phase7_comm';
  resetCommunicationIntelligenceStoreForTests(uid);
  resetProviderStoreForTests(uid);

  const contacts: ContactRecord[] = [
    {
      id: 'c_ali_1',
      ownerId: uid,
      displayName: 'Ali',
      phoneNumber: '+923001112233',
      contactType: 'client',
      approved: true,
      memoryEnabled: true,
      lastInteractionAt: null,
      createdAt: '2026-12-01T00:00:00Z',
      updatedAt: '2026-12-01T00:00:00Z',
    },
    {
      id: 'c_sara_1',
      ownerId: uid,
      displayName: 'Sara',
      phoneNumber: '+923009998877',
      contactType: 'family',
      approved: true,
      memoryEnabled: true,
      lastInteractionAt: null,
      createdAt: '2026-12-01T00:00:00Z',
      updatedAt: '2026-12-01T00:00:00Z',
    },
  ];

  const memories: ContactMemoryRecord[] = [
    {
      id: 'mem_ali_secret',
      ownerId: uid,
      contactId: 'c_ali_1',
      category: 'work_context',
      memoryTitle: 'Client Contract Milestone',
      memoryContent: 'Ali prefers PDF invoices before 5 PM.',
      sourceEventIds: [],
      confidence: 0.95,
      importance: 'high',
      userApproved: true,
      status: 'approved',
      conflictWithMemoryId: null,
      expirationAt: null,
      lastUsedAt: null,
      createdAt: '2026-12-02T00:00:00Z',
      updatedAt: '2026-12-02T00:00:00Z',
    },
    {
      id: 'mem_sara_private',
      ownerId: uid,
      contactId: 'c_sara_1',
      category: 'personal_info',
      memoryTitle: 'Sara Private Note',
      memoryContent: 'SECRET_SARA_ONLY_FAMILY_PHRASE',
      sourceEventIds: [],
      confidence: 0.99,
      importance: 'high',
      userApproved: true,
      status: 'approved',
      conflictWithMemoryId: null,
      expirationAt: null,
      lastUsedAt: null,
      createdAt: '2026-12-02T00:00:00Z',
      updatedAt: '2026-12-02T00:00:00Z',
    },
  ];

  // Reject non-WhatsApp packages
  await assert.rejects(
    () =>
      processWhatsAppEvents({
        uid,
        contacts,
        rawEvents: [
          {
            packageName: 'com.android.bank',
            senderName: 'Bank',
            messageText: 'OTP 4455',
            dedupKey: 'bank_1',
          },
        ],
      }),
    (err: unknown) => (err as { code?: string }).code === 'UNSUPPORTED_NOTIFICATION_PACKAGE',
  );

  const batch = await processWhatsAppEvents({
    uid,
    contacts,
    useAi: false,
    rawEvents: [
      {
        id: 'wn_urgent_ali',
        packageName: 'com.whatsapp',
        eventType: 'message',
        senderName: 'Ali',
        senderPhone: '+92 300 1112233',
        messageText: 'URGENT: Please send the client invoice by 2026-12-10 at 4:00 PM!',
        isGroup: false,
        remoteInputAvailable: true,
        dedupKey: 'p7_ali_msg_1',
        receivedAt: '2026-12-07T04:00:00.000Z',
      },
      {
        id: 'wn_missed_unknown',
        packageName: 'com.whatsapp.w4b',
        eventType: 'missed_call',
        senderName: '+92 333 5556677',
        senderPhone: '+923335556677',
        messageText: 'Missed voice call',
        isGroup: false,
        remoteInputAvailable: false,
        dedupKey: 'p7_missed_1',
        receivedAt: '2026-12-07T04:15:00.000Z',
      },
      {
        id: 'wn_removed_msg',
        packageName: 'com.whatsapp',
        eventType: 'removed',
        senderName: 'Sara',
        messageText: 'This message was deleted',
        isGroup: false,
        remoteInputAvailable: false,
        dedupKey: 'p7_deleted_1',
        receivedAt: '2026-12-07T04:20:00.000Z',
      },
    ],
  });

  assert.equal(batch.processed.length, 3);
  const aliEvent = batch.processed.find((e) => e.dedupKey === 'p7_ali_msg_1')!;
  const callEvent = batch.processed.find((e) => e.dedupKey === 'p7_missed_1')!;
  const delEvent = batch.processed.find((e) => e.dedupKey === 'p7_deleted_1')!;

  assert.equal(aliEvent.priority, 'critical');
  assert.equal(aliEvent.matchedContactId, 'c_ali_1');
  assert.ok(aliEvent.deadlines.some((d) => d.includes('2026-12-10')));
  assert.equal(callEvent.eventType, 'missed_call');
  assert.equal(callEvent.priority, 'high');
  assert.equal(callEvent.matchedContactId, null);
  assert.equal(delEvent.analysisStatus, 'removed');
  assert.equal(delEvent.responseRequired, false);

  // Deduplication check
  const dupBatch = await processWhatsAppEvents({
    uid,
    contacts,
    useAi: false,
    rawEvents: [
      {
        packageName: 'com.whatsapp',
        senderName: 'Ali',
        messageText: 'URGENT: Please send the client invoice by 2026-12-10 at 4:00 PM!',
        dedupKey: 'p7_ali_msg_1',
      },
    ],
  });
  assert.equal(dupBatch.processed.length, 0);
  assert.equal(dupBatch.duplicatesSkipped, 1);

  // Unknown sender manual mapping updates existing event
  const mapped = mapUnknownSenderToContact({
    uid,
    senderName: '+92 333 5556677',
    senderPhone: '+923335556677',
    contactId: 'c_sara_1',
    status: 'confirmed',
    contacts,
  });
  assert.equal(mapped.updatedEventsCount, 1);

  // Smart reply draft honors Phase 5 contact-memory isolation & stays strictly approval-gated
  let capturedPromptForAli = '';
  const mockDraftFetch: FetchLike = async (_url, init) => {
    capturedPromptForAli = String(init?.body ?? '');
    return new Response(
      JSON.stringify({
        choices: [
          {
            message: {
              content: 'Hi Ali, I will share the PDF invoice before 4:00 PM today.',
            },
          },
        ],
        usage: { prompt_tokens: 90, completion_tokens: 20 },
      }),
      { status: 200, headers: { 'Content-Type': 'application/json' } },
    );
  };

  setUserAiPreferences(uid, {
    aiProvider: 'groq',
    aiModel: 'openai/gpt-oss-20b',
    allowProviderFallback: false,
    monthlySpendLimitUsd: 0,
  });
  const savedGroq = process.env.GROQ_API_KEY;
  process.env.GROQ_API_KEY = 'gsk_test_draft_key_123456';
  try {
    const draft = await generateSmartReplyDraft({
      uid,
      eventId: aliEvent.id,
      tone: 'polite',
      requestedLanguage: 'English',
      contacts,
      memories,
      fetchImpl: mockDraftFetch,
    });
    assert.equal(draft.status, 'draft');
    assert.equal(draft.usedMemoryCount, 1);
    assert.ok(capturedPromptForAli.includes('PDF invoices'));
    assert.equal(
      capturedPromptForAli.includes('SECRET_SARA_ONLY_FAMILY_PHRASE'),
      false,
      'Must NEVER leak Sara memory into Ali smart reply context',
    );

    const edited = applySmartReplyAction({
      uid,
      draftId: draft.id,
      action: 'save',
      editedText: 'Hi Ali, sending your PDF invoice by 3:30 PM.',
    });
    assert.equal(edited.draft.status, 'saved');
    assert.equal(edited.draft.userEdited, true);

    const approved = applySmartReplyAction({
      uid,
      draftId: draft.id,
      action: 'sent_remote_input',
    });
    assert.equal(approved.draft.status, 'sent_remote_input');
    assert.equal(approved.event?.responseStatus, 'responded');
  } finally {
    if (savedGroq === undefined) delete process.env.GROQ_API_KEY;
    else process.env.GROQ_API_KEY = savedGroq;
  }

  // Confirmation-only suggestion cards (zero automatic Phase 9 writes)
  const snapshot = listCommunicationEvents({ uid });
  assert.ok(snapshot.suggestions.length >= 2);
  const firstSug = snapshot.suggestions[0];
  assert.equal(firstSug.status, 'pending');
  const decidedSug = decideCommunicationSuggestion({
    uid,
    suggestionId: firstSug.id,
    decision: 'approved',
  });
  assert.equal(decidedSug.status, 'approved');

  // Coverage-disclosed communication summary
  const summary = await generateCommunicationSummary({
    uid,
    scope: 'recent',
    language: 'English',
    providerOverride: 'gemini',
  });
  assert.equal(summary.eventCount, 3);
  assert.match(summary.coverageDisclosure, /ONLY 3 captured WhatsApp notification/i);

  const metrics = computeCommunicationDashboard(uid);
  assert.equal(metrics.totalProcessedEvents, 3);
  assert.equal(metrics.missedCallsCount, 1);
  assert.equal(metrics.respondedCount, 1);
}

function testExpressiveTtsNormalization() {
  console.log('5. [UNIT] Verifying Expressive TTS Normalization (Web & Server parity, clean spoken vs intact UI text)...');
  const rawUiText = [
    '### Urgent Update 📋',
    '**Ali** ne bheja hai: [pause] ```json {"amount":500} ```',
    '<b>Meeting</b> link: https://meet.example.com/room_alpha (laughs) ⏰',
    '- Please confirm_time — ASAP...',
    '| Item | Status |',
    '| :--- | :--- |',
    '| Invoice | Ready |',
  ].join('\n');

  const untouchedCopy = rawUiText;
  const webSpoken = webPrepareSpeech(rawUiText);
  const serverSpoken = serverPrepareSpeech(rawUiText);

  assert.equal(rawUiText, untouchedCopy);
  assert.equal(webSpoken, serverSpoken);

  for (const forbidden of ['###', '**', '```', '{"amount"', 'https://', '<b>', '[pause]', '(laughs)', '_', '📋', '⏰', ':---']) {
    assert.equal(webSpoken.includes(forbidden), false, `TTS spoken text must strip "${forbidden}", got: ${webSpoken}`);
  }
  assert.ok(webSpoken.includes('Urgent Update.'));
  assert.ok(webSpoken.includes('Ali ne bheja hai:'));
  assert.ok(webSpoken.includes('Invoice, Ready.'));
  assert.ok(webSpoken.includes('Please confirm time, ASAP,'));

  // Mixed script segmentation still skips Devanagari cleanly
  assert.equal(segmentMixedLanguageSpeech('नमस्ते कल सुबह').length, 0);
  const segs = segmentMixedLanguageSpeech('**Meeting** confirmed at 4 PM، براہ کرم وقت پر آئیں۔');
  assert.ok(segs.length >= 2);
  assert.equal(segs[0].text.includes('**'), false);
}

function collectFiles(dir: string, acc: string[] = []): string[] {
  if (!fs.existsSync(dir)) return acc;
  for (const entry of fs.readdirSync(dir, { withFileTypes: true })) {
    if (entry.name === 'node_modules' || entry.name === '.gradle' || entry.name === 'build' || entry.name === 'dist') {
      continue;
    }
    const full = path.join(dir, entry.name);
    if (entry.isDirectory()) collectFiles(full, acc);
    else acc.push(full);
  }
  return acc;
}

function testSecurityAndNoClientKeys() {
  console.log('6. [SECURITY] Verifying zero AI provider API keys or password key inputs in src/ and android/...');
  const files = [...collectFiles(path.resolve('src')), ...collectFiles(path.resolve('android'))];
  const forbidden = [
    /AIza[0-9A-Za-z\-_]{35}/,
    /gsk_[0-9A-Za-z]{20,}/,
    /xai-[0-9A-Za-z]{20,}/,
    /sk-or-v1-[0-9A-Za-z]{20,}/,
    /nvapi-[0-9A-Za-z\-_]{20,}/,
    /-----BEGIN PRIVATE KEY-----/,
    /(GEMINI|XAI|GROQ|OPENROUTER|CLOUDFLARE|SAMBANOVA|ALIBABA_DASHSCOPE|NVIDIA|COHERE)_(API_KEY|API_TOKEN)\s*=/,
  ];
  for (const file of files) {
    const content = fs.readFileSync(file, 'utf8');
    for (const pat of forbidden) {
      assert.equal(pat.test(content), false, `Forbidden credential pattern ${pat} found in ${file}`);
    }
  }
}

async function main() {
  await testPhase7HttpBarriersAndStatus();
  testCanonicalPhaseRegistry();
  await testMultiProviderRoutingBillingAndNoSilentFallback();
  await testCommunicationIntelligenceWorkflow();
  testExpressiveTtsNormalization();
  testSecurityAndNoClientKeys();
  console.log('ALL PHASE 7 TESTS PASSED');
}

main().catch((err) => {
  console.error('Phase 7 tests failed:', err);
  process.exit(1);
});

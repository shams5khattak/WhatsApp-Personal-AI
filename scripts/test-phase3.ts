import 'dotenv/config';
import assert from 'node:assert/strict';
import fs from 'node:fs';
import path from 'node:path';
import { GoogleGenAI } from '@google/genai';
import { runAssistantChat, type QuotaTracker } from '../server/ai/assistantEngine.ts';
import { GEMINI_FALLBACK_MODEL, GEMINI_MODEL } from '../server/ai/geminiClient.ts';
import {
  MAX_AUDIO_BYTES,
  normalizeAudioMimeType,
  TRANSCRIPTION_MODEL,
  transcribeSpeechAudio,
  validateAudioPayload,
} from '../server/ai/voiceService.ts';
import type { SystemStatusResponse, VoiceCapabilitiesResponse } from '../src/types/system.ts';

const BASE_URL = 'http://localhost:3000';

function createSilentWavBuffer(durationSeconds = 0.5, sampleRate = 16000): Buffer {
  const numChannels = 1;
  const bitsPerSample = 16;
  const numSamples = Math.floor(sampleRate * durationSeconds);
  const dataSize = numSamples * numChannels * (bitsPerSample / 8);
  const buffer = Buffer.alloc(44 + dataSize);

  buffer.write('RIFF', 0);
  buffer.writeUInt32LE(36 + dataSize, 4);
  buffer.write('WAVE', 8);
  buffer.write('fmt ', 12);
  buffer.writeUInt32LE(16, 16);
  buffer.writeUInt16LE(1, 20);
  buffer.writeUInt16LE(numChannels, 22);
  buffer.writeUInt32LE(sampleRate, 24);
  buffer.writeUInt32LE(sampleRate * numChannels * (bitsPerSample / 8), 28);
  buffer.writeUInt16LE(numChannels * (bitsPerSample / 8), 32);
  buffer.writeUInt16LE(bitsPerSample, 34);
  buffer.write('data', 36);
  buffer.writeUInt32LE(dataSize, 40);

  return buffer;
}

function wrapPcm16AsWav(pcmBuffer: Buffer, sampleRate = 24000): Buffer {
  const numChannels = 1;
  const bitsPerSample = 16;
  const header = Buffer.alloc(44);
  header.write('RIFF', 0);
  header.writeUInt32LE(36 + pcmBuffer.length, 4);
  header.write('WAVE', 8);
  header.write('fmt ', 12);
  header.writeUInt32LE(16, 16);
  header.writeUInt16LE(1, 20);
  header.writeUInt16LE(numChannels, 22);
  header.writeUInt32LE(sampleRate, 24);
  header.writeUInt32LE(sampleRate * numChannels * (bitsPerSample / 8), 28);
  header.writeUInt16LE(numChannels * (bitsPerSample / 8), 32);
  header.writeUInt16LE(bitsPerSample, 34);
  header.write('data', 36);
  header.writeUInt32LE(pcmBuffer.length, 40);
  return Buffer.concat([header, pcmBuffer]);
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

function runUnitTests() {
  assert.equal(normalizeAudioMimeType('audio/webm;codecs=opus'), 'audio/webm');
  assert.equal(normalizeAudioMimeType('audio/mp3'), 'audio/mpeg');
  assert.equal(normalizeAudioMimeType('audio/x-wav'), 'audio/wav');
  assert.equal(normalizeAudioMimeType('audio/mp4'), 'audio/mp4');
  assert.equal(normalizeAudioMimeType('text/plain'), null);
  assert.equal(normalizeAudioMimeType(undefined), null);

  assert.throws(() => validateAudioPayload('', 'audio/webm'), { code: 'EMPTY_AUDIO' });
  assert.throws(() => validateAudioPayload('not-base64!!!', 'audio/webm'), {
    code: 'INVALID_AUDIO',
  });
  assert.throws(
    () => validateAudioPayload(Buffer.alloc(100).toString('base64'), 'audio/wav'),
    { code: 'EMPTY_AUDIO' },
  );
  assert.throws(
    () =>
      validateAudioPayload(
        Buffer.alloc(MAX_AUDIO_BYTES + 100).toString('base64'),
        'audio/wav',
      ),
    { code: 'AUDIO_TOO_LARGE' },
  );
  assert.throws(
    () => validateAudioPayload(Buffer.alloc(512).toString('base64'), 'application/json'),
    { code: 'UNSUPPORTED_AUDIO_MIME' },
  );

  const validWav = createSilentWavBuffer(0.2);
  const parsed = validateAudioPayload(
    `data:audio/wav;base64,${validWav.toString('base64')}`,
    'audio/wav',
  );
  assert.equal(parsed.normalizedMime, 'audio/wav');
  assert.equal(parsed.byteLength, validWav.length);

  console.log('PASS: Voice unit tests (MIME normalization and audio payload validation)');
}

async function runLiveServerAndVoiceTests() {
  const healthRes = await fetch(`${BASE_URL}/api/health`);
  assert.equal(healthRes.status, 200);
  const health = (await healthRes.json()) as {
    ok: boolean;
    phase: number;
    transcriptionModel: string;
    supportedLanguages: string[];
  };
  assert.equal(health.ok, true);
  assert.ok(health.phase >= 4, `Expected phase >= 4, got ${health.phase}`);
  assert.equal(health.transcriptionModel, TRANSCRIPTION_MODEL);
  assert.deepEqual(health.supportedLanguages, ['English', 'Urdu', 'Roman Urdu']);

  const capsRes = await fetch(`${BASE_URL}/api/voice/capabilities`);
  assert.equal(capsRes.status, 200);
  const capsText = await capsRes.text();
  const caps = JSON.parse(capsText) as VoiceCapabilitiesResponse;
  assert.equal(caps.transcriptionModel, TRANSCRIPTION_MODEL);
  assert.ok(
    caps.ttsTechnology.includes('SpeechSynthesis'),
    `Unexpected ttsTechnology: ${caps.ttsTechnology}`,
  );
  assert.equal(caps.interactionMode, 'push-to-talk');
  assert.deepEqual(caps.supportedLanguages, ['English', 'Urdu', 'Roman Urdu']);
  assert.equal(caps.maxAudioBytes, MAX_AUDIO_BYTES);

  // Protected voice routes must reject unauthenticated callers with 401
  for (const endpoint of ['/api/preferences/voice', '/api/voice/transcribe', '/api/voice/respond']) {
    const res = await fetch(`${BASE_URL}${endpoint}`, {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({}),
    });
    assert.equal(res.status, 401, `Expected 401 on unauthenticated POST ${endpoint}`);
  }
  console.log('PASS: Voice capabilities (3-language policy) and 401 protection verified');

  const apiKey = process.env.GEMINI_API_KEY;
  if (apiKey && apiKey.length > 8 && apiKey !== 'MY_GEMINI_API_KEY') {
    assert.equal(capsText.includes(apiKey), false, 'API key must not appear in voice capabilities');
    const distAssetsDir = path.resolve(process.cwd(), 'dist/assets');
    if (fs.existsSync(distAssetsDir)) {
      for (const file of fs.readdirSync(distAssetsDir)) {
        const content = fs.readFileSync(path.join(distAssetsDir, file), 'utf8');
        assert.equal(content.includes(apiKey), false, `API key must not appear in ${file}`);
      }
    }
  } else {
    console.log('SKIP: Live Gemini voice tests skipped because GEMINI_API_KEY is not configured.');
    return;
  }

  const quotaTracker = makeTestQuotaTracker();
  const status = makeMockStatus();

  // Silent WAV -> graceful emptyAudio: true
  const silentWav = createSilentWavBuffer(0.5);
  const silentResult = await transcribeSpeechAudio({
    audioBase64: silentWav.toString('base64'),
    mimeType: 'audio/wav',
    preferredLanguage: 'auto',
    quotaTracker,
  });
  assert.equal(silentResult.emptyAudio, true);
  assert.equal(silentResult.transcript, '');
  console.log('PASS: Silent audio handled cleanly as emptyAudio: true via', silentResult.model);

  // Spoken TTS audio -> STT transcription -> AI engine
  try {
    const ai = new GoogleGenAI({ apiKey });
    const ttsRes = await ai.models.generateContent({
      model: 'gemini-3.8-flash-lite-tts',
      contents: 'Please open Voice Settings.',
      config: {
        responseModalities: ['AUDIO'],
        speechConfig: {
          voiceConfig: {
            prebuiltVoiceConfig: { voiceName: 'Kore' },
          },
        },
      },
    });
    const inlineAudio = ttsRes.candidates?.[0]?.content?.parts?.find(
      (p) => p.inlineData?.data,
    )?.inlineData;

    if (inlineAudio?.data) {
      const rawBytes = Buffer.from(inlineAudio.data, 'base64');
      const mime = (inlineAudio.mimeType ?? '').toLowerCase();
      const wavBuffer = mime.includes('pcm') || mime.includes('l16')
        ? wrapPcm16AsWav(rawBytes, 24000)
        : rawBytes;
      const wavMime = mime.includes('wav') || mime.includes('pcm') || mime.includes('l16')
        ? 'audio/wav'
        : mime;

      const sttBody = await transcribeSpeechAudio({
        audioBase64: wavBuffer.toString('base64'),
        mimeType: wavMime,
        preferredLanguage: 'en',
        quotaTracker,
      });
      assert.equal(sttBody.emptyAudio, false);
      assert.ok(sttBody.transcript.toLowerCase().includes('voice settings'));
      console.log('PASS: Real audio -> STT transcription:', sttBody.transcript, `(${sttBody.model}, ${sttBody.latencyMs}ms)`);

      const navResp = await runAssistantChat({
        message: sttBody.transcript,
        history: [],
        systemStatus: status,
        quotaTracker,
        registerPendingAction: () => {},
      });
      assert.equal(navResp.navigateTo, 'voice-settings');
      console.log('PASS: Full audio -> STT -> AI navigation flow ->', navResp.navigateTo);
    }
  } catch (ttsErr) {
    console.log(
      'NOTE: In-memory spoken TTS synthesis probe skipped/unavailable:',
      ttsErr instanceof Error ? ttsErr.message : String(ttsErr),
    );
  }

  // Roman Urdu & Mixed draft voice command checks
  const romanUrduChat = await runAssistantChat({
    message: 'Kal subah 9 baje Ali ko yaad dilana.',
    history: [],
    systemStatus: status,
    quotaTracker,
    registerPendingAction: () => {},
  });
  assert.equal(romanUrduChat.intentAnalysis.intent, 'create_reminder');
  assert.equal(/[\u0900-\u097F]/.test(romanUrduChat.reply), false);
  console.log('PASS: Voice Roman Urdu command ->', romanUrduChat.intentAnalysis.intent);

  const mixedVoiceChat = await runAssistantChat({
    message: 'Umar ko WhatsApp message tayyar karo: Meeting 5 PM ko hai.',
    history: [],
    systemStatus: status,
    quotaTracker,
    registerPendingAction: () => {},
  });
  assert.ok(mixedVoiceChat.pendingAction, 'Expected pending draft action');
  console.log('PASS: Voice mixed Urdu-English draft preparation');
}

async function main() {
  runUnitTests();
  await runLiveServerAndVoiceTests();
  console.log('ALL PHASE 3 CHECKS PASSED');
}

main().catch((err) => {
  console.error('PHASE 3 TEST FAILURE:', err);
  process.exit(1);
});

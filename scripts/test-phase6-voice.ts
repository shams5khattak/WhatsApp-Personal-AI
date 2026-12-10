import 'dotenv/config';
import assert from 'node:assert/strict';
import type { QuotaTracker } from '../server/ai/assistantEngine.ts';
import { containsDevanagari } from '../server/ai/languagePolicy.ts';
import {
  normalizeRomanUrduForSpeech,
  normalizeUrduScriptForSpeech,
  resolveSpeechLanguageSummary,
  segmentMixedLanguageSpeech,
} from '../server/ai/romanUrduSpeech.ts';
import {
  CLOUD_VOICE_CATALOG,
  concatWavBuffers,
  synthesizeSpeechAudio,
  TTS_MODEL,
} from '../server/ai/ttsService.ts';
import { normalizeSpokenHindiTranscript } from '../server/ai/voiceService.ts';

const BASE_URL = 'http://127.0.0.1:3000';

function assertValidWavBuffer(buf: Buffer, label: string) {
  assert.ok(buf.length > 1000, `${label}: Expected WAV > 1000 bytes, got ${buf.length}`);
  assert.equal(buf.subarray(0, 4).toString('ascii'), 'RIFF', `${label}: Missing RIFF header`);
  assert.equal(buf.subarray(8, 12).toString('ascii'), 'WAVE', `${label}: Missing WAVE marker`);
}

function testUnitVoiceHelpers() {
  console.log('1. [UNIT] Verifying Roman Urdu pronunciation normalizer keeps UI display text untouched...');
  const originalDisplay = 'Assalam-o-Alaikum, kal subah 10 baje mujhe shukriya bhejna hai.';
  const spoken = normalizeRomanUrduForSpeech(originalDisplay);

  assert.equal(originalDisplay, 'Assalam-o-Alaikum, kal subah 10 baje mujhe shukriya bhejna hai.');
  assert.ok(spoken.includes('assalaam o alaikum'));
  assert.ok(spoken.includes('bajay'));
  assert.ok(spoken.includes('mujh-ay'));
  assert.ok(spoken.includes('shukriyaa'));
  assert.ok(spoken.includes('bhejnaa'));

  console.log('2. [UNIT] Verifying mixed English + Urdu and English + Roman Urdu segmentation...');
  const mixedUrduEnglish = 'Meeting starts at 5:30 PM، براہ کرم وقت پر آئیں۔';
  const seg1 = segmentMixedLanguageSpeech(mixedUrduEnglish);
  assert.ok(seg1.length >= 2);
  assert.equal(seg1[0].language, 'en');
  assert.equal(seg1[0].direction, 'ltr');
  assert.equal(seg1[seg1.length - 1].language, 'ur');
  assert.equal(seg1[seg1.length - 1].direction, 'rtl');
  assert.equal(resolveSpeechLanguageSummary(seg1, mixedUrduEnglish), 'Mixed Urdu-English');

  const mixedRoman = 'Your meeting is confirmed. Kal subah 9 baje mujhe yaad dilana.';
  const seg2 = segmentMixedLanguageSpeech(mixedRoman);
  assert.equal(seg2.length, 2);
  assert.equal(seg2[0].language, 'en');
  assert.equal(seg2[1].language, 'roman-ur');
  assert.equal(resolveSpeechLanguageSummary(seg2, mixedRoman), 'Mixed English-Roman Urdu');

  assert.equal(
    normalizeUrduScriptForSpeech('السلام علیکم،\nکل صبح میٹنگ ہے۔'),
    'السلام علیکم، ۔ کل صبح میٹنگ ہے۔',
  );
  assert.equal(segmentMixedLanguageSpeech('नमस्ते कल सुबह').length, 0);

  console.log('3. [UNIT] Verifying WAV buffer concatenation preserves RIFF/data headers...');
  const makeFakeWav = (pcmBytes: number[]) => {
    const h = Buffer.alloc(44);
    h.write('RIFF', 0, 'ascii');
    h.writeUInt32LE(36 + pcmBytes.length, 4);
    h.write('WAVE', 8, 'ascii');
    h.write('fmt ', 12, 'ascii');
    h.writeUInt32LE(16, 16);
    h.writeUInt16LE(1, 20);
    h.writeUInt16LE(1, 22);
    h.writeUInt32LE(24000, 24);
    h.writeUInt32LE(48000, 28);
    h.writeUInt16LE(2, 32);
    h.writeUInt16LE(16, 34);
    h.write('data', 36, 'ascii');
    h.writeUInt32LE(pcmBytes.length, 40);
    return Buffer.concat([h, Buffer.from(pcmBytes)]);
  };
  const combined = concatWavBuffers([makeFakeWav([1, 2, 3, 4]), makeFakeWav([5, 6, 7, 8])]);
  assert.equal(combined.length, 44 + 8);
  assert.equal(combined.readUInt32LE(40), 8);
  assert.equal(combined.readUInt32LE(4), 44);
}

function makeTestQuotaTracker(dailyRequestLimit = 250): QuotaTracker {
  let requestsUsedToday = 0;
  return {
    consumeQuota: (units = 1) => {
      requestsUsedToday += units;
      return {
        allowed: requestsUsedToday <= dailyRequestLimit,
        requestsUsedToday,
        dailyRequestLimit,
      };
    },
    getSnapshot: () => ({
      requestsUsedToday,
      dailyRequestLimit,
    }),
  };
}

async function testLiveGeminiTtsAndSemanticHindiConversion() {
  const tracker = makeTestQuotaTracker(250);

  console.log('4. [LIVE GEMINI TTS] Synthesizing Pure Urdu script via gemini-3.8-flash-lite-tts...');
  const urduText = 'السلام علیکم، کل صبح دس بجے علی کے ساتھ میٹنگ ہے۔';
  const urduRes = await synthesizeSpeechAudio({
    text: urduText,
    responseLanguage: 'ur',
    urduVoiceId: 'Kore',
    speechRate: 1.0,
    quotaTracker: tracker,
  });
  const urduWav = Buffer.from(urduRes.audioBase64, 'base64');
  assertValidWavBuffer(urduWav, 'Pure Urdu TTS');
  assert.equal(urduRes.model, TTS_MODEL);
  assert.equal(urduRes.detectedLanguage, 'Urdu');
  console.log(
    `   -> Pure Urdu WAV: ${(urduWav.length / 1024).toFixed(1)} KB, latency=${urduRes.latencyMs}ms, voice=${urduRes.voiceName}`,
  );

  console.log('5. [LIVE GEMINI TTS] Synthesizing Roman Urdu with phonetic speech normalization...');
  const romanText = 'Assalam-o-Alaikum, kal subah 10 baje mujhe study ke liye yaad dilana.';
  const romanRes = await synthesizeSpeechAudio({
    text: romanText,
    responseLanguage: 'roman-ur',
    urduVoiceId: 'Puck',
    voiceGender: 'male',
    speechRate: 1.0,
    quotaTracker: tracker,
  });
  const romanWav = Buffer.from(romanRes.audioBase64, 'base64');
  assertValidWavBuffer(romanWav, 'Roman Urdu TTS');
  assert.ok(romanRes.normalizedSpeechText.includes('assalaam o alaikum'));
  assert.equal(romanRes.voiceName, 'Puck');
  console.log(
    `   -> Roman Urdu WAV: ${(romanWav.length / 1024).toFixed(1)} KB, latency=${romanRes.latencyMs}ms, normalized="${romanRes.normalizedSpeechText}"`,
  );

  console.log('6. [LIVE GEMINI TTS] Synthesizing Mixed English + Urdu...');
  const mixedText = 'Meeting starts at 5:30 PM، براہ کرم وقت پر آئیں۔';
  const mixedRes = await synthesizeSpeechAudio({
    text: mixedText,
    responseLanguage: 'auto',
    urduVoiceId: 'Zephyr',
    englishAccent: 'en-GB',
    quotaTracker: tracker,
  });
  const mixedWav = Buffer.from(mixedRes.audioBase64, 'base64');
  assertValidWavBuffer(mixedWav, 'Mixed English + Urdu TTS');
  assert.equal(mixedRes.detectedLanguage, 'Mixed Urdu-English');
  console.log(
    `   -> Mixed Urdu-English WAV: ${(mixedWav.length / 1024).toFixed(1)} KB, latency=${mixedRes.latencyMs}ms`,
  );

  console.log('7. [LIVE GEMINI TTS] Confirming Devanagari input is rejected for TTS...');
  await assert.rejects(
    () =>
      synthesizeSpeechAudio({
        text: 'नमस्ते, मैं आपकी मदद कर सकता हूँ।',
        quotaTracker: tracker,
      }),
    /English, Urdu, and Roman Urdu/i,
  );

  console.log('8. [LIVE GEMINI SEMANTIC CONVERSION] Spoken Hindi -> Natural Roman Urdu...');
  const hindiPrompt = 'नमस्ते, कृपया मुझे कल सुबह दस बजे याद दिलाना';
  const conv1 = await normalizeSpokenHindiTranscript({
    transcript: hindiPrompt,
    preferredLanguage: 'roman-ur',
  });
  assert.equal(conv1.convertedFromHindi, true);
  assert.equal(containsDevanagari(conv1.transcript), false);
  assert.ok(conv1.transcript.trim().length > 5);
  console.log(`   -> Hindi -> Roman Urdu: "${conv1.transcript}"`);

  console.log('9. [LIVE GEMINI SEMANTIC CONVERSION] Urdu misclassified as Devanagari restores Urdu vocabulary...');
  const misclassifiedUrdu = 'मुझे अली को पैग़ाम भेजना है, वक़्त पर याद दिलाना';
  const conv2 = await normalizeSpokenHindiTranscript({
    transcript: misclassifiedUrdu,
    preferredLanguage: 'roman-ur',
  });
  assert.equal(conv2.convertedFromHindi, true);
  assert.equal(containsDevanagari(conv2.transcript), false);
  assert.match(conv2.transcript.toLowerCase(), /(paigham|waqt|ali|bhej|yaad)/);
  console.log(`   -> Misclassified Urdu -> Roman Urdu: "${conv2.transcript}"`);
}

async function testLiveVoiceHttpEndpoints() {
  console.log('10. [HTTP] Checking /api/voice/capabilities, /api/voice/tts/voices, and 401 auth barriers...');
  const capRes = await fetch(`${BASE_URL}/api/voice/capabilities`);
  assert.equal(capRes.status, 200);
  const capJson = (await capRes.json()) as {
    ttsModel: string;
    cloudVoices: Array<{ id: string }>;
    pakistaniUrduAccentNote: string;
  };
  assert.equal(capJson.ttsModel, TTS_MODEL);
  assert.equal(capJson.cloudVoices.length, CLOUD_VOICE_CATALOG.length);
  assert.ok(capJson.pakistaniUrduAccentNote.length > 20);

  const voicesRes = await fetch(`${BASE_URL}/api/voice/tts/voices`);
  assert.equal(voicesRes.status, 200);
  const voicesJson = (await voicesRes.json()) as { cloudVoices: Array<{ id: string }>; ttsModel: string };
  assert.equal(voicesJson.ttsModel, TTS_MODEL);
  assert.equal(voicesJson.cloudVoices.length, CLOUD_VOICE_CATALOG.length);

  const unauthTts = await fetch(`${BASE_URL}/api/voice/tts`, {
    method: 'POST',
    headers: { 'Content-Type': 'application/json' },
    body: JSON.stringify({ text: 'Salam' }),
  });
  assert.equal(unauthTts.status, 401);

  const unauthPrefs = await fetch(`${BASE_URL}/api/preferences/voice`, {
    method: 'POST',
    headers: { 'Content-Type': 'application/json' },
    body: JSON.stringify({ voiceEngine: 'gemini-cloud' }),
  });
  assert.equal(unauthPrefs.status, 401);
}

async function main() {
  testUnitVoiceHelpers();
  await testLiveGeminiTtsAndSemanticHindiConversion();
  await testLiveVoiceHttpEndpoints();
  console.log('ALL PHASE 6 ADDENDUM URDU VOICE & CLOUD TTS TESTS PASSED');
}

main().catch((err) => {
  console.error('Phase 6 voice tests failed:', err);
  process.exit(1);
});

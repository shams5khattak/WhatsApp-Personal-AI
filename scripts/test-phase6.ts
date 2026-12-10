import 'dotenv/config';
import assert from 'node:assert/strict';
import fs from 'node:fs';
import path from 'node:path';
import {
  assertDeviceNotRevoked,
  computeCompanionStatus,
  DeviceSecurityError,
  generatePairingCodeForUser,
  ingestWhatsAppNotifications,
  listUserNotifications,
  clearUserNotifications,
  recordNotificationActionResult,
  registerOrUpdateUserDevice,
  resetPairingStoreForTests,
  revokeUserDevice,
  syncDevicesIntoServerStore,
  verifyAndConsumePairingCode,
} from '../server/devicePairingService.ts';
import { normalizeSpokenHindiTranscript } from '../server/ai/voiceService.ts';
import { containsDevanagari } from '../server/ai/languagePolicy.ts';

const BASE_URL = 'http://127.0.0.1:3000';

async function testHealthAndAuthBarriers() {
  console.log('1. Verifying /api/health phase: 6 and unauthenticated 401 barriers on Phase 6 routes...');
  const healthRes = await fetch(`${BASE_URL}/api/health`);
  assert.equal(healthRes.status, 200);
  const healthJson = (await healthRes.json()) as { ok: boolean; phase: number };
  assert.equal(healthJson.ok, true);
  assert.ok(healthJson.phase >= 6, `Expected phase >= 6, got ${healthJson.phase}`);

  const protectedGets = ['/api/devices', '/api/notifications'];
  for (const route of protectedGets) {
    const r = await fetch(`${BASE_URL}${route}`);
    assert.equal(r.status, 401, `Expected 401 for GET ${route}, got ${r.status}`);
  }

  const protectedPosts: Array<{ route: string; body: unknown }> = [
    { route: '/api/devices/pairing-code', body: {} },
    {
      route: '/api/devices/register',
      body: { deviceId: 'and_1', deviceName: 'Pixel', platform: 'android' },
    },
    { route: '/api/devices/and_1/revoke', body: {} },
    {
      route: '/api/notifications/ingest',
      body: {
        deviceId: 'and_1',
        notifications: [
          {
            packageName: 'com.whatsapp',
            senderName: 'Ali',
            messageText: 'Salam',
            dedupKey: 'k1',
          },
        ],
      },
    },
    {
      route: '/api/notifications/wn_1/action-result',
      body: { actionStatus: 'replied_remote_input', remoteInputAvailable: true },
    },
    { route: '/api/voice/normalize-speech', body: { transcript: 'kal milte hain' } },
  ];

  for (const item of protectedPosts) {
    const r = await fetch(`${BASE_URL}${item.route}`, {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify(item.body),
    });
    assert.equal(r.status, 401, `Expected 401 for POST ${item.route}, got ${r.status}`);
  }

  const delRes = await fetch(`${BASE_URL}/api/notifications`, { method: 'DELETE' });
  assert.equal(delRes.status, 401, `Expected 401 for DELETE /api/notifications, got ${delRes.status}`);
}

function testPairingLifecycleAndRevocation() {
  console.log('2. Testing single-use pairing codes, replay rejection, and device revocation...');
  const uid = 'uid_phase6_alpha';
  resetPairingStoreForTests(uid);

  const issued = generatePairingCodeForUser(uid);
  assert.equal(issued.singleUse, true);
  assert.equal(issued.ttlSeconds, 300);
  assert.match(issued.pairingCode, /^[A-Z2-9]{4}-[A-Z2-9]{4}$/);

  // Wrong code rejected
  const wrongCheck = verifyAndConsumePairingCode(uid, 'WRONG-CODE');
  assert.equal(wrongCheck.ok, false);

  // Register device with valid pairing code
  const registered = registerOrUpdateUserDevice(uid, {
    deviceId: 'and_pixel8_01',
    deviceName: 'Google Pixel 8',
    userNickname: 'Personal Phone',
    platform: 'android',
    appVersion: '1.6.0',
    androidVersion: '15',
    notificationPermissionGranted: true,
    listenerActive: true,
    pairingCode: issued.pairingCode,
  });
  assert.equal(registered.status, 'active');
  assert.equal(registered.platform, 'android');
  assert.equal(registered.notificationPermissionGranted, true);
  assert.equal(registered.listenerActive, true);

  // Replay of same pairing code must fail
  assert.throws(
    () =>
      registerOrUpdateUserDevice(uid, {
        deviceId: 'and_pixel8_02',
        deviceName: 'Second Phone',
        platform: 'android',
        pairingCode: issued.pairingCode,
      }),
    (err: unknown) => err instanceof DeviceSecurityError && err.code === 'PAIRING_CODE_USED',
  );

  const statusBefore = computeCompanionStatus(uid);
  assert.equal(statusBefore.androidCompanion.pairedDevicesCount, 1);
  assert.equal(statusBefore.androidCompanion.connectedDevicesCount, 1);
  assert.equal(statusBefore.whatsappIntegration.listenerActive, true);

  // Revoke device
  const revoked = revokeUserDevice(uid, 'and_pixel8_01');
  assert.equal(revoked.status, 'revoked');
  assert.equal(revoked.listenerActive, false);

  // Subsequent API check for revoked device throws 403 DEVICE_REVOKED
  assert.throws(
    () => assertDeviceNotRevoked(uid, 'and_pixel8_01'),
    (err: unknown) =>
      err instanceof DeviceSecurityError &&
      err.statusCode === 403 &&
      err.code === 'DEVICE_REVOKED',
  );

  // Sync from Firestore snapshot must never un-revoke a revoked device
  syncDevicesIntoServerStore(uid, [
    {
      id: 'and_pixel8_01',
      deviceName: 'Google Pixel 8',
      platform: 'android',
      status: 'active',
      listenerActive: true,
      lastSeenAt: new Date().toISOString(),
    },
  ]);
  assert.throws(
    () => assertDeviceNotRevoked(uid, 'and_pixel8_01'),
    (err: unknown) => err instanceof DeviceSecurityError && err.code === 'DEVICE_REVOKED',
  );

  const statusAfter = computeCompanionStatus(uid);
  assert.equal(statusAfter.androidCompanion.pairedDevicesCount, 0);
  assert.equal(statusAfter.whatsappIntegration.listenerActive, false);
}

function testWhatsAppOnlyNotificationIngestionAndActions() {
  console.log('3. Testing WhatsApp-only notification ingestion, deduplication, and RemoteInput tracking...');
  const uid = 'uid_phase6_notif';
  resetPairingStoreForTests(uid);

  const code = generatePairingCodeForUser(uid);
  registerOrUpdateUserDevice(uid, {
    deviceId: 'and_s24_01',
    deviceName: 'Samsung S24',
    platform: 'android',
    notificationPermissionGranted: true,
    listenerActive: true,
    pairingCode: code.pairingCode,
  });

  // Non-WhatsApp packages (banking / SMS) must be strictly rejected
  assert.throws(
    () =>
      ingestWhatsAppNotifications(uid, 'and_s24_01', [
        {
          packageName: 'com.bank.otp',
          senderName: 'Bank Alert',
          messageText: 'OTP 992100',
          dedupKey: 'bank_k1',
        },
      ]),
    (err: unknown) =>
      err instanceof DeviceSecurityError &&
      err.statusCode === 400 &&
      err.code === 'UNSUPPORTED_NOTIFICATION_PACKAGE',
  );

  // Valid WhatsApp + WhatsApp Business ingestion + duplicate skipping
  const firstBatch = ingestWhatsAppNotifications(uid, 'and_s24_01', [
    {
      packageName: 'com.whatsapp',
      senderName: 'Ali',
      messageText: 'Kal subah 10 baje call karna.',
      isGroup: false,
      remoteInputAvailable: true,
      dedupKey: 'wa_dedup_1',
      receivedAt: '2026-12-06T10:00:00.000Z',
    },
    {
      packageName: 'com.whatsapp.w4b',
      senderName: 'Sara',
      conversationTitle: 'Project Ops',
      messageText: 'Design specs bhej di hain.',
      isGroup: true,
      remoteInputAvailable: false,
      dedupKey: 'wa_dedup_2',
      receivedAt: '2026-12-06T10:01:00.000Z',
    },
  ]);

  assert.equal(firstBatch.accepted.length, 2);
  assert.equal(firstBatch.duplicatesSkipped, 0);

  const dupBatch = ingestWhatsAppNotifications(uid, 'and_s24_01', [
    {
      packageName: 'com.whatsapp',
      senderName: 'Ali',
      messageText: 'Kal subah 10 baje call karna.',
      dedupKey: 'wa_dedup_1',
    },
  ]);
  assert.equal(dupBatch.accepted.length, 0);
  assert.equal(dupBatch.duplicatesSkipped, 1);

  const listed = listUserNotifications(uid, 10);
  assert.equal(listed.length, 2);

  // Record RemoteInput action outcome
  const targetId = firstBatch.accepted[0].id;
  const updated = recordNotificationActionResult(uid, targetId, 'replied_remote_input', true);
  assert.ok(updated);
  assert.equal(updated.actionStatus, 'replied_remote_input');

  const cleared = clearUserNotifications(uid);
  assert.equal(cleared, 2);
  assert.equal(listUserNotifications(uid, 10).length, 0);
}

async function testHindiSpeechToRomanUrduNormalization() {
  console.log('4. Testing spoken Hindi -> Roman Urdu normalization with zero Devanagari leakage...');
  const hindiDevanagari = 'कल सुबह दस बजे अली को व्हाट्सएप संदेश भेजें';
  const result = await normalizeSpokenHindiTranscript({
    transcript: hindiDevanagari,
    preferredLanguage: 'roman-ur',
  });

  assert.equal(result.convertedFromHindi, true);
  assert.equal(containsDevanagari(result.transcript), false, 'Converted output must never contain Devanagari');
  assert.ok(result.transcript.trim().length > 3);
}

function collectFiles(dir: string, acc: string[] = []): string[] {
  if (!fs.existsSync(dir)) return acc;
  for (const entry of fs.readdirSync(dir, { withFileTypes: true })) {
    if (entry.name === 'node_modules' || entry.name === '.gradle' || entry.name === 'build') continue;
    const full = path.join(dir, entry.name);
    if (entry.isDirectory()) collectFiles(full, acc);
    else acc.push(full);
  }
  return acc;
}

function testClientAndAndroidSecretIsolation() {
  console.log('5. Verifying zero Gemini or Admin service-account secrets in src/ and android/...');
  const files = [...collectFiles(path.resolve('src')), ...collectFiles(path.resolve('android'))];
  assert.ok(files.some((f) => f.endsWith('.kt')), 'Expected Android Kotlin files under android/');

  const secretPatterns = [/AIza[0-9A-Za-z\-_]{35}/, /-----BEGIN PRIVATE KEY-----/, /GEMINI_API_KEY\s*=/];
  for (const file of files) {
    const content = fs.readFileSync(file, 'utf8');
    for (const pat of secretPatterns) {
      assert.equal(
        pat.test(content),
        false,
        `Forbidden secret pattern ${pat} found in client file ${file}`,
      );
    }
  }
}

async function main() {
  await testHealthAndAuthBarriers();
  testPairingLifecycleAndRevocation();
  testWhatsAppOnlyNotificationIngestionAndActions();
  await testHindiSpeechToRomanUrduNormalization();
  testClientAndAndroidSecretIsolation();
  console.log('ALL PHASE 6 TESTS PASSED');
}

main().catch((err) => {
  console.error('Phase 6 tests failed:', err);
  process.exit(1);
});

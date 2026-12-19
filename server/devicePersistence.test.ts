import assert from 'node:assert/strict';
import test from 'node:test';
import {
  consumePersistedPairingCode,
  createSecurePairingCode,
  persistPairingCode,
  saveOwnedDevice,
} from './devicePersistence.ts';

test('secure pairing code is formatted, single-use, and has a five-minute lifetime', () => {
  const result = createSecurePairingCode('device-test-user');
  assert.match(result.pairingCode, /^[A-HJ-NP-Z2-9]{4}-[A-HJ-NP-Z2-9]{4}$/);
  assert.equal(result.ttlSeconds, 300);
  assert.equal(result.singleUse, true);
  assert.ok(new Date(result.expiresAt).getTime() > Date.now());
});

test('pairing persistence rejects malformed codes before touching Firestore', async () => {
  await assert.rejects(
    persistPairingCode('device-test-user', 'bad'),
    /INVALID_PAIRING_CODE/,
  );
});

test('pairing consumption rejects malformed codes before touching Firestore', async () => {
  const result = await consumePersistedPairingCode('device-test-user', 'bad');
  assert.deepEqual(result, { ok: false, code: 'INVALID_PAIRING_CODE' });
});

test('device persistence rejects invalid owner and document IDs before Firestore access', async () => {
  await assert.rejects(
    persistPairingCode('invalid/owner', 'ABCD-EFGH'),
    /INVALID_DEVICE_OWNER/,
  );
  await assert.rejects(
    saveOwnedDevice('device-test-user', {
      id: 'bad/device/id',
      deviceName: 'Test',
      userNickname: null,
      platform: 'android',
      status: 'active',
      appVersion: null,
      androidVersion: null,
      notificationPermissionGranted: false,
      listenerActive: false,
      pairedAt: null,
      revokedAt: null,
      lastSeenAt: new Date().toISOString(),
    }),
    /INVALID_DEVICE_ID/,
  );
});

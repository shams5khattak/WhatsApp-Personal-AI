import assert from 'node:assert/strict';
import test from 'node:test';
import {
  DeviceSecurityError,
  assertDeviceRegistrationCapacity,
  assertRegisteredAndroidDevice,
  registerOrUpdateUserDevice,
  syncDevicesIntoServerStore,
  getUserDevicesList,
} from './devicePairingService.ts';

test('serverless device hydration never reactivates a terminally revoked device', () => {
  const uid = 'device-revocation-hydration-test';
  const revokedAt = new Date().toISOString();
  const base = {
    id: 'android_revoked_01',
    deviceName: 'Test Android',
    userNickname: null,
    platform: 'android',
    appVersion: null,
    androidVersion: null,
    notificationPermissionGranted: true,
    listenerActive: false,
    pairedAt: revokedAt,
    revokedAt,
    lastSeenAt: revokedAt,
  };

  syncDevicesIntoServerStore(uid, [{ ...base, status: 'revoked' }]);
  syncDevicesIntoServerStore(uid, [{ ...base, status: 'active', revokedAt: null, listenerActive: true }]);

  const device = getUserDevicesList(uid).find((entry) => entry.id === base.id);
  assert.equal(device?.status, 'revoked');
  assert.equal(device?.listenerActive, false);

  assert.throws(
    () => registerOrUpdateUserDevice(uid, {
      deviceId: base.id,
      deviceName: 'Test Android',
      platform: 'android',
    }),
    (error: unknown) =>
      error instanceof DeviceSecurityError &&
      error.code === 'DEVICE_REVOKED' &&
      error.statusCode === 403,
  );
});

test('device registration capacity blocks a 26th device but permits syncing an existing one', () => {
  const existing = Array.from({ length: 25 }, (_, index) => ({ id: `device_${index}` }));
  assert.throws(
    () => assertDeviceRegistrationCapacity('new_device', existing),
    (error: unknown) =>
      error instanceof DeviceSecurityError &&
      error.code === 'DEVICE_LIMIT_REACHED' &&
      error.statusCode === 409,
  );
  assert.doesNotThrow(() => assertDeviceRegistrationCapacity('device_12', existing));
  assert.doesNotThrow(() => assertDeviceRegistrationCapacity('new_device', existing.slice(0, 24)));
});

test('serverless device registration can build a candidate without mutating memory', () => {
  const uid = 'device-deferred-commit-test';
  const candidate = registerOrUpdateUserDevice(uid, {
    deviceId: 'android_deferred_01',
    deviceName: 'Deferred Android',
    platform: 'android',
    notificationPermissionGranted: true,
  }, false);

  assert.equal(candidate.id, 'android_deferred_01');
  assert.equal(getUserDevicesList(uid).some((device) => device.id === candidate.id), false);

  syncDevicesIntoServerStore(uid, [candidate]);
  assert.equal(getUserDevicesList(uid).some((device) => device.id === candidate.id), true);
});

test('companion-only operations require a registered active Android device', () => {
  const uid = 'registered-android-gate-test';
  const activeId = 'android_gate_active_01';
  registerOrUpdateUserDevice(uid, {
    deviceId: activeId,
    deviceName: 'Active Android',
    platform: 'android',
  });
  assert.doesNotThrow(() => assertRegisteredAndroidDevice(uid, activeId));

  assert.throws(
    () => assertRegisteredAndroidDevice(uid, 'android_gate_unknown_01'),
    (error: unknown) => error instanceof DeviceSecurityError &&
      error.code === 'DEVICE_NOT_REGISTERED' && error.statusCode === 403,
  );

  registerOrUpdateUserDevice(uid, {
    deviceId: 'web_gate_device_01',
    deviceName: 'Web Console',
    platform: 'web',
  });
  assert.throws(
    () => assertRegisteredAndroidDevice(uid, 'web_gate_device_01'),
    (error: unknown) => error instanceof DeviceSecurityError &&
      error.code === 'ANDROID_DEVICE_REQUIRED' && error.statusCode === 403,
  );

  syncDevicesIntoServerStore(uid, [{
    id: activeId,
    deviceName: 'Active Android',
    platform: 'android',
    status: 'revoked',
    listenerActive: false,
  }]);
  assert.throws(
    () => assertRegisteredAndroidDevice(uid, activeId),
    (error: unknown) => error instanceof DeviceSecurityError &&
      error.code === 'DEVICE_REVOKED' && error.statusCode === 403,
  );
});


test('notification action results are restricted to the originating Android device', () => {
  const uid = 'notification-device-binding-test';
  const { ingestWhatsAppNotifications, recordNotificationActionResult } = require('./devicePairingService.ts') as typeof import('./devicePairingService.ts');
  registerOrUpdateUserDevice(uid, { deviceId: 'android_origin_01', deviceName: 'Origin', platform: 'android' });
  const ingested = ingestWhatsAppNotifications(uid, 'android_origin_01', [{
    packageName: 'com.whatsapp', senderName: 'Test Sender', messageText: 'Hello',
    dedupKey: 'device-bound-key-01',
  }]);
  const eventId = ingested.accepted[0]?.id;
  assert.ok(eventId);
  assert.equal(recordNotificationActionResult(uid, eventId, 'opened_intent', true, 'android_other_02'), null);
  assert.equal(recordNotificationActionResult(uid, eventId, 'opened_intent', true, 'android_origin_01')?.actionStatus, 'opened_intent');
});

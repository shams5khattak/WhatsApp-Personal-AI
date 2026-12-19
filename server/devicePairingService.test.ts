import assert from 'node:assert/strict';
import test from 'node:test';
import {
  DeviceSecurityError,
  assertDeviceRegistrationCapacity,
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

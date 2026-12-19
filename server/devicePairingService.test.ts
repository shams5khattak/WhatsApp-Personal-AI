import assert from 'node:assert/strict';
import test from 'node:test';
import {
  DeviceSecurityError,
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

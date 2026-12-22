import assert from 'node:assert/strict';
import crypto from 'node:crypto';
import test from 'node:test';
import type { Firestore } from 'firebase-admin/firestore';
import {
  consumePersistedPairingCode,
  consumePairingCodeAndSaveOwnedDevice,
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


function pairingFirestore() {
  const records = new Map<string, Record<string, unknown>>();
  let transactionTail = Promise.resolve();
  const collection = {
    doc: (id: string) => ({ id }),
    where: () => ({
      where: () => ({ _query: true }),
    }),
  };
  const firestore = {
    collection: (name: string) => {
      assert.equal(name, 'devicePairingCodes');
      return collection;
    },
    runTransaction: async <T>(callback: (tx: {
      get: (ref: unknown) => Promise<{ exists: boolean; data: () => unknown; docs: unknown[] }>;
      set: (ref: { id: string }, value: Record<string, unknown>) => void;
      update: (ref: { id: string }, value: Record<string, unknown>) => void;
      delete: (ref: { id: string }) => void;
    }) => Promise<T>): Promise<T> => {
      let release!: () => void;
      const previous = transactionTail;
      transactionTail = new Promise<void>((resolve) => { release = resolve; });
      await previous;
      try {
        const tx = {
          get: async (ref: unknown) => {
            if ((ref as { _query?: boolean })._query) {
              return { exists: true, data: () => undefined, docs: [] };
            }
            const id = (ref as { id: string }).id;
            const value = records.get(id);
            return { exists: Boolean(value), data: () => value, docs: [] };
          },
          set: (ref: { id: string }, value: Record<string, unknown>) => {
            records.set(ref.id, value);
          },
          update: (ref: { id: string }, value: Record<string, unknown>) => {
            const current = records.get(ref.id);
            if (current) records.set(ref.id, { ...current, ...value });
          },
          delete: (ref: { id: string }) => { records.delete(ref.id); },
        };
        return await callback(tx);
      } finally {
        release();
      }
    },
  };
  return firestore as unknown as Firestore;
}

test('persisted pairing code is consumed exactly once across concurrent requests', async () => {
  const firestore = pairingFirestore();
  const uid = 'durable-device-user';
  const generated = createSecurePairingCode(uid);
  await persistPairingCode(uid, generated.pairingCode, firestore);

  const results = await Promise.all([
    consumePersistedPairingCode(uid, generated.pairingCode, firestore),
    consumePersistedPairingCode(uid, generated.pairingCode, firestore),
  ]);
  assert.equal(results.filter((result) => result.ok).length, 1);
  assert.equal(results.filter((result) => result.code === 'PAIRING_CODE_USED').length, 1);
});

test('persisted pairing code cannot be consumed by a different owner', async () => {
  const firestore = pairingFirestore();
  const generated = createSecurePairingCode('pairing-owner-a');
  await persistPairingCode('pairing-owner-a', generated.pairingCode, firestore);

  const result = await consumePersistedPairingCode('pairing-owner-b', generated.pairingCode, firestore);
  assert.deepEqual(result, { ok: false, code: 'INVALID_PAIRING_CODE' });
});

function revokedDeviceFirestore(ownerId: string) {
  const ref = { id: 'android_revoked_01' };
  const firestore = {
    collection: (name: string) => {
      assert.equal(name, 'devices');
      return { doc: () => ref };
    },
    runTransaction: async <T>(callback: (tx: {
      get: (target: unknown) => Promise<{ exists: boolean; data: () => unknown }>;
      set: (target: unknown, value: unknown) => void;
    }) => Promise<T>) => callback({
      get: async () => ({
        exists: true,
        data: () => ({ ownerId, status: 'revoked' }),
      }),
      set: () => {
        throw new Error('A revoked device must never be overwritten.');
      },
    }),
  };
  return firestore as unknown as Firestore;
}

test('device persistence permanently rejects attempts to reactivate a revoked device', async () => {
  const device = {
    id: 'android_revoked_01',
    deviceName: 'Previously Revoked',
    userNickname: null,
    platform: 'android' as const,
    status: 'active' as const,
    appVersion: null,
    androidVersion: null,
    notificationPermissionGranted: true,
    listenerActive: true,
    pairedAt: new Date().toISOString(),
    revokedAt: null,
    lastSeenAt: new Date().toISOString(),
  };
  await assert.rejects(
    saveOwnedDevice('device-owner', device, revokedDeviceFirestore('device-owner')),
    /DEVICE_REVOKED/,
  );
});

test('device persistence rejects a foreign owner before writing device data', async () => {
  const device = {
    id: 'android_revoked_01',
    deviceName: 'Foreign Device',
    userNickname: null,
    platform: 'android' as const,
    status: 'active' as const,
    appVersion: null,
    androidVersion: null,
    notificationPermissionGranted: false,
    listenerActive: false,
    pairedAt: null,
    revokedAt: null,
    lastSeenAt: new Date().toISOString(),
  };
  await assert.rejects(
    saveOwnedDevice('device-owner-a', device, revokedDeviceFirestore('device-owner-b')),
    /DEVICE_OWNER_MISMATCH/,
  );
});

test('persisted pairing consumption requires the exact generated eight-character code length', async () => {
  assert.deepEqual(
    await consumePersistedPairingCode('device-test-user', 'ABCDEF'),
    { ok: false, code: 'INVALID_PAIRING_CODE' },
  );
  assert.deepEqual(
    await consumePersistedPairingCode('device-test-user', 'ABCDEFGHI'),
    { ok: false, code: 'INVALID_PAIRING_CODE' },
  );
});


function atomicDeviceFirestore(seed: Record<string, Record<string, unknown>> = {}) {
  const records = new Map(Object.entries(seed));
  const firestore = {
    collection: (name: string) => ({
      doc: (id: string) => ({ id, path: `${name}/${id}` }),
    }),
    runTransaction: async <T>(callback: (tx: {
      get: (ref: { path: string }) => Promise<{ exists: boolean; data: () => unknown }>;
      set: (ref: { path: string }, value: Record<string, unknown>) => void;
      update: (ref: { path: string }, value: Record<string, unknown>) => void;
      delete: (ref: { path: string }) => void;
    }) => Promise<T>): Promise<T> => callback({
      get: async (ref) => {
        const value = records.get(ref.path);
        return { exists: Boolean(value), data: () => value };
      },
      set: (ref, value) => { records.set(ref.path, value); },
      update: (ref, value) => {
        const current = records.get(ref.path);
        if (current) records.set(ref.path, { ...current, ...value });
      },
      delete: (ref) => { records.delete(ref.path); },
    }),
  };
  return {
    firestore: firestore as unknown as Firestore,
    records,
  };
}

function atomicPairingRecord(uid: string, code: string, expiresAt = Date.now() + 60_000) {
  const normalized = code.replace(/[^A-Za-z0-9]/g, '').toUpperCase();
  const hash = (awaitlessSha256(normalized));
  return {
    [`devicePairingCodes/${hash}`]: {
      ownerId: uid,
      codeHash: hash,
      expiresAt: { toMillis: () => expiresAt },
      used: false,
    },
  };
}

function awaitlessSha256(value: string): string {
  return crypto.createHash('sha256').update(value).digest('hex');
}


test('atomic pairing registration saves the device and consumes the code together', async () => {
  const uid = 'atomic-device-owner';
  const code = 'ABCD-2345';
  const { firestore, records } = atomicDeviceFirestore(atomicPairingRecord(uid, code));
  const device = {
    id: 'android_atomic_01',
    deviceName: 'Atomic Test Device',
    userNickname: null,
    platform: 'android' as const,
    status: 'active' as const,
    appVersion: null,
    androidVersion: null,
    notificationPermissionGranted: true,
    listenerActive: true,
    pairedAt: new Date().toISOString(),
    revokedAt: null,
    lastSeenAt: new Date().toISOString(),
  };

  const result = await consumePairingCodeAndSaveOwnedDevice(uid, device, code, firestore);
  assert.deepEqual(result, { ok: true });
  assert.equal(records.get('devices/android_atomic_01')?.ownerId, uid);
  assert.ok(records.get('devices/android_atomic_01')?.createdAt, 'new device records must include createdAt for Firestore client rules');
  assert.ok(records.get('devices/android_atomic_01')?.updatedAt, 'new device records must include updatedAt');
  assert.equal(records.get(`devicePairingCodes/${awaitlessSha256('ABCD2345')}`)?.used, true);
});

test('atomic pairing registration rejects replay without writing another device', async () => {
  const uid = 'atomic-device-owner';
  const code = 'ABCD-2345';
  const { firestore, records } = atomicDeviceFirestore(atomicPairingRecord(uid, code));
  const device = {
    id: 'android_atomic_02',
    deviceName: 'Replay Test Device',
    userNickname: null,
    platform: 'android' as const,
    status: 'active' as const,
    appVersion: null,
    androidVersion: null,
    notificationPermissionGranted: false,
    listenerActive: false,
    pairedAt: new Date().toISOString(),
    revokedAt: null,
    lastSeenAt: new Date().toISOString(),
  };

  const first = await consumePairingCodeAndSaveOwnedDevice(uid, device, code, firestore);
  const second = await consumePairingCodeAndSaveOwnedDevice(uid, { ...device, id: 'android_atomic_03' }, code, firestore);
  assert.deepEqual(first, { ok: true });
  assert.deepEqual(second, { ok: false, code: 'PAIRING_CODE_USED' });
  assert.equal(records.has('devices/android_atomic_03'), false);
});

test('atomic pairing registration does not save a device when the pairing record is missing', async () => {
  const { firestore, records } = atomicDeviceFirestore();
  const device = {
    id: 'android_atomic_04',
    deviceName: 'Missing Pairing Test',
    userNickname: null,
    platform: 'android' as const,
    status: 'active' as const,
    appVersion: null,
    androidVersion: null,
    notificationPermissionGranted: false,
    listenerActive: false,
    pairedAt: new Date().toISOString(),
    revokedAt: null,
    lastSeenAt: new Date().toISOString(),
  };

  const result = await consumePairingCodeAndSaveOwnedDevice('atomic-device-owner', device, 'ABCD-2345', firestore);
  assert.deepEqual(result, { ok: false, code: 'INVALID_PAIRING_CODE' });
  assert.equal(records.has('devices/android_atomic_04'), false);
});

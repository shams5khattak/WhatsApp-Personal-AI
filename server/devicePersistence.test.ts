import assert from 'node:assert/strict';
import test from 'node:test';
import type { Firestore } from 'firebase-admin/firestore';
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

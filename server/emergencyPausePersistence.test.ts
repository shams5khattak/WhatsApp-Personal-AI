import assert from 'node:assert/strict';
import test from 'node:test';
import type { Firestore } from 'firebase-admin/firestore';
import {
  getOrInitializeEmergencyPause,
  readPersistedEmergencyPause,
  setPersistedEmergencyPause,
} from './emergencyPausePersistence.ts';

function fakeFirestore(initial: Record<string, Record<string, unknown>> = {}) {
  const records = new Map(Object.entries(initial));
  const ref = (id: string) => ({
    id,
    get: async () => {
      const data = records.get(id);
      return {
        id,
        exists: data !== undefined,
        data: () => data,
        get: (field: string) => data?.[field],
      };
    },
  });
  type FakeDocument = ReturnType<typeof ref>;
  const firestore = {
    collection: (_name: string) => ({
      doc: (id: string) => ({
        ...ref(id),
        set: async (value: Record<string, unknown>, options?: { merge?: boolean }) => {
          const previous = records.get(id) ?? {};
          records.set(id, options?.merge ? { ...previous, ...value } : value);
        },
      }),
    }),
    runTransaction: async <T>(callback: (transaction: {
      get: (document: FakeDocument) => Promise<Awaited<ReturnType<FakeDocument['get']>>>;
      set: (document: FakeDocument, value: Record<string, unknown>, options?: { merge?: boolean }) => void;
    }) => Promise<T>) => callback({
      get: (document) => document.get(),
      set: (document, value, options) => {
        const previous = records.get(document.id) ?? {};
        records.set(document.id, options?.merge ? { ...previous, ...value } : value);
      },
    }),
  };
  return { firestore: firestore as unknown as Firestore, records };
}

test('initializes emergency pause from legacy preference only when no server record exists', async () => {
  const fake = fakeFirestore();
  const state = await getOrInitializeEmergencyPause('owner_a', true, fake.firestore);
  assert.equal(state.emergencyPause, true);
  assert.equal(fake.records.get('owner_a')?.ownerId, 'owner_a');
  assert.equal(fake.records.get('owner_a')?.emergencyPause, true);
});

test('stored emergency pause is authoritative over stale client preference sync', async () => {
  const fake = fakeFirestore({
    owner_a: { ownerId: 'owner_a', emergencyPause: true, emergencyPauseUpdatedAt: '2026-12-01T00:00:00.000Z' },
  });
  const state = await getOrInitializeEmergencyPause('owner_a', false, fake.firestore);
  assert.equal(state.emergencyPause, true);
  assert.equal(fake.records.get('owner_a')?.emergencyPause, true);
});

test('explicit resume is persisted and returned only after transaction commit', async () => {
  const fake = fakeFirestore({
    owner_a: { ownerId: 'owner_a', emergencyPause: true },
  });
  const state = await setPersistedEmergencyPause('owner_a', false, fake.firestore);
  assert.equal(state.emergencyPause, false);
  assert.equal(fake.records.get('owner_a')?.emergencyPause, false);
  assert.equal(fake.records.get('owner_a')?.ownerId, 'owner_a');
});

test('rejects settings records owned by another account', async () => {
  const fake = fakeFirestore({
    owner_a: { ownerId: 'owner_b', emergencyPause: false },
  });
  await assert.rejects(
    getOrInitializeEmergencyPause('owner_a', false, fake.firestore),
    /EMERGENCY_PAUSE_OWNER_MISMATCH/,
  );
  await assert.rejects(
    setPersistedEmergencyPause('owner_a', true, fake.firestore),
    /EMERGENCY_PAUSE_OWNER_MISMATCH/,
  );
});

test('read-only emergency pause lookup does not initialize missing settings', async () => {
  const fake = fakeFirestore();
  const state = await readPersistedEmergencyPause('owner_a', fake.firestore);
  assert.equal(state, null);
  assert.equal(fake.records.has('owner_a'), false);
});

test('read-only emergency pause lookup returns the persisted owner state', async () => {
  const fake = fakeFirestore({
    owner_a: { ownerId: 'owner_a', emergencyPause: true, emergencyPauseUpdatedAt: '2026-12-01T00:00:00.000Z' },
  });
  const state = await readPersistedEmergencyPause('owner_a', fake.firestore);
  assert.equal(state?.emergencyPause, true);
  assert.equal(state?.emergencyPauseUpdatedAt, '2026-12-01T00:00:00.000Z');
});

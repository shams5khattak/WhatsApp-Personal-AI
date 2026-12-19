import assert from 'node:assert/strict';
import test from 'node:test';
import type { Firestore } from 'firebase-admin/firestore';
import {
  assertAllowedUserCollection,
  assertValidDocumentId,
  assertValidOwnerId,
  saveOwnedDocument,
  deleteOwnedDocument,
} from './userFirestoreRepository.ts';

test('Firestore repository accepts Firebase UID-safe owner IDs', () => {
  assert.doesNotThrow(() => assertValidOwnerId('firebase_uid-123'));
  assert.throws(() => assertValidOwnerId(''));
  assert.throws(() => assertValidOwnerId('../other-user'));
  assert.throws(() => assertValidOwnerId('user id'));
});

test('Firestore repository allows only known application collections', () => {
  assert.doesNotThrow(() => assertAllowedUserCollection('tasks'));
  assert.doesNotThrow(() => assertAllowedUserCollection('automationExecutions'));
  assert.throws(() => assertAllowedUserCollection('admin'));
  assert.throws(() => assertAllowedUserCollection('users/../secrets'));
});

test('Firestore repository rejects unsafe document IDs', () => {
  assert.doesNotThrow(() => assertValidDocumentId('task_123-abc'));
  assert.throws(() => assertValidDocumentId(''));
  assert.throws(() => assertValidDocumentId('nested/document'));
  assert.throws(() => assertValidDocumentId('..'));
});


function fakeFirestore(initial: Record<string, Record<string, unknown>> = {}) {
  const records = new Map(Object.entries(initial));
  const makeSnapshot = (id: string) => {
    const value = records.get(id);
    return {
      id,
      exists: value !== undefined,
      data: () => value,
      get: (field: string) => value?.[field],
    };
  };
  const firestore = {
    collection: (_collection: string) => ({
      doc: (id: string) => ({
        id,
        get: async () => makeSnapshot(id),
        set: async (value: Record<string, unknown>, options?: { merge?: boolean }) => {
          const previous = records.get(id) ?? {};
          records.set(id, options?.merge ? { ...previous, ...value } : value);
        },
      }),
    }),
    runTransaction: async <T>(callback: (transaction: {
      get: (ref: { id: string; get: () => Promise<ReturnType<typeof makeSnapshot>> }) => Promise<ReturnType<typeof makeSnapshot>>;
      delete: (ref: { id: string; get: () => Promise<ReturnType<typeof makeSnapshot>> }) => void;
      set: (ref: { id: string; get: () => Promise<ReturnType<typeof makeSnapshot>> }, value: Record<string, unknown>, options?: { merge?: boolean }) => void;
    }) => Promise<T>) => callback({
      get: (ref) => ref.get(),
      delete: (ref) => { records.delete(ref.id); },
      set: (ref, value, options) => {
        const previous = records.get(ref.id) ?? {};
        records.set(ref.id, options?.merge ? { ...previous, ...value } : value);
      },
    }),
  };
  return { firestore: firestore as unknown as Firestore, records };
}

test('Firestore repository stamps ownerId and saves planner records through the injected database', async () => {
  const fake = fakeFirestore();
  await saveOwnedDocument('owner_a', 'tasks', 'task_123', {
    id: 'task_123',
    title: 'Persist this task',
  }, fake.firestore);
  assert.deepEqual(fake.records.get('task_123'), {
    id: 'task_123',
    title: 'Persist this task',
    ownerId: 'owner_a',
  });
  await assert.rejects(
    saveOwnedDocument('owner_a', 'tasks', 'task_456', {
      id: 'task_456',
      ownerId: 'owner_b',
    }, fake.firestore),
    /OWNER_MISMATCH/,
  );
});

test('Firestore repository refuses to overwrite an existing foreign-owned document', async () => {
  const fake = fakeFirestore({ task_foreign: { id: 'task_foreign', ownerId: 'owner_b', title: 'Protected' } });
  await assert.rejects(
    saveOwnedDocument('owner_a', 'tasks', 'task_foreign', {
      id: 'task_foreign',
      title: 'Attempted overwrite',
    }, fake.firestore),
    /OWNER_MISMATCH/,
  );
  assert.equal(fake.records.get('task_foreign')?.title, 'Protected');
  assert.equal(fake.records.get('task_foreign')?.ownerId, 'owner_b');
});

test('Firestore repository deletes only records owned by the verified user', async () => {
  const fake = fakeFirestore({
    task_owned: { id: 'task_owned', ownerId: 'owner_a' },
    task_foreign: { id: 'task_foreign', ownerId: 'owner_b' },
  });
  assert.equal(await deleteOwnedDocument('owner_a', 'tasks', 'task_owned', fake.firestore), true);
  assert.equal(await deleteOwnedDocument('owner_a', 'tasks', 'task_foreign', fake.firestore), false);
  assert.equal(fake.records.has('task_foreign'), true);
});

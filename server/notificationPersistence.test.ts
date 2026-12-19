import assert from 'node:assert/strict';
import test from 'node:test';
import type { Firestore } from 'firebase-admin/firestore';
import {
  listPersistedNotificationEvents,
  persistNotificationEvent,
  updatePersistedNotificationAction,
} from './notificationPersistence.ts';
import type { WhatsAppNotificationEvent } from '../src/types/system.ts';

function notificationFirestore() {
  const records = new Map<string, Map<string, Record<string, unknown>>>();
  let transactionTail = Promise.resolve();
  const firestore = {
    collection: (name: string) => ({
      doc: (id: string) => ({ id, collection: name }),
      where: (field: string, operator: string, value: unknown) => ({
        limit: (max: number) => ({
          get: async () => ({
            docs: [...(records.get(name) ?? new Map()).entries()]
              .filter(([, data]) => operator === '==' && data[field] === value)
              .slice(0, max)
              .map(([id, data]) => ({ id, data: () => data })),
          }),
        }),
      }),
    }),
    runTransaction: async <T>(callback: (tx: {
      get: (ref: { id: string; collection: string }) => Promise<{ exists: boolean; data: () => unknown; get: (key: string) => unknown }>;
      set: (ref: { id: string; collection: string }, value: Record<string, unknown>, options?: { merge?: boolean }) => void;
    }) => Promise<T>): Promise<T> => {
      let release!: () => void;
      const previous = transactionTail;
      transactionTail = new Promise<void>((resolve) => { release = resolve; });
      await previous;
      try {
        const writes: Array<{ ref: { id: string; collection: string }; value: Record<string, unknown>; merge: boolean }> = [];
        const result = await callback({
          get: async (ref) => {
            const value = records.get(ref.collection)?.get(ref.id);
            return { exists: Boolean(value), data: () => value, get: (key) => value?.[key] };
          },
          set: (ref, value, options) => writes.push({ ref, value, merge: Boolean(options?.merge) }),
        });
        for (const write of writes) {
          const collection = records.get(write.ref.collection) ?? new Map<string, Record<string, unknown>>();
          const previousValue = collection.get(write.ref.id) ?? {};
          collection.set(write.ref.id, write.merge ? { ...previousValue, ...write.value } : write.value);
          records.set(write.ref.collection, collection);
        }
        return result;
      } finally {
        release();
      }
    },
  };
  return firestore as unknown as Firestore;
}

function makeEvent(overrides: Partial<WhatsAppNotificationEvent> = {}): WhatsAppNotificationEvent {
  return {
    id: 'wn_event_001',
    ownerId: 'notification-test-user',
    deviceId: 'android_device_01',
    packageName: 'com.whatsapp',
    senderName: 'Test Sender',
    messageText: 'Hello',
    conversationTitle: null,
    isGroup: false,
    eventType: 'message',
    remoteInputAvailable: true,
    actionStatus: 'captured',
    dedupKey: 'dedupe-key-0001',
    receivedAt: new Date().toISOString(),
    ...overrides,
  } as WhatsAppNotificationEvent;
}

test('notification persistence is owner-bound and idempotent under concurrent duplicate ingestion', async () => {
  const db = notificationFirestore();
  const event = makeEvent();
  const results = await Promise.all([
    persistNotificationEvent('notification-test-user', event, db),
    persistNotificationEvent('notification-test-user', event, db),
  ]);
  assert.equal(results.filter(Boolean).length, 1);
  const events = await listPersistedNotificationEvents('notification-test-user', 50, db);
  assert.equal(events.length, 1);
  await assert.rejects(
    persistNotificationEvent('another-user', event, db),
    /NOTIFICATION_OWNER_MISMATCH/,
  );
});

test('notification action updates require the owning user and preserve prior event fields', async () => {
  const db = notificationFirestore();
  const event = makeEvent();
  assert.equal(await persistNotificationEvent('notification-test-user', event, db), true);
  assert.equal(
    await updatePersistedNotificationAction('another-user', event.id, 'replied_remote_input', true, db),
    null,
  );
  const updated = await updatePersistedNotificationAction(
    'notification-test-user',
    event.id,
    'replied_remote_input',
    true,
    db,
  );
  assert.equal(updated?.actionStatus, 'replied_remote_input');
  assert.equal(updated?.messageText, event.messageText);
});

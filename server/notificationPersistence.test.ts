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
          _query: true,
          collection: name,
          field,
          operator,
          value,
          max,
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
      get: (ref: any) => Promise<any>;
      set: (ref: { id: string; collection: string }, value: Record<string, unknown>, options?: { merge?: boolean }) => void;
      delete: (ref: { id: string; collection: string }) => void;
    }) => Promise<T>): Promise<T> => {
      let release!: () => void;
      const previous = transactionTail;
      transactionTail = new Promise<void>((resolve) => { release = resolve; });
      await previous;
      try {
        const writes: Array<{ ref: { id: string; collection: string }; value: Record<string, unknown>; merge: boolean }> = [];
        const result = await callback({
          get: async (ref) => {
            if (ref._query) {
              return {
                docs: [...(records.get(ref.collection) ?? new Map()).entries()]
                  .filter(([, data]) => ref.operator === '==' && data[ref.field] === ref.value)
                  .slice(0, ref.max)
                  .map(([id, data]) => ({ id, data: () => data })),
              };
            }
            const value = records.get(ref.collection)?.get(ref.id);
            return { exists: Boolean(value), data: () => value, get: (key: string) => value?.[key] };
          },
          set: (ref, value, options) => writes.push({ ref, value, merge: Boolean(options?.merge) }),
          delete: (ref) => writes.push({ ref, value: { __delete: true }, merge: false }),
        });
        for (const write of writes) {
          const collection = records.get(write.ref.collection) ?? new Map<string, Record<string, unknown>>();
          const previousValue = collection.get(write.ref.id) ?? {};
          if (write.value.__delete === true) collection.delete(write.ref.id);
          else collection.set(write.ref.id, write.merge ? { ...previousValue, ...write.value } : write.value);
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

test('notification persistence prunes old events and dedupe records beyond the 200-event cap', async () => {
  const db = notificationFirestore();
  for (let index = 0; index < 201; index += 1) {
    const event = makeEvent({
      id: `wn_event_${String(index).padStart(3, '0')}`,
      dedupKey: `dedupe-key-${String(index).padStart(4, '0')}`,
      receivedAt: new Date(Date.UTC(2026, 0, 1, 0, index)).toISOString(),
    });
    assert.equal(await persistNotificationEvent('notification-test-user', event, db), true);
  }
  const events = await listPersistedNotificationEvents('notification-test-user', 100, db);
  assert.equal(events.length, 100);
  assert.equal(events[0]?.id, 'wn_event_200');
  assert.equal(events.some((event) => event.id === 'wn_event_000'), false);
});


test('persisted notification action results reject a different paired device', async () => {
  const db = notificationFirestore();
  const event = makeEvent({ deviceId: 'android_origin_01' });
  assert.equal(await persistNotificationEvent('notification-test-user', event, db), true);
  assert.equal(
    await updatePersistedNotificationAction(
      'notification-test-user', event.id, 'opened_intent', true, db, 'android_other_02',
    ),
    null,
  );
  const unchanged = await listPersistedNotificationEvents('notification-test-user', 50, db);
  assert.equal(unchanged[0]?.actionStatus, 'captured');
  const updated = await updatePersistedNotificationAction(
    'notification-test-user', event.id, 'opened_intent', true, db, 'android_origin_01',
  );
  assert.equal(updated?.actionStatus, 'opened_intent');
});

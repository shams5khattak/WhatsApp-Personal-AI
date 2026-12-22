import { createHash } from 'node:crypto';
import type { DocumentData, Firestore } from 'firebase-admin/firestore';
import { getAdminFirestore } from './firestoreAdmin.ts';
import { assertValidDocumentId, assertValidOwnerId } from './userFirestoreRepository.ts';
import type { WhatsAppNotificationEvent } from '../src/types/system.ts';

const EVENT_COLLECTION = 'notificationEvents';
const DEDUPE_COLLECTION = 'notificationDedupKeys';
const MAX_PERSISTED_NOTIFICATIONS = 200;

function dedupeDocumentId(uid: string, dedupKey: string): string {
  return createHash('sha256').update(uid).update(':').update(dedupKey).digest('hex');
}

export async function persistNotificationEvent(
  uid: string,
  event: WhatsAppNotificationEvent,
  firestore: Firestore = getAdminFirestore(),
): Promise<boolean> {
  assertValidOwnerId(uid);
  if (event.ownerId !== uid) throw new Error('NOTIFICATION_OWNER_MISMATCH');
  assertValidDocumentId(event.id);
  if (!event.dedupKey || event.dedupKey.length > 128) throw new Error('INVALID_NOTIFICATION_DEDUPE_KEY');

  const eventRef = firestore.collection(EVENT_COLLECTION).doc(event.id);
  const dedupeRef = firestore.collection(DEDUPE_COLLECTION).doc(dedupeDocumentId(uid, event.dedupKey));
  return firestore.runTransaction(async (transaction) => {
    const existingEventsQuery = firestore.collection(EVENT_COLLECTION)
      .where('ownerId', '==', uid)
      .limit(MAX_PERSISTED_NOTIFICATIONS + 1);
    const [dedupeSnapshot, eventSnapshot, existingEvents] = await Promise.all([
      transaction.get(dedupeRef),
      transaction.get(eventRef),
      transaction.get(existingEventsQuery),
    ]);
    if (dedupeSnapshot.exists) return false;
    if (eventSnapshot.exists && eventSnapshot.get('ownerId') !== uid) {
      throw new Error('NOTIFICATION_OWNER_MISMATCH');
    }

    // Keep the durable queue and its dedupe markers bounded to the newest 200 events.
    const ordered = existingEvents.docs
      .map((doc) => ({ id: doc.id, data: doc.data() as WhatsAppNotificationEvent }))
      .sort((a, b) => Date.parse(a.data.receivedAt) - Date.parse(b.data.receivedAt));
    if (ordered.length >= MAX_PERSISTED_NOTIFICATIONS) {
      const oldest = ordered[0];
      if (oldest && oldest.id !== event.id) {
        transaction.delete(firestore.collection(EVENT_COLLECTION).doc(oldest.id));
        if (oldest.data.dedupKey) {
          transaction.delete(firestore.collection(DEDUPE_COLLECTION).doc(dedupeDocumentId(uid, oldest.data.dedupKey)));
        }
      }
    }

    transaction.set(eventRef, { ...event, ownerId: uid } as unknown as DocumentData);
    transaction.set(dedupeRef, {
      ownerId: uid,
      notificationId: event.id,
      dedupKey: event.dedupKey,
      receivedAt: event.receivedAt,
    });
    return true;
  });
}

export async function listPersistedNotificationEvents(
  uid: string,
  limit = 50,
  firestore: Firestore = getAdminFirestore(),
): Promise<WhatsAppNotificationEvent[]> {
  assertValidOwnerId(uid);
  const boundedLimit = Math.max(1, Math.min(100, Math.floor(limit) || 50));
  const snapshot = await firestore.collection(EVENT_COLLECTION)
    .where('ownerId', '==', uid)
    .limit(MAX_PERSISTED_NOTIFICATIONS)
    .get();
  return snapshot.docs
    .map((doc) => doc.data() as WhatsAppNotificationEvent)
    .sort((a, b) => Date.parse(b.receivedAt) - Date.parse(a.receivedAt))
    .slice(0, boundedLimit);
}

export async function updatePersistedNotificationAction(
  uid: string,
  notificationId: string,
  actionStatus: WhatsAppNotificationEvent['actionStatus'],
  remoteInputAvailable?: boolean,
  firestore: Firestore = getAdminFirestore(),
  expectedDeviceId?: string,
): Promise<WhatsAppNotificationEvent | null> {
  assertValidOwnerId(uid);
  assertValidDocumentId(notificationId);
  const ref = firestore.collection(EVENT_COLLECTION).doc(notificationId);
  return firestore.runTransaction(async (transaction) => {
    const snapshot = await transaction.get(ref);
    if (!snapshot.exists || snapshot.get('ownerId') !== uid) return null;
    const current = snapshot.data() as WhatsAppNotificationEvent;
    if (expectedDeviceId && current.deviceId !== expectedDeviceId) return null;
    const updated: WhatsAppNotificationEvent = {
      ...current,
      actionStatus,
      ...(typeof remoteInputAvailable === 'boolean' ? { remoteInputAvailable } : {}),
    };
    transaction.set(ref, updated as unknown as DocumentData, { merge: true });
    return updated;
  });
}

export async function clearPersistedNotificationEvents(
  uid: string,
  firestore: Firestore = getAdminFirestore(),
): Promise<number> {
  assertValidOwnerId(uid);
  const db = firestore;
  const [events, dedupe] = await Promise.all([
    db.collection(EVENT_COLLECTION).where('ownerId', '==', uid).limit(500).get(),
    db.collection(DEDUPE_COLLECTION).where('ownerId', '==', uid).limit(500).get(),
  ]);
  const batch = db.batch();
  events.docs.forEach((doc) => batch.delete(doc.ref));
  dedupe.docs.forEach((doc) => batch.delete(doc.ref));
  if (events.size + dedupe.size > 0) await batch.commit();
  return events.size;
}

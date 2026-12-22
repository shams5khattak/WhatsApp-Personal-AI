import type { DocumentData, Firestore } from 'firebase-admin/firestore';
import { getAdminFirestore } from './firestoreAdmin.ts';

export const USER_DATA_COLLECTIONS = [
  'users',
  'userSettings',
  'voiceSettings',
  'devices',
  'notificationEvents',
  'conversationEvents',
  'activityLogs',
  'messageEvents',
  'contacts',
  'contactMemories',
  'communicationEvents',
  'callEvents',
  'smartReplyDrafts',
  'communicationSuggestions',
  'contactMappings',
  'communicationSummaries',
  'tasks',
  'reminders',
  'automationRules',
  'automationExecutions',
] as const;

export type UserDataCollection = (typeof USER_DATA_COLLECTIONS)[number];

const allowedCollections = new Set<string>(USER_DATA_COLLECTIONS);

export function assertValidOwnerId(uid: string): void {
  if (typeof uid !== 'string' || uid.length < 1 || uid.length > 128 || !/^[A-Za-z0-9_-]+$/.test(uid)) {
    throw new Error('INVALID_OWNER_ID: A verified Firebase UID is required.');
  }
}

export function assertAllowedUserCollection(collection: string): asserts collection is UserDataCollection {
  if (!allowedCollections.has(collection)) {
    throw new Error('UNSUPPORTED_USER_COLLECTION: Collection is not allowlisted.');
  }
}

export function assertValidDocumentId(id: string): void {
  if (typeof id !== 'string' || id.length < 1 || id.length > 128 || !/^[A-Za-z0-9_-]+$/.test(id)) {
    throw new Error('INVALID_DOCUMENT_ID: Document ID format is invalid.');
  }
}

/** Lists only documents owned by the verified UID. */
export async function listOwnedDocuments<T extends DocumentData>(
  uid: string,
  collection: UserDataCollection,
  maxResults = 250,
  firestore: Firestore = getAdminFirestore(),
): Promise<Array<T & { id: string }>> {
  assertValidOwnerId(uid);
  assertAllowedUserCollection(collection);
  const limit = Math.max(1, Math.min(500, Math.floor(maxResults) || 250));
  const snapshot = await firestore
    .collection(collection)
    .where('ownerId', '==', uid)
    .limit(limit)
    .get();
  return snapshot.docs.map((doc) => ({ ...(doc.data() as T), id: doc.id }));
}

/** Reads a document only when its stored ownerId matches the verified UID. */
export async function getOwnedDocument<T extends DocumentData>(
  uid: string,
  collection: UserDataCollection,
  id: string,
  firestore: Firestore = getAdminFirestore(),
): Promise<(T & { id: string }) | null> {
  assertValidOwnerId(uid);
  assertAllowedUserCollection(collection);
  assertValidDocumentId(id);
  const snapshot = await firestore.collection(collection).doc(id).get();
  if (!snapshot.exists || snapshot.get('ownerId') !== uid) return null;
  return { ...(snapshot.data() as T), id: snapshot.id };
}

/** Writes are always stamped with the verified UID; client-supplied ownerId cannot override it. */
export async function saveOwnedDocument(
  uid: string,
  collection: UserDataCollection,
  id: string,
  data: DocumentData,
  firestore: Firestore = getAdminFirestore(),
): Promise<void> {
  assertValidOwnerId(uid);
  assertAllowedUserCollection(collection);
  assertValidDocumentId(id);
  if (!data || typeof data !== 'object' || Array.isArray(data)) {
    throw new Error('INVALID_DOCUMENT_DATA: A document object is required.');
  }
  if (data.ownerId !== undefined && data.ownerId !== uid) {
    throw new Error('OWNER_MISMATCH: Cannot write a document for another user.');
  }
  const db = firestore;
  const docRef = db.collection(collection).doc(id);
  await db.runTransaction(async (transaction) => {
    const snapshot = await transaction.get(docRef);
    if (snapshot.exists && snapshot.get('ownerId') !== uid) {
      throw new Error('OWNER_MISMATCH: Cannot overwrite a document owned by another user.');
    }
    transaction.set(docRef, { ...data, ownerId: uid }, { merge: true });
  });
}

/** Deletes only after a transactional owner check; a foreign document is never removed. */
export async function deleteOwnedDocument(
  uid: string,
  collection: UserDataCollection,
  id: string,
  firestore: Firestore = getAdminFirestore(),
): Promise<boolean> {
  assertValidOwnerId(uid);
  assertAllowedUserCollection(collection);
  assertValidDocumentId(id);
  const db = firestore;
  const ref = db.collection(collection).doc(id);
  return db.runTransaction(async (transaction) => {
    const snapshot = await transaction.get(ref);
    if (!snapshot.exists || snapshot.get('ownerId') !== uid) return false;
    transaction.delete(ref);
    return true;
  });
}

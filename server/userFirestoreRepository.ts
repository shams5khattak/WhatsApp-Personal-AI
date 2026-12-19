import type { DocumentData } from 'firebase-admin/firestore';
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

function assertOwner(uid: string): void {
  if (typeof uid !== 'string' || uid.length < 1 || uid.length > 128 || !/^[A-Za-z0-9_-]+$/.test(uid)) {
    throw new Error('INVALID_OWNER_ID: A verified Firebase UID is required.');
  }
}

function assertCollection(collection: string): asserts collection is UserDataCollection {
  if (!allowedCollections.has(collection)) {
    throw new Error('UNSUPPORTED_USER_COLLECTION: Collection is not allowlisted.');
  }
}

function assertDocumentId(id: string): void {
  if (typeof id !== 'string' || id.length < 1 || id.length > 128 || !/^[A-Za-z0-9_-]+$/.test(id)) {
    throw new Error('INVALID_DOCUMENT_ID: Document ID format is invalid.');
  }
}

/** Lists only documents owned by the verified UID. */
export async function listOwnedDocuments<T extends DocumentData>(
  uid: string,
  collection: UserDataCollection,
  maxResults = 250,
): Promise<Array<T & { id: string }>> {
  assertOwner(uid);
  assertCollection(collection);
  const limit = Math.max(1, Math.min(500, Math.floor(maxResults) || 250));
  const snapshot = await getAdminFirestore()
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
): Promise<(T & { id: string }) | null> {
  assertOwner(uid);
  assertCollection(collection);
  assertDocumentId(id);
  const snapshot = await getAdminFirestore().collection(collection).doc(id).get();
  if (!snapshot.exists || snapshot.get('ownerId') !== uid) return null;
  return { ...(snapshot.data() as T), id: snapshot.id };
}

/** Writes are always stamped with the verified UID; client-supplied ownerId cannot override it. */
export async function saveOwnedDocument(
  uid: string,
  collection: UserDataCollection,
  id: string,
  data: DocumentData,
): Promise<void> {
  assertOwner(uid);
  assertCollection(collection);
  assertDocumentId(id);
  if (!data || typeof data !== 'object' || Array.isArray(data)) {
    throw new Error('INVALID_DOCUMENT_DATA: A document object is required.');
  }
  if (data.ownerId !== undefined && data.ownerId !== uid) {
    throw new Error('OWNER_MISMATCH: Cannot write a document for another user.');
  }
  await getAdminFirestore()
    .collection(collection)
    .doc(id)
    .set({ ...data, ownerId: uid }, { merge: true });
}

/** Deletes only after a transactional owner check; a foreign document is never removed. */
export async function deleteOwnedDocument(
  uid: string,
  collection: UserDataCollection,
  id: string,
): Promise<boolean> {
  assertOwner(uid);
  assertCollection(collection);
  assertDocumentId(id);
  const db = getAdminFirestore();
  const ref = db.collection(collection).doc(id);
  return db.runTransaction(async (transaction) => {
    const snapshot = await transaction.get(ref);
    if (!snapshot.exists || snapshot.get('ownerId') !== uid) return false;
    transaction.delete(ref);
    return true;
  });
}

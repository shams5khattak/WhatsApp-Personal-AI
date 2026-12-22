import { getFirestore, type Firestore } from 'firebase-admin/firestore';
import { getAdminApp, readFirebaseProjectMeta } from './firebaseAdmin.ts';

/**
 * Returns the configured Firebase Admin Firestore database.
 *
 * Credentials are intentionally supplied by the hosting environment:
 * - Cloud Run / Google Cloud: Application Default Credentials (service identity).
 * - Other hosts: FIREBASE_SERVICE_ACCOUNT_JSON containing the service-account JSON.
 *
 * Never place service-account credentials in source control or the public app config.
 */
let cachedFirestore: Firestore | null = null;

export function getAdminFirestore(): Firestore {
  if (cachedFirestore) return cachedFirestore;

  const meta = readFirebaseProjectMeta();
  if (!meta.configured || !meta.projectId || !meta.firestoreDatabaseId) {
    throw new Error('FIRESTORE_NOT_CONFIGURED: Firebase project or database ID is missing.');
  }

  const app = getAdminApp();
  if (!app) {
    throw new Error('FIREBASE_ADMIN_NOT_CONFIGURED: Firebase Admin app is unavailable.');
  }

  // getFirestore(app, databaseId) is required because this project uses a named database.
  cachedFirestore = getFirestore(app, meta.firestoreDatabaseId);
  return cachedFirestore;
}

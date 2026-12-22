import { Timestamp, type Firestore } from 'firebase-admin/firestore';
import { getAdminFirestore } from './firestoreAdmin.ts';
import { assertValidOwnerId } from './userFirestoreRepository.ts';

const SETTINGS_COLLECTION = 'userSecuritySettings';

export interface EmergencyPauseState {
  emergencyPause: boolean;
  emergencyPauseUpdatedAt: string | null;
}

function settingsRef(uid: string, firestore: Firestore) {
  assertValidOwnerId(uid);
  return firestore.collection(SETTINGS_COLLECTION).doc(uid);
}

/**
 * Reads the authoritative server-side pause state. A legacy client value is adopted only
 * when no settings document exists yet; it can never overwrite an existing server value.
 */
export async function getOrInitializeEmergencyPause(
  uid: string,
  legacyFallback?: boolean,
  firestore: Firestore = getAdminFirestore(),
): Promise<EmergencyPauseState> {
  const ref = settingsRef(uid, firestore);
  return firestore.runTransaction(async (transaction) => {
    const snapshot = await transaction.get(ref);
    if (snapshot.exists) {
      const data = snapshot.data() ?? {};
      if (data.ownerId !== uid) throw new Error('EMERGENCY_PAUSE_OWNER_MISMATCH');
      return {
        emergencyPause: data.emergencyPause === true,
        emergencyPauseUpdatedAt:
          typeof data.emergencyPauseUpdatedAt === 'string' ? data.emergencyPauseUpdatedAt : null,
      };
    }

    const now = new Date().toISOString();
    const state = {
      ownerId: uid,
      emergencyPause: legacyFallback === true,
      emergencyPauseUpdatedAt: legacyFallback === true ? now : null,
      updatedAt: Timestamp.fromDate(new Date(now)),
    };
    transaction.set(ref, state);
    return {
      emergencyPause: state.emergencyPause,
      emergencyPauseUpdatedAt: state.emergencyPauseUpdatedAt,
    };
  });
}

/** Reads an existing authoritative setting without creating or changing it. */
export async function readPersistedEmergencyPause(
  uid: string,
  firestore: Firestore = getAdminFirestore(),
): Promise<EmergencyPauseState | null> {
  const snapshot = await settingsRef(uid, firestore).get();
  if (!snapshot.exists) return null;
  const data = snapshot.data() ?? {};
  if (data.ownerId !== uid) throw new Error('EMERGENCY_PAUSE_OWNER_MISMATCH');
  return {
    emergencyPause: data.emergencyPause === true,
    emergencyPauseUpdatedAt:
      typeof data.emergencyPauseUpdatedAt === 'string' ? data.emergencyPauseUpdatedAt : null,
  };
}

/** Persists an explicit pause/resume decision before the request reports success. */
export async function setPersistedEmergencyPause(
  uid: string,
  paused: boolean,
  firestore: Firestore = getAdminFirestore(),
): Promise<EmergencyPauseState> {
  const ref = settingsRef(uid, firestore);
  return firestore.runTransaction(async (transaction) => {
    const snapshot = await transaction.get(ref);
    if (snapshot.exists && snapshot.get('ownerId') !== uid) {
      throw new Error('EMERGENCY_PAUSE_OWNER_MISMATCH');
    }
    const now = new Date().toISOString();
    transaction.set(ref, {
      ownerId: uid,
      emergencyPause: paused,
      emergencyPauseUpdatedAt: now,
      updatedAt: Timestamp.fromDate(new Date(now)),
    }, { merge: true });
    return { emergencyPause: paused, emergencyPauseUpdatedAt: now };
  });
}

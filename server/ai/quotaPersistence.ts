import { FieldValue, type Firestore } from 'firebase-admin/firestore';
import { getAdminFirestore } from '../firestoreAdmin.ts';
import type { UserAiState } from './quotaService.ts';

const COLLECTION = 'aiQuotaStates';
const SCHEMA_VERSION = 1;

interface PersistedQuotaEnvelope {
  ownerId: string;
  schemaVersion: number;
  state: UserAiState;
  updatedAt?: unknown;
}

function assertUid(uid: string): void {
  if (typeof uid !== 'string' || uid.length < 1 || uid.length > 128 || uid.includes('/')) {
    throw new Error('INVALID_QUOTA_OWNER: A valid authenticated user ID is required.');
  }
}

function cloneState(state: UserAiState): UserAiState {
  return structuredClone(state);
}

const PROVIDER_IDS = ['gemini', 'groq', 'sambanova', 'cloudflare', 'openrouter'] as const;

function isRecord(value: unknown): value is Record<string, unknown> {
  return Boolean(value) && typeof value === 'object' && !Array.isArray(value);
}

function isUserAiState(value: unknown): value is UserAiState {
  if (!isRecord(value)) return false;
  if (
    !isRecord(value.preferences) ||
    !isRecord(value.usage) ||
    !isRecord(value.perProvider) ||
    !isRecord(value.providerMeta) ||
    !Array.isArray(value.diagnosticLogs) ||
    typeof value.utcDayKey !== 'string'
  ) return false;

  const perProvider = value.perProvider as Record<string, unknown>;
  const providerMeta = value.providerMeta as Record<string, unknown>;
  return PROVIDER_IDS.every((provider) =>
    isRecord(perProvider[provider]) &&
    isRecord(providerMeta[provider]) &&
    Array.isArray((providerMeta[provider] as Record<string, unknown>).recentErrors)
  );
}

function readEnvelope(value: unknown, uid: string): UserAiState | null {
  if (!isRecord(value)) return null;
  const envelope = value as Partial<PersistedQuotaEnvelope>;
  if (envelope.ownerId !== uid) {
    throw new Error('QUOTA_OWNER_MISMATCH: Persisted AI quota state belongs to another user.');
  }
  if (envelope.schemaVersion !== SCHEMA_VERSION) {
    throw new Error('QUOTA_SCHEMA_UNSUPPORTED: Persisted AI quota state requires migration.');
  }
  if (!isUserAiState(envelope.state)) {
    throw new Error('QUOTA_STATE_INVALID: Persisted AI quota state is malformed.');
  }
  return cloneState(envelope.state);
}

/**
 * Loads a user's durable quota snapshot. The document is keyed by the verified
 * Firebase UID and independently records ownerId to prevent cross-user reads.
 */
export async function loadUserAiQuotaState(
  uid: string,
  createFallback: () => UserAiState,
  firestore: Firestore = getAdminFirestore(),
): Promise<UserAiState> {
  assertUid(uid);
  const ref = firestore.collection(COLLECTION).doc(uid);
  const snapshot = await ref.get();
  if (!snapshot.exists) return createFallback();
  return readEnvelope(snapshot.data(), uid) ?? createFallback();
}

/**
 * Applies a pure state transformation inside a Firestore transaction. Firestore
 * may retry transaction callbacks, so updater must not perform external side
 * effects. All writes are owner-bound and use the verified UID as authority.
 */
export async function updateUserAiQuotaState<T>(
  uid: string,
  createFallback: () => UserAiState,
  updater: (current: UserAiState) => { state: UserAiState; result: T },
  firestore: Firestore = getAdminFirestore(),
): Promise<T> {
  assertUid(uid);
  const ref = firestore.collection(COLLECTION).doc(uid);
  return firestore.runTransaction(async (transaction) => {
    const snapshot = await transaction.get(ref);
    const current = snapshot.exists
      ? readEnvelope(snapshot.data(), uid) ?? createFallback()
      : createFallback();
    const updated = updater(cloneState(current));
    if (!updated || !updated.state || typeof updated.state !== 'object') {
      throw new Error('QUOTA_UPDATE_INVALID: Quota updater must return a valid state.');
    }
    const envelope: PersistedQuotaEnvelope = {
      ownerId: uid,
      schemaVersion: SCHEMA_VERSION,
      state: cloneState(updated.state),
      updatedAt: FieldValue.serverTimestamp(),
    };
    transaction.set(ref, envelope);
    return updated.result;
  });
}

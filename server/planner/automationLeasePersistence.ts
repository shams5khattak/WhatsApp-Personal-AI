import { createHash, randomUUID } from 'node:crypto';
import { Timestamp, type Firestore } from 'firebase-admin/firestore';
import { getAdminFirestore } from '../firestoreAdmin.ts';
import { assertValidOwnerId } from '../userFirestoreRepository.ts';

const COLLECTION = 'automationExecutionLeases';
const MAX_LEASE_MS = 15 * 60_000;
const MAX_ATTEMPTS = 10;
const MAX_RETRY_DELAY_MS = 30 * 24 * 60 * 60_000;

export type AutomationLeaseState = 'claimed' | 'retryable' | 'completed' | 'failed';
export interface AutomationLeaseClaim {
  claimed: boolean;
  reason: 'claimed' | 'already_claimed' | 'not_due' | 'terminal' | 'attempts_exhausted';
  leaseId: string;
  workerToken: string | null;
  attemptNumber: number;
  leaseExpiresAt: string | null;
}
export interface AutomationLeaseSettlement {
  state: 'retryable' | 'completed' | 'failed';
  errorMessage?: string | null;
  nextAttemptAtMs?: number | null;
}

function validateKey(value: string, label: string): void {
  if (typeof value !== 'string' || value.trim().length < 1 || value.length > 512) {
    throw new Error('INVALID_AUTOMATION_LEASE_' + label.toUpperCase());
  }
}

function leaseDocumentId(uid: string, ruleId: string, occurrenceKey: string): string {
  assertValidOwnerId(uid);
  validateKey(ruleId, 'rule_id');
  validateKey(occurrenceKey, 'occurrence_key');
  return createHash('sha256').update(uid + '\u0000' + ruleId + '\u0000' + occurrenceKey).digest('hex');
}

export async function claimAutomationOccurrence(params: {
  uid: string; ruleId: string; occurrenceKey: string; workerId: string;
  nowMs?: number; leaseMs?: number; maxAttempts?: number; firestore?: Firestore;
}): Promise<AutomationLeaseClaim> {
  const { uid, ruleId, occurrenceKey, workerId, nowMs = Date.now(),
    leaseMs = 60_000, maxAttempts = 5, firestore = getAdminFirestore() } = params;
  validateKey(workerId, 'worker_id');
  const leaseId = leaseDocumentId(uid, ruleId, occurrenceKey);
  const ref = firestore.collection(COLLECTION).doc(leaseId);
  const safeLeaseMs = Number.isFinite(leaseMs) ? Math.floor(leaseMs) : 60_000;
  const safeMaxAttempts = Number.isFinite(maxAttempts) ? Math.floor(maxAttempts) : 5;
  const boundedLeaseMs = Math.max(5_000, Math.min(MAX_LEASE_MS, safeLeaseMs));
  const boundedMaxAttempts = Math.max(1, Math.min(MAX_ATTEMPTS, safeMaxAttempts));
  if (!Number.isFinite(nowMs)) throw new Error('INVALID_AUTOMATION_LEASE_NOW');

  return firestore.runTransaction(async (transaction) => {
    const snapshot = await transaction.get(ref);
    const data = snapshot.exists ? snapshot.data() ?? {} : {};
    if (snapshot.exists && data.ownerId !== uid) throw new Error('AUTOMATION_LEASE_OWNER_MISMATCH');
    const state = data.state as AutomationLeaseState | undefined;
    const attempts = Number.isInteger(data.attempts) ? Number(data.attempts) : 0;
    const persistedMaxAttempts = Number.isInteger(data.maxAttempts)
      ? Math.max(1, Math.min(MAX_ATTEMPTS, Number(data.maxAttempts)))
      : boundedMaxAttempts;
    const effectiveMaxAttempts = Math.min(boundedMaxAttempts, persistedMaxAttempts);
    const expiry = data.leaseExpiresAt?.toMillis?.() ?? 0;
    const retryAt = data.nextAttemptAt?.toMillis?.() ?? 0;
    const result = (reason: AutomationLeaseClaim['reason'], claimed = false,
      token: string | null = null, count = attempts, expires: number | null = null): AutomationLeaseClaim => ({
        claimed, reason, leaseId, workerToken: token, attemptNumber: count,
        leaseExpiresAt: expires === null ? null : new Date(expires).toISOString(),
      });

    if (state === 'completed' || state === 'failed') return result('terminal');
    if (state === 'claimed' && expiry > nowMs) return result('already_claimed');
    if (retryAt > nowMs) return result('not_due');
    if (attempts >= effectiveMaxAttempts) return result('attempts_exhausted');

    const token = randomUUID();
    const expires = nowMs + boundedLeaseMs;
    const now = Timestamp.fromMillis(nowMs);
    transaction.set(ref, {
      ownerId: uid, ruleId, occurrenceKey, state: 'claimed',
      attempts: attempts + 1, maxAttempts: effectiveMaxAttempts, workerId, workerToken: token,
      leaseExpiresAt: Timestamp.fromMillis(expires), nextAttemptAt: null,
      updatedAt: now, createdAt: data.createdAt ?? now,
    }, { merge: true });
    return result('claimed', true, token, attempts + 1, expires);
  });
}

export async function settleAutomationOccurrence(params: {
  uid: string; leaseId: string; workerToken: string;
  settlement: AutomationLeaseSettlement; nowMs?: number; firestore?: Firestore;
}): Promise<boolean> {
  const { uid, leaseId, workerToken, settlement, nowMs = Date.now(),
    firestore = getAdminFirestore() } = params;
  assertValidOwnerId(uid);
  validateKey(leaseId, 'lease_id');
  validateKey(workerToken, 'worker_token');
  if (!['retryable', 'completed', 'failed'].includes(settlement.state)) {
    throw new Error('INVALID_AUTOMATION_LEASE_SETTLEMENT');
  }
  if (!Number.isFinite(nowMs)) throw new Error('INVALID_AUTOMATION_LEASE_NOW');
  if (settlement.state === 'retryable' && !Number.isFinite(settlement.nextAttemptAtMs)) {
    throw new Error('INVALID_AUTOMATION_LEASE_RETRY_TIME');
  }
  const ref = firestore.collection(COLLECTION).doc(leaseId);
  return firestore.runTransaction(async (transaction) => {
    const snapshot = await transaction.get(ref);
    if (!snapshot.exists) return false;
    const data = snapshot.data() ?? {};
    if (data.ownerId !== uid) throw new Error('AUTOMATION_LEASE_OWNER_MISMATCH');
    if (data.state !== 'claimed' || data.workerToken !== workerToken) return false;
    if ((data.leaseExpiresAt?.toMillis?.() ?? 0) <= nowMs) return false;
    const retryAt = settlement.nextAttemptAtMs;
    transaction.set(ref, {
      state: settlement.state,
      lastError: settlement.errorMessage ? settlement.errorMessage.slice(0, 500) : null,
      nextAttemptAt: settlement.state === 'retryable' && Number.isFinite(retryAt)
        ? Timestamp.fromMillis(Math.min(nowMs + MAX_RETRY_DELAY_MS, Math.max(nowMs, Number(retryAt)))) : null,
      leaseExpiresAt: null, workerId: null, workerToken: null,
      updatedAt: Timestamp.fromMillis(nowMs),
    }, { merge: true });
    return true;
  });
}

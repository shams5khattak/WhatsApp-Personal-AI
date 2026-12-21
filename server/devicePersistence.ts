import crypto from 'node:crypto';
import { FieldValue, Timestamp, type Firestore } from 'firebase-admin/firestore';
import type { DeviceSummary } from '../src/types/system.ts';
import { getAdminFirestore } from './firestoreAdmin.ts';

const PAIRING_COLLECTION = 'devicePairingCodes';
const DEVICE_COLLECTION = 'devices';
const PAIRING_TTL_MS = 5 * 60 * 1000;
const MAX_ACTIVE_CODES = 5;

interface PairingRecord {
  ownerId: string;
  codeHash: string;
  expiresAt: Timestamp;
  used: boolean;
  createdAt?: unknown;
}

function assertOwner(uid: string): void {
  if (!uid || uid.length > 128 || uid.includes('/')) {
    throw new Error('INVALID_DEVICE_OWNER: A verified Firebase UID is required.');
  }
}

function normalizeCode(raw: string): string {
  return raw.replace(/[^A-Za-z0-9]/g, '').toUpperCase();
}

function hashCode(raw: string): string {
  return crypto.createHash('sha256').update(normalizeCode(raw)).digest('hex');
}

export function createSecurePairingCode(uid: string): {
  pairingCode: string;
  expiresAt: string;
  ttlSeconds: number;
  singleUse: true;
} {
  assertOwner(uid);
  const alphabet = 'ABCDEFGHJKLMNPQRSTUVWXYZ23456789';
  const bytes = crypto.randomBytes(8);
  let chars = '';
  for (const byte of bytes) chars += alphabet[byte % alphabet.length];
  const pairingCode = chars.slice(0, 4) + '-' + chars.slice(4, 8);
  const expiresAt = new Date(Date.now() + PAIRING_TTL_MS);
  return { pairingCode, expiresAt: expiresAt.toISOString(), ttlSeconds: 300, singleUse: true };
}

export async function persistPairingCode(
  uid: string,
  pairingCode: string,
  firestore: Firestore = getAdminFirestore(),
): Promise<void> {
  assertOwner(uid);
  const normalized = normalizeCode(pairingCode);
  if (normalized.length !== 8) throw new Error('INVALID_PAIRING_CODE');
  const now = Date.now();
  const collection = firestore.collection(PAIRING_COLLECTION);
  const docId = hashCode(normalized);
  const ref = collection.doc(docId);
  await firestore.runTransaction(async (tx) => {
    const active = await tx.get(collection.where('ownerId', '==', uid).where('used', '==', false));
    const unexpired = [];
    for (const snapshot of active.docs) {
      const data = snapshot.data() as PairingRecord;
      if (!data.expiresAt || data.expiresAt.toMillis() <= now) {
        tx.delete(snapshot.ref);
      } else {
        unexpired.push(snapshot);
      }
    }
    if (unexpired.length >= MAX_ACTIVE_CODES) {
      const oldestFirst = [...unexpired].sort(
        (a, b) => (a.createTime?.toMillis() ?? 0) - (b.createTime?.toMillis() ?? 0),
      );
      const excessCount = unexpired.length - MAX_ACTIVE_CODES + 1;
      for (const snapshot of oldestFirst.slice(0, excessCount)) {
        tx.delete(snapshot.ref);
      }
    }
    tx.set(ref, {
      ownerId: uid,
      codeHash: docId,
      expiresAt: Timestamp.fromDate(new Date(now + PAIRING_TTL_MS)),
      used: false,
      createdAt: FieldValue.serverTimestamp(),
    } satisfies PairingRecord);
  });
}

export async function consumePersistedPairingCode(
  uid: string,
  rawCode: string,
  firestore: Firestore = getAdminFirestore(),
): Promise<{ ok: boolean; code?: string }> {
  assertOwner(uid);
  const normalized = normalizeCode(rawCode);
  if (normalized.length !== 8) return { ok: false, code: 'INVALID_PAIRING_CODE' };
  const ref = firestore.collection(PAIRING_COLLECTION).doc(hashCode(normalized));
  return firestore.runTransaction(async (tx) => {
    const snapshot = await tx.get(ref);
    if (!snapshot.exists) return { ok: false, code: 'INVALID_PAIRING_CODE' };
    const record = snapshot.data() as PairingRecord;
    if (record.ownerId !== uid || record.codeHash !== ref.id) {
      return { ok: false, code: 'INVALID_PAIRING_CODE' };
    }
    if (record.used) return { ok: false, code: 'PAIRING_CODE_USED' };
    if (record.expiresAt.toMillis() <= Date.now()) {
      tx.delete(ref);
      return { ok: false, code: 'PAIRING_CODE_EXPIRED' };
    }
    tx.update(ref, { used: true, usedAt: FieldValue.serverTimestamp() });
    return { ok: true };
  });
}

export async function saveOwnedDevice(
  uid: string,
  device: DeviceSummary,
  firestore: Firestore = getAdminFirestore(),
): Promise<void> {
  assertOwner(uid);
  if (!device.id || device.id.length > 128 || device.id.includes('/')) {
    throw new Error('INVALID_DEVICE_ID');
  }
  const ref = firestore.collection(DEVICE_COLLECTION).doc(device.id);
  await firestore.runTransaction(async (tx) => {
    const snapshot = await tx.get(ref);
    if (snapshot.exists && snapshot.data()?.ownerId !== uid) {
      throw new Error('DEVICE_OWNER_MISMATCH');
    }
    if (snapshot.exists && snapshot.data()?.status === 'revoked' && device.status !== 'revoked') {
      throw new Error('DEVICE_REVOKED');
    }
    tx.set(ref, {
      ...device,
      ownerId: uid,
      createdAt: snapshot.data()?.createdAt ?? FieldValue.serverTimestamp(),
      updatedAt: FieldValue.serverTimestamp(),
    });
  });
}

export async function isPersistedDeviceRevoked(
  uid: string,
  deviceId: string,
  firestore: Firestore = getAdminFirestore(),
): Promise<boolean> {
  assertOwner(uid);
  if (!deviceId || deviceId.length > 128 || deviceId.includes('/')) return false;
  const snapshot = await firestore.collection(DEVICE_COLLECTION).doc(deviceId).get();
  if (!snapshot.exists) return false;
  const data = snapshot.data();
  if (data?.ownerId !== uid) return false;
  return data?.status === 'revoked';
}


/** Atomically consumes a pairing code and persists its device registration. */
export async function consumePairingCodeAndSaveOwnedDevice(
  uid: string,
  device: DeviceSummary,
  rawCode: string | null,
  firestore: Firestore = getAdminFirestore(),
): Promise<{ ok: boolean; code?: string }> {
  assertOwner(uid);
  if (!device.id || device.id.length > 128 || device.id.includes('/')) throw new Error('INVALID_DEVICE_ID');
  const deviceRef = firestore.collection(DEVICE_COLLECTION).doc(device.id);
  const normalized = rawCode === null ? '' : normalizeCode(rawCode);
  if (rawCode !== null && normalized.length !== 8) return { ok: false, code: 'INVALID_PAIRING_CODE' };
  const pairingRef = rawCode === null ? null : firestore.collection(PAIRING_COLLECTION).doc(hashCode(normalized));
  return firestore.runTransaction(async (tx) => {
    const deviceSnapshot = await tx.get(deviceRef);
    const pairingSnapshot = pairingRef ? await tx.get(pairingRef) : null;
    if (deviceSnapshot.exists && deviceSnapshot.data()?.ownerId !== uid) throw new Error('DEVICE_OWNER_MISMATCH');
    if (deviceSnapshot.exists && deviceSnapshot.data()?.status === 'revoked' && device.status !== 'revoked') throw new Error('DEVICE_REVOKED');
    if (pairingRef) {
      if (!pairingSnapshot?.exists) return { ok: false, code: 'INVALID_PAIRING_CODE' };
      const record = pairingSnapshot.data() as PairingRecord;
      if (record.ownerId !== uid || record.codeHash !== pairingRef.id) return { ok: false, code: 'INVALID_PAIRING_CODE' };
      if (record.used) return { ok: false, code: 'PAIRING_CODE_USED' };
      if (!record.expiresAt || record.expiresAt.toMillis() <= Date.now()) {
        tx.delete(pairingRef);
        return { ok: false, code: 'PAIRING_CODE_EXPIRED' };
      }
      tx.update(pairingRef, { used: true, usedAt: FieldValue.serverTimestamp() });
    }
    tx.set(deviceRef, {
      ...device,
      ownerId: uid,
      createdAt: deviceSnapshot.data()?.createdAt ?? FieldValue.serverTimestamp(),
      updatedAt: FieldValue.serverTimestamp(),
    });
    return { ok: true };
  });
}
import crypto from 'crypto';
import type {
  DevicePairingCodeResponse,
  DeviceSummary,
  NotificationActionStatus,
  WhatsAppNotificationEvent,
  WhatsAppPackageName,
} from '../src/types/system.ts';

export const ALLOWED_WHATSAPP_PACKAGES: ReadonlySet<WhatsAppPackageName> = new Set([
  'com.whatsapp',
  'com.whatsapp.w4b',
]);

const PAIRING_ALPHABET = 'ABCDEFGHJKLMNPQRSTUVWXYZ23456789';
const PAIRING_TTL_MS = 5 * 60 * 1000;
const MAX_ACTIVE_PAIRING_CODES_PER_USER = 5;
const MAX_DEVICES_PER_USER = 25;
const MAX_NOTIFICATIONS_PER_USER = 200;

interface PairingCodeRecord {
  codeHash: string;
  expiresAtMs: number;
  used: boolean;
}

interface UserDeviceStore {
  devices: Map<string, DeviceSummary>;
  pairingCodes: PairingCodeRecord[];
  notifications: WhatsAppNotificationEvent[];
  dedupKeys: Set<string>;
}

const stores = new Map<string, UserDeviceStore>();

function getStore(uid: string): UserDeviceStore {
  let store = stores.get(uid);
  if (!store) {
    if (stores.size >= 500) {
      const oldest = stores.keys().next().value;
      if (oldest) stores.delete(oldest);
    }
    store = {
      devices: new Map(),
      pairingCodes: [],
      notifications: [],
      dedupKeys: new Set(),
    };
    stores.set(uid, store);
  }
  return store;
}

function hashPairingCode(raw: string): string {
  const normalized = raw.replace(/[^A-Za-z0-9]/g, '').toUpperCase();
  return crypto.createHash('sha256').update(normalized).digest('hex');
}

export function assertDeviceRegistrationCapacity(
  deviceId: string,
  persistedDevices: readonly { id?: unknown }[],
): void {
  if (persistedDevices.some((device) => device.id === deviceId)) return;
  if (persistedDevices.length >= MAX_DEVICES_PER_USER) {
    throw new DeviceSecurityError(
      'This account has reached the 25-device limit. Revoke an existing device before pairing another.',
      409,
      'DEVICE_LIMIT_REACHED',
    );
  }
}

export function isValidDeviceId(id: unknown): id is string {
  return typeof id === 'string' && id.length >= 1 && id.length <= 128 && /^[a-zA-Z0-9_\-]+$/.test(id);
}

export function generatePairingCodeForUser(uid: string): DevicePairingCodeResponse {
  const store = getStore(uid);
  const now = Date.now();
  store.pairingCodes = store.pairingCodes.filter((c) => !c.used && c.expiresAtMs > now);

  const bytes = crypto.randomBytes(8);
  let chars = '';
  for (let i = 0; i < 8; i++) {
    chars += PAIRING_ALPHABET[bytes[i] % PAIRING_ALPHABET.length];
  }
  const formatted = `${chars.slice(0, 4)}-${chars.slice(4, 8)}`;
  const expiresAtMs = now + PAIRING_TTL_MS;

  store.pairingCodes.push({
    codeHash: hashPairingCode(formatted),
    expiresAtMs,
    used: false,
  });
  if (store.pairingCodes.length > MAX_ACTIVE_PAIRING_CODES_PER_USER) {
    store.pairingCodes = store.pairingCodes.slice(-MAX_ACTIVE_PAIRING_CODES_PER_USER);
  }

  return {
    pairingCode: formatted,
    expiresAt: new Date(expiresAtMs).toISOString(),
    ttlSeconds: Math.floor(PAIRING_TTL_MS / 1000),
    singleUse: true,
  };
}

export function verifyAndConsumePairingCode(
  uid: string,
  rawCode: string,
): { ok: boolean; error?: string; code?: string } {
  const normalized = rawCode.replace(/[^A-Za-z0-9]/g, '').toUpperCase();
  if (normalized.length < 6 || normalized.length > 16) {
    return { ok: false, error: 'Pairing code format is invalid.', code: 'INVALID_PAIRING_CODE' };
  }

  const store = getStore(uid);
  const now = Date.now();
  const targetHash = hashPairingCode(normalized);
  const targetBuf = Buffer.from(targetHash, 'hex');

  for (const record of store.pairingCodes) {
    const recBuf = Buffer.from(record.codeHash, 'hex');
    if (recBuf.length === targetBuf.length && crypto.timingSafeEqual(recBuf, targetBuf)) {
      if (record.used) {
        return {
          ok: false,
          error: 'Pairing code has already been used. Generate a new code from the Web Console.',
          code: 'PAIRING_CODE_USED',
        };
      }
      if (record.expiresAtMs <= now) {
        return {
          ok: false,
          error: 'Pairing code has expired. Generate a new code from the Web Console.',
          code: 'PAIRING_CODE_EXPIRED',
        };
      }
      record.used = true;
      return { ok: true };
    }
  }

  return {
    ok: false,
    error: 'Pairing code was not recognized for this account.',
    code: 'INVALID_PAIRING_CODE',
  };
}

export class DeviceSecurityError extends Error {
  public readonly statusCode: number;
  public readonly code: string;

  constructor(message: string, statusCode: number, code: string) {
    super(message);
    this.name = 'DeviceSecurityError';
    this.statusCode = statusCode;
    this.code = code;
  }
}

export function assertDeviceNotRevoked(uid: string, deviceId: string | undefined): void {
  if (!deviceId) return;
  if (!isValidDeviceId(deviceId)) {
    throw new DeviceSecurityError('Invalid X-Device-Id header format.', 400, 'INVALID_DEVICE_ID');
  }
  const store = getStore(uid);
  const existing = store.devices.get(deviceId);
  if (existing && existing.status === 'revoked') {
    throw new DeviceSecurityError(
      'This companion device has been revoked. Pair a new session after signing in.',
      403,
      'DEVICE_REVOKED',
    );
  }
}

export function registerOrUpdateUserDevice(
  uid: string,
  input: {
    deviceId: unknown;
    deviceName: unknown;
    userNickname?: unknown;
    platform: unknown;
    appVersion?: unknown;
    androidVersion?: unknown;
    notificationPermissionGranted?: unknown;
    listenerActive?: unknown;
    pairingCode?: unknown;
  },
  commitToStore = true,
): DeviceSummary {
  if (!isValidDeviceId(input.deviceId)) {
    throw new DeviceSecurityError(
      'deviceId must be 1-128 alphanumeric, underscore, or hyphen characters.',
      400,
      'INVALID_DEVICE_ID',
    );
  }

  const platform = input.platform === 'android' || input.platform === 'web' ? input.platform : null;
  if (!platform) {
    throw new DeviceSecurityError('platform must be "android" or "web".', 400, 'INVALID_PLATFORM');
  }

  const deviceName =
    typeof input.deviceName === 'string' ? input.deviceName.trim().slice(0, 80) : '';
  if (!deviceName) {
    throw new DeviceSecurityError('deviceName is required (1-80 chars).', 400, 'INVALID_DEVICE_NAME');
  }

  const store = getStore(uid);
  const existing = store.devices.get(input.deviceId);
  if (existing && existing.status === 'revoked') {
    throw new DeviceSecurityError(
      'This device was permanently revoked and cannot re-register under the same device ID.',
      403,
      'DEVICE_REVOKED',
    );
  }

  // If pairingCode is provided on a new or existing Android registration, validate and consume single-use code
  if (typeof input.pairingCode === 'string' && input.pairingCode.trim().length > 0) {
    const verification = verifyAndConsumePairingCode(uid, input.pairingCode);
    if (!verification.ok) {
      throw new DeviceSecurityError(
        verification.error ?? 'Invalid pairing code.',
        403,
        verification.code ?? 'INVALID_PAIRING_CODE',
      );
    }
  } else if (!existing && platform === 'android' && input.pairingCode !== undefined) {
    throw new DeviceSecurityError('Pairing code cannot be empty.', 400, 'INVALID_PAIRING_CODE');
  }

  if (!existing && store.devices.size >= MAX_DEVICES_PER_USER) {
    const oldestId = store.devices.keys().next().value;
    if (oldestId) store.devices.delete(oldestId);
  }

  const nowIso = new Date().toISOString();
  const userNickname =
    typeof input.userNickname === 'string' && input.userNickname.trim()
      ? input.userNickname.trim().slice(0, 60)
      : existing?.userNickname ?? null;
  const appVersion =
    typeof input.appVersion === 'string' && input.appVersion.trim()
      ? input.appVersion.trim().slice(0, 32)
      : existing?.appVersion ?? null;
  const androidVersion =
    typeof input.androidVersion === 'string' && input.androidVersion.trim()
      ? input.androidVersion.trim().slice(0, 32)
      : existing?.androidVersion ?? null;

  const updated: DeviceSummary = {
    id: input.deviceId,
    deviceName,
    userNickname,
    platform,
    status: 'active',
    appVersion,
    androidVersion,
    notificationPermissionGranted:
      typeof input.notificationPermissionGranted === 'boolean'
        ? input.notificationPermissionGranted
        : existing?.notificationPermissionGranted ?? false,
    listenerActive:
      typeof input.listenerActive === 'boolean'
        ? input.listenerActive
        : existing?.listenerActive ?? false,
    pairedAt: existing?.pairedAt ?? (platform === 'android' ? nowIso : null),
    revokedAt: null,
    lastSeenAt: nowIso,
  };

  if (commitToStore) {
    store.devices.set(input.deviceId, updated);
  }
  return updated;
}

export function syncDevicesIntoServerStore(uid: string, incomingDevices: unknown[]): void {
  if (!Array.isArray(incomingDevices)) return;
  const store = getStore(uid);
  for (const raw of incomingDevices.slice(0, MAX_DEVICES_PER_USER)) {
    if (!raw || typeof raw !== 'object') continue;
    const d = raw as Record<string, unknown>;
    if (!isValidDeviceId(d.id)) continue;
    const platform = d.platform === 'android' ? 'android' : d.platform === 'web' ? 'web' : null;
    if (!platform) continue;
    const existing = store.devices.get(d.id);
    // Preserve terminal revoked state if already revoked locally or in Firestore
    const status =
      existing?.status === 'revoked' || d.status === 'revoked' ? 'revoked' : 'active';

    store.devices.set(d.id, {
      id: d.id,
      deviceName:
        typeof d.deviceName === 'string' && d.deviceName.trim()
          ? d.deviceName.trim().slice(0, 80)
          : existing?.deviceName ?? 'Device',
      userNickname:
        typeof d.userNickname === 'string' ? d.userNickname.slice(0, 60) : existing?.userNickname ?? null,
      platform,
      status,
      appVersion:
        typeof d.appVersion === 'string' ? d.appVersion.slice(0, 32) : existing?.appVersion ?? null,
      androidVersion:
        typeof d.androidVersion === 'string'
          ? d.androidVersion.slice(0, 32)
          : existing?.androidVersion ?? null,
      notificationPermissionGranted:
        typeof d.notificationPermissionGranted === 'boolean'
          ? d.notificationPermissionGranted
          : existing?.notificationPermissionGranted ?? false,
      listenerActive:
        status === 'revoked'
          ? false
          : typeof d.listenerActive === 'boolean'
            ? d.listenerActive
            : existing?.listenerActive ?? false,
      pairedAt: typeof d.pairedAt === 'string' ? d.pairedAt.slice(0, 40) : existing?.pairedAt ?? null,
      revokedAt: typeof d.revokedAt === 'string' ? d.revokedAt.slice(0, 40) : existing?.revokedAt ?? null,
      lastSeenAt:
        typeof d.lastSeenAt === 'string'
          ? d.lastSeenAt
          : existing?.lastSeenAt ?? new Date().toISOString(),
    });
  }
}

export function revokeUserDevice(uid: string, deviceId: string): DeviceSummary {
  if (!isValidDeviceId(deviceId)) {
    throw new DeviceSecurityError('Invalid deviceId.', 400, 'INVALID_DEVICE_ID');
  }
  const store = getStore(uid);
  const existing = store.devices.get(deviceId);
  const nowIso = new Date().toISOString();

  const revoked: DeviceSummary = existing
    ? {
        ...existing,
        status: 'revoked',
        listenerActive: false,
        revokedAt: existing.revokedAt ?? nowIso,
        lastSeenAt: nowIso,
      }
    : {
        id: deviceId,
        deviceName: 'Revoked Device',
        platform: deviceId.startsWith('web_') ? 'web' : 'android',
        status: 'revoked',
        listenerActive: false,
        revokedAt: nowIso,
        lastSeenAt: nowIso,
      };

  store.devices.set(deviceId, revoked);
  return revoked;
}

export function getUserDevicesList(uid: string): DeviceSummary[] {
  const store = getStore(uid);
  return Array.from(store.devices.values()).sort(
    (a, b) => new Date(b.lastSeenAt).getTime() - new Date(a.lastSeenAt).getTime(),
  );
}

/** Requires a previously paired, active Android device for companion-only operations. */
export function assertRegisteredAndroidDevice(uid: string, deviceId: string): void {
  if (!isValidDeviceId(deviceId)) {
    throw new DeviceSecurityError('A valid X-Device-Id header is required.', 400, 'INVALID_DEVICE_ID');
  }
  const device = getStore(uid).devices.get(deviceId);
  if (!device) {
    throw new DeviceSecurityError(
      'This Android companion is not registered to this account. Pair it from the Web Console first.',
      403,
      'DEVICE_NOT_REGISTERED',
    );
  }
  if (device.status === 'revoked') {
    throw new DeviceSecurityError('This companion device has been revoked.', 403, 'DEVICE_REVOKED');
  }
  if (device.status !== 'active' || device.platform !== 'android') {
    throw new DeviceSecurityError(
      'Only an active, paired Android companion can submit this request.',
      403,
      'ANDROID_DEVICE_REQUIRED',
    );
  }
}

export function computeCompanionStatus(uid: string): {
  androidCompanion: {
    pairedDevicesCount: number;
    connectedDevicesCount: number;
    lastSyncAt: string | null;
    statusLabel: string;
  };
  whatsappIntegration: {
    notificationPermissionGranted: boolean;
    listenerActive: boolean;
    statusLabel: string;
  };
  incomingNotificationsCount: number;
} {
  const store = getStore(uid);
  const androidDevices = Array.from(store.devices.values()).filter((d) => d.platform === 'android');
  const activeAndroid = androidDevices.filter((d) => d.status === 'active');
  const now = Date.now();
  const recentlyConnected = activeAndroid.filter(
    (d) => now - new Date(d.lastSeenAt).getTime() <= 15 * 60 * 1000,
  );
  const latestSync = activeAndroid
    .map((d) => d.lastSeenAt)
    .sort((a, b) => new Date(b).getTime() - new Date(a).getTime())[0] ?? null;

  const permGranted = activeAndroid.some((d) => d.notificationPermissionGranted === true);
  const listenerActive = activeAndroid.some(
    (d) => d.notificationPermissionGranted === true && d.listenerActive === true,
  );

  const androidLabel =
    activeAndroid.length === 0
      ? androidDevices.length > 0
        ? 'Paired Android device revoked · Re-pair required'
        : 'No Android device paired · Generate pairing code to connect'
      : recentlyConnected.length > 0
        ? `${activeAndroid.length} active Android companion (${recentlyConnected.length} synced recently)`
        : `${activeAndroid.length} paired Android companion (awaiting heartbeat)`;

  const waLabel =
    activeAndroid.length === 0
      ? 'Notification listener inactive · Pair Android companion'
      : !permGranted
        ? 'Android paired · Notification Access permission needed'
        : listenerActive
          ? 'WhatsApp Notification Listener active (com.whatsapp)'
          : 'Notification Access granted · Listener paused on device';

  return {
    androidCompanion: {
      pairedDevicesCount: activeAndroid.length,
      connectedDevicesCount: recentlyConnected.length,
      lastSyncAt: latestSync,
      statusLabel: androidLabel,
    },
    whatsappIntegration: {
      notificationPermissionGranted: permGranted,
      listenerActive,
      statusLabel: waLabel,
    },
    incomingNotificationsCount: store.notifications.length,
  };
}

export function ingestWhatsAppNotifications(
  uid: string,
  deviceId: string,
  rawItems: unknown,
): {
  accepted: WhatsAppNotificationEvent[];
  duplicatesSkipped: number;
  rejectedCount: number;
} {
  assertDeviceNotRevoked(uid, deviceId);
  if (!isValidDeviceId(deviceId)) {
    throw new DeviceSecurityError('Valid X-Device-Id is required.', 400, 'INVALID_DEVICE_ID');
  }
  if (!Array.isArray(rawItems) || rawItems.length === 0 || rawItems.length > 50) {
    throw new DeviceSecurityError(
      'notifications must be a non-empty array of up to 50 items.',
      400,
      'INVALID_NOTIFICATION_BATCH',
    );
  }

  const store = getStore(uid);
  const accepted: WhatsAppNotificationEvent[] = [];
  let duplicatesSkipped = 0;
  let rejectedCount = 0;

  for (const raw of rawItems) {
    if (!raw || typeof raw !== 'object' || Array.isArray(raw)) {
      rejectedCount += 1;
      continue;
    }
    const item = raw as Record<string, unknown>;
    const pkg = typeof item.packageName === 'string' ? item.packageName.trim() : '';
    if (!ALLOWED_WHATSAPP_PACKAGES.has(pkg as WhatsAppPackageName)) {
      throw new DeviceSecurityError(
        `Package "${pkg || 'unknown'}" is forbidden. Only WhatsApp notifications (com.whatsapp / com.whatsapp.w4b) are permitted.`,
        400,
        'UNSUPPORTED_NOTIFICATION_PACKAGE',
      );
    }

    const senderName =
      typeof item.senderName === 'string' ? item.senderName.trim().slice(0, 100) : '';
    const messageText =
      typeof item.messageText === 'string' ? item.messageText.trim().slice(0, 1200) : '';
    if (!senderName || !messageText) {
      rejectedCount += 1;
      continue;
    }

    const receivedAt =
      typeof item.receivedAt === 'string' && !Number.isNaN(new Date(item.receivedAt).getTime())
        ? item.receivedAt.slice(0, 40)
        : new Date().toISOString();

    const dedupKey =
      typeof item.dedupKey === 'string' && item.dedupKey.trim().length >= 4
        ? item.dedupKey.trim().slice(0, 128)
        : crypto
            .createHash('sha256')
            .update(`${deviceId}|${pkg}|${senderName}|${messageText}|${receivedAt.slice(0, 16)}`)
            .digest('hex')
            .slice(0, 32);

    if (store.dedupKeys.has(dedupKey)) {
      duplicatesSkipped += 1;
      continue;
    }

    const id = `wn_${Date.now()}_${crypto.randomBytes(4).toString('hex')}`;
    const eventType =
      item.eventType === 'missed_call' || item.eventType === 'edited' || item.eventType === 'removed'
        ? item.eventType
        : 'message';
    const event: WhatsAppNotificationEvent = {
      id,
      ownerId: uid,
      deviceId,
      packageName: pkg as WhatsAppPackageName,
      senderName,
      ...(typeof item.senderPhone === 'string' && item.senderPhone.trim()
        ? { senderPhone: item.senderPhone.trim().slice(0, 32) }
        : {}),
      messageText,
      conversationTitle:
        typeof item.conversationTitle === 'string' && item.conversationTitle.trim()
          ? item.conversationTitle.trim().slice(0, 120)
          : null,
      isGroup: Boolean(item.isGroup),
      eventType,
      remoteInputAvailable: Boolean(item.remoteInputAvailable),
      actionStatus: 'captured',
      dedupKey,
      receivedAt,
      ...(typeof item.expiresAt === 'string' && item.expiresAt.trim()
        ? { expiresAt: item.expiresAt.trim().slice(0, 40) }
        : {}),
    };

    store.dedupKeys.add(dedupKey);
    store.notifications.unshift(event);
    accepted.push(event);
  }

  if (store.notifications.length > MAX_NOTIFICATIONS_PER_USER) {
    store.notifications = store.notifications.slice(0, MAX_NOTIFICATIONS_PER_USER);
  }
  if (store.dedupKeys.size > 1000) {
    store.dedupKeys = new Set(store.notifications.map((n) => n.dedupKey));
  }

  return { accepted, duplicatesSkipped, rejectedCount };
}

export function listUserNotifications(uid: string, limit = 50): WhatsAppNotificationEvent[] {
  const store = getStore(uid);
  return store.notifications.slice(0, Math.min(100, Math.max(1, limit)));
}

export function clearUserNotifications(uid: string): number {
  const store = getStore(uid);
  const count = store.notifications.length;
  store.notifications = [];
  store.dedupKeys.clear();
  return count;
}

export function recordNotificationActionResult(
  uid: string,
  notificationId: string,
  actionStatus: NotificationActionStatus,
  remoteInputAvailable?: boolean,
  expectedDeviceId?: string,
): WhatsAppNotificationEvent | null {
  const store = getStore(uid);
  const idx = store.notifications.findIndex((n) => n.id === notificationId);
  if (idx === -1) return null;
  if (expectedDeviceId && store.notifications[idx]?.deviceId !== expectedDeviceId) return null;
  const updated: WhatsAppNotificationEvent = {
    ...store.notifications[idx],
    actionStatus,
    ...(typeof remoteInputAvailable === 'boolean' ? { remoteInputAvailable } : {}),
  };
  store.notifications[idx] = updated;
  return updated;
}

export function resetPairingStoreForTests(uid?: string): void {
  if (uid) {
    stores.delete(uid);
  } else {
    stores.clear();
  }
}

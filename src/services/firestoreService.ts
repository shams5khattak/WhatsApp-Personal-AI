import type { User } from 'firebase/auth';
import {
  collection,
  deleteDoc,
  deleteField,
  doc,
  getDoc,
  getDocs,
  limit,
  query,
  serverTimestamp,
  setDoc,
  Timestamp,
  updateDoc,
  where,
  writeBatch,
} from 'firebase/firestore';
import { db, handleFirestoreError, OperationType } from '../firebase';
import {
  requireTrimmedString,
  safeOptionalTrim,
  safeTrim,
  safeTrimArray,
} from '../utils/safeString';
import {
  extractEditableColors,
  findBuiltInThemeMeta,
  isHexColorDark,
  MAX_CUSTOM_THEMES,
  sanitizeCustomThemePreset,
  sanitizeEditableColorsFull,
  sanitizeEditableColorsPartial,
} from '../utils/themeCustomization';
import {
  ALLOWED_AI_PROVIDERS,
  ALLOWED_CONTACT_TYPES,
  ALLOWED_MEMORY_CATEGORIES,
  ALLOWED_PREFERRED_LANGUAGES,
  coerceFreeAiProviderId,
  EDITABLE_THEME_COLOR_KEYS,
  LUXURY_THEMES,
  normalizeProviderPriorityOrder,
  normalizeThemeId,
  type ActivityActor,
  type ActivityCategory,
  type ActivityLogEntry,
  type AiChatResponse,
  type AiProviderId,
  type AiProviderPreferences,
  type AiRoutingMode,
  type AutomationActionType,
  type AutomationExecutionRecord,
  type AutomationExecutionStatus,
  type AutomationRuleRecord,
  type AutomationTriggerType,
  type CommunicationAnalysisStatus,
  type CommunicationEventRecord,
  type CommunicationEventType,
  type CommunicationPriority,
  type CommunicationResponseStatus,
  type CommunicationSuggestionRecord,
  type CommunicationSummaryRecord,
  type ContactMappingRecord,
  type ContactMemoryRecord,
  type ContactRecord,
  type ContactType,
  type CustomThemePreset,
  type DeviceSummary,
  type DeviceThemePreference,
  type LuxuryThemeId,
  type MemoryCategory,
  type MemoryImportance,
  type MemoryStatus,
  type NotificationActionStatus,
  type PendingSensitiveAction,
  type PreferredLanguage,
  type ReminderDeliveryStatus,
  type ReminderRecurrence,
  type ReminderRecord,
  type ReminderStatus,
  type SmartReplyDraftRecord,
  type SmartReplyLanguage,
  type SmartReplyStatus,
  type SmartReplyTone,
  type TaskCategory,
  type TaskPriority,
  type TaskRecord,
  type TaskRecurrence,
  type TaskStatus,
  type VoicePreferenceState,
  type WhatsAppNotificationEvent,
  type WhatsAppPackageName,
} from '../types/system';

function makeNewestFirstId(prefix: string): string {
  const inv = String(9_999_999_999_999 - Date.now()).padStart(13, '0');
  const rand = Math.random().toString(36).slice(2, 8).replace(/[^a-z0-9]/g, 'a');
  return `${prefix}_${inv}_${rand}`;
}

function timestampToIso(val: unknown): string {
  if (val instanceof Timestamp) {
    return val.toDate().toISOString();
  }
  if (val && typeof val === 'object' && 'toDate' in val && typeof (val as { toDate: () => Date }).toDate === 'function') {
    return (val as { toDate: () => Date }).toDate().toISOString();
  }
  const trimmedVal = safeTrim(val);
  if (trimmedVal) {
    return trimmedVal;
  }
  return new Date().toISOString();
}

function sanitizeLang(val: unknown): PreferredLanguage {
  return typeof val === 'string' && ALLOWED_PREFERRED_LANGUAGES.includes(val as PreferredLanguage)
    ? (val as PreferredLanguage)
    : 'auto';
}

export async function syncUserProfileDoc(user: User): Promise<void> {
  const path = `users/${user.uid}`;
  const ref = doc(db, 'users', user.uid);
  const displayName = (user.displayName || user.email?.split('@')[0] || 'User').slice(0, 80);
  const email = (user.email || '').slice(0, 160);

  try {
    const snap = await getDoc(ref);
    if (!snap.exists()) {
      await setDoc(ref, {
        ownerId: user.uid,
        email,
        displayName,
        emailVerified: user.emailVerified,
        createdAt: serverTimestamp(),
        updatedAt: serverTimestamp(),
      });
    } else {
      const existing = snap.data();
      if (
        existing.displayName !== displayName ||
        existing.emailVerified !== user.emailVerified ||
        existing.email !== email
      ) {
        await updateDoc(ref, {
          email,
          displayName,
          emailVerified: user.emailVerified,
          updatedAt: serverTimestamp(),
        });
      }
    }
  } catch (error) {
    handleFirestoreError(error, OperationType.WRITE, path);
  }
}

export interface PersistedWorkspaceState {
  theme: LuxuryThemeId | null;
  desktopTheme: DeviceThemePreference | null;
  mobileTheme: DeviceThemePreference | null;
  migratedFromLegacyTheme: boolean;
  reducedMotion: boolean;
  emergencyPause: boolean;
  emergencyPauseUpdatedAt: string | null;
  migratedFromPhase3: boolean;
  autoExtractNonSensitiveMemories: boolean;
  aiPreferences: AiProviderPreferences | null;
  voicePreferences: VoicePreferenceState | null;
}

function sanitizeStoredThemeSelectionId(raw: unknown, fallback: LuxuryThemeId): string {
  if (typeof raw !== 'string') return fallback;
  const trimmed = raw.trim();
  if (/^[a-zA-Z0-9_\-]{1,80}$/.test(trimmed)) {
    return trimmed;
  }
  return fallback;
}

export async function loadPersistedWorkspaceState(
  uid: string,
): Promise<PersistedWorkspaceState> {
  let theme: LuxuryThemeId | null = null;
  let desktopTheme: DeviceThemePreference | null = null;
  let mobileTheme: DeviceThemePreference | null = null;
  let migratedFromLegacyTheme = false;
  let reducedMotion = false;
  let emergencyPause = false;
  let emergencyPauseUpdatedAt: string | null = null;
  let migratedFromPhase3 = false;
  let autoExtractNonSensitiveMemories = false;
  let aiPreferences: AiProviderPreferences | null = null;
  let voicePreferences: VoicePreferenceState | null = null;

  try {
    const settingsSnap = await getDoc(doc(db, 'userSettings', uid));
    if (settingsSnap.exists()) {
      const d = settingsSnap.data();
      theme = typeof d.theme === 'string' ? normalizeThemeId(d.theme) : null;
      migratedFromLegacyTheme = Boolean(d.migratedFromLegacyTheme);
      const fallbackTheme = theme ?? 'luxury_obsidian';
      if (typeof d.desktopTheme === 'string' || (d.desktopCustomColors && typeof d.desktopCustomColors === 'object')) {
        desktopTheme = {
          selectedThemeId: sanitizeStoredThemeSelectionId(d.desktopTheme, fallbackTheme),
          customColors: sanitizeEditableColorsPartial(d.desktopCustomColors),
          updatedAt: d.updatedAt ? timestampToIso(d.updatedAt) : null,
        };
      }
      if (typeof d.mobileTheme === 'string' || (d.mobileCustomColors && typeof d.mobileCustomColors === 'object')) {
        mobileTheme = {
          selectedThemeId: sanitizeStoredThemeSelectionId(d.mobileTheme, fallbackTheme),
          customColors: sanitizeEditableColorsPartial(d.mobileCustomColors),
          updatedAt: d.updatedAt ? timestampToIso(d.updatedAt) : null,
        };
      }
      reducedMotion = Boolean(d.reducedMotion);
      emergencyPause = Boolean(d.emergencyPause);
      emergencyPauseUpdatedAt =
        typeof d.emergencyPauseUpdatedAt === 'string' ? d.emergencyPauseUpdatedAt : null;
      migratedFromPhase3 = Boolean(d.migratedFromPhase3);
      autoExtractNonSensitiveMemories = Boolean(d.autoExtractNonSensitiveMemories);
      if (typeof d.aiProvider === 'string') {
        const coerced = coerceFreeAiProviderId(d.aiProvider);
        const routingMode: AiRoutingMode =
          d.aiRoutingMode === 'automatic_free' ? 'automatic_free' : 'manual';
        const disabledProviders = Array.isArray(d.disabledProviders)
          ? d.disabledProviders
              .filter((x): x is string => typeof x === 'string')
              .map((x) => x.trim().toLowerCase())
              .filter((x): x is AiProviderId =>
                ALLOWED_AI_PROVIDERS.includes(x as AiProviderId),
              )
          : [];
        const providerPriorityOrder = normalizeProviderPriorityOrder(d.providerPriorityOrder);
        aiPreferences = {
          aiProvider: coerced.provider,
          aiModel: coerced.coercedFromPaid || coerced.coercedFromRemoved
            ? 'gemini-4-hydrogen'
            : (safeOptionalTrim(d.aiModel, 120) ?? 'gemini-4-hydrogen'),
          routingMode,
          allowProviderFallback: Boolean(d.allowProviderFallback),
          disabledProviders,
          providerPriorityOrder,
          allowThirdPartyProviders:
            typeof d.allowThirdPartyProviders === 'boolean' ? d.allowThirdPartyProviders : true,
          freeOnlyMode: true,
          monthlySpendLimitUsd: 0,
          updatedAt: d.updatedAt ? timestampToIso(d.updatedAt) : null,
        };
      }
    }
  } catch (error) {
    handleFirestoreError(error, OperationType.GET, `userSettings/${uid}`);
  }

  try {
    const voiceSnap = await getDoc(doc(db, 'voiceSettings', uid));
    if (voiceSnap.exists()) {
      const v = voiceSnap.data();
      voicePreferences = {
        preferredLanguage: sanitizeLang(v.preferredLanguage),
        responseLanguage: sanitizeLang(v.responseLanguage),
        voiceResponsesEnabled:
          typeof v.voiceResponsesEnabled === 'boolean' ? v.voiceResponsesEnabled : true,
        speechRate:
          typeof v.speechRate === 'number'
            ? Math.min(1.5, Math.max(0.7, Number(v.speechRate.toFixed(2))))
            : 1.0,
        speechPitch:
          typeof v.speechPitch === 'number'
            ? Math.min(1.4, Math.max(0.7, Number(v.speechPitch.toFixed(2))))
            : 1.0,
        selectedVoiceURI: safeOptionalTrim(v.selectedVoiceURI, 160),
        voiceEngine:
          v.voiceEngine === 'gemini-cloud' || v.voiceEngine === 'device-native'
            ? v.voiceEngine
            : 'auto',
        urduVoiceId: safeOptionalTrim(v.urduVoiceId, 80),
        englishAccent:
          v.englishAccent === 'en-US' || v.englishAccent === 'en-GB'
            ? v.englishAccent
            : 'auto',
        voiceGender:
          v.voiceGender === 'female' || v.voiceGender === 'male'
            ? v.voiceGender
            : 'any',
        interruptOnSpeech:
          typeof v.interruptOnSpeech === 'boolean' ? v.interruptOnSpeech : true,
        updatedAt: v.updatedAt ? timestampToIso(v.updatedAt) : null,
      };
    }
  } catch (error) {
    handleFirestoreError(error, OperationType.GET, `voiceSettings/${uid}`);
  }

  return {
    theme,
    desktopTheme,
    mobileTheme,
    migratedFromLegacyTheme,
    reducedMotion,
    emergencyPause,
    emergencyPauseUpdatedAt,
    migratedFromPhase3,
    autoExtractNonSensitiveMemories,
    aiPreferences,
    voicePreferences,
  };
}

export async function saveUserSettingsDoc(params: {
  uid: string;
  theme: LuxuryThemeId;
  desktopTheme?: DeviceThemePreference;
  mobileTheme?: DeviceThemePreference;
  migratedFromLegacyTheme?: boolean;
  reducedMotion?: boolean;
  emergencyPause: boolean;
  emergencyPauseUpdatedAt: string | null;
  migratedFromPhase3: boolean;
  autoExtractNonSensitiveMemories?: boolean;
  aiProvider?: AiProviderId;
  aiModel?: string;
  aiRoutingMode?: AiRoutingMode;
  allowProviderFallback?: boolean;
  disabledProviders?: AiProviderId[];
  providerPriorityOrder?: AiProviderId[];
  allowThirdPartyProviders?: boolean;
  freeOnlyMode?: boolean;
  monthlySpendLimitUsd?: number;
}): Promise<void> {
  const {
    uid,
    theme,
    desktopTheme,
    mobileTheme,
    migratedFromLegacyTheme,
    reducedMotion,
    emergencyPause,
    emergencyPauseUpdatedAt,
    migratedFromPhase3,
    autoExtractNonSensitiveMemories,
    aiProvider,
    aiModel,
    aiRoutingMode,
    allowProviderFallback,
    disabledProviders,
    providerPriorityOrder,
    allowThirdPartyProviders,
    freeOnlyMode,
    monthlySpendLimitUsd,
  } = params;
  const path = `userSettings/${uid}`;
  const ref = doc(db, 'userSettings', uid);

  const sanitizedAiProvider =
    aiProvider !== undefined ? coerceFreeAiProviderId(aiProvider).provider : undefined;
  const sanitizedAiModel = safeOptionalTrim(aiModel, 120) ?? undefined;
  const sanitizedDisabledProviders = Array.isArray(disabledProviders)
    ? Array.from(
        new Set(
          disabledProviders.filter((id): id is AiProviderId =>
            ALLOWED_AI_PROVIDERS.includes(id),
          ),
        ),
      ).slice(0, 6)
    : undefined;
  const sanitizedPriorityOrder =
    providerPriorityOrder !== undefined
      ? normalizeProviderPriorityOrder(providerPriorityOrder).slice(0, 6)
      : undefined;

  const cleanThemeFieldId = (rawId: string | undefined, fallback: LuxuryThemeId): string => {
    const clean = safeOptionalTrim(rawId, 80);
    return clean && /^[a-zA-Z0-9_\-]+$/.test(clean) ? clean : fallback;
  };

  try {
    const snap = await getDoc(ref);
    const baseFallbackTheme = normalizeThemeId(theme);
    const payload = {
      ownerId: uid,
      theme: baseFallbackTheme,
      ...(desktopTheme
        ? {
            desktopTheme: cleanThemeFieldId(desktopTheme.selectedThemeId, baseFallbackTheme),
            desktopCustomColors: sanitizeEditableColorsPartial(desktopTheme.customColors),
          }
        : {}),
      ...(mobileTheme
        ? {
            mobileTheme: cleanThemeFieldId(mobileTheme.selectedThemeId, baseFallbackTheme),
            mobileCustomColors: sanitizeEditableColorsPartial(mobileTheme.customColors),
          }
        : {}),
      ...(typeof migratedFromLegacyTheme === 'boolean' ? { migratedFromLegacyTheme } : {}),
      ...(typeof reducedMotion === 'boolean' ? { reducedMotion } : {}),
      emergencyPause,
      ...(emergencyPauseUpdatedAt
        ? { emergencyPauseUpdatedAt: emergencyPauseUpdatedAt.slice(0, 40) }
        : snap.exists()
          ? { emergencyPauseUpdatedAt: deleteField() }
          : {}),
      migratedFromPhase3,
      ...(typeof autoExtractNonSensitiveMemories === 'boolean'
        ? { autoExtractNonSensitiveMemories }
        : {}),
      ...(sanitizedAiProvider ? { aiProvider: sanitizedAiProvider } : {}),
      ...(sanitizedAiModel ? { aiModel: sanitizedAiModel } : {}),
      ...(aiRoutingMode === 'manual' || aiRoutingMode === 'automatic_free'
        ? { aiRoutingMode }
        : {}),
      ...(typeof allowProviderFallback === 'boolean'
        ? { allowProviderFallback }
        : {}),
      ...(sanitizedDisabledProviders !== undefined
        ? { disabledProviders: sanitizedDisabledProviders }
        : {}),
      ...(sanitizedPriorityOrder !== undefined
        ? { providerPriorityOrder: sanitizedPriorityOrder }
        : {}),
      ...(typeof allowThirdPartyProviders === 'boolean'
        ? { allowThirdPartyProviders }
        : {}),
      ...(freeOnlyMode !== undefined || sanitizedAiProvider ? { freeOnlyMode: true } : {}),
      ...(monthlySpendLimitUsd !== undefined || sanitizedAiProvider
        ? { monthlySpendLimitUsd: 0 }
        : {}),
      updatedAt: serverTimestamp(),
    };
    if (!snap.exists()) {
      await setDoc(ref, payload);
    } else {
      await updateDoc(ref, payload);
    }
  } catch (error) {
    handleFirestoreError(error, OperationType.WRITE, path);
  }
}

export async function loadUserCustomThemes(uid: string): Promise<CustomThemePreset[]> {
  const path = `userSettings/${uid}/customThemes`;
  try {
    const q = query(
      collection(db, 'userSettings', uid, 'customThemes'),
      where('ownerId', '==', uid),
      limit(MAX_CUSTOM_THEMES),
    );
    const snap = await getDocs(q);
    const list: CustomThemePreset[] = [];
    for (const d of snap.docs) {
      const data = d.data();
      const parsed = sanitizeCustomThemePreset(
        {
          id: d.id,
          name: data.name,
          baseThemeId: data.baseThemeId,
          isDark: data.isDark,
          colors: data.colors,
          createdAt: data.createdAt ? timestampToIso(data.createdAt) : undefined,
          updatedAt: data.updatedAt ? timestampToIso(data.updatedAt) : undefined,
        },
        uid,
      );
      if (parsed) list.push(parsed);
    }
    return list.sort((a, b) => a.name.localeCompare(b.name));
  } catch (error) {
    handleFirestoreError(error, OperationType.LIST, path);
  }
}

export async function saveCustomThemeDoc(
  uid: string,
  preset: CustomThemePreset,
): Promise<CustomThemePreset> {
  const safeId = preset.id.trim().slice(0, 80).replace(/[^a-zA-Z0-9_\-]/g, '_');
  const path = `userSettings/${uid}/customThemes/${safeId}`;
  const ref = doc(db, 'userSettings', uid, 'customThemes', safeId);
  const baseThemeId = normalizeThemeId(preset.baseThemeId);
  const cleanColors = sanitizeEditableColorsFull(preset.colors, baseThemeId);
  const cleanName = (safeOptionalTrim(preset.name, 60) ?? 'Custom Luxury Theme').slice(0, 60);
  const isDark = isHexColorDark(cleanColors.bgPrimary);

  try {
    const snap = await getDoc(ref);
    if (!snap.exists()) {
      await setDoc(ref, {
        ownerId: uid,
        name: cleanName,
        baseThemeId,
        isDark,
        colors: cleanColors,
        createdAt: serverTimestamp(),
        updatedAt: serverTimestamp(),
      });
    } else {
      await updateDoc(ref, {
        name: cleanName,
        baseThemeId,
        isDark,
        colors: cleanColors,
        updatedAt: serverTimestamp(),
      });
    }
    const nowIso = new Date().toISOString();
    return {
      id: safeId,
      ownerId: uid,
      name: cleanName,
      baseThemeId,
      isDark,
      colors: cleanColors,
      createdAt: preset.createdAt || nowIso,
      updatedAt: nowIso,
    };
  } catch (error) {
    handleFirestoreError(error, OperationType.WRITE, path);
  }
}

export async function deleteCustomThemeDoc(uid: string, presetId: string): Promise<void> {
  const safeId = presetId.trim().slice(0, 80).replace(/[^a-zA-Z0-9_\-]/g, '_');
  const path = `userSettings/${uid}/customThemes/${safeId}`;
  try {
    await deleteDoc(doc(db, 'userSettings', uid, 'customThemes', safeId));
  } catch (error) {
    handleFirestoreError(error, OperationType.DELETE, path);
  }
}

export async function clearAllCustomThemesDoc(uid: string): Promise<void> {
  const path = `userSettings/${uid}/customThemes`;
  try {
    const q = query(
      collection(db, 'userSettings', uid, 'customThemes'),
      where('ownerId', '==', uid),
      limit(MAX_CUSTOM_THEMES),
    );
    const snap = await getDocs(q);
    if (snap.empty) return;
    const batch = writeBatch(db);
    snap.docs.forEach((d) => batch.delete(d.ref));
    await batch.commit();
  } catch (error) {
    handleFirestoreError(error, OperationType.DELETE, path);
  }
}

export async function saveVoiceSettingsDoc(
  uid: string,
  prefs: Omit<VoicePreferenceState, 'updatedAt'>,
): Promise<void> {
  const path = `voiceSettings/${uid}`;
  const ref = doc(db, 'voiceSettings', uid);
  const cleanVoiceUri = safeOptionalTrim(prefs.selectedVoiceURI, 160);
  const cleanUrduVoiceId = safeOptionalTrim(prefs.urduVoiceId, 80);
  const speechRateRaw =
    typeof prefs.speechRate === 'number' && Number.isFinite(prefs.speechRate)
      ? prefs.speechRate
      : 1.0;
  const speechPitchRaw =
    typeof prefs.speechPitch === 'number' && Number.isFinite(prefs.speechPitch)
      ? prefs.speechPitch
      : 1.0;

  const payload = {
    ownerId: uid,
    preferredLanguage: sanitizeLang(prefs.preferredLanguage),
    responseLanguage: sanitizeLang(prefs.responseLanguage),
    voiceResponsesEnabled: Boolean(prefs.voiceResponsesEnabled),
    speechRate: Math.min(1.5, Math.max(0.7, Number(speechRateRaw.toFixed(2)))),
    speechPitch: Math.min(1.4, Math.max(0.7, Number(speechPitchRaw.toFixed(2)))),
    ...(cleanVoiceUri ? { selectedVoiceURI: cleanVoiceUri } : {}),
    voiceEngine:
      prefs.voiceEngine === 'gemini-cloud' || prefs.voiceEngine === 'device-native'
        ? prefs.voiceEngine
        : 'auto',
    ...(cleanUrduVoiceId ? { urduVoiceId: cleanUrduVoiceId } : {}),
    englishAccent:
      prefs.englishAccent === 'en-US' || prefs.englishAccent === 'en-GB'
        ? prefs.englishAccent
        : 'auto',
    voiceGender:
      prefs.voiceGender === 'female' || prefs.voiceGender === 'male'
        ? prefs.voiceGender
        : 'any',
    interruptOnSpeech: Boolean(prefs.interruptOnSpeech),
    updatedAt: serverTimestamp(),
  };

  try {
    const snap = await getDoc(ref);
    if (!snap.exists()) {
      await setDoc(ref, payload);
    } else {
      await updateDoc(ref, payload);
    }
  } catch (error) {
    handleFirestoreError(error, OperationType.WRITE, path);
  }
}

export async function registerCurrentWebDevice(uid: string): Promise<'active' | 'revoked'> {
  const deviceId = `web_${uid.slice(0, 24).replace(/[^a-zA-Z0-9_\-]/g, '')}`;
  const path = `devices/${deviceId}`;
  const ref = doc(db, 'devices', deviceId);
  const label =
    typeof navigator !== 'undefined'
      ? `Web Console (${navigator.platform || 'Browser'})`.slice(0, 80)
      : 'Web Console';

  let snap;
  try {
    snap = await getDoc(ref);
  } catch (error) {
    handleFirestoreError(error, OperationType.GET, path);
  }

  if (!snap.exists()) {
    try {
      await setDoc(ref, {
        ownerId: uid,
        deviceName: label,
        platform: 'web',
        status: 'active',
        lastSeenAt: serverTimestamp(),
        createdAt: serverTimestamp(),
      });
      return 'active';
    } catch (error) {
      handleFirestoreError(error, OperationType.CREATE, path);
    }
  }

  const existingData = snap.data();
  if (existingData?.status === 'revoked') {
    return 'revoked';
  }

  try {
    await updateDoc(ref, {
      deviceName: label,
      status: 'active',
      lastSeenAt: serverTimestamp(),
    });
    return 'active';
  } catch (error) {
    handleFirestoreError(error, OperationType.UPDATE, path);
  }
}

export async function loadUserDevices(uid: string): Promise<DeviceSummary[]> {
  try {
    const q = query(collection(db, 'devices'), where('ownerId', '==', uid), limit(15));
    const snap = await getDocs(q);
    return snap.docs.map((d) => {
      const data = d.data();
      return {
        id: d.id,
        deviceName: String(data.deviceName || 'Device'),
        userNickname: typeof data.userNickname === 'string' ? data.userNickname : null,
        platform: data.platform === 'android' ? 'android' : 'web',
        status: data.status === 'revoked' ? 'revoked' : 'active',
        appVersion: typeof data.appVersion === 'string' ? data.appVersion : null,
        androidVersion: typeof data.androidVersion === 'string' ? data.androidVersion : null,
        notificationPermissionGranted:
          typeof data.notificationPermissionGranted === 'boolean'
            ? data.notificationPermissionGranted
            : undefined,
        listenerActive:
          typeof data.listenerActive === 'boolean' ? data.listenerActive : undefined,
        pairedAt: typeof data.pairedAt === 'string' ? data.pairedAt : null,
        revokedAt: typeof data.revokedAt === 'string' ? data.revokedAt : null,
        lastSeenAt: timestampToIso(data.lastSeenAt),
      };
    });
  } catch (error) {
    handleFirestoreError(error, OperationType.LIST, 'devices');
  }
}

export async function revokeDeviceDoc(_uid: string, deviceId: string): Promise<void> {
  const path = `devices/${deviceId}`;
  const ref = doc(db, 'devices', deviceId);
  try {
    const snap = await getDoc(ref);
    if (!snap.exists()) return;
    if (snap.data().status === 'revoked') return;
    await updateDoc(ref, {
      status: 'revoked',
      listenerActive: false,
      revokedAt: new Date().toISOString().slice(0, 40),
      lastSeenAt: serverTimestamp(),
    });
  } catch (error) {
    handleFirestoreError(error, OperationType.UPDATE, path);
  }
}

function sanitizePackageName(val: unknown): WhatsAppPackageName {
  return val === 'com.whatsapp.w4b' ? 'com.whatsapp.w4b' : 'com.whatsapp';
}

function sanitizeNotificationActionStatus(val: unknown): NotificationActionStatus {
  if (
    val === 'draft_prepared' ||
    val === 'replied_remote_input' ||
    val === 'opened_intent' ||
    val === 'failed'
  ) {
    return val;
  }
  return 'captured';
}

export async function loadUserNotificationEvents(
  uid: string,
): Promise<WhatsAppNotificationEvent[]> {
  try {
    const q = query(
      collection(db, 'notificationEvents'),
      where('ownerId', '==', uid),
      limit(60),
    );
    const snap = await getDocs(q);
    const items = snap.docs.map((d) => {
      const data = d.data();
      return {
        id: d.id,
        ownerId: String(data.ownerId || uid),
        deviceId: String(data.deviceId || ''),
        packageName: sanitizePackageName(data.packageName),
        senderName: String(data.senderName || 'WhatsApp Contact'),
        messageText: String(data.messageText || ''),
        conversationTitle:
          typeof data.conversationTitle === 'string' ? data.conversationTitle : null,
        isGroup: Boolean(data.isGroup),
        remoteInputAvailable: Boolean(data.remoteInputAvailable),
        actionStatus: sanitizeNotificationActionStatus(data.actionStatus),
        dedupKey: String(data.dedupKey || d.id),
        receivedAt: timestampToIso(data.receivedAt ?? data.createdAt),
      } satisfies WhatsAppNotificationEvent;
    });
    return items.sort(
      (a, b) => new Date(b.receivedAt).getTime() - new Date(a.receivedAt).getTime(),
    );
  } catch (error) {
    handleFirestoreError(error, OperationType.LIST, 'notificationEvents');
  }
}

export async function clearUserNotificationEventsDoc(uid: string): Promise<number> {
  try {
    const q = query(
      collection(db, 'notificationEvents'),
      where('ownerId', '==', uid),
      limit(60),
    );
    const snap = await getDocs(q);
    if (snap.empty) return 0;
    const batch = writeBatch(db);
    snap.docs.forEach((d) => batch.delete(d.ref));
    await batch.commit();
    return snap.size;
  } catch (error) {
    handleFirestoreError(error, OperationType.DELETE, 'notificationEvents');
  }
}

export interface PersistedChatTurn {
  id: string;
  role: 'user' | 'assistant';
  text: string;
  detectedLanguage: string;
  intent: string;
  model: string;
  routingPath?: string;
  latencyMs?: number;
  timestamp: string;
}

export async function appendConversationEventDoc(
  uid: string,
  turn: {
    role: 'user' | 'assistant';
    text: string;
    detectedLanguage?: string;
    intent?: string;
    model?: string;
    routingPath?: string;
    latencyMs?: number;
  },
): Promise<string> {
  const id = makeNewestFirstId('conv');
  const path = `conversationEvents/${id}`;
  try {
    await setDoc(doc(db, 'conversationEvents', id), {
      ownerId: uid,
      role: turn.role,
      text: turn.text.slice(0, 2000),
      detectedLanguage: (turn.detectedLanguage || 'English').slice(0, 60),
      intent: (turn.intent || 'general_conversation').slice(0, 60),
      model: (turn.model || 'user-input').slice(0, 60),
      ...(turn.routingPath ? { routingPath: turn.routingPath.slice(0, 40) } : {}),
      ...(typeof turn.latencyMs === 'number' ? { latencyMs: turn.latencyMs } : {}),
      createdAt: serverTimestamp(),
    });
    return id;
  } catch (error) {
    handleFirestoreError(error, OperationType.CREATE, path);
  }
}

export async function loadRecentConversationEvents(
  uid: string,
): Promise<PersistedChatTurn[]> {
  try {
    const q = query(
      collection(db, 'conversationEvents'),
      where('ownerId', '==', uid),
      limit(40),
    );
    const snap = await getDocs(q);
    const items = snap.docs.map((d) => {
      const data = d.data();
      return {
        id: d.id,
        role: (data.role === 'assistant' ? 'assistant' : 'user') as 'user' | 'assistant',
        text: String(data.text || ''),
        detectedLanguage: String(data.detectedLanguage || 'English'),
        intent: String(data.intent || 'general_conversation'),
        model: String(data.model || ''),
        routingPath: typeof data.routingPath === 'string' ? data.routingPath : undefined,
        latencyMs: typeof data.latencyMs === 'number' ? data.latencyMs : undefined,
        timestamp: timestampToIso(data.createdAt),
      };
    });
    // Sort chronologically oldest -> newest for chat display
    return items.sort(
      (a, b) => new Date(a.timestamp).getTime() - new Date(b.timestamp).getTime(),
    );
  } catch (error) {
    handleFirestoreError(error, OperationType.LIST, 'conversationEvents');
  }
}

export async function clearUserConversationEvents(uid: string): Promise<void> {
  try {
    const q = query(
      collection(db, 'conversationEvents'),
      where('ownerId', '==', uid),
      limit(50),
    );
    const snap = await getDocs(q);
    if (snap.empty) return;
    const batch = writeBatch(db);
    snap.docs.forEach((d) => batch.delete(d.ref));
    await batch.commit();
  } catch (error) {
    handleFirestoreError(error, OperationType.DELETE, 'conversationEvents');
  }
}

export async function appendActivityLogDoc(
  uid: string,
  entry: {
    category: ActivityCategory;
    action: string;
    detail: string;
    actor: ActivityActor;
  },
): Promise<ActivityLogEntry> {
  const id = makeNewestFirstId('log');
  const path = `activityLogs/${id}`;
  const cleanAction = safeTrim(entry.action).slice(0, 140) || 'Workspace event';
  const cleanDetail = safeTrim(entry.detail).slice(0, 400);
  try {
    await setDoc(doc(db, 'activityLogs', id), {
      ownerId: uid,
      category: entry.category,
      action: cleanAction,
      detail: cleanDetail,
      actor: entry.actor,
      createdAt: serverTimestamp(),
    });
    return {
      id,
      timestamp: new Date().toISOString(),
      category: entry.category,
      action: cleanAction,
      detail: cleanDetail,
      actor: entry.actor,
    };
  } catch (error) {
    handleFirestoreError(error, OperationType.CREATE, path);
  }
}

export async function loadRecentActivityLogs(uid: string): Promise<ActivityLogEntry[]> {
  try {
    const q = query(collection(db, 'activityLogs'), where('ownerId', '==', uid), limit(100));
    const snap = await getDocs(q);
    const entries = snap.docs.map((d) => {
      const data = d.data();
      return {
        id: d.id,
        timestamp: timestampToIso(data.createdAt),
        category: (data.category || 'system') as ActivityCategory,
        action: String(data.action || ''),
        detail: String(data.detail || ''),
        actor: (data.actor || 'System') as ActivityActor,
      };
    });
    return entries.sort(
      (a, b) => new Date(b.timestamp).getTime() - new Date(a.timestamp).getTime(),
    );
  } catch (error) {
    handleFirestoreError(error, OperationType.LIST, 'activityLogs');
  }
}

export async function deleteActivityLogDoc(uid: string, logId: string): Promise<boolean> {
  const cleanId = requireTrimmedString(logId, 'Activity log ID', 128);
  const path = `activityLogs/${cleanId}`;
  const ref = doc(db, 'activityLogs', cleanId);
  try {
    const snap = await getDoc(ref);
    if (!snap.exists()) return false;
    if (snap.data()?.ownerId !== uid) {
      throw new Error('Cannot delete an activity log belonging to another user.');
    }
    await deleteDoc(ref);
    return true;
  } catch (error) {
    handleFirestoreError(error, OperationType.DELETE, path);
  }
}

export async function deleteActivityLogsBatchDoc(
  uid: string,
  logIds: string[],
): Promise<number> {
  const targetIds = new Set(
    safeTrimArray(logIds, 100, 128),
  );
  if (targetIds.size === 0) return 0;

  try {
    const snap = await getDocs(
      query(collection(db, 'activityLogs'), where('ownerId', '==', uid), limit(400)),
    );
    const matching = snap.docs.filter((d) => targetIds.has(d.id));
    if (matching.length === 0) return 0;

    let deletedCount = 0;
    for (let i = 0; i < matching.length; i += 400) {
      const chunk = matching.slice(i, i + 400);
      const batch = writeBatch(db);
      chunk.forEach((d) => batch.delete(d.ref));
      await batch.commit();
      deletedCount += chunk.length;
    }
    return deletedCount;
  } catch (error) {
    handleFirestoreError(error, OperationType.DELETE, 'activityLogs');
  }
}

export async function clearAllUserActivityLogsDoc(uid: string): Promise<number> {
  try {
    let totalDeleted = 0;
    // Only delete activityLogs owned by this user; contacts, contactMemories, settings, and conversations remain intact.
    for (let round = 0; round < 10; round += 1) {
      const snap = await getDocs(
        query(collection(db, 'activityLogs'), where('ownerId', '==', uid), limit(400)),
      );
      if (snap.empty) break;
      const batch = writeBatch(db);
      snap.docs.forEach((d) => batch.delete(d.ref));
      await batch.commit();
      totalDeleted += snap.size;
      if (snap.size < 400) break;
    }
    return totalDeleted;
  } catch (error) {
    handleFirestoreError(error, OperationType.DELETE, 'activityLogs');
  }
}

export async function persistMessageDraftAction(
  uid: string,
  action: PendingSensitiveAction,
): Promise<void> {
  if (action.functionName !== 'prepare_whatsapp_message') return;
  const safeId = action.actionId.replace(/[^a-zA-Z0-9_\-]/g, '').slice(0, 128);
  const path = `messageEvents/${safeId}`;
  const ref = doc(db, 'messageEvents', safeId);

  let snap;
  try {
    snap = await getDoc(ref);
  } catch (error) {
    handleFirestoreError(error, OperationType.GET, path);
  }

  if (!snap.exists()) {
    try {
      await setDoc(ref, {
        ownerId: uid,
        recipientName: String(action.payload.recipientName || '').slice(0, 80),
        messageText: String(action.payload.messageText || '').slice(0, 1000),
        status: action.status,
        createdAt: serverTimestamp(),
        updatedAt: serverTimestamp(),
      });
    } catch (error) {
      handleFirestoreError(error, OperationType.CREATE, path);
    }
    return;
  }

  try {
    await updateDoc(ref, {
      status: action.status,
      updatedAt: serverTimestamp(),
    });
  } catch (error) {
    handleFirestoreError(error, OperationType.UPDATE, path);
  }
}

export function extractMetaForPersistedTurn(
  response: AiChatResponse,
): Omit<PersistedChatTurn, 'id' | 'role' | 'text' | 'timestamp'> {
  return {
    detectedLanguage: response.detectedLanguage,
    intent: response.intentAnalysis.intent,
    model: response.model,
    routingPath: response.routingPath,
    latencyMs: response.latencyMs,
  };
}

function sanitizeContactType(val: unknown): ContactType {
  return typeof val === 'string' && ALLOWED_CONTACT_TYPES.includes(val as ContactType)
    ? (val as ContactType)
    : 'personal';
}

function sanitizeMemoryCategory(val: unknown): MemoryCategory {
  return typeof val === 'string' && ALLOWED_MEMORY_CATEGORIES.has(val as MemoryCategory)
    ? (val as MemoryCategory)
    : 'important_notes';
}

function sanitizeMemoryImportance(val: unknown): MemoryImportance {
  return val === 'low' || val === 'high' ? val : 'medium';
}

function sanitizeMemoryStatus(val: unknown): MemoryStatus {
  return val === 'approved' ||
    val === 'rejected' ||
    val === 'conflicted' ||
    val === 'outdated'
    ? val
    : 'proposed';
}

export async function loadUserContacts(uid: string): Promise<ContactRecord[]> {
  try {
    const q = query(collection(db, 'contacts'), where('ownerId', '==', uid), limit(150));
    const snap = await getDocs(q);
    const items = snap.docs.map((d) => {
      const data = d.data();
      return {
        id: d.id,
        ownerId: String(data.ownerId || uid),
        displayName: String(data.displayName || 'Contact'),
        contactType: sanitizeContactType(data.contactType),
        phoneNumber: typeof data.phoneNumber === 'string' ? data.phoneNumber : null,
        approved: typeof data.approved === 'boolean' ? data.approved : false,
        memoryEnabled: typeof data.memoryEnabled === 'boolean' ? data.memoryEnabled : true,
        lastInteractionAt:
          typeof data.lastInteractionAt === 'string' ? data.lastInteractionAt : null,
        createdAt: timestampToIso(data.createdAt),
        updatedAt: timestampToIso(data.updatedAt),
      } satisfies ContactRecord;
    });
    return items.sort(
      (a, b) => new Date(b.updatedAt).getTime() - new Date(a.updatedAt).getTime(),
    );
  } catch (error) {
    handleFirestoreError(error, OperationType.LIST, 'contacts');
  }
}

export async function createContactDoc(
  uid: string,
  input: {
    displayName: string;
    contactType: ContactType;
    phoneNumber?: string | null;
  },
): Promise<ContactRecord> {
  const id = makeNewestFirstId('ct');
  const path = `contacts/${id}`;
  const displayName = requireTrimmedString(input.displayName, 'Contact displayName', 100);
  const contactType = sanitizeContactType(input.contactType);
  const cleanPhone = safeOptionalTrim(input.phoneNumber, 30) ?? '';
  const nowIso = new Date().toISOString();

  try {
    await setDoc(doc(db, 'contacts', id), {
      ownerId: uid,
      displayName,
      contactType,
      ...(cleanPhone ? { phoneNumber: cleanPhone } : {}),
      approved: true,
      memoryEnabled: true,
      createdAt: serverTimestamp(),
      updatedAt: serverTimestamp(),
    });
    return {
      id,
      ownerId: uid,
      displayName,
      contactType,
      phoneNumber: cleanPhone || null,
      approved: true,
      memoryEnabled: true,
      lastInteractionAt: null,
      createdAt: nowIso,
      updatedAt: nowIso,
    };
  } catch (error) {
    handleFirestoreError(error, OperationType.CREATE, path);
  }
}

export async function updateContactDoc(
  _uid: string,
  contactId: string,
  patch: {
    displayName: string;
    contactType: ContactType;
    phoneNumber?: string | null;
    memoryEnabled: boolean;
  },
): Promise<void> {
  const path = `contacts/${contactId}`;
  const cleanDisplayName = requireTrimmedString(patch.displayName, 'Contact displayName', 100);
  const cleanPhone = safeOptionalTrim(patch.phoneNumber, 30) ?? '';
  try {
    await updateDoc(doc(db, 'contacts', contactId), {
      displayName: cleanDisplayName,
      contactType: sanitizeContactType(patch.contactType),
      phoneNumber: cleanPhone ? cleanPhone : deleteField(),
      memoryEnabled: Boolean(patch.memoryEnabled),
      updatedAt: serverTimestamp(),
    });
  } catch (error) {
    handleFirestoreError(error, OperationType.UPDATE, path);
  }
}

export async function setContactApprovalDoc(
  _uid: string,
  contactId: string,
  approved: boolean,
): Promise<void> {
  const path = `contacts/${contactId}`;
  try {
    await updateDoc(doc(db, 'contacts', contactId), {
      approved: Boolean(approved),
      updatedAt: serverTimestamp(),
    });
  } catch (error) {
    handleFirestoreError(error, OperationType.UPDATE, path);
  }
}

export async function toggleContactMemoryDoc(
  _uid: string,
  contactId: string,
  enabled: boolean,
): Promise<void> {
  const path = `contacts/${contactId}`;
  try {
    await updateDoc(doc(db, 'contacts', contactId), {
      memoryEnabled: Boolean(enabled),
      updatedAt: serverTimestamp(),
    });
  } catch (error) {
    handleFirestoreError(error, OperationType.UPDATE, path);
  }
}

export async function deleteContactWithMemoriesDoc(
  uid: string,
  contactId: string,
): Promise<void> {
  const path = `contacts/${contactId}`;
  try {
    // Query owner's memories with single-field filter (no composite index needed) and filter by contactId in JS
    const memSnap = await getDocs(
      query(collection(db, 'contactMemories'), where('ownerId', '==', uid), limit(400)),
    );
    const batch = writeBatch(db);
    memSnap.docs.forEach((d) => {
      if (d.data().contactId === contactId) {
        batch.delete(d.ref);
      }
    });
    batch.delete(doc(db, 'contacts', contactId));
    // Intentionally preserve conversationEvents so deleting a contact/memories never wipes conversation history
    await batch.commit();
  } catch (error) {
    handleFirestoreError(error, OperationType.DELETE, path);
  }
}

export async function loadAllUserContactMemories(uid: string): Promise<ContactMemoryRecord[]> {
  try {
    const q = query(collection(db, 'contactMemories'), where('ownerId', '==', uid), limit(300));
    const snap = await getDocs(q);
    const items = snap.docs.map((d) => {
      const data = d.data();
      return {
        id: d.id,
        ownerId: String(data.ownerId || uid),
        contactId: String(data.contactId || ''),
        category: sanitizeMemoryCategory(data.category),
        memoryTitle: String(data.memoryTitle || ''),
        memoryContent: String(data.memoryContent || ''),
        sourceEventIds: Array.isArray(data.sourceEventIds)
          ? data.sourceEventIds.filter((v): v is string => typeof v === 'string').slice(0, 10)
          : [],
        confidence:
          typeof data.confidence === 'number'
            ? Math.max(0, Math.min(1, data.confidence))
            : 0.8,
        importance: sanitizeMemoryImportance(data.importance),
        status: sanitizeMemoryStatus(data.status),
        userApproved: Boolean(data.userApproved),
        conflictWithMemoryId:
          typeof data.conflictWithMemoryId === 'string' ? data.conflictWithMemoryId : null,
        expirationAt: typeof data.expirationAt === 'string' ? data.expirationAt : null,
        lastUsedAt: typeof data.lastUsedAt === 'string' ? data.lastUsedAt : null,
        createdAt: timestampToIso(data.createdAt),
        updatedAt: timestampToIso(data.updatedAt),
      } satisfies ContactMemoryRecord;
    });
    return items.sort(
      (a, b) => new Date(b.updatedAt).getTime() - new Date(a.updatedAt).getTime(),
    );
  } catch (error) {
    handleFirestoreError(error, OperationType.LIST, 'contactMemories');
  }
}

export async function createContactMemoryDoc(
  uid: string,
  contactId: string,
  input: {
    category: MemoryCategory;
    memoryTitle: string;
    memoryContent: string;
    sourceEventIds?: string[];
    confidence: number;
    importance: MemoryImportance;
    status: MemoryStatus;
    userApproved: boolean;
    conflictWithMemoryId?: string | null;
    expirationAt?: string | null;
  },
): Promise<ContactMemoryRecord> {
  const id = makeNewestFirstId('mem');
  const path = `contactMemories/${id}`;
  const cleanTitle = requireTrimmedString(input.memoryTitle, 'Memory title', 140);
  const cleanContent = requireTrimmedString(input.memoryContent, 'Memory content', 600);
  const cleanSources = safeTrimArray(input.sourceEventIds, 10, 128);
  const cleanConfidence = Math.max(0, Math.min(1, Number(input.confidence.toFixed(2))));
  const cleanStatus = sanitizeMemoryStatus(input.status);
  const cleanCategory = sanitizeMemoryCategory(input.category);
  const cleanImportance = sanitizeMemoryImportance(input.importance);
  const cleanConflict = safeOptionalTrim(input.conflictWithMemoryId, 128) ?? '';
  const cleanExp = safeOptionalTrim(input.expirationAt, 40) ?? '';
  const nowIso = new Date().toISOString();

  try {
    await setDoc(doc(db, 'contactMemories', id), {
      ownerId: uid,
      contactId,
      category: cleanCategory,
      memoryTitle: cleanTitle,
      memoryContent: cleanContent,
      sourceEventIds: cleanSources,
      confidence: cleanConfidence,
      importance: cleanImportance,
      status: cleanStatus,
      userApproved: Boolean(input.userApproved),
      ...(cleanConflict ? { conflictWithMemoryId: cleanConflict } : {}),
      ...(cleanExp ? { expirationAt: cleanExp } : {}),
      createdAt: serverTimestamp(),
      updatedAt: serverTimestamp(),
    });
    return {
      id,
      ownerId: uid,
      contactId,
      category: cleanCategory,
      memoryTitle: cleanTitle,
      memoryContent: cleanContent,
      sourceEventIds: cleanSources,
      confidence: cleanConfidence,
      importance: cleanImportance,
      status: cleanStatus,
      userApproved: Boolean(input.userApproved),
      conflictWithMemoryId: cleanConflict || null,
      expirationAt: cleanExp || null,
      lastUsedAt: null,
      createdAt: nowIso,
      updatedAt: nowIso,
    };
  } catch (error) {
    handleFirestoreError(error, OperationType.CREATE, path);
  }
}

export async function updateContactMemoryDoc(
  _uid: string,
  memoryId: string,
  patch: {
    category: MemoryCategory;
    memoryTitle: string;
    memoryContent: string;
    importance: MemoryImportance;
    confidence: number;
    status: MemoryStatus;
    userApproved: boolean;
    conflictWithMemoryId?: string | null;
    expirationAt?: string | null;
  },
): Promise<void> {
  const path = `contactMemories/${memoryId}`;
  const cleanTitle = requireTrimmedString(patch.memoryTitle, 'Memory title', 140);
  const cleanContent = requireTrimmedString(patch.memoryContent, 'Memory content', 600);
  const cleanConflict = safeOptionalTrim(patch.conflictWithMemoryId, 128) ?? '';
  const cleanExp = safeOptionalTrim(patch.expirationAt, 40) ?? '';
  try {
    await updateDoc(doc(db, 'contactMemories', memoryId), {
      category: sanitizeMemoryCategory(patch.category),
      memoryTitle: cleanTitle,
      memoryContent: cleanContent,
      importance: sanitizeMemoryImportance(patch.importance),
      confidence: Math.max(0, Math.min(1, Number(patch.confidence.toFixed(2)))),
      status: sanitizeMemoryStatus(patch.status),
      userApproved: Boolean(patch.userApproved),
      conflictWithMemoryId: cleanConflict ? cleanConflict : deleteField(),
      expirationAt: cleanExp ? cleanExp : deleteField(),
      updatedAt: serverTimestamp(),
    });
  } catch (error) {
    handleFirestoreError(error, OperationType.UPDATE, path);
  }
}

export async function resolveContactMemoryDoc(
  _uid: string,
  memoryId: string,
  decision: 'approve' | 'reject' | 'outdated',
): Promise<void> {
  const path = `contactMemories/${memoryId}`;
  const nextStatus: MemoryStatus =
    decision === 'approve' ? 'approved' : decision === 'reject' ? 'rejected' : 'outdated';
  try {
    await updateDoc(doc(db, 'contactMemories', memoryId), {
      status: nextStatus,
      userApproved: decision === 'approve',
      conflictWithMemoryId: deleteField(),
      updatedAt: serverTimestamp(),
    });
  } catch (error) {
    handleFirestoreError(error, OperationType.UPDATE, path);
  }
}

export async function markMemoriesUsedDoc(
  _uid: string,
  memoryIds: string[],
): Promise<void> {
  if (memoryIds.length === 0) return;
  const nowIso = new Date().toISOString().slice(0, 40);
  try {
    const batch = writeBatch(db);
    memoryIds.slice(0, 10).forEach((id) => {
      batch.update(doc(db, 'contactMemories', id), {
        lastUsedAt: nowIso,
        updatedAt: serverTimestamp(),
      });
    });
    await batch.commit();
  } catch (error) {
    handleFirestoreError(error, OperationType.UPDATE, 'contactMemories');
  }
}

export async function deleteContactMemoryDoc(
  _uid: string,
  memoryId: string,
): Promise<void> {
  const path = `contactMemories/${memoryId}`;
  try {
    await deleteDoc(doc(db, 'contactMemories', memoryId));
  } catch (error) {
    handleFirestoreError(error, OperationType.DELETE, path);
  }
}

export async function clearContactMemoriesDoc(
  uid: string,
  contactId: string,
): Promise<number> {
  const path = `contactMemories/contact:${contactId}`;
  try {
    const snap = await getDocs(
      query(collection(db, 'contactMemories'), where('ownerId', '==', uid), limit(400)),
    );
    const matching = snap.docs.filter((d) => d.data().contactId === contactId);
    if (matching.length === 0) return 0;
    const batch = writeBatch(db);
    matching.forEach((d) => batch.delete(d.ref));
    // Note: conversationEvents are strictly preserved when clearing memories
    await batch.commit();
    return matching.length;
  } catch (error) {
    handleFirestoreError(error, OperationType.DELETE, path);
  }
}

// Phase 7: Communication Intelligence Persistence Helpers (zero-index single-field ownerId queries)
function sanitizeSafeId(raw: string): string {
  return raw.replace(/[^a-zA-Z0-9_\-]/g, '_').slice(0, 128);
}

function sanitizeCommPriority(val: unknown): CommunicationPriority {
  return val === 'critical' || val === 'high' || val === 'low' ? val : 'normal';
}

function sanitizeCommEventType(val: unknown): CommunicationEventType {
  return val === 'missed_call' || val === 'edited' || val === 'removed' ? val : 'message';
}

function sanitizeCommAnalysisStatus(val: unknown): CommunicationAnalysisStatus {
  if (val === 'partial' || val === 'unsupported' || val === 'expired' || val === 'removed') {
    return val;
  }
  return 'processed';
}

function sanitizeCommResponseStatus(val: unknown): CommunicationResponseStatus {
  if (
    val === 'draft_prepared' ||
    val === 'waiting_approval' ||
    val === 'responded' ||
    val === 'deferred' ||
    val === 'dismissed'
  ) {
    return val;
  }
  return 'needs_response';
}

function sanitizeSmartReplyLanguage(val: unknown): SmartReplyLanguage {
  return val === 'Urdu' || val === 'Roman Urdu' || val === 'Mixed' ? val : 'English';
}

function sanitizeSmartReplyStatus(val: unknown): SmartReplyStatus {
  if (
    val === 'saved' ||
    val === 'waiting_approval' ||
    val === 'approved' ||
    val === 'sent_remote_input' ||
    val === 'opened_intent' ||
    val === 'rejected'
  ) {
    return val;
  }
  return 'draft';
}

export async function loadUserCommunicationEvents(
  uid: string,
): Promise<CommunicationEventRecord[]> {
  try {
    const snap = await getDocs(
      query(collection(db, 'communicationEvents'), where('ownerId', '==', uid), limit(100)),
    );
    const items = snap.docs.map((d) => {
      const data = d.data();
      return {
        id: d.id,
        ownerId: String(data.ownerId || uid),
        sourceNotificationId: String(data.sourceNotificationId || d.id),
        dedupKey: String(data.dedupKey || d.id),
        packageName: sanitizePackageName(data.packageName),
        eventType: sanitizeCommEventType(data.eventType),
        senderName: String(data.senderName || 'WhatsApp Contact'),
        senderPhone: typeof data.senderPhone === 'string' ? data.senderPhone : null,
        conversationTitle:
          typeof data.conversationTitle === 'string' ? data.conversationTitle : null,
        isGroup: Boolean(data.isGroup),
        messageText: String(data.messageText || ''),
        matchedContactId:
          typeof data.matchedContactId === 'string' ? data.matchedContactId : null,
        matchedContactName:
          typeof data.matchedContactName === 'string' ? data.matchedContactName : null,
        matchingConfidence:
          typeof data.matchingConfidence === 'number' ? data.matchingConfidence : 0,
        mappingConfirmed: Boolean(data.mappingConfirmed),
        priority: sanitizeCommPriority(data.priority),
        priorityReason: String(data.priorityReason || ''),
        priorityConfidence:
          typeof data.priorityConfidence === 'number' ? data.priorityConfidence : 0.7,
        requiresConfirmation: Boolean(data.requiresConfirmation),
        analysisStatus: sanitizeCommAnalysisStatus(data.analysisStatus),
        analysisError: typeof data.analysisError === 'string' ? data.analysisError : null,
        summary: String(data.summary || ''),
        detectedIntents: Array.isArray(data.detectedIntents)
          ? data.detectedIntents.filter((x): x is string => typeof x === 'string')
          : [],
        deadlines: Array.isArray(data.deadlines)
          ? data.deadlines.filter((x): x is string => typeof x === 'string')
          : [],
        commitments: Array.isArray(data.commitments)
          ? data.commitments.filter((x): x is string => typeof x === 'string')
          : [],
        responseRequired: Boolean(data.responseRequired),
        responseStatus: sanitizeCommResponseStatus(data.responseStatus),
        remoteInputAvailable: Boolean(data.remoteInputAvailable),
        receivedAt: timestampToIso(data.receivedAt ?? data.createdAt),
        expiresAt: typeof data.expiresAt === 'string' ? data.expiresAt : null,
        createdAt: timestampToIso(data.createdAt),
        updatedAt: timestampToIso(data.updatedAt),
      } satisfies CommunicationEventRecord;
    });
    return items.sort(
      (a, b) => new Date(b.receivedAt).getTime() - new Date(a.receivedAt).getTime(),
    );
  } catch (error) {
    handleFirestoreError(error, OperationType.LIST, 'communicationEvents');
  }
}

export async function saveCommunicationEventDoc(
  uid: string,
  event: CommunicationEventRecord,
): Promise<void> {
  // A confirmed response is written only by the trusted backend after RemoteInput dispatch.
  if (event.responseStatus === 'responded') return;
  const safeId = sanitizeSafeId(event.id);
  const path = `communicationEvents/${safeId}`;
  const ref = doc(db, 'communicationEvents', safeId);
  try {
    const snap = await getDoc(ref);
    const payload = {
      ownerId: uid,
      sourceNotificationId: sanitizeSafeId(event.sourceNotificationId || safeId),
      dedupKey: event.dedupKey.slice(0, 128),
      packageName: sanitizePackageName(event.packageName),
      eventType: sanitizeCommEventType(event.eventType),
      senderName: event.senderName.slice(0, 100),
      ...(event.senderPhone ? { senderPhone: event.senderPhone.slice(0, 32) } : {}),
      ...(event.conversationTitle
        ? { conversationTitle: event.conversationTitle.slice(0, 120) }
        : {}),
      isGroup: Boolean(event.isGroup),
      messageText: event.messageText.slice(0, 1200),
      ...(event.matchedContactId
        ? { matchedContactId: sanitizeSafeId(event.matchedContactId) }
        : {}),
      ...(event.matchedContactName
        ? { matchedContactName: event.matchedContactName.slice(0, 100) }
        : {}),
      matchingConfidence: Math.max(0, Math.min(1, Number(event.matchingConfidence.toFixed(2)))),
      mappingConfirmed: Boolean(event.mappingConfirmed),
      priority: sanitizeCommPriority(event.priority),
      priorityReason: event.priorityReason.slice(0, 240),
      priorityConfidence: Math.max(0, Math.min(1, Number(event.priorityConfidence.toFixed(2)))),
      requiresConfirmation: Boolean(event.requiresConfirmation),
      analysisStatus: sanitizeCommAnalysisStatus(event.analysisStatus),
      ...(event.analysisError ? { analysisError: event.analysisError.slice(0, 240) } : {}),
      summary: event.summary.slice(0, 400),
      detectedIntents: event.detectedIntents.slice(0, 8).map((s) => s.slice(0, 80)),
      deadlines: event.deadlines.slice(0, 5).map((s) => s.slice(0, 120)),
      commitments: event.commitments.slice(0, 5).map((s) => s.slice(0, 140)),
      responseRequired: Boolean(event.responseRequired),
      responseStatus: sanitizeCommResponseStatus(event.responseStatus),
      remoteInputAvailable: Boolean(event.remoteInputAvailable),
      receivedAt: event.receivedAt.slice(0, 40),
      ...(event.expiresAt ? { expiresAt: event.expiresAt.slice(0, 40) } : {}),
      updatedAt: serverTimestamp(),
      ...(snap.exists() ? {} : { createdAt: serverTimestamp() }),
    };
    if (!snap.exists()) {
      await setDoc(ref, payload);
    } else {
      await updateDoc(ref, payload);
    }

    if (event.eventType === 'missed_call') {
      const callRef = doc(db, 'callEvents', safeId);
      const callSnap = await getDoc(callRef);
      const callPayload = {
        ownerId: uid,
        callerName: event.senderName.slice(0, 100),
        packageName: sanitizePackageName(event.packageName),
        callType: 'missed' as const,
        status:
          event.responseStatus === 'responded'
            ? ('responded' as const)
            : event.responseStatus === 'dismissed'
              ? ('dismissed' as const)
              : ('missed' as const),
        priority: sanitizeCommPriority(event.priority),
        receivedAt: event.receivedAt.slice(0, 40),
        updatedAt: serverTimestamp(),
        ...(callSnap.exists() ? {} : { createdAt: serverTimestamp() }),
      };
      if (!callSnap.exists()) {
        await setDoc(callRef, callPayload);
      } else {
        await updateDoc(callRef, {
          status: callPayload.status,
          priority: callPayload.priority,
          updatedAt: serverTimestamp(),
        });
      }
    }
  } catch (error) {
    handleFirestoreError(error, OperationType.WRITE, path);
  }
}

export async function loadUserSmartReplyDrafts(
  uid: string,
): Promise<SmartReplyDraftRecord[]> {
  try {
    const snap = await getDocs(
      query(collection(db, 'smartReplyDrafts'), where('ownerId', '==', uid), limit(100)),
    );
    const items = snap.docs.map((d) => {
      const data = d.data();
      return {
        id: d.id,
        ownerId: String(data.ownerId || uid),
        communicationEventId: String(data.communicationEventId || ''),
        contactId: typeof data.contactId === 'string' ? data.contactId : null,
        recipientName: String(data.recipientName || 'Contact'),
        tone: (typeof data.tone === 'string' ? data.tone : 'polite') as SmartReplyTone,
        language: sanitizeSmartReplyLanguage(data.language),
        draftText: String(data.draftText || ''),
        status: sanitizeSmartReplyStatus(data.status),
        userEdited: Boolean(data.userEdited),
        sourceEventIds: Array.isArray(data.sourceEventIds)
          ? data.sourceEventIds.filter((x): x is string => typeof x === 'string')
          : [],
        createdAt: timestampToIso(data.createdAt),
        updatedAt: timestampToIso(data.updatedAt),
      } satisfies SmartReplyDraftRecord;
    });
    return items.sort(
      (a, b) => new Date(b.updatedAt).getTime() - new Date(a.updatedAt).getTime(),
    );
  } catch (error) {
    handleFirestoreError(error, OperationType.LIST, 'smartReplyDrafts');
  }
}

export async function saveSmartReplyDraftDoc(
  uid: string,
  draft: SmartReplyDraftRecord,
): Promise<void> {
  // Protected lifecycle states are persisted by the authenticated Admin API only.
  if (['approved', 'sent_remote_input', 'opened_intent', 'rejected'].includes(draft.status)) {
    return;
  }
  const safeId = sanitizeSafeId(draft.id);
  const path = `smartReplyDrafts/${safeId}`;
  const ref = doc(db, 'smartReplyDrafts', safeId);
  try {
    const snap = await getDoc(ref);
    if (!snap.exists()) {
      await setDoc(ref, {
        ownerId: uid,
        communicationEventId: sanitizeSafeId(draft.communicationEventId),
        ...(draft.contactId ? { contactId: sanitizeSafeId(draft.contactId) } : {}),
        recipientName: draft.recipientName.slice(0, 100),
        tone: draft.tone,
        language: sanitizeSmartReplyLanguage(draft.language),
        draftText: draft.draftText.slice(0, 1000),
        status: sanitizeSmartReplyStatus(draft.status),
        userEdited: Boolean(draft.userEdited),
        sourceEventIds: draft.sourceEventIds.slice(0, 5).map(sanitizeSafeId),
        createdAt: serverTimestamp(),
        updatedAt: serverTimestamp(),
      });
    } else {
      await updateDoc(ref, {
        draftText: draft.draftText.slice(0, 1000),
        tone: draft.tone,
        language: sanitizeSmartReplyLanguage(draft.language),
        status: sanitizeSmartReplyStatus(draft.status),
        userEdited: Boolean(draft.userEdited),
        updatedAt: serverTimestamp(),
      });
    }
  } catch (error) {
    handleFirestoreError(error, OperationType.WRITE, path);
  }
}

export async function loadUserCommunicationSuggestions(
  uid: string,
): Promise<CommunicationSuggestionRecord[]> {
  try {
    const snap = await getDocs(
      query(collection(db, 'communicationSuggestions'), where('ownerId', '==', uid), limit(100)),
    );
    const items = snap.docs.map((d) => {
      const data = d.data();
      return {
        id: d.id,
        ownerId: String(data.ownerId || uid),
        communicationEventId: String(data.communicationEventId || ''),
        suggestionType:
          data.suggestionType === 'reminder' || data.suggestionType === 'follow_up'
            ? data.suggestionType
            : 'task',
        title: String(data.title || ''),
        explanation: String(data.explanation || ''),
        suggestedDate: typeof data.suggestedDate === 'string' ? data.suggestedDate : null,
        suggestedTime: typeof data.suggestedTime === 'string' ? data.suggestedTime : null,
        confidence: typeof data.confidence === 'number' ? data.confidence : 0.75,
        status:
          data.status === 'approved' || data.status === 'dismissed' ? data.status : 'pending',
        createdAt: timestampToIso(data.createdAt),
        updatedAt: timestampToIso(data.updatedAt),
      } satisfies CommunicationSuggestionRecord;
    });
    return items.sort(
      (a, b) => new Date(b.createdAt).getTime() - new Date(a.createdAt).getTime(),
    );
  } catch (error) {
    handleFirestoreError(error, OperationType.LIST, 'communicationSuggestions');
  }
}

export async function saveCommunicationSuggestionDoc(
  uid: string,
  suggestion: CommunicationSuggestionRecord,
): Promise<void> {
  const safeId = sanitizeSafeId(suggestion.id);
  const path = `communicationSuggestions/${safeId}`;
  const ref = doc(db, 'communicationSuggestions', safeId);
  try {
    const snap = await getDoc(ref);
    if (!snap.exists()) {
      await setDoc(ref, {
        ownerId: uid,
        communicationEventId: sanitizeSafeId(suggestion.communicationEventId),
        suggestionType: suggestion.suggestionType,
        title: suggestion.title.slice(0, 160),
        explanation: suggestion.explanation.slice(0, 300),
        ...(suggestion.suggestedDate
          ? { suggestedDate: suggestion.suggestedDate.slice(0, 20) }
          : {}),
        ...(suggestion.suggestedTime
          ? { suggestedTime: suggestion.suggestedTime.slice(0, 20) }
          : {}),
        confidence: Math.max(0, Math.min(1, Number(suggestion.confidence.toFixed(2)))),
        status: suggestion.status,
        createdAt: serverTimestamp(),
        updatedAt: serverTimestamp(),
      });
    } else {
      await updateDoc(ref, {
        status: suggestion.status,
        updatedAt: serverTimestamp(),
      });
    }
  } catch (error) {
    handleFirestoreError(error, OperationType.WRITE, path);
  }
}

export async function loadUserContactMappings(
  uid: string,
): Promise<ContactMappingRecord[]> {
  try {
    const snap = await getDocs(
      query(collection(db, 'contactMappings'), where('ownerId', '==', uid), limit(100)),
    );
    return snap.docs.map((d) => {
      const data = d.data();
      return {
        id: d.id,
        ownerId: String(data.ownerId || uid),
        senderKey: String(data.senderKey || ''),
        senderName: String(data.senderName || ''),
        phoneNumber: typeof data.phoneNumber === 'string' ? data.phoneNumber : null,
        contactId: typeof data.contactId === 'string' ? data.contactId : null,
        status: data.status === 'ignored' ? 'ignored' : 'confirmed',
        createdAt: timestampToIso(data.createdAt),
        updatedAt: timestampToIso(data.updatedAt),
      } satisfies ContactMappingRecord;
    });
  } catch (error) {
    handleFirestoreError(error, OperationType.LIST, 'contactMappings');
  }
}

export async function saveContactMappingDoc(
  uid: string,
  mapping: ContactMappingRecord,
): Promise<void> {
  const safeId = sanitizeSafeId(mapping.id);
  const path = `contactMappings/${safeId}`;
  const ref = doc(db, 'contactMappings', safeId);
  try {
    const snap = await getDoc(ref);
    const payload = {
      ownerId: uid,
      senderKey: mapping.senderKey.slice(0, 128),
      senderName: mapping.senderName.slice(0, 100),
      ...(mapping.phoneNumber ? { phoneNumber: mapping.phoneNumber.slice(0, 32) } : {}),
      ...(mapping.contactId ? { contactId: sanitizeSafeId(mapping.contactId) } : {}),
      status: mapping.status,
      updatedAt: serverTimestamp(),
      ...(snap.exists() ? {} : { createdAt: serverTimestamp() }),
    };
    if (!snap.exists()) {
      await setDoc(ref, payload);
    } else {
      await updateDoc(ref, payload);
    }
  } catch (error) {
    handleFirestoreError(error, OperationType.WRITE, path);
  }
}

export async function loadUserCommunicationSummaries(
  uid: string,
): Promise<CommunicationSummaryRecord[]> {
  try {
    const snap = await getDocs(
      query(collection(db, 'communicationSummaries'), where('ownerId', '==', uid), limit(40)),
    );
    const items = snap.docs.map((d) => {
      const data = d.data();
      return {
        id: d.id,
        ownerId: String(data.ownerId || uid),
        scope: data.scope as CommunicationSummaryRecord['scope'],
        contactId: typeof data.contactId === 'string' ? data.contactId : null,
        contactName: typeof data.contactName === 'string' ? data.contactName : null,
        timePeriodLabel: String(data.timePeriodLabel || 'Captured notifications'),
        coverageDisclosure: String(data.coverageDisclosure || ''),
        summaryText: String(data.summaryText || ''),
        eventCount: typeof data.eventCount === 'number' ? data.eventCount : 0,
        sourceEventIds: Array.isArray(data.sourceEventIds)
          ? data.sourceEventIds.filter((x): x is string => typeof x === 'string')
          : [],
        language: sanitizeSmartReplyLanguage(data.language),
        createdAt: timestampToIso(data.createdAt),
      } satisfies CommunicationSummaryRecord;
    });
    return items.sort(
      (a, b) => new Date(b.createdAt).getTime() - new Date(a.createdAt).getTime(),
    );
  } catch (error) {
    handleFirestoreError(error, OperationType.LIST, 'communicationSummaries');
  }
}

export async function saveCommunicationSummaryDoc(
  uid: string,
  summary: CommunicationSummaryRecord,
): Promise<void> {
  const safeId = sanitizeSafeId(summary.id);
  const path = `communicationSummaries/${safeId}`;
  try {
    await setDoc(doc(db, 'communicationSummaries', safeId), {
      ownerId: uid,
      scope: summary.scope,
      ...(summary.contactId ? { contactId: sanitizeSafeId(summary.contactId) } : {}),
      ...(summary.contactName ? { contactName: summary.contactName.slice(0, 100) } : {}),
      timePeriodLabel: summary.timePeriodLabel.slice(0, 80),
      coverageDisclosure: summary.coverageDisclosure.slice(0, 240),
      summaryText: summary.summaryText.slice(0, 1600),
      eventCount: Math.max(0, Math.floor(summary.eventCount)),
      sourceEventIds: summary.sourceEventIds.slice(0, 20).map(sanitizeSafeId),
      language: sanitizeSmartReplyLanguage(summary.language),
      createdAt: serverTimestamp(),
    });
  } catch (error) {
    handleFirestoreError(error, OperationType.CREATE, path);
  }
}

// Phase 8: Tasks, Smart Reminders & Automations Persistence Helpers

function sanitizeTaskPriority(val: unknown): TaskPriority {
  return val === 'critical' || val === 'high' || val === 'low' ? val : 'normal';
}

function sanitizeTaskCategory(val: unknown): TaskCategory {
  if (
    val === 'work' ||
    val === 'personal' ||
    val === 'whatsapp_followup' ||
    val === 'finance' ||
    val === 'health' ||
    val === 'study'
  ) {
    return val;
  }
  return 'general';
}

function sanitizeTaskStatus(val: unknown): TaskStatus {
  if (val === 'in_progress' || val === 'completed' || val === 'cancelled') {
    return val;
  }
  return 'pending';
}

function sanitizeRecurrence(val: unknown): TaskRecurrence {
  if (
    val === 'daily' ||
    val === 'weekly' ||
    val === 'monthly' ||
    val === 'weekdays' ||
    val === 'custom_days'
  ) {
    return val;
  }
  return 'none';
}

function sanitizeReminderStatus(val: unknown): ReminderStatus {
  if (val === 'snoozed' || val === 'triggered' || val === 'completed' || val === 'cancelled') {
    return val;
  }
  return 'upcoming';
}

function sanitizeReminderDeliveryStatus(val: unknown): ReminderDeliveryStatus {
  if (
    val === 'delivered' ||
    val === 'missed_catchup' ||
    val === 'snoozed' ||
    val === 'completed' ||
    val === 'cancelled' ||
    val === 'permission_blocked'
  ) {
    return val;
  }
  return 'pending';
}

function sanitizeAutomationTrigger(val: unknown): AutomationTriggerType {
  if (
    val === 'whatsapp_missed_call' ||
    val === 'keyword_match' ||
    val === 'high_priority_event' ||
    val === 'task_overdue' ||
    val === 'scheduled_routine' ||
    val === 'daily_digest'
  ) {
    return val;
  }
  return 'whatsapp_message_received';
}

function sanitizeAutomationAction(val: unknown): AutomationActionType {
  if (
    val === 'prepare_whatsapp_reply_draft' ||
    val === 'create_followup_task' ||
    val === 'create_smart_reminder' ||
    val === 'prepare_daily_digest'
  ) {
    return val;
  }
  return 'flag_for_approval';
}

function sanitizeAutomationExecStatus(val: unknown): AutomationExecutionStatus {
  if (
    val === 'failed' ||
    val === 'retrying' ||
    val === 'skipped_paused' ||
    val === 'skipped_quiet_hours' ||
    val === 'skipped_duplicate' ||
    val === 'awaiting_approval'
  ) {
    return val;
  }
  return 'success';
}

export async function loadUserTasks(uid: string): Promise<TaskRecord[]> {
  try {
    const snap = await getDocs(
      query(collection(db, 'tasks'), where('ownerId', '==', uid), limit(300)),
    );
    const items = snap.docs.map((d) => {
      const data = d.data();
      return {
        id: d.id,
        ownerId: String(data.ownerId || uid),
        title: String(data.title || 'Untitled Task'),
        description: String(data.description || ''),
        priority: sanitizeTaskPriority(data.priority),
        category: sanitizeTaskCategory(data.category),
        status: sanitizeTaskStatus(data.status),
        dueDate: typeof data.dueDate === 'string' ? data.dueDate : null,
        dueTime: typeof data.dueTime === 'string' ? data.dueTime : null,
        timezone: String(data.timezone || 'UTC'),
        recurrence: sanitizeRecurrence(data.recurrence),
        repeatIntervalDays:
          typeof data.repeatIntervalDays === 'number' ? data.repeatIntervalDays : null,
        sourceEventId: typeof data.sourceEventId === 'string' ? data.sourceEventId : null,
        sourceSuggestionId:
          typeof data.sourceSuggestionId === 'string' ? data.sourceSuggestionId : null,
        contactId: typeof data.contactId === 'string' ? data.contactId : null,
        contactName: typeof data.contactName === 'string' ? data.contactName : null,
        dedupKey: typeof data.dedupKey === 'string' ? data.dedupKey : null,
        completedAt: typeof data.completedAt === 'string' ? data.completedAt : null,
        createdAt: timestampToIso(data.createdAt),
        updatedAt: timestampToIso(data.updatedAt),
      } satisfies TaskRecord;
    });
    return items.sort(
      (a, b) => new Date(b.updatedAt).getTime() - new Date(a.updatedAt).getTime(),
    );
  } catch (error) {
    handleFirestoreError(error, OperationType.LIST, 'tasks');
  }
}

export async function saveTaskDoc(uid: string, task: TaskRecord): Promise<void> {
  const safeId = sanitizeSafeId(task.id);
  const path = `tasks/${safeId}`;
  const ref = doc(db, 'tasks', safeId);
  try {
    const snap = await getDoc(ref);
    const cleanTitle = safeTrim(task.title, 160) || 'Task';
    const cleanDesc = safeOptionalTrim(task.description, 1000);
    const cleanDueDate = safeOptionalTrim(task.dueDate, 20);
    const cleanDueTime = safeOptionalTrim(task.dueTime, 20);
    const cleanContactId = task.contactId ? sanitizeSafeId(task.contactId) : null;
    const cleanContactName = safeOptionalTrim(task.contactName, 100);
    const cleanCompletedAt = safeOptionalTrim(task.completedAt, 40);
    const cleanRepeatDays =
      typeof task.repeatIntervalDays === 'number' &&
      Number.isFinite(task.repeatIntervalDays) &&
      task.repeatIntervalDays >= 1
        ? Math.min(365, Math.round(task.repeatIntervalDays))
        : null;

    if (!snap.exists()) {
      await setDoc(ref, {
        ownerId: uid,
        title: cleanTitle,
        ...(cleanDesc ? { description: cleanDesc } : {}),
        priority: sanitizeTaskPriority(task.priority),
        category: sanitizeTaskCategory(task.category),
        status: sanitizeTaskStatus(task.status),
        ...(cleanDueDate ? { dueDate: cleanDueDate } : {}),
        ...(cleanDueTime ? { dueTime: cleanDueTime } : {}),
        timezone: (safeTrim(task.timezone, 80) || 'UTC').slice(0, 80),
        recurrence: sanitizeRecurrence(task.recurrence),
        ...(cleanRepeatDays !== null ? { repeatIntervalDays: cleanRepeatDays } : {}),
        ...(task.sourceEventId ? { sourceEventId: sanitizeSafeId(task.sourceEventId) } : {}),
        ...(task.sourceSuggestionId
          ? { sourceSuggestionId: sanitizeSafeId(task.sourceSuggestionId) }
          : {}),
        ...(cleanContactId ? { contactId: cleanContactId } : {}),
        ...(cleanContactName ? { contactName: cleanContactName } : {}),
        ...(task.dedupKey ? { dedupKey: task.dedupKey.slice(0, 128) } : {}),
        ...(cleanCompletedAt ? { completedAt: cleanCompletedAt } : {}),
        createdAt: serverTimestamp(),
        updatedAt: serverTimestamp(),
      });
    } else {
      if (snap.data().status === 'cancelled') return;
      await updateDoc(ref, {
        title: cleanTitle,
        description: cleanDesc ?? deleteField(),
        priority: sanitizeTaskPriority(task.priority),
        category: sanitizeTaskCategory(task.category),
        status: sanitizeTaskStatus(task.status),
        dueDate: cleanDueDate ?? deleteField(),
        dueTime: cleanDueTime ?? deleteField(),
        timezone: (safeTrim(task.timezone, 80) || 'UTC').slice(0, 80),
        recurrence: sanitizeRecurrence(task.recurrence),
        repeatIntervalDays: cleanRepeatDays !== null ? cleanRepeatDays : deleteField(),
        contactId: cleanContactId ?? deleteField(),
        contactName: cleanContactName ?? deleteField(),
        completedAt: cleanCompletedAt ?? deleteField(),
        updatedAt: serverTimestamp(),
      });
    }
  } catch (error) {
    handleFirestoreError(error, OperationType.WRITE, path);
  }
}

export async function deleteTaskDoc(_uid: string, taskId: string): Promise<void> {
  const safeId = sanitizeSafeId(taskId);
  const path = `tasks/${safeId}`;
  try {
    await deleteDoc(doc(db, 'tasks', safeId));
  } catch (error) {
    handleFirestoreError(error, OperationType.DELETE, path);
  }
}

export async function loadUserReminders(uid: string): Promise<ReminderRecord[]> {
  try {
    const snap = await getDocs(
      query(collection(db, 'reminders'), where('ownerId', '==', uid), limit(250)),
    );
    const items = snap.docs.map((d) => {
      const data = d.data();
      return {
        id: d.id,
        ownerId: String(data.ownerId || uid),
        title: String(data.title || 'Reminder'),
        message: String(data.message || ''),
        scheduledDate: String(data.scheduledDate || '2026-01-01'),
        scheduledTime: String(data.scheduledTime || '09:00'),
        timezone: String(data.timezone || 'UTC'),
        recurrence: sanitizeRecurrence(data.recurrence) as ReminderRecurrence,
        repeatIntervalDays:
          typeof data.repeatIntervalDays === 'number' ? data.repeatIntervalDays : null,
        status: sanitizeReminderStatus(data.status),
        deliveryStatus: sanitizeReminderDeliveryStatus(data.deliveryStatus),
        snoozeMinutes: typeof data.snoozeMinutes === 'number' ? data.snoozeMinutes : null,
        snoozedUntil: typeof data.snoozedUntil === 'string' ? data.snoozedUntil : null,
        nextTriggerAt: String(data.nextTriggerAt || timestampToIso(data.createdAt)),
        lastTriggeredAt:
          typeof data.lastTriggeredAt === 'string' ? data.lastTriggeredAt : null,
        dedupKey: String(data.dedupKey || `rem_${d.id}`),
        sourceEventId: typeof data.sourceEventId === 'string' ? data.sourceEventId : null,
        sourceTaskId: typeof data.sourceTaskId === 'string' ? data.sourceTaskId : null,
        contactId: typeof data.contactId === 'string' ? data.contactId : null,
        contactName: typeof data.contactName === 'string' ? data.contactName : null,
        createdAt: timestampToIso(data.createdAt),
        updatedAt: timestampToIso(data.updatedAt),
      } satisfies ReminderRecord;
    });
    return items.sort(
      (a, b) => new Date(a.nextTriggerAt).getTime() - new Date(b.nextTriggerAt).getTime(),
    );
  } catch (error) {
    handleFirestoreError(error, OperationType.LIST, 'reminders');
  }
}

export async function saveReminderDoc(uid: string, reminder: ReminderRecord): Promise<void> {
  const safeId = sanitizeSafeId(reminder.id);
  const path = `reminders/${safeId}`;
  const ref = doc(db, 'reminders', safeId);
  try {
    const snap = await getDoc(ref);
    const cleanTitle = safeTrim(reminder.title, 160) || 'Reminder';
    const cleanMessage = safeTrim(reminder.message, 600);
    const cleanDate = (safeTrim(reminder.scheduledDate, 20) || '2026-01-01').slice(0, 20);
    const cleanTime = (safeTrim(reminder.scheduledTime, 20) || '09:00').slice(0, 20);
    const cleanTz = (safeTrim(reminder.timezone, 80) || 'UTC').slice(0, 80);
    const cleanNextTrigger = (
      safeTrim(reminder.nextTriggerAt, 40) || new Date().toISOString()
    ).slice(0, 40);
    const cleanDedupKey = (
      safeTrim(reminder.dedupKey, 128) || `rem_${safeId}`
    ).slice(0, 128);
    const cleanRepeatDays =
      typeof reminder.repeatIntervalDays === 'number' &&
      Number.isFinite(reminder.repeatIntervalDays) &&
      reminder.repeatIntervalDays >= 1
        ? Math.min(365, Math.round(reminder.repeatIntervalDays))
        : null;
    const cleanSnoozeMins =
      typeof reminder.snoozeMinutes === 'number' &&
      Number.isFinite(reminder.snoozeMinutes) &&
      reminder.snoozeMinutes >= 1
        ? Math.min(10080, Math.round(reminder.snoozeMinutes))
        : null;
    const cleanSnoozedUntil = safeOptionalTrim(reminder.snoozedUntil, 40);
    const cleanLastTriggered = safeOptionalTrim(reminder.lastTriggeredAt, 40);

    if (!snap.exists()) {
      const initialStatus =
        reminder.status === 'snoozed' ? 'snoozed' : 'upcoming';
      await setDoc(ref, {
        ownerId: uid,
        title: cleanTitle,
        message: cleanMessage,
        scheduledDate: cleanDate,
        scheduledTime: cleanTime,
        timezone: cleanTz,
        recurrence: sanitizeRecurrence(reminder.recurrence),
        ...(cleanRepeatDays !== null ? { repeatIntervalDays: cleanRepeatDays } : {}),
        status: initialStatus,
        deliveryStatus: sanitizeReminderDeliveryStatus(reminder.deliveryStatus),
        ...(cleanSnoozeMins !== null ? { snoozeMinutes: cleanSnoozeMins } : {}),
        ...(cleanSnoozedUntil ? { snoozedUntil: cleanSnoozedUntil } : {}),
        nextTriggerAt: cleanNextTrigger,
        ...(cleanLastTriggered ? { lastTriggeredAt: cleanLastTriggered } : {}),
        dedupKey: cleanDedupKey.length >= 3 ? cleanDedupKey : `rem_${safeId}`,
        ...(reminder.sourceEventId
          ? { sourceEventId: sanitizeSafeId(reminder.sourceEventId) }
          : {}),
        ...(reminder.sourceTaskId
          ? { sourceTaskId: sanitizeSafeId(reminder.sourceTaskId) }
          : {}),
        ...(reminder.contactId ? { contactId: sanitizeSafeId(reminder.contactId) } : {}),
        ...(safeOptionalTrim(reminder.contactName, 100)
          ? { contactName: safeOptionalTrim(reminder.contactName, 100) }
          : {}),
        createdAt: serverTimestamp(),
        updatedAt: serverTimestamp(),
      });
    } else {
      const existingStatus = snap.data().status;
      if (existingStatus === 'completed' || existingStatus === 'cancelled') return;
      await updateDoc(ref, {
        title: cleanTitle,
        message: cleanMessage,
        scheduledDate: cleanDate,
        scheduledTime: cleanTime,
        timezone: cleanTz,
        recurrence: sanitizeRecurrence(reminder.recurrence),
        repeatIntervalDays: cleanRepeatDays !== null ? cleanRepeatDays : deleteField(),
        status: sanitizeReminderStatus(reminder.status),
        deliveryStatus: sanitizeReminderDeliveryStatus(reminder.deliveryStatus),
        snoozeMinutes: cleanSnoozeMins !== null ? cleanSnoozeMins : deleteField(),
        snoozedUntil: cleanSnoozedUntil ?? deleteField(),
        nextTriggerAt: cleanNextTrigger,
        lastTriggeredAt: cleanLastTriggered ?? deleteField(),
        updatedAt: serverTimestamp(),
      });
    }
  } catch (error) {
    handleFirestoreError(error, OperationType.WRITE, path);
  }
}

export async function deleteReminderDoc(_uid: string, reminderId: string): Promise<void> {
  const safeId = sanitizeSafeId(reminderId);
  const path = `reminders/${safeId}`;
  try {
    await deleteDoc(doc(db, 'reminders', safeId));
  } catch (error) {
    handleFirestoreError(error, OperationType.DELETE, path);
  }
}

export async function loadUserAutomationRules(uid: string): Promise<AutomationRuleRecord[]> {
  try {
    const snap = await getDocs(
      query(collection(db, 'automationRules'), where('ownerId', '==', uid), limit(100)),
    );
    const items = snap.docs.map((d) => {
      const data = d.data();
      const actionType = sanitizeAutomationAction(data.actionType);
      return {
        id: d.id,
        ownerId: String(data.ownerId || uid),
        name: String(data.name || 'Automation Rule'),
        description: String(data.description || ''),
        enabled: Boolean(data.enabled),
        triggerType: sanitizeAutomationTrigger(data.triggerType),
        conditionSenderMatch:
          typeof data.conditionSenderMatch === 'string' ? data.conditionSenderMatch : null,
        conditionKeywords: Array.isArray(data.conditionKeywords)
          ? data.conditionKeywords.filter((v): v is string => typeof v === 'string')
          : [],
        conditionMinPriority:
          typeof data.conditionMinPriority === 'string'
            ? sanitizeCommPriority(data.conditionMinPriority)
            : null,
        conditionContactType:
          typeof data.conditionContactType === 'string'
            ? sanitizeContactType(data.conditionContactType)
            : null,
        quietHoursStart:
          typeof data.quietHoursStart === 'string' ? data.quietHoursStart : null,
        quietHoursEnd: typeof data.quietHoursEnd === 'string' ? data.quietHoursEnd : null,
        actionType,
        actionDelayMinutes:
          typeof data.actionDelayMinutes === 'number' ? data.actionDelayMinutes : 0,
        actionTemplate: String(data.actionTemplate || ''),
        requiresUserApproval:
          actionType === 'prepare_whatsapp_reply_draft'
            ? true
            : Boolean(data.requiresUserApproval),
        maxRetries: typeof data.maxRetries === 'number' ? data.maxRetries : 1,
        retryCount: typeof data.retryCount === 'number' ? data.retryCount : 0,
        dedupWindowMinutes:
          typeof data.dedupWindowMinutes === 'number' ? data.dedupWindowMinutes : 30,
        scheduleCronOrTime:
          typeof data.scheduleCronOrTime === 'string' ? data.scheduleCronOrTime : null,
        timezone: String(data.timezone || 'UTC'),
        lastRunAt: typeof data.lastRunAt === 'string' ? data.lastRunAt : null,
        lastStatus:
          data.lastStatus === 'never_run'
            ? 'never_run'
            : sanitizeAutomationExecStatus(data.lastStatus),
        lastError: typeof data.lastError === 'string' ? data.lastError : null,
        runCount: typeof data.runCount === 'number' ? data.runCount : 0,
        createdAt: timestampToIso(data.createdAt),
        updatedAt: timestampToIso(data.updatedAt),
      } satisfies AutomationRuleRecord;
    });
    return items.sort(
      (a, b) => new Date(b.updatedAt).getTime() - new Date(a.updatedAt).getTime(),
    );
  } catch (error) {
    handleFirestoreError(error, OperationType.LIST, 'automationRules');
  }
}

export async function saveAutomationRuleDoc(
  uid: string,
  rule: AutomationRuleRecord,
): Promise<void> {
  const safeId = sanitizeSafeId(rule.id);
  const path = `automationRules/${safeId}`;
  const ref = doc(db, 'automationRules', safeId);
  try {
    const snap = await getDoc(ref);
    const actionType = sanitizeAutomationAction(rule.actionType);
    const cleanName = safeTrim(rule.name, 120) || 'Automation Rule';
    const cleanDesc = safeOptionalTrim(rule.description, 400);
    const cleanSender = safeOptionalTrim(rule.conditionSenderMatch, 100);
    const cleanKeywords = safeTrimArray(rule.conditionKeywords, 10, 60);
    const cleanQuietStart = safeOptionalTrim(rule.quietHoursStart, 10);
    const cleanQuietEnd = safeOptionalTrim(rule.quietHoursEnd, 10);
    const cleanSchedule = safeOptionalTrim(rule.scheduleCronOrTime, 40);
    const cleanLastRun = safeOptionalTrim(rule.lastRunAt, 40);
    const cleanLastError = safeOptionalTrim(rule.lastError, 240);
    const lastStatus =
      rule.lastStatus === 'never_run'
        ? 'never_run'
        : sanitizeAutomationExecStatus(rule.lastStatus);

    const commonFields = {
      name: cleanName,
      enabled: Boolean(rule.enabled),
      triggerType: sanitizeAutomationTrigger(rule.triggerType),
      conditionKeywords: cleanKeywords,
      actionType,
      actionDelayMinutes: Math.max(0, Math.min(10080, Math.round(rule.actionDelayMinutes || 0))),
      actionTemplate: safeTrim(rule.actionTemplate, 600),
      requiresUserApproval:
        actionType === 'prepare_whatsapp_reply_draft' ? true : Boolean(rule.requiresUserApproval),
      maxRetries: Math.max(0, Math.min(5, Math.round(rule.maxRetries ?? 1))),
      retryCount: Math.max(0, Math.min(5, Math.round(rule.retryCount ?? 0))),
      dedupWindowMinutes: Math.max(0, Math.min(10080, Math.round(rule.dedupWindowMinutes ?? 30))),
      timezone: (safeTrim(rule.timezone, 80) || 'UTC').slice(0, 80),
      lastStatus,
      runCount: Math.max(0, Math.min(1_000_000, Math.round(rule.runCount ?? 0))),
      updatedAt: serverTimestamp(),
    };

    if (!snap.exists()) {
      await setDoc(ref, {
        ownerId: uid,
        ...commonFields,
        ...(cleanDesc ? { description: cleanDesc } : {}),
        ...(cleanSender ? { conditionSenderMatch: cleanSender } : {}),
        ...(rule.conditionMinPriority
          ? { conditionMinPriority: sanitizeCommPriority(rule.conditionMinPriority) }
          : {}),
        ...(rule.conditionContactType
          ? { conditionContactType: sanitizeContactType(rule.conditionContactType) }
          : {}),
        ...(cleanQuietStart ? { quietHoursStart: cleanQuietStart } : {}),
        ...(cleanQuietEnd ? { quietHoursEnd: cleanQuietEnd } : {}),
        ...(cleanSchedule ? { scheduleCronOrTime: cleanSchedule } : {}),
        ...(cleanLastRun ? { lastRunAt: cleanLastRun } : {}),
        ...(cleanLastError ? { lastError: cleanLastError } : {}),
        createdAt: serverTimestamp(),
      });
    } else {
      await updateDoc(ref, {
        ...commonFields,
        description: cleanDesc ?? deleteField(),
        conditionSenderMatch: cleanSender ?? deleteField(),
        conditionMinPriority: rule.conditionMinPriority
          ? sanitizeCommPriority(rule.conditionMinPriority)
          : deleteField(),
        conditionContactType: rule.conditionContactType
          ? sanitizeContactType(rule.conditionContactType)
          : deleteField(),
        quietHoursStart: cleanQuietStart ?? deleteField(),
        quietHoursEnd: cleanQuietEnd ?? deleteField(),
        scheduleCronOrTime: cleanSchedule ?? deleteField(),
        lastRunAt: cleanLastRun ?? deleteField(),
        lastError: cleanLastError ?? deleteField(),
      });
    }
  } catch (error) {
    handleFirestoreError(error, OperationType.WRITE, path);
  }
}

export async function deleteAutomationRuleDoc(_uid: string, ruleId: string): Promise<void> {
  const safeId = sanitizeSafeId(ruleId);
  const path = `automationRules/${safeId}`;
  try {
    await deleteDoc(doc(db, 'automationRules', safeId));
  } catch (error) {
    handleFirestoreError(error, OperationType.DELETE, path);
  }
}

export async function loadUserAutomationExecutions(
  uid: string,
): Promise<AutomationExecutionRecord[]> {
  try {
    const snap = await getDocs(
      query(collection(db, 'automationExecutions'), where('ownerId', '==', uid), limit(100)),
    );
    const items = snap.docs.map((d) => {
      const data = d.data();
      return {
        id: d.id,
        ownerId: String(data.ownerId || uid),
        ruleId: String(data.ruleId || ''),
        ruleName: String(data.ruleName || 'Automation Rule'),
        triggerType: sanitizeAutomationTrigger(data.triggerType),
        actionType: sanitizeAutomationAction(data.actionType),
        status: sanitizeAutomationExecStatus(data.status),
        attemptNumber: typeof data.attemptNumber === 'number' ? data.attemptNumber : 1,
        dedupKey: String(data.dedupKey || d.id),
        sourceEntityId: typeof data.sourceEntityId === 'string' ? data.sourceEntityId : null,
        createdEntityId: typeof data.createdEntityId === 'string' ? data.createdEntityId : null,
        summary: String(data.summary || 'Automation executed.'),
        errorMessage: typeof data.errorMessage === 'string' ? data.errorMessage : null,
        executedAt: String(data.executedAt || timestampToIso(data.createdAt)),
        createdAt: timestampToIso(data.createdAt),
      } satisfies AutomationExecutionRecord;
    });
    return items.sort(
      (a, b) => new Date(b.executedAt).getTime() - new Date(a.executedAt).getTime(),
    );
  } catch (error) {
    handleFirestoreError(error, OperationType.LIST, 'automationExecutions');
  }
}

export async function appendAutomationExecutionDoc(
  uid: string,
  execution: AutomationExecutionRecord,
): Promise<void> {
  const safeId = sanitizeSafeId(execution.id);
  const path = `automationExecutions/${safeId}`;
  try {
    const cleanSource = safeOptionalTrim(execution.sourceEntityId, 128);
    const cleanCreated = safeOptionalTrim(execution.createdEntityId, 128);
    const cleanError = safeOptionalTrim(execution.errorMessage, 240);
    await setDoc(doc(db, 'automationExecutions', safeId), {
      ownerId: uid,
      ruleId: sanitizeSafeId(execution.ruleId),
      ruleName: (safeTrim(execution.ruleName, 120) || 'Automation Rule').slice(0, 120),
      triggerType: sanitizeAutomationTrigger(execution.triggerType),
      actionType: sanitizeAutomationAction(execution.actionType),
      status: sanitizeAutomationExecStatus(execution.status),
      attemptNumber: Math.max(1, Math.min(6, Math.round(execution.attemptNumber || 1))),
      dedupKey: (safeTrim(execution.dedupKey, 128) || safeId).slice(0, 128),
      ...(cleanSource ? { sourceEntityId: cleanSource } : {}),
      ...(cleanCreated ? { createdEntityId: cleanCreated } : {}),
      summary: (safeTrim(execution.summary, 300) || 'Automation logged.').slice(0, 300),
      ...(cleanError ? { errorMessage: cleanError } : {}),
      executedAt: (safeTrim(execution.executedAt, 40) || new Date().toISOString()).slice(0, 40),
      createdAt: serverTimestamp(),
    });
  } catch (error) {
    handleFirestoreError(error, OperationType.CREATE, path);
  }
}



import 'dotenv/config';
import express from 'express';
import path from 'path';
import { fileURLToPath } from 'url';
import { safeOptionalTrim, safeTrim } from './src/utils/safeString.ts';
import {
  analyzeUserIntent,
  runAssistantChat,
  runAssistantChatStream,
  type QuotaTracker,
} from './server/ai/assistantEngine.ts';
import {
  classifyGeminiError,
  GEMINI_FALLBACK_MODEL,
  GEMINI_MODEL,
  GEMINI_SECONDARY_FALLBACK_MODEL,
  isGeminiConfigured,
} from './server/ai/geminiClient.ts';
import {
  detectDuplicateOrConflict,
  extractMemoryCandidates,
  searchContactMemories,
  validateManualMemoryInput,
} from './server/ai/contactMemoryService.ts';
import {
  applySmartReplyAction,
  CommunicationIntelligenceError,
  computeCommunicationDashboard,
  createApprovalDraftFromAutomation,
  decideCommunicationSuggestion,
  generateCommunicationSummary,
  generateSmartReplyDraft,
  getCommunicationSuggestionById,
  hydrateCommunicationStoreFromClient,
  replaceCommunicationStoreFromClient,
  listCommunicationEvents,
  mapUnknownSenderToContact,
  processWhatsAppEvents,
  updateCommunicationEventStatus,
} from './server/ai/communicationIntelligenceService.ts';
import {
  getLocalDateAndTime,
  normalizeTimezone,
  parseNaturalLanguageSchedule,
} from './server/planner/nlScheduleParser.ts';
import {
  buildPlannerDashboard,
  completeReminder,
  completeTask,
  computeTaskStatistics,
  createAutomationRule,
  createReminder,
  createTask,
  deleteAutomationRule,
  deleteReminder,
  deleteTask,
  evaluateAutomationRulesForEvent,
  executeAutomationRule,
  hydratePlannerStoreFromClient,
  replacePlannerStoreFromClient,
  listAutomationExecutions,
  listAutomationRules,
  listReminders,
  listTasks,
  PlannerError,
  reconcileUserReminders,
  rescheduleReminder,
  snoozeReminder,
  startBackgroundPlannerScheduler,
  isAutomationScheduleDue,
  toggleAutomationRule,
  updateAutomationRule,
  updateReminder,
  updateReminderDeliveryStatus,
  updateTask,
} from './server/planner/plannerService.ts';
import { deleteOwnedDocument, getOwnedDocument, listOwnedDocuments, saveOwnedDocument } from './server/userFirestoreRepository.ts';
import { claimAutomationOccurrence, settleAutomationOccurrence } from './server/planner/automationLeasePersistence.ts';
import { loadUserAiQuotaState, updateUserAiQuotaState } from './server/ai/quotaPersistence.ts';
import { getOrInitializeEmergencyPause, readPersistedEmergencyPause, setPersistedEmergencyPause } from './server/emergencyPausePersistence.ts';
import { applyUserAiPreferencesToState, createDefaultAiState, replaceUserAiState } from './server/ai/quotaService.ts';
import { assertFreeOnlyEligible } from './server/ai/providerRegistry.ts';
import { buildTrustedPersistedMemoryScope, isEligibleForMemoryExtraction } from './server/ai/validatedMemoryScope.ts';
import {
  clearPersistedNotificationEvents,
  listPersistedNotificationEvents,
  persistNotificationEvent,
  updatePersistedNotificationAction,
} from './server/notificationPersistence.ts';
import type { FunctionMemoryScope } from './server/ai/functionRegistry.ts';
import { ALLOWED_LANGUAGES_SET } from './server/ai/languagePolicy.ts';
import type { AutomationExecutionRecord, AutomationRuleRecord, ReminderRecord, TaskRecord } from './src/types/system.ts';
import {
  MAX_AUDIO_BYTES,
  normalizeSpokenHindiTranscript,
  SUPPORTED_AUDIO_MIME_TYPES,
  TRANSCRIPTION_MODEL,
  transcribeSpeechAudio,
} from './server/ai/voiceService.ts';
import {
  CLOUD_VOICE_CATALOG,
  PAKISTANI_URDU_ACCENT_NOTE,
  synthesizeSpeechAudio,
  TTS_MODEL,
} from './server/ai/ttsService.ts';
import {
  assertDeviceNotRevoked,
  assertDeviceRegistrationCapacity,
  assertRegisteredAndroidDevice as assertRegisteredAndroidDeviceInMemory,
  clearUserNotifications,
  computeCompanionStatus,
  DeviceSecurityError,
  generatePairingCodeForUser,
  getUserDevicesList,
  ingestWhatsAppNotifications,
  isValidDeviceId,
  listUserNotifications,
  recordNotificationActionResult,
  registerOrUpdateUserDevice,
  revokeUserDevice,
  syncDevicesIntoServerStore,
} from './server/devicePairingService.ts';
import {
  consumePairingCodeAndSaveOwnedDevice,
  createSecurePairingCode,
  persistPairingCode,
  saveOwnedDevice,
} from './server/devicePersistence.ts';
import {
  CURRENT_ACTIVE_PHASE,
  PHASE_STATUS_REGISTRY,
} from './src/data/phaseStatusRegistry.ts';
import {
  getExcludedPaidProviders,
  getProviderCatalog,
  getRoutingDiagnostics,
  getUserAiPreferences,
  getUserAiUsage,
  hydrateUserAiPreferencesFromPersisted,
  isProviderConfigured,
  ProviderServiceError,
  setUserAiPreferences,
  testProviderConnection,
} from './server/ai/providerRegistry.ts';
import {
  AuthVerificationError,
  readFirebaseProjectMeta,
  verifyFirebaseBearerToken,
  type VerifiedAuthUser,
} from './server/firebaseAdmin.ts';
import {
  MAX_CUSTOM_THEMES,
  normalizeHexColor,
  sanitizeCustomThemePreset,
  sanitizeDeviceThemePreference,
} from './src/utils/themeCustomization.ts';
import {
  ALLOWED_AI_PROVIDERS,
  createDefaultWorkspaceThemePreferences,
  EDITABLE_THEME_COLOR_KEYS,
  EXCLUDED_PAID_PROVIDERS,
  normalizeThemeId,
  type ActivityActor,
  type ActivityCategory,
  type ActivityLogEntry,
  type AiChatTurnInput,
  type CommunicationEventType,
  type CommunicationIntelligenceFilter,
  type CommunicationPriority,
  type CommunicationResponseStatus,
  type CommunicationSummaryScope,
  type ContactMemoryRecord,
  type ContactRecord,
  type CustomThemePreset,
  type EnglishAccentOption,
  type MemoryCategory,
  type MemoryStatus,
  type PendingSensitiveAction,
  type PreferredLanguage,
  type ReminderDeliveryStatus,
  type SmartReplyLanguage,
  type SmartReplyTone,
  type SystemStatusResponse,
  type VoiceCapabilitiesResponse,
  type VoiceEngineMode,
  type VoiceGenderFilter,
  type VoicePreferenceState,
  type VoiceRespondResponse,
  type WorkspaceThemePreferences,
} from './src/types/system.ts';

const __filename = fileURLToPath(import.meta.url);
const __dirname = path.dirname(__filename);

const PORT = Number(process.env.PORT || 3000);
const IS_PRODUCTION = process.env.NODE_ENV === 'production';
const MAX_CHAT_MESSAGE_CHARS = 2000;
const MAX_HISTORY_TURNS = 20;

const parsedDailyLimit = Number(process.env.AI_DAILY_REQUEST_LIMIT || 250);
const DAILY_REQUEST_LIMIT = Number.isFinite(parsedDailyLimit)
  ? Math.min(1000, Math.max(10, Math.floor(parsedDailyLimit)))
  : 250;

interface UserRuntimeState {
  emergencyPause: boolean;
  emergencyPauseUpdatedAt: string | null;
  voicePreferences: VoicePreferenceState;
  themePreferences: WorkspaceThemePreferences;
  activityLogs: ActivityLogEntry[];
  deletedActivityLogIds: Set<string>;
  activityLogsClearedBeforeIso: string | null;
  quotaDateUtc: string;
  requestsUsedToday: number;
  pendingActions: Map<string, PendingSensitiveAction>;
  contactsCount: number;
  memoryEntriesCount: number;
}

declare global {
  namespace Express {
    interface Request {
      authUser?: VerifiedAuthUser;
    }
  }
}

const serverStartedAt = Date.now();
const userStates = new Map<string, UserRuntimeState>();
const ACTIVITY_LOG_ID_REGEX = /^[a-zA-Z0-9_\-]{1,128}$/;

function getUtcDateKey(): string {
  return new Date().toISOString().slice(0, 10);
}

function createInitialUserState(): UserRuntimeState {
  return {
    emergencyPause: false,
    emergencyPauseUpdatedAt: null,
    voicePreferences: {
      preferredLanguage: 'auto',
      responseLanguage: 'auto',
      voiceResponsesEnabled: true,
      speechRate: 1.0,
      speechPitch: 1.0,
      selectedVoiceURI: null,
      voiceEngine: 'auto',
      urduVoiceId: 'Kore',
      englishAccent: 'auto',
      voiceGender: 'any',
      interruptOnSpeech: true,
      updatedAt: null,
    },
    themePreferences: createDefaultWorkspaceThemePreferences('luxury_obsidian'),
    activityLogs: [
      {
        id: `log-${Date.now()}`,
        timestamp: new Date().toISOString(),
        category: 'system',
        action: 'Phase 8 workspace initialized',
        detail: `Tasks, Reminders, Automations, Communication Intelligence, Multi-Provider AI (${GEMINI_MODEL}), Voice (${TRANSCRIPTION_MODEL}), and Firebase Auth/Firestore active.`,
        actor: 'System',
      },
    ],
    deletedActivityLogIds: new Set<string>(),
    activityLogsClearedBeforeIso: null,
    quotaDateUtc: getUtcDateKey(),
    requestsUsedToday: 0,
    pendingActions: new Map(),
    contactsCount: 0,
    memoryEntriesCount: 0,
  };
}

function getUserState(uid: string): UserRuntimeState {
  let state = userStates.get(uid);
  if (!state) {
    if (userStates.size >= 500) {
      const oldestKey = userStates.keys().next().value;
      if (oldestKey) userStates.delete(oldestKey);
    }
    state = createInitialUserState();
    userStates.set(uid, state);
  }
  const today = getUtcDateKey();
  if (state.quotaDateUtc !== today) {
    state.quotaDateUtc = today;
    state.requestsUsedToday = 0;
  }
  return state;
}

function createUserQuotaTracker(uid: string): QuotaTracker {
  return {
    consumeQuota(units = 1) {
      const state = getUserState(uid);
      if (state.requestsUsedToday + units > DAILY_REQUEST_LIMIT) {
        return {
          allowed: false,
          requestsUsedToday: state.requestsUsedToday,
          dailyRequestLimit: DAILY_REQUEST_LIMIT,
        };
      }
      state.requestsUsedToday += units;
      return {
        allowed: true,
        requestsUsedToday: state.requestsUsedToday,
        dailyRequestLimit: DAILY_REQUEST_LIMIT,
      };
    },
    getSnapshot() {
      const state = getUserState(uid);
      return {
        requestsUsedToday: state.requestsUsedToday,
        dailyRequestLimit: DAILY_REQUEST_LIMIT,
      };
    },
  };
}

function registerUserPendingAction(uid: string, action: PendingSensitiveAction): void {
  const state = getUserState(uid);
  if (state.pendingActions.size >= 100) {
    const oldestKey = state.pendingActions.keys().next().value;
    if (oldestKey) {
      state.pendingActions.delete(oldestKey);
    }
  }
  state.pendingActions.set(action.actionId, action);
}

function appendUserActivityLog(
  uid: string,
  category: ActivityCategory,
  action: string,
  detail: string,
  actor: ActivityActor = 'Web Console',
): void {
  const state = getUserState(uid);
  const entry: ActivityLogEntry = {
    id: `log-${Date.now()}-${Math.random().toString(36).slice(2, 7)}`,
    timestamp: new Date().toISOString(),
    category,
    action,
    detail,
    actor,
  };
  state.activityLogs = [entry, ...state.activityLogs].slice(0, 100);
}

function getVisibleActivityLogs(state: UserRuntimeState): ActivityLogEntry[] {
  const clearedMs = state.activityLogsClearedBeforeIso
    ? new Date(state.activityLogsClearedBeforeIso).getTime()
    : null;
  return state.activityLogs.filter((entry) => {
    if (state.deletedActivityLogIds.has(entry.id)) return false;
    if (clearedMs !== null && Number.isFinite(clearedMs)) {
      const entryMs = new Date(entry.timestamp).getTime();
      if (Number.isFinite(entryMs) && entryMs <= clearedMs) return false;
    }
    return true;
  });
}

function recordDeletedActivityTombstone(state: UserRuntimeState, logId: string): void {
  if (state.deletedActivityLogIds.size >= 1000) {
    const oldest = state.deletedActivityLogIds.values().next().value;
    if (oldest) state.deletedActivityLogIds.delete(oldest);
  }
  state.deletedActivityLogIds.add(logId);
}

function buildSystemStatus(authUser: VerifiedAuthUser): SystemStatusResponse {
  const state = getUserState(authUser.uid);
  const firebaseMeta = readFirebaseProjectMeta();
  const companion = computeCompanionStatus(authUser.uid);
  const commMetrics = computeCommunicationDashboard(authUser.uid);
  const plannerSummary = buildPlannerDashboard(authUser.uid, state.emergencyPause);
  const aiPrefs = getUserAiPreferences(authUser.uid);
  const aiUsage = getUserAiUsage(authUser.uid);
  const aiProviders = getProviderCatalog(authUser.uid);
  const activeProviderEntry = aiProviders.find((p) => p.id === aiPrefs.aiProvider);
  const activeConfigured = isProviderConfigured(aiPrefs.aiProvider);
  const anyAutoConfigured =
    aiPrefs.routingMode === 'automatic_free' &&
    aiProviders.some((p) => p.enabled && p.configured && p.autoRoutingEligible);

  return {
    currentPhase: CURRENT_ACTIVE_PHASE,
    phaseTitle: 'Tasks, Reminders, Automations & Luxury Theme Studio',
    serverTime: new Date().toISOString(),
    uptimeSeconds: Math.max(0, Math.floor((Date.now() - serverStartedAt) / 1000)),
    authenticatedUid: authUser.uid,
    emergencyPause: state.emergencyPause,
    emergencyPauseUpdatedAt: state.emergencyPauseUpdatedAt,
    aiEngine: {
      apiKeyConfigured: activeConfigured || anyAutoConfigured,
      initialized: activeConfigured || anyAutoConfigured,
      model: aiPrefs.aiModel,
      fallbackModel:
        aiPrefs.aiProvider === 'gemini'
          ? `${GEMINI_FALLBACK_MODEL} · ${GEMINI_SECONDARY_FALLBACK_MODEL}`
          : aiPrefs.routingMode === 'automatic_free'
            ? 'Automatic Free-Only Router'
            : aiPrefs.allowProviderFallback
              ? GEMINI_MODEL
              : 'Disabled (explicit opt-in required)',
      statusLabel: state.emergencyPause
        ? 'Paused by Emergency Stop'
        : activeConfigured
          ? `Active · ${activeProviderEntry?.displayName ?? aiPrefs.aiProvider} (${aiPrefs.aiModel})`
          : anyAutoConfigured
            ? 'Active · Automatic Free-Only Router'
            : `Not Configured · ${activeProviderEntry?.displayName ?? aiPrefs.aiProvider}`,
      dailyRequestLimit: DAILY_REQUEST_LIMIT,
      requestsUsedToday: state.requestsUsedToday,
    },
    aiPreferences: aiPrefs,
    aiUsage,
    aiProviders,
    excludedPaidProviders: getExcludedPaidProviders(),
    diagnosticLogs: getRoutingDiagnostics(authUser.uid),
    freeOnlyMode: true,
    phaseStatuses: PHASE_STATUS_REGISTRY,
    androidCompanion: companion.androidCompanion,
    whatsappIntegration: companion.whatsappIntegration,
    database: {
      firebaseConfigured: firebaseMeta.configured,
      authVerified: authUser.emailVerified,
      firestoreConnected: firebaseMeta.configured && authUser.emailVerified,
      statusLabel: !firebaseMeta.configured
        ? 'Firebase configuration missing on server'
        : authUser.emailVerified
          ? `Connected · Project ${firebaseMeta.projectId} (User-isolated Firestore)`
          : 'Authenticated · Verify email to unlock persistent Firestore writes',
    },
    counts: {
      contacts: state.contactsCount,
      unknownContacts: commMetrics.unknownSendersCount,
      pendingTasks: plannerSummary.stats.pendingCount + plannerSummary.stats.inProgressCount,
      upcomingReminders: plannerSummary.upcomingReminders.length,
      incomingNotifications: Math.max(
        companion.incomingNotificationsCount,
        commMetrics.totalProcessedEvents,
      ),
      missedCalls: commMetrics.missedCallsCount,
      activeAutomationRules: plannerSummary.activeAutomations.length,
      memoryEntries: state.memoryEntriesCount,
    },
    voicePreferences: state.voicePreferences,
    themePreferences: state.themePreferences,
    activityLogs: getVisibleActivityLogs(state),
  };
}

class OwnerSpoofError extends Error {
  constructor(message: string) {
    super(message);
    this.name = 'OwnerSpoofError';
  }
}

function sendAiError(res: express.Response, err: unknown): void {
  if (err instanceof OwnerSpoofError) {
    res.status(403).json({ error: err.message, code: 'OWNER_MISMATCH' });
    return;
  }
  if (err instanceof PlannerError) {
    res.status(err.statusCode).json({ error: err.message, code: err.code });
    return;
  }
  if (err instanceof CommunicationIntelligenceError) {
    res.status(err.statusCode).json({ error: err.message, code: err.code });
    return;
  }
  if (err instanceof ProviderServiceError) {
    res.status(err.statusCode).json({
      error: err.message,
      code: err.code,
      provider: err.provider,
    });
    return;
  }
  const classified = classifyGeminiError(err);
  res.status(classified.statusCode).json({
    error: classified.message,
    code: classified.code,
  });
}

async function persistPlannerTask(uid: string, task: TaskRecord): Promise<void> {
  if (process.env.VERCEL !== '1') return;
  try {
    await saveOwnedDocument(uid, 'tasks', task.id, task as unknown as Record<string, unknown>);
  } catch (error) {
    console.error('Planner task Firestore persistence failed:', error);
    throw new PlannerError('Task storage is temporarily unavailable. Please retry.', 503, 'PLANNER_PERSISTENCE_UNAVAILABLE');
  }
}

async function deletePersistedPlannerTask(uid: string, taskId: string): Promise<void> {
  if (process.env.VERCEL !== '1') return;
  try {
    await deleteOwnedDocument(uid, 'tasks', taskId);
  } catch (error) {
    console.error('Planner task Firestore deletion failed:', error);
    throw new PlannerError('Task storage is temporarily unavailable. Please retry.', 503, 'PLANNER_PERSISTENCE_UNAVAILABLE');
  }
}

async function persistCommunicationRecord(
  uid: string,
  collection: 'communicationEvents' | 'smartReplyDrafts' | 'communicationSuggestions' | 'contactMappings' | 'communicationSummaries',
  record: { id: string; ownerId: string } & Record<string, unknown>,
): Promise<void> {
  if (process.env.VERCEL !== '1') return;
  if (record.ownerId !== uid) {
    throw new CommunicationIntelligenceError('Cannot persist a communication record owned by another user.', 403, 'OWNER_MISMATCH');
  }
  try {
    await saveOwnedDocument(uid, collection, record.id, record);
  } catch (error) {
    console.error('Communication intelligence Firestore persistence failed:', error);
    throw new CommunicationIntelligenceError('Communication intelligence storage is temporarily unavailable. Please retry.', 503, 'INTELLIGENCE_PERSISTENCE_UNAVAILABLE');
  }
}

async function persistPlannerReminder(uid: string, reminder: ReminderRecord): Promise<void> {
  if (process.env.VERCEL !== '1') return;
  try {
    await saveOwnedDocument(uid, 'reminders', reminder.id, reminder as unknown as Record<string, unknown>);
  } catch (error) {
    console.error('Planner reminder Firestore persistence failed:', error);
    throw new PlannerError('Reminder storage is temporarily unavailable. Please retry.', 503, 'PLANNER_PERSISTENCE_UNAVAILABLE');
  }
}

async function deletePersistedPlannerReminder(uid: string, reminderId: string): Promise<void> {
  if (process.env.VERCEL !== '1') return;
  try {
    await deleteOwnedDocument(uid, 'reminders', reminderId);
  } catch (error) {
    console.error('Planner reminder Firestore deletion failed:', error);
    throw new PlannerError('Reminder storage is temporarily unavailable. Please retry.', 503, 'PLANNER_PERSISTENCE_UNAVAILABLE');
  }
}

async function persistAutomationRule(uid: string, rule: AutomationRuleRecord): Promise<void> {
  if (process.env.VERCEL !== '1') return;
  try {
    await saveOwnedDocument(uid, 'automationRules', rule.id, rule as unknown as Record<string, unknown>);
  } catch (error) {
    console.error('Automation rule Firestore persistence failed:', error);
    throw new PlannerError('Automation storage is temporarily unavailable. Please retry.', 503, 'PLANNER_PERSISTENCE_UNAVAILABLE');
  }
}

async function persistAutomationExecution(uid: string, execution: AutomationExecutionRecord): Promise<void> {
  if (process.env.VERCEL !== '1') return;
  try {
    await saveOwnedDocument(uid, 'automationExecutions', execution.id, execution as unknown as Record<string, unknown>);
  } catch (error) {
    console.error('Automation execution Firestore persistence failed:', error);
    throw new PlannerError('Automation history is temporarily unavailable. Please retry.', 503, 'PLANNER_PERSISTENCE_UNAVAILABLE');
  }
}

async function deletePersistedAutomationRule(uid: string, ruleId: string): Promise<void> {
  if (process.env.VERCEL !== '1') return;
  try {
    await deleteOwnedDocument(uid, 'automationRules', ruleId);
  } catch (error) {
    console.error('Automation rule Firestore deletion failed:', error);
    throw new PlannerError('Automation storage is temporarily unavailable. Please retry.', 503, 'PLANNER_PERSISTENCE_UNAVAILABLE');
  }
}

function assertNoForgedOwnerField(
  obj: Record<string, unknown>,
  verifiedUid: string,
): void {
  if (
    typeof obj.ownerId === 'string' &&
    obj.ownerId.trim() !== '' &&
    obj.ownerId !== verifiedUid
  ) {
    throw new OwnerSpoofError('Cross-user ownerId is forbidden.');
  }
  if (
    typeof obj.ownerUserId === 'string' &&
    obj.ownerUserId.trim() !== '' &&
    obj.ownerUserId !== verifiedUid
  ) {
    throw new OwnerSpoofError('Cross-user ownerUserId is forbidden.');
  }
}

function sanitizeIncomingContact(
  raw: unknown,
  verifiedUid: string,
): ContactRecord | null {
  if (!raw || typeof raw !== 'object' || Array.isArray(raw)) return null;
  const r = raw as Record<string, unknown>;
  assertNoForgedOwnerField(r, verifiedUid);

  const id = typeof r.id === 'string' ? r.id.trim().slice(0, 128) : '';
  const displayName = typeof r.displayName === 'string' ? r.displayName.trim().slice(0, 100) : '';
  if (!id || !displayName) return null;

  const contactType =
    r.contactType === 'work' ||
    r.contactType === 'family' ||
    r.contactType === 'client' ||
    r.contactType === 'other'
      ? r.contactType
      : 'personal';

  return {
    id,
    ownerId: verifiedUid,
    displayName,
    contactType,
    phoneNumber: typeof r.phoneNumber === 'string' ? r.phoneNumber.slice(0, 30) : null,
    // Missing trust metadata must fail closed; users can explicitly approve the contact in Contact Memory.
    approved: typeof r.approved === 'boolean' ? r.approved : false,
    memoryEnabled: typeof r.memoryEnabled === 'boolean' ? r.memoryEnabled : false,
    lastInteractionAt:
      typeof r.lastInteractionAt === 'string' ? r.lastInteractionAt.slice(0, 40) : null,
    createdAt: typeof r.createdAt === 'string' ? r.createdAt : new Date().toISOString(),
    updatedAt: typeof r.updatedAt === 'string' ? r.updatedAt : new Date().toISOString(),
  };
}

function sanitizeIncomingMemory(
  raw: unknown,
  verifiedUid: string,
): ContactMemoryRecord | null {
  if (!raw || typeof raw !== 'object' || Array.isArray(raw)) return null;
  const r = raw as Record<string, unknown>;
  assertNoForgedOwnerField(r, verifiedUid);

  const id = typeof r.id === 'string' ? r.id.trim().slice(0, 128) : '';
  const contactId = typeof r.contactId === 'string' ? r.contactId.trim().slice(0, 128) : '';
  const memoryTitle = typeof r.memoryTitle === 'string' ? r.memoryTitle.trim().slice(0, 140) : '';
  const memoryContent =
    typeof r.memoryContent === 'string' ? r.memoryContent.trim().slice(0, 600) : '';
  if (!id || !contactId || !memoryTitle || !memoryContent) return null;

  const statusRaw = typeof r.status === 'string' ? r.status : 'proposed';
  const status: MemoryStatus =
    statusRaw === 'approved' ||
    statusRaw === 'rejected' ||
    statusRaw === 'conflicted' ||
    statusRaw === 'outdated'
      ? statusRaw
      : 'proposed';

  const impRaw = typeof r.importance === 'string' ? r.importance : 'medium';
  const importance = impRaw === 'low' || impRaw === 'high' ? impRaw : 'medium';

  return {
    id,
    ownerId: verifiedUid,
    contactId,
    category: (typeof r.category === 'string' ? r.category : 'important_notes') as MemoryCategory,
    memoryTitle,
    memoryContent,
    sourceEventIds: Array.isArray(r.sourceEventIds)
      ? r.sourceEventIds.filter((v): v is string => typeof v === 'string').slice(0, 10)
      : [],
    confidence: typeof r.confidence === 'number' ? Math.max(0, Math.min(1, r.confidence)) : 0.8,
    importance,
    status,
    userApproved: Boolean(r.userApproved),
    conflictWithMemoryId:
      typeof r.conflictWithMemoryId === 'string' ? r.conflictWithMemoryId.slice(0, 128) : null,
    expirationAt: typeof r.expirationAt === 'string' ? r.expirationAt.slice(0, 40) : null,
    lastUsedAt: typeof r.lastUsedAt === 'string' ? r.lastUsedAt.slice(0, 40) : null,
    createdAt: typeof r.createdAt === 'string' ? r.createdAt : new Date().toISOString(),
    updatedAt: typeof r.updatedAt === 'string' ? r.updatedAt : new Date().toISOString(),
  };
}

function parseValidatedMemoryScope(
  body: Record<string, unknown>,
  verifiedUid: string,
): FunctionMemoryScope | undefined {
  assertNoForgedOwnerField(body, verifiedUid);
  const rawScope = body.memoryScope;
  if (!rawScope || typeof rawScope !== 'object' || Array.isArray(rawScope)) {
    return undefined;
  }
  const scopeObj = rawScope as Record<string, unknown>;
  assertNoForgedOwnerField(scopeObj, verifiedUid);

  const rawContacts = Array.isArray(scopeObj.contacts) ? scopeObj.contacts.slice(0, 150) : [];
  const rawMemories = Array.isArray(scopeObj.memories) ? scopeObj.memories.slice(0, 400) : [];

  const contacts: ContactRecord[] = [];
  for (const item of rawContacts) {
    const clean = sanitizeIncomingContact(item, verifiedUid);
    if (clean) contacts.push(clean);
  }
  const memories: ContactMemoryRecord[] = [];
  for (const item of rawMemories) {
    const clean = sanitizeIncomingMemory(item, verifiedUid);
    if (clean) memories.push(clean);
  }

  const timezone =
    typeof scopeObj.timezone === 'string' && scopeObj.timezone.trim()
      ? normalizeTimezone(scopeObj.timezone)
      : 'UTC';

  return {
    verifiedOwnerId: verifiedUid,
    contacts,
    memories,
    timezone,
  };
}

/**
 * Client memoryScope is a request hint, not an authority for contact trust.
 * On Vercel, trust metadata is reloaded from the verified user's Firestore
 * records before it can influence AI context or sender matching.
 */
async function loadValidatedMemoryScope(
  body: Record<string, unknown>,
  verifiedUid: string,
): Promise<FunctionMemoryScope | undefined> {
  const requestedScope = parseValidatedMemoryScope(body, verifiedUid);
  if (!requestedScope || process.env.VERCEL !== '1') return requestedScope;

  const [persistedContacts, persistedMemories] = await Promise.all([
    listOwnedDocuments<ContactRecord & Record<string, unknown>>(verifiedUid, 'contacts', 150),
    listOwnedDocuments<ContactMemoryRecord & Record<string, unknown>>(verifiedUid, 'contactMemories', 400),
  ]);

  return buildTrustedPersistedMemoryScope(requestedScope, verifiedUid, persistedContacts, persistedMemories);
}

function validateHistory(rawHistory: unknown): AiChatTurnInput[] | null {
  if (rawHistory === undefined) return [];
  if (!Array.isArray(rawHistory) || rawHistory.length > MAX_HISTORY_TURNS) {
    return null;
  }
  const sanitized: AiChatTurnInput[] = [];
  for (const item of rawHistory) {
    if (!item || typeof item !== 'object') return null;
    const record = item as Record<string, unknown>;
    if (record.role !== 'user' && record.role !== 'assistant') return null;
    if (typeof record.text !== 'string') return null;
    const trimmed = record.text.trim();
    if (trimmed.length === 0 || trimmed.length > MAX_CHAT_MESSAGE_CHARS) return null;
    sanitized.push({ role: record.role, text: trimmed });
  }
  return sanitized;
}

const requireAuth: express.RequestHandler = async (req, res, next) => {
  try {
    const authUser = await verifyFirebaseBearerToken(req.headers.authorization);
    req.authUser = authUser;
    next();
  } catch (err) {
    if (err instanceof AuthVerificationError) {
      res.status(err.statusCode).json({ error: err.message, code: err.code });
      return;
    }
    res.status(503).json({
      error: 'Authentication or device security checks are temporarily unavailable. Please retry.',
      code: 'SECURITY_CHECK_UNAVAILABLE',
    });
  }
};

const requireVerifiedAuth: express.RequestHandler = async (req, res, next) => {
  try {
    const authUser = await verifyFirebaseBearerToken(req.headers.authorization);
    if (!authUser.emailVerified) {
      res.status(403).json({
        error:
          'Email verification is required before modifying persistent data or running AI commands.',
        code: 'EMAIL_NOT_VERIFIED',
      });
      return;
    }
    const deviceId = req.header('x-device-id');
    assertDeviceNotRevoked(authUser.uid, deviceId);
    if (process.env.VERCEL === '1') {
      try {
        const persistedPause = await readPersistedEmergencyPause(authUser.uid);
        if (persistedPause) {
          const state = getUserState(authUser.uid);
          state.emergencyPause = persistedPause.emergencyPause;
          state.emergencyPauseUpdatedAt = persistedPause.emergencyPauseUpdatedAt;
        }
      } catch {
        res.status(503).json({
          error: 'Security settings are temporarily unavailable. Protected actions are blocked until they can be verified.',
          code: 'SECURITY_SETTINGS_UNAVAILABLE',
        });
        return;
      }
    }
    if (process.env.VERCEL === '1' && deviceId) {
      const persistedDevice = await getOwnedDocument(authUser.uid, 'devices', deviceId);
      if (persistedDevice?.status === 'revoked') {
        throw new DeviceSecurityError(
          'This companion device has been revoked. Pair a new session after signing in.',
          403,
          'DEVICE_REVOKED',
        );
      }
    }
    req.authUser = authUser;
    next();
  } catch (err) {
    if (err instanceof DeviceSecurityError) {
      res.status(err.statusCode).json({ error: err.message, code: err.code });
      return;
    }
    if (err instanceof AuthVerificationError) {
      res.status(err.statusCode).json({ error: err.message, code: err.code });
      return;
    }
    res.status(503).json({
      error: 'Authentication or device security checks are temporarily unavailable. Please retry.',
      code: 'SECURITY_CHECK_UNAVAILABLE',
    });
  }
};

async function assertRegisteredAndroidDevice(uid: string, deviceId: string): Promise<void> {
  if (!isValidDeviceId(deviceId)) {
    throw new DeviceSecurityError('A valid X-Device-Id header is required.', 400, 'INVALID_DEVICE_ID');
  }

  let device: Record<string, unknown> | undefined;
  if (process.env.VERCEL === '1') {
    const persisted = await getOwnedDocument(uid, 'devices', deviceId);
    if (persisted && typeof persisted === 'object') {
      device = persisted as Record<string, unknown>;
    }
  } else {
    assertRegisteredAndroidDeviceInMemory(uid, deviceId);
    return;
  }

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

export async function createApp(
  options: { startScheduler?: boolean; serveFrontend?: boolean } = {},
): Promise<express.Express> {
  const app = express();
  app.disable('x-powered-by');

  const smallJsonParser = express.json({ limit: '64kb' });
  const voiceAudioJsonParser = express.json({ limit: '6mb' });

  // General API rate limiter (120 req/min per IP)
  const generalCounts = new Map<string, { count: number; windowStart: number }>();
  app.use('/api', (req, res, next) => {
    const ip = req.ip || 'local';
    const now = Date.now();
    const record = generalCounts.get(ip);
    if (!record || now - record.windowStart > 60_000) {
      generalCounts.set(ip, { count: 1, windowStart: now });
      next();
      return;
    }
    if (record.count >= 120) {
      res.setHeader('Retry-After', '60');
      res.status(429).json({
        error: 'General API rate limit exceeded. Please wait before retrying.',
        code: 'RATE_LIMITED',
      });
      return;
    }
    record.count += 1;
    next();
  });

  // Dedicated stricter AI & Voice rate limiter (30 POST req/min per authenticated UID+IP)
  const aiCounts = new Map<string, { count: number; windowStart: number }>();
  const enforceAiRateLimit: express.RequestHandler = (req, res, next) => {
    if (req.method === 'GET' || !req.authUser) {
      next();
      return;
    }
    const key = `${req.authUser.uid}:${req.ip || 'local'}`;
    const now = Date.now();
    const record = aiCounts.get(key);
    if (!record || now - record.windowStart > 60_000) {
      aiCounts.set(key, { count: 1, windowStart: now });
      next();
      return;
    }
    if (record.count >= 30) {
      res.setHeader('Retry-After', '60');
      res.status(429).json({
        error: 'AI & voice request rate limit exceeded. Please wait briefly.',
        code: 'AI_RATE_LIMITED',
      });
      return;
    }
    record.count += 1;
    next();
  };

  // Use larger JSON body limit only for voice audio endpoints; keep 64kb everywhere else
  app.use('/api/voice', voiceAudioJsonParser);
  app.use((req, res, next) => {
    if (req.path.startsWith('/api/voice')) {
      next();
      return;
    }
    smallJsonParser(req, res, next);
  });

  // Vercel functions are stateless between invocations. Restore the complete
  // owner-bound AI quota snapshot before status/provider reads so usage, cooldowns,
  // diagnostics, and preferences survive cold starts. This middleware is read-only:
  // transactional quota writes remain authoritative and are never overwritten here.
  if (process.env.VERCEL === '1') {
    app.use(
      ['/api/system/status', '/api/ai/providers', '/api/ai/health', '/api/ai/diagnostics'],
      requireAuth,
      async (req, res, next) => {
        if (req.method !== 'GET') {
          next();
          return;
        }
        try {
          const uid = req.authUser!.uid;
          const persistedPause = await readPersistedEmergencyPause(uid);
          if (persistedPause) {
            const userState = getUserState(uid);
            userState.emergencyPause = persistedPause.emergencyPause;
            userState.emergencyPauseUpdatedAt = persistedPause.emergencyPauseUpdatedAt;
          }
          const persistedState = await loadUserAiQuotaState(uid, createDefaultAiState);
          replaceUserAiState(uid, persistedState);
          next();
        } catch (error) {
          console.error('AI quota Firestore hydration failed:', error);
          res.status(503).json({
            error: 'AI usage and provider status are temporarily unavailable. Please retry.',
            code: 'AI_QUOTA_PERSISTENCE_UNAVAILABLE',
          });
        }
      },
    );
  }

  // Restore the latest persisted preferences and provider cooldowns before an
  // authenticated AI operation on a serverless cold start. Durable usage writes
  // remain transaction-based in quotaEventPersistence; this read never writes a
  // potentially stale snapshot back to Firestore.
  if (process.env.VERCEL === '1') {
    app.use(
      [
        '/api/ai/providers/:providerId/test',
        '/api/ai/intent',
        '/api/ai/chat',
        '/api/voice/respond',
        '/api/memories/extract',
        '/api/intelligence/events/process',
        '/api/intelligence/drafts',
        '/api/intelligence/summaries',
      ],
      requireVerifiedAuth,
      async (req, res, next) => {
        try {
          const uid = req.authUser!.uid;
          const persistedState = await loadUserAiQuotaState(uid, createDefaultAiState);
          replaceUserAiState(uid, persistedState);
          next();
        } catch (error) {
          console.error('AI quota request hydration failed:', error);
          res.status(503).json({
            error: 'AI provider preferences and quota status are temporarily unavailable. Please retry.',
            code: 'AI_QUOTA_PERSISTENCE_UNAVAILABLE',
          });
        }
      },
    );
  }

  // Vercel functions are stateless between invocations. Rehydrate the planner
  // snapshot from the user's Firestore documents before every planner request.
  // The browser continues to own client-side Firestore writes after API changes.
  if (process.env.VERCEL === '1') {
    app.use(
      ['/api/planner', '/api/tasks', '/api/reminders', '/api/automations'],
      requireVerifiedAuth,
      async (req, res, next) => {
        try {
          const uid = req.authUser!.uid;
          const [tasks, reminders, rules, executions] = await Promise.all([
            listOwnedDocuments(uid, 'tasks', 400),
            listOwnedDocuments(uid, 'reminders', 300),
            listOwnedDocuments(uid, 'automationRules', 100),
            listOwnedDocuments(uid, 'automationExecutions', 300),
          ]);
          replacePlannerStoreFromClient({
            uid,
            tasks,
            reminders,
            automationRules: rules,
            automationExecutions: executions,
          });
          next();
        } catch (error) {
          console.error('Planner Firestore hydration failed:', error);
          res.status(503).json({
            error: 'Planner persistence is temporarily unavailable. Please retry.',
            code: 'PLANNER_PERSISTENCE_UNAVAILABLE',
          });
        }
      },
    );

    app.use(
      '/api/intelligence',
      requireVerifiedAuth,
      async (req, res, next) => {
        try {
          const uid = req.authUser!.uid;
          const [events, drafts, suggestions, mappings, summaries] = await Promise.all([
            listOwnedDocuments(uid, 'communicationEvents', 300),
            listOwnedDocuments(uid, 'smartReplyDrafts', 100),
            listOwnedDocuments(uid, 'communicationSuggestions', 100),
            listOwnedDocuments(uid, 'contactMappings', 100),
            listOwnedDocuments(uid, 'communicationSummaries', 50),
          ]);
          replaceCommunicationStoreFromClient({
            uid,
            events,
            drafts,
            suggestions,
            mappings,
            summaries,
          });
          next();
        } catch (error) {
          console.error('Communication intelligence Firestore hydration failed:', error);
          res.status(503).json({
            error: 'Communication intelligence persistence is temporarily unavailable. Please retry.',
            code: 'INTELLIGENCE_PERSISTENCE_UNAVAILABLE',
          });
        }
      },
    );
  }

  // Public health & capability metadata (contains zero user data or secrets)
  app.get('/api/health', (_req, res) => {
    const firebaseMeta = readFirebaseProjectMeta();
    res.json({
      ok: true,
      phase: CURRENT_ACTIVE_PHASE,
      freeOnlyMode: true,
      aiConfigured: isGeminiConfigured(),
      firebaseConfigured: firebaseMeta.configured,
      primaryModel: GEMINI_MODEL,
      fallbackModel: GEMINI_FALLBACK_MODEL,
      secondaryFallbackModel: GEMINI_SECONDARY_FALLBACK_MODEL,
      allowedProviders: ALLOWED_AI_PROVIDERS,
      excludedProviders: EXCLUDED_PAID_PROVIDERS.map((p) => p.id),
      transcriptionModel: TRANSCRIPTION_MODEL,
      supportedLanguages: ['English', 'Urdu', 'Roman Urdu'],
      serverTime: new Date().toISOString(),
    });
  });

  app.get('/api/voice/capabilities', (_req, res) => {
    const payload: VoiceCapabilitiesResponse = {
      transcriptionModel: TRANSCRIPTION_MODEL,
      ttsModel: TTS_MODEL,
      ttsTechnology: 'Gemini 3.8 Flash Lite TTS Cloud + Device/Browser SpeechSynthesis',
      interactionMode: 'push-to-talk',
      supportedLanguages: ['English', 'Urdu', 'Roman Urdu'],
      cloudVoices: CLOUD_VOICE_CATALOG,
      pakistaniUrduAccentNote: PAKISTANI_URDU_ACCENT_NOTE,
      maxAudioBytes: MAX_AUDIO_BYTES,
      supportedMimeTypes: SUPPORTED_AUDIO_MIME_TYPES,
      aiConfigured: isGeminiConfigured(),
      emergencyPause: false,
      quota: {
        requestsUsedToday: 0,
        dailyRequestLimit: DAILY_REQUEST_LIMIT,
      },
    };
    res.json(payload);
  });

  app.get('/api/voice/tts/voices', (_req, res) => {
    res.json({
      ttsModel: TTS_MODEL,
      aiConfigured: isGeminiConfigured(),
      cloudVoices: CLOUD_VOICE_CATALOG,
      pakistaniUrduAccentNote: PAKISTANI_URDU_ACCENT_NOTE,
    });
  });

  // Protected Auth session & system status routes
  app.get('/api/auth/session', requireAuth, (req, res) => {
    res.json({
      authenticated: true,
      user: req.authUser,
    });
  });

  app.post('/api/auth/audit', requireAuth, (req, res) => {
    const authUser = req.authUser!;
    const body = req.body ?? {};
    const eventType = typeof body.eventType === 'string' ? body.eventType : 'login';
    const labelMap: Record<string, string> = {
      login: 'User signed in',
      register: 'User account registered',
      logout: 'User signed out',
      verify: 'Email verification updated',
    };
    const actionLabel = labelMap[eventType] ?? 'Authentication event';
    appendUserActivityLog(
      authUser.uid,
      'auth',
      actionLabel,
      `Firebase verified UID ${authUser.uid.slice(0, 8)}... (${authUser.emailVerified ? 'verified' : 'pending verification'}).`,
      'Auth',
    );
    res.json(buildSystemStatus(authUser));
  });

  app.get('/api/system/status', requireAuth, (req, res) => {
    res.json(buildSystemStatus(req.authUser!));
  });

  app.get('/api/phases/status', requireAuth, (_req, res) => {
    res.json({
      currentPhase: CURRENT_ACTIVE_PHASE,
      phases: PHASE_STATUS_REGISTRY,
    });
  });

  app.get('/api/ai/providers', requireAuth, (req, res) => {
    const authUser = req.authUser!;
    res.json({
      providers: getProviderCatalog(authUser.uid),
      preferences: getUserAiPreferences(authUser.uid),
      usage: getUserAiUsage(authUser.uid),
      excludedProviders: getExcludedPaidProviders(),
      diagnosticLogs: getRoutingDiagnostics(authUser.uid),
      freeOnlyMode: true,
      geminiVoicesAvailable: isGeminiConfigured(),
    });
  });

  app.get('/api/ai/health', requireAuth, (req, res) => {
    const authUser = req.authUser!;
    const prefs = getUserAiPreferences(authUser.uid);
    res.json({
      ok: true,
      freeOnlyMode: true,
      routingMode: prefs.routingMode,
      providers: getProviderCatalog(authUser.uid),
      usage: getUserAiUsage(authUser.uid),
      excludedProviders: getExcludedPaidProviders(),
      diagnosticLogs: getRoutingDiagnostics(authUser.uid),
      serverTime: new Date().toISOString(),
    });
  });

  app.get('/api/ai/diagnostics', requireAuth, (req, res) => {
    const authUser = req.authUser!;
    res.json({
      ok: true,
      freeOnlyMode: true,
      diagnostics: getRoutingDiagnostics(authUser.uid),
      serverTime: new Date().toISOString(),
    });
  });

  app.post('/api/ai/providers/:providerId/test', requireVerifiedAuth, enforceAiRateLimit, async (req, res) => {
    const authUser = req.authUser!;
    const state = getUserState(authUser.uid);
    if (state.emergencyPause) {
      res.status(423).json({
        error: 'Emergency Pause is active. Resume the system before testing AI provider connectivity.',
        code: 'EMERGENCY_PAUSE_ACTIVE',
      });
      return;
    }

    try {
      const result = await testProviderConnection({
        uid: authUser.uid,
        providerId: req.params.providerId,
      });
      appendUserActivityLog(
        authUser.uid,
        'ai',
        `Free provider test (${result.providerId}): ${result.ok ? 'Passed' : 'Failed'}`,
        result.ok
          ? `Model: ${result.modelTested} · Latency: ${result.latencyMs ?? 0}ms · ${result.quotaLabel}`
          : `${result.error ?? 'Provider check failed'} · ${result.quotaLabel}`,
        'Web Console',
      );
      res.json({
        result,
        providers: getProviderCatalog(authUser.uid),
        usage: getUserAiUsage(authUser.uid),
        diagnosticLogs: getRoutingDiagnostics(authUser.uid),
      });
    } catch (err) {
      sendAiError(res, err);
    }
  });

  app.post('/api/preferences/ai-provider', requireVerifiedAuth, async (req, res) => {
    const authUser = req.authUser!;
    const state = getUserState(authUser.uid);
    if (state.emergencyPause) {
      res.status(423).json({
        error: 'Emergency Pause is active. Resume the system before updating AI provider settings.',
        code: 'EMERGENCY_PAUSE_ACTIVE',
      });
      return;
    }

    try {
      let updated;
      if (process.env.VERCEL === '1') {
        const persisted = await updateUserAiQuotaState(
          authUser.uid,
          createDefaultAiState,
          (current) => {
            const prefs = applyUserAiPreferencesToState(
              current,
              (req.body ?? {}) as Record<string, unknown>,
              assertFreeOnlyEligible,
            );
            return { state: current, result: { prefs, state: current } };
          },
        );
        replaceUserAiState(authUser.uid, persisted.state);
        updated = persisted.prefs;
      } else {
        updated = setUserAiPreferences(authUser.uid, (req.body ?? {}) as Record<string, unknown>);
      }
      appendUserActivityLog(
        authUser.uid,
        'preferences',
        `Free AI provider updated (${updated.aiProvider})`,
        `Model: ${updated.aiModel} · Mode: ${updated.routingMode} · Fallback: ${updated.allowProviderFallback ? 'Allowed' : 'Disabled'} · Free-Only ($0.00)`,
        'Web Console',
      );
      res.json(buildSystemStatus(authUser));
    } catch (err) {
      if (process.env.VERCEL === '1' && !(err instanceof Error && 'statusCode' in err)) {
        res.status(503).json({ error: 'AI preference storage is temporarily unavailable.', code: 'AI_QUOTA_PERSISTENCE_UNAVAILABLE' });
        return;
      }
      sendAiError(res, err);
    }
  });

  // Hydrate server-side per-UID guard state from user's Firestore settings on login/reload
  app.post('/api/preferences/sync', requireVerifiedAuth, async (req, res) => {
    const authUser = req.authUser!;
    const state = getUserState(authUser.uid);
    const body = req.body ?? {};
    let syncedEmergencyPause =
      typeof body.emergencyPause === 'boolean' ? body.emergencyPause : state.emergencyPause;

    if (process.env.VERCEL === '1') {
      try {
        const persistedPause = await getOrInitializeEmergencyPause(
          authUser.uid,
          typeof body.emergencyPause === 'boolean' ? body.emergencyPause : undefined,
        );
        syncedEmergencyPause = persistedPause.emergencyPause;
        state.emergencyPauseUpdatedAt = persistedPause.emergencyPauseUpdatedAt;
      } catch {
        res.status(503).json({
          error: 'Security settings are temporarily unavailable. Please retry.',
          code: 'SECURITY_SETTINGS_UNAVAILABLE',
        });
        return;
      }
    }
    state.emergencyPause = syncedEmergencyPause;

    if (typeof body.contactsCount === 'number' && body.contactsCount >= 0 && body.contactsCount <= 10000) {
      state.contactsCount = Math.floor(body.contactsCount);
    }
    if (typeof body.memoryEntriesCount === 'number' && body.memoryEntriesCount >= 0 && body.memoryEntriesCount <= 50000) {
      state.memoryEntriesCount = Math.floor(body.memoryEntriesCount);
    }
    if (Array.isArray(body.devices)) {
      syncDevicesIntoServerStore(authUser.uid, body.devices);
    }
    if (body.communicationScope && typeof body.communicationScope === 'object') {
      const cs = body.communicationScope as Record<string, unknown>;
      hydrateCommunicationStoreFromClient({
        uid: authUser.uid,
        events: Array.isArray(cs.events) ? cs.events : [],
        drafts: Array.isArray(cs.drafts) ? cs.drafts : [],
        suggestions: Array.isArray(cs.suggestions) ? cs.suggestions : [],
        mappings: Array.isArray(cs.mappings) ? cs.mappings : [],
      });
    }
    if (body.plannerScope && typeof body.plannerScope === 'object') {
      const ps = body.plannerScope as Record<string, unknown>;
      hydratePlannerStoreFromClient({
        uid: authUser.uid,
        tasks: Array.isArray(ps.tasks) ? ps.tasks : [],
        reminders: Array.isArray(ps.reminders) ? ps.reminders : [],
        automationRules: Array.isArray(ps.automationRules) ? ps.automationRules : [],
        automationExecutions: Array.isArray(ps.automationExecutions)
          ? ps.automationExecutions
          : [],
      });
    }

    const vp = body.voicePreferences;
    if (vp && typeof vp === 'object') {
      const prefLang = vp.preferredLanguage as PreferredLanguage;
      const respLang = vp.responseLanguage as PreferredLanguage;
      if (ALLOWED_LANGUAGES_SET.has(prefLang)) {
        state.voicePreferences.preferredLanguage = prefLang;
      }
      if (ALLOWED_LANGUAGES_SET.has(respLang)) {
        state.voicePreferences.responseLanguage = respLang;
      }
      if (typeof vp.voiceResponsesEnabled === 'boolean') {
        state.voicePreferences.voiceResponsesEnabled = vp.voiceResponsesEnabled;
      }
      if (typeof vp.speechRate === 'number' && vp.speechRate >= 0.7 && vp.speechRate <= 1.5) {
        state.voicePreferences.speechRate = Number(vp.speechRate.toFixed(2));
      }
      if (typeof vp.speechPitch === 'number' && vp.speechPitch >= 0.7 && vp.speechPitch <= 1.4) {
        state.voicePreferences.speechPitch = Number(vp.speechPitch.toFixed(2));
      }
      if (vp.selectedVoiceURI === null || typeof vp.selectedVoiceURI === 'string') {
        state.voicePreferences.selectedVoiceURI = vp.selectedVoiceURI
          ? vp.selectedVoiceURI.slice(0, 160)
          : null;
      }
      if (
        vp.voiceEngine === 'auto' ||
        vp.voiceEngine === 'gemini-cloud' ||
        vp.voiceEngine === 'device-native'
      ) {
        state.voicePreferences.voiceEngine = vp.voiceEngine as VoiceEngineMode;
      }
      if (vp.urduVoiceId === null || typeof vp.urduVoiceId === 'string') {
        state.voicePreferences.urduVoiceId = vp.urduVoiceId
          ? vp.urduVoiceId.slice(0, 80)
          : null;
      }
      if (
        vp.englishAccent === 'auto' ||
        vp.englishAccent === 'en-US' ||
        vp.englishAccent === 'en-GB'
      ) {
        state.voicePreferences.englishAccent = vp.englishAccent as EnglishAccentOption;
      }
      if (
        vp.voiceGender === 'any' ||
        vp.voiceGender === 'female' ||
        vp.voiceGender === 'male'
      ) {
        state.voicePreferences.voiceGender = vp.voiceGender as VoiceGenderFilter;
      }
      if (typeof vp.interruptOnSpeech === 'boolean') {
        state.voicePreferences.interruptOnSpeech = vp.interruptOnSpeech;
      }
      if (typeof vp.updatedAt === 'string') {
        state.voicePreferences.updatedAt = vp.updatedAt;
      }
    }

    const ap = body.aiPreferences;
    if (ap && typeof ap === 'object' && !Array.isArray(ap)) {
      try {
        hydrateUserAiPreferencesFromPersisted(authUser.uid, ap as Record<string, unknown>);
      } catch {
        // Ignore invalid persisted legacy AI provider fields cleanly during sync
      }
    }

    const tp = body.themePreferences;
    if (tp && typeof tp === 'object' && !Array.isArray(tp)) {
      const tpObj = tp as Record<string, unknown>;
      assertNoForgedOwnerField(tpObj, authUser.uid);
      const nextCustomThemes = Array.isArray(tpObj.customThemes)
        ? tpObj.customThemes
            .map((item) => sanitizeCustomThemePreset(item, authUser.uid))
            .filter((item): item is CustomThemePreset => Boolean(item))
            .slice(0, MAX_CUSTOM_THEMES)
        : state.themePreferences.customThemes;
      const nextDesktop = tpObj.desktop
        ? sanitizeDeviceThemePreference(
            tpObj.desktop,
            nextCustomThemes,
            normalizeThemeId(typeof body.legacyTheme === 'string' ? body.legacyTheme : undefined),
          )
        : state.themePreferences.desktop;
      const nextMobile = tpObj.mobile
        ? sanitizeDeviceThemePreference(
            tpObj.mobile,
            nextCustomThemes,
            normalizeThemeId(typeof body.legacyTheme === 'string' ? body.legacyTheme : undefined),
          )
        : state.themePreferences.mobile;
      state.themePreferences = {
        desktop: nextDesktop,
        mobile: nextMobile,
        customThemes: nextCustomThemes,
        migratedFromLegacyTheme:
          typeof tpObj.migratedFromLegacyTheme === 'boolean'
            ? tpObj.migratedFromLegacyTheme
            : state.themePreferences.migratedFromLegacyTheme,
      };
    } else if (typeof body.legacyTheme === 'string' && !state.themePreferences.migratedFromLegacyTheme) {
      const migratedId = normalizeThemeId(body.legacyTheme);
      state.themePreferences = {
        desktop: { selectedThemeId: migratedId, customColors: {}, updatedAt: null },
        mobile: { selectedThemeId: migratedId, customColors: {}, updatedAt: null },
        customThemes: state.themePreferences.customThemes,
        migratedFromLegacyTheme: true,
      };
    }

    res.json(buildSystemStatus(authUser));
  });

  app.get('/api/preferences/theme', requireAuth, (req, res) => {
    const authUser = req.authUser!;
    const state = getUserState(authUser.uid);
    res.json({
      themePreferences: state.themePreferences,
    });
  });

  const handleUpdateThemePreferences: express.RequestHandler = (req, res) => {
    const authUser = req.authUser!;
    const state = getUserState(authUser.uid);
    const body = (req.body ?? {}) as Record<string, unknown>;
    try {
      assertNoForgedOwnerField(body, authUser.uid);
    } catch (err) {
      sendAiError(res, err);
      return;
    }

    const scopeRaw = typeof body.scope === 'string' ? body.scope.trim().toLowerCase() : 'all';
    if (!['desktop', 'mobile', 'custom_themes', 'all'].includes(scopeRaw)) {
      res.status(400).json({ error: 'Invalid scope. Must be desktop, mobile, custom_themes, or all.' });
      return;
    }

    const validateColorMapStrict = (rawMap: unknown, requireAll: boolean, label: string): string | null => {
      if (rawMap === undefined) return null;
      if (!rawMap || typeof rawMap !== 'object' || Array.isArray(rawMap)) {
        return `${label} must be an object mapping color roles to #RRGGBB HEX strings.`;
      }
      const mapObj = rawMap as Record<string, unknown>;
      for (const [k, v] of Object.entries(mapObj)) {
        if (!(EDITABLE_THEME_COLOR_KEYS as ReadonlyArray<string>).includes(k)) {
          return `Unsupported color role "${k}" in ${label}.`;
        }
        if (!normalizeHexColor(v)) {
          return `Invalid HEX value for "${label}.${k}". Expected #RRGGBB format.`;
        }
      }
      if (requireAll) {
        for (const reqKey of EDITABLE_THEME_COLOR_KEYS) {
          if (!normalizeHexColor(mapObj[reqKey])) {
            return `Missing required color role "${reqKey}" in ${label}.`;
          }
        }
      }
      return null;
    };

    let nextCustomThemes = state.themePreferences.customThemes;
    if (body.customThemes !== undefined) {
      if (!Array.isArray(body.customThemes)) {
        res.status(400).json({ error: 'customThemes must be an array.' });
        return;
      }
      if (body.customThemes.length > MAX_CUSTOM_THEMES) {
        res.status(400).json({ error: `Maximum of ${MAX_CUSTOM_THEMES} custom themes allowed.` });
        return;
      }
      const parsedPresets: CustomThemePreset[] = [];
      for (let i = 0; i < body.customThemes.length; i++) {
        const rawItem = body.customThemes[i];
        if (!rawItem || typeof rawItem !== 'object' || Array.isArray(rawItem)) {
          res.status(400).json({ error: `customThemes[${i}] must be an object.` });
          return;
        }
        const err = validateColorMapStrict((rawItem as Record<string, unknown>).colors, true, `customThemes[${i}].colors`);
        if (err) {
          res.status(400).json({ error: err });
          return;
        }
        const sanitized = sanitizeCustomThemePreset(rawItem, authUser.uid);
        if (!sanitized) {
          res.status(400).json({ error: `customThemes[${i}] has invalid id, name, or colors.` });
          return;
        }
        parsedPresets.push(sanitized);
      }
      nextCustomThemes = parsedPresets;
    }

    let nextDesktop = state.themePreferences.desktop;
    if ((scopeRaw === 'desktop' || scopeRaw === 'all') && body.desktop !== undefined) {
      if (!body.desktop || typeof body.desktop !== 'object' || Array.isArray(body.desktop)) {
        res.status(400).json({ error: 'desktop theme payload must be an object.' });
        return;
      }
      const err = validateColorMapStrict((body.desktop as Record<string, unknown>).customColors, false, 'desktop.customColors');
      if (err) {
        res.status(400).json({ error: err });
        return;
      }
      nextDesktop = {
        ...sanitizeDeviceThemePreference(body.desktop, nextCustomThemes, 'luxury_obsidian'),
        updatedAt: new Date().toISOString(),
      };
    }

    let nextMobile = state.themePreferences.mobile;
    if ((scopeRaw === 'mobile' || scopeRaw === 'all') && body.mobile !== undefined) {
      if (!body.mobile || typeof body.mobile !== 'object' || Array.isArray(body.mobile)) {
        res.status(400).json({ error: 'mobile theme payload must be an object.' });
        return;
      }
      const err = validateColorMapStrict((body.mobile as Record<string, unknown>).customColors, false, 'mobile.customColors');
      if (err) {
        res.status(400).json({ error: err });
        return;
      }
      nextMobile = {
        ...sanitizeDeviceThemePreference(body.mobile, nextCustomThemes, 'luxury_obsidian'),
        updatedAt: new Date().toISOString(),
      };
    }

    state.themePreferences = {
      desktop: nextDesktop,
      mobile: nextMobile,
      customThemes: nextCustomThemes,
      migratedFromLegacyTheme: true,
    };

    const actorHeader = req.header('x-device-id')?.startsWith('and_') ? 'Android Companion' : 'Web Console';
    appendUserActivityLog(
      authUser.uid,
      'preferences',
      scopeRaw === 'mobile'
        ? 'Mobile theme customization updated'
        : scopeRaw === 'desktop'
          ? 'Desktop theme customization updated'
          : 'Theme Studio preferences updated',
      `Desktop: ${nextDesktop.selectedThemeId} (${Object.keys(nextDesktop.customColors).length} overrides) · Mobile: ${nextMobile.selectedThemeId} (${Object.keys(nextMobile.customColors).length} overrides) · Custom Presets: ${nextCustomThemes.length}`,
      actorHeader,
    );

    res.json(buildSystemStatus(authUser));
  };

  app.put('/api/preferences/theme', requireVerifiedAuth, handleUpdateThemePreferences);
  app.post('/api/preferences/theme', requireVerifiedAuth, handleUpdateThemePreferences);

  app.post('/api/security/emergency-pause', requireVerifiedAuth, async (req, res) => {
    const authUser = req.authUser!;
    const state = getUserState(authUser.uid);
    const { paused } = req.body ?? {};
    if (typeof paused !== 'boolean') {
      res.status(400).json({ error: 'Field "paused" must be a boolean.' });
      return;
    }
    if (process.env.VERCEL === '1') {
      try {
        const persistedPause = await setPersistedEmergencyPause(authUser.uid, paused);
        state.emergencyPause = persistedPause.emergencyPause;
        state.emergencyPauseUpdatedAt = persistedPause.emergencyPauseUpdatedAt;
      } catch {
        res.status(503).json({
          error: 'Security settings could not be saved. Emergency Pause state was not changed.',
          code: 'SECURITY_SETTINGS_UNAVAILABLE',
        });
        return;
      }
    } else {
      state.emergencyPause = paused;
      state.emergencyPauseUpdatedAt = new Date().toISOString();
    }
    appendUserActivityLog(
      authUser.uid,
      'security',
      paused ? 'Emergency pause activated' : 'Emergency pause deactivated',
      paused
        ? 'All AI execution, voice transcription, function calls, and database writes are blocked for this user.'
        : 'User workspace resumed active Phase 4 standby.',
      'Web Console',
    );
    res.json(buildSystemStatus(authUser));
  });

  app.post('/api/preferences/voice', requireVerifiedAuth, (req, res) => {
    const authUser = req.authUser!;
    const state = getUserState(authUser.uid);
    if (state.emergencyPause) {
      res.status(423).json({
        error: 'Emergency Pause is active. Resume the system before updating preferences.',
        code: 'EMERGENCY_PAUSE_ACTIVE',
      });
      return;
    }

    const body = req.body ?? {};
    const preferredLanguage = body.preferredLanguage as PreferredLanguage;
    const responseLanguage = (body.responseLanguage ??
      state.voicePreferences.responseLanguage) as PreferredLanguage;
    const voiceResponsesEnabled = body.voiceResponsesEnabled;
    const speechRate = body.speechRate;
    const speechPitch = body.speechPitch ?? state.voicePreferences.speechPitch;
    const selectedVoiceURI =
      body.selectedVoiceURI === undefined
        ? state.voicePreferences.selectedVoiceURI
        : body.selectedVoiceURI;
    const interruptOnSpeech = body.interruptOnSpeech;

    if (!ALLOWED_LANGUAGES_SET.has(preferredLanguage)) {
      res.status(400).json({
        error:
          'Currently, only auto, English (en), Urdu (ur), and Roman Urdu (roman-ur) are supported.',
      });
      return;
    }
    if (!ALLOWED_LANGUAGES_SET.has(responseLanguage)) {
      res.status(400).json({
        error:
          'Currently, only auto, English (en), Urdu (ur), and Roman Urdu (roman-ur) are supported.',
      });
      return;
    }
    if (typeof voiceResponsesEnabled !== 'boolean' || typeof interruptOnSpeech !== 'boolean') {
      res.status(400).json({ error: 'Boolean flags are required for voice preferences.' });
      return;
    }
    if (
      typeof speechRate !== 'number' ||
      Number.isNaN(speechRate) ||
      speechRate < 0.7 ||
      speechRate > 1.5
    ) {
      res.status(400).json({ error: 'speechRate must be a number between 0.7 and 1.5.' });
      return;
    }
    if (
      typeof speechPitch !== 'number' ||
      Number.isNaN(speechPitch) ||
      speechPitch < 0.7 ||
      speechPitch > 1.4
    ) {
      res.status(400).json({ error: 'speechPitch must be a number between 0.7 and 1.4.' });
      return;
    }
    if (
      selectedVoiceURI !== null &&
      (typeof selectedVoiceURI !== 'string' || selectedVoiceURI.length > 160)
    ) {
      res.status(400).json({ error: 'selectedVoiceURI must be null or a string up to 160 chars.' });
      return;
    }

    const voiceEngine: VoiceEngineMode =
      body.voiceEngine === 'gemini-cloud' || body.voiceEngine === 'device-native'
        ? body.voiceEngine
        : body.voiceEngine === 'auto' || body.voiceEngine === undefined
          ? (body.voiceEngine ?? state.voicePreferences.voiceEngine ?? 'auto')
          : 'invalid' as VoiceEngineMode;
    if ((voiceEngine as string) === 'invalid') {
      res.status(400).json({ error: 'voiceEngine must be auto, gemini-cloud, or device-native.' });
      return;
    }

    const urduVoiceId =
      body.urduVoiceId === undefined
        ? (state.voicePreferences.urduVoiceId ?? 'Kore')
        : body.urduVoiceId;
    if (urduVoiceId !== null && (typeof urduVoiceId !== 'string' || urduVoiceId.length > 80)) {
      res.status(400).json({ error: 'urduVoiceId must be null or a string up to 80 chars.' });
      return;
    }

    const englishAccent: EnglishAccentOption =
      body.englishAccent === 'en-US' || body.englishAccent === 'en-GB'
        ? body.englishAccent
        : body.englishAccent === 'auto' || body.englishAccent === undefined
          ? (body.englishAccent ?? state.voicePreferences.englishAccent ?? 'auto')
          : 'invalid' as EnglishAccentOption;
    if ((englishAccent as string) === 'invalid') {
      res.status(400).json({ error: 'englishAccent must be auto, en-US, or en-GB.' });
      return;
    }

    const voiceGender: VoiceGenderFilter =
      body.voiceGender === 'female' || body.voiceGender === 'male'
        ? body.voiceGender
        : body.voiceGender === 'any' || body.voiceGender === undefined
          ? (body.voiceGender ?? state.voicePreferences.voiceGender ?? 'any')
          : 'invalid' as VoiceGenderFilter;
    if ((voiceGender as string) === 'invalid') {
      res.status(400).json({ error: 'voiceGender must be any, female, or male.' });
      return;
    }

    state.voicePreferences = {
      preferredLanguage,
      responseLanguage,
      voiceResponsesEnabled,
      speechRate: Number(speechRate.toFixed(2)),
      speechPitch: Number(speechPitch.toFixed(2)),
      selectedVoiceURI: safeOptionalTrim(selectedVoiceURI, 160),
      voiceEngine,
      urduVoiceId: safeOptionalTrim(urduVoiceId, 80),
      englishAccent,
      voiceGender,
      interruptOnSpeech,
      updatedAt: new Date().toISOString(),
    };

    appendUserActivityLog(
      authUser.uid,
      'preferences',
      'Voice preferences updated',
      `Input: ${preferredLanguage}, Output: ${responseLanguage}, Engine: ${voiceEngine}, Rate: ${state.voicePreferences.speechRate}x.`,
      'Web Console',
    );

    res.json(buildSystemStatus(authUser));
  });

  app.get('/api/activity-history', requireAuth, (req, res) => {
    const authUser = req.authUser!;
    const state = getUserState(authUser.uid);
    const logs = getVisibleActivityLogs(state);
    res.json({
      logs,
      total: logs.length,
      clearedBeforeIso: state.activityLogsClearedBeforeIso,
    });
  });

  app.delete('/api/activity-history/:logId', requireVerifiedAuth, (req, res) => {
    const authUser = req.authUser!;
    const rawLogId = safeTrim(req.params.logId);
    if (!ACTIVITY_LOG_ID_REGEX.test(rawLogId)) {
      res.status(400).json({ error: 'Invalid activity log ID format.', code: 'INVALID_LOG_ID' });
      return;
    }

    try {
      const body = req.body && typeof req.body === 'object' ? (req.body as Record<string, unknown>) : null;
      if (body) assertNoForgedOwnerField(body, authUser.uid);
    } catch (err) {
      sendAiError(res, err);
      return;
    }

    const state = getUserState(authUser.uid);
    const alreadyDeleted = state.deletedActivityLogIds.has(rawLogId);
    recordDeletedActivityTombstone(state, rawLogId);
    const beforeCount = state.activityLogs.length;
    state.activityLogs = state.activityLogs.filter((entry) => entry.id !== rawLogId);

    res.json({
      ok: true,
      deletedId: rawLogId,
      removedFromBuffer: state.activityLogs.length < beforeCount,
      alreadyDeleted,
      activityLogs: getVisibleActivityLogs(state),
    });
  });

  app.post('/api/activity-history/delete-batch', requireVerifiedAuth, (req, res) => {
    const authUser = req.authUser!;
    const body = (req.body ?? {}) as Record<string, unknown>;
    try {
      assertNoForgedOwnerField(body, authUser.uid);
    } catch (err) {
      sendAiError(res, err);
      return;
    }

    const rawIds = body.logIds;
    if (!Array.isArray(rawIds) || rawIds.length === 0 || rawIds.length > 100) {
      res.status(400).json({
        error: 'logIds must be an array of 1 to 100 valid activity log IDs.',
        code: 'INVALID_LOG_IDS',
      });
      return;
    }

    const validIds: string[] = [];
    for (const item of rawIds) {
      const cleanId = safeTrim(item);
      if (!ACTIVITY_LOG_ID_REGEX.test(cleanId)) {
        res.status(400).json({
          error: 'Each activity log ID must match ^[a-zA-Z0-9_-]{1,128}$.',
          code: 'INVALID_LOG_ID',
        });
        return;
      }
      validIds.push(cleanId);
    }

    const uniqueIds = Array.from(new Set(validIds));
    const idSet = new Set(uniqueIds);
    const state = getUserState(authUser.uid);
    for (const id of uniqueIds) {
      recordDeletedActivityTombstone(state, id);
    }
    const beforeCount = state.activityLogs.length;
    state.activityLogs = state.activityLogs.filter((entry) => !idSet.has(entry.id));

    res.json({
      ok: true,
      deletedIds: uniqueIds,
      deletedCount: Math.max(beforeCount - state.activityLogs.length, uniqueIds.length),
      activityLogs: getVisibleActivityLogs(state),
    });
  });

  app.delete('/api/activity-history', requireVerifiedAuth, (req, res) => {
    const authUser = req.authUser!;
    const body = (req.body ?? {}) as Record<string, unknown>;
    try {
      assertNoForgedOwnerField(body, authUser.uid);
    } catch (err) {
      sendAiError(res, err);
      return;
    }

    if (body.confirmPermanent !== true) {
      res.status(400).json({
        error: 'Permanent history removal requires explicit confirmPermanent: true.',
        code: 'CONFIRMATION_REQUIRED',
      });
      return;
    }

    const state = getUserState(authUser.uid);
    const clearedBeforeIso = new Date().toISOString();
    if (Array.isArray(body.knownIds)) {
      for (const rawId of body.knownIds.slice(0, 500)) {
        const cleanId = safeTrim(rawId);
        if (ACTIVITY_LOG_ID_REGEX.test(cleanId)) {
          recordDeletedActivityTombstone(state, cleanId);
        }
      }
    }
    for (const existingEntry of state.activityLogs) {
      recordDeletedActivityTombstone(state, existingEntry.id);
    }
    state.activityLogs = [];
    state.activityLogsClearedBeforeIso = clearedBeforeIso;

    res.json({
      ok: true,
      clearedBeforeIso,
      activityLogs: [],
    });
  });

  app.post('/api/security/reset-session', requireVerifiedAuth, (req, res) => {
    const authUser = req.authUser!;
    const current = getUserState(authUser.uid);
    const fresh = createInitialUserState();
    fresh.requestsUsedToday = current.requestsUsedToday;
    fresh.quotaDateUtc = current.quotaDateUtc;
    fresh.deletedActivityLogIds = new Set(current.deletedActivityLogIds);
    fresh.activityLogsClearedBeforeIso = current.activityLogsClearedBeforeIso;
    userStates.set(authUser.uid, fresh);
    appendUserActivityLog(
      authUser.uid,
      'security',
      'Workspace session state reset',
      'Emergency pause, pending drafts, and runtime preferences restored to defaults.',
      'Web Console',
    );
    res.json(buildSystemStatus(authUser));
  });

  app.post('/api/voice/transcribe', requireVerifiedAuth, enforceAiRateLimit, async (req, res) => {
    const authUser = req.authUser!;
    const state = getUserState(authUser.uid);
    if (state.emergencyPause) {
      res.status(423).json({
        error: 'Emergency Pause is active. Resume the system before transcribing audio.',
        code: 'EMERGENCY_PAUSE_ACTIVE',
      });
      return;
    }

    const body = req.body ?? {};
    const hint: PreferredLanguage = ALLOWED_LANGUAGES_SET.has(body.preferredLanguage)
      ? body.preferredLanguage
      : state.voicePreferences.preferredLanguage;

    try {
      const result = await transcribeSpeechAudio({
        audioBase64: body.audioBase64,
        mimeType: body.mimeType,
        preferredLanguage: hint,
        quotaTracker: createUserQuotaTracker(authUser.uid),
      });

      appendUserActivityLog(
        authUser.uid,
        'voice',
        result.emptyAudio
          ? 'Voice recording contained no audible speech'
          : result.unsupportedLanguage
            ? 'Unsupported spoken language rejected'
            : 'Voice audio transcribed',
        `Model: ${result.model} · Language: ${result.detectedLanguage}`,
        'Voice Pipeline',
      );

      res.json(result);
    } catch (err) {
      const classified = classifyGeminiError(err);
      res.status(classified.statusCode).json({
        error: classified.message,
        code: classified.code,
      });
    }
  });

  app.post('/api/voice/normalize-speech', requireVerifiedAuth, enforceAiRateLimit, async (req, res) => {
    const authUser = req.authUser!;
    const state = getUserState(authUser.uid);
    if (state.emergencyPause) {
      res.status(423).json({
        error: 'Emergency Pause is active. Resume the system before normalizing speech.',
        code: 'EMERGENCY_PAUSE_ACTIVE',
      });
      return;
    }

    const body = req.body ?? {};
    const rawTranscript = typeof body.transcript === 'string' ? body.transcript.trim().slice(0, 2000) : '';
    const hint: PreferredLanguage = ALLOWED_LANGUAGES_SET.has(body.preferredLanguage)
      ? body.preferredLanguage
      : state.voicePreferences.preferredLanguage;

    try {
      const normalized = await normalizeSpokenHindiTranscript({
        transcript: rawTranscript,
        preferredLanguage: hint,
        quotaTracker: createUserQuotaTracker(authUser.uid),
      });
      res.json(normalized);
    } catch (err) {
      const classified = classifyGeminiError(err);
      res.status(classified.statusCode).json({ error: classified.message, code: classified.code });
    }
  });

  app.post('/api/voice/tts', requireVerifiedAuth, enforceAiRateLimit, async (req, res) => {
    const authUser = req.authUser!;
    const state = getUserState(authUser.uid);
    if (state.emergencyPause) {
      res.status(423).json({
        error: 'Emergency Pause is active. Resume the system before synthesizing speech.',
        code: 'EMERGENCY_PAUSE_ACTIVE',
      });
      return;
    }

    const body = (req.body ?? {}) as Record<string, unknown>;
    const responseLanguage: PreferredLanguage =
      typeof body.responseLanguage === 'string' &&
      ALLOWED_LANGUAGES_SET.has(body.responseLanguage as PreferredLanguage)
        ? (body.responseLanguage as PreferredLanguage)
        : state.voicePreferences.responseLanguage;

    const urduVoiceId =
      typeof body.urduVoiceId === 'string' && body.urduVoiceId.trim()
        ? body.urduVoiceId.trim().slice(0, 80)
        : state.voicePreferences.urduVoiceId ?? 'Kore';

    const englishAccent: EnglishAccentOption =
      body.englishAccent === 'en-US' || body.englishAccent === 'en-GB'
        ? body.englishAccent
        : state.voicePreferences.englishAccent ?? 'auto';

    const voiceGender: VoiceGenderFilter =
      body.voiceGender === 'female' || body.voiceGender === 'male'
        ? body.voiceGender
        : state.voicePreferences.voiceGender ?? 'any';

    const speechRate =
      typeof body.speechRate === 'number' && !Number.isNaN(body.speechRate)
        ? body.speechRate
        : state.voicePreferences.speechRate;

    try {
      const ttsResult = await synthesizeSpeechAudio({
        text: body.text,
        responseLanguage,
        urduVoiceId,
        englishAccent,
        voiceGender,
        speechRate,
        quotaTracker: createUserQuotaTracker(authUser.uid),
      });

      appendUserActivityLog(
        authUser.uid,
        'voice',
        `Cloud TTS synthesized (${ttsResult.detectedLanguage})`,
        `Model: ${ttsResult.model} · Voice: ${ttsResult.voiceName} · ${ttsResult.latencyMs}ms`,
        'Voice Pipeline',
      );

      res.json(ttsResult);
    } catch (err) {
      const classified = classifyGeminiError(err);
      res.status(classified.statusCode).json({ error: classified.message, code: classified.code });
    }
  });

  app.post('/api/voice/respond', requireVerifiedAuth, enforceAiRateLimit, async (req, res) => {
    const authUser = req.authUser!;
    const state = getUserState(authUser.uid);
    if (state.emergencyPause) {
      res.status(423).json({
        error: 'Emergency Pause is active. Resume the system before running voice commands.',
        code: 'EMERGENCY_PAUSE_ACTIVE',
      });
      return;
    }

    const body = (req.body ?? {}) as Record<string, unknown>;
    let memoryScope: FunctionMemoryScope | undefined;
    try {
      memoryScope = await loadValidatedMemoryScope(body, authUser.uid);
    } catch (err) {
      if (err instanceof OwnerSpoofError) {
        res.status(403).json({ error: err.message, code: 'OWNER_MISMATCH' });
        return;
      }
      throw err;
    }

    const history = validateHistory(body.history);
    if (history === null) {
      res.status(400).json({
        error: `Field "history" must be an array of up to ${MAX_HISTORY_TURNS} valid conversation turns.`,
        code: 'INVALID_HISTORY',
      });
      return;
    }

    const inputHint: PreferredLanguage =
      typeof body.preferredLanguage === 'string' &&
      ALLOWED_LANGUAGES_SET.has(body.preferredLanguage as PreferredLanguage)
        ? (body.preferredLanguage as PreferredLanguage)
        : state.voicePreferences.preferredLanguage;

    const quotaTracker = createUserQuotaTracker(authUser.uid);

    try {
      let transcript = typeof body.transcript === 'string' ? body.transcript.trim() : '';
      let convertedFromHindi = false;
      let requiresClarification = false;

      if (!transcript) {
        const transcribed = await transcribeSpeechAudio({
          audioBase64: body.audioBase64,
          mimeType: body.mimeType,
          preferredLanguage: inputHint,
          quotaTracker,
        });

        if (transcribed.emptyAudio) {
          const emptyPayload: VoiceRespondResponse = {
            transcript: '',
            emptyAudio: true,
            convertedFromHindi: false,
            requiresClarification: false,
            chatResponse: null,
            quota: transcribed.quota,
          };
          res.json(emptyPayload);
          return;
        }
        convertedFromHindi = Boolean(transcribed.convertedFromHindi);
        requiresClarification = Boolean(transcribed.requiresClarification);
        transcript = transcribed.unsupportedLanguage
          ? 'Please reply in unsupported language'
          : transcribed.transcript;
      } else if (body.inputSource === 'speech') {
        const normalized = await normalizeSpokenHindiTranscript({
          transcript,
          preferredLanguage: inputHint,
          quotaTracker,
        });
        transcript = normalized.transcript;
        convertedFromHindi = normalized.convertedFromHindi;
        requiresClarification = normalized.requiresClarification;
      }

      if (transcript.length > MAX_CHAT_MESSAGE_CHARS) {
        res.status(400).json({
          error: `Transcribed command exceeds ${MAX_CHAT_MESSAGE_CHARS} characters.`,
          code: 'INVALID_INPUT',
        });
        return;
      }

      const chatResponse = await runAssistantChat({
        message: transcript,
        history,
        systemStatus: buildSystemStatus(authUser),
        quotaTracker,
        registerPendingAction: (action) => registerUserPendingAction(authUser.uid, action),
        memoryScope,
        uid: authUser.uid,
      });

      appendUserActivityLog(
        authUser.uid,
        'voice',
        `Voice command processed (${chatResponse.intentAnalysis.intent})`,
        `Language: ${chatResponse.detectedLanguage}${convertedFromHindi ? ' (Hindi speech -> Roman Urdu)' : ''} · Path: ${chatResponse.routingPath ?? 'gemini'} · ${chatResponse.latencyMs ?? 0}ms`,
        'Voice Pipeline',
      );

      const payload: VoiceRespondResponse = {
        transcript,
        emptyAudio: false,
        convertedFromHindi,
        requiresClarification,
        chatResponse,
        quota: chatResponse.quota,
      };
      res.json(payload);
    } catch (err) {
      sendAiError(res, err);
    }
  });

  app.post('/api/ai/intent', requireVerifiedAuth, enforceAiRateLimit, async (req, res) => {
    const authUser = req.authUser!;
    const state = getUserState(authUser.uid);
    if (state.emergencyPause) {
      res.status(423).json({
        error: 'Emergency Pause is active. Resume the system before running AI intent analysis.',
        code: 'EMERGENCY_PAUSE_ACTIVE',
      });
      return;
    }

    const body = req.body ?? {};
    const message = typeof body.message === 'string' ? body.message.trim() : '';
    if (!message || message.length > MAX_CHAT_MESSAGE_CHARS) {
      res.status(400).json({
        error: `Field "message" must be a non-empty string up to ${MAX_CHAT_MESSAGE_CHARS} characters.`,
        code: 'INVALID_INPUT',
      });
      return;
    }

    const history = validateHistory(body.history);
    if (history === null) {
      res.status(400).json({
        error: `Field "history" must be an array of up to ${MAX_HISTORY_TURNS} valid conversation turns.`,
        code: 'INVALID_HISTORY',
      });
      return;
    }

    const quotaTracker = createUserQuotaTracker(authUser.uid);

    try {
      const intentAnalysis = await analyzeUserIntent(message, history, quotaTracker, {
        uid: authUser.uid,
      });
      appendUserActivityLog(
        authUser.uid,
        'ai',
        `Intent classified: ${intentAnalysis.intent}`,
        `Language: ${intentAnalysis.detected_language} · Clarification required: ${intentAnalysis.requires_clarification ? 'Yes' : 'No'}`,
        'AI Engine',
      );
      res.json({
        intentAnalysis,
        quota: quotaTracker.getSnapshot(),
      });
    } catch (err) {
      sendAiError(res, err);
    }
  });

  app.post('/api/ai/chat', requireVerifiedAuth, enforceAiRateLimit, async (req, res) => {
    const authUser = req.authUser!;
    const state = getUserState(authUser.uid);
    if (state.emergencyPause) {
      res.status(423).json({
        error: 'Emergency Pause is active. Resume the system before sending commands to the AI assistant.',
        code: 'EMERGENCY_PAUSE_ACTIVE',
      });
      return;
    }

    const body = (req.body ?? {}) as Record<string, unknown>;
    let memoryScope: FunctionMemoryScope | undefined;
    try {
      memoryScope = await loadValidatedMemoryScope(body, authUser.uid);
    } catch (err) {
      if (err instanceof OwnerSpoofError) {
        res.status(403).json({ error: err.message, code: 'OWNER_MISMATCH' });
        return;
      }
      throw err;
    }

    const message = typeof body.message === 'string' ? body.message.trim() : '';
    if (!message || message.length > MAX_CHAT_MESSAGE_CHARS) {
      res.status(400).json({
        error: `Field "message" must be a non-empty string up to ${MAX_CHAT_MESSAGE_CHARS} characters.`,
        code: 'INVALID_INPUT',
      });
      return;
    }

    const history = validateHistory(body.history);
    if (history === null) {
      res.status(400).json({
        error: `Field "history" must be an array of up to ${MAX_HISTORY_TURNS} valid conversation turns.`,
        code: 'INVALID_HISTORY',
      });
      return;
    }

    try {
      const result = await runAssistantChat({
        message,
        history,
        systemStatus: buildSystemStatus(authUser),
        quotaTracker: createUserQuotaTracker(authUser.uid),
        registerPendingAction: (action) => registerUserPendingAction(authUser.uid, action),
        memoryScope,
        uid: authUser.uid,
      });

      appendUserActivityLog(
        authUser.uid,
        'ai',
        `AI command processed (${result.intentAnalysis.intent})`,
        `Language: ${result.detectedLanguage} · Provider: ${result.providerUsed ?? 'gemini'} (${result.model}) · ${result.latencyMs ?? 0}ms`,
        'AI Engine',
      );

      res.json(result);
    } catch (err) {
      sendAiError(res, err);
    }
  });

  app.post('/api/ai/chat/stream', requireVerifiedAuth, enforceAiRateLimit, async (req, res) => {
    const authUser = req.authUser!;
    const state = getUserState(authUser.uid);
    if (state.emergencyPause) {
      res.status(423).json({
        error: 'Emergency Pause is active. Resume the system before sending commands to the AI assistant.',
        code: 'EMERGENCY_PAUSE_ACTIVE',
      });
      return;
    }

    const body = (req.body ?? {}) as Record<string, unknown>;
    let memoryScope: FunctionMemoryScope | undefined;
    try {
      memoryScope = await loadValidatedMemoryScope(body, authUser.uid);
    } catch (err) {
      if (err instanceof OwnerSpoofError) {
        res.status(403).json({ error: err.message, code: 'OWNER_MISMATCH' });
        return;
      }
      throw err;
    }

    const message = typeof body.message === 'string' ? body.message.trim() : '';
    if (!message || message.length > MAX_CHAT_MESSAGE_CHARS) {
      res.status(400).json({
        error: `Field "message" must be a non-empty string up to ${MAX_CHAT_MESSAGE_CHARS} characters.`,
        code: 'INVALID_INPUT',
      });
      return;
    }

    const history = validateHistory(body.history);
    if (history === null) {
      res.status(400).json({
        error: `Field "history" must be an array of up to ${MAX_HISTORY_TURNS} valid conversation turns.`,
        code: 'INVALID_HISTORY',
      });
      return;
    }

    res.setHeader('Content-Type', 'application/x-ndjson; charset=utf-8');
    res.setHeader('Cache-Control', 'no-cache, no-transform');
    res.setHeader('X-Accel-Buffering', 'no');
    res.flushHeaders?.();

    const writeEvent = (payload: unknown) => {
      if (!res.writableEnded) {
        res.write(`${JSON.stringify(payload)}\n`);
      }
    };

    try {
      const result = await runAssistantChatStream({
        message,
        history,
        systemStatus: buildSystemStatus(authUser),
        quotaTracker: createUserQuotaTracker(authUser.uid),
        registerPendingAction: (action) => registerUserPendingAction(authUser.uid, action),
        memoryScope,
        uid: authUser.uid,
        onDelta: (text) => writeEvent({ type: 'delta', text }),
      });

      appendUserActivityLog(
        authUser.uid,
        'ai',
        `AI stream completed (${result.intentAnalysis.intent})`,
        `Language: ${result.detectedLanguage} · Provider: ${result.providerUsed ?? 'gemini'} (${result.model}) · ${result.latencyMs ?? 0}ms`,
        'AI Engine',
      );

      writeEvent({ type: 'done', response: result });
      res.end();
    } catch (err) {
      if (err instanceof ProviderServiceError) {
        writeEvent({
          type: 'error',
          error: err.message,
          code: err.code,
          provider: err.provider,
          statusCode: err.statusCode,
        });
        res.end();
        return;
      }
      const classified = classifyGeminiError(err);
      writeEvent({
        type: 'error',
        error: classified.message,
        code: classified.code,
        statusCode: classified.statusCode,
      });
      res.end();
    }
  });

  app.post('/api/ai/approve-action', requireVerifiedAuth, (req, res) => {
    const authUser = req.authUser!;
    const state = getUserState(authUser.uid);
    if (state.emergencyPause) {
      res.status(423).json({
        error: 'Emergency Pause is active. Resume the system before approving or modifying drafts.',
        code: 'EMERGENCY_PAUSE_ACTIVE',
      });
      return;
    }

    const body = req.body ?? {};
    const actionId = typeof body.actionId === 'string' ? body.actionId.trim() : '';
    const decision = body.decision;

    if (!actionId || (decision !== 'approve' && decision !== 'cancel')) {
      res.status(400).json({
        error: 'Fields "actionId" and "decision" ("approve" or "cancel") are required.',
        code: 'INVALID_INPUT',
      });
      return;
    }

    const existing = state.pendingActions.get(actionId);
    if (!existing) {
      res.status(404).json({
        error: 'Pending action was not found or belongs to another user session.',
        code: 'ACTION_NOT_FOUND',
      });
      return;
    }

    if (existing.status !== 'pending') {
      res.status(409).json({
        error: `Action has already been marked as ${existing.status}.`,
        code: 'ACTION_ALREADY_RESOLVED',
      });
      return;
    }

    const updated: PendingSensitiveAction = {
      ...existing,
      status: decision === 'approve' ? 'approved' : 'cancelled',
    };
    state.pendingActions.set(actionId, updated);

    let createdEntity: unknown = null;
    let entityType: 'task' | 'reminder' | 'automation_rule' | 'whatsapp_draft' = 'whatsapp_draft';
    let responseMessage =
      decision === 'approve'
        ? 'Draft approved and logged. External WhatsApp dispatch requires the Android companion.'
        : 'Draft cancelled.';

    try {
      if (decision === 'approve') {
        const payload = (existing.payload ?? {}) as Record<string, unknown>;
        if (existing.functionName === 'create_task') {
          const created = createTask(authUser.uid, {
            title: payload.title,
            description: payload.description,
            priority: payload.priority,
            category: payload.category,
            dueDate: payload.dueDate,
            dueTime: payload.dueTime,
            timezone: payload.timezone,
            recurrence: payload.recurrence,
            repeatIntervalDays: payload.repeatIntervalDays,
          });
          createdEntity = created.task;
          entityType = 'task';
          responseMessage = `Task "${created.task.title}" confirmed and saved to Daily Planner.`;
        } else if (existing.functionName === 'create_reminder') {
          const created = createReminder(authUser.uid, {
            title: payload.title,
            message: payload.message,
            scheduledDate: payload.scheduledDate,
            scheduledTime: payload.scheduledTime,
            timezone: payload.timezone,
            recurrence: payload.recurrence,
            repeatIntervalDays: payload.repeatIntervalDays,
          });
          createdEntity = created.reminder;
          entityType = 'reminder';
          responseMessage = `Smart Reminder "${created.reminder.title}" scheduled for ${created.reminder.scheduledDate} ${created.reminder.scheduledTime}.`;
        } else if (existing.functionName === 'create_automation_rule') {
          const created = createAutomationRule(authUser.uid, {
            name: payload.name,
            triggerType: payload.triggerType,
            actionType: payload.actionType,
            conditionKeywords: payload.conditionKeywords,
            conditionSenderMatch: payload.conditionSenderMatch,
            actionTemplate: payload.actionTemplate,
            requiresUserApproval: true,
            timezone: payload.timezone,
          });
          createdEntity = created;
          entityType = 'automation_rule';
          responseMessage = `Automation rule "${created.name}" confirmed and activated.`;
        }
      }

      appendUserActivityLog(
        authUser.uid,
        'ai',
        decision === 'approve'
          ? `Action confirmed (${existing.functionName})`
          : `Action cancelled (${existing.functionName})`,
        decision === 'approve'
          ? responseMessage
          : 'User cancelled prepared proposal before execution.',
        'Web Console',
      );

      res.json({
        action: updated,
        entityType,
        createdEntity,
        message: responseMessage,
        status: buildSystemStatus(authUser),
      });
    } catch (err) {
      sendAiError(res, err);
    }
  });

  app.post('/api/memories/extract', requireVerifiedAuth, enforceAiRateLimit, async (req, res) => {
    const authUser = req.authUser!;
    const state = getUserState(authUser.uid);
    if (state.emergencyPause) {
      res.status(423).json({
        error: 'Emergency Pause is active. Resume the system before extracting contact memories.',
        code: 'EMERGENCY_PAUSE_ACTIVE',
      });
      return;
    }

    const body = (req.body ?? {}) as Record<string, unknown>;
    try {
      assertNoForgedOwnerField(body, authUser.uid);
      const requestedContact = sanitizeIncomingContact(body.contact, authUser.uid);
      if (!requestedContact) {
        res.status(400).json({
          error: 'A valid target contact record (id and displayName) is required.',
          code: 'INVALID_CONTACT',
        });
        return;
      }

      // Never trust client-supplied approval or memoryEnabled flags for extraction.
      // Resolve the canonical contact from Firestore and fail closed if consent is absent.
      const contact = await getOwnedDocument<ContactRecord>(
        authUser.uid,
        'contacts',
        requestedContact.id,
      );
      if (!contact || !isEligibleForMemoryExtraction(contact, authUser.uid, requestedContact.id)) {
        res.status(403).json({
          error: 'Contact approval and memory consent must both be enabled in the saved contact record.',
          code: 'CONTACT_MEMORY_CONSENT_REQUIRED',
        });
        return;
      }

      const rawEvents = Array.isArray(body.events) ? body.events.slice(0, 20) : [];
      const events: Array<{ id: string; role: 'user' | 'assistant'; text: string; createdAt?: string }> = [];
      for (const item of rawEvents) {
        if (!item || typeof item !== 'object') continue;
        const ev = item as Record<string, unknown>;
        assertNoForgedOwnerField(ev, authUser.uid);
        const id = typeof ev.id === 'string' ? ev.id.trim().slice(0, 128) : '';
        const text = typeof ev.text === 'string' ? ev.text.trim().slice(0, 2000) : '';
        const role = ev.role === 'assistant' ? 'assistant' : 'user';
        if (id && text) {
          events.push({
            id,
            role,
            text,
            createdAt: typeof ev.createdAt === 'string' ? ev.createdAt.slice(0, 40) : undefined,
          });
        }
      }

      // Duplicate/conflict checks must use server-owned memory records, not client hints.
      const persistedMemories = await listOwnedDocuments<ContactMemoryRecord>(
        authUser.uid,
        'contactMemories',
        400,
      );
      const existingMemories = persistedMemories.filter(
        (memory) => memory.contactId === contact.id,
      );

      const autoApproveOrdinary = body.autoApproveOrdinary === true;

      const result = await extractMemoryCandidates({
        contact,
        verifiedOwnerId: authUser.uid,
        events,
        existingMemories,
        autoApproveOrdinary,
        quotaTracker: createUserQuotaTracker(authUser.uid),
      });

      appendUserActivityLog(
        authUser.uid,
        'ai',
        `Extracted contact memory candidates (${result.candidates.length})`,
        `Contact ID: ${contact.id} · Skipped sensitive: ${result.skippedSensitiveCount} · ${result.extractionMs}ms`,
        'AI Engine',
      );

      res.json(result);
    } catch (err) {
      if (err instanceof OwnerSpoofError) {
        res.status(403).json({ error: err.message, code: 'OWNER_MISMATCH' });
        return;
      }
      const classified = classifyGeminiError(err);
      res.status(classified.statusCode).json({
        error: classified.message,
        code: classified.code,
      });
    }
  });

  app.post('/api/memories/validate', requireVerifiedAuth, async (req, res) => {
    const authUser = req.authUser!;
    const state = getUserState(authUser.uid);
    if (state.emergencyPause) {
      res.status(423).json({
        error: 'Emergency Pause is active. Resume the system before adding or editing memories.',
        code: 'EMERGENCY_PAUSE_ACTIVE',
      });
      return;
    }

    const body = (req.body ?? {}) as Record<string, unknown>;
    try {
      assertNoForgedOwnerField(body, authUser.uid);
      const contactId = typeof body.contactId === 'string' ? body.contactId.trim().slice(0, 128) : '';
      if (!contactId) {
        res.status(400).json({
          error: 'Field "contactId" is required.',
          code: 'INVALID_CONTACT',
        });
        return;
      }

      const validation = validateManualMemoryInput({
        category: body.category,
        memoryTitle: body.memoryTitle,
        memoryContent: body.memoryContent,
        importance: body.importance,
        expirationAt: body.expirationAt,
      });

      if (!validation.valid || !validation.sanitized) {
        res.status(400).json({
          valid: false,
          error: validation.error ?? 'Memory entry rejected by validation policy.',
          code: 'INVALID_MEMORY_INPUT',
        });
        return;
      }

      const editingId = typeof body.editingMemoryId === 'string' ? body.editingMemoryId.trim() : '';
      const existingMemories: ContactMemoryRecord[] = [];
      if (process.env.VERCEL === '1') {
        const contact = await getOwnedDocument<ContactRecord>(authUser.uid, 'contacts', contactId);
        if (!contact || !isEligibleForMemoryExtraction(contact, authUser.uid, contactId)) {
          res.status(403).json({
            valid: false,
            error: 'Contact approval and memory consent must both be enabled in the saved contact record.',
            code: 'CONTACT_MEMORY_CONSENT_REQUIRED',
          });
          return;
        }
        const persistedMemories = await listOwnedDocuments<ContactMemoryRecord>(
          authUser.uid,
          'contactMemories',
          400,
        );
        existingMemories.push(
          ...persistedMemories.filter((memory) => memory.contactId === contactId && memory.id !== editingId),
        );
      } else {
        const rawMemories = Array.isArray(body.existingMemories)
          ? body.existingMemories.slice(0, 300)
          : [];
        for (const item of rawMemories) {
          const clean = sanitizeIncomingMemory(item, authUser.uid);
          if (clean && clean.contactId === contactId && clean.id !== editingId) {
            existingMemories.push(clean);
          }
        }
      }

      const duplicateCheck = detectDuplicateOrConflict({
        candidate: validation.sanitized,
        contactId,
        existingMemories,
      });

      res.json({
        valid: true,
        sanitized: validation.sanitized,
        duplicateCheck,
      });
    } catch (err) {
      if (err instanceof OwnerSpoofError) {
        res.status(403).json({ error: err.message, code: 'OWNER_MISMATCH' });
        return;
      }
      res.status(500).json({ error: 'Memory validation failed.', code: 'VALIDATION_ERROR' });
    }
  });

  app.post('/api/memories/search', requireVerifiedAuth, async (req, res) => {
    const authUser = req.authUser!;
    const body = (req.body ?? {}) as Record<string, unknown>;
    try {
      assertNoForgedOwnerField(body, authUser.uid);
      const contactId = typeof body.contactId === 'string' ? body.contactId.trim().slice(0, 128) : '';
      if (!contactId) {
        res.status(400).json({
          error: 'Field "contactId" is required.',
          code: 'INVALID_CONTACT',
        });
        return;
      }

      const memories: ContactMemoryRecord[] = [];
      if (process.env.VERCEL === '1') {
        const contact = await getOwnedDocument<ContactRecord>(authUser.uid, 'contacts', contactId);
        if (!contact || !isEligibleForMemoryExtraction(contact, authUser.uid, contactId)) {
          res.status(403).json({
            error: 'Contact approval and memory consent must both be enabled in the saved contact record.',
            code: 'CONTACT_MEMORY_CONSENT_REQUIRED',
          });
          return;
        }
        const persistedMemories = await listOwnedDocuments<ContactMemoryRecord>(
          authUser.uid,
          'contactMemories',
          400,
        );
        memories.push(...persistedMemories.filter((memory) => memory.contactId === contactId));
      } else {
        const rawMemories = Array.isArray(body.memories) ? body.memories.slice(0, 400) : [];
        for (const item of rawMemories) {
          const clean = sanitizeIncomingMemory(item, authUser.uid);
          if (clean) memories.push(clean);
        }
      }

      const query = typeof body.query === 'string' ? body.query.slice(0, 140) : '';
      const category =
        typeof body.category === 'string' ? (body.category as MemoryCategory | 'all') : 'all';
      const status =
        typeof body.status === 'string' ? (body.status as MemoryStatus | 'all') : 'all';

      const results = searchContactMemories({
        verifiedOwnerId: authUser.uid,
        contactId,
        memories,
        query,
        category,
        status,
      });

      res.json({
        contactId,
        results,
        count: results.length,
      });
    } catch (err) {
      if (err instanceof OwnerSpoofError) {
        res.status(403).json({ error: err.message, code: 'OWNER_MISMATCH' });
        return;
      }
      res.status(500).json({ error: 'Memory search failed.', code: 'SEARCH_ERROR' });
    }
  });

  // Phase 6: Native Android Companion Pairing, Device Revocation & Notification Ingestion
  app.post('/api/devices/pairing-code', requireVerifiedAuth, async (req, res) => {
    const authUser = req.authUser!;
    const state = getUserState(authUser.uid);
    if (state.emergencyPause) {
      res.status(423).json({
        error: 'Emergency Pause is active. Resume the system before generating pairing credentials.',
        code: 'EMERGENCY_PAUSE_ACTIVE',
      });
      return;
    }

    try {
      const generated =
        process.env.VERCEL === '1'
          ? createSecurePairingCode(authUser.uid)
          : generatePairingCodeForUser(authUser.uid);
      if (process.env.VERCEL === '1') {
        await persistPairingCode(authUser.uid, generated.pairingCode);
      }
      appendUserActivityLog(
        authUser.uid,
        'android',
        'Android pairing code generated',
        `Single-use 5-minute pairing credential issued (expires ${generated.expiresAt}).`,
        'Web Console',
      );
      res.json(generated);
    } catch {
      res.status(503).json({
        error: 'Secure pairing storage is temporarily unavailable. Please try again.',
        code: 'DEVICE_PERSISTENCE_UNAVAILABLE',
      });
    }
  });

  app.get('/api/devices', requireVerifiedAuth, async (req, res) => {
    const authUser = req.authUser!;
    if (process.env.VERCEL === '1') {
      try {
        const persistedDevices = await listOwnedDocuments(authUser.uid, 'devices', 25);
        syncDevicesIntoServerStore(authUser.uid, persistedDevices);
      } catch {
        res.status(503).json({
          error: 'Device list storage is temporarily unavailable.',
          code: 'DEVICE_PERSISTENCE_UNAVAILABLE',
        });
        return;
      }
    }
    res.json({
      devices: getUserDevicesList(authUser.uid),
      companion: computeCompanionStatus(authUser.uid),
    });
  });

  app.post('/api/devices/register', requireVerifiedAuth, async (req, res) => {
    const authUser = req.authUser!;
    const state = getUserState(authUser.uid);
    if (state.emergencyPause) {
      res.status(423).json({
        error: 'Emergency Pause is active. Resume the system before registering or syncing devices.',
        code: 'EMERGENCY_PAUSE_ACTIVE',
      });
      return;
    }

    const body = (req.body ?? {}) as Record<string, unknown>;
    try {
      assertNoForgedOwnerField(body, authUser.uid);
      const deviceId = typeof body.deviceId === 'string' ? body.deviceId : '';
      if (process.env.VERCEL === '1' && !isValidDeviceId(deviceId)) {
        throw new DeviceSecurityError('Invalid deviceId.', 400, 'INVALID_DEVICE_ID');
      }
      if (
        process.env.VERCEL === '1' &&
        body.platform !== 'android' &&
        body.platform !== 'web'
      ) {
        throw new DeviceSecurityError('platform must be "android" or "web".', 400, 'INVALID_PLATFORM');
      }
      if (
        process.env.VERCEL === '1' &&
        (typeof body.deviceName !== 'string' || !body.deviceName.trim())
      ) {
        throw new DeviceSecurityError('deviceName is required (1-80 chars).', 400, 'INVALID_DEVICE_NAME');
      }
      let requiresPersistedPairingCode = false;
      if (process.env.VERCEL === '1') {
        // Hydrate the complete bounded device set before applying the per-user limit.
        // This keeps cold Vercel instances from treating every registration as a first device.
        const persistedDevices = await listOwnedDocuments(authUser.uid, 'devices', 25);
        syncDevicesIntoServerStore(authUser.uid, persistedDevices);
        const persistedDevice = persistedDevices.find((device) => device.id === deviceId) ?? null;
        assertDeviceRegistrationCapacity(deviceId, persistedDevices);
        requiresPersistedPairingCode = body.platform === 'android' && !persistedDevice;
        if (requiresPersistedPairingCode && (typeof body.pairingCode !== 'string' || !body.pairingCode.trim())) {
          throw new DeviceSecurityError('A valid single-use pairing code is required for a new Android device.', 403, 'PAIRING_CODE_REQUIRED');
        }
      }
      const device = registerOrUpdateUserDevice(authUser.uid, {
        deviceId: body.deviceId,
        deviceName: body.deviceName,
        userNickname: body.userNickname,
        platform: body.platform,
        appVersion: body.appVersion,
        androidVersion: body.androidVersion,
        notificationPermissionGranted: body.notificationPermissionGranted,
        listenerActive: body.listenerActive,
        pairingCode: process.env.VERCEL === '1' ? undefined : body.pairingCode,
      }, process.env.VERCEL !== '1');
      if (process.env.VERCEL === '1') {
        const persisted = await consumePairingCodeAndSaveOwnedDevice(
          authUser.uid,
          device,
          requiresPersistedPairingCode ? String(body.pairingCode) : null,
        );
        if (!persisted.ok) {
          const code = persisted.code ?? 'INVALID_PAIRING_CODE';
          const message =
            code === 'PAIRING_CODE_USED'
              ? 'Pairing code has already been used. Generate a new code from the Web Console.'
              : code === 'PAIRING_CODE_EXPIRED'
                ? 'Pairing code has expired. Generate a new code from the Web Console.'
                : 'Pairing code was not recognized for this account.';
          throw new DeviceSecurityError(message, 403, code);
        }
        // Commit the in-memory view only after the durable Firestore transaction succeeds.
        syncDevicesIntoServerStore(authUser.uid, [device]);
      }

      appendUserActivityLog(
        authUser.uid,
        'android',
        device.platform === 'android' ? 'Android companion synced' : 'Web console synced',
        `${device.deviceName} (${device.id}) · Listener: ${device.listenerActive ? 'Active' : 'Inactive'}`,
        device.platform === 'android' ? 'Android Companion' : 'Web Console',
      );

      res.json({
        device,
        status: buildSystemStatus(authUser),
      });
    } catch (err) {
      if (err instanceof OwnerSpoofError) {
        res.status(403).json({ error: err.message, code: 'OWNER_MISMATCH' });
        return;
      }
      if (err instanceof DeviceSecurityError) {
        res.status(err.statusCode).json({ error: err.message, code: err.code });
        return;
      }
      if (process.env.VERCEL === '1') {
        res.status(503).json({ error: 'Device persistence is temporarily unavailable.', code: 'DEVICE_PERSISTENCE_UNAVAILABLE' });
        return;
      }
      res.status(500).json({ error: 'Device registration failed.', code: 'DEVICE_REGISTER_ERROR' });
    }
  });

  app.post('/api/devices/:deviceId/revoke', requireVerifiedAuth, async (req, res) => {
    const authUser = req.authUser!;
    try {
      if (process.env.VERCEL === '1') {
        const persistedDevice = await getOwnedDocument(authUser.uid, 'devices', req.params.deviceId);
        if (persistedDevice) syncDevicesIntoServerStore(authUser.uid, [persistedDevice]);
      }
      const revoked = revokeUserDevice(authUser.uid, req.params.deviceId);
      if (process.env.VERCEL === '1') {
        await saveOwnedDevice(authUser.uid, revoked);
      }
      appendUserActivityLog(
        authUser.uid,
        'security',
        `Device revoked (${revoked.deviceName})`,
        `Device ${revoked.id} permanently revoked. Further API calls from this device ID are blocked.`,
        'Web Console',
      );
      res.json({
        device: revoked,
        status: buildSystemStatus(authUser),
      });
    } catch (err) {
      if (err instanceof DeviceSecurityError) {
        res.status(err.statusCode).json({ error: err.message, code: err.code });
        return;
      }
      if (process.env.VERCEL === '1') {
        res.status(503).json({ error: 'Device persistence is temporarily unavailable.', code: 'DEVICE_PERSISTENCE_UNAVAILABLE' });
        return;
      }
      res.status(500).json({ error: 'Failed to revoke device.', code: 'DEVICE_REVOKE_ERROR' });
    }
  });

  app.post('/api/notifications/ingest', requireVerifiedAuth, async (req, res) => {
    const authUser = req.authUser!;
    const state = getUserState(authUser.uid);
    if (state.emergencyPause) {
      res.status(423).json({
        error: 'Emergency Pause is active. Notification ingestion and automated actions are paused.',
        code: 'EMERGENCY_PAUSE_ACTIVE',
      });
      return;
    }

    const body = (req.body ?? {}) as Record<string, unknown>;
    const headerDeviceId = req.header('x-device-id')?.trim() || '';
    const bodyDeviceId =
      typeof body.deviceId === 'string' && body.deviceId.trim()
        ? body.deviceId.trim()
        : '';

    try {
      assertNoForgedOwnerField(body, authUser.uid);
      if (!isValidDeviceId(headerDeviceId)) {
        throw new DeviceSecurityError(
          'A valid X-Device-Id header is required for notification ingestion.',
          400,
          'INVALID_DEVICE_ID',
        );
      }
      if (bodyDeviceId && bodyDeviceId !== headerDeviceId) {
        throw new DeviceSecurityError(
          'Notification deviceId must match the authenticated X-Device-Id header.',
          403,
          'DEVICE_ID_MISMATCH',
        );
      }
      const deviceId = headerDeviceId;
      await assertRegisteredAndroidDevice(authUser.uid, deviceId);
      const outcome = ingestWhatsAppNotifications(authUser.uid, deviceId, body.notifications);
      if (process.env.VERCEL === '1' && outcome.accepted.length > 0) {
        const persistedAccepted = [];
        for (const event of outcome.accepted) {
          const inserted = await persistNotificationEvent(authUser.uid, event);
          if (inserted) persistedAccepted.push(event);
          else outcome.duplicatesSkipped += 1;
        }
        outcome.accepted.splice(0, outcome.accepted.length, ...persistedAccepted);
      }

      let analyzedCount = 0;
      const automationExecutions = [] as ReturnType<typeof evaluateAutomationRulesForEvent>;
      if (outcome.accepted.length > 0) {
        const intelOutcome = await processWhatsAppEvents({
          uid: authUser.uid,
          rawEvents: outcome.accepted as unknown as Array<Record<string, unknown>>,
          useAi: false,
        });
        analyzedCount = intelOutcome.processed.length;

        for (const ev of intelOutcome.processed) {
          const evalExecs = evaluateAutomationRulesForEvent({
            uid: authUser.uid,
            event: ev,
            emergencyPaused: state.emergencyPause,
            onPrepareReplyDraft: ({ event: evItem, draftText }) =>
              createApprovalDraftFromAutomation({
                uid: authUser.uid,
                event: evItem,
                draftText,
              })?.id ?? null,
          });
          automationExecutions.push(...evalExecs);
        }

        appendUserActivityLog(
          authUser.uid,
          'android',
          `Ingested ${outcome.accepted.length} WhatsApp notification(s)`,
          `Device: ${deviceId} · Duplicates skipped: ${outcome.duplicatesSkipped} · Analyzed: ${analyzedCount} · Automations run: ${automationExecutions.length}`,
          'Android Companion',
        );
      }

      res.json({
        ...outcome,
        analyzedCount,
        automationExecutions,
        status: buildSystemStatus(authUser),
      });
    } catch (err) {
      if (err instanceof OwnerSpoofError) {
        res.status(403).json({ error: err.message, code: 'OWNER_MISMATCH' });
        return;
      }
      if (err instanceof DeviceSecurityError) {
        res.status(err.statusCode).json({ error: err.message, code: err.code });
        return;
      }
      if (err instanceof CommunicationIntelligenceError) {
        res.status(err.statusCode).json({ error: err.message, code: err.code });
        return;
      }
      if (process.env.VERCEL === '1') {
        res.status(503).json({ error: 'Notification storage is temporarily unavailable.', code: 'NOTIFICATION_PERSISTENCE_UNAVAILABLE' });
        return;
      }
      res.status(500).json({ error: 'Notification ingestion failed.', code: 'INGEST_ERROR' });
    }
  });

  app.get('/api/notifications', requireVerifiedAuth, async (req, res) => {
    const authUser = req.authUser!;
    const rawLimit = Number(req.query.limit || 50);
    try {
      const items = process.env.VERCEL === '1'
        ? await listPersistedNotificationEvents(authUser.uid, Number.isFinite(rawLimit) ? rawLimit : 50)
        : listUserNotifications(authUser.uid, Number.isFinite(rawLimit) ? rawLimit : 50);
      res.json({ notifications: items, count: items.length });
    } catch {
      res.status(503).json({ error: 'Notification storage is temporarily unavailable.', code: 'NOTIFICATION_PERSISTENCE_UNAVAILABLE' });
    }
  });

  app.delete('/api/notifications', requireVerifiedAuth, async (req, res) => {
    const authUser = req.authUser!;
    try {
      const cleared = process.env.VERCEL === '1'
        ? await clearPersistedNotificationEvents(authUser.uid)
        : clearUserNotifications(authUser.uid);
      if (process.env.VERCEL === '1') clearUserNotifications(authUser.uid);
      appendUserActivityLog(
        authUser.uid,
        'android',
        `Cleared ${cleared} captured notification(s)`,
        'User cleared synced WhatsApp notification buffer.',
        'Web Console',
      );
      res.json({ cleared, status: buildSystemStatus(authUser) });
    } catch {
      res.status(503).json({ error: 'Notification storage is temporarily unavailable.', code: 'NOTIFICATION_PERSISTENCE_UNAVAILABLE' });
    }
  });

  app.post('/api/notifications/:notificationId/action-result', requireVerifiedAuth, async (req, res) => {
    const authUser = req.authUser!;
    const state = getUserState(authUser.uid);
    if (state.emergencyPause) {
      res.status(423).json({
        error: 'Emergency Pause is active. Automated and companion reply actions are blocked.',
        code: 'EMERGENCY_PAUSE_ACTIVE',
      });
      return;
    }

    const body = (req.body ?? {}) as Record<string, unknown>;
    const actionStatus = body.actionStatus;
    if (
      actionStatus !== 'draft_prepared' &&
      actionStatus !== 'replied_remote_input' &&
      actionStatus !== 'opened_intent' &&
      actionStatus !== 'failed'
    ) {
      res.status(400).json({
        error: 'Invalid actionStatus. Must be draft_prepared, replied_remote_input, opened_intent, or failed.',
        code: 'INVALID_ACTION_STATUS',
      });
      return;
    }

    let updated;
    try {
      const deviceId = req.header('x-device-id')?.trim() || '';
      if (!isValidDeviceId(deviceId)) {
        throw new DeviceSecurityError(
          'A valid X-Device-Id header is required for companion action results.',
          400,
          'INVALID_DEVICE_ID',
        );
      }
      await assertRegisteredAndroidDevice(authUser.uid, deviceId);
      updated = process.env.VERCEL === '1'
        ? await updatePersistedNotificationAction(
            authUser.uid,
            req.params.notificationId,
            actionStatus,
            typeof body.remoteInputAvailable === 'boolean' ? body.remoteInputAvailable : undefined,
            undefined,
            deviceId,
          )
        : recordNotificationActionResult(
            authUser.uid,
            req.params.notificationId,
            actionStatus,
            typeof body.remoteInputAvailable === 'boolean' ? body.remoteInputAvailable : undefined,
            deviceId,
          );
    } catch (err) {
      if (err instanceof DeviceSecurityError) {
        res.status(err.statusCode).json({ error: err.message, code: err.code });
        return;
      }
      res.status(503).json({ error: 'Notification storage is temporarily unavailable.', code: 'NOTIFICATION_PERSISTENCE_UNAVAILABLE' });
      return;
    }
    if (!updated) {
      res.status(404).json({
        error: 'Notification event not found for this user.',
        code: 'NOTIFICATION_NOT_FOUND',
      });
      return;
    }

    appendUserActivityLog(
      authUser.uid,
      'android',
      `WhatsApp reply action (${actionStatus})`,
      `Sender: ${updated.senderName} · Package: ${updated.packageName}`,
      'Android Companion',
    );
    res.json({ notification: updated });
  });

  // Phase 7: Communication Intelligence, Priority Scoring, Smart Replies & Summaries
  app.get('/api/intelligence/dashboard', requireVerifiedAuth, (req, res) => {
    const authUser = req.authUser!;
    const metrics = computeCommunicationDashboard(authUser.uid);
    const snapshot = listCommunicationEvents({ uid: authUser.uid, limit: 60 });
    res.json({
      metrics,
      recentEvents: snapshot.events.slice(0, 10),
      pendingSuggestionsCount: metrics.pendingSuggestionsCount,
    });
  });

  app.get('/api/intelligence/events', requireVerifiedAuth, (req, res) => {
    const authUser = req.authUser!;
    const filter =
      typeof req.query.filter === 'string'
        ? (req.query.filter as CommunicationIntelligenceFilter)
        : 'all';
    const query = typeof req.query.q === 'string' ? req.query.q : '';
    const eventType =
      typeof req.query.eventType === 'string'
        ? (req.query.eventType as CommunicationEventType | 'all')
        : 'all';
    const rawLimit = Number(req.query.limit || 100);
    const data = listCommunicationEvents({
      uid: authUser.uid,
      filter,
      query,
      eventType,
      limit: Number.isFinite(rawLimit) ? rawLimit : 100,
    });
    res.json({
      ...data,
      metrics: computeCommunicationDashboard(authUser.uid),
    });
  });

  app.post('/api/intelligence/events/process', requireVerifiedAuth, enforceAiRateLimit, async (req, res) => {
    const authUser = req.authUser!;
    const state = getUserState(authUser.uid);
    if (state.emergencyPause) {
      res.status(423).json({
        error: 'Emergency Pause is active. Communication intelligence processing is paused.',
        code: 'EMERGENCY_PAUSE_ACTIVE',
      });
      return;
    }

    const body = (req.body ?? {}) as Record<string, unknown>;
    try {
      assertNoForgedOwnerField(body, authUser.uid);
      const memoryScope = await loadValidatedMemoryScope(body, authUser.uid);
      const rawEvents = Array.isArray(body.events)
        ? (body.events as Array<Record<string, unknown>>)
        : [];
      for (const item of rawEvents) {
        if (item && typeof item === 'object' && !Array.isArray(item)) {
          assertNoForgedOwnerField(item, authUser.uid);
        }
      }

      const outcome = await processWhatsAppEvents({
        uid: authUser.uid,
        rawEvents,
        contacts: memoryScope?.contacts ?? [],
        useAi: body.useAi === true,
        quotaTracker: createUserQuotaTracker(authUser.uid),
      });

      const contactMap = new Map((memoryScope?.contacts ?? []).map((c) => [c.id, c]));
      const automationExecutions = [] as ReturnType<typeof evaluateAutomationRulesForEvent>;
      const automationDrafts: Array<{ id: string; ownerId: string } & Record<string, unknown>> = [];
      for (const ev of outcome.processed) {
        const matchedContact = ev.matchedContactId ? contactMap.get(ev.matchedContactId) : undefined;
        const evalExecs = evaluateAutomationRulesForEvent({
          uid: authUser.uid,
          event: ev,
          emergencyPaused: state.emergencyPause,
          contactType: matchedContact?.contactType ?? null,
          onPrepareReplyDraft: ({ event: evItem, draftText }) => {
            const draft = createApprovalDraftFromAutomation({ uid: authUser.uid, event: evItem, draftText });
            if (draft) automationDrafts.push(draft as unknown as { id: string; ownerId: string } & Record<string, unknown>);
            return draft?.id ?? null;
          },
        });
        automationExecutions.push(...evalExecs);
      }

      for (const event of outcome.processed) {
        await persistCommunicationRecord(authUser.uid, 'communicationEvents', event as unknown as { id: string; ownerId: string } & Record<string, unknown>);
      }
      for (const suggestion of outcome.suggestionsCreated) {
        await persistCommunicationRecord(authUser.uid, 'communicationSuggestions', suggestion as unknown as { id: string; ownerId: string } & Record<string, unknown>);
      }
      for (const draft of automationDrafts) {
        await persistCommunicationRecord(authUser.uid, 'smartReplyDrafts', draft);
      }
      for (const execution of automationExecutions) {
        await persistAutomationExecution(authUser.uid, execution as unknown as AutomationExecutionRecord);
      }
      for (const rule of listAutomationRules(authUser.uid)) {
        await persistAutomationRule(authUser.uid, rule);
      }

      if (outcome.processed.length > 0) {
        appendUserActivityLog(
          authUser.uid,
          'ai',
          `Analyzed ${outcome.processed.length} communication event(s)`,
          `Suggestions created: ${outcome.suggestionsCreated.length} · Duplicates skipped: ${outcome.duplicatesSkipped} · Automations run: ${automationExecutions.length}`,
          'AI Engine',
        );
      }

      res.json({
        ...outcome,
        automationExecutions,
        metrics: computeCommunicationDashboard(authUser.uid),
      });
    } catch (err) {
      sendAiError(res, err);
    }
  });

  app.patch('/api/intelligence/events/:eventId/status', requireVerifiedAuth, async (req, res) => {
    const authUser = req.authUser!;
    const state = getUserState(authUser.uid);
    if (state.emergencyPause) {
      res.status(423).json({
        error: 'Emergency Pause is active. Event status updates are paused.',
        code: 'EMERGENCY_PAUSE_ACTIVE',
      });
      return;
    }

    const body = (req.body ?? {}) as Record<string, unknown>;
    const responseStatus = body.responseStatus as CommunicationResponseStatus;
    if (
      ![
        'needs_response',
        'draft_prepared',
        'waiting_approval',
        'responded',
        'deferred',
        'dismissed',
      ].includes(responseStatus)
    ) {
      res.status(400).json({ error: 'Invalid responseStatus.', code: 'INVALID_STATUS' });
      return;
    }
    const priority =
      body.priority === 'critical' ||
      body.priority === 'high' ||
      body.priority === 'normal' ||
      body.priority === 'low'
        ? (body.priority as CommunicationPriority)
        : undefined;

    try {
      const event = updateCommunicationEventStatus({
        uid: authUser.uid,
        eventId: req.params.eventId,
        responseStatus,
        priority,
      });
      await persistCommunicationRecord(authUser.uid, 'communicationEvents', event as unknown as { id: string; ownerId: string } & Record<string, unknown>);
      res.json({ event, metrics: computeCommunicationDashboard(authUser.uid) });
    } catch (err) {
      if (err instanceof CommunicationIntelligenceError) {
        res.status(err.statusCode).json({ error: err.message, code: err.code });
        return;
      }
      res.status(500).json({ error: 'Failed to update event status.', code: 'UPDATE_ERROR' });
    }
  });

  app.post('/api/intelligence/contacts/map', requireVerifiedAuth, async (req, res) => {
    const authUser = req.authUser!;
    const state = getUserState(authUser.uid);
    if (state.emergencyPause) {
      res.status(423).json({
        error: 'Emergency Pause is active. Contact mapping updates are paused.',
        code: 'EMERGENCY_PAUSE_ACTIVE',
      });
      return;
    }

    const body = (req.body ?? {}) as Record<string, unknown>;
    try {
      assertNoForgedOwnerField(body, authUser.uid);
      const memoryScope = await loadValidatedMemoryScope(body, authUser.uid);
      const status = body.status === 'ignored' ? 'ignored' : 'confirmed';
      const outcome = mapUnknownSenderToContact({
        uid: authUser.uid,
        senderName: typeof body.senderName === 'string' ? body.senderName : '',
        senderPhone: typeof body.senderPhone === 'string' ? body.senderPhone : null,
        contactId: typeof body.contactId === 'string' ? body.contactId : null,
        contactName: typeof body.contactName === 'string' ? body.contactName : null,
        status,
        contacts: memoryScope?.contacts ?? [],
      });

      await persistCommunicationRecord(authUser.uid, 'contactMappings', outcome.mapping as unknown as { id: string; ownerId: string } & Record<string, unknown>);
      for (const event of outcome.updatedEvents) {
        await persistCommunicationRecord(authUser.uid, 'communicationEvents', event as unknown as { id: string; ownerId: string } & Record<string, unknown>);
      }
      appendUserActivityLog(
        authUser.uid,
        'preferences',
        `Sender mapping ${status}: ${outcome.mapping.senderName}`,
        `Updated ${outcome.updatedEventsCount} communication event(s).`,
        'Web Console',
      );
      res.json({
        ...outcome,
        metrics: computeCommunicationDashboard(authUser.uid),
      });
    } catch (err) {
      if (err instanceof OwnerSpoofError) {
        res.status(403).json({ error: err.message, code: 'OWNER_MISMATCH' });
        return;
      }
      if (err instanceof CommunicationIntelligenceError) {
        res.status(err.statusCode).json({ error: err.message, code: err.code });
        return;
      }
      res.status(500).json({ error: 'Contact mapping failed.', code: 'MAPPING_ERROR' });
    }
  });

  app.post('/api/intelligence/drafts', requireVerifiedAuth, enforceAiRateLimit, async (req, res) => {
    const authUser = req.authUser!;
    const state = getUserState(authUser.uid);
    if (state.emergencyPause) {
      res.status(423).json({
        error: 'Emergency Pause is active. Smart reply drafting is paused.',
        code: 'EMERGENCY_PAUSE_ACTIVE',
      });
      return;
    }

    const body = (req.body ?? {}) as Record<string, unknown>;
    try {
      assertNoForgedOwnerField(body, authUser.uid);
      const memoryScope = await loadValidatedMemoryScope(body, authUser.uid);
      const eventId = typeof body.eventId === 'string' ? body.eventId.trim() : '';
      if (!eventId) {
        res.status(400).json({ error: 'Field "eventId" is required.', code: 'INVALID_EVENT_ID' });
        return;
      }
      const allowedTones = new Set<SmartReplyTone>([
        'short',
        'detailed',
        'formal',
        'friendly',
        'professional',
        'polite',
        'context_aware',
        'custom',
      ]);
      const tone: SmartReplyTone = allowedTones.has(body.tone as SmartReplyTone)
        ? (body.tone as SmartReplyTone)
        : 'polite';

      const requestedLanguage =
        typeof body.language === 'string'
          ? (body.language as 'auto' | SmartReplyLanguage)
          : 'auto';

      const draft = await generateSmartReplyDraft({
        uid: authUser.uid,
        eventId,
        tone,
        requestedLanguage,
        customInstruction:
          typeof body.customInstruction === 'string' ? body.customInstruction.slice(0, 240) : undefined,
        contacts: memoryScope?.contacts ?? [],
        memories: memoryScope?.memories ?? [],
        quotaTracker: createUserQuotaTracker(authUser.uid),
      });

      await persistCommunicationRecord(authUser.uid, 'smartReplyDrafts', draft as unknown as { id: string; ownerId: string } & Record<string, unknown>);
      appendUserActivityLog(
        authUser.uid,
        'ai',
        `Smart reply drafted for ${draft.recipientName} (${draft.tone})`,
        `Language: ${draft.language} · Isolated memories used: ${draft.usedMemoryCount ?? 0} · Awaiting explicit approval`,
        'AI Engine',
      );
      res.json({ draft, metrics: computeCommunicationDashboard(authUser.uid) });
    } catch (err) {
      sendAiError(res, err);
    }
  });

  app.post('/api/intelligence/drafts/:draftId/action', requireVerifiedAuth, async (req, res) => {
    const authUser = req.authUser!;
    const state = getUserState(authUser.uid);
    if (state.emergencyPause) {
      res.status(423).json({
        error: 'Emergency Pause is active. Draft actions are blocked.',
        code: 'EMERGENCY_PAUSE_ACTIVE',
      });
      return;
    }

    const body = (req.body ?? {}) as Record<string, unknown>;
    const action = body.action;
    if (
      action !== 'edit' &&
      action !== 'save' &&
      action !== 'waiting_approval' &&
      action !== 'approve' &&
      action !== 'sent_remote_input' &&
      action !== 'opened_intent' &&
      action !== 'reject'
    ) {
      res.status(400).json({ error: 'Invalid draft action.', code: 'INVALID_ACTION' });
      return;
    }

    try {
      const result = applySmartReplyAction({
        uid: authUser.uid,
        draftId: req.params.draftId,
        action,
        editedText: typeof body.editedText === 'string' ? body.editedText : undefined,
      });
      await persistCommunicationRecord(authUser.uid, 'smartReplyDrafts', result.draft as unknown as { id: string; ownerId: string } & Record<string, unknown>);
      if (result.event) await persistCommunicationRecord(authUser.uid, 'communicationEvents', result.event as unknown as { id: string; ownerId: string } & Record<string, unknown>);

      appendUserActivityLog(
        authUser.uid,
        'ai',
        `Smart reply ${action} (${result.draft.recipientName})`,
        `Draft status: ${result.draft.status} · User edited: ${result.draft.userEdited ? 'Yes' : 'No'}`,
        'Web Console',
      );
      res.json({
        ...result,
        metrics: computeCommunicationDashboard(authUser.uid),
      });
    } catch (err) {
      if (err instanceof CommunicationIntelligenceError) {
        res.status(err.statusCode).json({ error: err.message, code: err.code });
        return;
      }
      res.status(500).json({ error: 'Draft action failed.', code: 'DRAFT_ACTION_ERROR' });
    }
  });

  app.post('/api/intelligence/suggestions/:suggestionId/decision', requireVerifiedAuth, async (req, res) => {
    const authUser = req.authUser!;
    const state = getUserState(authUser.uid);
    if (state.emergencyPause) {
      res.status(423).json({
        error: 'Emergency Pause is active. Suggestion confirmations are blocked.',
        code: 'EMERGENCY_PAUSE_ACTIVE',
      });
      return;
    }

    const body = (req.body ?? {}) as Record<string, unknown>;
    const decision = body.decision;
    if (decision !== 'approved' && decision !== 'dismissed') {
      res.status(400).json({ error: 'decision must be "approved" or "dismissed".', code: 'INVALID_DECISION' });
      return;
    }

    try {
      const suggestion = decideCommunicationSuggestion({
        uid: authUser.uid,
        suggestionId: req.params.suggestionId,
        decision,
      });
      await persistCommunicationRecord(authUser.uid, 'communicationSuggestions', suggestion as unknown as { id: string; ownerId: string } & Record<string, unknown>);
      appendUserActivityLog(
        authUser.uid,
        'ai',
        `Communication suggestion ${decision}`,
        `${suggestion.suggestionType}: ${suggestion.title}`,
        'Web Console',
      );
      res.json({ suggestion, metrics: computeCommunicationDashboard(authUser.uid) });
    } catch (err) {
      if (err instanceof CommunicationIntelligenceError) {
        res.status(err.statusCode).json({ error: err.message, code: err.code });
        return;
      }
      res.status(500).json({ error: 'Suggestion update failed.', code: 'SUGGESTION_ERROR' });
    }
  });

  app.post('/api/intelligence/summaries', requireVerifiedAuth, enforceAiRateLimit, async (req, res) => {
    const authUser = req.authUser!;
    const state = getUserState(authUser.uid);
    if (state.emergencyPause) {
      res.status(423).json({
        error: 'Emergency Pause is active. Summary generation is paused.',
        code: 'EMERGENCY_PAUSE_ACTIVE',
      });
      return;
    }

    const body = (req.body ?? {}) as Record<string, unknown>;
    const allowedScopes = new Set<CommunicationSummaryScope>([
      'individual',
      'contact',
      'recent',
      'pending',
      'important',
    ]);
    const scope: CommunicationSummaryScope = allowedScopes.has(body.scope as CommunicationSummaryScope)
      ? (body.scope as CommunicationSummaryScope)
      : 'recent';

    try {
      assertNoForgedOwnerField(body, authUser.uid);
      const summary = await generateCommunicationSummary({
        uid: authUser.uid,
        scope,
        contactId: typeof body.contactId === 'string' ? body.contactId : undefined,
        contactName: typeof body.contactName === 'string' ? body.contactName : undefined,
        eventId: typeof body.eventId === 'string' ? body.eventId : undefined,
        language:
          typeof body.language === 'string'
            ? (body.language as 'auto' | SmartReplyLanguage)
            : 'auto',
        quotaTracker: createUserQuotaTracker(authUser.uid),
      });

      await persistCommunicationRecord(authUser.uid, 'communicationSummaries', summary as unknown as { id: string; ownerId: string } & Record<string, unknown>);
      appendUserActivityLog(
        authUser.uid,
        'ai',
        `Communication summary generated (${summary.scope})`,
        `Events covered: ${summary.eventCount} (${summary.timePeriodLabel})`,
        'AI Engine',
      );
      res.json({ summary });
    } catch (err) {
      sendAiError(res, err);
    }
  });

  // Phase 8: Suggestion Conversion to Persistent Task or Smart Reminder
  app.post('/api/intelligence/suggestions/:suggestionId/convert', requireVerifiedAuth, async (req, res) => {
    const authUser = req.authUser!;
    const state = getUserState(authUser.uid);
    if (state.emergencyPause) {
      res.status(423).json({
        error: 'Emergency Pause is active. Suggestion conversions are paused.',
        code: 'EMERGENCY_PAUSE_ACTIVE',
      });
      return;
    }

    const body = (req.body ?? {}) as Record<string, unknown>;
    try {
      assertNoForgedOwnerField(body, authUser.uid);
      const found = getCommunicationSuggestionById(authUser.uid, req.params.suggestionId);
      if (!found) {
        res.status(404).json({ error: 'Suggestion not found.', code: 'SUGGESTION_NOT_FOUND' });
        return;
      }

      const targetType: 'task' | 'reminder' =
        body.targetType === 'reminder' ||
        (body.targetType !== 'task' && found.suggestion.suggestionType === 'reminder')
          ? 'reminder'
          : 'task';
      const tz = normalizeTimezone(body.timezone);
      const localToday = getLocalDateAndTime(Date.now(), tz);
      const approvedSuggestion =
        found.suggestion.status === 'pending'
          ? decideCommunicationSuggestion({
              uid: authUser.uid,
              suggestionId: found.suggestion.id,
              decision: 'approved',
            })
          : found.suggestion;

      const title = safeTrim(body.title, 160) || approvedSuggestion.title;
      const dueDate =
        typeof body.dueDate === 'string' && /^\d{4}-\d{2}-\d{2}$/.test(body.dueDate.trim())
          ? body.dueDate.trim()
          : approvedSuggestion.suggestedDate ?? localToday.date;
      const dueTime =
        typeof body.dueTime === 'string' && /^([01]\d|2[0-3]):[0-5]\d$/.test(body.dueTime.trim())
          ? body.dueTime.trim()
          : approvedSuggestion.suggestedTime ?? '10:00';

      if (targetType === 'reminder') {
        const { reminder } = createReminder(authUser.uid, {
          title,
          message: approvedSuggestion.explanation,
          scheduledDate: dueDate,
          scheduledTime: dueTime,
          timezone: tz,
          sourceEventId: approvedSuggestion.communicationEventId,
          contactId: found.sourceEvent?.matchedContactId ?? null,
          contactName: found.sourceEvent?.matchedContactName ?? found.sourceEvent?.senderName ?? null,
          dedupKey: `sug_rem_${approvedSuggestion.id}`,
        });
        await persistPlannerReminder(authUser.uid, reminder);
        appendUserActivityLog(
          authUser.uid,
          'ai',
          'Converted WhatsApp suggestion to Smart Reminder',
          `${reminder.title} · ${reminder.scheduledDate} ${reminder.scheduledTime}`,
          'Web Console',
        );
        res.json({
          suggestion: approvedSuggestion,
          createdType: 'reminder',
          task: null,
          reminder,
          metrics: computeCommunicationDashboard(authUser.uid),
          status: buildSystemStatus(authUser),
        });
        return;
      }

      const { task } = createTask(authUser.uid, {
        title,
        description: approvedSuggestion.explanation,
        priority: found.sourceEvent?.priority ?? 'high',
        category: 'whatsapp_followup',
        dueDate,
        dueTime,
        timezone: tz,
        sourceEventId: approvedSuggestion.communicationEventId,
        sourceSuggestionId: approvedSuggestion.id,
        contactId: found.sourceEvent?.matchedContactId ?? null,
        contactName: found.sourceEvent?.matchedContactName ?? found.sourceEvent?.senderName ?? null,
        dedupKey: `sug_task_${approvedSuggestion.id}`,
      });
      await persistPlannerTask(authUser.uid, task);
      appendUserActivityLog(
        authUser.uid,
        'ai',
        'Converted WhatsApp suggestion to Daily Planner task',
        `${task.title} (${task.priority})`,
        'Web Console',
      );
      res.json({
        suggestion: approvedSuggestion,
        createdType: 'task',
        task,
        reminder: null,
        metrics: computeCommunicationDashboard(authUser.uid),
        status: buildSystemStatus(authUser),
      });
    } catch (err) {
      sendAiError(res, err);
    }
  });

  // Phase 8: Planner Dashboard, Tasks CRUD, Smart Reminders & Automation Rules
  app.get('/api/planner/dashboard', requireVerifiedAuth, async (req, res) => {
    const authUser = req.authUser!;
    const state = getUserState(authUser.uid);
    if (process.env.VERCEL === '1') {
      try {
        const persistedPause = await getOrInitializeEmergencyPause(authUser.uid);
        state.emergencyPause = persistedPause.emergencyPause;
        state.emergencyPauseUpdatedAt = persistedPause.emergencyPauseUpdatedAt;
      } catch {
        res.status(503).json({ error: 'Security settings are temporarily unavailable.', code: 'SECURITY_SETTINGS_UNAVAILABLE' });
        return;
      }
    }
    if (!state.emergencyPause) {
      const reconciled = reconcileUserReminders(authUser.uid, { emergencyPaused: state.emergencyPause });
      try {
        for (const reminder of [...reconciled.triggeredNow, ...reconciled.missedCatchups, ...reconciled.spawnedRecurrences]) {
          await persistPlannerReminder(authUser.uid, reminder);
        }
      } catch (err) {
        sendAiError(res, err);
        return;
      }
    }
    res.json({
      dashboard: buildPlannerDashboard(authUser.uid, state.emergencyPause),
      status: buildSystemStatus(authUser),
    });
  });

  app.get('/api/tasks', requireVerifiedAuth, (req, res) => {
    const authUser = req.authUser!;
    const tasks = listTasks(authUser.uid, {
      status: typeof req.query.status === 'string' ? req.query.status : 'all',
      priority: typeof req.query.priority === 'string' ? req.query.priority : 'all',
      category: typeof req.query.category === 'string' ? req.query.category : 'all',
      query: typeof req.query.q === 'string' ? req.query.q : '',
      overdueOnly: req.query.overdueOnly === 'true',
    });
    res.json({
      tasks,
      stats: computeTaskStatistics(authUser.uid),
    });
  });

  app.get('/api/tasks/stats', requireVerifiedAuth, (req, res) => {
    res.json({ stats: computeTaskStatistics(req.authUser!.uid) });
  });

  app.post('/api/tasks', requireVerifiedAuth, async (req, res) => {
    const authUser = req.authUser!;
    const state = getUserState(authUser.uid);
    if (state.emergencyPause) {
      res.status(423).json({
        error: 'Emergency Pause is active. Resume before creating or modifying tasks.',
        code: 'EMERGENCY_PAUSE_ACTIVE',
      });
      return;
    }

    const body = (req.body ?? {}) as Record<string, unknown>;
    try {
      assertNoForgedOwnerField(body, authUser.uid);
      const scheduleText = safeTrim(body.scheduleText, 300);
      const parsedNl = scheduleText
        ? parseNaturalLanguageSchedule(scheduleText, { timezone: normalizeTimezone(body.timezone) })
        : null;

      const created = createTask(authUser.uid, {
        title: body.title,
        description: body.description,
        priority: body.priority,
        category: body.category,
        dueDate: body.dueDate ?? parsedNl?.scheduledDate ?? null,
        dueTime: body.dueTime ?? parsedNl?.scheduledTime ?? null,
        timezone: body.timezone ?? parsedNl?.timezone,
        recurrence: body.recurrence ?? parsedNl?.recurrence,
        repeatIntervalDays: body.repeatIntervalDays ?? parsedNl?.repeatIntervalDays,
        sourceEventId: body.sourceEventId,
        sourceSuggestionId: body.sourceSuggestionId,
        contactId: body.contactId,
        contactName: body.contactName,
        dedupKey: body.dedupKey,
      });

      if (!created.duplicate) {
        await persistPlannerTask(authUser.uid, created.task);
        appendUserActivityLog(
          authUser.uid,
          'preferences',
          `Task created: ${created.task.title}`,
          `Priority: ${created.task.priority} · Category: ${created.task.category}`,
          'Web Console',
        );
      }

      res.json({
        ...created,
        stats: computeTaskStatistics(authUser.uid),
        status: buildSystemStatus(authUser),
      });
    } catch (err) {
      sendAiError(res, err);
    }
  });

  app.patch('/api/tasks/:taskId', requireVerifiedAuth, async (req, res) => {
    const authUser = req.authUser!;
    const state = getUserState(authUser.uid);
    if (state.emergencyPause) {
      res.status(423).json({
        error: 'Emergency Pause is active. Resume before updating tasks.',
        code: 'EMERGENCY_PAUSE_ACTIVE',
      });
      return;
    }

    const body = (req.body ?? {}) as Record<string, unknown>;
    try {
      assertNoForgedOwnerField(body, authUser.uid);
      const task = updateTask(authUser.uid, req.params.taskId, body);
      await persistPlannerTask(authUser.uid, task);
      res.json({
        task,
        stats: computeTaskStatistics(authUser.uid),
        status: buildSystemStatus(authUser),
      });
    } catch (err) {
      sendAiError(res, err);
    }
  });

  app.post('/api/tasks/:taskId/complete', requireVerifiedAuth, async (req, res) => {
    const authUser = req.authUser!;
    const state = getUserState(authUser.uid);
    if (state.emergencyPause) {
      res.status(423).json({
        error: 'Emergency Pause is active. Resume before completing tasks.',
        code: 'EMERGENCY_PAUSE_ACTIVE',
      });
      return;
    }

    try {
      const outcome = completeTask(authUser.uid, req.params.taskId);
      await persistPlannerTask(authUser.uid, outcome.completedTask);
      if (outcome.nextOccurrence) await persistPlannerTask(authUser.uid, outcome.nextOccurrence);
      appendUserActivityLog(
        authUser.uid,
        'preferences',
        `Task completed: ${outcome.completedTask.title}`,
        outcome.nextOccurrence
          ? `Recurring task scheduled next occurrence for ${outcome.nextOccurrence.dueDate ?? 'next cycle'}.`
          : 'Task marked complete.',
        'Web Console',
      );
      res.json({
        ...outcome,
        stats: computeTaskStatistics(authUser.uid),
        status: buildSystemStatus(authUser),
      });
    } catch (err) {
      sendAiError(res, err);
    }
  });

  app.delete('/api/tasks/:taskId', requireVerifiedAuth, async (req, res) => {
    const authUser = req.authUser!;
    const state = getUserState(authUser.uid);
    if (state.emergencyPause) {
      res.status(423).json({
        error: 'Emergency Pause is active. Resume before deleting tasks.',
        code: 'EMERGENCY_PAUSE_ACTIVE',
      });
      return;
    }

    const deleted = deleteTask(authUser.uid, req.params.taskId);
    if (!deleted) {
      res.status(404).json({ error: 'Task not found.', code: 'TASK_NOT_FOUND' });
      return;
    }
    try {
      await deletePersistedPlannerTask(authUser.uid, req.params.taskId);
    } catch (err) {
      sendAiError(res, err);
      return;
    }
    res.json({
      deleted: true,
      stats: computeTaskStatistics(authUser.uid),
      status: buildSystemStatus(authUser),
    });
  });

  app.get('/api/reminders', requireVerifiedAuth, (req, res) => {
    const authUser = req.authUser!;
    const filter = typeof req.query.filter === 'string' ? req.query.filter : 'all';
    res.json({
      reminders: listReminders(authUser.uid, { filter }),
    });
  });

  app.post('/api/reminders', requireVerifiedAuth, async (req, res) => {
    const authUser = req.authUser!;
    const state = getUserState(authUser.uid);
    if (state.emergencyPause) {
      res.status(423).json({
        error: 'Emergency Pause is active. Resume before creating reminders.',
        code: 'EMERGENCY_PAUSE_ACTIVE',
      });
      return;
    }

    const body = (req.body ?? {}) as Record<string, unknown>;
    try {
      assertNoForgedOwnerField(body, authUser.uid);
      const scheduleText = safeTrim(body.scheduleText, 300);
      const parsedNl = scheduleText
        ? parseNaturalLanguageSchedule(scheduleText, { timezone: normalizeTimezone(body.timezone) })
        : null;

      const created = createReminder(authUser.uid, {
        title: body.title,
        message: body.message,
        scheduledDate: body.scheduledDate ?? parsedNl?.scheduledDate,
        scheduledTime: body.scheduledTime ?? parsedNl?.scheduledTime,
        timezone: body.timezone ?? parsedNl?.timezone,
        recurrence: body.recurrence ?? parsedNl?.recurrence,
        repeatIntervalDays: body.repeatIntervalDays ?? parsedNl?.repeatIntervalDays,
        dedupKey: body.dedupKey,
        sourceEventId: body.sourceEventId,
        sourceTaskId: body.sourceTaskId,
        contactId: body.contactId,
        contactName: body.contactName,
      });

      if (!created.duplicate) {
        await persistPlannerReminder(authUser.uid, created.reminder);
        appendUserActivityLog(
          authUser.uid,
          'preferences',
          `Smart reminder scheduled: ${created.reminder.title}`,
          `${created.reminder.scheduledDate} ${created.reminder.scheduledTime} (${created.reminder.timezone}) · Repeat: ${created.reminder.recurrence}`,
          'Web Console',
        );
      }

      res.json({
        ...created,
        status: buildSystemStatus(authUser),
      });
    } catch (err) {
      sendAiError(res, err);
    }
  });

  app.post('/api/reminders/reconcile', requireVerifiedAuth, async (req, res) => {
    const authUser = req.authUser!;
    const state = getUserState(authUser.uid);
    if (process.env.VERCEL === '1') {
      try {
        const persistedPause = await getOrInitializeEmergencyPause(authUser.uid);
        state.emergencyPause = persistedPause.emergencyPause;
        state.emergencyPauseUpdatedAt = persistedPause.emergencyPauseUpdatedAt;
      } catch {
        res.status(503).json({ error: 'Security settings are temporarily unavailable.', code: 'SECURITY_SETTINGS_UNAVAILABLE' });
        return;
      }
    }
    const body = (req.body ?? {}) as Record<string, unknown>;
    const permissionGranted =
      typeof body.permissionGranted === 'boolean' ? body.permissionGranted : undefined;

    const outcome = reconcileUserReminders(authUser.uid, {
      emergencyPaused: state.emergencyPause,
      permissionGranted,
    });
    try {
      const changedReminders = [
        ...outcome.triggeredNow,
        ...outcome.missedCatchups,
        ...outcome.spawnedRecurrences,
      ];
      for (const reminder of changedReminders) {
        await persistPlannerReminder(authUser.uid, reminder);
      }
    } catch (err) {
      sendAiError(res, err);
      return;
    }
    res.json({
      ...outcome,
      reminders: listReminders(authUser.uid, { filter: 'all' }),
      status: buildSystemStatus(authUser),
    });
  });

  app.patch('/api/reminders/:reminderId', requireVerifiedAuth, async (req, res) => {
    const authUser = req.authUser!;
    const state = getUserState(authUser.uid);
    if (state.emergencyPause) {
      res.status(423).json({
        error: 'Emergency Pause is active. Resume before updating reminders.',
        code: 'EMERGENCY_PAUSE_ACTIVE',
      });
      return;
    }

    const body = (req.body ?? {}) as Record<string, unknown>;
    try {
      assertNoForgedOwnerField(body, authUser.uid);
      const reminder = updateReminder(authUser.uid, req.params.reminderId, body);
      await persistPlannerReminder(authUser.uid, reminder);
      res.json({ reminder, status: buildSystemStatus(authUser) });
    } catch (err) {
      sendAiError(res, err);
    }
  });

  app.post('/api/reminders/:reminderId/snooze', requireVerifiedAuth, async (req, res) => {
    const authUser = req.authUser!;
    const state = getUserState(authUser.uid);
    if (state.emergencyPause) {
      res.status(423).json({
        error: 'Emergency Pause is active. Resume before snoozing reminders.',
        code: 'EMERGENCY_PAUSE_ACTIVE',
      });
      return;
    }

    const body = (req.body ?? {}) as Record<string, unknown>;
    try {
      const reminder = snoozeReminder(
        authUser.uid,
        req.params.reminderId,
        Number(body.minutes ?? 15),
      );
      await persistPlannerReminder(authUser.uid, reminder);
      res.json({ reminder, status: buildSystemStatus(authUser) });
    } catch (err) {
      sendAiError(res, err);
    }
  });

  app.post('/api/reminders/:reminderId/reschedule', requireVerifiedAuth, async (req, res) => {
    const authUser = req.authUser!;
    const state = getUserState(authUser.uid);
    if (state.emergencyPause) {
      res.status(423).json({
        error: 'Emergency Pause is active. Resume before rescheduling reminders.',
        code: 'EMERGENCY_PAUSE_ACTIVE',
      });
      return;
    }

    const body = (req.body ?? {}) as Record<string, unknown>;
    try {
      const reminder = rescheduleReminder(
        authUser.uid,
        req.params.reminderId,
        body.scheduledDate,
        body.scheduledTime,
        body.timezone,
      );
      await persistPlannerReminder(authUser.uid, reminder);
      res.json({ reminder, status: buildSystemStatus(authUser) });
    } catch (err) {
      sendAiError(res, err);
    }
  });

  app.post('/api/reminders/:reminderId/complete', requireVerifiedAuth, async (req, res) => {
    const authUser = req.authUser!;
    const state = getUserState(authUser.uid);
    if (state.emergencyPause) {
      res.status(423).json({
        error: 'Emergency Pause is active. Resume before completing reminders.',
        code: 'EMERGENCY_PAUSE_ACTIVE',
      });
      return;
    }

    try {
      const outcome = completeReminder(authUser.uid, req.params.reminderId);
      await persistPlannerReminder(authUser.uid, outcome.completedReminder);
      if (outcome.nextOccurrence) await persistPlannerReminder(authUser.uid, outcome.nextOccurrence);
      res.json({ ...outcome, status: buildSystemStatus(authUser) });
    } catch (err) {
      sendAiError(res, err);
    }
  });

  app.post('/api/reminders/:reminderId/delivery-status', requireVerifiedAuth, async (req, res) => {
    const authUser = req.authUser!;
    const body = (req.body ?? {}) as Record<string, unknown>;
    const ds = body.deliveryStatus as ReminderDeliveryStatus;
    if (
      ds !== 'pending' &&
      ds !== 'delivered' &&
      ds !== 'missed_catchup' &&
      ds !== 'snoozed' &&
      ds !== 'completed' &&
      ds !== 'cancelled' &&
      ds !== 'permission_blocked'
    ) {
      res.status(400).json({ error: 'Invalid deliveryStatus.', code: 'INVALID_DELIVERY_STATUS' });
      return;
    }

    try {
      const reminder = updateReminderDeliveryStatus(authUser.uid, req.params.reminderId, ds);
      await persistPlannerReminder(authUser.uid, reminder);
      res.json({ reminder });
    } catch (err) {
      sendAiError(res, err);
    }
  });

  app.delete('/api/reminders/:reminderId', requireVerifiedAuth, async (req, res) => {
    const authUser = req.authUser!;
    const state = getUserState(authUser.uid);
    if (state.emergencyPause) {
      res.status(423).json({
        error: 'Emergency Pause is active. Resume before deleting reminders.',
        code: 'EMERGENCY_PAUSE_ACTIVE',
      });
      return;
    }

    const deleted = deleteReminder(authUser.uid, req.params.reminderId);
    if (!deleted) {
      res.status(404).json({ error: 'Reminder not found.', code: 'REMINDER_NOT_FOUND' });
      return;
    }
    try {
      await deletePersistedPlannerReminder(authUser.uid, req.params.reminderId);
    } catch (err) {
      sendAiError(res, err);
      return;
    }
    res.json({ deleted: true, status: buildSystemStatus(authUser) });
  });

  app.post('/api/automations/reconcile', requireVerifiedAuth, async (req, res) => {
    const authUser = req.authUser!;
    const state = getUserState(authUser.uid);
    if (state.emergencyPause) {
      res.status(423).json({ error: 'Emergency Pause is active. Scheduled automations remain paused.', code: 'EMERGENCY_PAUSE_ACTIVE' });
      return;
    }

    const nowMs = Date.now();
    const dueRules = listAutomationRules(authUser.uid)
      .filter((rule) => isAutomationScheduleDue(rule, nowMs))
      .slice(0, 25);
    const outcomes: Array<{ ruleId: string; status: string; reason?: string }> = [];

    for (const rule of dueRules) {
      if (rule.actionType === 'prepare_whatsapp_reply_draft') {
        outcomes.push({
          ruleId: rule.id,
          status: 'blocked_unsafe_scheduled_action',
          reason: 'Scheduled rules require a source message event before preparing a WhatsApp reply.',
        });
        continue;
      }
      const localDate = getLocalDateAndTime(nowMs, rule.timezone).date;
      const maxAttempts = Math.max(1, Math.min(6, rule.maxRetries + 1));
      let claim;
      try {
        claim = await claimAutomationOccurrence({
          uid: authUser.uid,
          ruleId: rule.id,
          occurrenceKey: localDate,
          workerId: `api-${process.env.VERCEL_REGION || 'server'}`,
          nowMs,
          maxAttempts,
        });
      } catch (err) {
        outcomes.push({ ruleId: rule.id, status: 'claim_failed', reason: err instanceof Error ? err.message : 'Lease claim failed.' });
        continue;
      }

      if (!claim.claimed || !claim.workerToken) {
        outcomes.push({ ruleId: rule.id, status: claim.reason });
        continue;
      }

      let persistedPause;
      try {
        persistedPause = await readPersistedEmergencyPause(authUser.uid);
      } catch {
        await settleAutomationOccurrence({
          uid: authUser.uid,
          leaseId: claim.leaseId,
          workerToken: claim.workerToken,
          settlement: { state: 'retryable', nextAttemptAtMs: nowMs + 60_000, errorMessage: 'Emergency Pause state could not be verified.' },
        });
        res.status(503).json({ error: 'Could not verify Emergency Pause. Scheduled execution failed closed.', code: 'EMERGENCY_PAUSE_UNAVAILABLE' });
        return;
      }
      if (!persistedPause || persistedPause.emergencyPause || getUserState(authUser.uid).emergencyPause) {
        await settleAutomationOccurrence({
          uid: authUser.uid,
          leaseId: claim.leaseId,
          workerToken: claim.workerToken,
          settlement: { state: 'retryable', nextAttemptAtMs: nowMs + 60_000, errorMessage: 'Emergency Pause is active or could not be verified.' },
        });
        outcomes.push({ ruleId: rule.id, status: 'skipped_paused' });
        continue;
      }

      try {
        const execution = executeAutomationRule({
          uid: authUser.uid,
          ruleId: rule.id,
          emergencyPaused: false,
          sourceEntityId: `scheduled:${localDate}`,
          nowMs,
        });

        // Persist entities created by scheduled actions before settling the lease.
        // The stable action dedup key prevents a retry from creating duplicates
        // if a later execution-history write fails.
        if (execution.createdEntityId && rule.actionType === 'create_followup_task') {
          const createdTask = listTasks(authUser.uid, { status: 'all' })
            .find((task) => task.id === execution.createdEntityId);
          if (!createdTask) {
            throw new PlannerError('Scheduled task could not be loaded for persistence.', 503, 'PLANNER_PERSISTENCE_UNAVAILABLE');
          }
          await persistPlannerTask(authUser.uid, createdTask);
        } else if (execution.createdEntityId && rule.actionType === 'create_smart_reminder') {
          const createdReminder = listReminders(authUser.uid, { filter: 'all' })
            .find((reminder) => reminder.id === execution.createdEntityId);
          if (!createdReminder) {
            throw new PlannerError('Scheduled reminder could not be loaded for persistence.', 503, 'PLANNER_PERSISTENCE_UNAVAILABLE');
          }
          await persistPlannerReminder(authUser.uid, createdReminder);
        }

        await persistAutomationExecution(authUser.uid, execution);
        const updatedRule = listAutomationRules(authUser.uid).find((item) => item.id === rule.id);
        if (updatedRule) await persistAutomationRule(authUser.uid, updatedRule);
        const retrying = execution.status === 'retrying';
        await settleAutomationOccurrence({
          uid: authUser.uid,
          leaseId: claim.leaseId,
          workerToken: claim.workerToken,
          settlement: retrying
            ? { state: 'retryable', nextAttemptAtMs: nowMs + Math.min(30 * 24 * 60 * 60_000, 60_000 * 2 ** Math.max(0, claim.attemptNumber - 1)), errorMessage: execution.errorMessage }
            : { state: execution.status === 'failed' ? 'failed' : 'completed', errorMessage: execution.errorMessage },
        });
        outcomes.push({ ruleId: rule.id, status: execution.status });
      } catch (err) {
        const message = err instanceof Error ? err.message : 'Scheduled automation execution failed.';
        const exhausted = claim.attemptNumber >= maxAttempts;
        await settleAutomationOccurrence({
          uid: authUser.uid,
          leaseId: claim.leaseId,
          workerToken: claim.workerToken,
          settlement: exhausted
            ? { state: 'failed', errorMessage: message }
            : { state: 'retryable', nextAttemptAtMs: nowMs + Math.min(30 * 24 * 60 * 60_000, 60_000 * 2 ** Math.max(0, claim.attemptNumber - 1)), errorMessage: message },
        });
        outcomes.push({ ruleId: rule.id, status: exhausted ? 'failed' : 'retrying', reason: message.slice(0, 200) });
      }
    }

    res.json({ checked: dueRules.length, outcomes, serverTime: new Date(nowMs).toISOString() });
  });

  app.get('/api/automations', requireVerifiedAuth, (req, res) => {
    const authUser = req.authUser!;
    res.json({
      rules: listAutomationRules(authUser.uid),
      executions: listAutomationExecutions(authUser.uid, 60),
    });
  });

  app.get('/api/automations/history', requireVerifiedAuth, (req, res) => {
    const authUser = req.authUser!;
    const limit = Number(req.query.limit || 60);
    res.json({
      executions: listAutomationExecutions(authUser.uid, Number.isFinite(limit) ? limit : 60),
    });
  });

  app.post('/api/automations', requireVerifiedAuth, async (req, res) => {
    const authUser = req.authUser!;
    const state = getUserState(authUser.uid);
    if (state.emergencyPause) {
      res.status(423).json({
        error: 'Emergency Pause is active. Resume before creating automation rules.',
        code: 'EMERGENCY_PAUSE_ACTIVE',
      });
      return;
    }

    const body = (req.body ?? {}) as Record<string, unknown>;
    try {
      assertNoForgedOwnerField(body, authUser.uid);
      const rule = createAutomationRule(
        authUser.uid,
        body as Parameters<typeof createAutomationRule>[1],
      );
      await persistAutomationRule(authUser.uid, rule);
      appendUserActivityLog(
        authUser.uid,
        'preferences',
        `Automation rule created: ${rule.name}`,
        `Trigger: ${rule.triggerType} -> Action: ${rule.actionType}`,
        'Web Console',
      );
      res.json({ rule, status: buildSystemStatus(authUser) });
    } catch (err) {
      sendAiError(res, err);
    }
  });

  app.patch('/api/automations/:ruleId', requireVerifiedAuth, async (req, res) => {
    const authUser = req.authUser!;
    const state = getUserState(authUser.uid);
    if (state.emergencyPause) {
      res.status(423).json({
        error: 'Emergency Pause is active. Resume before editing automation rules.',
        code: 'EMERGENCY_PAUSE_ACTIVE',
      });
      return;
    }

    const body = (req.body ?? {}) as Record<string, unknown>;
    try {
      assertNoForgedOwnerField(body, authUser.uid);
      const rule = updateAutomationRule(authUser.uid, req.params.ruleId, body);
      await persistAutomationRule(authUser.uid, rule);
      res.json({ rule, status: buildSystemStatus(authUser) });
    } catch (err) {
      sendAiError(res, err);
    }
  });

  app.post('/api/automations/:ruleId/toggle', requireVerifiedAuth, async (req, res) => {
    const authUser = req.authUser!;
    const state = getUserState(authUser.uid);
    if (state.emergencyPause) {
      res.status(423).json({
        error: 'Emergency Pause is active. Resume before toggling automation rules.',
        code: 'EMERGENCY_PAUSE_ACTIVE',
      });
      return;
    }

    const body = (req.body ?? {}) as Record<string, unknown>;
    if (typeof body.enabled !== 'boolean') {
      res.status(400).json({ error: 'Field "enabled" must be a boolean.', code: 'INVALID_INPUT' });
      return;
    }

    try {
      const rule = toggleAutomationRule(authUser.uid, req.params.ruleId, body.enabled);
      await persistAutomationRule(authUser.uid, rule);
      res.json({ rule, status: buildSystemStatus(authUser) });
    } catch (err) {
      sendAiError(res, err);
    }
  });

  app.post('/api/automations/:ruleId/run', requireVerifiedAuth, async (req, res) => {
    const authUser = req.authUser!;
    const state = getUserState(authUser.uid);
    const body = (req.body ?? {}) as Record<string, unknown>;
    const eventId = typeof body.eventId === 'string' ? body.eventId.trim() : '';
    const sourceEvent = eventId
      ? listCommunicationEvents({ uid: authUser.uid, limit: 100 }).events.find((e) => e.id === eventId)
      : undefined;

    if (state.emergencyPause) {
      const execution = executeAutomationRule({
        uid: authUser.uid,
        ruleId: req.params.ruleId,
        emergencyPaused: true,
        sourceEvent,
      });
      try {
        await persistAutomationExecution(authUser.uid, execution);
      } catch (err) {
        sendAiError(res, err);
        return;
      }
      res.status(423).json({
        error: 'Emergency Pause is active. Automation execution blocked and logged.',
        code: 'EMERGENCY_PAUSE_ACTIVE',
        execution,
      });
      return;
    }

    try {
      const execution = executeAutomationRule({
        uid: authUser.uid,
        ruleId: req.params.ruleId,
        emergencyPaused: false,
        sourceEvent,
        onPrepareReplyDraft: ({ event: evItem, draftText }) =>
          createApprovalDraftFromAutomation({
            uid: authUser.uid,
            event: evItem,
            draftText,
          })?.id ?? null,
      });
      await persistAutomationExecution(authUser.uid, execution);
      const updatedRule = listAutomationRules(authUser.uid).find((rule) => rule.id === req.params.ruleId);
      if (updatedRule) await persistAutomationRule(authUser.uid, updatedRule);
      appendUserActivityLog(
        authUser.uid,
        'ai',
        `Automation rule ran: ${execution.ruleName} (${execution.status})`,
        execution.summary,
        'AI Engine',
      );
      res.json({
        execution,
        rules: listAutomationRules(authUser.uid),
        executions: listAutomationExecutions(authUser.uid, 60),
        status: buildSystemStatus(authUser),
      });
    } catch (err) {
      sendAiError(res, err);
    }
  });

  app.delete('/api/automations/:ruleId', requireVerifiedAuth, async (req, res) => {
    const authUser = req.authUser!;
    const state = getUserState(authUser.uid);
    if (state.emergencyPause) {
      res.status(423).json({
        error: 'Emergency Pause is active. Resume before deleting automation rules.',
        code: 'EMERGENCY_PAUSE_ACTIVE',
      });
      return;
    }

    const deleted = deleteAutomationRule(authUser.uid, req.params.ruleId);
    if (!deleted) {
      res.status(404).json({ error: 'Automation rule not found.', code: 'RULE_NOT_FOUND' });
      return;
    }
    try {
      await deletePersistedAutomationRule(authUser.uid, req.params.ruleId);
    } catch (err) {
      sendAiError(res, err);
      return;
    }
    res.json({ deleted: true, status: buildSystemStatus(authUser) });
  });

  if (options.startScheduler !== false) {
    startBackgroundPlannerScheduler({
      isEmergencyPaused: (uid) => getUserState(uid).emergencyPause,
    });
  }

  if (options.serveFrontend !== false) {
    if (IS_PRODUCTION) {
      const distDir = path.join(__dirname, 'dist');
      app.use(express.static(distDir));
      app.get('*', (_req, res) => {
        res.sendFile(path.join(distDir, 'index.html'));
      });
    } else {
      const { createServer: createViteServer } = await import('vite');
      const vite = await createViteServer({
        server: { middlewareMode: true },
        appType: 'spa',
      });
      app.use(vite.middlewares);
    }
  }

  return app;
}

const isDirectExecution =
  Boolean(process.argv[1]) &&
  fileURLToPath(import.meta.url) === path.resolve(process.argv[1] as string);

// Vercel detects the root server.ts entrypoint and serves this exported Express
// app as one function. Local execution keeps the existing listener + scheduler.
const app = await createApp({
  startScheduler: isDirectExecution,
  serveFrontend: isDirectExecution,
});

export default app;

if (isDirectExecution) {
  app.listen(PORT, '0.0.0.0', () => {
    console.log(`WhatsApp Personal AI server listening on http://0.0.0.0:${PORT}`);
  });
}

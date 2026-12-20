import { useCallback, useEffect, useMemo, useRef, useState } from 'react';
import { onAuthStateChanged, signOut, type User } from 'firebase/auth';
import { AlertTriangle, RefreshCw } from 'lucide-react';
import type { AssistantMessageItem } from './components/AiAssistantView';
import { AuthGate } from './components/AuthGate';
import { DashboardView } from './components/DashboardView';
import { SectionViews } from './components/SectionViews';
import { Sidebar } from './components/Sidebar';
import { TopBar } from './components/TopBar';
import { auth, testFirestoreConnection } from './firebase';
import { useVoiceAssistant } from './hooks/useVoiceAssistant';
import {
  appendActivityLogDoc,
  appendAutomationExecutionDoc,
  appendConversationEventDoc,
  clearAllCustomThemesDoc,
  clearAllUserActivityLogsDoc,
  clearContactMemoriesDoc,
  clearUserConversationEvents,
  clearUserNotificationEventsDoc,
  createContactDoc,
  createContactMemoryDoc,
  deleteActivityLogDoc,
  deleteActivityLogsBatchDoc,
  deleteAutomationRuleDoc,
  deleteContactMemoryDoc,
  deleteContactWithMemoriesDoc,
  deleteCustomThemeDoc,
  deleteReminderDoc,
  deleteTaskDoc,
  extractMetaForPersistedTurn,
  loadAllUserContactMemories,
  loadPersistedWorkspaceState,
  loadRecentActivityLogs,
  loadRecentConversationEvents,
  loadUserAutomationExecutions,
  loadUserAutomationRules,
  loadUserCommunicationEvents,
  loadUserCommunicationSuggestions,
  loadUserCommunicationSummaries,
  loadUserContactMappings,
  loadUserContacts,
  loadUserCustomThemes,
  loadUserDevices,
  loadUserNotificationEvents,
  loadUserReminders,
  loadUserSmartReplyDrafts,
  loadUserTasks,
  markMemoriesUsedDoc,
  persistMessageDraftAction,
  registerCurrentWebDevice,
  resolveContactMemoryDoc,
  revokeDeviceDoc,
  saveAutomationRuleDoc,
  saveCommunicationEventDoc,
  saveCommunicationSuggestionDoc,
  saveCommunicationSummaryDoc,
  saveContactMappingDoc,
  saveCustomThemeDoc,
  saveReminderDoc,
  saveSmartReplyDraftDoc,
  saveTaskDoc,
  saveUserSettingsDoc,
  saveVoiceSettingsDoc,
  syncUserProfileDoc,
  toggleContactMemoryDoc,
  setContactApprovalDoc,
  updateContactMemoryDoc,
} from './services/firestoreService';
import { safeOptionalTrim, safeTrim } from './utils/safeString';
import {
  MAX_CUSTOM_THEMES,
  applyDesktopThemeToDocument,
  loadLocalThemeWorkspaceState,
  resolveDeviceTheme,
  sanitizeCustomThemePreset,
  sanitizeDeviceThemePreference,
  saveLocalThemeWorkspaceState,
  type ParsedThemeImportBundle,
} from './utils/themeCustomization';
import {
  LUXURY_THEMES,
  createDefaultDeviceThemePreference,
  normalizeThemeId,
  type ActivityLogEntry,
  type AiChatResponse,
  type AiChatTurnInput,
  type AiProviderCatalogEntry,
  type AiProviderId,
  type AiProviderPreferences,
  type AiProviderUsageSummary,
  type AuthSessionUser,
  type AutomationExecutionRecord,
  type AutomationRuleRecord,
  type CommunicationDashboardMetrics,
  type CommunicationEventRecord,
  type CommunicationResponseStatus,
  type CommunicationSuggestionRecord,
  type CommunicationSummaryRecord,
  type CommunicationSummaryScope,
  type ContactMappingRecord,
  type ContactMemoryRecord,
  type ContactRecord,
  type ContactType,
  type CustomThemePreset,
  type DevicePairingCodeResponse,
  type DeviceSummary,
  type DeviceThemePreference,
  type LuxuryThemeId,
  type MemoryCategory,
  type MemoryExtractionResponse,
  type MemoryImportance,
  type MemoryStatus,
  type NavSectionId,
  type PendingSensitiveAction,
  type PlannerDashboardSummary,
  type ReminderRecurrence,
  type ReminderRecord,
  type SmartReplyDraftRecord,
  type SmartReplyLanguage,
  type SmartReplyTone,
  type SystemStatusResponse,
  type TaskCategory,
  type TaskPriority,
  type TaskRecord,
  type TaskRecurrence,
  type TaskStatisticsSummary,
  type TaskStatus,
  type ThemeDeviceScope,
  type VoicePreferenceState,
  type WhatsAppNotificationEvent,
} from './types/system';

const DEFAULT_VOICE_PREFERENCES: VoicePreferenceState = {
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
};

const DEFAULT_COMM_METRICS: CommunicationDashboardMetrics = {
  totalProcessedEvents: 0,
  needsResponseCount: 0,
  criticalCount: 0,
  highPriorityCount: 0,
  draftPreparedCount: 0,
  waitingApprovalCount: 0,
  respondedCount: 0,
  missedCallsCount: 0,
  unknownSendersCount: 0,
  pendingSuggestionsCount: 0,
  lastEventAt: null,
  coverageNote:
    'Metrics reflect captured WhatsApp notifications only. Full WhatsApp chat history is unavailable.',
};

function computeLocalCommMetrics(
  events: CommunicationEventRecord[],
  suggestions: CommunicationSuggestionRecord[],
): CommunicationDashboardMetrics {
  const sorted = [...events].sort(
    (a, b) => new Date(b.receivedAt).getTime() - new Date(a.receivedAt).getTime(),
  );
  return {
    totalProcessedEvents: events.length,
    needsResponseCount: events.filter((e) => e.responseStatus === 'needs_response').length,
    criticalCount: events.filter((e) => e.priority === 'critical').length,
    highPriorityCount: events.filter((e) => e.priority === 'high').length,
    draftPreparedCount: events.filter((e) => e.responseStatus === 'draft_prepared').length,
    waitingApprovalCount: events.filter((e) => e.responseStatus === 'waiting_approval').length,
    respondedCount: events.filter((e) => e.responseStatus === 'responded').length,
    missedCallsCount: events.filter((e) => e.eventType === 'missed_call').length,
    unknownSendersCount: events.filter((e) => !e.mappingConfirmed).length,
    pendingSuggestionsCount: suggestions.filter((s) => s.status === 'pending').length,
    lastEventAt: sorted[0]?.receivedAt ?? null,
    coverageNote:
      events.length > 0
        ? `Metrics reflect ${events.length} captured WhatsApp notification event(s) only. Full WhatsApp chat history is unavailable.`
        : 'No WhatsApp notification events analyzed yet. Metrics reflect captured notifications only.',
  };
}

function getInitialTheme(): LuxuryThemeId {
  if (typeof window === 'undefined') return 'luxury_obsidian';
  const stored = window.localStorage.getItem('wpa-theme');
  if (stored) return normalizeThemeId(stored);
  return 'luxury_obsidian';
}

function getInitialReducedMotion(): boolean {
  if (typeof window === 'undefined') return false;
  if (window.localStorage.getItem('wpa-reduced-motion') === 'true') return true;
  return window.matchMedia('(prefers-reduced-motion: reduce)').matches;
}

function getBrowserNotificationPermission(): NotificationPermission | 'unsupported' {
  if (typeof window === 'undefined' || !('Notification' in window)) {
    return 'unsupported';
  }
  return Notification.permission;
}

function detectClientTimezone(): string {
  try {
    return Intl.DateTimeFormat().resolvedOptions().timeZone || 'UTC';
  } catch {
    return 'UTC';
  }
}

function getLocalTodayIso(): string {
  try {
    return new Intl.DateTimeFormat('en-CA', {
      year: 'numeric',
      month: '2-digit',
      day: '2-digit',
    }).format(new Date());
  } catch {
    return new Date().toISOString().slice(0, 10);
  }
}

function playSoftNotificationBell(): void {
  if (typeof window === 'undefined') return;
  try {
    const AudioCtx =
      window.AudioContext ||
      (window as unknown as { webkitAudioContext?: typeof AudioContext }).webkitAudioContext;
    if (!AudioCtx) return;
    const ctx = new AudioCtx();
    const now = ctx.currentTime;
    const notes = [880, 1174.66];
    notes.forEach((freq, idx) => {
      const osc = ctx.createOscillator();
      const gain = ctx.createGain();
      osc.type = 'sine';
      osc.frequency.setValueAtTime(freq, now + idx * 0.14);
      gain.gain.setValueAtTime(0.0001, now + idx * 0.14);
      gain.gain.exponentialRampToValueAtTime(0.08, now + idx * 0.14 + 0.03);
      gain.gain.exponentialRampToValueAtTime(0.0001, now + idx * 0.14 + 0.42);
      osc.connect(gain);
      gain.connect(ctx.destination);
      osc.start(now + idx * 0.14);
      osc.stop(now + idx * 0.14 + 0.45);
    });
    window.setTimeout(() => {
      void ctx.close().catch(() => {});
    }, 1000);
  } catch {
    // Browser autoplay policies may block Web Audio until user gesture
  }
}

function isLocalTaskOverdue(task: TaskRecord, todayIso: string): boolean {
  if (task.status === 'completed' || task.status === 'cancelled' || !task.dueDate) return false;
  if (task.dueDate < todayIso) return true;
  if (task.dueDate > todayIso || !task.dueTime) return false;
  const nowHm = new Date().toTimeString().slice(0, 5);
  return task.dueTime < nowHm;
}

function computeLocalTaskStats(tasks: TaskRecord[]): TaskStatisticsSummary {
  const todayIso = getLocalTodayIso();
  const sevenDaysAgoMs = Date.now() - 7 * 24 * 60 * 60 * 1000;
  const active = tasks.filter((t) => t.status !== 'cancelled');
  const pendingCount = active.filter((t) => t.status === 'pending').length;
  const inProgressCount = active.filter((t) => t.status === 'in_progress').length;
  const completedCount = active.filter((t) => t.status === 'completed').length;
  const cancelledCount = tasks.filter((t) => t.status === 'cancelled').length;
  const overdueCount = active.filter((t) => isLocalTaskOverdue(t, todayIso)).length;
  const dueTodayCount = active.filter(
    (t) => t.status !== 'completed' && t.dueDate === todayIso,
  ).length;
  const totalCount = active.length;
  const completionRatePercent =
    totalCount > 0 ? Math.round((completedCount / totalCount) * 100) : 0;
  const completedLast7Days = active.filter(
    (t) =>
      t.status === 'completed' &&
      t.completedAt &&
      new Date(t.completedAt).getTime() >= sevenDaysAgoMs,
  ).length;

  const byCategory: Record<TaskCategory, number> = {
    work: 0,
    personal: 0,
    whatsapp_followup: 0,
    finance: 0,
    health: 0,
    study: 0,
    general: 0,
  };
  const byPriority: Record<TaskPriority, number> = {
    critical: 0,
    high: 0,
    normal: 0,
    low: 0,
  };
  for (const t of active) {
    byCategory[t.category] = (byCategory[t.category] ?? 0) + 1;
    byPriority[t.priority] = (byPriority[t.priority] ?? 0) + 1;
  }

  return {
    totalCount,
    pendingCount,
    inProgressCount,
    completedCount,
    cancelledCount,
    overdueCount,
    dueTodayCount,
    completionRatePercent,
    completedLast7Days,
    byCategory,
    byPriority,
  };
}

function computeLocalPlannerDashboard(
  tasks: TaskRecord[],
  reminders: ReminderRecord[],
  rules: AutomationRuleRecord[],
  executions: AutomationExecutionRecord[],
  aiInsights: string[],
  emergencyPause: boolean,
): PlannerDashboardSummary {
  const todayIso = getLocalTodayIso();
  const stats = computeLocalTaskStats(tasks);
  const overdueTasks = tasks.filter((t) => isLocalTaskOverdue(t, todayIso)).slice(0, 10);
  const todaysTasks = tasks
    .filter((t) => t.status !== 'completed' && t.status !== 'cancelled' && t.dueDate === todayIso)
    .slice(0, 10);
  const completedTasks = tasks.filter((t) => t.status === 'completed').slice(0, 10);
  const dueOrMissedReminders = reminders
    .filter((r) => r.status === 'triggered' || r.deliveryStatus === 'missed_catchup')
    .slice(0, 10);
  const upcomingReminders = reminders
    .filter((r) => r.status === 'upcoming' || r.status === 'snoozed')
    .slice(0, 10);
  const activeAutomations = rules.filter((r) => r.enabled);
  const recentExecutions = executions.slice(0, 10);

  return {
    stats,
    todaysTasks,
    overdueTasks,
    completedTasks,
    upcomingReminders,
    dueOrMissedReminders,
    activeAutomations,
    recentExecutions,
    aiInsights,
    emergencyPause,
  };
}

function mergeActivityLogs(
  serverLogs: ActivityLogEntry[],
  firestoreLogs: ActivityLogEntry[],
  deletedIds?: ReadonlySet<string>,
  clearedBeforeIso?: string | null,
): ActivityLogEntry[] {
  const clearedMs = clearedBeforeIso ? new Date(clearedBeforeIso).getTime() : null;
  const isExcluded = (entry: ActivityLogEntry): boolean => {
    if (deletedIds?.has(entry.id)) return true;
    if (clearedMs !== null && Number.isFinite(clearedMs)) {
      const tsMs = new Date(entry.timestamp).getTime();
      if (Number.isFinite(tsMs) && tsMs <= clearedMs) return true;
    }
    return false;
  };

  const byId = new Map<string, ActivityLogEntry>();
  for (const item of serverLogs) {
    if (!isExcluded(item)) byId.set(item.id, item);
  }
  for (const item of firestoreLogs) {
    if (!isExcluded(item) && !byId.has(item.id)) {
      byId.set(item.id, item);
    }
  }
  return Array.from(byId.values())
    .sort((a, b) => new Date(b.timestamp).getTime() - new Date(a.timestamp).getTime())
    .slice(0, 100);
}

export default function App() {
  const [authReady, setAuthReady] = useState(false);
  const [firebaseUser, setFirebaseUser] = useState<User | null>(null);
  const [authRefreshTick, setAuthRefreshTick] = useState(0);
  const [firestoreReachable, setFirestoreReachable] = useState(true);

  const [activeSection, setActiveSection] = useState<NavSectionId>('dashboard');
  const [mobileMenuOpen, setMobileMenuOpen] = useState(false);
  const [desktopThemePref, setDesktopThemePref] = useState<DeviceThemePreference>(
    () => loadLocalThemeWorkspaceState().desktop,
  );
  const [mobileThemePref, setMobileThemePref] = useState<DeviceThemePreference>(
    () => loadLocalThemeWorkspaceState().mobile,
  );
  const [customThemes, setCustomThemes] = useState<CustomThemePreset[]>(
    () => loadLocalThemeWorkspaceState().customThemes,
  );
  const [desktopPreviewPref, setDesktopPreviewPref] = useState<DeviceThemePreference | null>(null);
  const [reducedMotion, setReducedMotion] = useState<boolean>(getInitialReducedMotion);
  const [status, setStatus] = useState<SystemStatusResponse | null>(null);
  const [devices, setDevices] = useState<DeviceSummary[]>([]);
  const [notifications, setNotifications] = useState<WhatsAppNotificationEvent[]>([]);
  const [commEvents, setCommEvents] = useState<CommunicationEventRecord[]>([]);
  const [commDrafts, setCommDrafts] = useState<SmartReplyDraftRecord[]>([]);
  const [commSuggestions, setCommSuggestions] = useState<CommunicationSuggestionRecord[]>([]);
  const [contactMappings, setContactMappings] = useState<ContactMappingRecord[]>([]);
  const [commSummaries, setCommSummaries] = useState<CommunicationSummaryRecord[]>([]);
  const [tasks, setTasks] = useState<TaskRecord[]>([]);
  const [reminders, setReminders] = useState<ReminderRecord[]>([]);
  const [automationRules, setAutomationRules] = useState<AutomationRuleRecord[]>([]);
  const [automationExecutions, setAutomationExecutions] = useState<AutomationExecutionRecord[]>([]);
  const [plannerAiInsights, setPlannerAiInsights] = useState<string[]>([]);
  const [notificationPermission, setNotificationPermission] = useState<
    NotificationPermission | 'unsupported'
  >(getBrowserNotificationPermission);
  const [pairingCode, setPairingCode] = useState<DevicePairingCodeResponse | null>(null);
  const [generatingPairingCode, setGeneratingPairingCode] = useState(false);
  const [revokingDeviceId, setRevokingDeviceId] = useState<string | null>(null);
  const [clearingNotifications, setClearingNotifications] = useState(false);
  const [companionActionError, setCompanionActionError] = useState<string | null>(null);
  const [webDeviceRevoked, setWebDeviceRevoked] = useState(false);
  const [contacts, setContacts] = useState<ContactRecord[]>([]);
  const [memories, setMemories] = useState<ContactMemoryRecord[]>([]);
  const [autoExtractNonSensitiveMemories, setAutoExtractNonSensitiveMemories] = useState(false);
  const [persistedLogs, setPersistedLogs] = useState<ActivityLogEntry[]>([]);
  const [loading, setLoading] = useState(true);
  const [refreshing, setRefreshing] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const [pauseUpdating, setPauseUpdating] = useState(false);

  // Active-session AI & Voice Assistant state
  const [chatMessages, setChatMessages] = useState<AssistantMessageItem[]>([]);
  const [chatSending, setChatSending] = useState(false);
  const [streamingReply, setStreamingReply] = useState<string | null>(null);
  const [processingStage, setProcessingStage] = useState<string | null>(null);
  const [chatError, setChatError] = useState<string | null>(null);
  const [lastFailedPrompt, setLastFailedPrompt] = useState<string | null>(null);

  const streamAbortRef = useRef<AbortController | null>(null);
  const migratedRef = useRef(false);
  const deletedActivityIdsRef = useRef<Set<string>>(new Set());
  const activityClearedBeforeRef = useRef<string | null>(null);
  const notifiedReminderKeysRef = useRef<Set<string>>(new Set());
  const mobileThemeRef = useRef<DeviceThemePreference>(mobileThemePref);
  mobileThemeRef.current = mobileThemePref;

  const effectiveDesktopPref = desktopPreviewPref ?? desktopThemePref;
  const resolvedEffectiveDesktop = useMemo(
    () => resolveDeviceTheme(effectiveDesktopPref, customThemes),
    [effectiveDesktopPref, customThemes],
  );
  const resolvedSavedDesktop = useMemo(
    () => resolveDeviceTheme(desktopThemePref, customThemes),
    [desktopThemePref, customThemes],
  );

  // Apply ONLY Desktop (Web Console) theme and custom overrides to the document; Mobile theme never mutates Web Console CSS
  useEffect(() => {
    applyDesktopThemeToDocument(resolvedEffectiveDesktop);
  }, [resolvedEffectiveDesktop]);

  useEffect(() => {
    saveLocalThemeWorkspaceState({
      desktop: desktopThemePref,
      mobile: mobileThemePref,
      customThemes,
    });
  }, [desktopThemePref, mobileThemePref, customThemes]);

  useEffect(() => {
    document.documentElement.setAttribute(
      'data-reduced-motion',
      reducedMotion ? 'true' : 'false',
    );
    window.localStorage.setItem('wpa-reduced-motion', String(reducedMotion));
  }, [reducedMotion]);

  useEffect(() => {
    void testFirestoreConnection().then((ok) => setFirestoreReachable(ok));
    const unsubscribe = onAuthStateChanged(auth, (user) => {
      setFirebaseUser(user);
      setAuthReady(true);
      if (!user) {
        setStatus(null);
        setDesktopPreviewPref(null);
        setDevices([]);
        setNotifications([]);
        setCommEvents([]);
        setCommDrafts([]);
        setCommSuggestions([]);
        setContactMappings([]);
        setCommSummaries([]);
        setTasks([]);
        setReminders([]);
        setAutomationRules([]);
        setAutomationExecutions([]);
        setPlannerAiInsights([]);
        setPairingCode(null);
        setCompanionActionError(null);
        setWebDeviceRevoked(false);
        setContacts([]);
        setMemories([]);
        setAutoExtractNonSensitiveMemories(false);
        setPersistedLogs([]);
        setChatMessages([]);
        setLoading(false);
        migratedRef.current = false;
        deletedActivityIdsRef.current.clear();
        activityClearedBeforeRef.current = null;
        notifiedReminderKeysRef.current.clear();
      }
    });
    return () => unsubscribe();
  }, []);

  const getAuthToken = useCallback(async (): Promise<string | null> => {
    if (!auth.currentUser) return null;
    return auth.currentUser.getIdToken();
  }, []);

  const authedFetch = useCallback(
    async (input: RequestInfo | URL, init?: RequestInit): Promise<Response> => {
      const token = await getAuthToken();
      const headers = new Headers(init?.headers);
      if (token) {
        headers.set('Authorization', `Bearer ${token}`);
      }
      return fetch(input, { ...init, headers });
    },
    [getAuthToken],
  );

  const applyServerStatus = useCallback(
    (incoming: SystemStatusResponse, overrideFirestoreLogs?: ActivityLogEntry[]) => {
      const logsSource = overrideFirestoreLogs ?? persistedLogs;
      setStatus({
        ...incoming,
        database: {
          ...incoming.database,
          firestoreConnected: incoming.database.firestoreConnected && firestoreReachable,
        },
        activityLogs: mergeActivityLogs(
          incoming.activityLogs,
          logsSource,
          deletedActivityIdsRef.current,
          activityClearedBeforeRef.current,
        ),
      });
    },
    [firestoreReachable, persistedLogs],
  );

  const fetchStatus = useCallback(
    async (isManualRefresh = false) => {
      if (!auth.currentUser) return;
      if (isManualRefresh) {
        setRefreshing(true);
      }
      try {
        const response = await authedFetch('/api/system/status');
        if (!response.ok) {
          throw new Error(`Server returned ${response.status}`);
        }
        const data = (await response.json()) as SystemStatusResponse;
        const incomingMobile = data.themePreferences?.mobile;
        if (incomingMobile?.updatedAt) {
          const incomingMs = new Date(incomingMobile.updatedAt).getTime();
          const currentMs = mobileThemeRef.current.updatedAt
            ? new Date(mobileThemeRef.current.updatedAt).getTime()
            : 0;
          if (Number.isFinite(incomingMs) && incomingMs > currentMs) {
            setMobileThemePref(incomingMobile);
          }
        }
        applyServerStatus(data);
        setError(null);
      } catch (err) {
        setError(
          err instanceof Error
            ? err.message
            : 'Unable to reach WhatsApp Personal AI backend.',
        );
      } finally {
        setLoading(false);
        setRefreshing(false);
      }
    },
    [applyServerStatus, authedFetch],
  );

  // Hydrate user profile, Firestore settings/history, and sync backend guard state on verified sign-in
  useEffect(() => {
    const user = firebaseUser;
    if (!authReady || !user || !user.emailVerified) {
      return;
    }

    let cancelled = false;

    const hydrateWorkspace = async () => {
      setLoading(true);
      setError(null);
      try {
        await syncUserProfileDoc(user);

        const [
          persisted,
          loadedCustomThemes,
          loadedDevices,
          persistedTurns,
          loadedLogs,
          loadedContacts,
          loadedMemories,
          loadedNotifications,
          loadedCommEvents,
          loadedCommDrafts,
          loadedCommSuggestions,
          loadedContactMappings,
          loadedCommSummaries,
          loadedTasks,
          loadedReminders,
          loadedAutomationRules,
          loadedAutomationExecutions,
        ] = await Promise.all([
          loadPersistedWorkspaceState(user.uid),
          loadUserCustomThemes(user.uid),
          loadUserDevices(user.uid),
          loadRecentConversationEvents(user.uid),
          loadRecentActivityLogs(user.uid),
          loadUserContacts(user.uid),
          loadAllUserContactMemories(user.uid),
          loadUserNotificationEvents(user.uid),
          loadUserCommunicationEvents(user.uid),
          loadUserSmartReplyDrafts(user.uid),
          loadUserCommunicationSuggestions(user.uid),
          loadUserContactMappings(user.uid),
          loadUserCommunicationSummaries(user.uid),
          loadUserTasks(user.uid),
          loadUserReminders(user.uid),
          loadUserAutomationRules(user.uid),
          loadUserAutomationExecutions(user.uid),
        ]);

        if (cancelled) return;

        let effectiveLegacyTheme = persisted.theme ?? getInitialTheme();
        let effectiveDesktopPref = persisted.desktopTheme
          ? sanitizeDeviceThemePreference(persisted.desktopTheme, loadedCustomThemes, effectiveLegacyTheme)
          : createDefaultDeviceThemePreference(effectiveLegacyTheme);
        let effectiveMobilePref = persisted.mobileTheme
          ? sanitizeDeviceThemePreference(persisted.mobileTheme, loadedCustomThemes, effectiveLegacyTheme)
          : createDefaultDeviceThemePreference(effectiveLegacyTheme);
        let effectiveReducedMotion = persisted.reducedMotion;
        let effectivePause = persisted.emergencyPause;
        let effectivePauseAt = persisted.emergencyPauseUpdatedAt;
        let effectiveVoice = persisted.voicePreferences ?? DEFAULT_VOICE_PREFERENCES;

        // One-time Phase 3 -> Phase 4 migration OR legacy single-theme -> split Desktop/Mobile migration
        if (!persisted.migratedFromPhase3) {
          effectiveLegacyTheme = getInitialTheme();
          effectiveDesktopPref = desktopThemePref.selectedThemeId
            ? sanitizeDeviceThemePreference(desktopThemePref, loadedCustomThemes, effectiveLegacyTheme)
            : createDefaultDeviceThemePreference(effectiveLegacyTheme);
          effectiveMobilePref = mobileThemePref.selectedThemeId
            ? sanitizeDeviceThemePreference(mobileThemePref, loadedCustomThemes, effectiveLegacyTheme)
            : createDefaultDeviceThemePreference(effectiveLegacyTheme);
          effectiveReducedMotion = getInitialReducedMotion();
          await Promise.all([
            saveUserSettingsDoc({
              uid: user.uid,
              theme: resolveDeviceTheme(effectiveDesktopPref, loadedCustomThemes).baseThemeId,
              desktopTheme: effectiveDesktopPref,
              mobileTheme: effectiveMobilePref,
              migratedFromLegacyTheme: true,
              reducedMotion: effectiveReducedMotion,
              emergencyPause: false,
              emergencyPauseUpdatedAt: null,
              migratedFromPhase3: true,
              autoExtractNonSensitiveMemories: false,
            }),
            saveVoiceSettingsDoc(user.uid, {
              preferredLanguage: DEFAULT_VOICE_PREFERENCES.preferredLanguage,
              responseLanguage: DEFAULT_VOICE_PREFERENCES.responseLanguage,
              voiceResponsesEnabled: DEFAULT_VOICE_PREFERENCES.voiceResponsesEnabled,
              speechRate: DEFAULT_VOICE_PREFERENCES.speechRate,
              speechPitch: DEFAULT_VOICE_PREFERENCES.speechPitch,
              selectedVoiceURI: DEFAULT_VOICE_PREFERENCES.selectedVoiceURI,
              voiceEngine: DEFAULT_VOICE_PREFERENCES.voiceEngine,
              urduVoiceId: DEFAULT_VOICE_PREFERENCES.urduVoiceId,
              englishAccent: DEFAULT_VOICE_PREFERENCES.englishAccent,
              voiceGender: DEFAULT_VOICE_PREFERENCES.voiceGender,
              interruptOnSpeech: DEFAULT_VOICE_PREFERENCES.interruptOnSpeech,
            }),
          ]);
          effectivePause = false;
          effectivePauseAt = null;
          effectiveVoice = DEFAULT_VOICE_PREFERENCES;
        } else if (!persisted.migratedFromLegacyTheme) {
          await saveUserSettingsDoc({
            uid: user.uid,
            theme: resolveDeviceTheme(effectiveDesktopPref, loadedCustomThemes).baseThemeId,
            desktopTheme: effectiveDesktopPref,
            mobileTheme: effectiveMobilePref,
            migratedFromLegacyTheme: true,
            reducedMotion: effectiveReducedMotion,
            emergencyPause: effectivePause,
            emergencyPauseUpdatedAt: effectivePauseAt,
            migratedFromPhase3: true,
            autoExtractNonSensitiveMemories: persisted.autoExtractNonSensitiveMemories,
          });
        }

        migratedRef.current = true;
        if (!cancelled) {
          setCustomThemes(loadedCustomThemes);
          setDesktopThemePref(effectiveDesktopPref);
          setMobileThemePref(effectiveMobilePref);
          setReducedMotion(effectiveReducedMotion);
          setAutoExtractNonSensitiveMemories(persisted.autoExtractNonSensitiveMemories);
        }

        const webStatus = await registerCurrentWebDevice(user.uid);
        const refreshedDevices = await loadUserDevices(user.uid);
        if (cancelled) return;

        const resolvedDevices = refreshedDevices.length > 0 ? refreshedDevices : loadedDevices;
        setWebDeviceRevoked(webStatus === 'revoked');
        setDevices(resolvedDevices);
        setContacts(loadedContacts);
        setMemories(loadedMemories);
        setPersistedLogs(loadedLogs);
        setNotifications(loadedNotifications);
        setCommEvents(loadedCommEvents);
        setCommDrafts(loadedCommDrafts);
        setCommSuggestions(loadedCommSuggestions);
        setContactMappings(loadedContactMappings);
        setCommSummaries(loadedCommSummaries);
        setTasks(loadedTasks);
        setReminders(loadedReminders);
        setAutomationRules(loadedAutomationRules);
        setAutomationExecutions(loadedAutomationExecutions);
        setNotificationPermission(getBrowserNotificationPermission());

        setChatMessages(
          persistedTurns.map((t) => ({
            id: t.id,
            role: t.role,
            text: t.text,
            timestamp: t.timestamp,
            meta:
              t.role === 'assistant'
                ? {
                    detectedLanguage: t.detectedLanguage,
                    intentAnalysis: {
                      intent: t.intent as AiChatResponse['intentAnalysis']['intent'],
                      confidence: 1,
                      detected_language: t.detectedLanguage,
                      entities: {
                        contactName: null,
                        messageText: null,
                        title: null,
                        date: null,
                        time: null,
                        targetSection: null,
                        query: null,
                      },
                      requires_clarification: false,
                      clarification_question: null,
                    },
                    functionExecutions: [],
                    pendingAction: null,
                    navigateTo: null,
                    model: t.model,
                    routingPath: t.routingPath as AiChatResponse['routingPath'],
                    latencyMs: t.latencyMs,
                    quota: {
                      requestsUsedToday: 0,
                      dailyRequestLimit: 250,
                    },
                  }
                : undefined,
          })),
        );

        const approvedMemoriesCount = loadedMemories.filter((m) => m.status === 'approved').length;
        const [
          syncResp,
          serverNotificationsResp,
          serverIntelResp,
          serverPlannerResp,
          serverTasksResp,
          serverRemindersResp,
          serverAutomationsResp,
        ] = await Promise.all([
          authedFetch('/api/preferences/sync', {
            method: 'POST',
            headers: { 'Content-Type': 'application/json' },
            body: JSON.stringify({
              emergencyPause: effectivePause,
              emergencyPauseUpdatedAt: effectivePauseAt,
              voicePreferences: effectiveVoice,
              aiPreferences: persisted.aiPreferences,
              themePreferences: {
                desktop: effectiveDesktopPref,
                mobile: effectiveMobilePref,
                customThemes: loadedCustomThemes,
                migratedFromLegacyTheme: true,
              },
              legacyTheme: effectiveLegacyTheme,
              contactsCount: loadedContacts.length,
              memoryEntriesCount: approvedMemoriesCount,
              devices: resolvedDevices,
              communicationScope: {
                events: loadedCommEvents,
                drafts: loadedCommDrafts,
                suggestions: loadedCommSuggestions,
                mappings: loadedContactMappings,
              },
              plannerScope: {
                tasks: loadedTasks,
                reminders: loadedReminders,
                automationRules: loadedAutomationRules,
                automationExecutions: loadedAutomationExecutions,
              },
            }),
          }),
          authedFetch('/api/notifications?limit=60').catch(() => null),
          authedFetch('/api/intelligence/events?limit=100').catch(() => null),
          authedFetch('/api/planner/dashboard').catch(() => null),
          authedFetch('/api/tasks').catch(() => null),
          authedFetch('/api/reminders').catch(() => null),
          authedFetch('/api/automations').catch(() => null),
        ]);
        if (!syncResp.ok) {
          throw new Error(`Workspace sync returned ${syncResp.status}`);
        }
        const syncedStatus = (await syncResp.json()) as SystemStatusResponse;
        let mergedNotifications = loadedNotifications;
        if (serverNotificationsResp && serverNotificationsResp.ok) {
          const notifJson = (await serverNotificationsResp.json().catch(() => ({}))) as {
            notifications?: WhatsAppNotificationEvent[];
          };
          if (Array.isArray(notifJson.notifications)) {
            const byKey = new Map<string, WhatsAppNotificationEvent>();
            for (const n of notifJson.notifications) {
              byKey.set(n.dedupKey || n.id, n);
            }
            for (const n of loadedNotifications) {
              const key = n.dedupKey || n.id;
              if (!byKey.has(key)) {
                byKey.set(key, n);
              }
            }
            mergedNotifications = Array.from(byKey.values()).sort(
              (a, b) => new Date(b.receivedAt).getTime() - new Date(a.receivedAt).getTime(),
            );
          }
        }
        if (serverIntelResp && serverIntelResp.ok) {
          const intelJson = (await serverIntelResp.json().catch(() => ({}))) as {
            events?: CommunicationEventRecord[];
            drafts?: SmartReplyDraftRecord[];
            suggestions?: CommunicationSuggestionRecord[];
            mappings?: ContactMappingRecord[];
          };
          if (Array.isArray(intelJson.events) && intelJson.events.length >= loadedCommEvents.length) {
            setCommEvents(intelJson.events);
          }
          if (Array.isArray(intelJson.drafts) && intelJson.drafts.length >= loadedCommDrafts.length) {
            setCommDrafts(intelJson.drafts);
          }
          if (
            Array.isArray(intelJson.suggestions) &&
            intelJson.suggestions.length >= loadedCommSuggestions.length
          ) {
            setCommSuggestions(intelJson.suggestions);
          }
          if (
            Array.isArray(intelJson.mappings) &&
            intelJson.mappings.length >= loadedContactMappings.length
          ) {
            setContactMappings(intelJson.mappings);
          }
        }
        if (serverPlannerResp && serverPlannerResp.ok) {
          const plannerJson = (await serverPlannerResp.json().catch(() => ({}))) as {
            dashboard?: PlannerDashboardSummary;
          };
          if (Array.isArray(plannerJson.dashboard?.aiInsights)) {
            setPlannerAiInsights(plannerJson.dashboard.aiInsights);
          }
        }
        if (serverTasksResp && serverTasksResp.ok) {
          const tasksJson = (await serverTasksResp.json().catch(() => ({}))) as {
            tasks?: TaskRecord[];
          };
          if (Array.isArray(tasksJson.tasks) && tasksJson.tasks.length >= loadedTasks.length) {
            setTasks(tasksJson.tasks);
          }
        }
        if (serverRemindersResp && serverRemindersResp.ok) {
          const remJson = (await serverRemindersResp.json().catch(() => ({}))) as {
            reminders?: ReminderRecord[];
          };
          if (Array.isArray(remJson.reminders) && remJson.reminders.length >= loadedReminders.length) {
            setReminders(remJson.reminders);
            void Promise.all(
              remJson.reminders
                .filter((r) => r.status === 'triggered' || r.deliveryStatus === 'missed_catchup')
                .map((r) => saveReminderDoc(user.uid, r).catch(() => {})),
            );
          }
        }
        if (serverAutomationsResp && serverAutomationsResp.ok) {
          const autoJson = (await serverAutomationsResp.json().catch(() => ({}))) as {
            rules?: AutomationRuleRecord[];
            executions?: AutomationExecutionRecord[];
          };
          if (
            Array.isArray(autoJson.rules) &&
            autoJson.rules.length >= loadedAutomationRules.length
          ) {
            setAutomationRules(autoJson.rules);
          }
          if (
            Array.isArray(autoJson.executions) &&
            autoJson.executions.length >= loadedAutomationExecutions.length
          ) {
            setAutomationExecutions(autoJson.executions);
          }
        }
        if (!cancelled) {
          setNotifications(mergedNotifications);
          applyServerStatus(syncedStatus, loadedLogs);
        }
      } catch (err) {
        if (!cancelled) {
          setError(
            err instanceof Error
              ? err.message
              : 'Failed to hydrate Firebase workspace state.',
          );
          await fetchStatus(false);
        }
      } finally {
        if (!cancelled) {
          setLoading(false);
        }
      }
    };

    void hydrateWorkspace();

    return () => {
      cancelled = true;
    };
    // Intentionally keyed to verified user identity / verification tick
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [authReady, firebaseUser?.uid, firebaseUser?.emailVerified, authRefreshTick]);

  const voice = useVoiceAssistant({
    voicePreferences: status?.voicePreferences ?? DEFAULT_VOICE_PREFERENCES,
    emergencyPause: status?.emergencyPause ?? false,
    onQuotaOrStatusSync: () => void fetchStatus(false),
    getAuthToken,
  });

  const handleAuthAudit = async (
    eventType: 'login' | 'register' | 'logout' | 'verify',
  ) => {
    if (!auth.currentUser) return;
    try {
      const resp = await authedFetch('/api/auth/audit', {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({ eventType }),
      });
      if (resp.ok && auth.currentUser.emailVerified) {
        const logEntry = await appendActivityLogDoc(auth.currentUser.uid, {
          category: 'auth',
          action:
            eventType === 'register'
              ? 'User account registered'
              : eventType === 'verify'
                ? 'Email verification confirmed'
                : eventType === 'logout'
                  ? 'User signed out'
                  : 'User signed in',
          detail: `Firebase verified session (${auth.currentUser.email ?? auth.currentUser.uid.slice(0, 8)}).`,
          actor: 'Auth',
        });
        setPersistedLogs((prev) => [logEntry, ...prev].slice(0, 80));
      }
    } catch {
      // Non-blocking audit hook
    }
  };

  const handleRefreshVerification = async () => {
    if (!auth.currentUser) return;
    await auth.currentUser.reload();
    await auth.currentUser.getIdToken(true);
    setFirebaseUser(auth.currentUser);
    setAuthRefreshTick((t) => t + 1);
    if (auth.currentUser.emailVerified) {
      await handleAuthAudit('verify');
    }
  };

  const handleSignOut = async () => {
    voice.stopSpeaking();
    voice.cancelRecording();
    streamAbortRef.current?.abort();
    await handleAuthAudit('logout');
    await signOut(auth);
  };

  const syncThemePreferencesToBackend = async (params: {
    scope: ThemeDeviceScope | 'custom_themes' | 'all';
    desktop?: DeviceThemePreference;
    mobile?: DeviceThemePreference;
    customThemes?: CustomThemePreset[];
  }) => {
    const resp = await authedFetch('/api/preferences/theme', {
      method: 'PUT',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify(params),
    });
    if (!resp.ok) {
      const body = (await resp.json().catch(() => ({}))) as { error?: string };
      throw new Error(body.error || `Theme sync failed (${resp.status})`);
    }
    const updated = (await resp.json()) as SystemStatusResponse;
    applyServerStatus(updated);
    return updated;
  };

  const handleQuickSelectDesktopTheme = async (nextTheme: LuxuryThemeId) => {
    setDesktopPreviewPref(null);
    const nextDesktopPref: DeviceThemePreference = {
      selectedThemeId: nextTheme,
      customColors: {},
      updatedAt: new Date().toISOString(),
    };
    setDesktopThemePref(nextDesktopPref);
    if (firebaseUser?.emailVerified && status) {
      await saveUserSettingsDoc({
        uid: firebaseUser.uid,
        theme: nextTheme,
        desktopTheme: nextDesktopPref,
        migratedFromLegacyTheme: true,
        reducedMotion,
        emergencyPause: status.emergencyPause,
        emergencyPauseUpdatedAt: status.emergencyPauseUpdatedAt,
        migratedFromPhase3: true,
        autoExtractNonSensitiveMemories,
      });
      void syncThemePreferencesToBackend({
        scope: 'desktop',
        desktop: nextDesktopPref,
      }).catch(() => {});
      const log = await appendActivityLogDoc(firebaseUser.uid, {
        category: 'preferences',
        action: 'Desktop theme updated',
        detail: `Applied built-in theme "${LUXURY_THEMES.find((t) => t.id === nextTheme)?.name ?? nextTheme}" to Web Console only.`,
        actor: 'Web Console',
      }).catch(() => null);
      if (log) {
        const nextPersisted = [log, ...persistedLogs].slice(0, 100);
        setPersistedLogs(nextPersisted);
        applyServerStatus(status, nextPersisted);
      }
    }
  };

  const handleSaveDeviceTheme = async (
    scope: ThemeDeviceScope,
    nextPref: DeviceThemePreference,
  ) => {
    const cleanPref = sanitizeDeviceThemePreference(nextPref, customThemes, 'luxury_obsidian');
    const stampedPref: DeviceThemePreference = {
      ...cleanPref,
      updatedAt: new Date().toISOString(),
    };
    const resolvedForTarget = resolveDeviceTheme(stampedPref, customThemes);

    if (scope === 'desktop') {
      setDesktopPreviewPref(null);
      setDesktopThemePref(stampedPref);
    } else {
      setMobileThemePref(stampedPref);
    }

    if (firebaseUser?.emailVerified && status) {
      const desktopBaseId =
        scope === 'desktop' ? resolvedForTarget.baseThemeId : resolvedSavedDesktop.baseThemeId;
      await saveUserSettingsDoc({
        uid: firebaseUser.uid,
        theme: desktopBaseId,
        ...(scope === 'desktop'
          ? { desktopTheme: stampedPref }
          : { mobileTheme: stampedPref }),
        migratedFromLegacyTheme: true,
        reducedMotion,
        emergencyPause: status.emergencyPause,
        emergencyPauseUpdatedAt: status.emergencyPauseUpdatedAt,
        migratedFromPhase3: true,
        autoExtractNonSensitiveMemories,
      });
      await syncThemePreferencesToBackend({
        scope,
        ...(scope === 'desktop' ? { desktop: stampedPref } : { mobile: stampedPref }),
      });
      const log = await appendActivityLogDoc(firebaseUser.uid, {
        category: 'preferences',
        action:
          scope === 'desktop'
            ? 'Desktop theme customization saved'
            : 'Mobile theme customization saved',
        detail: `${scope === 'desktop' ? 'Web Console' : 'Android Companion'}: "${resolvedForTarget.themeName}" (${Object.keys(stampedPref.customColors).length} color override(s)).`,
        actor: 'Web Console',
      }).catch(() => null);
      if (log) {
        const nextPersisted = [log, ...persistedLogs].slice(0, 100);
        setPersistedLogs(nextPersisted);
      }
    }
  };

  const handleSaveCustomTheme = async (
    preset: CustomThemePreset,
    applyToScope?: ThemeDeviceScope,
  ) => {
    if (!firebaseUser?.emailVerified || !status) return;
    const savedPreset = await saveCustomThemeDoc(firebaseUser.uid, preset);
    const nextCustomList = [
      savedPreset,
      ...customThemes.filter((t) => t.id !== savedPreset.id),
    ]
      .sort((a, b) => a.name.localeCompare(b.name))
      .slice(0, MAX_CUSTOM_THEMES);
    setCustomThemes(nextCustomList);

    let nextDesktop: DeviceThemePreference | undefined;
    let nextMobile: DeviceThemePreference | undefined;
    const nowIso = new Date().toISOString();

    if (applyToScope === 'desktop') {
      nextDesktop = {
        selectedThemeId: savedPreset.id,
        customColors: {},
        updatedAt: nowIso,
      };
      setDesktopPreviewPref(null);
      setDesktopThemePref(nextDesktop);
    } else if (applyToScope === 'mobile') {
      nextMobile = {
        selectedThemeId: savedPreset.id,
        customColors: {},
        updatedAt: nowIso,
      };
      setMobileThemePref(nextMobile);
    }

    if (nextDesktop || nextMobile) {
      await saveUserSettingsDoc({
        uid: firebaseUser.uid,
        theme: nextDesktop ? savedPreset.baseThemeId : resolvedSavedDesktop.baseThemeId,
        ...(nextDesktop ? { desktopTheme: nextDesktop } : {}),
        ...(nextMobile ? { mobileTheme: nextMobile } : {}),
        migratedFromLegacyTheme: true,
        reducedMotion,
        emergencyPause: status.emergencyPause,
        emergencyPauseUpdatedAt: status.emergencyPauseUpdatedAt,
        migratedFromPhase3: true,
        autoExtractNonSensitiveMemories,
      });
    }

    await syncThemePreferencesToBackend({
      scope: applyToScope ?? 'custom_themes',
      customThemes: nextCustomList,
      ...(nextDesktop ? { desktop: nextDesktop } : {}),
      ...(nextMobile ? { mobile: nextMobile } : {}),
    });

    const log = await appendActivityLogDoc(firebaseUser.uid, {
      category: 'preferences',
      action: 'Custom theme preset saved',
      detail: `Saved "${savedPreset.name}" (${savedPreset.isDark ? 'Dark' : 'Light'}).`,
      actor: 'Web Console',
    }).catch(() => null);
    if (log) {
      setPersistedLogs((prev) => [log, ...prev].slice(0, 100));
    }
  };

  const handleDeleteCustomTheme = async (presetId: string) => {
    if (!firebaseUser?.emailVerified || !status) return;
    const target = customThemes.find((t) => t.id === presetId);
    await deleteCustomThemeDoc(firebaseUser.uid, presetId);
    const nextCustomList = customThemes.filter((t) => t.id !== presetId);
    setCustomThemes(nextCustomList);

    const nowIso = new Date().toISOString();
    const fallbackBase = target?.baseThemeId ?? 'luxury_obsidian';
    const nextDesktop =
      desktopThemePref.selectedThemeId === presetId
        ? { selectedThemeId: fallbackBase, customColors: {}, updatedAt: nowIso }
        : desktopThemePref;
    const nextMobile =
      mobileThemePref.selectedThemeId === presetId
        ? { selectedThemeId: fallbackBase, customColors: {}, updatedAt: nowIso }
        : mobileThemePref;

    setDesktopPreviewPref(null);
    setDesktopThemePref(nextDesktop);
    setMobileThemePref(nextMobile);

    await saveUserSettingsDoc({
      uid: firebaseUser.uid,
      theme: resolveDeviceTheme(nextDesktop, nextCustomList).baseThemeId,
      desktopTheme: nextDesktop,
      mobileTheme: nextMobile,
      migratedFromLegacyTheme: true,
      reducedMotion,
      emergencyPause: status.emergencyPause,
      emergencyPauseUpdatedAt: status.emergencyPauseUpdatedAt,
      migratedFromPhase3: true,
      autoExtractNonSensitiveMemories,
    });

    await syncThemePreferencesToBackend({
      scope: 'all',
      desktop: nextDesktop,
      mobile: nextMobile,
      customThemes: nextCustomList,
    });
  };

  const handleResetAllThemeCustomizations = async () => {
    if (!firebaseUser?.emailVerified || !status) return;
    const nowIso = new Date().toISOString();
    const cleanDesktop: DeviceThemePreference = {
      selectedThemeId: 'luxury_obsidian',
      customColors: {},
      updatedAt: nowIso,
    };
    const cleanMobile: DeviceThemePreference = {
      selectedThemeId: 'luxury_obsidian',
      customColors: {},
      updatedAt: nowIso,
    };
    setDesktopPreviewPref(null);
    setDesktopThemePref(cleanDesktop);
    setMobileThemePref(cleanMobile);

    await saveUserSettingsDoc({
      uid: firebaseUser.uid,
      theme: 'luxury_obsidian',
      desktopTheme: cleanDesktop,
      mobileTheme: cleanMobile,
      migratedFromLegacyTheme: true,
      reducedMotion,
      emergencyPause: status.emergencyPause,
      emergencyPauseUpdatedAt: status.emergencyPauseUpdatedAt,
      migratedFromPhase3: true,
      autoExtractNonSensitiveMemories,
    });
    await syncThemePreferencesToBackend({
      scope: 'all',
      desktop: cleanDesktop,
      mobile: cleanMobile,
    });
  };

  const handleRestoreDefaultTwelveThemes = async () => {
    if (!firebaseUser?.emailVerified || !status) return;
    await clearAllCustomThemesDoc(firebaseUser.uid);
    const cleanDesktop = createDefaultDeviceThemePreference('luxury_obsidian');
    const cleanMobile = createDefaultDeviceThemePreference('luxury_obsidian');
    setCustomThemes([]);
    setDesktopPreviewPref(null);
    setDesktopThemePref(cleanDesktop);
    setMobileThemePref(cleanMobile);

    await saveUserSettingsDoc({
      uid: firebaseUser.uid,
      theme: 'luxury_obsidian',
      desktopTheme: cleanDesktop,
      mobileTheme: cleanMobile,
      migratedFromLegacyTheme: true,
      reducedMotion,
      emergencyPause: status.emergencyPause,
      emergencyPauseUpdatedAt: status.emergencyPauseUpdatedAt,
      migratedFromPhase3: true,
      autoExtractNonSensitiveMemories,
    });
    await syncThemePreferencesToBackend({
      scope: 'all',
      desktop: cleanDesktop,
      mobile: cleanMobile,
      customThemes: [],
    });
  };

  const handleImportThemeBundle = async (bundle: ParsedThemeImportBundle) => {
    if (!firebaseUser?.emailVerified || !status) return;
    const mergedMap = new Map<string, CustomThemePreset>(
      customThemes.map((p) => [p.id, p]),
    );
    for (const incoming of bundle.customThemes) {
      const clean = sanitizeCustomThemePreset(incoming, firebaseUser.uid);
      if (!clean) continue;
      if (!mergedMap.has(clean.id) && mergedMap.size >= MAX_CUSTOM_THEMES) {
        throw new Error(`Maximum of ${MAX_CUSTOM_THEMES} custom themes allowed.`);
      }
      const saved = await saveCustomThemeDoc(firebaseUser.uid, clean);
      mergedMap.set(saved.id, saved);
    }
    const nextCustomList = Array.from(mergedMap.values())
      .sort((a, b) => a.name.localeCompare(b.name))
      .slice(0, MAX_CUSTOM_THEMES);

    const nowIso = new Date().toISOString();
    const nextDesktop = bundle.desktop
      ? {
          ...sanitizeDeviceThemePreference(bundle.desktop, nextCustomList, 'luxury_obsidian'),
          updatedAt: nowIso,
        }
      : desktopThemePref;
    const nextMobile = bundle.mobile
      ? {
          ...sanitizeDeviceThemePreference(bundle.mobile, nextCustomList, 'luxury_obsidian'),
          updatedAt: nowIso,
        }
      : mobileThemePref;

    setCustomThemes(nextCustomList);
    setDesktopPreviewPref(null);
    setDesktopThemePref(nextDesktop);
    setMobileThemePref(nextMobile);

    await saveUserSettingsDoc({
      uid: firebaseUser.uid,
      theme: resolveDeviceTheme(nextDesktop, nextCustomList).baseThemeId,
      desktopTheme: nextDesktop,
      mobileTheme: nextMobile,
      migratedFromLegacyTheme: true,
      reducedMotion,
      emergencyPause: status.emergencyPause,
      emergencyPauseUpdatedAt: status.emergencyPauseUpdatedAt,
      migratedFromPhase3: true,
      autoExtractNonSensitiveMemories,
    });
    await syncThemePreferencesToBackend({
      scope: 'all',
      desktop: nextDesktop,
      mobile: nextMobile,
      customThemes: nextCustomList,
    });
  };

  const handleToggleReducedMotion = async () => {
    const nextReduced = !reducedMotion;
    setReducedMotion(nextReduced);
    if (firebaseUser?.emailVerified && status) {
      try {
        await saveUserSettingsDoc({
          uid: firebaseUser.uid,
          theme: resolvedSavedDesktop.baseThemeId,
          reducedMotion: nextReduced,
          emergencyPause: status.emergencyPause,
          emergencyPauseUpdatedAt: status.emergencyPauseUpdatedAt,
          migratedFromPhase3: true,
        });
      } catch {
        // Non-blocking preference save
      }
    }
  };

  const handleToggleEmergencyPause = async () => {
    if (!status || !firebaseUser?.emailVerified) return;
    setPauseUpdating(true);
    if (!status.emergencyPause) {
      voice.stopSpeaking();
      voice.cancelRecording();
      streamAbortRef.current?.abort();
    }
    try {
      const nextPaused = !status.emergencyPause;
      const response = await authedFetch('/api/security/emergency-pause', {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({ paused: nextPaused }),
      });
      if (!response.ok) {
        throw new Error(`Failed to update emergency pause (${response.status})`);
      }
      const updated = (await response.json()) as SystemStatusResponse;

      await saveUserSettingsDoc({
        uid: firebaseUser.uid,
        theme: resolvedSavedDesktop.baseThemeId,
        reducedMotion,
        emergencyPause: updated.emergencyPause,
        emergencyPauseUpdatedAt: updated.emergencyPauseUpdatedAt,
        migratedFromPhase3: true,
      });

      const savedLog = await appendActivityLogDoc(firebaseUser.uid, {
        category: 'security',
        action: updated.emergencyPause
          ? 'Emergency pause activated'
          : 'Emergency pause deactivated',
        detail: updated.emergencyPause
          ? 'All AI execution, voice transcription, and database writes paused.'
          : 'Workspace resumed standby operation.',
        actor: 'Web Console',
      });

      const nextPersisted = [savedLog, ...persistedLogs].slice(0, 80);
      setPersistedLogs(nextPersisted);
      applyServerStatus(updated, nextPersisted);
      setError(null);
    } catch (err) {
      setError(err instanceof Error ? err.message : 'Emergency pause request failed.');
    } finally {
      setPauseUpdating(false);
    }
  };

  const handleSaveVoicePreferences = async (
    prefs: Omit<VoicePreferenceState, 'updatedAt'>,
  ) => {
    if (!firebaseUser?.emailVerified) return;
    const response = await authedFetch('/api/preferences/voice', {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify(prefs),
    });
    if (!response.ok) {
      const body = (await response.json().catch(() => ({}))) as { error?: string };
      throw new Error(body.error || `Failed to save preferences (${response.status})`);
    }
    const updated = (await response.json()) as SystemStatusResponse;

    await saveVoiceSettingsDoc(firebaseUser.uid, prefs);
    const savedLog = await appendActivityLogDoc(firebaseUser.uid, {
      category: 'preferences',
      action: 'Voice preferences updated',
      detail: `Input: ${prefs.preferredLanguage}, Output: ${prefs.responseLanguage}, Rate: ${prefs.speechRate}x.`,
      actor: 'Web Console',
    });

    const nextPersisted = [savedLog, ...persistedLogs].slice(0, 80);
    setPersistedLogs(nextPersisted);
    applyServerStatus(updated, nextPersisted);
  };

  const handleSaveAiPreferences = async (
    prefs: Omit<AiProviderPreferences, 'updatedAt'>,
  ) => {
    if (!firebaseUser?.emailVerified) return;
    const payload = {
      ...prefs,
      freeOnlyMode: true,
      monthlySpendLimitUsd: 0,
    };
    const response = await authedFetch('/api/preferences/ai-provider', {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify(payload),
    });
    if (!response.ok) {
      const body = (await response.json().catch(() => ({}))) as { error?: string };
      throw new Error(body.error || `Failed to save AI provider preferences (${response.status})`);
    }
    const updated = (await response.json()) as SystemStatusResponse;

    await saveUserSettingsDoc({
      uid: firebaseUser.uid,
      theme: resolvedSavedDesktop.baseThemeId,
      reducedMotion,
      emergencyPause: updated.emergencyPause,
      emergencyPauseUpdatedAt: updated.emergencyPauseUpdatedAt,
      migratedFromPhase3: true,
      autoExtractNonSensitiveMemories,
      aiProvider: payload.aiProvider,
      aiModel: payload.aiModel,
      aiRoutingMode: payload.routingMode,
      allowProviderFallback: payload.allowProviderFallback,
      disabledProviders: payload.disabledProviders,
      providerPriorityOrder: payload.providerPriorityOrder,
      allowThirdPartyProviders: payload.allowThirdPartyProviders,
      freeOnlyMode: true,
      monthlySpendLimitUsd: 0,
    });

    const savedLog = await appendActivityLogDoc(firebaseUser.uid, {
      category: 'preferences',
      action: 'Free AI provider preferences updated',
      detail: `Provider: ${payload.aiProvider}, Model: ${payload.aiModel}, Mode: ${payload.routingMode}, Fallback: ${payload.allowProviderFallback ? 'Allowed' : 'Disabled'}, 3rd-Party: ${payload.allowThirdPartyProviders ? 'Allowed' : 'Gemini Only'}, Free-Only Policy ($0.00).`,
      actor: 'Web Console',
    });

    const nextPersisted = [savedLog, ...persistedLogs].slice(0, 80);
    setPersistedLogs(nextPersisted);
    applyServerStatus(updated, nextPersisted);
  };

  const handleTestAiProvider = async (
    providerId: AiProviderId,
  ): Promise<{ ok: boolean; message: string }> => {
    if (!firebaseUser?.emailVerified) {
      return { ok: false, message: 'Verified Firebase session required.' };
    }
    const resp = await authedFetch(
      `/api/ai/providers/${encodeURIComponent(providerId)}/test`,
      { method: 'POST' },
    );
    const body = (await resp.json().catch(() => ({}))) as {
      result?: {
        ok?: boolean;
        modelTested?: string;
        latencyMs?: number | null;
        quotaLabel?: string;
        error?: string | null;
      };
      providers?: AiProviderCatalogEntry[];
      usage?: AiProviderUsageSummary;
      diagnosticLogs?: SystemStatusResponse['diagnosticLogs'];
      error?: string;
    };
    if (body.providers || body.usage || body.diagnosticLogs) {
      setStatus((prev) =>
        prev
          ? {
              ...prev,
              ...(body.providers ? { aiProviders: body.providers } : {}),
              ...(body.usage ? { aiUsage: body.usage } : {}),
              ...(body.diagnosticLogs ? { diagnosticLogs: body.diagnosticLogs } : {}),
            }
          : prev,
      );
    }
    void fetchStatus(false);
    if (!resp.ok || !body.result) {
      return {
        ok: false,
        message: body.error || `Provider connectivity test failed (${resp.status}).`,
      };
    }
    if (body.result.ok) {
      return {
        ok: true,
        message: `Verified (${body.result.modelTested ?? providerId}) in ${body.result.latencyMs ?? 0}ms · ${body.result.quotaLabel ?? 'Free tier active'}`,
      };
    }
    return {
      ok: false,
      message: body.result.error || 'Connectivity test failed.',
    };
  };

  const handleToggleSpokenMute = async () => {
    const current = status?.voicePreferences ?? DEFAULT_VOICE_PREFERENCES;
    if (current.voiceResponsesEnabled) {
      voice.stopSpeaking();
    }
    await handleSaveVoicePreferences({
      preferredLanguage: current.preferredLanguage,
      responseLanguage: current.responseLanguage,
      voiceResponsesEnabled: !current.voiceResponsesEnabled,
      speechRate: current.speechRate,
      speechPitch: current.speechPitch,
      selectedVoiceURI: current.selectedVoiceURI,
      voiceEngine: current.voiceEngine ?? 'auto',
      urduVoiceId: current.urduVoiceId ?? 'Kore',
      englishAccent: current.englishAccent ?? 'auto',
      voiceGender: current.voiceGender ?? 'any',
      interruptOnSpeech: current.interruptOnSpeech,
    });
  };

  const handleResetSessionState = async () => {
    if (!firebaseUser?.emailVerified) return;
    voice.stopSpeaking();
    voice.cancelRecording();
    streamAbortRef.current?.abort();
    const response = await authedFetch('/api/security/reset-session', { method: 'POST' });
    if (!response.ok) {
      throw new Error(`Reset failed (${response.status})`);
    }
    const updated = (await response.json()) as SystemStatusResponse;
    await saveUserSettingsDoc({
      uid: firebaseUser.uid,
      theme: resolvedSavedDesktop.baseThemeId,
      reducedMotion,
      emergencyPause: false,
      emergencyPauseUpdatedAt: null,
      migratedFromPhase3: true,
    });
    applyServerStatus(updated);
  };

  const handleCancelStreaming = () => {
    streamAbortRef.current?.abort();
    streamAbortRef.current = null;
    setChatSending(false);
    setStreamingReply(null);
    setProcessingStage(null);
  };

  const sendPromptToAssistant = async (
    text: string,
    appendUserBubble: boolean,
  ): Promise<void> => {
    const trimmed = safeTrim(text);
    if (!trimmed || chatSending || !firebaseUser?.emailVerified) return;

    const historySnapshot: AiChatTurnInput[] = chatMessages
      .slice(-8)
      .map((m) => ({ role: m.role, text: m.text }));

    if (appendUserBubble) {
      const userEntry: AssistantMessageItem = {
        id: `msg-u-${Date.now()}-${Math.random().toString(36).slice(2, 6)}`,
        role: 'user',
        text: trimmed,
        timestamp: new Date().toISOString(),
      };
      setChatMessages((prev) => [...prev, userEntry]);
      void appendConversationEventDoc(firebaseUser.uid, {
        role: 'user',
        text: trimmed,
      }).catch(() => {});
    }

    const controller = new AbortController();
    streamAbortRef.current = controller;

    setChatSending(true);
    setStreamingReply('');
    setProcessingStage('Routing request...');
    setChatError(null);

    try {
      const response = await authedFetch('/api/ai/chat/stream', {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        signal: controller.signal,
        body: JSON.stringify({
          message: trimmed,
          history: historySnapshot,
          memoryScope: {
            contacts,
            memories,
            timezone: detectClientTimezone(),
          },
        }),
      });

      if (!response.ok) {
        const errBody = (await response.json().catch(() => ({}))) as { error?: string };
        throw new Error(errBody.error || `AI assistant error (${response.status})`);
      }

      if (!response.body) {
        throw new Error('Streaming response body unavailable.');
      }

      const reader = response.body.getReader();
      const decoder = new TextDecoder();
      let buffer = '';
      let finalPayload: AiChatResponse | null = null;

      while (true) {
        const { done, value } = await reader.read();
        if (done) break;
        buffer += decoder.decode(value, { stream: true });
        const lines = buffer.split('\n');
        buffer = lines.pop() ?? '';

        for (const rawLine of lines) {
          const line = safeTrim(rawLine);
          if (!line) continue;
          const event = JSON.parse(line) as
            | { type: 'delta'; text: string }
            | { type: 'done'; response: AiChatResponse }
            | { type: 'error'; error?: string };

          if (event.type === 'delta') {
            setProcessingStage('Streaming response...');
            setStreamingReply((prev) => `${prev ?? ''}${event.text}`);
          } else if (event.type === 'done') {
            finalPayload = event.response;
          } else if (event.type === 'error') {
            throw new Error(event.error || 'AI stream failed.');
          }
        }
      }

      if (!finalPayload) {
        throw new Error('AI stream ended without a completed response.');
      }

      const data = finalPayload;
      const assistantEntry: AssistantMessageItem = {
        id: `msg-a-${Date.now()}-${Math.random().toString(36).slice(2, 6)}`,
        role: 'assistant',
        text: data.reply,
        timestamp: new Date().toISOString(),
        meta: {
          detectedLanguage: data.detectedLanguage,
          intentAnalysis: data.intentAnalysis,
          functionExecutions: Array.isArray(data.functionExecutions)
            ? data.functionExecutions
            : [],
          pendingAction: data.pendingAction ?? null,
          navigateTo: data.navigateTo ?? null,
          model: data.model,
          providerUsed: data.providerUsed,
          fallbackTriggered: data.fallbackTriggered,
          fallbackReason: data.fallbackReason,
          estimatedCostUsd: data.estimatedCostUsd,
          latencyMs: data.latencyMs,
          routingPath: data.routingPath,
          memoryRetrieval: data.memoryRetrieval,
          quota: data.quota,
        },
      };

      setChatMessages((prev) => [...prev, assistantEntry]);
      setLastFailedPrompt(null);
      void voice.speakText(data.reply, data.detectedLanguage);

      if (data.memoryRetrieval?.usedMemoryIds?.length) {
        const usedIds = data.memoryRetrieval.usedMemoryIds;
        const usedAtIso = new Date().toISOString();
        setMemories((prev) =>
          prev.map((m) => (usedIds.includes(m.id) ? { ...m, lastUsedAt: usedAtIso } : m)),
        );
        void markMemoriesUsedDoc(firebaseUser.uid, usedIds).catch(() => {});
      }

      if (data.pendingAction) {
        void persistMessageDraftAction(firebaseUser.uid, data.pendingAction).catch(() => {});
      }

      void appendConversationEventDoc(firebaseUser.uid, {
        role: 'assistant',
        text: data.reply,
        ...extractMetaForPersistedTurn(data),
      }).catch(() => {});

      void appendActivityLogDoc(firebaseUser.uid, {
        category: 'ai',
        action: `AI command (${data.intentAnalysis.intent})`,
        detail: `${data.detectedLanguage} · ${data.routingPath ?? 'stream'} · ${data.latencyMs ?? 0}ms`,
        actor: 'AI Engine',
      })
        .then((savedLog) => {
          setPersistedLogs((prev) => [savedLog, ...prev].slice(0, 80));
        })
        .catch(() => {});

      void fetchStatus(false);
    } catch (err) {
      if (err instanceof DOMException && err.name === 'AbortError') {
        return;
      }
      const msg = err instanceof Error ? err.message : 'Unable to reach AI Assistant.';
      setChatError(msg);
      setLastFailedPrompt(trimmed);
    } finally {
      streamAbortRef.current = null;
      setChatSending(false);
      setStreamingReply(null);
      setProcessingStage(null);
    }
  };

  const handleSendChatMessage = async (text: string) => {
    await sendPromptToAssistant(text, true);
  };

  const handleRetryLastPrompt = () => {
    if (!lastFailedPrompt || chatSending) return;
    void sendPromptToAssistant(lastFailedPrompt, false);
  };

  const handleClearConversation = () => {
    voice.stopSpeaking();
    setChatMessages([]);
    setChatError(null);
    setLastFailedPrompt(null);
    if (firebaseUser?.emailVerified) {
      void clearUserConversationEvents(firebaseUser.uid).catch(() => {});
    }
  };

  const handleResolvePendingAction = async (
    messageId: string,
    actionId: string,
    decision: 'approve' | 'cancel',
  ) => {
    if (!firebaseUser?.emailVerified) return;
    const response = await authedFetch('/api/ai/approve-action', {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({ actionId, decision }),
    });
    const payload = (await response.json().catch(() => ({}))) as {
      action?: PendingSensitiveAction;
      entityType?: 'task' | 'reminder' | 'automation_rule' | 'whatsapp_draft';
      createdEntity?: unknown;
      status?: SystemStatusResponse;
      error?: string;
    };
    if (!response.ok || !payload.action) {
      setChatError(payload.error || `Failed to update action (${response.status})`);
      return;
    }

    const updatedAction = payload.action;
    setChatMessages((prev) =>
      prev.map((msg) => {
        if (msg.id !== messageId || !msg.meta) return msg;
        return {
          ...msg,
          meta: {
            ...msg.meta,
            pendingAction: updatedAction,
          },
        };
      }),
    );

    if (decision === 'approve' && payload.createdEntity) {
      if (payload.entityType === 'task') {
        const createdTask = payload.createdEntity as TaskRecord;
        setTasks((prev) => [createdTask, ...prev.filter((t) => t.id !== createdTask.id)]);
        void saveTaskDoc(firebaseUser.uid, createdTask).catch(() => {});
      } else if (payload.entityType === 'reminder') {
        const createdRem = payload.createdEntity as ReminderRecord;
        setReminders((prev) => [createdRem, ...prev.filter((r) => r.id !== createdRem.id)]);
        void saveReminderDoc(firebaseUser.uid, createdRem).catch(() => {});
      } else if (payload.entityType === 'automation_rule') {
        const createdRule = payload.createdEntity as AutomationRuleRecord;
        setAutomationRules((prev) => [createdRule, ...prev.filter((r) => r.id !== createdRule.id)]);
        void saveAutomationRuleDoc(firebaseUser.uid, createdRule).catch(() => {});
      }
    }

    void persistMessageDraftAction(firebaseUser.uid, updatedAction).catch(() => {});
    if (payload.status) {
      applyServerStatus(payload.status);
    } else {
      void fetchStatus(false);
    }
  };

  const syncCountsToBackend = async (
    nextContacts: ContactRecord[],
    nextMemories: ContactMemoryRecord[],
  ) => {
    const approvedCount = nextMemories.filter((m) => m.status === 'approved').length;
    try {
      const resp = await authedFetch('/api/preferences/sync', {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({
          contactsCount: nextContacts.length,
          memoryEntriesCount: approvedCount,
        }),
      });
      if (resp.ok) {
        const updated = (await resp.json()) as SystemStatusResponse;
        applyServerStatus(updated);
      }
    } catch {
      // Non-blocking UI count sync
    }
  };

  const handleToggleAutoExtract = async (enabled: boolean) => {
    if (!firebaseUser?.emailVerified || !status) return;
    setAutoExtractNonSensitiveMemories(enabled);
    await saveUserSettingsDoc({
      uid: firebaseUser.uid,
      theme: resolvedSavedDesktop.baseThemeId,
      emergencyPause: status.emergencyPause,
      emergencyPauseUpdatedAt: status.emergencyPauseUpdatedAt,
      migratedFromPhase3: true,
      autoExtractNonSensitiveMemories: enabled,
    });
    const log = await appendActivityLogDoc(firebaseUser.uid, {
      category: 'preferences',
      action: enabled
        ? 'Auto-approval for high-confidence ordinary memories enabled'
        : 'Auto-approval for contact memories disabled',
      detail: 'Sensitive info and conflicting updates always require manual approval.',
      actor: 'Web Console',
    });
    setPersistedLogs((prev) => [log, ...prev].slice(0, 80));
  };

  const handleCreateContact = async (input: {
    displayName: string;
    contactType: ContactType;
    phoneNumber: string | null;
  }): Promise<ContactRecord> => {
    if (!firebaseUser?.emailVerified) {
      throw new Error('Verified Firebase session required.');
    }
    const created = await createContactDoc(firebaseUser.uid, input);
    const nextContacts = [created, ...contacts];
    setContacts(nextContacts);
    void syncCountsToBackend(nextContacts, memories);
    const log = await appendActivityLogDoc(firebaseUser.uid, {
      category: 'system',
      action: 'Contact memory profile created',
      detail: `${created.displayName} (${created.contactType})`,
      actor: 'Web Console',
    });
    setPersistedLogs((prev) => [log, ...prev].slice(0, 80));
    return created;
  };

  const handleToggleContactMemory = async (contactId: string, enabled: boolean) => {
    if (!firebaseUser?.emailVerified) return;
    await toggleContactMemoryDoc(firebaseUser.uid, contactId, enabled);
    setContacts((prev) =>
      prev.map((c) => (c.id === contactId ? { ...c, memoryEnabled: enabled } : c)),
    );
    const log = await appendActivityLogDoc(firebaseUser.uid, {
      category: 'security',
      action: enabled ? 'Contact memory enabled' : 'Contact memory disabled',
      detail: `Contact ID: ${contactId}`,
      actor: 'Web Console',
    });
    setPersistedLogs((prev) => [log, ...prev].slice(0, 80));
  };

  const handleToggleContactApproval = async (contactId: string, approved: boolean) => {
    if (!firebaseUser?.emailVerified) return;
    await setContactApprovalDoc(firebaseUser.uid, contactId, approved);
    const nextContacts = contacts.map((c) =>
      c.id === contactId ? { ...c, approved, updatedAt: new Date().toISOString() } : c,
    );
    setContacts(nextContacts);
    void syncCountsToBackend(nextContacts, memories);
    const log = await appendActivityLogDoc(firebaseUser.uid, {
      category: 'security',
      action: approved ? 'Contact trust approved' : 'Contact trust revoked',
      detail: `Contact ID: ${contactId}`,
      actor: 'Web Console',
    });
    setPersistedLogs((prev) => [log, ...prev].slice(0, 80));
  };

  const handleDeleteContact = async (contactId: string) => {
    if (!firebaseUser?.emailVerified) return;
    await deleteContactWithMemoriesDoc(firebaseUser.uid, contactId);
    const nextContacts = contacts.filter((c) => c.id !== contactId);
    const nextMemories = memories.filter((m) => m.contactId !== contactId);
    setContacts(nextContacts);
    setMemories(nextMemories);
    void syncCountsToBackend(nextContacts, nextMemories);
    const log = await appendActivityLogDoc(firebaseUser.uid, {
      category: 'security',
      action: 'Contact profile & isolated memories deleted',
      detail: `Contact ID: ${contactId} (conversationEvents preserved)`,
      actor: 'Web Console',
    });
    setPersistedLogs((prev) => [log, ...prev].slice(0, 80));
  };

  const handleClearContactMemories = async (contactId: string) => {
    if (!firebaseUser?.emailVerified) return;
    const deletedCount = await clearContactMemoriesDoc(firebaseUser.uid, contactId);
    const nextMemories = memories.filter((m) => m.contactId !== contactId);
    setMemories(nextMemories);
    void syncCountsToBackend(contacts, nextMemories);
    const log = await appendActivityLogDoc(firebaseUser.uid, {
      category: 'security',
      action: `Cleared ${deletedCount} contact memory entries`,
      detail: `Contact ID: ${contactId} (conversationEvents preserved)`,
      actor: 'Web Console',
    });
    setPersistedLogs((prev) => [log, ...prev].slice(0, 80));
  };

  const handleCreateMemory = async (
    contactId: string,
    input: {
      category: MemoryCategory;
      memoryTitle: string;
      memoryContent: string;
      importance: MemoryImportance;
      expirationAt: string | null;
    },
  ): Promise<{ ok: boolean; error?: string }> => {
    if (!firebaseUser?.emailVerified) {
      return { ok: false, error: 'Verified Firebase session required.' };
    }
    const existingForContact = memories.filter((m) => m.contactId === contactId);
    const resp = await authedFetch('/api/memories/validate', {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({
        contactId,
        ...input,
        existingMemories: existingForContact,
      }),
    });
    const payload = (await resp.json().catch(() => ({}))) as {
      valid?: boolean;
      error?: string;
      sanitized?: {
        category: MemoryCategory;
        memoryTitle: string;
        memoryContent: string;
        importance: MemoryImportance;
        expirationAt: string | null;
      };
      duplicateCheck?: {
        decision: 'new' | 'duplicate' | 'conflict' | 'outdated';
        matchedMemoryId: string | null;
        reason: string | null;
      };
    };

    if (!resp.ok || !payload.valid || !payload.sanitized) {
      return { ok: false, error: payload.error || 'Memory entry rejected.' };
    }

    if (payload.duplicateCheck?.decision === 'duplicate') {
      return {
        ok: false,
        error: payload.duplicateCheck.reason || 'This memory duplicates an existing record.',
      };
    }

    const isConflict = payload.duplicateCheck?.decision === 'conflict';
    const isOutdated = payload.duplicateCheck?.decision === 'outdated';
    const created = await createContactMemoryDoc(firebaseUser.uid, contactId, {
      category: payload.sanitized.category,
      memoryTitle: payload.sanitized.memoryTitle,
      memoryContent: payload.sanitized.memoryContent,
      sourceEventIds: [],
      confidence: 1,
      importance: payload.sanitized.importance,
      status: isConflict ? 'conflicted' : isOutdated ? 'outdated' : 'approved',
      userApproved: !isConflict && !isOutdated,
      conflictWithMemoryId: payload.duplicateCheck?.matchedMemoryId ?? null,
      expirationAt: payload.sanitized.expirationAt,
    });

    const nextMemories = [created, ...memories];
    setMemories(nextMemories);
    void syncCountsToBackend(contacts, nextMemories);
    return { ok: true };
  };

  const handleUpdateMemory = async (
    contactId: string,
    memoryId: string,
    patch: {
      category: MemoryCategory;
      memoryTitle: string;
      memoryContent: string;
      importance: MemoryImportance;
      confidence: number;
      status: MemoryStatus;
      userApproved: boolean;
      conflictWithMemoryId: string | null;
      expirationAt: string | null;
    },
  ): Promise<{ ok: boolean; error?: string }> => {
    if (!firebaseUser?.emailVerified) {
      return { ok: false, error: 'Verified Firebase session required.' };
    }
    const existingForContact = memories.filter((m) => m.contactId === contactId);
    const resp = await authedFetch('/api/memories/validate', {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({
        contactId,
        editingMemoryId: memoryId,
        category: patch.category,
        memoryTitle: patch.memoryTitle,
        memoryContent: patch.memoryContent,
        importance: patch.importance,
        expirationAt: patch.expirationAt,
        existingMemories: existingForContact,
      }),
    });
    const payload = (await resp.json().catch(() => ({}))) as {
      valid?: boolean;
      error?: string;
      sanitized?: {
        category: MemoryCategory;
        memoryTitle: string;
        memoryContent: string;
        importance: MemoryImportance;
        expirationAt: string | null;
      };
    };

    if (!resp.ok || !payload.valid || !payload.sanitized) {
      return { ok: false, error: payload.error || 'Updated memory failed validation.' };
    }

    await updateContactMemoryDoc(firebaseUser.uid, memoryId, {
      ...patch,
      category: payload.sanitized.category,
      memoryTitle: payload.sanitized.memoryTitle,
      memoryContent: payload.sanitized.memoryContent,
      importance: payload.sanitized.importance,
      expirationAt: payload.sanitized.expirationAt,
    });

    const nextMemories = memories.map((m) =>
      m.id === memoryId
        ? {
            ...m,
            ...patch,
            category: payload.sanitized!.category,
            memoryTitle: payload.sanitized!.memoryTitle,
            memoryContent: payload.sanitized!.memoryContent,
            importance: payload.sanitized!.importance,
            expirationAt: payload.sanitized!.expirationAt,
            updatedAt: new Date().toISOString(),
          }
        : m,
    );
    setMemories(nextMemories);
    void syncCountsToBackend(contacts, nextMemories);
    return { ok: true };
  };

  const handleResolveMemory = async (
    memoryId: string,
    decision: 'approve' | 'reject' | 'outdated',
  ) => {
    if (!firebaseUser?.emailVerified) return;
    await resolveContactMemoryDoc(firebaseUser.uid, memoryId, decision);
    const nextStatus: MemoryStatus =
      decision === 'approve' ? 'approved' : decision === 'reject' ? 'rejected' : 'outdated';
    const nextMemories = memories.map((m) =>
      m.id === memoryId
        ? {
            ...m,
            status: nextStatus,
            userApproved: decision === 'approve',
            conflictWithMemoryId: null,
            updatedAt: new Date().toISOString(),
          }
        : m,
    );
    setMemories(nextMemories);
    void syncCountsToBackend(contacts, nextMemories);
  };

  const handleDeleteMemory = async (memoryId: string) => {
    if (!firebaseUser?.emailVerified) return;
    await deleteContactMemoryDoc(firebaseUser.uid, memoryId);
    const nextMemories = memories.filter((m) => m.id !== memoryId);
    setMemories(nextMemories);
    void syncCountsToBackend(contacts, nextMemories);
  };

  const handleExtractMemoriesForContact = async (
    contact: ContactRecord,
    customSnippet?: string,
  ): Promise<MemoryExtractionResponse> => {
    if (!firebaseUser?.emailVerified) {
      throw new Error('Verified Firebase session required.');
    }
    const snippet = safeOptionalTrim(customSnippet, 4000) ?? undefined;
    const events = snippet
      ? [
          {
            id: `manual_excerpt_${Date.now()}`,
            role: 'user' as const,
            text: snippet,
            createdAt: new Date().toISOString(),
          },
        ]
      : chatMessages.slice(-15).map((m) => ({
          id: m.id,
          role: m.role,
          text: m.text,
          createdAt: m.timestamp,
        }));

    const existingForContact = memories.filter((m) => m.contactId === contact.id);
    const resp = await authedFetch('/api/memories/extract', {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({
        contact,
        events,
        existingMemories: existingForContact,
        autoApproveOrdinary: autoExtractNonSensitiveMemories,
      }),
    });
    const body = (await resp.json().catch(() => ({}))) as MemoryExtractionResponse & {
      error?: string;
    };
    if (!resp.ok) {
      throw new Error(body.error || `Memory extraction failed (${resp.status})`);
    }

    const createdItems: ContactMemoryRecord[] = [];
    for (const candidate of body.candidates) {
      if (candidate.duplicateDecision === 'duplicate') {
        continue;
      }
      const created = await createContactMemoryDoc(firebaseUser.uid, contact.id, {
        category: candidate.category,
        memoryTitle: candidate.memoryTitle,
        memoryContent: candidate.memoryContent,
        sourceEventIds: candidate.sourceEventIds,
        confidence: candidate.confidence,
        importance: candidate.importance,
        status: candidate.suggestedStatus,
        userApproved: candidate.suggestedStatus === 'approved',
        conflictWithMemoryId: candidate.conflictWithMemoryId,
        expirationAt: candidate.expirationAt,
      });
      createdItems.push(created);
    }

    if (createdItems.length > 0) {
      const nextMemories = [...createdItems, ...memories];
      setMemories(nextMemories);
      void syncCountsToBackend(contacts, nextMemories);
    }
    void fetchStatus(false);
    return body;
  };

  const handleGeneratePairingCode = async () => {
    if (!firebaseUser?.emailVerified) return;
    setGeneratingPairingCode(true);
    setCompanionActionError(null);
    try {
      const resp = await authedFetch('/api/devices/pairing-code', {
        method: 'POST',
      });
      const body = (await resp.json().catch(() => ({}))) as DevicePairingCodeResponse & {
        error?: string;
      };
      if (!resp.ok || !body.pairingCode) {
        throw new Error(body.error || `Failed to generate pairing code (${resp.status})`);
      }
      setPairingCode(body);
      const savedLog = await appendActivityLogDoc(firebaseUser.uid, {
        category: 'android',
        action: 'Android pairing code generated',
        detail: `Single-use 5-minute pairing code issued (expires ${body.expiresAt}).`,
        actor: 'Web Console',
      });
      setPersistedLogs((prev) => [savedLog, ...prev].slice(0, 80));
      void fetchStatus(false);
    } catch (err) {
      setCompanionActionError(
        err instanceof Error ? err.message : 'Unable to generate pairing code.',
      );
    } finally {
      setGeneratingPairingCode(false);
    }
  };

  const handleRevokeDevice = async (deviceId: string) => {
    if (!firebaseUser?.emailVerified) return;
    setRevokingDeviceId(deviceId);
    setCompanionActionError(null);
    try {
      const resp = await authedFetch(`/api/devices/${encodeURIComponent(deviceId)}/revoke`, {
        method: 'POST',
      });
      const body = (await resp.json().catch(() => ({}))) as {
        device?: DeviceSummary;
        status?: SystemStatusResponse;
        error?: string;
      };
      if (!resp.ok && resp.status !== 404) {
        throw new Error(body.error || `Failed to revoke device (${resp.status})`);
      }

      await revokeDeviceDoc(firebaseUser.uid, deviceId);
      const revokedAtIso = new Date().toISOString();
      const nextDevices = devices.map((d) =>
        d.id === deviceId
          ? {
              ...d,
              status: 'revoked' as const,
              listenerActive: false,
              revokedAt: body.device?.revokedAt ?? revokedAtIso,
            }
          : d,
      );
      setDevices(nextDevices);

      const savedLog = await appendActivityLogDoc(firebaseUser.uid, {
        category: 'security',
        action: 'Device permanently revoked',
        detail: `Device ${deviceId} revoked from companion access.`,
        actor: 'Web Console',
      });
      const nextLogs = [savedLog, ...persistedLogs].slice(0, 80);
      setPersistedLogs(nextLogs);

      if (body.status) {
        applyServerStatus(body.status, nextLogs);
      } else {
        await authedFetch('/api/preferences/sync', {
          method: 'POST',
          headers: { 'Content-Type': 'application/json' },
          body: JSON.stringify({ devices: nextDevices }),
        });
        void fetchStatus(false);
      }
    } catch (err) {
      setCompanionActionError(
        err instanceof Error ? err.message : 'Unable to revoke device.',
      );
    } finally {
      setRevokingDeviceId(null);
    }
  };

  const handleRefreshCompanionState = async () => {
    if (!firebaseUser?.emailVerified) return;
    setCompanionActionError(null);
    try {
      const [fsDevices, fsNotifs, srvDevResp, srvNotifResp] = await Promise.all([
        loadUserDevices(firebaseUser.uid),
        loadUserNotificationEvents(firebaseUser.uid),
        authedFetch('/api/devices').catch(() => null),
        authedFetch('/api/notifications?limit=60').catch(() => null),
      ]);

      const mergedDevicesMap = new Map<string, DeviceSummary>();
      for (const d of fsDevices) mergedDevicesMap.set(d.id, d);
      if (srvDevResp && srvDevResp.ok) {
        const srvJson = (await srvDevResp.json().catch(() => ({}))) as {
          devices?: DeviceSummary[];
        };
        if (Array.isArray(srvJson.devices)) {
          for (const d of srvJson.devices) {
            const existing = mergedDevicesMap.get(d.id);
            if (!existing || new Date(d.lastSeenAt).getTime() >= new Date(existing.lastSeenAt).getTime()) {
              mergedDevicesMap.set(d.id, d);
            }
          }
        }
      }
      const nextDevices = Array.from(mergedDevicesMap.values());
      setDevices(nextDevices);

      const mergedNotifsMap = new Map<string, WhatsAppNotificationEvent>();
      for (const n of fsNotifs) mergedNotifsMap.set(n.dedupKey || n.id, n);
      if (srvNotifResp && srvNotifResp.ok) {
        const srvNotifJson = (await srvNotifResp.json().catch(() => ({}))) as {
          notifications?: WhatsAppNotificationEvent[];
        };
        if (Array.isArray(srvNotifJson.notifications)) {
          for (const n of srvNotifJson.notifications) {
            mergedNotifsMap.set(n.dedupKey || n.id, n);
          }
        }
      }
      setNotifications(
        Array.from(mergedNotifsMap.values()).sort(
          (a, b) => new Date(b.receivedAt).getTime() - new Date(a.receivedAt).getTime(),
        ),
      );

      await fetchStatus(true);
    } catch (err) {
      setCompanionActionError(
        err instanceof Error ? err.message : 'Unable to refresh companion telemetry.',
      );
    }
  };

  const handleClearNotifications = async () => {
    if (!firebaseUser?.emailVerified) return;
    setClearingNotifications(true);
    setCompanionActionError(null);
    try {
      const resp = await authedFetch('/api/notifications', { method: 'DELETE' });
      const body = (await resp.json().catch(() => ({}))) as {
        status?: SystemStatusResponse;
        error?: string;
      };
      if (!resp.ok) {
        throw new Error(body.error || `Failed to clear notifications (${resp.status})`);
      }
      await clearUserNotificationEventsDoc(firebaseUser.uid);
      setNotifications([]);

      const savedLog = await appendActivityLogDoc(firebaseUser.uid, {
        category: 'android',
        action: 'Cleared synced WhatsApp notifications',
        detail: 'Removed synced notification previews from web & backend buffer.',
        actor: 'Web Console',
      });
      const nextLogs = [savedLog, ...persistedLogs].slice(0, 80);
      setPersistedLogs(nextLogs);
      if (body.status) {
        applyServerStatus(body.status, nextLogs);
      } else {
        void fetchStatus(false);
      }
    } catch (err) {
      setCompanionActionError(
        err instanceof Error ? err.message : 'Unable to clear notifications.',
      );
    } finally {
      setClearingNotifications(false);
    }
  };

  const handleDeleteActivityLog = async (logId: string): Promise<void> => {
    if (!firebaseUser?.emailVerified) {
      throw new Error('Verified Firebase session required.');
    }
    const cleanId = safeTrim(logId);
    if (!cleanId) {
      throw new Error('Invalid activity log ID.');
    }
    const resp = await authedFetch(`/api/activity-history/${encodeURIComponent(cleanId)}`, {
      method: 'DELETE',
    });
    const body = (await resp.json().catch(() => ({}))) as {
      activityLogs?: ActivityLogEntry[];
      error?: string;
    };
    if (!resp.ok) {
      throw new Error(body.error || `Failed to delete activity log (${resp.status})`);
    }

    await deleteActivityLogDoc(firebaseUser.uid, cleanId);

    deletedActivityIdsRef.current.add(cleanId);
    const nextPersisted = persistedLogs.filter((entry) => entry.id !== cleanId);
    setPersistedLogs(nextPersisted);
    if (status) {
      applyServerStatus(
        {
          ...status,
          activityLogs: Array.isArray(body.activityLogs)
            ? body.activityLogs
            : status.activityLogs.filter((entry) => entry.id !== cleanId),
        },
        nextPersisted,
      );
    }
  };

  const handleDeleteActivityLogsBatch = async (logIds: string[]): Promise<number> => {
    if (!firebaseUser?.emailVerified) {
      throw new Error('Verified Firebase session required.');
    }
    const cleanIds = Array.from(new Set(logIds.map((id) => safeTrim(id)).filter(Boolean)));
    if (cleanIds.length === 0) {
      throw new Error('Select at least one history entry to delete.');
    }

    const resp = await authedFetch('/api/activity-history/delete-batch', {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({ logIds: cleanIds }),
    });
    const body = (await resp.json().catch(() => ({}))) as {
      activityLogs?: ActivityLogEntry[];
      deletedCount?: number;
      error?: string;
    };
    if (!resp.ok) {
      throw new Error(body.error || `Failed to delete selected logs (${resp.status})`);
    }

    await deleteActivityLogsBatchDoc(firebaseUser.uid, cleanIds);

    const idSet = new Set(cleanIds);
    for (const id of cleanIds) {
      deletedActivityIdsRef.current.add(id);
    }
    const nextPersisted = persistedLogs.filter((entry) => !idSet.has(entry.id));
    setPersistedLogs(nextPersisted);
    if (status) {
      applyServerStatus(
        {
          ...status,
          activityLogs: Array.isArray(body.activityLogs)
            ? body.activityLogs
            : status.activityLogs.filter((entry) => !idSet.has(entry.id)),
        },
        nextPersisted,
      );
    }
    return cleanIds.length;
  };

  const handleClearAllActivityLogs = async (): Promise<number> => {
    if (!firebaseUser?.emailVerified) {
      throw new Error('Verified Firebase session required.');
    }
    const knownIds = Array.from(
      new Set([
        ...persistedLogs.map((l) => l.id),
        ...(status?.activityLogs.map((l) => l.id) ?? []),
      ]),
    );
    const resp = await authedFetch('/api/activity-history', {
      method: 'DELETE',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({ confirmPermanent: true, knownIds }),
    });
    const body = (await resp.json().catch(() => ({}))) as {
      clearedBeforeIso?: string;
      error?: string;
    };
    if (!resp.ok) {
      throw new Error(body.error || `Failed to clear activity history (${resp.status})`);
    }

    const firestoreDeleted = await clearAllUserActivityLogsDoc(firebaseUser.uid);

    for (const id of knownIds) {
      deletedActivityIdsRef.current.add(id);
    }
    activityClearedBeforeRef.current = body.clearedBeforeIso ?? new Date().toISOString();
    setPersistedLogs([]);
    if (status) {
      applyServerStatus(
        {
          ...status,
          activityLogs: [],
        },
        [],
      );
    }
    return Math.max(knownIds.length, firestoreDeleted);
  };

  const handleProcessCommEvents = async (input: {
    events: Array<Record<string, unknown>>;
    useAi: boolean;
  }): Promise<{ processedCount: number; duplicatesSkipped: number; error?: string }> => {
    if (!firebaseUser?.emailVerified) {
      throw new Error('Verified Firebase session required.');
    }
    const resp = await authedFetch('/api/intelligence/events/process', {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({
        events: input.events,
        useAi: input.useAi,
        memoryScope: { contacts, memories },
      }),
    });
    const body = (await resp.json().catch(() => ({}))) as {
      processed?: CommunicationEventRecord[];
      suggestionsCreated?: CommunicationSuggestionRecord[];
      automationExecutions?: AutomationExecutionRecord[];
      duplicatesSkipped?: number;
      error?: string;
    };
    if (!resp.ok) {
      throw new Error(body.error || `Event processing failed (${resp.status})`);
    }
    const processed = Array.isArray(body.processed) ? body.processed : [];
    const createdSuggestions = Array.isArray(body.suggestionsCreated)
      ? body.suggestionsCreated
      : [];
    const createdAutoExecs = Array.isArray(body.automationExecutions)
      ? body.automationExecutions
      : [];

    if (processed.length > 0) {
      setCommEvents((prev) => {
        const map = new Map<string, CommunicationEventRecord>();
        for (const ev of processed) map.set(ev.id, ev);
        for (const ev of prev) if (!map.has(ev.id)) map.set(ev.id, ev);
        return Array.from(map.values()).sort(
          (a, b) => new Date(b.receivedAt).getTime() - new Date(a.receivedAt).getTime(),
        );
      });
      await Promise.all(
        processed.map((ev) => saveCommunicationEventDoc(firebaseUser.uid, ev).catch(() => {})),
      );
    }

    if (createdSuggestions.length > 0) {
      setCommSuggestions((prev) => [...createdSuggestions, ...prev]);
      await Promise.all(
        createdSuggestions.map((s) =>
          saveCommunicationSuggestionDoc(firebaseUser.uid, s).catch(() => {}),
        ),
      );
    }

    if (createdAutoExecs.length > 0) {
      setAutomationExecutions((prev) => [...createdAutoExecs, ...prev].slice(0, 150));
      const [tasksRes, remRes, autoRes, intelRes] = await Promise.all([
        authedFetch('/api/tasks').catch(() => null),
        authedFetch('/api/reminders').catch(() => null),
        authedFetch('/api/automations').catch(() => null),
        authedFetch('/api/intelligence/events?limit=100').catch(() => null),
      ]);
      if (tasksRes?.ok) {
        const tJson = (await tasksRes.json().catch(() => ({}))) as { tasks?: TaskRecord[] };
        if (Array.isArray(tJson.tasks)) {
          setTasks(tJson.tasks);
          void Promise.all(tJson.tasks.slice(0, 10).map((t) => saveTaskDoc(firebaseUser.uid, t).catch(() => {})));
        }
      }
      if (remRes?.ok) {
        const rJson = (await remRes.json().catch(() => ({}))) as { reminders?: ReminderRecord[] };
        if (Array.isArray(rJson.reminders)) {
          setReminders(rJson.reminders);
          void Promise.all(rJson.reminders.slice(0, 10).map((r) => saveReminderDoc(firebaseUser.uid, r).catch(() => {})));
        }
      }
      if (autoRes?.ok) {
        const aJson = (await autoRes.json().catch(() => ({}))) as { rules?: AutomationRuleRecord[] };
        if (Array.isArray(aJson.rules)) {
          setAutomationRules(aJson.rules);
          await Promise.all(aJson.rules.map((r) => saveAutomationRuleDoc(firebaseUser.uid, r).catch(() => {})));
        }
      }
      void Promise.all(
        createdAutoExecs.map((ex) => appendAutomationExecutionDoc(firebaseUser.uid, ex).catch(() => {})),
      );
      if (intelRes?.ok) {
        const iJson = (await intelRes.json().catch(() => ({}))) as { drafts?: SmartReplyDraftRecord[] };
        if (Array.isArray(iJson.drafts)) {
          setCommDrafts(iJson.drafts);
          void Promise.all(iJson.drafts.slice(0, 10).map((d) => saveSmartReplyDraftDoc(firebaseUser.uid, d).catch(() => {})));
        }
      }
    }

    void fetchStatus(false);
    return {
      processedCount: processed.length,
      duplicatesSkipped: body.duplicatesSkipped ?? 0,
    };
  };

  const handleUpdateCommEventStatus = async (
    eventId: string,
    responseStatus: CommunicationResponseStatus,
  ) => {
    if (!firebaseUser?.emailVerified) return;
    const resp = await authedFetch(
      `/api/intelligence/events/${encodeURIComponent(eventId)}/status`,
      {
        method: 'PATCH',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({ responseStatus }),
      },
    );
    const body = (await resp.json().catch(() => ({}))) as {
      event?: CommunicationEventRecord;
      error?: string;
    };
    if (!resp.ok || !body.event) {
      throw new Error(body.error || `Failed to update status (${resp.status})`);
    }
    const updatedEv = body.event;
    setCommEvents((prev) => prev.map((e) => (e.id === eventId ? updatedEv : e)));
    void saveCommunicationEventDoc(firebaseUser.uid, updatedEv).catch(() => {});
    void fetchStatus(false);
  };

  const handleMapCommSender = async (input: {
    senderName: string;
    senderPhone: string | null;
    contactId: string | null;
    status: 'confirmed' | 'ignored';
  }) => {
    if (!firebaseUser?.emailVerified) return;
    const matchedContact = contacts.find((c) => c.id === input.contactId);
    const resp = await authedFetch('/api/intelligence/contacts/map', {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({
        senderName: input.senderName,
        senderPhone: input.senderPhone,
        contactId: input.contactId,
        contactName: matchedContact?.displayName ?? null,
        status: input.status,
        memoryScope: { contacts, memories },
      }),
    });
    const body = (await resp.json().catch(() => ({}))) as {
      mapping?: ContactMappingRecord;
      updatedEvents?: CommunicationEventRecord[];
      error?: string;
    };
    if (!resp.ok || !body.mapping) {
      throw new Error(body.error || `Contact mapping failed (${resp.status})`);
    }
    const savedMapping = body.mapping;
    setContactMappings((prev) => [
      savedMapping,
      ...prev.filter((m) => m.id !== savedMapping.id),
    ]);
    void saveContactMappingDoc(firebaseUser.uid, savedMapping).catch(() => {});

    const updatedEvents = Array.isArray(body.updatedEvents) ? body.updatedEvents : [];
    if (updatedEvents.length > 0) {
      const byId = new Map(updatedEvents.map((e) => [e.id, e]));
      setCommEvents((prev) => prev.map((e) => byId.get(e.id) ?? e));
      await Promise.all(
        updatedEvents.map((ev) => saveCommunicationEventDoc(firebaseUser.uid, ev).catch(() => {})),
      );
    }
    void fetchStatus(false);
  };

  const handleGenerateSmartDraft = async (input: {
    eventId: string;
    tone: SmartReplyTone;
    language: 'auto' | SmartReplyLanguage;
    customInstruction?: string;
  }): Promise<SmartReplyDraftRecord> => {
    if (!firebaseUser?.emailVerified) {
      throw new Error('Verified Firebase session required.');
    }
    const resp = await authedFetch('/api/intelligence/drafts', {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({
        ...input,
        memoryScope: { contacts, memories },
      }),
    });
    const body = (await resp.json().catch(() => ({}))) as {
      draft?: SmartReplyDraftRecord;
      error?: string;
    };
    if (!resp.ok || !body.draft) {
      throw new Error(body.error || `Smart reply failed (${resp.status})`);
    }
    const created = body.draft;
    setCommDrafts((prev) => [created, ...prev.filter((d) => d.id !== created.id)]);
    setCommEvents((prev) =>
      prev.map((e) =>
        e.id === created.communicationEventId && e.responseStatus === 'needs_response'
          ? { ...e, responseStatus: 'draft_prepared', updatedAt: new Date().toISOString() }
          : e,
      ),
    );
    void saveSmartReplyDraftDoc(firebaseUser.uid, created).catch(() => {});
    const targetEv = commEvents.find((e) => e.id === created.communicationEventId);
    if (targetEv) {
      void saveCommunicationEventDoc(firebaseUser.uid, {
        ...targetEv,
        responseStatus:
          targetEv.responseStatus === 'needs_response'
            ? 'draft_prepared'
            : targetEv.responseStatus,
      }).catch(() => {});
    }
    void fetchStatus(false);
    return created;
  };

  const handleSmartDraftAction = async (input: {
    draftId: string;
    action:
      | 'edit'
      | 'save'
      | 'waiting_approval'
      | 'approve'
      | 'sent_remote_input'
      | 'opened_intent'
      | 'reject';
    editedText?: string;
  }) => {
    if (!firebaseUser?.emailVerified) return;
    const resp = await authedFetch(
      `/api/intelligence/drafts/${encodeURIComponent(input.draftId)}/action`,
      {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({
          action: input.action,
          editedText: input.editedText,
        }),
      },
    );
    const body = (await resp.json().catch(() => ({}))) as {
      draft?: SmartReplyDraftRecord;
      event?: CommunicationEventRecord | null;
      error?: string;
    };
    if (!resp.ok || !body.draft) {
      throw new Error(body.error || `Draft update failed (${resp.status})`);
    }
    const updatedDraft = body.draft;
    setCommDrafts((prev) => prev.map((d) => (d.id === updatedDraft.id ? updatedDraft : d)));
    void saveSmartReplyDraftDoc(firebaseUser.uid, updatedDraft).catch(() => {});
    if (body.event) {
      const updatedEv = body.event;
      setCommEvents((prev) => prev.map((e) => (e.id === updatedEv.id ? updatedEv : e)));
      void saveCommunicationEventDoc(firebaseUser.uid, updatedEv).catch(() => {});
    }
    void fetchStatus(false);
  };

  const handleDecideCommSuggestion = async (
    suggestionId: string,
    decision: 'approved' | 'dismissed',
  ) => {
    if (!firebaseUser?.emailVerified) return;
    const resp = await authedFetch(
      `/api/intelligence/suggestions/${encodeURIComponent(suggestionId)}/decision`,
      {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({ decision }),
      },
    );
    const body = (await resp.json().catch(() => ({}))) as {
      suggestion?: CommunicationSuggestionRecord;
      error?: string;
    };
    if (!resp.ok || !body.suggestion) {
      throw new Error(body.error || `Suggestion update failed (${resp.status})`);
    }
    const updatedSug = body.suggestion;
    setCommSuggestions((prev) =>
      prev.map((s) => (s.id === updatedSug.id ? updatedSug : s)),
    );
    void saveCommunicationSuggestionDoc(firebaseUser.uid, updatedSug).catch(() => {});
    void fetchStatus(false);
  };

  const handleGenerateCommSummary = async (input: {
    scope: CommunicationSummaryScope;
    contactId?: string;
    eventId?: string;
    language: 'auto' | SmartReplyLanguage;
  }): Promise<CommunicationSummaryRecord> => {
    if (!firebaseUser?.emailVerified) {
      throw new Error('Verified Firebase session required.');
    }
    const targetContact = contacts.find((c) => c.id === input.contactId);
    const resp = await authedFetch('/api/intelligence/summaries', {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({
        ...input,
        contactName: targetContact?.displayName,
      }),
    });
    const body = (await resp.json().catch(() => ({}))) as {
      summary?: CommunicationSummaryRecord;
      error?: string;
    };
    if (!resp.ok || !body.summary) {
      throw new Error(body.error || `Summary generation failed (${resp.status})`);
    }
    const createdSum = body.summary;
    setCommSummaries((prev) => [createdSum, ...prev]);
    void saveCommunicationSummaryDoc(firebaseUser.uid, createdSum).catch(() => {});
    void fetchStatus(false);
    return createdSum;
  };

  // Phase 8 Handlers: Suggestion Conversion, Tasks CRUD, Smart Reminders, Browser Notification Bell & Automations
  const handleConvertCommSuggestion = async (
    suggestionId: string,
    targetType: 'task' | 'reminder',
  ) => {
    if (!firebaseUser?.emailVerified) return;
    const resp = await authedFetch(
      `/api/intelligence/suggestions/${encodeURIComponent(suggestionId)}/convert`,
      {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({
          targetType,
          timezone: detectClientTimezone(),
        }),
      },
    );
    const body = (await resp.json().catch(() => ({}))) as {
      suggestion?: CommunicationSuggestionRecord;
      createdType?: 'task' | 'reminder';
      task?: TaskRecord | null;
      reminder?: ReminderRecord | null;
      status?: SystemStatusResponse;
      error?: string;
    };
    if (!resp.ok || !body.suggestion) {
      throw new Error(body.error || `Suggestion conversion failed (${resp.status})`);
    }
    const updatedSug = body.suggestion;
    setCommSuggestions((prev) =>
      prev.map((s) => (s.id === updatedSug.id ? updatedSug : s)),
    );
    void saveCommunicationSuggestionDoc(firebaseUser.uid, updatedSug).catch(() => {});

    if (body.task) {
      const createdTask = body.task;
      setTasks((prev) => [createdTask, ...prev.filter((t) => t.id !== createdTask.id)]);
      void saveTaskDoc(firebaseUser.uid, createdTask).catch(() => {});
    }
    if (body.reminder) {
      const createdRem = body.reminder;
      setReminders((prev) => [createdRem, ...prev.filter((r) => r.id !== createdRem.id)]);
      void saveReminderDoc(firebaseUser.uid, createdRem).catch(() => {});
    }
    if (body.status) applyServerStatus(body.status);
    else void fetchStatus(false);
  };

  const handleRequestBrowserNotificationPermission = async (): Promise<
    NotificationPermission | 'unsupported'
  > => {
    if (typeof window === 'undefined' || !('Notification' in window)) {
      setNotificationPermission('unsupported');
      return 'unsupported';
    }
    const res = await Notification.requestPermission();
    setNotificationPermission(res);
    return res;
  };

  const deliverBrowserNotifications = useCallback(
    async (triggered: ReminderRecord[]) => {
      if (!firebaseUser?.emailVerified || triggered.length === 0) return;
      const perm = getBrowserNotificationPermission();
      setNotificationPermission(perm);

      let playedChime = false;
      for (const rem of triggered) {
        const triggerInstanceKey = `${rem.id}:${rem.lastTriggeredAt ?? rem.nextTriggerAt}`;
        if (notifiedReminderKeysRef.current.has(triggerInstanceKey)) continue;
        notifiedReminderKeysRef.current.add(triggerInstanceKey);

        if (!playedChime) {
          playSoftNotificationBell();
          playedChime = true;
        }

        let nextDeliveryStatus: ReminderRecord['deliveryStatus'] = 'permission_blocked';
        if (perm === 'granted' && typeof window !== 'undefined' && 'Notification' in window) {
          try {
            new Notification(rem.title, {
              body: rem.message || `Scheduled for ${rem.scheduledDate} ${rem.scheduledTime}`,
              tag: rem.dedupKey || rem.id,
            });
            nextDeliveryStatus = 'delivered';
          } catch {
            nextDeliveryStatus = 'permission_blocked';
          }
        }

        const deliveryResp = await authedFetch(
          `/api/reminders/${encodeURIComponent(rem.id)}/delivery-status`,
          {
            method: 'POST',
            headers: { 'Content-Type': 'application/json' },
            body: JSON.stringify({ deliveryStatus: nextDeliveryStatus }),
          },
        ).catch(() => null);
        if (deliveryResp?.ok) {
          const dJson = (await deliveryResp.json().catch(() => ({}))) as {
            reminder?: ReminderRecord;
          };
          if (dJson.reminder) {
            const finalRem = dJson.reminder;
            setReminders((prev) => prev.map((r) => (r.id === finalRem.id ? finalRem : r)));
            void saveReminderDoc(firebaseUser.uid, finalRem).catch(() => {});
            continue;
          }
        }
        void saveReminderDoc(firebaseUser.uid, rem).catch(() => {});
      }
    },
    [authedFetch, firebaseUser?.emailVerified, firebaseUser?.uid],
  );

  const handleReconcileReminders = useCallback(async () => {
    if (!firebaseUser?.emailVerified || status?.emergencyPause) return;
    const perm = getBrowserNotificationPermission();
    setNotificationPermission(perm);
    const resp = await authedFetch('/api/reminders/reconcile', {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({ permissionGranted: perm === 'granted' }),
    });
    if (!resp.ok) return;
    const body = (await resp.json().catch(() => ({}))) as {
      triggeredReminders?: ReminderRecord[];
      reminders?: ReminderRecord[];
      status?: SystemStatusResponse;
    };
    if (Array.isArray(body.reminders)) {
      setReminders(body.reminders);
    }
    if (Array.isArray(body.triggeredReminders) && body.triggeredReminders.length > 0) {
      await deliverBrowserNotifications(body.triggeredReminders);
    }
    if (body.status) applyServerStatus(body.status);
  }, [applyServerStatus, authedFetch, deliverBrowserNotifications, firebaseUser?.emailVerified, status?.emergencyPause]);

  useEffect(() => {
    if (!firebaseUser?.emailVerified || !status || status.emergencyPause) return;
    const timer = window.setInterval(() => {
      void handleReconcileReminders().catch(() => {});
    }, 30_000);
    return () => window.clearInterval(timer);
  }, [firebaseUser?.emailVerified, handleReconcileReminders, status]);

  const handleCreateTask = async (input: {
    title: string;
    description?: string;
    priority: TaskPriority;
    category: TaskCategory;
    dueDate?: string | null;
    dueTime?: string | null;
    timezone: string;
    recurrence: TaskRecurrence;
    repeatIntervalDays?: number | null;
    scheduleText?: string;
    contactId?: string | null;
    contactName?: string | null;
  }) => {
    if (!firebaseUser?.emailVerified) return;
    const resp = await authedFetch('/api/tasks', {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify(input),
    });
    const body = (await resp.json().catch(() => ({}))) as {
      task?: TaskRecord;
      status?: SystemStatusResponse;
      error?: string;
    };
    if (!resp.ok || !body.task) {
      throw new Error(body.error || `Create task failed (${resp.status})`);
    }
    const created = body.task;
    setTasks((prev) => [created, ...prev.filter((t) => t.id !== created.id)]);
    void saveTaskDoc(firebaseUser.uid, created).catch(() => {});
    if (body.status) applyServerStatus(body.status);
  };

  const handleUpdateTask = async (
    taskId: string,
    patch: {
      title?: string;
      description?: string;
      priority?: TaskPriority;
      category?: TaskCategory;
      status?: TaskStatus;
      dueDate?: string | null;
      dueTime?: string | null;
      timezone?: string;
      recurrence?: TaskRecurrence;
      repeatIntervalDays?: number | null;
      contactId?: string | null;
      contactName?: string | null;
    },
  ) => {
    if (!firebaseUser?.emailVerified) return;
    const resp = await authedFetch(`/api/tasks/${encodeURIComponent(taskId)}`, {
      method: 'PATCH',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify(patch),
    });
    const body = (await resp.json().catch(() => ({}))) as {
      task?: TaskRecord;
      status?: SystemStatusResponse;
      error?: string;
    };
    if (!resp.ok || !body.task) {
      throw new Error(body.error || `Update task failed (${resp.status})`);
    }
    const updated = body.task;
    setTasks((prev) => prev.map((t) => (t.id === updated.id ? updated : t)));
    void saveTaskDoc(firebaseUser.uid, updated).catch(() => {});
    if (body.status) applyServerStatus(body.status);
  };

  const handleCompleteTask = async (taskId: string) => {
    if (!firebaseUser?.emailVerified) return;
    const resp = await authedFetch(`/api/tasks/${encodeURIComponent(taskId)}/complete`, {
      method: 'POST',
    });
    const body = (await resp.json().catch(() => ({}))) as {
      completedTask?: TaskRecord;
      nextOccurrence?: TaskRecord | null;
      status?: SystemStatusResponse;
      error?: string;
    };
    if (!resp.ok || !body.completedTask) {
      throw new Error(body.error || `Complete task failed (${resp.status})`);
    }
    const completed = body.completedTask;
    const nextOcc = body.nextOccurrence ?? null;
    setTasks((prev) => {
      const mapped = prev.map((t) => (t.id === completed.id ? completed : t));
      return nextOcc ? [nextOcc, ...mapped.filter((t) => t.id !== nextOcc.id)] : mapped;
    });
    void saveTaskDoc(firebaseUser.uid, completed).catch(() => {});
    if (nextOcc) {
      void saveTaskDoc(firebaseUser.uid, nextOcc).catch(() => {});
    }
    if (body.status) applyServerStatus(body.status);
  };

  const handleDeleteTask = async (taskId: string) => {
    if (!firebaseUser?.emailVerified) return;
    const resp = await authedFetch(`/api/tasks/${encodeURIComponent(taskId)}`, {
      method: 'DELETE',
    });
    const body = (await resp.json().catch(() => ({}))) as {
      status?: SystemStatusResponse;
      error?: string;
    };
    if (!resp.ok && resp.status !== 404) {
      throw new Error(body.error || `Delete task failed (${resp.status})`);
    }
    setTasks((prev) => prev.filter((t) => t.id !== taskId));
    void deleteTaskDoc(firebaseUser.uid, taskId).catch(() => {});
    if (body.status) applyServerStatus(body.status);
  };

  const handleCreateReminder = async (input: {
    title: string;
    message?: string;
    scheduledDate?: string;
    scheduledTime?: string;
    timezone: string;
    recurrence: ReminderRecurrence;
    repeatIntervalDays?: number | null;
    scheduleText?: string;
    contactId?: string | null;
    contactName?: string | null;
  }) => {
    if (!firebaseUser?.emailVerified) return;
    const resp = await authedFetch('/api/reminders', {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify(input),
    });
    const body = (await resp.json().catch(() => ({}))) as {
      reminder?: ReminderRecord;
      status?: SystemStatusResponse;
      error?: string;
    };
    if (!resp.ok || !body.reminder) {
      throw new Error(body.error || `Schedule reminder failed (${resp.status})`);
    }
    const created = body.reminder;
    setReminders((prev) => [created, ...prev.filter((r) => r.id !== created.id)]);
    void saveReminderDoc(firebaseUser.uid, created).catch(() => {});
    if (body.status) applyServerStatus(body.status);
  };

  const handleSnoozeReminder = async (reminderId: string, minutes: number) => {
    if (!firebaseUser?.emailVerified) return;
    const resp = await authedFetch(`/api/reminders/${encodeURIComponent(reminderId)}/snooze`, {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({ minutes }),
    });
    const body = (await resp.json().catch(() => ({}))) as {
      reminder?: ReminderRecord;
      status?: SystemStatusResponse;
      error?: string;
    };
    if (!resp.ok || !body.reminder) {
      throw new Error(body.error || `Snooze failed (${resp.status})`);
    }
    const updated = body.reminder;
    setReminders((prev) => prev.map((r) => (r.id === updated.id ? updated : r)));
    void saveReminderDoc(firebaseUser.uid, updated).catch(() => {});
    if (body.status) applyServerStatus(body.status);
  };

  const handleRescheduleReminder = async (
    reminderId: string,
    scheduledDate: string,
    scheduledTime: string,
    timezone: string,
  ) => {
    if (!firebaseUser?.emailVerified) return;
    const resp = await authedFetch(`/api/reminders/${encodeURIComponent(reminderId)}/reschedule`, {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({ scheduledDate, scheduledTime, timezone }),
    });
    const body = (await resp.json().catch(() => ({}))) as {
      reminder?: ReminderRecord;
      status?: SystemStatusResponse;
      error?: string;
    };
    if (!resp.ok || !body.reminder) {
      throw new Error(body.error || `Reschedule failed (${resp.status})`);
    }
    const updated = body.reminder;
    setReminders((prev) => prev.map((r) => (r.id === updated.id ? updated : r)));
    void saveReminderDoc(firebaseUser.uid, updated).catch(() => {});
    if (body.status) applyServerStatus(body.status);
  };

  const handleCompleteReminder = async (reminderId: string) => {
    if (!firebaseUser?.emailVerified) return;
    const resp = await authedFetch(`/api/reminders/${encodeURIComponent(reminderId)}/complete`, {
      method: 'POST',
    });
    const body = (await resp.json().catch(() => ({}))) as {
      completedReminder?: ReminderRecord;
      nextOccurrence?: ReminderRecord | null;
      status?: SystemStatusResponse;
      error?: string;
    };
    if (!resp.ok || !body.completedReminder) {
      throw new Error(body.error || `Complete reminder failed (${resp.status})`);
    }
    const completed = body.completedReminder;
    const nextOcc = body.nextOccurrence ?? null;
    setReminders((prev) => {
      const mapped = prev.map((r) => (r.id === completed.id ? completed : r));
      return nextOcc ? [nextOcc, ...mapped.filter((r) => r.id !== nextOcc.id)] : mapped;
    });
    void saveReminderDoc(firebaseUser.uid, completed).catch(() => {});
    if (nextOcc) {
      void saveReminderDoc(firebaseUser.uid, nextOcc).catch(() => {});
    }
    if (body.status) applyServerStatus(body.status);
  };

  const handleCancelReminder = async (reminderId: string) => {
    if (!firebaseUser?.emailVerified) return;
    const resp = await authedFetch(`/api/reminders/${encodeURIComponent(reminderId)}`, {
      method: 'PATCH',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({ status: 'cancelled' }),
    });
    const body = (await resp.json().catch(() => ({}))) as {
      reminder?: ReminderRecord;
      status?: SystemStatusResponse;
      error?: string;
    };
    if (!resp.ok || !body.reminder) {
      throw new Error(body.error || `Cancel reminder failed (${resp.status})`);
    }
    const updated = body.reminder;
    setReminders((prev) => prev.map((r) => (r.id === updated.id ? updated : r)));
    void saveReminderDoc(firebaseUser.uid, updated).catch(() => {});
    if (body.status) applyServerStatus(body.status);
  };

  const handleDeleteReminder = async (reminderId: string) => {
    if (!firebaseUser?.emailVerified) return;
    const resp = await authedFetch(`/api/reminders/${encodeURIComponent(reminderId)}`, {
      method: 'DELETE',
    });
    const body = (await resp.json().catch(() => ({}))) as {
      status?: SystemStatusResponse;
      error?: string;
    };
    if (!resp.ok && resp.status !== 404) {
      throw new Error(body.error || `Delete reminder failed (${resp.status})`);
    }
    setReminders((prev) => prev.filter((r) => r.id !== reminderId));
    void deleteReminderDoc(firebaseUser.uid, reminderId).catch(() => {});
    if (body.status) applyServerStatus(body.status);
  };

  const handleCreateAutomationRule = async (input: Record<string, unknown>) => {
    if (!firebaseUser?.emailVerified) return;
    const resp = await authedFetch('/api/automations', {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify(input),
    });
    const body = (await resp.json().catch(() => ({}))) as {
      rule?: AutomationRuleRecord;
      status?: SystemStatusResponse;
      error?: string;
    };
    if (!resp.ok || !body.rule) {
      throw new Error(body.error || `Create rule failed (${resp.status})`);
    }
    const created = body.rule;
    setAutomationRules((prev) => [created, ...prev.filter((r) => r.id !== created.id)]);
    void saveAutomationRuleDoc(firebaseUser.uid, created).catch(() => {});
    if (body.status) applyServerStatus(body.status);
  };

  const handleUpdateAutomationRule = async (
    ruleId: string,
    patch: Record<string, unknown>,
  ) => {
    if (!firebaseUser?.emailVerified) return;
    const resp = await authedFetch(`/api/automations/${encodeURIComponent(ruleId)}`, {
      method: 'PATCH',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify(patch),
    });
    const body = (await resp.json().catch(() => ({}))) as {
      rule?: AutomationRuleRecord;
      status?: SystemStatusResponse;
      error?: string;
    };
    if (!resp.ok || !body.rule) {
      throw new Error(body.error || `Update rule failed (${resp.status})`);
    }
    const updated = body.rule;
    setAutomationRules((prev) => prev.map((r) => (r.id === updated.id ? updated : r)));
    void saveAutomationRuleDoc(firebaseUser.uid, updated).catch(() => {});
    if (body.status) applyServerStatus(body.status);
  };

  const handleToggleAutomationRule = async (ruleId: string, enabled: boolean) => {
    if (!firebaseUser?.emailVerified) return;
    const resp = await authedFetch(`/api/automations/${encodeURIComponent(ruleId)}/toggle`, {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({ enabled }),
    });
    const body = (await resp.json().catch(() => ({}))) as {
      rule?: AutomationRuleRecord;
      status?: SystemStatusResponse;
      error?: string;
    };
    if (!resp.ok || !body.rule) {
      throw new Error(body.error || `Toggle rule failed (${resp.status})`);
    }
    const updated = body.rule;
    setAutomationRules((prev) => prev.map((r) => (r.id === updated.id ? updated : r)));
    void saveAutomationRuleDoc(firebaseUser.uid, updated).catch(() => {});
    if (body.status) applyServerStatus(body.status);
  };

  const handleRunAutomationRule = async (ruleId: string) => {
    if (!firebaseUser?.emailVerified) return;
    const resp = await authedFetch(`/api/automations/${encodeURIComponent(ruleId)}/run`, {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({}),
    });
    const body = (await resp.json().catch(() => ({}))) as {
      execution?: AutomationExecutionRecord;
      rules?: AutomationRuleRecord[];
      executions?: AutomationExecutionRecord[];
      status?: SystemStatusResponse;
      error?: string;
    };
    if (!resp.ok) {
      throw new Error(body.error || `Run rule failed (${resp.status})`);
    }
    if (Array.isArray(body.rules)) {
      setAutomationRules(body.rules);
      await Promise.all(
        body.rules.map((r) => saveAutomationRuleDoc(firebaseUser.uid, r).catch(() => {})),
      );
    }
    if (Array.isArray(body.executions)) {
      setAutomationExecutions(body.executions);
    } else if (body.execution) {
      setAutomationExecutions((prev) => [body.execution!, ...prev].slice(0, 150));
    }
    if (body.execution) {
      void appendAutomationExecutionDoc(firebaseUser.uid, body.execution).catch(() => {});
    }
    const [tasksRes, remRes, intelRes] = await Promise.all([
      authedFetch('/api/tasks').catch(() => null),
      authedFetch('/api/reminders').catch(() => null),
      authedFetch('/api/intelligence/events?limit=100').catch(() => null),
    ]);
    if (tasksRes?.ok) {
      const tJson = (await tasksRes.json().catch(() => ({}))) as { tasks?: TaskRecord[] };
      if (Array.isArray(tJson.tasks)) {
        setTasks(tJson.tasks);
        void Promise.all(tJson.tasks.slice(0, 10).map((t) => saveTaskDoc(firebaseUser.uid, t).catch(() => {})));
      }
    }
    if (remRes?.ok) {
      const rJson = (await remRes.json().catch(() => ({}))) as { reminders?: ReminderRecord[] };
      if (Array.isArray(rJson.reminders)) {
        setReminders(rJson.reminders);
        void Promise.all(rJson.reminders.slice(0, 10).map((r) => saveReminderDoc(firebaseUser.uid, r).catch(() => {})));
      }
    }
    if (intelRes?.ok) {
      const iJson = (await intelRes.json().catch(() => ({}))) as { drafts?: SmartReplyDraftRecord[] };
      if (Array.isArray(iJson.drafts)) {
        setCommDrafts(iJson.drafts);
        void Promise.all(iJson.drafts.slice(0, 10).map((d) => saveSmartReplyDraftDoc(firebaseUser.uid, d).catch(() => {})));
      }
    }
    if (body.status) applyServerStatus(body.status);
  };

  const handleDeleteAutomationRule = async (ruleId: string) => {
    if (!firebaseUser?.emailVerified) return;
    const resp = await authedFetch(`/api/automations/${encodeURIComponent(ruleId)}`, {
      method: 'DELETE',
    });
    const body = (await resp.json().catch(() => ({}))) as {
      status?: SystemStatusResponse;
      error?: string;
    };
    if (!resp.ok && resp.status !== 404) {
      throw new Error(body.error || `Delete rule failed (${resp.status})`);
    }
    setAutomationRules((prev) => prev.filter((r) => r.id !== ruleId));
    void deleteAutomationRuleDoc(firebaseUser.uid, ruleId).catch(() => {});
    if (body.status) applyServerStatus(body.status);
  };

  useEffect(() => {
    if (
      activeSection !== 'automation' ||
      !firebaseUser?.emailVerified ||
      status?.emergencyPause === true
    ) return;

    let cancelled = false;
    void (async () => {
      try {
        const reconcile = await authedFetch('/api/automations/reconcile', { method: 'POST' });
        if (!reconcile.ok || cancelled) return;
        const [automationResp, tasksResp, remindersResp] = await Promise.all([
          authedFetch('/api/automations'),
          authedFetch('/api/tasks'),
          authedFetch('/api/reminders'),
        ]);
        if (cancelled) return;
        if (automationResp.ok) {
          const data = (await automationResp.json().catch(() => ({}))) as {
            rules?: AutomationRuleRecord[];
            executions?: AutomationExecutionRecord[];
          };
          if (Array.isArray(data.rules)) setAutomationRules(data.rules);
          if (Array.isArray(data.executions)) setAutomationExecutions(data.executions);
        }
        if (tasksResp.ok) {
          const data = (await tasksResp.json().catch(() => ({}))) as { tasks?: TaskRecord[] };
          if (Array.isArray(data.tasks)) setTasks(data.tasks);
        }
        if (remindersResp.ok) {
          const data = (await remindersResp.json().catch(() => ({}))) as { reminders?: ReminderRecord[] };
          if (Array.isArray(data.reminders)) setReminders(data.reminders);
        }
      } catch {
        // Scheduled reconciliation is best-effort on view entry; manual controls remain available.
      }
    })();
    return () => { cancelled = true; };
  }, [activeSection, firebaseUser?.uid, firebaseUser?.emailVerified, status?.emergencyPause]);

  const taskStats = computeLocalTaskStats(tasks);
  const plannerDashboard = computeLocalPlannerDashboard(
    tasks,
    reminders,
    automationRules,
    automationExecutions,
    plannerAiInsights,
    status?.emergencyPause ?? false,
  );

  const commMetrics =
    commEvents.length > 0 || commSuggestions.length > 0
      ? computeLocalCommMetrics(commEvents, commSuggestions)
      : DEFAULT_COMM_METRICS;

  const voiceControls = {
    micSupported: voice.micSupported,
    ttsSupported: voice.ttsSupported,
    micPermission: voice.micPermission,
    isRecording: voice.isRecording,
    isTranscribing: voice.isTranscribing,
    isSpeaking: voice.isSpeaking,
    playbackStatus: voice.playbackStatus,
    activeVoiceLabel: voice.activeVoiceLabel,
    audioLevel: voice.audioLevel,
    recordingSeconds: voice.recordingSeconds,
    voiceError: voice.voiceError,
    clearVoiceError: voice.clearVoiceError,
    availableVoices: voice.availableVoices,
    cloudVoices: voice.cloudVoices,
    cloudTtsAvailable: voice.cloudTtsAvailable,
    pakistaniUrduAccentNote: voice.pakistaniUrduAccentNote,
    hasUrduVoice: voice.hasUrduVoice,
    hasPakistaniUrduVoice: voice.hasPakistaniUrduVoice,
    lastSpokenText: voice.lastSpokenText,
    onStartRecording: voice.startRecording,
    onStopAndTranscribe: voice.stopAndTranscribe,
    onCancelRecording: voice.cancelRecording,
    onSpeakText: voice.speakText,
    onPreviewVoice: voice.previewVoice,
    onPauseSpeaking: voice.pauseSpeaking,
    onResumeSpeaking: voice.resumeSpeaking,
    onStopSpeaking: voice.stopSpeaking,
    onRepeatLast: voice.repeatLastResponse,
    onToggleSpokenMute: handleToggleSpokenMute,
    onRequestMicCheck: voice.requestMicrophoneCheck,
  };

  if (!authReady) {
    return (
      <div className="min-h-screen flex items-center justify-center lux-canvas p-6">
        <div className="max-w-sm w-full space-y-3 text-center">
          <div className="h-10 w-10 mx-auto rounded-xl bg-[var(--lux-primary)]/20 animate-pulse" />
          <p className="text-sm lux-muted">
            Initializing Firebase session...
          </p>
        </div>
      </div>
    );
  }

  if (!firebaseUser || !firebaseUser.emailVerified) {
    return (
      <AuthGate
        unverifiedUser={firebaseUser}
        onRefreshVerification={handleRefreshVerification}
        onAuthAudit={handleAuthAudit}
      />
    );
  }

  const authUserSummary: AuthSessionUser = {
    uid: firebaseUser.uid,
    email: firebaseUser.email,
    displayName: firebaseUser.displayName,
    emailVerified: firebaseUser.emailVerified,
  };

  const urgentEvents = commEvents.filter(
    (e) =>
      e.responseStatus !== 'responded' &&
      e.responseStatus !== 'dismissed' &&
      (e.priority === 'critical' || e.priority === 'high' || e.eventType === 'missed_call'),
  );

  const handleSelectSectionSafe = (nextSection: NavSectionId) => {
    if (nextSection !== 'security' && desktopPreviewPref !== null) {
      setDesktopPreviewPref(null);
    }
    setActiveSection(nextSection);
  };

  return (
    <div className="min-h-screen flex lux-canvas">
      <Sidebar
        activeSection={activeSection}
        onSelectSection={handleSelectSectionSafe}
        mobileOpen={mobileMenuOpen}
        onCloseMobile={() => setMobileMenuOpen(false)}
        emergencyPause={status?.emergencyPause ?? false}
      />

      <div className="flex-1 min-w-0 flex flex-col">
        <TopBar
          activeSection={activeSection}
          onOpenMobileMenu={() => setMobileMenuOpen(true)}
          theme={resolvedEffectiveDesktop.baseThemeId}
          onSelectTheme={(nextTheme) => void handleQuickSelectDesktopTheme(nextTheme)}
          desktopCustomActive={
            resolvedEffectiveDesktop.isCustomPreset ||
            resolvedEffectiveDesktop.hasColorOverrides
          }
          onOpenThemeSettings={() => handleSelectSectionSafe('security')}
          reducedMotion={reducedMotion}
          onToggleReducedMotion={() => void handleToggleReducedMotion()}
          emergencyPause={status?.emergencyPause ?? false}
          onToggleEmergencyPause={handleToggleEmergencyPause}
          pauseUpdating={pauseUpdating}
          onRefreshStatus={() => void fetchStatus(true)}
          isRefreshing={refreshing}
          userEmail={firebaseUser.email}
          onSignOut={() => void handleSignOut()}
        />

        <main className="flex-1 px-4 sm:px-6 lg:px-8 py-6 max-w-[1320px] w-full mx-auto">
          {error && (
            <div
              role="alert"
              className="mb-6 rounded-xl border lux-border lux-surface-elevated p-4 flex flex-col sm:flex-row sm:items-center justify-between gap-3"
            >
              <div className="flex items-center gap-2.5 text-sm" style={{ color: 'var(--lux-warning)' }}>
                <AlertTriangle className="h-4 w-4 shrink-0" />
                <span>Backend connection notice: {error}</span>
              </div>
              <button
                type="button"
                onClick={() => void fetchStatus(true)}
                className="inline-flex items-center gap-1.5 h-9 px-3 rounded-lg border lux-border text-xs font-medium lux-text hover:bg-[var(--lux-surface-interactive)] whitespace-nowrap shrink-0"
              >
                <RefreshCw className="h-3.5 w-3.5" />
                <span>Retry</span>
              </button>
            </div>
          )}

          {webDeviceRevoked && (
            <div
              role="alert"
              className="mb-6 rounded-xl border lux-border lux-surface-elevated p-4 flex items-center gap-2.5 text-sm"
              style={{ color: 'var(--lux-danger)' }}
            >
              <AlertTriangle className="h-4 w-4 shrink-0" />
              <span>
                This Web Console device record is marked revoked. Manage active devices under Android Device or Security.
              </span>
            </div>
          )}

          {loading ? (
            <div className="space-y-6" aria-label="Loading workspace status">
              <div className="grid grid-cols-1 md:grid-cols-2 xl:grid-cols-4 gap-4">
                {[0, 1, 2, 3].map((slot) => (
                  <div
                    key={slot}
                    className="h-40 rounded-xl border lux-border lux-surface animate-pulse"
                  />
                ))}
              </div>
              <div className="h-28 rounded-xl border lux-border lux-surface animate-pulse" />
            </div>
          ) : status ? (
            activeSection === 'dashboard' ? (
              <DashboardView
                status={status}
                onNavigate={handleSelectSectionSafe}
                onToggleEmergencyPause={handleToggleEmergencyPause}
                pauseUpdating={pauseUpdating}
                communicationMetrics={commMetrics}
                urgentEvents={urgentEvents}
                plannerDashboard={plannerDashboard}
                onCompleteTask={handleCompleteTask}
                onSnoozeReminder={handleSnoozeReminder}
                onCompleteReminder={handleCompleteReminder}
                reducedMotion={reducedMotion}
              />
            ) : (
              <SectionViews
                section={activeSection}
                status={status}
                authUser={authUserSummary}
                desktopThemePref={desktopThemePref}
                mobileThemePref={mobileThemePref}
                customThemes={customThemes}
                onPreviewDesktopTheme={setDesktopPreviewPref}
                onSaveDeviceTheme={handleSaveDeviceTheme}
                onSaveCustomTheme={handleSaveCustomTheme}
                onDeleteCustomTheme={handleDeleteCustomTheme}
                onResetAllThemeCustomizations={handleResetAllThemeCustomizations}
                onRestoreDefaultTwelveThemes={handleRestoreDefaultTwelveThemes}
                onImportThemeBundle={handleImportThemeBundle}
                devices={devices}
                notifications={notifications}
                pairingCode={pairingCode}
                generatingPairingCode={generatingPairingCode}
                revokingDeviceId={revokingDeviceId}
                clearingNotifications={clearingNotifications}
                companionActionError={companionActionError}
                onGeneratePairingCode={handleGeneratePairingCode}
                onRevokeDevice={handleRevokeDevice}
                onRefreshCompanion={handleRefreshCompanionState}
                onClearNotifications={handleClearNotifications}
                onDeleteActivityLog={handleDeleteActivityLog}
                onDeleteActivityLogsBatch={handleDeleteActivityLogsBatch}
                onClearAllActivityLogs={handleClearAllActivityLogs}
                onSignOut={() => void handleSignOut()}
                onNavigate={handleSelectSectionSafe}
                onToggleEmergencyPause={handleToggleEmergencyPause}
                pauseUpdating={pauseUpdating}
                onSaveVoicePreferences={handleSaveVoicePreferences}
                onSaveAiPreferences={handleSaveAiPreferences}
                onTestAiProvider={handleTestAiProvider}
                onResetSessionState={handleResetSessionState}
                chatMessages={chatMessages}
                onSendChatMessage={handleSendChatMessage}
                onClearConversation={handleClearConversation}
                onResolvePendingAction={handleResolvePendingAction}
                chatSending={chatSending}
                streamingReply={streamingReply}
                processingStage={processingStage}
                onCancelStreaming={handleCancelStreaming}
                chatError={chatError}
                lastFailedPrompt={lastFailedPrompt}
                onRetryLastPrompt={handleRetryLastPrompt}
                voiceControls={voiceControls}
                contacts={contacts}
                memories={memories}
                autoExtractNonSensitiveMemories={autoExtractNonSensitiveMemories}
                onToggleAutoExtract={handleToggleAutoExtract}
                onCreateContact={handleCreateContact}
                onToggleContactMemory={handleToggleContactMemory}
                onToggleContactApproval={handleToggleContactApproval}
                onDeleteContact={handleDeleteContact}
                onClearContactMemories={handleClearContactMemories}
                onCreateMemory={handleCreateMemory}
                onUpdateMemory={handleUpdateMemory}
                onResolveMemory={handleResolveMemory}
                onDeleteMemory={handleDeleteMemory}
                onExtractMemoriesForContact={handleExtractMemoriesForContact}
                reducedMotion={reducedMotion}
                onToggleReducedMotion={handleToggleReducedMotion}
                commEvents={commEvents}
                commDrafts={commDrafts}
                commSuggestions={commSuggestions}
                commSummaries={commSummaries}
                commMetrics={commMetrics}
                onProcessCommEvents={handleProcessCommEvents}
                onUpdateCommEventStatus={handleUpdateCommEventStatus}
                onMapCommSender={handleMapCommSender}
                onGenerateSmartDraft={handleGenerateSmartDraft}
                onSmartDraftAction={handleSmartDraftAction}
                onDecideCommSuggestion={handleDecideCommSuggestion}
                onConvertCommSuggestion={handleConvertCommSuggestion}
                onGenerateCommSummary={handleGenerateCommSummary}
                tasks={tasks}
                reminders={reminders}
                taskStats={taskStats}
                automationRules={automationRules}
                automationExecutions={automationExecutions}
                notificationPermission={notificationPermission}
                onRequestBrowserNotificationPermission={handleRequestBrowserNotificationPermission}
                onCreateTask={handleCreateTask}
                onUpdateTask={handleUpdateTask}
                onCompleteTask={handleCompleteTask}
                onDeleteTask={handleDeleteTask}
                onCreateReminder={handleCreateReminder}
                onSnoozeReminder={handleSnoozeReminder}
                onRescheduleReminder={handleRescheduleReminder}
                onCompleteReminder={handleCompleteReminder}
                onCancelReminder={handleCancelReminder}
                onDeleteReminder={handleDeleteReminder}
                onReconcileReminders={handleReconcileReminders}
                onCreateAutomationRule={handleCreateAutomationRule}
                onUpdateAutomationRule={handleUpdateAutomationRule}
                onToggleAutomationRule={handleToggleAutomationRule}
                onRunAutomationRule={handleRunAutomationRule}
                onDeleteAutomationRule={handleDeleteAutomationRule}
              />
            )
          ) : (
            <div className="rounded-xl border lux-border lux-surface p-8 text-center space-y-3">
              <p className="text-sm font-medium lux-text">
                Unable to load workspace status
              </p>
              <button
                type="button"
                onClick={() => void fetchStatus(true)}
                className="inline-flex items-center gap-2 h-10 px-4 rounded-lg lux-btn-primary text-sm"
              >
                <RefreshCw className="h-4 w-4" />
                <span>Retry Connection</span>
              </button>
            </div>
          )}
        </main>
      </div>
    </div>
  );
}

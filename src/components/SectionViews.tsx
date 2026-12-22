import { useEffect, useMemo, useState } from 'react';
import {
  Activity,
  AlertCircle,
  ArrowDown,
  ArrowLeft,
  ArrowUp,
  Bell,
  Check,
  CheckCircle2,
  ChevronDown,
  ChevronUp,
  Copy,
  KeyRound,
  Lock,
  Mic,
  PauseCircle,
  PlayCircle,
  RefreshCw,
  RotateCcw,
  Search,
  ShieldAlert,
  ShieldCheck,
  Smartphone,
  Square,
  Trash2,
  Volume2,
  Wifi,
  Zap,
} from 'lucide-react';
import { NAVIGATION_ITEMS, PHASE_ROADMAP } from '../data/navigation';
import { PHASE_STATUS_REGISTRY } from '../data/phaseStatusRegistry';
import { prepareSpeechTextForTts } from '../utils/speechTextNormalizer';
import type { ParsedThemeImportBundle } from '../utils/themeCustomization';
import type {
  BrowserVoiceInfo,
  MicPermissionState,
  PlaybackStatus,
  SpeakPreviewOverrides,
} from '../hooks/useVoiceAssistant';
import {
  DEFAULT_PROVIDER_PRIORITY_ORDER,
  EXCLUDED_PAID_PROVIDERS,
  normalizeProviderPriorityOrder,
  type ActivityCategory,
  type AiProviderEligibilityStatus,
  type AiProviderId,
  type AiProviderPreferences,
  type AiProviderVerificationStatus,
  type AiRoutingMode,
  type AuthSessionUser,
  type AutomationExecutionRecord,
  type AutomationRuleRecord,
  type CloudVoiceCatalogEntry,
  type CommunicationDashboardMetrics,
  type CommunicationEventRecord,
  type CommunicationResponseStatus,
  type CommunicationSuggestionRecord,
  type CommunicationSummaryRecord,
  type CommunicationSummaryScope,
  type ContactMemoryRecord,
  type ContactRecord,
  type ContactType,
  type CustomThemePreset,
  type DevicePairingCodeResponse,
  type DeviceSummary,
  type DeviceThemePreference,
  type EnglishAccentOption,
  type MemoryCategory,
  type MemoryExtractionResponse,
  type MemoryImportance,
  type MemoryStatus,
  type NavSectionId,
  type PreferredLanguage,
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
  type VoiceEngineMode,
  type VoiceGenderFilter,
  type VoicePreferenceState,
  type WhatsAppNotificationEvent,
} from '../types/system';
import { AiAssistantView, type AssistantMessageItem } from './AiAssistantView';
import { AutomationsView } from './AutomationsView';
import { CommunicationIntelligenceView } from './CommunicationIntelligenceView';
import { ContactMemoryView } from './ContactMemoryView';
import { RemindersView } from './RemindersView';
import { TasksPlannerView } from './TasksPlannerView';
import { ThemeStudioPanel } from './ThemeStudioPanel';

interface VoiceControlsBundle {
  micSupported: boolean;
  ttsSupported: boolean;
  micPermission: MicPermissionState;
  isRecording: boolean;
  isTranscribing: boolean;
  isSpeaking: boolean;
  playbackStatus: PlaybackStatus;
  activeVoiceLabel: string | null;
  audioLevel: number;
  recordingSeconds: number;
  voiceError: string | null;
  clearVoiceError: () => void;
  availableVoices: BrowserVoiceInfo[];
  cloudVoices: CloudVoiceCatalogEntry[];
  cloudTtsAvailable: boolean;
  pakistaniUrduAccentNote: string;
  hasUrduVoice: boolean;
  hasPakistaniUrduVoice: boolean;
  lastSpokenText: string | null;
  onStartRecording: () => Promise<boolean>;
  onStopAndTranscribe: () => Promise<{
    transcript: string;
    detectedLanguage: string;
    emptyAudio: boolean;
  } | null>;
  onCancelRecording: () => void;
  onSpeakText: (
    text: string,
    detectedLanguage?: string,
    forceSpeak?: boolean,
    overrides?: SpeakPreviewOverrides,
  ) => Promise<void> | void;
  onPreviewVoice: (
    sampleText: string,
    overrides?: SpeakPreviewOverrides,
  ) => Promise<void>;
  onPauseSpeaking: () => void;
  onResumeSpeaking: () => void;
  onStopSpeaking: () => void;
  onRepeatLast: () => boolean;
  onToggleSpokenMute: () => Promise<void>;
  onRequestMicCheck: () => Promise<boolean>;
}

interface SectionViewsProps {
  section: Exclude<NavSectionId, 'dashboard'>;
  status: SystemStatusResponse;
  authUser: AuthSessionUser;
  desktopThemePref: DeviceThemePreference;
  mobileThemePref: DeviceThemePreference;
  customThemes: CustomThemePreset[];
  onPreviewDesktopTheme: (pref: DeviceThemePreference | null) => void;
  onSaveDeviceTheme: (
    scope: ThemeDeviceScope,
    nextPref: DeviceThemePreference,
  ) => Promise<void>;
  onSaveCustomTheme: (
    preset: CustomThemePreset,
    applyToScope?: ThemeDeviceScope,
  ) => Promise<void>;
  onDeleteCustomTheme: (presetId: string) => Promise<void>;
  onResetAllThemeCustomizations: () => Promise<void>;
  onRestoreDefaultTwelveThemes: () => Promise<void>;
  onImportThemeBundle: (bundle: ParsedThemeImportBundle) => Promise<void>;
  devices: DeviceSummary[];
  notifications: WhatsAppNotificationEvent[];
  pairingCode: DevicePairingCodeResponse | null;
  generatingPairingCode: boolean;
  revokingDeviceId: string | null;
  clearingNotifications: boolean;
  companionActionError: string | null;
  onGeneratePairingCode: () => Promise<void>;
  onRevokeDevice: (deviceId: string) => Promise<void>;
  onRefreshCompanion: () => Promise<void>;
  onClearNotifications: () => Promise<void>;
  onDeleteActivityLog: (logId: string) => Promise<void>;
  onDeleteActivityLogsBatch: (logIds: string[]) => Promise<number>;
  onClearAllActivityLogs: () => Promise<number>;
  onSignOut: () => void;
  onNavigate: (section: NavSectionId) => void;
  onToggleEmergencyPause: () => void;
  pauseUpdating: boolean;
  onSaveVoicePreferences: (prefs: Omit<VoicePreferenceState, 'updatedAt'>) => Promise<void>;
  onSaveAiPreferences: (prefs: Omit<AiProviderPreferences, 'updatedAt'>) => Promise<void>;
  onTestAiProvider: (providerId: AiProviderId) => Promise<{ ok: boolean; message: string }>;
  onResetSessionState: () => Promise<void>;
  chatMessages: AssistantMessageItem[];
  onSendChatMessage: (text: string) => Promise<void>;
  onClearConversation: () => void;
  onResolvePendingAction: (
    messageId: string,
    actionId: string,
    decision: 'approve' | 'cancel',
  ) => Promise<void>;
  chatSending: boolean;
  streamingReply: string | null;
  processingStage: string | null;
  onCancelStreaming: () => void;
  chatError: string | null;
  lastFailedPrompt: string | null;
  onRetryLastPrompt: () => void;
  voiceControls: VoiceControlsBundle;
  contacts: ContactRecord[];
  memories: ContactMemoryRecord[];
  autoExtractNonSensitiveMemories: boolean;
  onToggleAutoExtract: (enabled: boolean) => Promise<void>;
  onCreateContact: (input: {
    displayName: string;
    contactType: ContactType;
    phoneNumber: string | null;
  }) => Promise<ContactRecord>;
  onToggleContactMemory: (contactId: string, enabled: boolean) => Promise<void>;
  onToggleContactApproval: (contactId: string, approved: boolean) => Promise<void>;
  onDeleteContact: (contactId: string) => Promise<void>;
  onClearContactMemories: (contactId: string) => Promise<void>;
  onCreateMemory: (
    contactId: string,
    input: {
      category: MemoryCategory;
      memoryTitle: string;
      memoryContent: string;
      importance: MemoryImportance;
      expirationAt: string | null;
    },
  ) => Promise<{ ok: boolean; error?: string }>;
  onUpdateMemory: (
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
  ) => Promise<{ ok: boolean; error?: string }>;
  onResolveMemory: (
    memoryId: string,
    decision: 'approve' | 'reject' | 'outdated',
  ) => Promise<void>;
  onDeleteMemory: (memoryId: string) => Promise<void>;
  onExtractMemoriesForContact: (
    contact: ContactRecord,
    customSnippet?: string,
  ) => Promise<MemoryExtractionResponse>;
  reducedMotion: boolean;
  onToggleReducedMotion: () => Promise<void> | void;
  commEvents: CommunicationEventRecord[];
  commDrafts: SmartReplyDraftRecord[];
  commSuggestions: CommunicationSuggestionRecord[];
  commSummaries: CommunicationSummaryRecord[];
  commMetrics: CommunicationDashboardMetrics;
  onProcessCommEvents: (input: {
    events: Array<Record<string, unknown>>;
    useAi: boolean;
  }) => Promise<{ processedCount: number; duplicatesSkipped: number; error?: string }>;
  onUpdateCommEventStatus: (
    eventId: string,
    responseStatus: CommunicationResponseStatus,
  ) => Promise<void>;
  onMapCommSender: (input: {
    senderName: string;
    senderPhone: string | null;
    contactId: string | null;
    status: 'confirmed' | 'ignored';
  }) => Promise<void>;
  onGenerateSmartDraft: (input: {
    eventId: string;
    tone: SmartReplyTone;
    language: 'auto' | SmartReplyLanguage;
    customInstruction?: string;
  }) => Promise<SmartReplyDraftRecord>;
  onSmartDraftAction: (input: {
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
  }) => Promise<void>;
  onDecideCommSuggestion: (
    suggestionId: string,
    decision: 'approved' | 'dismissed',
  ) => Promise<void>;
  onConvertCommSuggestion: (
    suggestionId: string,
    targetType: 'task' | 'reminder',
  ) => Promise<void>;
  onGenerateCommSummary: (input: {
    scope: CommunicationSummaryScope;
    contactId?: string;
    eventId?: string;
    language: 'auto' | SmartReplyLanguage;
  }) => Promise<CommunicationSummaryRecord>;
  tasks: TaskRecord[];
  reminders: ReminderRecord[];
  taskStats: TaskStatisticsSummary;
  automationRules: AutomationRuleRecord[];
  automationExecutions: AutomationExecutionRecord[];
  notificationPermission: NotificationPermission | 'unsupported';
  onRequestBrowserNotificationPermission: () => Promise<NotificationPermission | 'unsupported'>;
  onCreateTask: (input: {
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
  }) => Promise<void>;
  onUpdateTask: (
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
  ) => Promise<void>;
  onCompleteTask: (taskId: string) => Promise<void>;
  onDeleteTask: (taskId: string) => Promise<void>;
  onCreateReminder: (input: {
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
  }) => Promise<void>;
  onSnoozeReminder: (reminderId: string, minutes: number) => Promise<void>;
  onRescheduleReminder: (
    reminderId: string,
    scheduledDate: string,
    scheduledTime: string,
    timezone: string,
  ) => Promise<void>;
  onCompleteReminder: (reminderId: string) => Promise<void>;
  onCancelReminder: (reminderId: string) => Promise<void>;
  onDeleteReminder: (reminderId: string) => Promise<void>;
  onReconcileReminders: () => Promise<void>;
  onCreateAutomationRule: (input: Record<string, unknown>) => Promise<void>;
  onUpdateAutomationRule: (ruleId: string, patch: Record<string, unknown>) => Promise<void>;
  onToggleAutomationRule: (ruleId: string, enabled: boolean) => Promise<void>;
  onRunAutomationRule: (ruleId: string) => Promise<void>;
  onDeleteAutomationRule: (ruleId: string) => Promise<void>;
}

function formatTimestamp(iso: string | null): string {
  if (!iso) return 'Not set';
  try {
    return new Intl.DateTimeFormat('en-US', {
      month: 'short',
      day: '2-digit',
      hour: '2-digit',
      minute: '2-digit',
      second: '2-digit',
    }).format(new Date(iso));
  } catch {
    return iso;
  }
}

export function SectionViews({
  section,
  status,
  authUser,
  desktopThemePref,
  mobileThemePref,
  customThemes,
  onPreviewDesktopTheme,
  onSaveDeviceTheme,
  onSaveCustomTheme,
  onDeleteCustomTheme,
  onResetAllThemeCustomizations,
  onRestoreDefaultTwelveThemes,
  onImportThemeBundle,
  devices,
  notifications,
  pairingCode,
  generatingPairingCode,
  revokingDeviceId,
  clearingNotifications,
  companionActionError,
  onGeneratePairingCode,
  onRevokeDevice,
  onRefreshCompanion,
  onClearNotifications,
  onDeleteActivityLog,
  onDeleteActivityLogsBatch,
  onClearAllActivityLogs,
  onSignOut,
  onNavigate,
  onToggleEmergencyPause,
  pauseUpdating,
  onSaveVoicePreferences,
  onSaveAiPreferences,
  onTestAiProvider,
  onResetSessionState,
  chatMessages,
  onSendChatMessage,
  onClearConversation,
  onResolvePendingAction,
  chatSending,
  streamingReply,
  processingStage,
  onCancelStreaming,
  chatError,
  lastFailedPrompt,
  onRetryLastPrompt,
  voiceControls,
  contacts,
  memories,
  autoExtractNonSensitiveMemories,
  onToggleAutoExtract,
  onCreateContact,
  onToggleContactMemory,
  onToggleContactApproval,
  onDeleteContact,
  onClearContactMemories,
  onCreateMemory,
  onUpdateMemory,
  onResolveMemory,
  onDeleteMemory,
  onExtractMemoriesForContact,
  reducedMotion,
  onToggleReducedMotion,
  commEvents,
  commDrafts,
  commSuggestions,
  commSummaries,
  commMetrics,
  onProcessCommEvents,
  onUpdateCommEventStatus,
  onMapCommSender,
  onGenerateSmartDraft,
  onSmartDraftAction,
  onDecideCommSuggestion,
  onConvertCommSuggestion,
  onGenerateCommSummary,
  tasks,
  reminders,
  taskStats,
  automationRules,
  automationExecutions,
  notificationPermission,
  onRequestBrowserNotificationPermission,
  onCreateTask,
  onUpdateTask,
  onCompleteTask,
  onDeleteTask,
  onCreateReminder,
  onSnoozeReminder,
  onRescheduleReminder,
  onCompleteReminder,
  onCancelReminder,
  onDeleteReminder,
  onReconcileReminders,
  onCreateAutomationRule,
  onUpdateAutomationRule,
  onToggleAutomationRule,
  onRunAutomationRule,
  onDeleteAutomationRule,
}: SectionViewsProps) {
  const navMeta = NAVIGATION_ITEMS.find((item) => item.id === section);

  if (section === 'ai-assistant') {
    return (
      <AiAssistantView
        status={status}
        messages={chatMessages}
        onSendMessage={onSendChatMessage}
        onClearConversation={onClearConversation}
        onResolvePendingAction={onResolvePendingAction}
        onNavigate={onNavigate}
        onToggleEmergencyPause={onToggleEmergencyPause}
        pauseUpdating={pauseUpdating}
        sending={chatSending}
        streamingReply={streamingReply}
        processingStage={processingStage}
        onCancelStreaming={onCancelStreaming}
        error={chatError}
        lastFailedPrompt={lastFailedPrompt}
        onRetryLastPrompt={onRetryLastPrompt}
        voiceControls={voiceControls}
      />
    );
  }

  if (section === 'voice-settings') {
    return (
      <VoiceSettingsPanel
        initialPrefs={status.voicePreferences}
        onSave={onSaveVoicePreferences}
        onBack={() => onNavigate('dashboard')}
        voiceControls={voiceControls}
      />
    );
  }

  if (section === 'security') {
    return (
      <SecurityPanel
        status={status}
        authUser={authUser}
        desktopThemePref={desktopThemePref}
        mobileThemePref={mobileThemePref}
        customThemes={customThemes}
        onPreviewDesktopTheme={onPreviewDesktopTheme}
        onSaveDeviceTheme={onSaveDeviceTheme}
        onSaveCustomTheme={onSaveCustomTheme}
        onDeleteCustomTheme={onDeleteCustomTheme}
        onResetAllThemeCustomizations={onResetAllThemeCustomizations}
        onRestoreDefaultTwelveThemes={onRestoreDefaultTwelveThemes}
        onImportThemeBundle={onImportThemeBundle}
        reducedMotion={reducedMotion}
        onToggleReducedMotion={onToggleReducedMotion}
        devices={devices}
        revokingDeviceId={revokingDeviceId}
        onRevokeDevice={onRevokeDevice}
        onSignOut={onSignOut}
        onToggleEmergencyPause={onToggleEmergencyPause}
        pauseUpdating={pauseUpdating}
        onSaveAiPreferences={onSaveAiPreferences}
        onTestAiProvider={onTestAiProvider}
        onResetSessionState={onResetSessionState}
      />
    );
  }

  if (section === 'activity-history') {
    return (
      <ActivityHistoryPanel
        logs={status.activityLogs}
        onDeleteActivityLog={onDeleteActivityLog}
        onDeleteActivityLogsBatch={onDeleteActivityLogsBatch}
        onClearAllActivityLogs={onClearAllActivityLogs}
      />
    );
  }

  if (section === 'conversations' || section === 'missed-calls') {
    return (
      <CommunicationIntelligenceView
        mode={section}
        emergencyPause={status.emergencyPause}
        reducedMotion={reducedMotion}
        contacts={contacts}
        rawNotifications={notifications}
        events={commEvents}
        drafts={commDrafts}
        suggestions={commSuggestions}
        summaries={commSummaries}
        metrics={commMetrics}
        onProcessEvents={onProcessCommEvents}
        onUpdateEventStatus={onUpdateCommEventStatus}
        onMapSender={onMapCommSender}
        onGenerateDraft={onGenerateSmartDraft}
        onDraftAction={onSmartDraftAction}
        onDecideSuggestion={onDecideCommSuggestion}
        onConvertSuggestion={onConvertCommSuggestion}
        onGenerateSummary={onGenerateCommSummary}
        onSpeakText={(txt, lang) => void voiceControls.onSpeakText(txt, lang, true)}
      />
    );
  }

  if (section === 'daily-planner') {
    return (
      <TasksPlannerView
        emergencyPause={status.emergencyPause}
        reducedMotion={reducedMotion}
        tasks={tasks}
        reminders={reminders}
        stats={taskStats}
        contacts={contacts}
        onCreateTask={onCreateTask}
        onUpdateTask={onUpdateTask}
        onCompleteTask={onCompleteTask}
        onDeleteTask={onDeleteTask}
      />
    );
  }

  if (section === 'reminders') {
    return (
      <RemindersView
        emergencyPause={status.emergencyPause}
        reducedMotion={reducedMotion}
        reminders={reminders}
        contacts={contacts}
        notificationPermission={notificationPermission}
        onRequestBrowserPermission={onRequestBrowserNotificationPermission}
        onCreateReminder={onCreateReminder}
        onSnoozeReminder={onSnoozeReminder}
        onRescheduleReminder={onRescheduleReminder}
        onCompleteReminder={onCompleteReminder}
        onCancelReminder={onCancelReminder}
        onDeleteReminder={onDeleteReminder}
        onReconcileReminders={onReconcileReminders}
      />
    );
  }

  if (section === 'automation') {
    return (
      <AutomationsView
        emergencyPause={status.emergencyPause}
        reducedMotion={reducedMotion}
        rules={automationRules}
        executions={automationExecutions}
        onCreateRule={onCreateAutomationRule}
        onUpdateRule={onUpdateAutomationRule}
        onToggleRule={onToggleAutomationRule}
        onRunRule={onRunAutomationRule}
        onDeleteRule={onDeleteAutomationRule}
      />
    );
  }

  if (section === 'ai-memory') {
    return (
      <ContactMemoryView
        status={status}
        contacts={contacts}
        memories={memories}
        autoExtractNonSensitiveMemories={autoExtractNonSensitiveMemories}
        hasConversationEvents={chatMessages.length > 0}
        onToggleAutoExtract={onToggleAutoExtract}
        onCreateContact={onCreateContact}
        onToggleContactMemory={onToggleContactMemory}
        onToggleContactApproval={onToggleContactApproval}
        onDeleteContact={onDeleteContact}
        onClearContactMemories={onClearContactMemories}
        onCreateMemory={onCreateMemory}
        onUpdateMemory={onUpdateMemory}
        onResolveMemory={onResolveMemory}
        onDeleteMemory={onDeleteMemory}
        onExtractMemoriesForContact={onExtractMemoriesForContact}
      />
    );
  }

  if (section === 'whatsapp-connection' || section === 'android-device') {
    return (
      <PlatformBoundariesPanel
        section={section}
        status={status}
        devices={devices}
        notifications={notifications}
        pairingCode={pairingCode}
        generatingPairingCode={generatingPairingCode}
        revokingDeviceId={revokingDeviceId}
        clearingNotifications={clearingNotifications}
        companionActionError={companionActionError}
        onGeneratePairingCode={onGeneratePairingCode}
        onRevokeDevice={onRevokeDevice}
        onRefreshCompanion={onRefreshCompanion}
        onClearNotifications={onClearNotifications}
        onNavigate={onNavigate}
      />
    );
  }

  const relatedPhase = PHASE_ROADMAP.find((p) => p.phase === navMeta?.phase);
  const canonicalPhase = (status.phaseStatuses ?? PHASE_STATUS_REGISTRY).find(
    (p) => p.phase === navMeta?.phase,
  );

  return (
    <div className="space-y-6">
      <div className="lux-card p-6 space-y-5">
        <div className="flex flex-col sm:flex-row sm:items-center justify-between gap-4 border-b lux-border pb-5">
          <div>
            <p className="text-xs font-mono tabular-nums lux-muted">
              Scheduled for Phase {navMeta?.phase ?? 8} ({canonicalPhase?.status ?? 'Planned'}) · Active Focus: Phase {status.currentPhase}
            </p>
            <h2 className="font-display text-xl font-semibold lux-text mt-1">
              {navMeta?.label}
            </h2>
            <p className="text-sm lux-muted mt-1 max-w-2xl">
              {navMeta?.summary}
            </p>
          </div>
          <div className="flex items-center gap-2 shrink-0">
            {section === 'contacts' && (
              <button
                type="button"
                onClick={() => onNavigate('ai-memory')}
                className="lux-btn-primary inline-flex items-center gap-2 h-10 px-4 rounded-lg text-sm font-semibold whitespace-nowrap"
              >
                <span>Open Contact Memory ({contacts.length})</span>
              </button>
            )}
            <button
              type="button"
              onClick={() => onNavigate('dashboard')}
              className="lux-btn-secondary inline-flex items-center gap-2 h-10 px-4 rounded-lg text-sm font-medium whitespace-nowrap"
            >
              <ArrowLeft className="h-4 w-4" />
              <span>Back to Dashboard</span>
            </button>
          </div>
        </div>

        <div className="grid grid-cols-1 md:grid-cols-2 gap-6 text-sm">
          <div className="space-y-2">
            <h3 className="font-display font-semibold lux-text">
              Honest Phase {status.currentPhase} Boundary ({canonicalPhase?.verificationScope ?? 'Planned'})
            </h3>
            <p className="lux-muted leading-relaxed">
              This module contains zero placeholder entries or simulated responses. Real automation records will populate only after Phase {navMeta?.phase} is implemented and verified.
            </p>
            {canonicalPhase && (
              <p className="text-xs font-mono lux-muted pt-1">
                Web: {canonicalPhase.webStatus} · Backend: {canonicalPhase.backendStatus} · Android: {canonicalPhase.androidStatus}
              </p>
            )}
          </div>

          {relatedPhase && (
            <div className="space-y-2">
              <h3 className="font-display font-semibold lux-text">
                Planned Deliverables ({relatedPhase.title})
              </h3>
              <ul className="space-y-1.5 lux-muted">
                {relatedPhase.deliverables.map((item) => (
                  <li key={item} className="flex items-start gap-2">
                    <span className="lux-accent font-mono text-xs mt-1">
                      •
                    </span>
                    <span>{item}</span>
                  </li>
                ))}
              </ul>
              <p className="text-xs font-mono lux-muted pt-1">
                Target collections: {relatedPhase.collections.join(', ')}
              </p>
            </div>
          )}
        </div>
      </div>
    </div>
  );
}

function VoiceSettingsPanel({
  initialPrefs,
  onSave,
  onBack,
  voiceControls,
}: {
  initialPrefs: VoicePreferenceState;
  onSave: (prefs: Omit<VoicePreferenceState, 'updatedAt'>) => Promise<void>;
  onBack: () => void;
  voiceControls: VoiceControlsBundle;
}) {
  const [preferredLanguage, setPreferredLanguage] = useState<PreferredLanguage>(
    initialPrefs.preferredLanguage,
  );
  const [responseLanguage, setResponseLanguage] = useState<PreferredLanguage>(
    initialPrefs.responseLanguage,
  );
  const [voiceEngine, setVoiceEngine] = useState<VoiceEngineMode>(
    initialPrefs.voiceEngine ?? 'auto',
  );
  const [voiceGender, setVoiceGender] = useState<VoiceGenderFilter>(
    initialPrefs.voiceGender ?? 'any',
  );
  const [urduVoiceId, setUrduVoiceId] = useState<string>(
    initialPrefs.urduVoiceId ?? 'Kore',
  );
  const [englishAccent, setEnglishAccent] = useState<EnglishAccentOption>(
    initialPrefs.englishAccent ?? 'auto',
  );
  const [voiceResponsesEnabled, setVoiceResponsesEnabled] = useState(
    initialPrefs.voiceResponsesEnabled,
  );
  const [speechRate, setSpeechRate] = useState(initialPrefs.speechRate);
  const [speechPitch, setSpeechPitch] = useState(initialPrefs.speechPitch);
  const [selectedVoiceURI, setSelectedVoiceURI] = useState<string>(
    initialPrefs.selectedVoiceURI ?? '',
  );
  const [interruptOnSpeech, setInterruptOnSpeech] = useState(
    initialPrefs.interruptOnSpeech,
  );
  const [manualSampleText, setManualSampleText] = useState<string>(
    'Assalam-o-Alaikum! Your WhatsApp meeting with Ali is scheduled at 5:30 PM.',
  );
  const [saving, setSaving] = useState(false);
  const [feedback, setFeedback] = useState<string | null>(null);
  const [speechTestNotice, setSpeechTestNotice] = useState<string | null>(null);
  const [micCheckNotice, setMicCheckNotice] = useState<string | null>(null);

  const filteredCloudVoices = useMemo(
    () =>
      voiceControls.cloudVoices.filter(
        (v) => voiceGender === 'any' || v.gender === voiceGender,
      ),
    [voiceControls.cloudVoices, voiceGender],
  );

  const nativeUrduVoices = useMemo(
    () =>
      voiceControls.availableVoices.filter((v) =>
        v.lang.toLowerCase().startsWith('ur'),
      ),
    [voiceControls.availableVoices],
  );

  const handleSubmit = async (e: React.FormEvent) => {
    e.preventDefault();
    setSaving(true);
    setFeedback(null);
    try {
      await onSave({
        preferredLanguage,
        responseLanguage,
        voiceResponsesEnabled,
        speechRate,
        speechPitch,
        selectedVoiceURI: selectedVoiceURI.trim() ? selectedVoiceURI : null,
        voiceEngine,
        urduVoiceId: urduVoiceId.trim() ? urduVoiceId : 'Kore',
        englishAccent,
        voiceGender,
        interruptOnSpeech,
      });
      setFeedback('Voice preferences saved to Firestore & synced to backend.');
    } catch (err) {
      setFeedback(err instanceof Error ? err.message : 'Failed to save voice preferences.');
    } finally {
      setSaving(false);
    }
  };

  const handlePreviewVoice = async () => {
    const defaultSamples: Record<PreferredLanguage, string> = {
      auto: 'Assalam-o-Alaikum! Your WhatsApp Personal AI voice engine is ready.',
      en: 'Hello! Your WhatsApp Personal AI secretary is ready to assist you.',
      ur: 'السلام علیکم! آپ کا واٹس ایپ پرسنل اے آئی اسسٹنٹ تیار ہے۔',
      'roman-ur': 'Assalam-o-Alaikum! Aap ka WhatsApp Personal AI assistant tayyar hai.',
    };
    const sample = manualSampleText.trim() || defaultSamples[responseLanguage];
    setSpeechTestNotice(
      `Synthesizing preview (${voiceEngine}) at ${speechRate.toFixed(2)}x speed...`,
    );
    await voiceControls.onPreviewVoice(sample, {
      responseLanguage,
      speechRate,
      speechPitch,
      selectedVoiceURI: selectedVoiceURI.trim() ? selectedVoiceURI : null,
      voiceEngine,
      urduVoiceId,
      englishAccent,
      voiceGender,
    });
  };

  const handleMicPermissionTest = async () => {
    const ok = await voiceControls.onRequestMicCheck();
    setMicCheckNotice(
      ok
        ? 'Microphone access verified cleanly.'
        : 'Microphone access was denied or unavailable in this browser.',
    );
  };

  const micStatusDisplay: Record<MicPermissionState, string> = {
    granted: 'Granted',
    denied: 'Denied',
    prompt: 'Prompt on first recording',
    unsupported: 'Unsupported in this browser',
  };

  const playbackLabelMap: Record<PlaybackStatus, string> = {
    idle: 'Idle',
    loading: 'Loading Cloud Audio',
    playing: 'Playing',
    paused: 'Paused',
    stopped: 'Stopped',
    error: 'Playback Error',
  };

  return (
    <div className="space-y-6">
      <div className="lux-card p-6">
        <div className="flex flex-col sm:flex-row sm:items-center justify-between gap-4 border-b lux-border pb-5 mb-6">
          <div>
            <h2 className="font-display text-lg font-semibold lux-text">
              Voice, Urdu TTS &amp; Language Settings
            </h2>
            <p className="text-sm lux-muted mt-1">
              Supported languages strictly: English, Urdu (اردو), Roman Urdu, and Mixed English + Urdu/Roman Urdu.
            </p>
          </div>
          <button
            type="button"
            onClick={onBack}
            className="lux-btn-secondary inline-flex items-center gap-2 h-10 px-4 rounded-lg text-sm font-medium whitespace-nowrap shrink-0"
          >
            <ArrowLeft className="h-4 w-4" />
            <span>Dashboard</span>
          </button>
        </div>

        {/* Honest Voice Availability & Capability Status Cards */}
        <div className="grid grid-cols-1 md:grid-cols-2 gap-4 mb-6">
          <div className="rounded-lg border lux-border lux-surface-elevated p-4 flex flex-col justify-between gap-3">
            <div className="flex items-start gap-2.5">
              <Mic className="h-4 w-4 lux-accent shrink-0 mt-0.5" />
              <div className="text-xs space-y-1">
                <p className="font-semibold lux-text">
                  Microphone Status: {micStatusDisplay[voiceControls.micPermission]}
                </p>
                <p className="lux-muted">
                  {micCheckNotice ??
                    'Audio capture activates strictly on explicit push-to-talk action.'}
                </p>
              </div>
            </div>
            <button
              type="button"
              disabled={!voiceControls.micSupported}
              onClick={() => void handleMicPermissionTest()}
              className="lux-btn-secondary inline-flex items-center self-start gap-1.5 h-8 px-3 rounded-lg text-xs font-medium disabled:opacity-40"
            >
              <Mic className="h-3.5 w-3.5" />
              <span>Check Microphone</span>
            </button>
          </div>

          <div className="rounded-lg border lux-border lux-surface-elevated p-4 space-y-1.5 text-xs">
            <div className="flex items-center justify-between gap-2">
              <span className="font-semibold lux-text">
                Voice Availability Status
              </span>
              <span
                className="font-mono text-[11px] font-medium"
                style={{
                  color: voiceControls.cloudTtsAvailable
                    ? 'var(--lux-success)'
                    : 'var(--lux-muted)',
                }}
              >
                {voiceControls.cloudTtsAvailable ? 'Cloud TTS Ready' : 'Cloud TTS Offline'}
              </span>
            </div>
            <p className="lux-muted">
              Native OS Pakistani Urdu (ur-PK):{' '}
              <strong className="lux-text">
                {voiceControls.hasPakistaniUrduVoice
                  ? 'Detected'
                  : nativeUrduVoices.length > 0
                    ? `Not detected (found ${nativeUrduVoices.map((v) => v.lang).join(', ')})`
                    : 'Not installed in this browser/OS'}
              </strong>
            </p>
            <p className="lux-muted leading-relaxed">
              {voiceControls.pakistaniUrduAccentNote ||
                'Gemini Cloud TTS uses multilingual studio voices with Pakistani Urdu pronunciation guidance.'}
            </p>
          </div>
        </div>

        {/* Clear Unsupported/Missing Local Urdu Voice Warning */}
        {!voiceControls.hasPakistaniUrduVoice && (
          <div className="mb-6 rounded-lg lux-alert-warning p-3.5 text-xs">
            <strong style={{ color: 'var(--lux-warning)' }}>Local OS ur-PK Warning:</strong> This browser/OS did not report a native offline{' '}
            <code>ur-PK</code> speech voice. Use <strong>Auto</strong> or{' '}
            <strong>Gemini Cloud TTS</strong> below for accurate Urdu script and normalized Roman Urdu speech playback.
          </div>
        )}

        <form onSubmit={handleSubmit} className="space-y-6 max-w-3xl">
          <div className="grid grid-cols-1 sm:grid-cols-2 gap-4">
            <div className="space-y-2">
              <label
                htmlFor="preferred-language"
                className="block text-sm font-medium lux-text"
              >
                Speech Input Language
              </label>
              <select
                id="preferred-language"
                value={preferredLanguage}
                onChange={(e) => setPreferredLanguage(e.target.value as PreferredLanguage)}
                className="w-full h-10 rounded-lg lux-input px-3 text-sm"
              >
                <option value="auto">Auto-detect (English / Urdu / Roman Urdu)</option>
                <option value="en">English</option>
                <option value="roman-ur">Roman Urdu</option>
                <option value="ur">Urdu (اردو)</option>
              </select>
            </div>

            <div className="space-y-2">
              <label
                htmlFor="response-language"
                className="block text-sm font-medium lux-text"
              >
                Voice Output Language
              </label>
              <select
                id="response-language"
                value={responseLanguage}
                onChange={(e) => setResponseLanguage(e.target.value as PreferredLanguage)}
                className="w-full h-10 rounded-lg lux-input px-3 text-sm"
              >
                <option value="auto">Match Detected / Mixed Language</option>
                <option value="en">English</option>
                <option value="roman-ur">Roman Urdu (Phonetic Audio)</option>
                <option value="ur">Urdu (اردو)</option>
              </select>
            </div>
          </div>

          <div className="grid grid-cols-1 sm:grid-cols-3 gap-4">
            <div className="space-y-2">
              <label
                htmlFor="voice-engine"
                className="block text-sm font-medium lux-text"
              >
                Voice / TTS Engine
              </label>
              <select
                id="voice-engine"
                value={voiceEngine}
                onChange={(e) => setVoiceEngine(e.target.value as VoiceEngineMode)}
                className="w-full h-10 rounded-lg lux-input px-3 text-sm"
              >
                <option value="auto">Auto (Cloud Urdu + Local English)</option>
                <option value="gemini-cloud">Gemini Cloud TTS (gemini-3.8-flash-lite-tts)</option>
                <option value="device-native">Browser Local SpeechSynthesis</option>
              </select>
            </div>

            <div className="space-y-2">
              <label
                htmlFor="voice-gender"
                className="block text-sm font-medium lux-text"
              >
                Gender Filter (Verified Cloud Voices)
              </label>
              <select
                id="voice-gender"
                value={voiceGender}
                onChange={(e) => setVoiceGender(e.target.value as VoiceGenderFilter)}
                className="w-full h-10 rounded-lg lux-input px-3 text-sm"
              >
                <option value="any">Any Gender ({voiceControls.cloudVoices.length})</option>
                <option value="female">Female</option>
                <option value="male">Male</option>
              </select>
            </div>

            <div className="space-y-2">
              <label
                htmlFor="english-accent"
                className="block text-sm font-medium lux-text"
              >
                English Accent Preference
              </label>
              <select
                id="english-accent"
                value={englishAccent}
                onChange={(e) => setEnglishAccent(e.target.value as EnglishAccentOption)}
                className="w-full h-10 rounded-lg lux-input px-3 text-sm"
              >
                <option value="auto">Auto (Neutral / Device Default)</option>
                <option value="en-US">US English (en-US)</option>
                <option value="en-GB">British English (en-GB)</option>
              </select>
            </div>
          </div>

          <div className="grid grid-cols-1 sm:grid-cols-2 gap-4">
            <div className="space-y-2">
              <label
                htmlFor="urdu-cloud-voice"
                className="block text-sm font-medium lux-text"
              >
                Urdu &amp; Cloud Studio Voice ({filteredCloudVoices.length} available)
              </label>
              <select
                id="urdu-cloud-voice"
                value={urduVoiceId}
                onChange={(e) => setUrduVoiceId(e.target.value)}
                disabled={filteredCloudVoices.length === 0}
                className="w-full h-10 rounded-lg lux-input px-3 text-sm disabled:opacity-50"
              >
                {filteredCloudVoices.map((v) => (
                  <option key={v.id} value={v.id}>
                    {v.label}
                  </option>
                ))}
              </select>
            </div>

            <div className="space-y-2">
              <label
                htmlFor="browser-voice"
                className="block text-sm font-medium lux-text"
              >
                Local Browser OS Voice ({voiceControls.availableVoices.length} detected)
              </label>
              <select
                id="browser-voice"
                value={selectedVoiceURI}
                onChange={(e) => setSelectedVoiceURI(e.target.value)}
                disabled={!voiceControls.ttsSupported || voiceControls.availableVoices.length === 0}
                className="w-full h-10 rounded-lg lux-input px-3 text-sm disabled:opacity-50"
              >
                <option value="">Automatic language/accent match</option>
                {voiceControls.availableVoices.map((v) => (
                  <option key={v.voiceURI} value={v.voiceURI}>
                    {v.name} ({v.lang}{v.localService ? ' · Offline' : ' · Remote'})
                  </option>
                ))}
              </select>
            </div>
          </div>

          <div className="grid grid-cols-1 sm:grid-cols-2 gap-4">
            <div className="space-y-2">
              <div className="flex items-center justify-between">
                <label
                  htmlFor="speech-rate"
                  className="text-sm font-medium lux-text"
                >
                  Speech Speed
                </label>
                <span className="font-mono text-xs tabular-nums lux-muted">
                  {speechRate.toFixed(2)}x
                </span>
              </div>
              <input
                id="speech-rate"
                type="range"
                min="0.7"
                max="1.5"
                step="0.05"
                value={speechRate}
                onChange={(e) => setSpeechRate(Number(e.target.value))}
                style={{ accentColor: 'var(--lux-primary)' }}
                className="w-full"
              />
            </div>

            <div className="space-y-2">
              <div className="flex items-center justify-between">
                <label
                  htmlFor="speech-pitch"
                  className="text-sm font-medium lux-text"
                >
                  Local Voice Pitch
                </label>
                <span className="font-mono text-xs tabular-nums lux-muted">
                  {speechPitch.toFixed(2)}
                </span>
              </div>
              <input
                id="speech-pitch"
                type="range"
                min="0.7"
                max="1.4"
                step="0.05"
                value={speechPitch}
                onChange={(e) => setSpeechPitch(Number(e.target.value))}
                style={{ accentColor: 'var(--lux-primary)' }}
                className="w-full"
              />
            </div>
          </div>

          <div className="divide-y divide-[var(--lux-border)] border-y lux-border">
            <label className="py-3.5 flex items-center justify-between gap-4 cursor-pointer">
              <div>
                <span className="block text-sm font-medium lux-text">
                  Automatic Response Playback
                </span>
                <span className="block text-xs lux-muted">
                  Automatically speak AI assistant replies using the active TTS engine.
                </span>
              </div>
              <input
                type="checkbox"
                checked={voiceResponsesEnabled}
                onChange={(e) => setVoiceResponsesEnabled(e.target.checked)}
                style={{ accentColor: 'var(--lux-primary)' }}
                className="h-4 w-4 rounded"
              />
            </label>

            <label className="py-3.5 flex items-center justify-between gap-4 cursor-pointer">
              <div>
                <span className="block text-sm font-medium lux-text">
                  Interrupt Speech on New Recording
                </span>
                <span className="block text-xs lux-muted">
                  Immediately stop speaking whenever you start recording or type a new command.
                </span>
              </div>
              <input
                type="checkbox"
                checked={interruptOnSpeech}
                onChange={(e) => setInterruptOnSpeech(e.target.checked)}
                style={{ accentColor: 'var(--lux-primary)' }}
                className="h-4 w-4 rounded"
              />
            </label>
          </div>

          {/* Manual Read-Aloud, Voice Preview & Live Playback Controls */}
          <div className="rounded-lg border lux-border lux-surface-elevated p-4 space-y-3">
            <div className="flex flex-wrap items-center justify-between gap-2">
              <label
                htmlFor="voice-preview-sample"
                className="text-xs font-semibold lux-text"
              >
                Voice Preview &amp; Manual Read-Aloud (English / اردو / Roman Urdu)
              </label>
              <span className="font-mono text-xs lux-muted">
                Status: {playbackLabelMap[voiceControls.playbackStatus]}
                {voiceControls.activeVoiceLabel ? ` · ${voiceControls.activeVoiceLabel}` : ''}
              </span>
            </div>

            <textarea
              id="voice-preview-sample"
              dir="auto"
              rows={2}
              maxLength={400}
              value={manualSampleText}
              onChange={(e) => setManualSampleText(e.target.value)}
              className="w-full rounded-lg lux-input px-3 py-2 text-sm resize-none"
            />

            <div className="flex flex-wrap items-center gap-2">
              <button
                type="button"
                onClick={() => void handlePreviewVoice()}
                className="lux-btn-secondary inline-flex items-center gap-1.5 h-9 px-3.5 rounded-lg text-xs font-medium"
              >
                <Volume2 className="h-3.5 w-3.5 lux-accent" />
                <span>Preview Voice</span>
              </button>

              {voiceControls.playbackStatus === 'playing' && (
                <button
                  type="button"
                  onClick={voiceControls.onPauseSpeaking}
                  className="inline-flex items-center gap-1.5 h-9 px-3 rounded-lg lux-alert-warning text-xs font-medium hover:opacity-90"
                  style={{ color: 'var(--lux-warning)' }}
                >
                  <PauseCircle className="h-3.5 w-3.5" />
                  <span>Pause</span>
                </button>
              )}

              {voiceControls.playbackStatus === 'paused' && (
                <button
                  type="button"
                  onClick={voiceControls.onResumeSpeaking}
                  className="lux-btn-success inline-flex items-center gap-1.5 h-9 px-3 rounded-lg text-xs font-medium"
                >
                  <PlayCircle className="h-3.5 w-3.5" />
                  <span>Resume</span>
                </button>
              )}

              <button
                type="button"
                onClick={voiceControls.onStopSpeaking}
                className="lux-btn-secondary inline-flex items-center gap-1.5 h-9 px-3 rounded-lg text-xs font-medium"
              >
                <Square className="h-3 w-3" />
                <span>Stop</span>
              </button>

              <button
                type="button"
                disabled={!voiceControls.lastSpokenText}
                onClick={() => voiceControls.onRepeatLast()}
                className="lux-btn-secondary inline-flex items-center gap-1.5 h-9 px-3 rounded-lg text-xs font-medium disabled:opacity-40"
              >
                <RotateCcw className="h-3.5 w-3.5" />
                <span>Repeat</span>
              </button>
            </div>

            <div className="pt-2 border-t lux-border space-y-1">
              <p className="text-[11px] font-medium lux-muted">
                Normalized Spoken Text Sent to TTS Engine (Markdown, JSON, code, emojis &amp; stage cues stripped; visual UI text stays unchanged):
              </p>
              <p
                dir="auto"
                className="rounded-md lux-input px-3 py-2 text-xs lux-text"
              >
                {prepareSpeechTextForTts(manualSampleText) || '(Empty after speech normalization)'}
              </p>
            </div>
          </div>

          <div className="flex flex-wrap items-center gap-3">
            <button
              type="submit"
              disabled={saving}
              className="lux-btn-primary inline-flex items-center justify-center h-10 px-5 rounded-lg text-sm font-semibold disabled:opacity-60 whitespace-nowrap"
            >
              {saving ? 'Saving...' : 'Save Voice Preferences'}
            </button>
          </div>

          {feedback && (
            <p className="text-sm font-medium" style={{ color: 'var(--lux-success)' }}>
              {feedback}
            </p>
          )}
          {speechTestNotice && (
            <p className="text-xs lux-muted">{speechTestNotice}</p>
          )}
          {voiceControls.voiceError && (
            <p className="text-xs font-medium" style={{ color: 'var(--lux-danger)' }}>
              {voiceControls.voiceError}
            </p>
          )}
          <p className="text-xs font-mono tabular-nums lux-muted">
            Last saved: {formatTimestamp(initialPrefs.updatedAt)}
          </p>
        </form>
      </div>
    </div>
  );
}

function formatEligibilityLabel(status: AiProviderEligibilityStatus): {
  label: string;
  color: string;
} {
  switch (status) {
    case 'free_verified':
      return { label: 'Free Verified', color: 'var(--lux-success)' };
    case 'free_limited':
      return { label: 'Free Limited', color: 'var(--lux-primary)' };
    case 'starter_quota':
      return { label: 'Starter Quota', color: 'var(--lux-warning)' };
    case 'quota_exhausted':
      return { label: 'Quota Exhausted', color: 'var(--lux-danger)' };
    case 'paid_blocked':
      return { label: 'Paid Blocked', color: 'var(--lux-danger)' };
    case 'unavailable':
      return { label: 'Unavailable', color: 'var(--lux-warning)' };
    case 'not_configured':
    default:
      return { label: 'Not Configured', color: 'var(--lux-muted)' };
  }
}

function formatVerificationLabel(status: AiProviderVerificationStatus): string {
  switch (status) {
    case 'verified':
      return 'Verified Free';
    case 'starter_quota':
      return 'Starter Quota Verified';
    case 'quota_exhausted':
      return 'Cooldown Active';
    case 'unavailable':
      return 'Unavailable';
    case 'unverified':
    default:
      return 'Unverified';
  }
}

function formatResetCountdown(iso: string | null | undefined, nowMs: number): string | null {
  if (!iso) return null;
  const target = new Date(iso).getTime();
  if (!Number.isFinite(target)) return null;
  const diffSec = Math.max(0, Math.floor((target - nowMs) / 1000));
  if (diffSec === 0) return 'Reset ready';
  const hrs = Math.floor(diffSec / 3600);
  const mins = Math.floor((diffSec % 3600) / 60);
  const secs = diffSec % 60;
  if (hrs > 0) return `${hrs}h ${mins}m ${secs}s`;
  if (mins > 0) return `${mins}m ${secs}s`;
  return `${secs}s`;
}

function SecurityPanel({
  status,
  authUser,
  desktopThemePref,
  mobileThemePref,
  customThemes,
  onPreviewDesktopTheme,
  onSaveDeviceTheme,
  onSaveCustomTheme,
  onDeleteCustomTheme,
  onResetAllThemeCustomizations,
  onRestoreDefaultTwelveThemes,
  onImportThemeBundle,
  reducedMotion,
  onToggleReducedMotion,
  devices,
  revokingDeviceId,
  onRevokeDevice,
  onSignOut,
  onToggleEmergencyPause,
  pauseUpdating,
  onSaveAiPreferences,
  onTestAiProvider,
  onResetSessionState,
}: {
  status: SystemStatusResponse;
  authUser: AuthSessionUser;
  desktopThemePref: DeviceThemePreference;
  mobileThemePref: DeviceThemePreference;
  customThemes: CustomThemePreset[];
  onPreviewDesktopTheme: (pref: DeviceThemePreference | null) => void;
  onSaveDeviceTheme: (
    scope: ThemeDeviceScope,
    nextPref: DeviceThemePreference,
  ) => Promise<void>;
  onSaveCustomTheme: (
    preset: CustomThemePreset,
    applyToScope?: ThemeDeviceScope,
  ) => Promise<void>;
  onDeleteCustomTheme: (presetId: string) => Promise<void>;
  onResetAllThemeCustomizations: () => Promise<void>;
  onRestoreDefaultTwelveThemes: () => Promise<void>;
  onImportThemeBundle: (bundle: ParsedThemeImportBundle) => Promise<void>;
  reducedMotion: boolean;
  onToggleReducedMotion: () => Promise<void> | void;
  devices: DeviceSummary[];
  revokingDeviceId: string | null;
  onRevokeDevice: (deviceId: string) => Promise<void>;
  onSignOut: () => void;
  onToggleEmergencyPause: () => void;
  pauseUpdating: boolean;
  onSaveAiPreferences: (prefs: Omit<AiProviderPreferences, 'updatedAt'>) => Promise<void>;
  onTestAiProvider: (providerId: AiProviderId) => Promise<{ ok: boolean; message: string }>;
  onResetSessionState: () => Promise<void>;
}) {
  const [resetting, setResetting] = useState(false);
  const [confirmRevokeId, setConfirmRevokeId] = useState<string | null>(null);

  const catalog = status.aiProviders ?? [];
  const excludedProviders = status.excludedPaidProviders ?? EXCLUDED_PAID_PROVIDERS;
  const diagnosticLogs = status.diagnosticLogs ?? [];
  const initialAiProvider: AiProviderId = status.aiPreferences?.aiProvider ?? 'gemini';
  const [selectedProvider, setSelectedProvider] = useState<AiProviderId>(initialAiProvider);
  const [selectedModel, setSelectedModel] = useState<string>(
    status.aiPreferences?.aiModel ?? status.aiEngine.model,
  );
  const [routingMode, setRoutingMode] = useState<AiRoutingMode>(
    status.aiPreferences?.routingMode ?? 'manual',
  );
  const [allowProviderFallback, setAllowProviderFallback] = useState<boolean>(
    status.aiPreferences?.allowProviderFallback ?? true,
  );
  const [disabledProviders, setDisabledProviders] = useState<AiProviderId[]>(
    status.aiPreferences?.disabledProviders ?? [],
  );
  const [providerPriorityOrder, setProviderPriorityOrder] = useState<AiProviderId[]>(
    normalizeProviderPriorityOrder(
      status.aiPreferences?.providerPriorityOrder ?? DEFAULT_PROVIDER_PRIORITY_ORDER,
    ),
  );
  const [allowThirdPartyProviders, setAllowThirdPartyProviders] = useState<boolean>(
    status.aiPreferences?.allowThirdPartyProviders ?? true,
  );
  const [showDiagnostics, setShowDiagnostics] = useState<boolean>(false);
  const [nowMs, setNowMs] = useState<number>(() => Date.now());
  const [savingAiPrefs, setSavingAiPrefs] = useState(false);
  const [aiPrefsFeedback, setAiPrefsFeedback] = useState<string | null>(null);
  const [aiPrefsError, setAiPrefsError] = useState<string | null>(null);
  const [testingProviderId, setTestingProviderId] = useState<AiProviderId | null>(null);
  const [testResults, setTestResults] = useState<
    Partial<Record<AiProviderId, { ok: boolean; message: string }>>
  >({});

  useEffect(() => {
    if (!status.aiPreferences) return;
    setSelectedProvider(status.aiPreferences.aiProvider);
    setSelectedModel(status.aiPreferences.aiModel);
    setRoutingMode(status.aiPreferences.routingMode);
    setAllowProviderFallback(status.aiPreferences.allowProviderFallback);
    setDisabledProviders(status.aiPreferences.disabledProviders ?? []);
    setProviderPriorityOrder(
      normalizeProviderPriorityOrder(status.aiPreferences.providerPriorityOrder),
    );
    setAllowThirdPartyProviders(
      typeof status.aiPreferences.allowThirdPartyProviders === 'boolean'
        ? status.aiPreferences.allowThirdPartyProviders
        : true,
    );
  }, [
    status.aiPreferences?.aiProvider,
    status.aiPreferences?.aiModel,
    status.aiPreferences?.routingMode,
    status.aiPreferences?.allowProviderFallback,
    status.aiPreferences?.allowThirdPartyProviders,
    status.aiPreferences?.updatedAt,
  ]);

  const hasLiveCountdown = catalog.some(
    (p) => Boolean(p.cooldownUntil || p.health?.quota?.rateLimitResetAt),
  );

  useEffect(() => {
    if (!hasLiveCountdown) return;
    const id = window.setInterval(() => {
      setNowMs(Date.now());
    }, 1000);
    return () => window.clearInterval(id);
  }, [hasLiveCountdown]);

  const orderedCatalog = useMemo(() => {
    const map = new Map(catalog.map((p) => [p.id, p]));
    return providerPriorityOrder
      .map((id) => map.get(id))
      .filter((entry): entry is NonNullable<typeof entry> => Boolean(entry));
  }, [catalog, providerPriorityOrder]);

  const activeCatalogEntry =
    orderedCatalog.find((p) => p.id === selectedProvider) ?? orderedCatalog[0] ?? catalog[0];
  const freeModelsForSelected = (activeCatalogEntry?.models ?? []).filter(
    (m) => m.isFreeTierEligible,
  );

  const handleSelectProvider = (providerId: AiProviderId) => {
    setSelectedProvider(providerId);
    const entry = catalog.find((p) => p.id === providerId);
    const eligibleModels = (entry?.models ?? []).filter((m) => m.isFreeTierEligible);
    if (entry && !eligibleModels.some((m) => m.id === selectedModel)) {
      setSelectedModel(eligibleModels[0]?.id ?? entry.defaultModel);
    }
    setAiPrefsFeedback(null);
    setAiPrefsError(null);
  };

  const handleToggleProviderEnabled = (providerId: AiProviderId) => {
    setDisabledProviders((prev) => {
      if (prev.includes(providerId)) {
        return prev.filter((id) => id !== providerId);
      }
      return [...prev, providerId];
    });
    setAiPrefsFeedback(null);
    setAiPrefsError(null);
  };

  const handleMovePriority = (providerId: AiProviderId, direction: -1 | 1) => {
    setProviderPriorityOrder((prev) => {
      const idx = prev.indexOf(providerId);
      if (idx === -1) return prev;
      const targetIdx = idx + direction;
      if (targetIdx < 0 || targetIdx >= prev.length) return prev;
      const next = [...prev];
      const [moved] = next.splice(idx, 1);
      next.splice(targetIdx, 0, moved);
      return next;
    });
    setAiPrefsFeedback(null);
    setAiPrefsError(null);
  };

  const handleRunProviderTest = async (providerId: AiProviderId) => {
    setTestingProviderId(providerId);
    try {
      const outcome = await onTestAiProvider(providerId);
      setTestResults((prev) => ({ ...prev, [providerId]: outcome }));
    } catch (err) {
      setTestResults((prev) => ({
        ...prev,
        [providerId]: {
          ok: false,
          message: err instanceof Error ? err.message : 'Connectivity test failed.',
        },
      }));
    } finally {
      setTestingProviderId(null);
    }
  };

  const handleSaveAiConfig = async (e: React.FormEvent) => {
    e.preventDefault();
    setSavingAiPrefs(true);
    setAiPrefsFeedback(null);
    setAiPrefsError(null);
    try {
      const cleanDisabled = disabledProviders.filter((id) => id !== selectedProvider);
      await onSaveAiPreferences({
        aiProvider: selectedProvider,
        aiModel: selectedModel,
        routingMode,
        allowProviderFallback,
        disabledProviders: cleanDisabled,
        providerPriorityOrder,
        allowThirdPartyProviders,
        freeOnlyMode: true,
        monthlySpendLimitUsd: 0,
      });
      setDisabledProviders(cleanDisabled);
      setAiPrefsFeedback(
        'Free-only AI provider priority, quota rules, and privacy settings saved to Firestore.',
      );
    } catch (err) {
      setAiPrefsError(
        err instanceof Error ? err.message : 'Unable to save AI provider preferences.',
      );
    } finally {
      setSavingAiPrefs(false);
    }
  };

  const handleReset = async () => {
    setResetting(true);
    try {
      await onResetSessionState();
    } finally {
      setResetting(false);
    }
  };

  return (
    <div className="space-y-6">
      <ThemeStudioPanel
        desktopPref={desktopThemePref}
        mobilePref={mobileThemePref}
        customThemes={customThemes}
        reducedMotion={reducedMotion}
        onToggleReducedMotion={onToggleReducedMotion}
        onPreviewDesktop={onPreviewDesktopTheme}
        onSaveDevicePreference={onSaveDeviceTheme}
        onSaveCustomTheme={onSaveCustomTheme}
        onDeleteCustomTheme={onDeleteCustomTheme}
        onResetAllCustomizations={onResetAllThemeCustomizations}
        onRestoreDefaultTwelveThemes={onRestoreDefaultTwelveThemes}
        onImportThemeBundle={onImportThemeBundle}
      />

      {/* Free-Only Multi-Provider AI Router & Quota Controls (Zero Client Keys · $0.00 Spend Cap) */}
      <form
        onSubmit={handleSaveAiConfig}
        className="lux-card p-6 space-y-5"
      >
        <div className="flex flex-col sm:flex-row sm:items-center justify-between gap-4 border-b lux-border pb-5">
          <div>
            <div className="flex flex-wrap items-center gap-2">
              <h2 className="font-display text-lg font-semibold lux-text">
                Free-Only Multi-Provider AI Router
              </h2>
              <span
                className="text-[11px] font-mono px-2 py-0.5 rounded-md border lux-border lux-surface-elevated"
                style={{ color: 'var(--lux-success)' }}
              >
                Free-Only Policy · $0.00 Paid Cap
              </span>
            </div>
            <p className="text-sm lux-muted mt-1">
              5 verified free AI providers with server-side secrets only. Paid APIs and paid models are permanently blocked.
            </p>
          </div>
          <div className="text-xs font-mono tabular-nums lux-muted text-left sm:text-right shrink-0 space-y-0.5">
            <p className="lux-text">
              Active: {status.aiPreferences?.aiProvider ?? 'gemini'} · {status.aiEngine.model}
            </p>
            {status.aiUsage && (
              <>
                <p>
                  Requests Today: {status.aiUsage.requestsToday} · In{' '}
                  {status.aiUsage.estimatedInputTokens.toLocaleString()} tok / Out{' '}
                  {status.aiUsage.estimatedOutputTokens.toLocaleString()} tok
                </p>
                <p>
                  Cloudflare Neurons:{' '}
                  {status.aiUsage.neuronsUsedToday !== null
                    ? `${status.aiUsage.neuronsUsedToday.toLocaleString()} / ${(status.aiUsage.neuronsDailyLimit ?? 10000).toLocaleString()}`
                    : '0 / 10,000'}
                </p>
              </>
            )}
          </div>
        </div>

        {/* Routing Mode Switch */}
        <div className="grid grid-cols-1 md:grid-cols-2 gap-3">
          <button
            type="button"
            onClick={() => {
              setRoutingMode('manual');
              setAiPrefsFeedback(null);
            }}
            className={`rounded-xl border p-4 text-left transition-all space-y-1 ${
              routingMode === 'manual' ? 'lux-surface-elevated' : 'lux-surface'
            }`}
            style={routingMode === 'manual' ? { borderColor: 'var(--lux-primary)' } : undefined}
          >
            <div className="flex items-center justify-between gap-2">
              <span className="font-display text-sm font-semibold lux-text">
                Manual Free Provider Selection
              </span>
              <span className="text-[11px] font-mono" style={{ color: 'var(--lux-primary)' }}>
                {routingMode === 'manual' ? 'Selected' : 'Switch'}
              </span>
            </div>
            <p className="text-xs lux-muted">
              Pins requests to your selected free provider and allowlisted free model.
            </p>
          </button>

          <button
            type="button"
            onClick={() => {
              setRoutingMode('automatic_free');
              setAiPrefsFeedback(null);
            }}
            className={`rounded-xl border p-4 text-left transition-all space-y-1 ${
              routingMode === 'automatic_free' ? 'lux-surface-elevated' : 'lux-surface'
            }`}
            style={
              routingMode === 'automatic_free'
                ? { borderColor: 'var(--lux-primary)' }
                : undefined
            }
          >
            <div className="flex items-center justify-between gap-2">
              <span className="font-display text-sm font-semibold lux-text flex items-center gap-1.5">
                <Zap className="h-3.5 w-3.5" style={{ color: 'var(--lux-primary)' }} />
                <span>Automatic Free Router</span>
              </span>
              <span className="text-[11px] font-mono" style={{ color: 'var(--lux-primary)' }}>
                {routingMode === 'automatic_free' ? 'Selected' : 'Switch'}
              </span>
            </div>
            <p className="text-xs lux-muted">
              Routes automatically by configured priority order across healthy verified free providers (skipping cooldown, exhausted, and unverified providers).
            </p>
          </button>
        </div>

        {/* 6 Free Providers Grid (Ordered by Priority) */}
        <div className="grid grid-cols-1 md:grid-cols-2 xl:grid-cols-3 gap-4">
          {orderedCatalog.map((provider, idx) => {
            const isSelected = provider.id === selectedProvider;
            const isDisabled = disabledProviders.includes(provider.id);
            const blockedByPrivacy = !allowThirdPartyProviders && provider.id !== 'gemini';
            const eligibility = formatEligibilityLabel(
              isDisabled ? 'unavailable' : provider.eligibilityStatus,
            );
            const quota = provider.health?.quota;
            const testOutcome = testResults[provider.id];
            const countdown = formatResetCountdown(
              provider.cooldownUntil ?? quota?.rateLimitResetAt,
              nowMs,
            );
            const neuronPercent =
              quota?.neuronsDailyLimit && quota.neuronsUsedToday !== null
                ? Math.min(100, Math.round((quota.neuronsUsedToday / quota.neuronsDailyLimit) * 100))
                : null;

            return (
              <div
                key={provider.id}
                className={`rounded-xl border p-4 flex flex-col justify-between gap-3 transition-all ${
                  isSelected ? 'lux-surface-elevated' : 'lux-surface'
                } ${isDisabled || blockedByPrivacy ? 'opacity-75' : ''}`}
                style={isSelected ? { borderColor: 'var(--lux-primary)' } : undefined}
              >
                <div className="space-y-2">
                  <div className="flex items-start justify-between gap-2">
                    <button
                      type="button"
                      onClick={() => handleSelectProvider(provider.id)}
                      className="text-left focus:outline-none min-w-0"
                    >
                      <span className="font-display text-sm font-semibold lux-text block truncate">
                        #{idx + 1} · {provider.displayName}
                      </span>
                      <span className="text-[11px] font-mono block" style={{ color: eligibility.color }}>
                        {isDisabled
                          ? 'Disabled by user'
                          : blockedByPrivacy
                            ? 'Blocked by Privacy Lock'
                            : eligibility.label}{' '}
                        · {formatVerificationLabel(provider.verificationStatus)}
                      </span>
                    </button>

                    <div className="flex items-center gap-1 shrink-0">
                      <button
                        type="button"
                        onClick={() => handleMovePriority(provider.id, -1)}
                        disabled={idx === 0}
                        aria-label={`Move ${provider.displayName} higher`}
                        title="Higher priority"
                        className="lux-btn-secondary h-7 w-7 inline-flex items-center justify-center rounded-md disabled:opacity-35"
                      >
                        <ArrowUp className="h-3.5 w-3.5" />
                      </button>
                      <button
                        type="button"
                        onClick={() => handleMovePriority(provider.id, 1)}
                        disabled={idx === orderedCatalog.length - 1}
                        aria-label={`Move ${provider.displayName} lower`}
                        title="Lower priority"
                        className="lux-btn-secondary h-7 w-7 inline-flex items-center justify-center rounded-md disabled:opacity-35"
                      >
                        <ArrowDown className="h-3.5 w-3.5" />
                      </button>
                      <button
                        type="button"
                        onClick={() => handleToggleProviderEnabled(provider.id)}
                        disabled={isSelected}
                        title={
                          isSelected
                            ? 'Active provider stays enabled'
                            : isDisabled
                              ? 'Enable provider'
                              : 'Disable provider'
                        }
                        className="lux-btn-secondary h-7 px-2 rounded-md text-[11px] font-mono disabled:opacity-45"
                      >
                        {isDisabled ? 'Off' : 'On'}
                      </button>
                    </div>
                  </div>

                  <div className="text-[11px] font-mono lux-muted">
                    {provider.models.length} models ·{' '}
                    {[
                      provider.capabilities.chat ? 'Chat' : null,
                      provider.capabilities.streaming ? 'Stream' : null,
                      provider.capabilities.toolCalling ? 'Tools' : null,
                      provider.capabilities.structuredJson ? 'JSON' : null,
                      provider.capabilities.tts ? 'Audio/TTS' : null,
                    ]
                      .filter(Boolean)
                      .join(' · ')}
                  </div>

                  <p className="text-[11px] font-mono lux-muted truncate" title={provider.keyConfiguredLabel}>
                    Key: {provider.keyConfiguredLabel} ·{' '}
                    <span style={{ color: provider.configured ? 'var(--lux-success)' : 'var(--lux-warning)' }}>
                      {provider.configured ? 'Configured' : 'Missing on server'}
                    </span>
                  </p>

                  <p className="text-xs lux-muted leading-relaxed">
                    {provider.pricingDisclosure}
                  </p>

                  {quota && (
                    <div className="rounded-lg border lux-border lux-surface-interactive p-2.5 text-[11px] font-mono tabular-nums space-y-1">
                      <p className="lux-text">
                        Req: {quota.requestsToday}
                        {quota.requestsRemaining !== null
                          ? ` (${quota.requestsRemaining} left)`
                          : ''}{' '}
                        · In: {quota.estimatedInputTokens.toLocaleString()} · Out:{' '}
                        {quota.estimatedOutputTokens.toLocaleString()}
                      </p>
                      {quota.neuronsDailyLimit !== null && (
                        <div className="space-y-1">
                          <div className="flex items-center justify-between text-[11px] lux-text">
                            <span>Neurons</span>
                            <span>
                              {(quota.neuronsUsedToday ?? 0).toLocaleString()} /{' '}
                              {quota.neuronsDailyLimit.toLocaleString()}
                            </span>
                          </div>
                          <div className="h-1.5 w-full rounded-full border lux-border lux-surface overflow-hidden">
                            <div
                              className="h-full transition-all"
                              style={{
                                width: `${neuronPercent ?? 0}%`,
                                backgroundColor:
                                  (neuronPercent ?? 0) >= 90
                                    ? 'var(--lux-danger)'
                                    : 'var(--lux-primary)',
                              }}
                            />
                          </div>
                        </div>
                      )}
                      <p className="lux-muted truncate" title={quota.quotaLabel}>
                        {quota.quotaLabel || 'Quota information unavailable'}
                      </p>
                      {(countdown || provider.health?.lastSuccessAt) && (
                        <p className="lux-muted">
                          {countdown ? `Reset: ${countdown}` : 'Reset: UTC / dynamic'}
                          {provider.health?.lastSuccessAt
                            ? ` · Last OK: ${formatTimestamp(provider.health.lastSuccessAt)}`
                            : ''}
                        </p>
                      )}
                    </div>
                  )}

                  {provider.cooldownReason && (
                    <p className="text-[11px]" style={{ color: 'var(--lux-danger)' }}>
                      Cooldown: {provider.cooldownReason}
                    </p>
                  )}

                  {provider.health?.lastError && !provider.cooldownReason && (
                    <p className="text-[11px]" style={{ color: 'var(--lux-warning)' }}>
                      Last notice: {provider.health.lastError}
                    </p>
                  )}

                  {testOutcome && (
                    <p
                      className="text-[11px] font-medium"
                      style={{
                        color: testOutcome.ok ? 'var(--lux-success)' : 'var(--lux-danger)',
                      }}
                    >
                      {testOutcome.message}
                    </p>
                  )}
                </div>

                <div className="flex items-center justify-between gap-2 pt-2 border-t lux-border">
                  <button
                    type="button"
                    onClick={() => handleSelectProvider(provider.id)}
                    className={`h-8 px-3 rounded-lg text-xs font-medium ${
                      isSelected ? 'lux-btn-primary' : 'lux-btn-secondary'
                    }`}
                  >
                    {isSelected ? 'Selected' : 'Select'}
                  </button>

                  <button
                    type="button"
                    disabled={
                      testingProviderId !== null || !provider.configured || status.emergencyPause
                    }
                    onClick={() => void handleRunProviderTest(provider.id)}
                    className="lux-btn-secondary inline-flex items-center gap-1.5 h-8 px-3 rounded-lg text-xs font-medium disabled:opacity-45"
                  >
                    <Wifi className="h-3.5 w-3.5" />
                    <span>
                      {testingProviderId === provider.id ? 'Testing...' : 'Test Connection'}
                    </span>
                  </button>
                </div>
              </div>
            );
          })}
        </div>

        {/* Excluded Paid Providers Notice */}
        <div className="rounded-xl border lux-border lux-surface-elevated p-4 space-y-2">
          <div className="flex items-center gap-2 text-xs font-semibold lux-text">
            <ShieldAlert className="h-4 w-4 shrink-0" style={{ color: 'var(--lux-warning)' }} />
            <span>Excluded Paid Providers (Hard-Blocked in Free-Only Mode)</span>
          </div>
          <div className="space-y-1">
            {excludedProviders.map((excluded) => (
              <p key={excluded.id} className="text-xs lux-muted">
                <strong className="lux-text">{excluded.displayName}</strong> — {excluded.reason}
              </p>
            ))}
          </div>
        </div>

        {/* Free Model Selector & Routing Options */}
        <div className="grid grid-cols-1 md:grid-cols-2 gap-4">
          <div className="space-y-2">
            <label htmlFor="ai-model-select" className="block text-sm font-medium lux-text">
              Free Allowlisted Model ({activeCatalogEntry?.displayName ?? selectedProvider})
            </label>
            <select
              id="ai-model-select"
              value={selectedModel}
              onChange={(e) => setSelectedModel(e.target.value)}
              className="w-full h-10 rounded-lg border lux-border lux-surface px-3 text-sm lux-text focus:outline-none focus:ring-2 focus:ring-[var(--lux-primary)]"
            >
              {freeModelsForSelected.map((m) => (
                <option key={m.id} value={m.id}>
                  {m.label} — {m.pricingSummary}
                </option>
              ))}
            </select>
            {activeCatalogEntry && (
              <p className="text-xs lux-muted">{activeCatalogEntry.privacyDisclosure}</p>
            )}
          </div>

          <div className="rounded-lg border lux-border lux-surface-elevated p-4 space-y-1 text-xs">
            <p className="font-semibold lux-text">Cost Guardrail: $0.00 Paid Spend Enforced</p>
            <p className="lux-muted leading-relaxed">
              Paid models, paid OpenRouter tiers, and pay-as-you-go providers return HTTP 403{' '}
              <code>PAID_MODEL_BLOCKED_FREE_ONLY</code>. Zero billing cards or spend-cap unlocks exist.
            </p>
          </div>
        </div>

        <div className="grid grid-cols-1 md:grid-cols-2 gap-4">
          <label className="flex items-start justify-between gap-4 rounded-lg border lux-border lux-surface-elevated p-4 cursor-pointer">
            <div className="space-y-0.5">
              <span className="block text-sm font-medium lux-text">
                Automatic Quota Rotation &amp; Fallback
              </span>
              <span className="block text-xs lux-muted">
                Rotates across eligible verified free providers in your priority order on cooldown, 429 limit, or transient 5xx failure.
              </span>
            </div>
            <input
              type="checkbox"
              checked={allowProviderFallback}
              onChange={(e) => setAllowProviderFallback(e.target.checked)}
              className="h-4 w-4 mt-1 rounded shrink-0"
              style={{ accentColor: 'var(--lux-primary)' }}
            />
          </label>

          <label className="flex items-start justify-between gap-4 rounded-lg border lux-border lux-surface-elevated p-4 cursor-pointer">
            <div className="space-y-0.5">
              <span className="block text-sm font-medium lux-text">
                Third-Party Free AI Processing Consent
              </span>
              <span className="block text-xs lux-muted">
                Allows prompts to route to Groq, SambaNova, Cloudflare, or OpenRouter when needed. Turn off to stay strictly on Google Gemini.
              </span>
            </div>
            <input
              type="checkbox"
              checked={allowThirdPartyProviders}
              onChange={(e) => setAllowThirdPartyProviders(e.target.checked)}
              className="h-4 w-4 mt-1 rounded shrink-0"
              style={{ accentColor: 'var(--lux-primary)' }}
            />
          </label>
        </div>

        {/* Collapsible AI Routing Diagnostics */}
        <div className="rounded-xl border lux-border lux-surface-elevated overflow-hidden">
          <button
            type="button"
            onClick={() => setShowDiagnostics((prev) => !prev)}
            className="w-full px-4 py-3 flex items-center justify-between text-left hover:opacity-90"
          >
            <div className="flex items-center gap-2 text-xs font-semibold lux-text">
              <Activity className="h-4 w-4" style={{ color: 'var(--lux-primary)' }} />
              <span>AI Routing Diagnostics &amp; Fallback History ({diagnosticLogs.length})</span>
            </div>
            {showDiagnostics ? (
              <ChevronUp className="h-4 w-4 lux-muted" />
            ) : (
              <ChevronDown className="h-4 w-4 lux-muted" />
            )}
          </button>

          {showDiagnostics && (
            <div className="border-t lux-border p-4 space-y-2 max-h-64 overflow-y-auto">
              {diagnosticLogs.length === 0 ? (
                <p className="text-xs lux-muted">
                  No routing events recorded in this session yet. Send an AI request or run a connection test to inspect live routing telemetry.
                </p>
              ) : (
                <div className="divide-y divide-[var(--lux-border)] text-xs font-mono tabular-nums">
                  {diagnosticLogs.slice(0, 20).map((entry) => (
                    <div key={entry.id} className="py-2 flex flex-col sm:flex-row sm:items-center justify-between gap-1">
                      <div className="min-w-0">
                        <p className="lux-text truncate">
                          {entry.requestedProvider} → {entry.actualProvider ?? 'none'} ({entry.actualModel ?? entry.requestedModel}) · {entry.taskType}
                        </p>
                        {entry.fallbackReason && (
                          <p className="text-[11px] lux-muted truncate">{entry.fallbackReason}</p>
                        )}
                        {entry.errorSummary && (
                          <p className="text-[11px]" style={{ color: 'var(--lux-danger)' }}>
                            {entry.errorCode}: {entry.errorSummary}
                          </p>
                        )}
                      </div>
                      <div className="text-[11px] lux-muted shrink-0">
                        {entry.latencyMs}ms · {entry.inputTokens}/{entry.outputTokens} tok ·{' '}
                        <span style={{ color: entry.success ? 'var(--lux-success)' : 'var(--lux-danger)' }}>
                          {entry.success ? 'OK' : 'Failed'}
                        </span>
                      </div>
                    </div>
                  ))}
                </div>
              )}
            </div>
          )}
        </div>

        {status.aiUsage?.lastError && (
          <p className="text-xs" style={{ color: 'var(--lux-warning)' }}>
            Last provider notice: {status.aiUsage.lastError}
          </p>
        )}
        {aiPrefsFeedback && (
          <p className="text-sm" style={{ color: 'var(--lux-success)' }}>
            {aiPrefsFeedback}
          </p>
        )}
        {aiPrefsError && (
          <p className="text-sm" style={{ color: 'var(--lux-danger)' }}>
            {aiPrefsError}
          </p>
        )}

        <div className="flex flex-wrap items-center justify-between gap-3 pt-1">
          <span className="text-xs font-mono lux-muted">
            Last updated: {formatTimestamp(status.aiPreferences?.updatedAt ?? null)}
          </span>
          <button
            type="submit"
            disabled={savingAiPrefs || status.emergencyPause}
            className="lux-btn-primary inline-flex items-center justify-center h-10 px-5 rounded-lg text-sm font-semibold disabled:opacity-50 whitespace-nowrap"
          >
            {savingAiPrefs ? 'Saving...' : 'Save Free AI Settings'}
          </button>
        </div>
      </form>

      {/* Security, Auth & Safety Controls */}
      <div className="lux-card p-6 space-y-6">
        <div className="flex flex-col sm:flex-row sm:items-center justify-between gap-4 border-b lux-border pb-5">
          <div className="flex items-start gap-3">
            <ShieldCheck
              className="h-5 w-5 shrink-0 mt-0.5"
              style={{ color: 'var(--lux-primary)' }}
            />
            <div>
              <h2 className="font-display text-lg font-semibold lux-text">
                Security, Auth &amp; Safety Controls
              </h2>
              <p className="text-sm lux-muted mt-1">
                Emergency stop switch, Firebase ID token verification, user-isolated Firestore rules, and rate limits.
              </p>
            </div>
          </div>

          <button
            type="button"
            onClick={onToggleEmergencyPause}
            disabled={pauseUpdating}
            className={`inline-flex items-center gap-2 h-10 px-4 rounded-lg text-sm font-medium whitespace-nowrap shrink-0 disabled:opacity-60 ${
              status.emergencyPause ? 'lux-btn-success' : 'lux-btn-danger'
            }`}
          >
            {status.emergencyPause ? (
              <>
                <PlayCircle className="h-4 w-4" />
                <span>Resume System</span>
              </>
            ) : (
              <>
                <PauseCircle className="h-4 w-4" />
                <span>Activate Emergency Pause</span>
              </>
            )}
          </button>
        </div>

        <div className="divide-y divide-[var(--lux-border)] text-sm">
          <div className="py-3.5 flex flex-col sm:flex-row sm:items-center justify-between gap-2">
            <div>
              <p className="font-medium lux-text">Authenticated Firebase Account</p>
              <p className="text-xs lux-muted">
                {authUser.email ?? 'Authenticated User'} · UID {authUser.uid}
              </p>
            </div>
            <button
              type="button"
              onClick={onSignOut}
              className="lux-btn-secondary h-8 px-3 rounded-lg text-xs font-medium whitespace-nowrap self-start sm:self-auto"
            >
              Sign Out
            </button>
          </div>

          <div className="py-3.5 flex flex-col sm:flex-row sm:items-center justify-between gap-2">
            <div>
              <p className="font-medium lux-text">Server API Key Isolation</p>
              <p className="text-xs lux-muted">
                Gemini, Groq, SambaNova Cloud, Cloudflare Workers AI, and OpenRouter secrets remain strictly on the Node.js backend and are never bundled into React or Android code.
              </p>
            </div>
            <span className="font-mono text-xs lux-text whitespace-nowrap">
              {status.aiEngine.apiKeyConfigured ? 'Active provider env detected' : 'Not Configured'}
            </span>
          </div>

          <div className="py-3.5 flex flex-col sm:flex-row sm:items-center justify-between gap-2">
            <div>
              <p className="font-medium lux-text">API Rate Limiting &amp; Free-Tier Guard</p>
              <p className="text-xs lux-muted">
                Express routes enforce IP throttling and daily quota guards ({status.aiEngine.requestsUsedToday}/{status.aiEngine.dailyRequestLimit} used).
              </p>
            </div>
            <span
              className="font-mono text-xs whitespace-nowrap"
              style={{ color: 'var(--lux-success)' }}
            >
              Enforced
            </span>
          </div>

          <div className="py-3.5 flex flex-col sm:flex-row sm:items-center justify-between gap-2">
            <div>
              <p className="font-medium lux-text">User Authentication &amp; Firestore Rules</p>
              <p className="text-xs lux-muted">{status.database.statusLabel}</p>
            </div>
            <span
              className="font-mono text-xs whitespace-nowrap"
              style={{
                color: status.database.firestoreConnected
                  ? 'var(--lux-success)'
                  : 'var(--lux-warning)',
              }}
            >
              {status.database.firestoreConnected ? 'Active & Isolated' : 'Not Configured'}
            </span>
          </div>

          <div className="py-3.5 space-y-2.5">
            <p className="font-medium lux-text">Registered Devices ({devices.length})</p>
            {devices.length === 0 ? (
              <p className="text-xs lux-muted">No registered devices loaded yet.</p>
            ) : (
              <div className="space-y-2">
                {devices.map((dev) => (
                  <div
                    key={dev.id}
                    className="flex flex-col sm:flex-row sm:items-center justify-between gap-2 rounded-lg border lux-border px-3 py-2 text-xs lux-muted"
                  >
                    <div>
                      <span className="font-medium lux-text">
                        {dev.userNickname || dev.deviceName}
                      </span>{' '}
                      <span>({dev.platform})</span>
                      <p className="font-mono text-[11px] lux-muted">
                        {dev.status} · Last seen {formatTimestamp(dev.lastSeenAt)}
                      </p>
                    </div>
                    {dev.status === 'active' ? (
                      confirmRevokeId === dev.id ? (
                        <div className="flex items-center gap-2 shrink-0">
                          <button
                            type="button"
                            disabled={revokingDeviceId === dev.id}
                            onClick={() => {
                              void onRevokeDevice(dev.id).then(() => setConfirmRevokeId(null));
                            }}
                            className="lux-btn-danger h-7 px-2.5 rounded-md text-xs font-medium disabled:opacity-50"
                          >
                            {revokingDeviceId === dev.id ? 'Revoking...' : 'Confirm Revoke'}
                          </button>
                          <button
                            type="button"
                            onClick={() => setConfirmRevokeId(null)}
                            className="lux-btn-secondary h-7 px-2.5 rounded-md text-xs"
                          >
                            Cancel
                          </button>
                        </div>
                      ) : (
                        <button
                          type="button"
                          onClick={() => setConfirmRevokeId(dev.id)}
                          className="h-7 px-2.5 rounded-md border text-xs font-medium self-start sm:self-auto"
                          style={{
                            borderColor: 'var(--lux-danger)',
                            color: 'var(--lux-danger)',
                          }}
                        >
                          Revoke Device
                        </button>
                      )
                    ) : (
                      <span className="font-mono text-xs" style={{ color: 'var(--lux-danger)' }}>
                        Permanently revoked
                      </span>
                    )}
                  </div>
                ))}
              </div>
            )}
          </div>
        </div>

        <div className="pt-2 flex items-center justify-between gap-4 border-t lux-border">
          <p className="text-xs lux-muted">
            Reset local session pause flag and runtime defaults without deleting Firestore records.
          </p>
          <button
            type="button"
            onClick={handleReset}
            disabled={resetting}
            className="lux-btn-secondary inline-flex items-center gap-2 h-10 px-4 rounded-lg text-xs font-medium whitespace-nowrap shrink-0 disabled:opacity-60"
          >
            <RotateCcw className="h-3.5 w-3.5" />
            <span>{resetting ? 'Resetting...' : 'Reset Session State'}</span>
          </button>
        </div>
      </div>
    </div>
  );
}

function ActivityHistoryPanel({
  logs,
  onDeleteActivityLog,
  onDeleteActivityLogsBatch,
  onClearAllActivityLogs,
}: {
  logs: SystemStatusResponse['activityLogs'];
  onDeleteActivityLog: (logId: string) => Promise<void>;
  onDeleteActivityLogsBatch: (logIds: string[]) => Promise<number>;
  onClearAllActivityLogs: () => Promise<number>;
}) {
  const [categoryFilter, setCategoryFilter] = useState<'all' | ActivityCategory>('all');
  const [searchQuery, setSearchQuery] = useState('');
  const [selectedIds, setSelectedIds] = useState<Set<string>>(new Set());
  const [confirmRowId, setConfirmRowId] = useState<string | null>(null);
  const [confirmClearAll, setConfirmClearAll] = useState(false);
  const [busyAction, setBusyAction] = useState<string | null>(null);
  const [historyError, setHistoryError] = useState<string | null>(null);

  const filteredLogs = useMemo(() => {
    const q = searchQuery.trim().toLowerCase();
    return logs.filter((entry) => {
      if (categoryFilter !== 'all' && entry.category !== categoryFilter) return false;
      if (!q) return true;
      return (
        entry.action.toLowerCase().includes(q) ||
        entry.detail.toLowerCase().includes(q) ||
        entry.actor.toLowerCase().includes(q)
      );
    });
  }, [logs, categoryFilter, searchQuery]);

  const allFilteredSelected =
    filteredLogs.length > 0 && filteredLogs.every((entry) => selectedIds.has(entry.id));

  const toggleSelectRow = (id: string) => {
    setSelectedIds((prev) => {
      const next = new Set(prev);
      if (next.has(id)) next.delete(id);
      else next.add(id);
      return next;
    });
  };

  const toggleSelectAllFiltered = () => {
    if (allFilteredSelected) {
      setSelectedIds(new Set());
    } else {
      setSelectedIds(new Set(filteredLogs.map((e) => e.id)));
    }
  };

  const handleDeleteRow = async (logId: string) => {
    setBusyAction(`row:${logId}`);
    setHistoryError(null);
    try {
      await onDeleteActivityLog(logId);
      setSelectedIds((prev) => {
        const next = new Set(prev);
        next.delete(logId);
        return next;
      });
      setConfirmRowId(null);
    } catch (err) {
      setHistoryError(err instanceof Error ? err.message : 'Unable to delete entry.');
    } finally {
      setBusyAction(null);
    }
  };

  const handleBatchDelete = async () => {
    if (selectedIds.size === 0) return;
    setBusyAction('batch');
    setHistoryError(null);
    try {
      await onDeleteActivityLogsBatch(Array.from(selectedIds));
      setSelectedIds(new Set());
    } catch (err) {
      setHistoryError(
        err instanceof Error ? err.message : 'Unable to delete selected entries.',
      );
    } finally {
      setBusyAction(null);
    }
  };

  const handleClearAll = async () => {
    setBusyAction('clear_all');
    setHistoryError(null);
    try {
      await onClearAllActivityLogs();
      setSelectedIds(new Set());
      setConfirmClearAll(false);
    } catch (err) {
      setHistoryError(err instanceof Error ? err.message : 'Unable to clear activity history.');
    } finally {
      setBusyAction(null);
    }
  };

  return (
    <div className="lux-card overflow-hidden">
      <div className="p-5 border-b lux-border flex flex-col gap-4">
        <div className="flex flex-col md:flex-row md:items-center justify-between gap-4">
          <div>
            <h2 className="font-display text-lg font-semibold lux-text">
              Activity &amp; Audit History
            </h2>
            <p className="text-sm lux-muted">
              Verifiable log of real actions taken in this workspace ({filteredLogs.length} entries).
            </p>
          </div>

          <div className="flex flex-wrap items-center gap-2">
            {selectedIds.size > 0 && (
              <>
                <button
                  type="button"
                  disabled={busyAction !== null}
                  onClick={() => void handleBatchDelete()}
                  className="lux-btn-danger inline-flex items-center gap-1.5 h-9 px-3.5 rounded-lg text-xs font-semibold disabled:opacity-50"
                >
                  <Trash2 className="h-3.5 w-3.5" />
                  <span>
                    {busyAction === 'batch'
                      ? 'Deleting...'
                      : `Delete Selected (${selectedIds.size})`}
                  </span>
                </button>
                <button
                  type="button"
                  onClick={() => setSelectedIds(new Set())}
                  className="lux-btn-secondary h-9 px-3 rounded-lg text-xs font-medium"
                >
                  Clear Selection
                </button>
              </>
            )}

            {logs.length > 0 &&
              (confirmClearAll ? (
                <div className="flex items-center gap-2 rounded-lg border lux-border lux-surface-elevated px-2.5 py-1">
                  <span className="text-xs lux-text font-medium">
                    Permanently clear all?
                  </span>
                  <button
                    type="button"
                    disabled={busyAction !== null}
                    onClick={() => void handleClearAll()}
                    className="lux-btn-danger h-7 px-2.5 rounded-md text-xs font-semibold disabled:opacity-50"
                  >
                    {busyAction === 'clear_all' ? 'Clearing...' : 'Confirm Clear All'}
                  </button>
                  <button
                    type="button"
                    onClick={() => setConfirmClearAll(false)}
                    className="lux-btn-secondary h-7 px-2.5 rounded-md text-xs"
                  >
                    Cancel
                  </button>
                </div>
              ) : (
                <button
                  type="button"
                  disabled={busyAction !== null}
                  onClick={() => setConfirmClearAll(true)}
                  className="lux-btn-secondary inline-flex items-center gap-1.5 h-9 px-3.5 rounded-lg text-xs font-medium disabled:opacity-50"
                  style={{ color: 'var(--lux-danger)' }}
                >
                  <Trash2 className="h-3.5 w-3.5" />
                  <span>Clear All</span>
                </button>
              ))}
          </div>
        </div>

        <div className="flex flex-wrap items-center gap-3">
          <div className="relative">
            <Search className="h-4 w-4 lux-muted absolute left-3 top-1/2 -translate-y-1/2 pointer-events-none" />
            <input
              type="search"
              value={searchQuery}
              onChange={(e) => setSearchQuery(e.target.value)}
              placeholder="Search audit log..."
              className="h-10 pl-9 pr-3 rounded-lg border lux-border lux-surface text-sm lux-text focus:outline-none focus:ring-2 focus:ring-[var(--lux-primary)]"
            />
          </div>

          <div className="flex flex-wrap items-center gap-1 p-1 lux-surface-elevated border lux-border rounded-lg">
            {(
              ['all', 'android', 'auth', 'voice', 'ai', 'security', 'preferences', 'system'] as const
            ).map((cat) => (
              <button
                key={cat}
                type="button"
                onClick={() => setCategoryFilter(cat)}
                className={`px-3 py-1.5 text-xs font-medium rounded-md capitalize transition-colors whitespace-nowrap ${
                  categoryFilter === cat
                    ? 'lux-btn-primary font-semibold'
                    : 'lux-muted hover:text-[var(--lux-text)]'
                }`}
              >
                {cat}
              </button>
            ))}
          </div>
        </div>

        {historyError && (
          <div
            role="alert"
            className="rounded-lg border p-3 text-xs flex items-center justify-between gap-2"
            style={{
              borderColor: 'var(--lux-danger)',
              color: 'var(--lux-danger)',
            }}
          >
            <span>{historyError}</span>
            <button
              type="button"
              onClick={() => setHistoryError(null)}
              className="underline text-xs"
            >
              Dismiss
            </button>
          </div>
        )}
      </div>

      {filteredLogs.length === 0 ? (
        <div className="p-8 text-center text-sm lux-muted">
          {logs.length === 0
            ? 'No activity history entries.'
            : 'No audit entries match the current search or category filter.'}
        </div>
      ) : (
        <div className="overflow-x-auto">
          <table className="w-full text-left border-collapse">
            <thead className="lux-table-head">
              <tr className="border-b lux-border text-xs font-medium lux-muted">
                <th className="py-3 pl-5 pr-2 w-10">
                  <input
                    type="checkbox"
                    aria-label="Select all visible history entries"
                    checked={allFilteredSelected}
                    onChange={toggleSelectAllFiltered}
                    className="h-4 w-4 rounded"
                    style={{ accentColor: 'var(--lux-primary)' }}
                  />
                </th>
                <th className="py-3 px-4">Action</th>
                <th className="py-3 px-4">Category</th>
                <th className="py-3 px-4">Actor</th>
                <th className="py-3 px-4 text-right">Timestamp</th>
                <th className="py-3 pr-5 pl-3 text-right">Manage</th>
              </tr>
            </thead>
            <tbody className="divide-y divide-[var(--lux-border)] text-sm">
              {filteredLogs.map((entry) => {
                const isSelected = selectedIds.has(entry.id);
                const isConfirming = confirmRowId === entry.id;
                const isDeletingRow = busyAction === `row:${entry.id}`;
                return (
                  <tr
                    key={entry.id}
                    className="lux-table-row transition-colors"
                  >
                    <td className="py-3.5 pl-5 pr-2 align-top">
                      <input
                        type="checkbox"
                        aria-label={`Select ${entry.action}`}
                        checked={isSelected}
                        onChange={() => toggleSelectRow(entry.id)}
                        className="h-4 w-4 mt-0.5 rounded"
                        style={{ accentColor: 'var(--lux-primary)' }}
                      />
                    </td>
                    <td className="py-3.5 px-4">
                      <p className="font-medium lux-text">{entry.action}</p>
                      <p className="text-xs lux-muted mt-0.5">{entry.detail}</p>
                    </td>
                    <td className="py-3.5 px-4 text-xs capitalize lux-muted whitespace-nowrap">
                      {entry.category}
                    </td>
                    <td className="py-3.5 px-4 text-xs lux-muted whitespace-nowrap">
                      {entry.actor}
                    </td>
                    <td className="py-3.5 px-4 text-right font-mono text-xs tabular-nums lux-muted whitespace-nowrap">
                      {formatTimestamp(entry.timestamp)}
                    </td>
                    <td className="py-3.5 pr-5 pl-3 text-right whitespace-nowrap">
                      {isConfirming ? (
                        <div className="inline-flex items-center gap-1.5">
                          <button
                            type="button"
                            disabled={isDeletingRow}
                            onClick={() => void handleDeleteRow(entry.id)}
                            className="lux-btn-danger h-7 px-2 rounded-md text-xs font-medium disabled:opacity-50"
                          >
                            {isDeletingRow ? 'Deleting...' : 'Confirm'}
                          </button>
                          <button
                            type="button"
                            onClick={() => setConfirmRowId(null)}
                            className="lux-btn-secondary h-7 px-2 rounded-md text-xs"
                          >
                            Cancel
                          </button>
                        </div>
                      ) : (
                        <button
                          type="button"
                          disabled={busyAction !== null}
                          onClick={() => setConfirmRowId(entry.id)}
                          aria-label={`Delete log ${entry.action}`}
                          className="lux-btn-secondary inline-flex items-center justify-center h-7 w-7 rounded-md disabled:opacity-45"
                          style={{ color: 'var(--lux-danger)' }}
                        >
                          <Trash2 className="h-3.5 w-3.5" />
                        </button>
                      )}
                    </td>
                  </tr>
                );
              })}
            </tbody>
          </table>
        </div>
      )}
    </div>
  );
}

function PlatformBoundariesPanel({
  section,
  status,
  devices,
  notifications,
  pairingCode,
  generatingPairingCode,
  revokingDeviceId,
  clearingNotifications,
  companionActionError,
  onGeneratePairingCode,
  onRevokeDevice,
  onRefreshCompanion,
  onClearNotifications,
  onNavigate,
}: {
  section: 'whatsapp-connection' | 'android-device';
  status: SystemStatusResponse;
  devices: DeviceSummary[];
  notifications: WhatsAppNotificationEvent[];
  pairingCode: DevicePairingCodeResponse | null;
  generatingPairingCode: boolean;
  revokingDeviceId: string | null;
  clearingNotifications: boolean;
  companionActionError: string | null;
  onGeneratePairingCode: () => Promise<void>;
  onRevokeDevice: (deviceId: string) => Promise<void>;
  onRefreshCompanion: () => Promise<void>;
  onClearNotifications: () => Promise<void>;
  onNavigate: (section: NavSectionId) => void;
}) {
  const [confirmRevokeId, setConfirmRevokeId] = useState<string | null>(null);
  const [copiedCode, setCopiedCode] = useState(false);

  const backendOrigin =
    typeof window !== 'undefined' ? window.location.origin : 'https://your-backend-origin';

  const handleCopyPairingCode = () => {
    if (!pairingCode?.pairingCode || typeof navigator === 'undefined') return;
    void navigator.clipboard?.writeText(pairingCode.pairingCode).then(() => {
      setCopiedCode(true);
      setTimeout(() => setCopiedCode(false), 2000);
    });
  };

  return (
    <div className="space-y-6">
      <div className="lux-card p-6 space-y-5">
        <div className="flex flex-col sm:flex-row sm:items-center justify-between gap-4 border-b lux-border pb-5">
          <div className="flex items-start gap-3">
            <Smartphone className="h-5 w-5 lux-accent shrink-0 mt-0.5" />
            <div>
              <h2 className="font-display text-lg font-semibold lux-text">
                {section === 'whatsapp-connection'
                  ? 'Personal WhatsApp Notification Bridge & Boundaries'
                  : 'Native Android Companion (Kotlin + Jetpack Compose)'}
              </h2>
              <p className="text-sm lux-muted mt-1">
                {section === 'whatsapp-connection'
                  ? status.whatsappIntegration.statusLabel
                  : status.androidCompanion.statusLabel}
              </p>
            </div>
          </div>
          <div className="flex items-center gap-2 shrink-0">
            <button
              type="button"
              onClick={() => void onRefreshCompanion()}
              className="lux-btn-secondary inline-flex items-center gap-1.5 h-10 px-3.5 rounded-lg text-sm font-medium whitespace-nowrap"
            >
              <RefreshCw className="h-4 w-4" />
              <span>Refresh</span>
            </button>
            <button
              type="button"
              onClick={() => onNavigate('dashboard')}
              className="lux-btn-secondary inline-flex items-center gap-2 h-10 px-4 rounded-lg text-sm font-medium whitespace-nowrap shrink-0"
            >
              <ArrowLeft className="h-4 w-4" />
              <span>Dashboard</span>
            </button>
          </div>
        </div>

        {companionActionError && (
          <div
            role="alert"
            className="rounded-lg lux-alert-danger p-3 text-sm"
          >
            {companionActionError}
          </div>
        )}

        {section === 'android-device' && (
          <div className="grid grid-cols-1 lg:grid-cols-2 gap-6">
            {/* Android Pairing Code Card */}
            <div className="rounded-xl border lux-border lux-surface-elevated p-5 space-y-4">
              <div className="flex items-start justify-between gap-3">
                <div className="flex items-start gap-2.5">
                  <KeyRound className="h-4 w-4 lux-accent mt-1 shrink-0" />
                  <div>
                    <h3 className="font-display text-sm font-semibold lux-text">
                      Pair Native Android Companion
                    </h3>
                    <p className="text-xs lux-muted mt-0.5">
                      Issue a single-use 5-minute pairing code. Sign into the same Firebase account inside the Android app, enter this code, and point the app to this server URL.
                    </p>
                  </div>
                </div>
              </div>

              <div className="rounded-lg lux-input p-3 text-xs space-y-1">
                <span className="lux-muted">Backend Endpoint URL</span>
                <p className="font-mono lux-text break-all">
                  {backendOrigin}
                </p>
              </div>

              {pairingCode ? (
                <div className="rounded-lg lux-alert-success p-4 space-y-2">
                  <div className="flex items-center justify-between gap-2">
                    <span
                      className="text-xs font-medium"
                      style={{ color: 'var(--lux-success)' }}
                    >
                      Single-Use Pairing Code (5-min TTL)
                    </span>
                    <button
                      type="button"
                      onClick={handleCopyPairingCode}
                      className="inline-flex items-center gap-1 text-xs font-medium lux-accent hover:underline"
                    >
                      {copiedCode ? <Check className="h-3.5 w-3.5" /> : <Copy className="h-3.5 w-3.5" />}
                      <span>{copiedCode ? 'Copied' : 'Copy'}</span>
                    </button>
                  </div>
                  <p className="font-mono text-2xl font-semibold tracking-widest lux-text">
                    {pairingCode.pairingCode}
                  </p>
                  <p className="text-xs font-mono lux-muted">
                    Expires: {formatTimestamp(pairingCode.expiresAt)}
                  </p>
                </div>
              ) : null}

              <button
                type="button"
                disabled={generatingPairingCode || status.emergencyPause}
                onClick={() => void onGeneratePairingCode()}
                className="lux-btn-primary inline-flex items-center justify-center gap-2 h-10 px-4 rounded-lg text-sm font-semibold disabled:opacity-50"
              >
                <KeyRound className="h-4 w-4" />
                <span>
                  {generatingPairingCode
                    ? 'Generating Code...'
                    : status.emergencyPause
                      ? 'Paused — Resume to Pair'
                      : 'Generate Single-Use Pairing Code'}
                </span>
              </button>
            </div>

            {/* Android Battery & Notification Setup Guidance */}
            <div className="rounded-xl border lux-border lux-surface-elevated p-5 space-y-3 text-xs">
              <h3 className="font-display text-sm font-semibold lux-text">
                Android Companion Setup &amp; Battery Guidance
              </h3>
              <ol className="space-y-2 lux-muted list-decimal list-inside leading-relaxed">
                <li>
                  Build the Kotlin + Jetpack Compose companion via GitHub Actions CI (<code>.github/workflows/android-build.yml</code>) or Android Studio with <code>google-services.json</code>.
                </li>
                <li>
                  Sign in with the same verified Firebase email/password or Google account used in this Web Console.
                </li>
                <li>
                  Enter the single-use pairing code and grant <span className="font-medium lux-text">Notification Listener Access</span> when prompted.
                </li>
                <li>
                  Disable Android Battery Optimization (<span className="font-mono">Settings → Battery → Unrestricted</span>) so OEM background limits do not kill the listener.
                </li>
              </ol>
              <div className="pt-2 border-t lux-border flex flex-wrap items-center justify-between gap-2 lux-muted">
                <span>
                  Connected Android devices: {status.androidCompanion.connectedDevicesCount}
                </span>
                <span className="font-mono">
                  Last Sync: {formatTimestamp(status.androidCompanion.lastSyncAt)}
                </span>
              </div>
            </div>
          </div>
        )}

        {/* Registered Devices Management (shown in android-device) */}
        {section === 'android-device' && (
          <div className="space-y-3">
            <div className="flex items-center justify-between">
              <h3 className="font-display text-sm font-semibold lux-text">
                Registered Ecosystem Devices ({devices.length})
              </h3>
            </div>
            {devices.length === 0 ? (
              <p className="text-sm lux-muted">
                No devices registered yet.
              </p>
            ) : (
              <div className="divide-y divide-[var(--lux-border)] rounded-xl border lux-border">
                {devices.map((dev) => (
                  <div
                    key={dev.id}
                    className="p-4 flex flex-col sm:flex-row sm:items-center justify-between gap-3 text-sm"
                  >
                    <div className="space-y-1">
                      <div className="flex flex-wrap items-center gap-2">
                        <span className="font-medium lux-text">
                          {dev.userNickname || dev.deviceName}
                        </span>
                        <span className="font-mono text-xs uppercase lux-muted">
                          {dev.platform}
                        </span>
                        <span
                          className="text-xs font-mono"
                          style={{
                            color: dev.status === 'active' ? 'var(--lux-success)' : 'var(--lux-danger)',
                          }}
                        >
                          · {dev.status}
                        </span>
                      </div>
                      <p className="text-xs lux-muted">
                        Device ID: <span className="font-mono">{dev.id}</span>
                        {dev.androidVersion ? ` · Android ${dev.androidVersion}` : ''}
                        {dev.appVersion ? ` · v${dev.appVersion}` : ''}
                      </p>
                      <p className="text-xs lux-muted">
                        Last sync: {formatTimestamp(dev.lastSeenAt)}
                        {dev.platform === 'android'
                          ? ` · Notification Access: ${dev.notificationPermissionGranted ? 'Granted' : 'Not Granted'} · Listener: ${dev.listenerActive ? 'Active' : 'Inactive'}`
                          : ''}
                      </p>
                    </div>

                    {dev.status === 'active' ? (
                      confirmRevokeId === dev.id ? (
                        <div className="flex items-center gap-2 shrink-0">
                          <button
                            type="button"
                            disabled={revokingDeviceId === dev.id}
                            onClick={() => {
                              void onRevokeDevice(dev.id).then(() => setConfirmRevokeId(null));
                            }}
                            className="lux-btn-danger h-9 px-3 rounded-lg text-xs font-medium disabled:opacity-50"
                          >
                            {revokingDeviceId === dev.id ? 'Revoking...' : 'Confirm Revoke'}
                          </button>
                          <button
                            type="button"
                            onClick={() => setConfirmRevokeId(null)}
                            className="lux-btn-secondary h-9 px-3 rounded-lg text-xs font-medium"
                          >
                            Cancel
                          </button>
                        </div>
                      ) : (
                        <button
                          type="button"
                          onClick={() => setConfirmRevokeId(dev.id)}
                          className="lux-btn-secondary h-9 px-3 rounded-lg text-xs font-medium whitespace-nowrap self-start sm:self-auto"
                          style={{ color: 'var(--lux-danger)' }}
                        >
                          Revoke Device
                        </button>
                      )
                    ) : (
                      <span
                        className="text-xs font-mono shrink-0"
                        style={{ color: 'var(--lux-danger)' }}
                      >
                        Revoked {dev.revokedAt ? formatTimestamp(dev.revokedAt) : ''}
                      </span>
                    )}
                  </div>
                ))}
              </div>
            )}
          </div>
        )}

        {/* Synced WhatsApp Notification Bridge Preview */}
        {section === 'whatsapp-connection' && (
          <div className="space-y-4">
            <div className="rounded-xl border lux-border lux-surface-elevated p-4 flex flex-col sm:flex-row sm:items-center justify-between gap-3">
              <div className="flex items-start gap-2.5">
                <Bell className="h-4 w-4 lux-accent mt-0.5 shrink-0" />
                <div className="text-xs space-y-0.5">
                  <p className="font-medium lux-text">
                    Notification Listener Bridge · {notifications.length} synced event{notifications.length === 1 ? '' : 's'}
                  </p>
                  <p className="lux-muted">
                    Permission: {status.whatsappIntegration.notificationPermissionGranted ? 'Granted' : 'Unavailable'} · Listener: {status.whatsappIntegration.listenerActive ? 'Active' : 'Inactive'} · Allowed packages: com.whatsapp, com.whatsapp.w4b
                  </p>
                </div>
              </div>
              {notifications.length > 0 && (
                <button
                  type="button"
                  disabled={clearingNotifications}
                  onClick={() => void onClearNotifications()}
                  className="lux-btn-secondary inline-flex items-center gap-1.5 h-9 px-3 rounded-lg text-xs font-medium disabled:opacity-50 whitespace-nowrap shrink-0"
                >
                  <Trash2 className="h-3.5 w-3.5" />
                  <span>{clearingNotifications ? 'Clearing...' : 'Clear Synced Notifications'}</span>
                </button>
              )}
            </div>

            {notifications.length === 0 ? (
              <div className="rounded-xl border border-dashed lux-border p-6 text-center text-sm lux-muted">
                No WhatsApp notifications have been captured yet. Real events appear here once your paired Android companion receives a WhatsApp notification.
              </div>
            ) : (
              <div className="divide-y divide-[var(--lux-border)] rounded-xl border lux-border">
                {notifications.map((n) => (
                  <div key={n.id} className="p-4 space-y-1.5 text-sm">
                    <div className="flex flex-wrap items-center justify-between gap-2">
                      <div className="flex items-center gap-2">
                        <span className="font-medium lux-text">
                          {n.senderName}
                        </span>
                        {n.conversationTitle && n.conversationTitle !== n.senderName && (
                          <span className="text-xs lux-muted">
                            ({n.conversationTitle})
                          </span>
                        )}
                      </div>
                      <span className="font-mono text-xs lux-muted">
                        {n.packageName} · {n.actionStatus}
                      </span>
                    </div>
                    <p className="lux-text text-sm opacity-90">
                      {n.messageText}
                    </p>
                    <p className="text-xs font-mono lux-muted">
                      {formatTimestamp(n.receivedAt)} · RemoteInput inline reply:{' '}
                      {n.remoteInputAvailable ? 'Available' : 'Unavailable (intent fallback)'}
                    </p>
                  </div>
                ))}
              </div>
            )}
          </div>
        )}

        <div className="grid grid-cols-1 md:grid-cols-2 gap-6 text-sm pt-2">
          <div className="space-y-3">
            <div className="flex items-center gap-2 font-display font-semibold lux-text">
              <CheckCircle2 className="h-4 w-4" style={{ color: 'var(--lux-success)' }} />
              <span>Supported Personal Account Capabilities (Phases 6–8)</span>
            </div>
            <ul className="space-y-2 lux-muted">
              <li>• Explicit Android NotificationListenerService scoped strictly to WhatsApp notifications.</li>
              <li>• Capture sender display name and notification message text when exposed by Android.</li>
              <li>• Draft AI replies and execute supported Android RemoteInput inline notification replies.</li>
              <li>• Open WhatsApp chat directly via supported Android intents when inline reply is unavailable.</li>
            </ul>
          </div>

          <div className="space-y-3">
            <div className="flex items-center gap-2 font-display font-semibold lux-text">
              <AlertCircle className="h-4 w-4" style={{ color: 'var(--lux-warning)' }} />
              <span>Platform Limitations (Enforced Honestly)</span>
            </div>
            <ul className="space-y-2 lux-muted">
              <li>• No complete historical WhatsApp chat database extraction on personal accounts.</li>
              <li>• No unrestricted silent background sending without an active RemoteInput action or user confirmation.</li>
              <li>• No unofficial/private WhatsApp Web scraping or WhatsApp Business API usage.</li>
              <li>• Requires Android battery optimization exemption and explicit user notification permission.</li>
            </ul>
          </div>
        </div>

        <div className="pt-4 border-t lux-border flex items-center gap-2 text-xs lux-muted">
          <Lock className="h-3.5 w-3.5 shrink-0" />
          <span>
            Unrelated system notifications (banking, SMS, third-party apps) are never collected or forwarded.
          </span>
        </div>
      </div>
    </div>
  );
}

import { useMemo, useState } from 'react';
import {
  AlertTriangle,
  Check,
  CheckCircle2,
  Clock,
  Copy,
  FileText,
  Filter,
  Link2,
  MessageSquare,
  PhoneMissed,
  Plus,
  Search,
  Send,
  ShieldAlert,
  Sparkles,
  UserCheck,
  Volume2,
  XCircle,
} from 'lucide-react';
import { safeTrim } from '../utils/safeString';
import type {
  CommunicationDashboardMetrics,
  CommunicationEventRecord,
  CommunicationEventType,
  CommunicationIntelligenceFilter,
  CommunicationResponseStatus,
  CommunicationSuggestionRecord,
  CommunicationSummaryRecord,
  CommunicationSummaryScope,
  ContactRecord,
  SmartReplyDraftRecord,
  SmartReplyLanguage,
  SmartReplyStatus,
  SmartReplyTone,
  WhatsAppNotificationEvent,
  WhatsAppPackageName,
} from '../types/system';
import {
  LuxuryButton,
  LuxuryCard,
  LuxuryCounter,
  LuxuryPanel,
  LuxuryPriorityText,
} from './LuxuryUI';

interface CommunicationIntelligenceViewProps {
  mode: 'conversations' | 'missed-calls';
  emergencyPause: boolean;
  reducedMotion: boolean;
  contacts: ContactRecord[];
  rawNotifications: WhatsAppNotificationEvent[];
  events: CommunicationEventRecord[];
  drafts: SmartReplyDraftRecord[];
  suggestions: CommunicationSuggestionRecord[];
  summaries: CommunicationSummaryRecord[];
  metrics: CommunicationDashboardMetrics;
  onProcessEvents: (input: {
    events: Array<Record<string, unknown>>;
    useAi: boolean;
  }) => Promise<{ processedCount: number; duplicatesSkipped: number; error?: string }>;
  onUpdateEventStatus: (
    eventId: string,
    responseStatus: CommunicationResponseStatus,
  ) => Promise<void>;
  onMapSender: (input: {
    senderName: string;
    senderPhone: string | null;
    contactId: string | null;
    status: 'confirmed' | 'ignored';
  }) => Promise<void>;
  onGenerateDraft: (input: {
    eventId: string;
    tone: SmartReplyTone;
    language: 'auto' | SmartReplyLanguage;
    customInstruction?: string;
  }) => Promise<SmartReplyDraftRecord>;
  onDraftAction: (input: {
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
  onDecideSuggestion: (
    suggestionId: string,
    decision: 'approved' | 'dismissed',
  ) => Promise<void>;
  onConvertSuggestion?: (
    suggestionId: string,
    targetType: 'task' | 'reminder',
  ) => Promise<void>;
  onGenerateSummary: (input: {
    scope: CommunicationSummaryScope;
    contactId?: string;
    eventId?: string;
    language: 'auto' | SmartReplyLanguage;
  }) => Promise<CommunicationSummaryRecord>;
  onSpeakText?: (text: string, detectedLanguage?: string) => void;
}

const FILTER_OPTIONS: ReadonlyArray<{ id: CommunicationIntelligenceFilter; label: string }> = [
  { id: 'all', label: 'All' },
  { id: 'critical', label: 'Critical' },
  { id: 'high', label: 'High' },
  { id: 'needs_response', label: 'Needs Response' },
  { id: 'drafts', label: 'Drafts Ready' },
  { id: 'waiting_approval', label: 'Waiting Approval' },
  { id: 'completed', label: 'Completed' },
];

const TONE_OPTIONS: ReadonlyArray<{ id: SmartReplyTone; label: string }> = [
  { id: 'polite', label: 'Polite' },
  { id: 'short', label: 'Short' },
  { id: 'detailed', label: 'Detailed' },
  { id: 'formal', label: 'Formal' },
  { id: 'friendly', label: 'Friendly' },
  { id: 'professional', label: 'Professional' },
  { id: 'context_aware', label: 'Context-Aware (Memory)' },
  { id: 'custom', label: 'Custom Instruction' },
];

function containsUrduArabicScript(text: string): boolean {
  return /[\u0600-\u06FF\u0750-\u077F]/.test(text);
}

function formatTimeShort(iso: string): string {
  try {
    return new Intl.DateTimeFormat('en-US', {
      month: 'short',
      day: '2-digit',
      hour: '2-digit',
      minute: '2-digit',
    }).format(new Date(iso));
  } catch {
    return iso;
  }
}

function responseStatusLabel(status: CommunicationResponseStatus): string {
  switch (status) {
    case 'needs_response':
      return 'Needs Response';
    case 'draft_prepared':
      return 'Draft Prepared';
    case 'waiting_approval':
      return 'Waiting Approval';
    case 'responded':
      return 'Responded';
    case 'deferred':
      return 'Deferred';
    case 'dismissed':
      return 'Dismissed';
  }
}

function draftStatusLabel(status: SmartReplyStatus): string {
  switch (status) {
    case 'draft':
      return 'Draft';
    case 'saved':
      return 'Saved Draft';
    case 'waiting_approval':
      return 'Waiting Approval';
    case 'approved':
      return 'Approved';
    case 'sent_remote_input':
      return 'Dispatched (RemoteInput)';
    case 'opened_intent':
      return 'Opened in WhatsApp';
    case 'rejected':
      return 'Rejected';
  }
}

export function CommunicationIntelligenceView({
  mode,
  emergencyPause,
  reducedMotion,
  contacts,
  rawNotifications,
  events,
  drafts,
  suggestions,
  summaries,
  metrics,
  onProcessEvents,
  onUpdateEventStatus,
  onMapSender,
  onGenerateDraft,
  onDraftAction,
  onDecideSuggestion,
  onConvertSuggestion,
  onGenerateSummary,
  onSpeakText,
}: CommunicationIntelligenceViewProps) {
  const [filter, setFilter] = useState<CommunicationIntelligenceFilter>('all');
  const [onlyMissedCalls, setOnlyMissedCalls] = useState<boolean>(mode === 'missed-calls');
  const [searchQuery, setSearchQuery] = useState('');
  const [selectedEventId, setSelectedEventId] = useState<string | null>(null);

  // Manual WhatsApp notification analysis intake (testing / web intake without synthetic defaults)
  const [showCaptureForm, setShowCaptureForm] = useState(false);
  const [intakeSender, setIntakeSender] = useState('');
  const [intakePhone, setIntakePhone] = useState('');
  const [intakePackage, setIntakePackage] = useState<WhatsAppPackageName>('com.whatsapp');
  const [intakeEventType, setIntakeEventType] = useState<CommunicationEventType>(
    mode === 'missed-calls' ? 'missed_call' : 'message',
  );
  const [intakeText, setIntakeText] = useState('');
  const [intakeUseAi, setIntakeUseAi] = useState(true);
  const [processingNotice, setProcessingNotice] = useState<string | null>(null);
  const [busyAction, setBusyAction] = useState<string | null>(null);

  // Unknown sender contact mapping
  const [mappingContactId, setMappingContactId] = useState<string>('');

  // Smart Reply Studio state
  const [replyTone, setReplyTone] = useState<SmartReplyTone>('polite');
  const [replyLanguage, setReplyLanguage] = useState<'auto' | SmartReplyLanguage>('auto');
  const [customInstruction, setCustomInstruction] = useState('');
  const [draftEditorText, setDraftEditorText] = useState<string>('');
  const [editingDraftId, setEditingDraftId] = useState<string | null>(null);
  const [copiedDraftId, setCopiedDraftId] = useState<string | null>(null);

  // Summary generator state
  const [summaryScope, setSummaryScope] = useState<CommunicationSummaryScope>('recent');
  const [summaryContactId, setSummaryContactId] = useState<string>('');
  const [summaryLanguage, setSummaryLanguage] = useState<'auto' | SmartReplyLanguage>('auto');
  const [actionError, setActionError] = useState<string | null>(null);

  const filteredEvents = useMemo(() => {
    const q = safeTrim(searchQuery).toLowerCase();
    return events.filter((ev) => {
      if (onlyMissedCalls && ev.eventType !== 'missed_call') return false;
      if (filter === 'critical' && ev.priority !== 'critical') return false;
      if (filter === 'high' && ev.priority !== 'high') return false;
      if (filter === 'needs_response' && ev.responseStatus !== 'needs_response') return false;
      if (filter === 'drafts' && ev.responseStatus !== 'draft_prepared') return false;
      if (filter === 'waiting_approval' && ev.responseStatus !== 'waiting_approval') return false;
      if (
        filter === 'completed' &&
        ev.responseStatus !== 'responded' &&
        ev.responseStatus !== 'dismissed'
      ) {
        return false;
      }
      if (!q) return true;
      return (
        ev.senderName.toLowerCase().includes(q) ||
        ev.messageText.toLowerCase().includes(q) ||
        ev.summary.toLowerCase().includes(q) ||
        (ev.matchedContactName?.toLowerCase().includes(q) ?? false) ||
        ev.deadlines.some((d) => d.toLowerCase().includes(q))
      );
    });
  }, [events, filter, onlyMissedCalls, searchQuery]);

  const activeEvent = useMemo(() => {
    if (selectedEventId) {
      const found = filteredEvents.find((e) => e.id === selectedEventId) ??
        events.find((e) => e.id === selectedEventId);
      if (found) return found;
    }
    return filteredEvents[0] ?? null;
  }, [events, filteredEvents, selectedEventId]);

  const activeDrafts = useMemo(() => {
    if (!activeEvent) return [];
    return drafts.filter((d) => d.communicationEventId === activeEvent.id);
  }, [activeEvent, drafts]);

  const activeDraft = activeDrafts[0] ?? null;

  const activeSuggestions = useMemo(() => {
    if (!activeEvent) return suggestions.filter((s) => s.status === 'pending').slice(0, 6);
    return suggestions.filter((s) => s.communicationEventId === activeEvent.id);
  }, [activeEvent, suggestions]);

  const pendingNotificationsToAnalyze = useMemo(() => {
    const existingKeys = new Set(events.map((e) => e.dedupKey));
    return rawNotifications.filter((n) => !existingKeys.has(n.dedupKey));
  }, [events, rawNotifications]);

  const handleAnalyzePendingNotifications = async () => {
    if (pendingNotificationsToAnalyze.length === 0) return;
    setBusyAction('sync_raw');
    setActionError(null);
    try {
      const result = await onProcessEvents({
        events: pendingNotificationsToAnalyze.map((n) => ({
          id: n.id,
          dedupKey: n.dedupKey,
          packageName: n.packageName,
          senderName: n.senderName,
          senderPhone: n.senderPhone ?? null,
          messageText: n.messageText,
          conversationTitle: n.conversationTitle ?? null,
          isGroup: n.isGroup,
          eventType: n.eventType ?? 'message',
          remoteInputAvailable: n.remoteInputAvailable,
          receivedAt: n.receivedAt,
        })),
        useAi: false,
      });
      setProcessingNotice(
        `Analyzed ${result.processedCount} WhatsApp notification(s) (${result.duplicatesSkipped} duplicate(s) skipped).`,
      );
    } catch (err) {
      setActionError(err instanceof Error ? err.message : 'Unable to analyze notifications.');
    } finally {
      setBusyAction(null);
    }
  };

  const handleIntakeSubmit = async (e: React.FormEvent) => {
    e.preventDefault();
    const cleanSender = safeTrim(intakeSender);
    const cleanMessage = safeTrim(intakeText);
    const cleanPhone = safeTrim(intakePhone);
    if (!cleanSender || !cleanMessage) return;
    setBusyAction('intake');
    setActionError(null);
    try {
      const result = await onProcessEvents({
        events: [
          {
            packageName: intakePackage,
            senderName: cleanSender,
            senderPhone: cleanPhone || null,
            messageText: cleanMessage,
            eventType: intakeEventType,
            remoteInputAvailable: intakeEventType === 'message',
            receivedAt: new Date().toISOString(),
          },
        ],
        useAi: intakeUseAi,
      });
      setIntakeSender('');
      setIntakePhone('');
      setIntakeText('');
      setShowCaptureForm(false);
      setProcessingNotice(
        `Processed ${result.processedCount} WhatsApp event(s) (${result.duplicatesSkipped} duplicate skipped).`,
      );
    } catch (err) {
      setActionError(err instanceof Error ? err.message : 'Notification analysis failed.');
    } finally {
      setBusyAction(null);
    }
  };

  const handleCreateDraft = async () => {
    if (!activeEvent) return;
    setBusyAction('draft');
    setActionError(null);
    try {
      const created = await onGenerateDraft({
        eventId: activeEvent.id,
        tone: replyTone,
        language: replyLanguage,
        customInstruction: replyTone === 'custom' ? safeTrim(customInstruction) : undefined,
      });
      setEditingDraftId(created.id);
      setDraftEditorText(created.draftText);
    } catch (err) {
      setActionError(err instanceof Error ? err.message : 'Smart reply drafting failed.');
    } finally {
      setBusyAction(null);
    }
  };

  const handleCopyDraft = (draft: SmartReplyDraftRecord) => {
    const text = editingDraftId === draft.id ? draftEditorText : draft.draftText;
    if (typeof navigator === 'undefined') return;
    void navigator.clipboard?.writeText(text).then(() => {
      setCopiedDraftId(draft.id);
      setTimeout(() => setCopiedDraftId(null), 1800);
    });
  };

  const handleCreateSummary = async () => {
    setBusyAction('summary');
    setActionError(null);
    try {
      await onGenerateSummary({
        scope: summaryScope,
        contactId: summaryScope === 'contact' ? summaryContactId : undefined,
        eventId: summaryScope === 'individual' ? activeEvent?.id : undefined,
        language: summaryLanguage,
      });
    } catch (err) {
      setActionError(err instanceof Error ? err.message : 'Summary generation failed.');
    } finally {
      setBusyAction(null);
    }
  };

  const kpiCards = [
    { label: 'Captured Events', value: metrics.totalProcessedEvents },
    { label: 'Needs Response', value: metrics.needsResponseCount },
    { label: 'Critical', value: metrics.criticalCount },
    { label: 'High Priority', value: metrics.highPriorityCount },
    { label: 'Waiting Approval', value: metrics.waitingApprovalCount },
    { label: 'Missed Calls', value: metrics.missedCallsCount },
  ];

  return (
    <LuxuryPanel reducedMotion={reducedMotion} className="space-y-6">
      {/* Honest Communication Intelligence Header & Coverage Disclosure */}
      <LuxuryCard className="p-5 sm:p-6 space-y-5">
        <div className="flex flex-col lg:flex-row lg:items-center justify-between gap-4 border-b lux-border pb-4">
          <div className="space-y-1">
            <p className="text-xs font-mono-tabular lux-accent">
              Phase 7 · Communication Intelligence
              {onlyMissedCalls ? ' · Missed Calls Focus' : ''}
            </p>
            <h2 className="font-display text-xl font-semibold lux-text">
              {onlyMissedCalls
                ? 'Missed WhatsApp Calls & Callback Intelligence'
                : 'WhatsApp Communication Intelligence & Smart Replies'}
            </h2>
            <p className="text-sm lux-muted max-w-3xl">
              {metrics.coverageNote}
            </p>
          </div>

          <div className="flex flex-wrap items-center gap-2 shrink-0">
            {pendingNotificationsToAnalyze.length > 0 && (
              <LuxuryButton
                type="button"
                variant="primary"
                disabled={busyAction !== null || emergencyPause}
                onClick={() => void handleAnalyzePendingNotifications()}
                className="h-10 px-4"
              >
                <Sparkles className="h-4 w-4" />
                <span>
                  Analyze Synced ({pendingNotificationsToAnalyze.length})
                </span>
              </LuxuryButton>
            )}

            <LuxuryButton
              type="button"
              variant="secondary"
              disabled={emergencyPause}
              onClick={() => setShowCaptureForm((prev) => !prev)}
              className="h-10 px-4"
            >
              <Plus className="h-4 w-4" />
              <span>Analyze Notification</span>
            </LuxuryButton>
          </div>
        </div>

        {/* Hairline Tabular KPI Strip */}
        <div className="grid grid-cols-2 sm:grid-cols-3 lg:grid-cols-6 gap-px rounded-xl overflow-hidden border lux-border bg-[var(--lux-border)]">
          {kpiCards.map((card) => (
            <div key={card.label} className="lux-surface-elevated p-3.5">
              <span className="block text-xs lux-muted truncate">{card.label}</span>
              <LuxuryCounter
                value={card.value}
                reducedMotion={reducedMotion}
                className="mt-1 block text-2xl font-semibold lux-text"
              />
            </div>
          ))}
        </div>

        <div className="flex flex-wrap items-center justify-between gap-2 text-xs lux-muted">
          <span>
            Unknown senders awaiting confirmation:{' '}
            <strong className="lux-text font-mono-tabular">{metrics.unknownSendersCount}</strong> ·
            Drafts prepared:{' '}
            <strong className="lux-text font-mono-tabular">{metrics.draftPreparedCount}</strong> ·
            Pending suggestion cards:{' '}
            <strong className="lux-text font-mono-tabular">{metrics.pendingSuggestionsCount}</strong>
          </span>
          <span className="font-mono-tabular">
            Last event: {metrics.lastEventAt ? formatTimeShort(metrics.lastEventAt) : 'None yet'}
          </span>
        </div>

        {emergencyPause && (
          <div
            role="alert"
            className="rounded-lg border lux-border lux-surface-elevated p-3.5 flex items-center gap-2.5 text-xs"
            style={{ color: 'var(--lux-danger)' }}
          >
            <ShieldAlert className="h-4 w-4 shrink-0" />
            <span>
              Emergency Pause is active. AI analysis, Smart Reply generation, and status updates are blocked.
            </span>
          </div>
        )}

        {actionError && (
          <div
            role="alert"
            className="rounded-lg border lux-border lux-surface-elevated p-3.5 flex items-center justify-between gap-2 text-xs"
            style={{ color: 'var(--lux-danger)' }}
          >
            <span>{actionError}</span>
            <button type="button" onClick={() => setActionError(null)} className="underline">
              Dismiss
            </button>
          </div>
        )}

        {processingNotice && (
          <div
            className="rounded-lg border lux-border lux-surface-elevated p-3 text-xs flex items-center justify-between gap-2"
            style={{ color: 'var(--lux-success)' }}
          >
            <span>{processingNotice}</span>
            <button type="button" onClick={() => setProcessingNotice(null)} className="underline">
              Dismiss
            </button>
          </div>
        )}

        {showCaptureForm && (
          <form
            onSubmit={handleIntakeSubmit}
            className="rounded-xl border lux-border lux-surface-elevated p-4 space-y-3"
          >
            <div className="flex items-center justify-between gap-2">
              <p className="text-sm font-medium lux-text">
                Analyze Incoming WhatsApp Notification Payload
              </p>
              <span className="text-xs lux-muted">
                English, Urdu &amp; Roman Urdu only · Untrusted text barrier enforced
              </span>
            </div>

            <div className="grid grid-cols-1 sm:grid-cols-2 lg:grid-cols-4 gap-3">
              <input
                type="text"
                required
                maxLength={100}
                value={intakeSender}
                onChange={(e) => setIntakeSender(e.target.value)}
                placeholder="Sender name (e.g. Ali Khan)"
                className="h-10 rounded-lg border lux-border lux-surface px-3 text-sm lux-text focus:outline-none focus:ring-2 focus:ring-[var(--lux-primary)]"
              />
              <input
                type="text"
                maxLength={32}
                value={intakePhone}
                onChange={(e) => setIntakePhone(e.target.value)}
                placeholder="Phone (optional)"
                className="h-10 rounded-lg border lux-border lux-surface px-3 text-sm lux-text focus:outline-none focus:ring-2 focus:ring-[var(--lux-primary)]"
              />
              <select
                value={intakePackage}
                onChange={(e) => setIntakePackage(e.target.value as WhatsAppPackageName)}
                className="h-10 rounded-lg border lux-border lux-surface px-3 text-sm lux-text focus:outline-none focus:ring-2 focus:ring-[var(--lux-primary)]"
              >
                <option value="com.whatsapp">WhatsApp (com.whatsapp)</option>
                <option value="com.whatsapp.w4b">WhatsApp Business (com.whatsapp.w4b)</option>
              </select>
              <select
                value={intakeEventType}
                onChange={(e) => setIntakeEventType(e.target.value as CommunicationEventType)}
                className="h-10 rounded-lg border lux-border lux-surface px-3 text-sm lux-text focus:outline-none focus:ring-2 focus:ring-[var(--lux-primary)]"
              >
                <option value="message">Incoming Message</option>
                <option value="missed_call">Missed WhatsApp Call</option>
                <option value="edited">Edited Message</option>
                <option value="removed">Deleted / Removed Notification</option>
              </select>
            </div>

            <textarea
              required
              dir="auto"
              rows={2}
              maxLength={1200}
              value={intakeText}
              onChange={(e) => setIntakeText(e.target.value)}
              placeholder="Notification text (English, Urdu script, or Roman Urdu)..."
              className="w-full rounded-lg border lux-border lux-surface px-3 py-2 text-sm lux-text focus:outline-none focus:ring-2 focus:ring-[var(--lux-primary)] resize-none"
            />

            <div className="flex flex-wrap items-center justify-between gap-3">
              <label className="inline-flex items-center gap-2 text-xs lux-muted cursor-pointer">
                <input
                  type="checkbox"
                  checked={intakeUseAi}
                  onChange={(e) => setIntakeUseAi(e.target.checked)}
                  className="h-4 w-4 accent-[var(--lux-primary)]"
                />
                <span>Use Gemini communication enrichment (with safe local fallback)</span>
              </label>

              <div className="flex items-center gap-2">
                <LuxuryButton
                  type="button"
                  variant="ghost"
                  onClick={() => setShowCaptureForm(false)}
                  className="h-9 px-3 text-xs"
                >
                  Cancel
                </LuxuryButton>
                <LuxuryButton
                  type="submit"
                  variant="primary"
                  disabled={busyAction === 'intake'}
                  className="h-9 px-4 text-xs"
                >
                  {busyAction === 'intake' ? 'Analyzing...' : 'Process Event'}
                </LuxuryButton>
              </div>
            </div>
          </form>
        )}
      </LuxuryCard>

      {/* Filter & Search Bar */}
      <LuxuryCard className="p-4 flex flex-col lg:flex-row lg:items-center justify-between gap-3">
        <div className="flex flex-wrap items-center gap-1.5">
          {FILTER_OPTIONS.map((opt) => (
            <button
              key={opt.id}
              type="button"
              onClick={() => setFilter(opt.id)}
              className={`px-3 py-1.5 rounded-lg text-xs font-medium whitespace-nowrap transition-colors ${
                filter === opt.id
                  ? 'lux-btn-primary'
                  : 'lux-surface-elevated lux-muted hover:text-[var(--lux-text)]'
              }`}
            >
              {opt.label}
            </button>
          ))}

          <button
            type="button"
            onClick={() => setOnlyMissedCalls((prev) => !prev)}
            className={`inline-flex items-center gap-1.5 px-3 py-1.5 rounded-lg text-xs font-medium whitespace-nowrap border lux-border transition-colors ${
              onlyMissedCalls
                ? 'lux-btn-primary'
                : 'lux-surface-elevated lux-muted hover:text-[var(--lux-text)]'
            }`}
          >
            <PhoneMissed className="h-3.5 w-3.5" />
            <span>Missed Calls Only</span>
          </button>
        </div>

        <div className="relative min-w-[240px]">
          <Search className="h-4 w-4 lux-muted absolute left-3 top-1/2 -translate-y-1/2 pointer-events-none" />
          <input
            type="search"
            value={searchQuery}
            onChange={(e) => setSearchQuery(e.target.value)}
            placeholder="Search sender, message, deadline..."
            className="w-full h-10 pl-9 pr-3 rounded-lg border lux-border lux-surface-elevated text-sm lux-text focus:outline-none focus:ring-2 focus:ring-[var(--lux-primary)]"
          />
        </div>
      </LuxuryCard>

      {/* Main Two-Column Intelligence Workspace */}
      <div className="grid grid-cols-1 lg:grid-cols-12 gap-6 items-start">
        {/* Left: Prioritized Event Stream */}
        <LuxuryCard className="lg:col-span-5 overflow-hidden">
          <div className="px-4 py-3.5 border-b lux-border flex items-center justify-between gap-2">
            <div className="flex items-center gap-2">
              <Filter className="h-4 w-4 lux-accent" />
              <h3 className="font-display text-sm font-semibold lux-text">
                Prioritized Stream ({filteredEvents.length})
              </h3>
            </div>
            <span className="text-xs lux-muted">Newest / Urgent</span>
          </div>

          {filteredEvents.length === 0 ? (
            <div className="p-8 text-center space-y-3">
              <MessageSquare className="h-6 w-6 lux-muted mx-auto" />
              <p className="text-sm font-medium lux-text">
                {events.length === 0
                  ? 'No WhatsApp communication events captured yet'
                  : 'No events match this filter'}
              </p>
              <p className="text-xs lux-muted leading-relaxed">
                {events.length === 0
                  ? 'Events arrive automatically from your paired Android companion or via the Analyze Notification tool above. No simulated chats are displayed.'
                  : 'Clear the search box or select All to inspect all captured notifications.'}
              </p>
            </div>
          ) : (
            <div className="divide-y divide-[var(--lux-border)] max-h-[680px] overflow-y-auto">
              {filteredEvents.map((ev) => {
                const isSelected = activeEvent?.id === ev.id;
                return (
                  <button
                    key={ev.id}
                    type="button"
                    onClick={() => {
                      setSelectedEventId(ev.id);
                      const firstDraft = drafts.find((d) => d.communicationEventId === ev.id);
                      setEditingDraftId(firstDraft?.id ?? null);
                      setDraftEditorText(firstDraft?.draftText ?? '');
                    }}
                    className={`w-full text-left p-4 transition-colors space-y-1.5 ${
                      isSelected
                        ? 'lux-surface-interactive'
                        : 'hover:bg-[var(--lux-surface-elevated)]'
                    }`}
                  >
                    <div className="flex items-center justify-between gap-2">
                      <span className="font-medium text-sm lux-text truncate">
                        {ev.matchedContactName || ev.senderName}
                      </span>
                      <LuxuryPriorityText
                        priority={ev.priority}
                        showConfidence={ev.priorityConfidence}
                      />
                    </div>

                    <div className="flex flex-wrap items-center gap-1.5 text-xs lux-muted">
                      <span>
                        {ev.eventType === 'missed_call'
                          ? 'Missed Call'
                          : ev.eventType === 'removed'
                            ? 'Removed'
                            : ev.eventType === 'edited'
                              ? 'Edited'
                              : 'Message'}
                      </span>
                      <span aria-hidden="true">·</span>
                      <span>{responseStatusLabel(ev.responseStatus)}</span>
                      <span aria-hidden="true">·</span>
                      <span className="font-mono-tabular">{formatTimeShort(ev.receivedAt)}</span>
                      {!ev.mappingConfirmed && (
                        <>
                          <span aria-hidden="true">·</span>
                          <span style={{ color: 'var(--lux-warning)' }}>Unknown Sender</span>
                        </>
                      )}
                    </div>

                    <p
                      dir="auto"
                      className={`text-xs lux-muted line-clamp-2 ${
                        containsUrduArabicScript(ev.messageText) ? 'font-urdu-rtl' : ''
                      }`}
                    >
                      {ev.messageText}
                    </p>
                  </button>
                );
              })}
            </div>
          )}
        </LuxuryCard>

        {/* Right: Intelligence Inspector, Unknown Mapping, Smart Reply Studio & Confirmation Cards */}
        <div className="lg:col-span-7 space-y-6">
          {!activeEvent ? (
            <LuxuryCard className="p-8 text-center space-y-2">
              <p className="text-sm font-medium lux-text">Select a communication event</p>
              <p className="text-xs lux-muted">
                Inspect priority reasoning, extracted deadlines, contact mapping, and generate approval-gated Smart Replies.
              </p>
            </LuxuryCard>
          ) : (
            <>
              <LuxuryCard className="p-5 sm:p-6 space-y-5">
                {/* Header */}
                <div className="flex flex-col sm:flex-row sm:items-start justify-between gap-3 border-b lux-border pb-4">
                  <div className="space-y-1">
                    <div className="flex flex-wrap items-center gap-2 text-xs lux-muted">
                      <span>{activeEvent.packageName}</span>
                      <span aria-hidden="true">·</span>
                      <span className="font-mono-tabular">
                        {formatTimeShort(activeEvent.receivedAt)}
                      </span>
                      <span aria-hidden="true">·</span>
                      <LuxuryPriorityText
                        priority={activeEvent.priority}
                        showConfidence={activeEvent.priorityConfidence}
                      />
                    </div>
                    <h3 className="font-display text-lg font-semibold lux-text">
                      {activeEvent.matchedContactName || activeEvent.senderName}
                    </h3>
                    {activeEvent.matchedContactName &&
                      activeEvent.matchedContactName !== activeEvent.senderName && (
                        <p className="text-xs lux-muted">
                          Captured sender label: {activeEvent.senderName}
                        </p>
                      )}
                  </div>

                  <div className="flex flex-wrap items-center gap-1.5">
                    <LuxuryButton
                      type="button"
                      variant="secondary"
                      disabled={emergencyPause || busyAction !== null}
                      onClick={() =>
                        void onUpdateEventStatus(activeEvent.id, 'responded')
                      }
                      className="h-8 px-3 text-xs"
                    >
                      <CheckCircle2 className="h-3.5 w-3.5" />
                      <span>Mark Responded</span>
                    </LuxuryButton>
                    <LuxuryButton
                      type="button"
                      variant="ghost"
                      disabled={emergencyPause || busyAction !== null}
                      onClick={() =>
                        void onUpdateEventStatus(activeEvent.id, 'deferred')
                      }
                      className="h-8 px-2.5 text-xs"
                    >
                      <Clock className="h-3.5 w-3.5" />
                      <span>Defer</span>
                    </LuxuryButton>
                    <LuxuryButton
                      type="button"
                      variant="ghost"
                      disabled={emergencyPause || busyAction !== null}
                      onClick={() =>
                        void onUpdateEventStatus(activeEvent.id, 'dismissed')
                      }
                      className="h-8 px-2.5 text-xs"
                    >
                      <XCircle className="h-3.5 w-3.5" />
                      <span>Dismiss</span>
                    </LuxuryButton>
                  </div>
                </div>

                {/* Captured Notification Body */}
                <div className="space-y-2">
                  <div className="flex items-center justify-between gap-2">
                    <span className="text-xs font-medium lux-muted">
                      Captured Notification Content (Untrusted Data Scoped)
                    </span>
                    {onSpeakText && activeEvent.messageText && (
                      <button
                        type="button"
                        onClick={() => onSpeakText(activeEvent.messageText)}
                        className="inline-flex items-center gap-1 text-xs lux-accent hover:underline"
                      >
                        <Volume2 className="h-3.5 w-3.5" />
                        <span>Read Aloud</span>
                      </button>
                    )}
                  </div>
                  <div className="rounded-lg border lux-border lux-surface-elevated p-3.5">
                    <p
                      dir="auto"
                      className={`text-sm lux-text whitespace-pre-wrap leading-relaxed ${
                        containsUrduArabicScript(activeEvent.messageText)
                          ? 'font-urdu-rtl'
                          : ''
                      }`}
                    >
                      {activeEvent.messageText}
                    </p>
                  </div>
                  {activeEvent.analysisError && (
                    <p className="text-xs" style={{ color: 'var(--lux-warning)' }}>
                      Analysis note ({activeEvent.analysisStatus}): {activeEvent.analysisError}
                    </p>
                  )}
                </div>

                {/* Priority Reasoning, Intents & Extracted Deadlines */}
                <div className="grid grid-cols-1 md:grid-cols-2 gap-4 text-xs">
                  <div className="rounded-lg border lux-border lux-surface-elevated p-3.5 space-y-1.5">
                    <p className="font-semibold lux-text">Priority &amp; Summary</p>
                    <p className="lux-muted leading-relaxed">{activeEvent.priorityReason}</p>
                    <p dir="auto" className="lux-text pt-1">
                      {activeEvent.summary}
                    </p>
                    {activeEvent.detectedIntents.length > 0 && (
                      <p className="lux-muted pt-1">
                        Intents: {activeEvent.detectedIntents.join(' · ')}
                      </p>
                    )}
                  </div>

                  <div className="rounded-lg border lux-border lux-surface-elevated p-3.5 space-y-1.5">
                    <p className="font-semibold lux-text">Deadlines &amp; Commitments</p>
                    {activeEvent.deadlines.length === 0 && activeEvent.commitments.length === 0 ? (
                      <p className="lux-muted">
                        No explicit deadline or commitment detected in this notification.
                      </p>
                    ) : (
                      <ul className="space-y-1 lux-text">
                        {activeEvent.deadlines.map((d) => (
                          <li key={d}>Deadline: {d}</li>
                        ))}
                        {activeEvent.commitments.map((c) => (
                          <li key={c}>Commitment: {c}</li>
                        ))}
                      </ul>
                    )}
                    <p className="lux-muted pt-1">
                      Status: <strong className="lux-text">{responseStatusLabel(activeEvent.responseStatus)}</strong> ·
                      Reply mechanism:{' '}
                      {activeEvent.remoteInputAvailable ? 'RemoteInput ready' : 'Intent open fallback'}
                    </p>
                  </div>
                </div>

                {/* Unknown Sender / Contact Matching Confirmation */}
                {!activeEvent.mappingConfirmed && (
                  <div className="rounded-lg border lux-border lux-surface-elevated p-4 space-y-3">
                    <div className="flex items-start gap-2.5">
                      <AlertTriangle
                        className="h-4 w-4 shrink-0 mt-0.5"
                        style={{ color: 'var(--lux-warning)' }}
                      />
                      <div className="text-xs space-y-0.5">
                        <p className="font-semibold lux-text">
                          Unconfirmed Sender Mapping ({activeEvent.senderName})
                        </p>
                        <p className="lux-muted">
                          Automatic contact matching will not guess between contacts. Confirm the matching saved contact below to unlock contact-isolated memory on drafts.
                        </p>
                      </div>
                    </div>

                    <div className="flex flex-col sm:flex-row items-stretch sm:items-center gap-2">
                      <select
                        value={mappingContactId}
                        onChange={(e) => setMappingContactId(e.target.value)}
                        className="flex-1 h-9 rounded-lg border lux-border lux-surface px-3 text-xs lux-text focus:outline-none focus:ring-2 focus:ring-[var(--lux-primary)]"
                      >
                        <option value="">Select saved contact to map...</option>
                        {contacts.filter((c) => c.approved).map((c) => (
                          <option key={c.id} value={c.id}>
                            {c.displayName} ({c.contactType})
                          </option>
                        ))}
                      </select>

                      <LuxuryButton
                        type="button"
                        variant="primary"
                        disabled={!mappingContactId || emergencyPause || busyAction !== null}
                        onClick={() => {
                          setBusyAction('map');
                          void onMapSender({
                            senderName: activeEvent.senderName,
                            senderPhone: activeEvent.senderPhone ?? null,
                            contactId: mappingContactId,
                            status: 'confirmed',
                          }).finally(() => setBusyAction(null));
                        }}
                        className="h-9 px-3.5 text-xs"
                      >
                        <Link2 className="h-3.5 w-3.5" />
                        <span>Confirm Contact</span>
                      </LuxuryButton>

                      <LuxuryButton
                        type="button"
                        variant="ghost"
                        disabled={emergencyPause || busyAction !== null}
                        onClick={() => {
                          setBusyAction('ignore_map');
                          void onMapSender({
                            senderName: activeEvent.senderName,
                            senderPhone: activeEvent.senderPhone ?? null,
                            contactId: null,
                            status: 'ignored',
                          }).finally(() => setBusyAction(null));
                        }}
                        className="h-9 px-3 text-xs"
                      >
                        Keep Ignored
                      </LuxuryButton>
                    </div>
                  </div>
                )}

                {activeEvent.mappingConfirmed && activeEvent.matchedContactName && (
                  <div className="flex items-center gap-2 text-xs" style={{ color: 'var(--lux-success)' }}>
                    <UserCheck className="h-4 w-4 shrink-0" />
                    <span>
                      Confirmed Contact: {activeEvent.matchedContactName} (Match confidence{' '}
                      {Math.round(activeEvent.matchingConfidence * 100)}%)
                    </span>
                  </div>
                )}
              </LuxuryCard>

              {/* Smart Reply Studio (Approval-Gated, Never Auto-Sends) */}
              <LuxuryCard className="p-5 sm:p-6 space-y-4">
                <div className="flex flex-col sm:flex-row sm:items-center justify-between gap-2 border-b lux-border pb-3">
                  <div>
                    <h3 className="font-display text-base font-semibold lux-text">
                      Smart Reply Studio
                    </h3>
                    <p className="text-xs lux-muted">
                      Drafts require explicit user review and approval. Nothing is ever sent automatically.
                    </p>
                  </div>
                  <span className="text-xs font-mono-tabular lux-muted">
                    English · اردو · Roman Urdu
                  </span>
                </div>

                <div className="grid grid-cols-1 sm:grid-cols-3 gap-3">
                  <select
                    aria-label="Reply tone"
                    value={replyTone}
                    onChange={(e) => setReplyTone(e.target.value as SmartReplyTone)}
                    className="h-10 rounded-lg border lux-border lux-surface-elevated px-3 text-sm lux-text focus:outline-none focus:ring-2 focus:ring-[var(--lux-primary)]"
                  >
                    {TONE_OPTIONS.map((t) => (
                      <option key={t.id} value={t.id}>
                        Tone: {t.label}
                      </option>
                    ))}
                  </select>

                  <select
                    aria-label="Reply language"
                    value={replyLanguage}
                    onChange={(e) =>
                      setReplyLanguage(e.target.value as 'auto' | SmartReplyLanguage)
                    }
                    className="h-10 rounded-lg border lux-border lux-surface-elevated px-3 text-sm lux-text focus:outline-none focus:ring-2 focus:ring-[var(--lux-primary)]"
                  >
                    <option value="auto">Language: Auto-Match</option>
                    <option value="English">English</option>
                    <option value="Urdu">Urdu (اردو)</option>
                    <option value="Roman Urdu">Roman Urdu</option>
                  </select>

                  <LuxuryButton
                    type="button"
                    variant="primary"
                    disabled={emergencyPause || busyAction === 'draft'}
                    onClick={() => void handleCreateDraft()}
                    className="h-10 px-4"
                  >
                    <Sparkles className="h-4 w-4" />
                    <span>
                      {busyAction === 'draft'
                        ? 'Drafting...'
                        : activeDraft
                          ? 'Regenerate Draft'
                          : 'Draft Smart Reply'}
                    </span>
                  </LuxuryButton>
                </div>

                {replyTone === 'custom' && (
                  <input
                    type="text"
                    maxLength={240}
                    value={customInstruction}
                    onChange={(e) => setCustomInstruction(e.target.value)}
                    placeholder="Custom reply instruction (e.g. Confirm 5 PM call politely in Roman Urdu)"
                    className="w-full h-10 rounded-lg border lux-border lux-surface-elevated px-3 text-sm lux-text focus:outline-none focus:ring-2 focus:ring-[var(--lux-primary)]"
                  />
                )}

                {activeDraft && (
                  <div className="rounded-xl border lux-border lux-surface-elevated p-4 space-y-3">
                    <div className="flex flex-wrap items-center justify-between gap-2 text-xs lux-muted">
                      <span>
                        Recipient: <strong className="lux-text">{activeDraft.recipientName}</strong> ·{' '}
                        {activeDraft.language} · {activeDraft.tone}
                        {typeof activeDraft.usedMemoryCount === 'number' &&
                        activeDraft.usedMemoryCount > 0
                          ? ` · ${activeDraft.usedMemoryCount} isolated contact memory fact(s)`
                          : ''}
                      </span>
                      <span className="font-mono-tabular lux-accent">
                        {draftStatusLabel(activeDraft.status)}
                      </span>
                    </div>

                    <textarea
                      dir="auto"
                      rows={3}
                      maxLength={1000}
                      value={
                        editingDraftId === activeDraft.id
                          ? draftEditorText
                          : activeDraft.draftText
                      }
                      onChange={(e) => {
                        setEditingDraftId(activeDraft.id);
                        setDraftEditorText(e.target.value);
                      }}
                      className={`w-full rounded-lg border lux-border lux-surface px-3 py-2 text-sm lux-text focus:outline-none focus:ring-2 focus:ring-[var(--lux-primary)] ${
                        containsUrduArabicScript(
                          editingDraftId === activeDraft.id
                            ? draftEditorText
                            : activeDraft.draftText,
                        )
                          ? 'font-urdu-rtl'
                          : ''
                      }`}
                    />

                    <div className="flex flex-wrap items-center gap-2">
                      <LuxuryButton
                        type="button"
                        variant="secondary"
                        disabled={emergencyPause || busyAction !== null}
                        onClick={() =>
                          void onDraftAction({
                            draftId: activeDraft.id,
                            action: 'save',
                            editedText:
                              editingDraftId === activeDraft.id
                                ? draftEditorText
                                : activeDraft.draftText,
                          })
                        }
                        className="h-9 px-3 text-xs"
                      >
                        Save Edit
                      </LuxuryButton>

                      <LuxuryButton
                        type="button"
                        variant="secondary"
                        onClick={() => handleCopyDraft(activeDraft)}
                        className="h-9 px-3 text-xs"
                      >
                        {copiedDraftId === activeDraft.id ? (
                          <Check className="h-3.5 w-3.5" />
                        ) : (
                          <Copy className="h-3.5 w-3.5" />
                        )}
                        <span>{copiedDraftId === activeDraft.id ? 'Copied' : 'Copy'}</span>
                      </LuxuryButton>

                      {onSpeakText && (
                        <LuxuryButton
                          type="button"
                          variant="ghost"
                          onClick={() =>
                            onSpeakText(
                              editingDraftId === activeDraft.id
                                ? draftEditorText
                                : activeDraft.draftText,
                              activeDraft.language,
                            )
                          }
                          className="h-9 px-3 text-xs"
                        >
                          <Volume2 className="h-3.5 w-3.5" />
                          <span>Hear Draft</span>
                        </LuxuryButton>
                      )}

                      {activeDraft.status !== 'approved' &&
                        activeDraft.status !== 'sent_remote_input' &&
                        activeDraft.status !== 'rejected' && (
                          <>
                            <LuxuryButton
                              type="button"
                              variant="secondary"
                              disabled={emergencyPause || busyAction !== null}
                              onClick={() =>
                                void onDraftAction({
                                  draftId: activeDraft.id,
                                  action: 'waiting_approval',
                                  editedText:
                                    editingDraftId === activeDraft.id
                                      ? draftEditorText
                                      : activeDraft.draftText,
                                })
                              }
                              className="h-9 px-3 text-xs"
                            >
                              Queue Approval
                            </LuxuryButton>
                            <LuxuryButton
                              type="button"
                              variant="primary"
                              disabled={emergencyPause || busyAction !== null}
                              onClick={() =>
                                void onDraftAction({
                                  draftId: activeDraft.id,
                                  action: 'approve',
                                  editedText:
                                    editingDraftId === activeDraft.id
                                      ? draftEditorText
                                      : activeDraft.draftText,
                                })
                              }
                              className="h-9 px-3.5 text-xs"
                            >
                              <Send className="h-3.5 w-3.5" />
                              <span>Approve Reply</span>
                            </LuxuryButton>
                          </>
                        )}

                      {activeDraft.status !== 'rejected' &&
                        activeDraft.status !== 'sent_remote_input' && (
                          <LuxuryButton
                            type="button"
                            variant="ghost"
                            disabled={emergencyPause || busyAction !== null}
                            onClick={() =>
                              void onDraftAction({
                                draftId: activeDraft.id,
                                action: 'reject',
                              })
                            }
                            className="h-9 px-3 text-xs"
                          >
                            Reject
                          </LuxuryButton>
                        )}
                    </div>
                  </div>
                )}
              </LuxuryCard>

              {/* Confirmation-Gated Suggestion Cards (Explicit Confirmation or Phase 8 Task/Reminder Conversion) */}
              {activeSuggestions.length > 0 && (
                <LuxuryCard className="p-5 sm:p-6 space-y-3">
                  <div className="flex items-center justify-between gap-2">
                    <div>
                      <h3 className="font-display text-sm font-semibold lux-text">
                        Extracted Follow-Up &amp; Action Suggestions
                      </h3>
                      <p className="text-xs lux-muted">
                        Review detected commitments and convert approved suggestions directly into Daily Planner tasks or Smart Reminders.
                      </p>
                    </div>
                  </div>

                  <div className="divide-y divide-[var(--lux-border)]">
                    {activeSuggestions.map((sug) => (
                      <div
                        key={sug.id}
                        className="py-3 first:pt-0 last:pb-0 flex flex-col sm:flex-row sm:items-center justify-between gap-3"
                      >
                        <div className="space-y-0.5 text-xs">
                          <div className="flex flex-wrap items-center gap-2">
                            <span className="font-semibold lux-text capitalize">
                              {sug.suggestionType.replace('_', ' ')} · {sug.title}
                            </span>
                            <span className="font-mono-tabular lux-muted">
                              {Math.round(sug.confidence * 100)}%
                            </span>
                          </div>
                          <p className="lux-muted">{sug.explanation}</p>
                          {(sug.suggestedDate || sug.suggestedTime) && (
                            <p className="font-mono-tabular lux-accent">
                              Detected timing: {[sug.suggestedDate, sug.suggestedTime].filter(Boolean).join(' ')}
                            </p>
                          )}
                        </div>

                        {sug.status === 'pending' ? (
                          <div className="flex flex-wrap items-center gap-2 shrink-0">
                            {onConvertSuggestion && (
                              <>
                                <LuxuryButton
                                  type="button"
                                  variant="primary"
                                  disabled={emergencyPause}
                                  onClick={() => void onConvertSuggestion(sug.id, 'task')}
                                  className="h-8 px-3 text-xs"
                                >
                                  Convert to Task
                                </LuxuryButton>
                                <LuxuryButton
                                  type="button"
                                  variant="secondary"
                                  disabled={emergencyPause}
                                  onClick={() => void onConvertSuggestion(sug.id, 'reminder')}
                                  className="h-8 px-3 text-xs"
                                >
                                  Schedule Reminder
                                </LuxuryButton>
                              </>
                            )}
                            <LuxuryButton
                              type="button"
                              variant={onConvertSuggestion ? 'secondary' : 'primary'}
                              disabled={emergencyPause}
                              onClick={() => void onDecideSuggestion(sug.id, 'approved')}
                              className="h-8 px-3 text-xs"
                            >
                              Confirm Card
                            </LuxuryButton>
                            <LuxuryButton
                              type="button"
                              variant="ghost"
                              disabled={emergencyPause}
                              onClick={() => void onDecideSuggestion(sug.id, 'dismissed')}
                              className="h-8 px-2.5 text-xs"
                            >
                              Dismiss
                            </LuxuryButton>
                          </div>
                        ) : (
                          <span className="text-xs font-mono-tabular capitalize lux-muted shrink-0">
                            {sug.status}
                          </span>
                        )}
                      </div>
                    ))}
                  </div>
                </LuxuryCard>
              )}
            </>
          )}
        </div>
      </div>

      {/* Communication Summary Generator */}
      <LuxuryCard className="p-5 sm:p-6 space-y-4">
        <div className="flex flex-col md:flex-row md:items-center justify-between gap-3 border-b lux-border pb-4">
          <div className="flex items-start gap-2.5">
            <FileText className="h-4 w-4 lux-accent shrink-0 mt-1" />
            <div>
              <h3 className="font-display text-base font-semibold lux-text">
                Communication Summaries (With Honest Coverage Disclosure)
              </h3>
              <p className="text-xs lux-muted">
                Generates concise summaries strictly from captured notification events in English, Urdu, or Roman Urdu.
              </p>
            </div>
          </div>

          <div className="flex flex-wrap items-center gap-2">
            <select
              aria-label="Summary scope"
              value={summaryScope}
              onChange={(e) => setSummaryScope(e.target.value as CommunicationSummaryScope)}
              className="h-9 rounded-lg border lux-border lux-surface-elevated px-3 text-xs lux-text"
            >
              <option value="recent">Recent Captured Events</option>
              <option value="pending">Pending Reply Queue</option>
              <option value="important">Important / Critical</option>
              <option value="contact">By Contact</option>
              <option value="individual">Selected Event</option>
            </select>

            {summaryScope === 'contact' && (
              <select
                aria-label="Summary target contact"
                value={summaryContactId}
                onChange={(e) => setSummaryContactId(e.target.value)}
                className="h-9 rounded-lg border lux-border lux-surface-elevated px-3 text-xs lux-text"
              >
                <option value="">Select contact...</option>
                {contacts.map((c) => (
                  <option key={c.id} value={c.id}>
                    {c.displayName}
                  </option>
                ))}
              </select>
            )}

            <select
              aria-label="Summary language"
              value={summaryLanguage}
              onChange={(e) =>
                setSummaryLanguage(e.target.value as 'auto' | SmartReplyLanguage)
              }
              className="h-9 rounded-lg border lux-border lux-surface-elevated px-3 text-xs lux-text"
            >
              <option value="auto">Auto Language</option>
              <option value="English">English</option>
              <option value="Urdu">Urdu (اردو)</option>
              <option value="Roman Urdu">Roman Urdu</option>
            </select>

            <LuxuryButton
              type="button"
              variant="primary"
              disabled={
                emergencyPause ||
                busyAction === 'summary' ||
                (summaryScope === 'contact' && !summaryContactId)
              }
              onClick={() => void handleCreateSummary()}
              className="h-9 px-3.5 text-xs"
            >
              {busyAction === 'summary' ? 'Summarizing...' : 'Generate Summary'}
            </LuxuryButton>
          </div>
        </div>

        {summaries.length === 0 ? (
          <p className="text-xs lux-muted">
            No communication summaries generated yet. Choose a scope above to summarize captured notifications.
          </p>
        ) : (
          <div className="divide-y divide-[var(--lux-border)]">
            {summaries.slice(0, 5).map((sum) => (
              <div key={sum.id} className="py-3.5 first:pt-0 last:pb-0 space-y-1.5">
                <div className="flex flex-wrap items-center justify-between gap-2 text-xs lux-muted">
                  <span>
                    <strong className="lux-text capitalize">{sum.scope}</strong> ·{' '}
                    {sum.timePeriodLabel} · {sum.eventCount} event(s) · {sum.language}
                  </span>
                  <span className="font-mono-tabular">{formatTimeShort(sum.createdAt)}</span>
                </div>
                <p
                  dir="auto"
                  className={`text-sm lux-text whitespace-pre-wrap leading-relaxed ${
                    containsUrduArabicScript(sum.summaryText) ? 'font-urdu-rtl' : ''
                  }`}
                >
                  {sum.summaryText}
                </p>
                <p className="text-xs lux-muted">{sum.coverageDisclosure}</p>
              </div>
            ))}
          </div>
        )}
      </LuxuryCard>
    </LuxuryPanel>
  );
}

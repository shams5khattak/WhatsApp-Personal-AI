import {
  AlertTriangle,
  ArrowRight,
  Bell,
  Bot,
  CalendarDays,
  CheckCircle2,
  Cpu,
  History,
  Link2,
  MessageSquare,
  PauseCircle,
  PhoneMissed,
  PlayCircle,
  ShieldAlert,
  Smartphone,
  UserCheck,
  Zap,
} from 'lucide-react';
import { PHASE_STATUS_REGISTRY } from '../data/phaseStatusRegistry';
import type {
  CommunicationDashboardMetrics,
  CommunicationEventRecord,
  GranularPhaseStatus,
  NavSectionId,
  PlannerDashboardSummary,
  SystemStatusResponse,
} from '../types/system';
import {
  LuxuryButton,
  LuxuryCard,
  LuxuryCounter,
  LuxuryPanel,
  LuxuryPriorityText,
  LuxuryProgressRing,
} from './LuxuryUI';

interface DashboardViewProps {
  status: SystemStatusResponse;
  onNavigate: (section: NavSectionId) => void;
  onToggleEmergencyPause: () => void;
  pauseUpdating: boolean;
  communicationMetrics?: CommunicationDashboardMetrics;
  urgentEvents?: CommunicationEventRecord[];
  plannerDashboard?: PlannerDashboardSummary;
  onCompleteTask?: (taskId: string) => Promise<void>;
  onSnoozeReminder?: (reminderId: string, minutes: number) => Promise<void>;
  onCompleteReminder?: (reminderId: string) => Promise<void>;
  reducedMotion?: boolean;
}

function formatTimestamp(iso: string | null): string {
  if (!iso) return 'Not recorded yet';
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

export function DashboardView({
  status,
  onNavigate,
  onToggleEmergencyPause,
  pauseUpdating,
  communicationMetrics,
  urgentEvents = [],
  plannerDashboard,
  onCompleteTask,
  onSnoozeReminder,
  onCompleteReminder,
  reducedMotion = false,
}: DashboardViewProps) {
  const countMetrics = [
    {
      label: 'Incoming Notifications',
      value: status.counts.incomingNotifications,
      sublabel: 'Captured via Android listener',
      target: 'conversations' as NavSectionId,
    },
    {
      label: 'Available Contacts',
      value: status.counts.contacts,
      sublabel: `${status.counts.unknownContacts} unknown pending approval`,
      target: 'contacts' as NavSectionId,
    },
    {
      label: 'Missed Calls',
      value: communicationMetrics?.missedCallsCount ?? status.counts.missedCalls,
      sublabel: 'WhatsApp call alerts',
      target: 'missed-calls' as NavSectionId,
    },
    {
      label: 'Needs Response',
      value: communicationMetrics?.needsResponseCount ?? 0,
      sublabel: `${communicationMetrics?.criticalCount ?? 0} critical · ${communicationMetrics?.highPriorityCount ?? 0} high`,
      target: 'conversations' as NavSectionId,
    },
    {
      label: 'Memory Entries',
      value: status.counts.memoryEntries,
      sublabel: 'Isolated contact memory',
      target: 'ai-memory' as NavSectionId,
    },
    {
      label: 'Automation Rules',
      value: status.counts.activeAutomationRules,
      sublabel: status.emergencyPause
        ? 'Blocked by Emergency Pause'
        : `${plannerDashboard?.activeAutomations.length ?? status.counts.activeAutomationRules} active · safe approval`,
      target: 'automation' as NavSectionId,
    },
  ];

  return (
    <LuxuryPanel reducedMotion={reducedMotion} className="space-y-6">
      {status.emergencyPause && (
        <LuxuryCard
          elevated
          role="alert"
          className="p-4 sm:p-5 flex flex-col sm:flex-row sm:items-center justify-between gap-4"
        >
          <div className="flex items-start gap-3">
            <ShieldAlert
              className="h-5 w-5 shrink-0 mt-0.5"
              style={{ color: 'var(--lux-danger)' }}
            />
            <div>
              <h2 className="font-display text-sm font-semibold lux-text">
                Emergency Pause Active
              </h2>
              <p className="text-sm lux-muted mt-0.5">
                All AI processing, Communication Intelligence, and automated actions are halted
                {status.emergencyPauseUpdatedAt
                  ? ` since ${formatTimestamp(status.emergencyPauseUpdatedAt)}`
                  : ''}
                .
              </p>
            </div>
          </div>
          <LuxuryButton
            type="button"
            variant="primary"
            onClick={onToggleEmergencyPause}
            disabled={pauseUpdating}
            className="h-10 px-4"
          >
            <PlayCircle className="h-4 w-4 shrink-0" />
            <span>Resume System</span>
          </LuxuryButton>
        </LuxuryCard>
      )}

      {/* Primary System Readiness Overview */}
      <section aria-labelledby="readiness-heading">
        <div className="flex flex-col sm:flex-row sm:items-end justify-between gap-2 mb-3">
          <div>
            <h2
              id="readiness-heading"
              className="font-display text-lg font-semibold lux-text"
            >
              System &amp; Ecosystem Readiness
            </h2>
            <p className="text-sm lux-muted">
              Live status reported by the backend server. No simulated devices or placeholder contacts.
            </p>
          </div>
          <p className="text-xs font-mono-tabular lux-muted">
            Phase {status.currentPhase} · Server time {formatTimestamp(status.serverTime)}
          </p>
        </div>

        <div className="grid grid-cols-1 md:grid-cols-2 xl:grid-cols-4 gap-4">
          <LuxuryCard interactive className="p-5 flex flex-col justify-between gap-4">
            <div className="space-y-2">
              <div className="flex items-center justify-between gap-2">
                <span className="text-xs font-medium lux-muted">AI Intelligence Engine</span>
                <Bot className="h-4 w-4 lux-accent shrink-0" />
              </div>
              <p className="font-display text-base font-semibold lux-text">
                {status.emergencyPause
                  ? 'Paused'
                  : status.aiEngine.initialized
                    ? `Active (Phase ${status.currentPhase})`
                    : 'Unavailable'}
              </p>
              <p className="text-xs lux-muted leading-relaxed">
                {status.aiEngine.statusLabel}
              </p>
            </div>
            <div className="pt-3 border-t lux-border flex items-center justify-between text-xs">
              <span className="font-mono-tabular lux-muted">
                Quota {status.aiEngine.requestsUsedToday}/{status.aiEngine.dailyRequestLimit}
              </span>
              <button
                type="button"
                onClick={() => onNavigate('ai-assistant')}
                className="inline-flex items-center gap-1 font-medium lux-accent hover:underline whitespace-nowrap"
              >
                <span>Open Assistant</span>
                <ArrowRight className="h-3.5 w-3.5" />
              </button>
            </div>
          </LuxuryCard>

          <LuxuryCard interactive className="p-5 flex flex-col justify-between gap-4">
            <div className="space-y-2">
              <div className="flex items-center justify-between gap-2">
                <span className="text-xs font-medium lux-muted">Android Companion</span>
                <Smartphone className="h-4 w-4 lux-accent shrink-0" />
              </div>
              <p className="font-display text-base font-semibold lux-text">
                {status.androidCompanion.connectedDevicesCount > 0
                  ? `${status.androidCompanion.connectedDevicesCount} Connected`
                  : 'Not Paired'}
              </p>
              <p className="text-xs lux-muted leading-relaxed">
                {status.androidCompanion.statusLabel}
              </p>
            </div>
            <div className="pt-3 border-t lux-border flex items-center justify-between text-xs">
              <span className="font-mono-tabular lux-muted">
                Sync: {status.androidCompanion.lastSyncAt ? formatTimestamp(status.androidCompanion.lastSyncAt) : 'Never'}
              </span>
              <button
                type="button"
                onClick={() => onNavigate('android-device')}
                className="inline-flex items-center gap-1 font-medium lux-accent hover:underline whitespace-nowrap"
              >
                <span>Setup Guide</span>
                <ArrowRight className="h-3.5 w-3.5" />
              </button>
            </div>
          </LuxuryCard>

          <LuxuryCard interactive className="p-5 flex flex-col justify-between gap-4">
            <div className="space-y-2">
              <div className="flex items-center justify-between gap-2">
                <span className="text-xs font-medium lux-muted">WhatsApp Notification Access</span>
                <Link2 className="h-4 w-4 lux-accent shrink-0" />
              </div>
              <p className="font-display text-base font-semibold lux-text">
                {status.whatsappIntegration.notificationPermissionGranted
                  ? 'Permission Granted'
                  : 'Permission Unavailable'}
              </p>
              <p className="text-xs lux-muted leading-relaxed">
                {status.whatsappIntegration.statusLabel}
              </p>
            </div>
            <div className="pt-3 border-t lux-border flex items-center justify-between text-xs">
              <span className="lux-muted">Personal account only</span>
              <button
                type="button"
                onClick={() => onNavigate('whatsapp-connection')}
                className="inline-flex items-center gap-1 font-medium lux-accent hover:underline whitespace-nowrap"
              >
                <span>Boundaries</span>
                <ArrowRight className="h-3.5 w-3.5" />
              </button>
            </div>
          </LuxuryCard>

          <LuxuryCard interactive className="p-5 flex flex-col justify-between gap-4">
            <div className="space-y-2">
              <div className="flex items-center justify-between gap-2">
                <span className="text-xs font-medium lux-muted">Emergency &amp; Safety Guard</span>
                {status.emergencyPause ? (
                  <AlertTriangle className="h-4 w-4 shrink-0" style={{ color: 'var(--lux-danger)' }} />
                ) : (
                  <CheckCircle2 className="h-4 w-4 shrink-0" style={{ color: 'var(--lux-success)' }} />
                )}
              </div>
              <p className="font-display text-base font-semibold lux-text">
                {status.emergencyPause ? 'System Halted' : 'Normal Standby'}
              </p>
              <p className="text-xs lux-muted leading-relaxed">
                {status.emergencyPause
                  ? 'Emergency pause blocks all AI processing and companion actions.'
                  : 'Approval gates active. Auto-send remains disabled.'}
              </p>
            </div>
            <div className="pt-3 border-t lux-border flex items-center justify-between gap-2">
              <button
                type="button"
                onClick={onToggleEmergencyPause}
                disabled={pauseUpdating}
                className="inline-flex items-center gap-1.5 text-xs font-semibold whitespace-nowrap"
                style={{ color: status.emergencyPause ? 'var(--lux-success)' : 'var(--lux-danger)' }}
              >
                {status.emergencyPause ? (
                  <>
                    <PlayCircle className="h-3.5 w-3.5" />
                    <span>Resume Now</span>
                  </>
                ) : (
                  <>
                    <PauseCircle className="h-3.5 w-3.5" />
                    <span>Trigger Pause</span>
                  </>
                )}
              </button>
              <button
                type="button"
                onClick={() => onNavigate('security')}
                className="text-xs font-medium lux-muted hover:text-[var(--lux-text)] whitespace-nowrap"
              >
                Security
              </button>
            </div>
          </LuxuryCard>
        </div>
      </section>

      {/* Live Numeric Counters (Hairline Metric Strip) */}
      <section aria-labelledby="counters-heading">
        <h2
          id="counters-heading"
          className="font-display text-base font-semibold lux-text mb-3"
        >
          Workspace Data Counts
        </h2>
        <div className="rounded-xl border lux-border bg-[var(--lux-border)] grid grid-cols-2 md:grid-cols-3 xl:grid-cols-6 gap-px overflow-hidden">
          {countMetrics.map((metric) => (
            <button
              key={metric.label}
              type="button"
              onClick={() => onNavigate(metric.target)}
              className="lux-surface p-4 text-left hover:bg-[var(--lux-surface-elevated)] transition-colors focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-inset focus-visible:ring-[var(--lux-primary)]"
            >
              <span className="block text-xs font-medium lux-muted truncate">
                {metric.label}
              </span>
              <LuxuryCounter
                value={metric.value}
                reducedMotion={reducedMotion}
                className="mt-1.5 block text-2xl font-semibold lux-text"
              />
              <span className="mt-1 block text-xs lux-muted truncate">
                {metric.sublabel}
              </span>
            </button>
          ))}
        </div>
      </section>

      {/* Operational Panels: Communication Intelligence Queue & Planner/Pending */}
      <div className="grid grid-cols-1 lg:grid-cols-2 gap-6">
        <LuxuryCard className="flex flex-col">
          <div className="px-5 py-4 border-b lux-border flex items-center justify-between gap-4">
            <div className="flex items-center gap-2.5 min-w-0">
              <MessageSquare className="h-4 w-4 lux-accent shrink-0" />
              <h2 className="font-display text-sm font-semibold lux-text truncate">
                Communication Intelligence Queue
              </h2>
            </div>
            <div className="flex items-center gap-3 shrink-0">
              <button
                type="button"
                onClick={() => onNavigate('missed-calls')}
                className="inline-flex items-center gap-1 text-xs font-medium lux-muted hover:text-[var(--lux-text)] whitespace-nowrap"
              >
                <PhoneMissed className="h-3.5 w-3.5" />
                <span>Missed Calls</span>
              </button>
              <button
                type="button"
                onClick={() => onNavigate('conversations')}
                className="text-xs font-medium lux-accent hover:underline whitespace-nowrap"
              >
                Open Workspace
              </button>
            </div>
          </div>

          <div className="p-6 flex-1 flex flex-col justify-between gap-4">
            {urgentEvents.length === 0 ? (
              <div className="space-y-2">
                <p className="text-sm font-medium lux-text">
                  {status.counts.incomingNotifications > 0
                    ? `${status.counts.incomingNotifications} notification(s) awaiting triage`
                    : 'No communication events captured yet'}
                </p>
                <p className="text-sm lux-muted leading-relaxed">
                  {communicationMetrics?.coverageNote ||
                    'Priority scoring, Smart Reply drafts, and summaries reflect captured WhatsApp notifications only.'}
                </p>
              </div>
            ) : (
              <div className="divide-y divide-[var(--lux-border)]">
                {urgentEvents.slice(0, 4).map((ev) => (
                  <button
                    key={ev.id}
                    type="button"
                    onClick={() => onNavigate('conversations')}
                    className="w-full py-2.5 first:pt-0 last:pb-0 text-left flex items-start justify-between gap-3 hover:opacity-90"
                  >
                    <div className="min-w-0">
                      <p className="text-sm font-medium lux-text truncate">
                        {ev.matchedContactName || ev.senderName}
                      </p>
                      <p className="text-xs lux-muted truncate">{ev.summary || ev.messageText}</p>
                    </div>
                    <LuxuryPriorityText priority={ev.priority} />
                  </button>
                ))}
              </div>
            )}

            <div className="pt-4 border-t lux-border flex flex-wrap items-center justify-between gap-3 text-xs lux-muted">
              <span className="inline-flex items-center gap-1.5">
                <UserCheck className="h-3.5 w-3.5" />
                <span>
                  Drafts ready: {communicationMetrics?.draftPreparedCount ?? 0} · Waiting approval:{' '}
                  {communicationMetrics?.waitingApprovalCount ?? 0}
                </span>
              </span>
              <button
                type="button"
                onClick={() => onNavigate('whatsapp-connection')}
                className="font-medium lux-text hover:text-[var(--lux-primary)] whitespace-nowrap"
              >
                Notification Bridge
              </button>
            </div>
          </div>
        </LuxuryCard>

        <LuxuryCard className="flex flex-col">
          <div className="px-5 py-4 border-b lux-border flex items-center justify-between gap-4">
            <div className="flex items-center gap-2.5 min-w-0">
              <CalendarDays className="h-4 w-4 lux-accent shrink-0" />
              <h2 className="font-display text-sm font-semibold lux-text truncate">
                Daily Planner &amp; Smart Reminders
              </h2>
            </div>
            <div className="flex items-center gap-3 shrink-0">
              <button
                type="button"
                onClick={() => onNavigate('reminders')}
                className="inline-flex items-center gap-1 text-xs font-medium lux-muted hover:text-[var(--lux-text)] whitespace-nowrap"
              >
                <Bell className="h-3.5 w-3.5" />
                <span>Reminders</span>
              </button>
              <button
                type="button"
                onClick={() => onNavigate('daily-planner')}
                className="text-xs font-medium lux-accent hover:underline whitespace-nowrap"
              >
                Open Planner
              </button>
            </div>
          </div>

          <div className="p-6 flex-1 flex flex-col justify-between gap-4">
            <div className="flex items-center justify-between gap-4">
              <div className="flex items-center gap-3.5 min-w-0">
                <LuxuryProgressRing
                  percent={plannerDashboard?.stats.completionRatePercent ?? 0}
                  size={52}
                  strokeWidth={5}
                  reducedMotion={reducedMotion}
                />
                <div className="space-y-0.5 min-w-0">
                  <p className="text-sm font-medium lux-text font-mono-tabular">
                    {(plannerDashboard?.todaysTasks.length ?? 0)} today ·{' '}
                    {(plannerDashboard?.stats.overdueCount ?? 0)} overdue ·{' '}
                    {(plannerDashboard?.stats.completedCount ?? 0)} completed
                  </p>
                  <p className="text-xs lux-muted">
                    {plannerDashboard?.dueOrMissedReminders.length
                      ? `${plannerDashboard.dueOrMissedReminders.length} due/catch-up reminder(s)`
                      : `${plannerDashboard?.upcomingReminders.length ?? 0} upcoming reminder(s)`}{' '}
                    · {communicationMetrics?.pendingSuggestionsCount ?? 0} WhatsApp suggestion(s)
                  </p>
                </div>
              </div>
            </div>

            {(plannerDashboard?.dueOrMissedReminders.length || plannerDashboard?.todaysTasks.length || plannerDashboard?.overdueTasks.length) ? (
              <div className="divide-y divide-[var(--lux-border)]">
                {plannerDashboard.dueOrMissedReminders.slice(0, 2).map((rem) => (
                  <div key={rem.id} className="py-2 first:pt-0 flex items-center justify-between gap-3">
                    <div className="min-w-0">
                      <p className="text-xs font-medium lux-text truncate">
                        Reminder: {rem.title}
                      </p>
                      <p className="text-xs font-mono-tabular lux-muted">
                        {rem.scheduledDate} {rem.scheduledTime} · {rem.status.replace('_', ' ')}
                      </p>
                    </div>
                    <div className="flex items-center gap-1.5 shrink-0">
                      {onSnoozeReminder && (
                        <button
                          type="button"
                          disabled={status.emergencyPause}
                          onClick={() => void onSnoozeReminder(rem.id, 10)}
                          className="lux-btn-secondary h-7 px-2 rounded-md text-xs disabled:opacity-50"
                        >
                          Snooze 10m
                        </button>
                      )}
                      {onCompleteReminder && (
                        <button
                          type="button"
                          disabled={status.emergencyPause}
                          onClick={() => void onCompleteReminder(rem.id)}
                          className="lux-btn-primary h-7 px-2 rounded-md text-xs disabled:opacity-50"
                        >
                          Done
                        </button>
                      )}
                    </div>
                  </div>
                ))}
                {[...plannerDashboard.overdueTasks, ...plannerDashboard.todaysTasks]
                  .slice(0, 2)
                  .map((task) => (
                    <div key={task.id} className="py-2 last:pb-0 flex items-center justify-between gap-3">
                      <div className="min-w-0">
                        <p className="text-xs font-medium lux-text truncate">{task.title}</p>
                        <p className="text-xs font-mono-tabular lux-muted">
                          {task.dueDate ?? 'No deadline'} {task.dueTime ?? ''} · {task.priority}
                        </p>
                      </div>
                      {onCompleteTask && task.status !== 'completed' && (
                        <button
                          type="button"
                          disabled={status.emergencyPause}
                          onClick={() => void onCompleteTask(task.id)}
                          className="lux-btn-secondary h-7 px-2.5 rounded-md text-xs shrink-0 disabled:opacity-50"
                        >
                          Complete
                        </button>
                      )}
                    </div>
                  ))}
              </div>
            ) : (
              <p className="text-xs lux-muted leading-relaxed">
                {plannerDashboard?.aiInsights?.[0] ||
                  'Create tasks or schedule reminders manually, in natural English/Urdu/Roman Urdu via AI Assistant, or by converting WhatsApp suggestion cards.'}
              </p>
            )}

            <div className="pt-4 border-t lux-border flex flex-wrap items-center justify-between gap-3 text-xs lux-muted">
              <span className="truncate">
                {plannerDashboard?.aiInsights?.[1] ||
                  `Approval-safe automation rules active: ${plannerDashboard?.activeAutomations.length ?? 0}`}
              </span>
              <button
                type="button"
                onClick={() => onNavigate('conversations')}
                className="font-medium lux-text hover:text-[var(--lux-primary)] whitespace-nowrap"
              >
                Convert WhatsApp Suggestions
              </button>
            </div>
          </div>
        </LuxuryCard>
      </div>

      {/* Memory Statistics & Recent Activities */}
      <div className="grid grid-cols-1 lg:grid-cols-3 gap-6">
        <LuxuryCard className="p-5 space-y-4">
          <div className="flex items-center justify-between">
            <h2 className="font-display text-sm font-semibold lux-text">
              Memory &amp; Safety State
            </h2>
            <Cpu className="h-4 w-4 lux-muted" />
          </div>

          <div className="divide-y divide-[var(--lux-border)] text-sm">
            <div className="py-3 flex items-center justify-between gap-3">
              <span className="lux-muted">Personal Memory</span>
              <span className="font-mono-tabular font-medium lux-text">
                {status.counts.memoryEntries} records
              </span>
            </div>
            <div className="py-3 flex items-center justify-between gap-3">
              <span className="lux-muted">Contact Isolation</span>
              <span className="font-medium lux-text">Enforced (Phase 5)</span>
            </div>
            <div className="py-3 flex items-center justify-between gap-3">
              <span className="lux-muted">Smart Reply Auto-Send</span>
              <span className="font-medium lux-text">Disabled (Approval Required)</span>
            </div>
            <div className="py-3 flex items-center justify-between gap-3">
              <span className="lux-muted">Database Storage</span>
              <span className="font-medium lux-text">
                {status.database.firestoreConnected
                  ? 'Firestore Connected'
                  : status.database.firebaseConfigured
                    ? 'Auth Pending'
                    : 'Not Configured'}
              </span>
            </div>
          </div>

          <div className="pt-2 flex items-center gap-3">
            <button
              type="button"
              onClick={() => onNavigate('ai-memory')}
              className="inline-flex items-center gap-1.5 text-xs font-medium lux-accent hover:underline whitespace-nowrap"
            >
              <span>AI Memory</span>
              <ArrowRight className="h-3.5 w-3.5" />
            </button>
            <span className="lux-muted opacity-50" aria-hidden="true">
              ·
            </span>
            <button
              type="button"
              onClick={() => onNavigate('automation')}
              className="inline-flex items-center gap-1.5 text-xs font-medium lux-accent hover:underline whitespace-nowrap"
            >
              <Zap className="h-3.5 w-3.5" />
              <span>Automation</span>
            </button>
          </div>
        </LuxuryCard>

        <LuxuryCard className="lg:col-span-2 flex flex-col">
          <div className="px-5 py-4 border-b lux-border flex items-center justify-between gap-4">
            <div className="flex items-center gap-2.5 min-w-0">
              <History className="h-4 w-4 lux-muted shrink-0" />
              <h2 className="font-display text-sm font-semibold lux-text truncate">
                Recent Activities
              </h2>
            </div>
            <button
              type="button"
              onClick={() => onNavigate('activity-history')}
              className="text-xs font-medium lux-accent hover:underline whitespace-nowrap shrink-0"
            >
              Full Audit Log
            </button>
          </div>

          <div className="overflow-x-auto">
            <table className="w-full text-left border-collapse">
              <thead className="lux-table-head">
                <tr className="border-b lux-border text-xs font-medium lux-muted">
                  <th className="py-2.5 px-5">Action</th>
                  <th className="py-2.5 px-4">Category</th>
                  <th className="py-2.5 px-4">Source</th>
                  <th className="py-2.5 px-5 text-right">Timestamp</th>
                </tr>
              </thead>
              <tbody className="divide-y divide-[var(--lux-border)] text-sm">
                {status.activityLogs.length === 0 ? (
                  <tr>
                    <td colSpan={4} className="py-6 px-5 text-center text-xs lux-muted">
                      No activity history recorded yet. Actions you take in this workspace will appear here.
                    </td>
                  </tr>
                ) : (
                  status.activityLogs.slice(0, 5).map((entry) => (
                    <tr key={entry.id} className="lux-table-row transition-colors">
                      <td className="py-3 px-5">
                        <p className="font-medium lux-text">{entry.action}</p>
                        <p className="text-xs lux-muted mt-0.5">{entry.detail}</p>
                      </td>
                      <td className="py-3 px-4 text-xs capitalize lux-muted whitespace-nowrap">
                        {entry.category}
                      </td>
                      <td className="py-3 px-4 text-xs lux-muted whitespace-nowrap">
                        {entry.actor}
                      </td>
                      <td className="py-3 px-5 text-right font-mono-tabular text-xs lux-muted whitespace-nowrap">
                        {formatTimestamp(entry.timestamp)}
                      </td>
                    </tr>
                  ))
                )}
              </tbody>
            </table>
          </div>
        </LuxuryCard>
      </div>

      {/* Ecosystem Phase Status Matrix (Canonical Phase Status Registry) */}
      <LuxuryCard className="overflow-hidden">
        <div className="px-5 py-4 border-b lux-border flex flex-col sm:flex-row sm:items-center justify-between gap-3">
          <div>
            <h2 className="font-display text-sm font-semibold lux-text">
              Ecosystem Phase Status Matrix (Phases 1–10)
            </h2>
            <p className="text-xs lux-muted mt-0.5">
              Canonical runtime &amp; inspection breakdown across Web, Express Backend, and Native Android Companion.
            </p>
          </div>
          <div className="flex items-center gap-3 text-xs">
            <span className="font-mono-tabular lux-muted">
              Active AI: {status.aiPreferences?.aiProvider ?? 'gemini'} ({status.aiEngine.model})
            </span>
            <button
              type="button"
              onClick={() => onNavigate('security')}
              className="font-medium lux-accent hover:underline whitespace-nowrap"
            >
              AI Provider Controls
            </button>
          </div>
        </div>

        <div className="overflow-x-auto">
          <table className="w-full text-left border-collapse">
            <thead className="lux-table-head">
              <tr className="border-b lux-border text-xs font-medium lux-muted">
                <th className="py-2.5 px-5">Phase</th>
                <th className="py-2.5 px-4">Overall</th>
                <th className="py-2.5 px-4">Web</th>
                <th className="py-2.5 px-4">Backend</th>
                <th className="py-2.5 px-4">Android</th>
                <th className="py-2.5 px-5">Verification Scope</th>
              </tr>
            </thead>
            <tbody className="divide-y divide-[var(--lux-border)] text-xs">
              {(status.phaseStatuses ?? PHASE_STATUS_REGISTRY).map((row) => {
                const badgeTone = (val: GranularPhaseStatus) =>
                  val === 'Accepted'
                    ? 'text-[var(--lux-success)]'
                    : val === 'Tested' || val === 'Build Verified'
                      ? 'text-[var(--lux-primary)]'
                      : val === 'Implemented' || val === 'In Progress'
                        ? 'text-[var(--lux-warning)]'
                        : 'lux-muted';
                return (
                  <tr
                    key={row.phase}
                    className={
                      row.phase === status.currentPhase
                        ? 'lux-nav-active transition-colors'
                        : 'lux-table-row transition-colors'
                    }
                  >
                    <td className="py-3 px-5">
                      <p className="font-medium lux-text">
                        Phase {row.phase}: {row.title}
                      </p>
                    </td>
                    <td className={`py-3 px-4 font-mono whitespace-nowrap font-semibold ${badgeTone(row.status)}`}>
                      {row.status}
                    </td>
                    <td className={`py-3 px-4 font-mono whitespace-nowrap ${badgeTone(row.webStatus)}`}>
                      {row.webStatus}
                    </td>
                    <td className={`py-3 px-4 font-mono whitespace-nowrap ${badgeTone(row.backendStatus)}`}>
                      {row.backendStatus}
                    </td>
                    <td className={`py-3 px-4 font-mono whitespace-nowrap ${badgeTone(row.androidStatus)}`}>
                      {row.androidStatus}
                    </td>
                    <td className="py-3 px-5 lux-muted">{row.verificationScope}</td>
                  </tr>
                );
              })}
            </tbody>
          </table>
        </div>
      </LuxuryCard>
    </LuxuryPanel>
  );
}

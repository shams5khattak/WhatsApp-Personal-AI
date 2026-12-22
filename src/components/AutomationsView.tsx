import { useState } from 'react';
import {
  Activity,
  Edit3,
  PauseCircle,
  Play,
  Plus,
  ShieldCheck,
  Trash2,
  X,
  Zap,
} from 'lucide-react';
import { safeTrim } from '../utils/safeString';
import type {
  AutomationActionType,
  AutomationExecutionRecord,
  AutomationRuleRecord,
  AutomationTriggerType,
  CommunicationPriority,
  ContactType,
} from '../types/system';
import {
  LuxuryButton,
  LuxuryCard,
  LuxuryPanel,
} from './LuxuryUI';

interface AutomationsViewProps {
  emergencyPause: boolean;
  reducedMotion: boolean;
  rules: AutomationRuleRecord[];
  executions: AutomationExecutionRecord[];
  onCreateRule: (input: Record<string, unknown>) => Promise<void>;
  onUpdateRule: (ruleId: string, patch: Record<string, unknown>) => Promise<void>;
  onToggleRule: (ruleId: string, enabled: boolean) => Promise<void>;
  onRunRule: (ruleId: string) => Promise<void>;
  onDeleteRule: (ruleId: string) => Promise<void>;
}

const TRIGGER_OPTIONS: ReadonlyArray<{ id: AutomationTriggerType; label: string }> = [
  { id: 'whatsapp_message_received', label: 'WhatsApp Message Received' },
  { id: 'whatsapp_missed_call', label: 'WhatsApp Missed Call' },
  { id: 'keyword_match', label: 'Keyword Match' },
  { id: 'high_priority_event', label: 'High / Critical Priority Event' },
  { id: 'task_overdue', label: 'Task Overdue' },
  { id: 'scheduled_routine', label: 'Scheduled Routine' },
  { id: 'daily_digest', label: 'Daily Summary Digest' },
];

const ACTION_OPTIONS: ReadonlyArray<{ id: AutomationActionType; label: string }> = [
  { id: 'create_followup_task', label: 'Create Follow-Up Task' },
  { id: 'create_smart_reminder', label: 'Create Smart Reminder' },
  { id: 'prepare_whatsapp_reply_draft', label: 'Prepare WhatsApp Reply Draft (Approval Required)' },
  { id: 'prepare_daily_digest', label: 'Prepare Daily Digest' },
  { id: 'flag_for_approval', label: 'Flag for User Approval' },
];

function detectClientTimezone(): string {
  try {
    return Intl.DateTimeFormat().resolvedOptions().timeZone || 'UTC';
  } catch {
    return 'UTC';
  }
}

function triggerLabel(t: AutomationTriggerType): string {
  return TRIGGER_OPTIONS.find((x) => x.id === t)?.label ?? t;
}

function actionLabel(a: AutomationActionType): string {
  return ACTION_OPTIONS.find((x) => x.id === a)?.label ?? a;
}

function statusColor(status: AutomationRuleRecord['lastStatus']): string {
  if (status === 'success') return 'var(--lux-success)';
  if (status === 'awaiting_approval' || status === 'retrying') return 'var(--lux-warning)';
  if (status === 'failed' || status === 'skipped_paused') return 'var(--lux-danger)';
  return 'var(--lux-muted)';
}

export function AutomationsView({
  emergencyPause,
  reducedMotion,
  rules,
  executions,
  onCreateRule,
  onUpdateRule,
  onToggleRule,
  onRunRule,
  onDeleteRule,
}: AutomationsViewProps) {
  const detectedTz = detectClientTimezone();
  const [showModal, setShowModal] = useState(false);
  const [editingRule, setEditingRule] = useState<AutomationRuleRecord | null>(null);

  const [name, setName] = useState('');
  const [description, setDescription] = useState('');
  const [triggerType, setTriggerType] = useState<AutomationTriggerType>('whatsapp_missed_call');
  const [actionType, setActionType] = useState<AutomationActionType>('create_followup_task');
  const [conditionSenderMatch, setConditionSenderMatch] = useState('');
  const [keywordsText, setKeywordsText] = useState('');
  const [conditionMinPriority, setConditionMinPriority] = useState<'' | CommunicationPriority>('');
  const [conditionContactType, setConditionContactType] = useState<'' | ContactType>('');
  const [quietHoursStart, setQuietHoursStart] = useState('');
  const [quietHoursEnd, setQuietHoursEnd] = useState('');
  const [actionDelayMinutes, setActionDelayMinutes] = useState('0');
  const [actionTemplate, setActionTemplate] = useState('');
  const [requiresUserApproval, setRequiresUserApproval] = useState(true);
  const [maxRetries, setMaxRetries] = useState('2');
  const [dedupWindowMinutes, setDedupWindowMinutes] = useState('30');
  const [scheduleCronOrTime, setScheduleCronOrTime] = useState('');
  const [busyId, setBusyId] = useState<string | null>(null);
  const [errorMsg, setErrorMsg] = useState<string | null>(null);

  const openCreateModal = () => {
    setEditingRule(null);
    setName('');
    setDescription('');
    setTriggerType('whatsapp_missed_call');
    setActionType('create_followup_task');
    setConditionSenderMatch('');
    setKeywordsText('');
    setConditionMinPriority('');
    setConditionContactType('');
    setQuietHoursStart('');
    setQuietHoursEnd('');
    setActionDelayMinutes('0');
    setActionTemplate('Follow up with {{sender}} regarding WhatsApp alert');
    setRequiresUserApproval(true);
    setMaxRetries('2');
    setDedupWindowMinutes('30');
    setScheduleCronOrTime('');
    setErrorMsg(null);
    setShowModal(true);
  };

  const openEditModal = (rule: AutomationRuleRecord) => {
    setEditingRule(rule);
    setName(rule.name);
    setDescription(rule.description || '');
    setTriggerType(rule.triggerType);
    setActionType(rule.actionType);
    setConditionSenderMatch(rule.conditionSenderMatch ?? '');
    setKeywordsText(rule.conditionKeywords.join(', '));
    setConditionMinPriority(rule.conditionMinPriority ?? '');
    setConditionContactType(rule.conditionContactType ?? '');
    setQuietHoursStart(rule.quietHoursStart ?? '');
    setQuietHoursEnd(rule.quietHoursEnd ?? '');
    setActionDelayMinutes(String(rule.actionDelayMinutes));
    setActionTemplate(rule.actionTemplate || '');
    setRequiresUserApproval(
      rule.actionType === 'prepare_whatsapp_reply_draft' ? true : rule.requiresUserApproval,
    );
    setMaxRetries(String(rule.maxRetries));
    setDedupWindowMinutes(String(rule.dedupWindowMinutes));
    setScheduleCronOrTime(rule.scheduleCronOrTime ?? '');
    setErrorMsg(null);
    setShowModal(true);
  };

  const handleSubmit = async (e: React.FormEvent) => {
    e.preventDefault();
    const cleanName = safeTrim(name, 120);
    if (!cleanName) {
      setErrorMsg('Automation rule name is required.');
      return;
    }

    const keywords = keywordsText
      .split(',')
      .map((s) => safeTrim(s, 60))
      .filter(Boolean)
      .slice(0, 10);

    const payload = {
      name: cleanName,
      description: safeTrim(description, 400),
      enabled: editingRule ? editingRule.enabled : true,
      triggerType,
      conditionSenderMatch: safeTrim(conditionSenderMatch, 100) || null,
      conditionKeywords: keywords,
      conditionMinPriority: conditionMinPriority || null,
      conditionContactType: conditionContactType || null,
      quietHoursStart: safeTrim(quietHoursStart, 10) || null,
      quietHoursEnd: safeTrim(quietHoursEnd, 10) || null,
      actionType,
      actionDelayMinutes: Math.max(0, Math.min(10080, Number(actionDelayMinutes) || 0)),
      actionTemplate: safeTrim(actionTemplate, 600),
      requiresUserApproval:
        actionType === 'prepare_whatsapp_reply_draft' ? true : requiresUserApproval,
      maxRetries: Math.max(0, Math.min(5, Number(maxRetries) || 0)),
      dedupWindowMinutes: Math.max(0, Math.min(10080, Number(dedupWindowMinutes) || 0)),
      scheduleCronOrTime: safeTrim(scheduleCronOrTime, 40) || null,
      timezone: detectedTz,
    };

    setBusyId('save');
    setErrorMsg(null);
    try {
      if (editingRule) {
        await onUpdateRule(editingRule.id, payload);
      } else {
        await onCreateRule(payload);
      }
      setShowModal(false);
    } catch (err) {
      setErrorMsg(err instanceof Error ? err.message : 'Unable to save automation rule.');
    } finally {
      setBusyId(null);
    }
  };

  return (
    <LuxuryPanel reducedMotion={reducedMotion} className="space-y-6">
      <LuxuryCard className="p-5 sm:p-6 space-y-4">
        <div className="flex flex-col lg:flex-row lg:items-center justify-between gap-4 border-b lux-border pb-4">
          <div className="flex items-start gap-3">
            <Zap className="h-5 w-5 lux-accent shrink-0 mt-0.5" />
            <div>
              <h2 className="font-display text-lg font-semibold lux-text">
                Safe Automation Rules &amp; Execution Logs
              </h2>
              <p className="text-sm lux-muted mt-0.5">
                Automate follow-up tasks, reminders, and approval-gated reply drafts with quiet hours, deduplication, and retries.
              </p>
            </div>
          </div>

          <LuxuryButton
            type="button"
            variant="primary"
            disabled={emergencyPause}
            onClick={openCreateModal}
            className="h-9 px-4 text-xs shrink-0"
          >
            <Plus className="h-3.5 w-3.5" />
            <span>Create Automation Rule</span>
          </LuxuryButton>
        </div>

        <div className="rounded-xl border lux-border lux-surface-elevated p-3.5 flex items-start gap-2.5 text-xs">
          {emergencyPause ? (
            <>
              <PauseCircle className="h-4 w-4 shrink-0 mt-0.5" style={{ color: 'var(--lux-danger)' }} />
              <p style={{ color: 'var(--lux-danger)' }}>
                Emergency Pause is active. All automation triggers and background rule evaluations are halted and logged safely.
              </p>
            </>
          ) : (
            <>
              <ShieldCheck className="h-4 w-4 shrink-0 mt-0.5" style={{ color: 'var(--lux-success)' }} />
              <p className="lux-muted">
                <strong className="lux-text">Approval Safety Guarantee:</strong> Automated WhatsApp reply drafting always enforces explicit user approval before dispatch. Rules never silently send external WhatsApp messages.
              </p>
            </>
          )}
        </div>
      </LuxuryCard>

      {errorMsg && !showModal && (
        <div
          role="alert"
          className="rounded-xl border lux-border lux-surface-elevated p-3 text-xs"
          style={{ borderColor: 'var(--lux-danger)', color: 'var(--lux-danger)' }}
        >
          {errorMsg}
        </div>
      )}

      {/* Active Rules List */}
      <LuxuryCard className="p-5 sm:p-6 space-y-4">
        <div className="flex items-center justify-between">
          <h3 className="font-display text-sm font-semibold lux-text">
            Configured Rules ({rules.length})
          </h3>
          <span className="text-xs font-mono-tabular lux-muted">
            {rules.filter((r) => r.enabled).length} enabled
          </span>
        </div>

        {rules.length === 0 ? (
          <div className="rounded-xl border border-dashed lux-border p-8 text-center space-y-3">
            <p className="text-sm font-medium lux-text">No automation rules configured yet</p>
            <p className="text-xs lux-muted max-w-md mx-auto">
              Create rules such as turning WhatsApp missed calls into follow-up tasks or preparing approval-gated draft replies during work hours.
            </p>
          </div>
        ) : (
          <div className="divide-y divide-[var(--lux-border)]">
            {rules.map((rule) => (
              <div
                key={rule.id}
                className="py-4 first:pt-1 last:pb-1 flex flex-col lg:flex-row lg:items-center justify-between gap-4"
              >
                <div className="space-y-1 min-w-0">
                  <div className="flex flex-wrap items-center gap-2">
                    <span className="font-display text-sm font-semibold lux-text">
                      {rule.name}
                    </span>
                    <span
                      className="text-xs font-mono"
                      style={{ color: rule.enabled ? 'var(--lux-success)' : 'var(--lux-muted)' }}
                    >
                      · {rule.enabled ? 'Enabled' : 'Disabled'}
                    </span>
                    <span className="text-xs font-mono" style={{ color: statusColor(rule.lastStatus) }}>
                      · Last: {rule.lastStatus.replace(/_/g, ' ')}
                    </span>
                  </div>

                  {rule.description && (
                    <p className="text-xs lux-muted">{rule.description}</p>
                  )}

                  <p className="text-xs lux-text">
                    Trigger: <span className="font-medium">{triggerLabel(rule.triggerType)}</span> → Action:{' '}
                    <span className="font-medium">{actionLabel(rule.actionType)}</span>
                  </p>

                  <div className="flex flex-wrap items-center gap-x-3 gap-y-1 text-xs font-mono-tabular lux-muted">
                    <span>Runs: {rule.runCount}</span>
                    <span>Dedup: {rule.dedupWindowMinutes}m</span>
                    <span>Max retries: {rule.maxRetries}</span>
                    {(rule.triggerType === 'scheduled_routine' || rule.triggerType === 'daily_digest') && (
                      <span>Daily: {rule.scheduleCronOrTime || 'Time not configured'} ({rule.timezone})</span>
                    )}
                    {rule.quietHoursStart && rule.quietHoursEnd && (
                      <span>
                        Quiet: {rule.quietHoursStart}–{rule.quietHoursEnd}
                      </span>
                    )}
                    {rule.conditionKeywords.length > 0 && (
                      <span>Keywords: {rule.conditionKeywords.join(', ')}</span>
                    )}
                  </div>
                </div>

                <div className="flex flex-wrap items-center gap-2 shrink-0">
                  <button
                    type="button"
                    disabled={emergencyPause || busyId === rule.id}
                    onClick={() => {
                      setBusyId(rule.id);
                      void onToggleRule(rule.id, !rule.enabled).finally(() => setBusyId(null));
                    }}
                    className="lux-btn-secondary h-8 px-3 rounded-md text-xs"
                  >
                    {rule.enabled ? 'Disable' : 'Enable'}
                  </button>

                  <button
                    type="button"
                    disabled={busyId === rule.id}
                    onClick={() => {
                      setBusyId(rule.id);
                      void onRunRule(rule.id)
                        .catch((err) =>
                          setErrorMsg(
                            err instanceof Error ? err.message : 'Unable to execute rule.',
                          ),
                        )
                        .finally(() => setBusyId(null));
                    }}
                    className="lux-btn-primary h-8 px-3 rounded-md text-xs font-semibold inline-flex items-center gap-1"
                  >
                    <Play className="h-3 w-3" />
                    <span>Run Now</span>
                  </button>

                  <button
                    type="button"
                    disabled={emergencyPause || busyId === rule.id}
                    onClick={() => openEditModal(rule)}
                    aria-label={`Edit ${rule.name}`}
                    className="lux-btn-secondary h-8 w-8 inline-flex items-center justify-center rounded-md"
                  >
                    <Edit3 className="h-3.5 w-3.5" />
                  </button>

                  <button
                    type="button"
                    disabled={emergencyPause || busyId === rule.id}
                    onClick={() => {
                      setBusyId(rule.id);
                      void onDeleteRule(rule.id).finally(() => setBusyId(null));
                    }}
                    aria-label={`Delete ${rule.name}`}
                    className="lux-btn-secondary h-8 w-8 inline-flex items-center justify-center rounded-md"
                    style={{ color: 'var(--lux-danger)' }}
                  >
                    <Trash2 className="h-3.5 w-3.5" />
                  </button>
                </div>
              </div>
            ))}
          </div>
        )}
      </LuxuryCard>

      {/* Immutable Execution & Retry History */}
      <LuxuryCard className="overflow-hidden">
        <div className="px-5 py-4 border-b lux-border flex items-center justify-between gap-3">
          <div className="flex items-center gap-2">
            <Activity className="h-4 w-4 lux-accent" />
            <h3 className="font-display text-sm font-semibold lux-text">
              Automation Execution &amp; Retry History ({executions.length})
            </h3>
          </div>
        </div>

        {executions.length === 0 ? (
          <div className="p-6 text-xs lux-muted">
            No automation executions recorded yet.
          </div>
        ) : (
          <div className="overflow-x-auto">
            <table className="w-full text-left border-collapse text-xs">
              <thead className="lux-table-head">
                <tr className="border-b lux-border lux-muted font-medium">
                  <th className="py-2.5 px-5">Rule</th>
                  <th className="py-2.5 px-4">Outcome</th>
                  <th className="py-2.5 px-4">Summary</th>
                  <th className="py-2.5 px-4 font-mono-tabular">Attempt</th>
                  <th className="py-2.5 px-5 text-right">Time</th>
                </tr>
              </thead>
              <tbody className="divide-y divide-[var(--lux-border)]">
                {executions.slice(0, 30).map((ex) => (
                  <tr key={ex.id} className="lux-table-row transition-colors">
                    <td className="py-3 px-5 font-medium lux-text">{ex.ruleName}</td>
                    <td
                      className="py-3 px-4 font-mono whitespace-nowrap"
                      style={{ color: statusColor(ex.status) }}
                    >
                      {ex.status.replace(/_/g, ' ')}
                    </td>
                    <td className="py-3 px-4 lux-muted">
                      {ex.summary}
                      {ex.errorMessage ? ` (${ex.errorMessage})` : ''}
                    </td>
                    <td className="py-3 px-4 font-mono-tabular lux-muted">#{ex.attemptNumber}</td>
                    <td className="py-3 px-5 text-right font-mono-tabular lux-muted whitespace-nowrap">
                      {ex.executedAt.slice(0, 19).replace('T', ' ')}
                    </td>
                  </tr>
                ))}
              </tbody>
            </table>
          </div>
        )}
      </LuxuryCard>

      {/* Rule Builder Modal */}
      {showModal && (
        <div
          role="dialog"
          aria-modal="true"
          aria-label={editingRule ? 'Edit Automation Rule' : 'Create Automation Rule'}
          className="fixed inset-0 z-50 flex items-center justify-center lux-backdrop p-4"
        >
          <div className="lux-modal rounded-xl lux-modal-enter w-full max-w-2xl p-6 space-y-4 max-h-[90vh] overflow-y-auto">
            <div className="flex items-center justify-between border-b lux-border pb-3">
              <h3 className="font-display text-base font-semibold lux-text">
                {editingRule ? 'Edit Automation Rule' : 'New Safe Automation Rule'}
              </h3>
              <button
                type="button"
                onClick={() => setShowModal(false)}
                className="lux-muted hover:text-[var(--lux-text)]"
              >
                <X className="h-4 w-4" />
              </button>
            </div>

            <form onSubmit={handleSubmit} className="space-y-4">
              <div className="grid grid-cols-1 sm:grid-cols-2 gap-3">
                <div className="space-y-1.5">
                  <label htmlFor="auto-name" className="block text-xs font-medium lux-text">
                    Rule Name
                  </label>
                  <input
                    id="auto-name"
                    required
                    maxLength={120}
                    value={name}
                    onChange={(e) => setName(e.target.value)}
                    placeholder="e.g. Missed Call Follow-Up"
                    className="w-full h-10 rounded-lg border lux-border lux-surface px-3 text-xs lux-text"
                  />
                </div>
                <div className="space-y-1.5">
                  <label htmlFor="auto-desc" className="block text-xs font-medium lux-text">
                    Description (Optional)
                  </label>
                  <input
                    id="auto-desc"
                    maxLength={400}
                    value={description}
                    onChange={(e) => setDescription(e.target.value)}
                    className="w-full h-10 rounded-lg border lux-border lux-surface px-3 text-xs lux-text"
                  />
                </div>
              </div>

              <div className="grid grid-cols-1 sm:grid-cols-2 gap-3">
                <div className="space-y-1.5">
                  <label htmlFor="auto-trigger" className="block text-xs font-medium lux-text">
                    Trigger Event
                  </label>
                  <select
                    id="auto-trigger"
                    value={triggerType}
                    onChange={(e) => setTriggerType(e.target.value as AutomationTriggerType)}
                    className="w-full h-10 rounded-lg border lux-border lux-surface px-3 text-xs lux-text"
                  >
                    {TRIGGER_OPTIONS.map((t) => (
                      <option key={t.id} value={t.id}>
                        {t.label}
                      </option>
                    ))}
                  </select>
                </div>

                <div className="space-y-1.5">
                  <label htmlFor="auto-action" className="block text-xs font-medium lux-text">
                    Safe Action
                  </label>
                  <select
                    id="auto-action"
                    value={actionType}
                    onChange={(e) => {
                      const next = e.target.value as AutomationActionType;
                      setActionType(next);
                      if (next === 'prepare_whatsapp_reply_draft') {
                        setRequiresUserApproval(true);
                      }
                    }}
                    className="w-full h-10 rounded-lg border lux-border lux-surface px-3 text-xs lux-text"
                  >
                    {ACTION_OPTIONS.map((a) => (
                      <option key={a.id} value={a.id}>
                        {a.label}
                      </option>
                    ))}
                  </select>
                </div>
              </div>

              {(triggerType === 'scheduled_routine' || triggerType === 'daily_digest') && (
                <div className="rounded-xl border lux-border lux-surface-elevated p-3 space-y-1.5">
                  <label htmlFor="auto-schedule" className="block text-xs font-medium lux-text">
                    Daily Run Time ({detectedTz})
                  </label>
                  <input
                    id="auto-schedule"
                    type="time"
                    required
                    value={scheduleCronOrTime}
                    onChange={(e) => setScheduleCronOrTime(e.target.value)}
                    className="w-full h-10 rounded-lg border lux-border lux-surface px-3 text-xs lux-text"
                  />
                  <p className="text-[11px] lux-muted">
                    Runs once per local calendar day at or after this time when the scheduler checks for due work.
                  </p>
                </div>
              )}

              <div className="grid grid-cols-1 sm:grid-cols-2 gap-3">
                <div className="space-y-1.5">
                  <label htmlFor="auto-sender" className="block text-xs font-medium lux-text">
                    Sender Match (Optional)
                  </label>
                  <input
                    id="auto-sender"
                    value={conditionSenderMatch}
                    onChange={(e) => setConditionSenderMatch(e.target.value)}
                    placeholder="e.g. Ali"
                    className="w-full h-10 rounded-lg border lux-border lux-surface px-3 text-xs lux-text"
                  />
                </div>

                <div className="space-y-1.5">
                  <label htmlFor="auto-keywords" className="block text-xs font-medium lux-text">
                    Keywords (Comma-Separated)
                  </label>
                  <input
                    id="auto-keywords"
                    dir="auto"
                    value={keywordsText}
                    onChange={(e) => setKeywordsText(e.target.value)}
                    placeholder="urgent, invoice, meeting, kal"
                    className="w-full h-10 rounded-lg border lux-border lux-surface px-3 text-xs lux-text"
                  />
                </div>
              </div>

              <div className="grid grid-cols-2 sm:grid-cols-4 gap-3">
                <div className="space-y-1.5">
                  <label htmlFor="auto-prio" className="block text-xs font-medium lux-text">
                    Min Priority
                  </label>
                  <select
                    id="auto-prio"
                    value={conditionMinPriority}
                    onChange={(e) =>
                      setConditionMinPriority(e.target.value as '' | CommunicationPriority)
                    }
                    className="w-full h-10 rounded-lg border lux-border lux-surface px-2.5 text-xs lux-text"
                  >
                    <option value="">Any</option>
                    <option value="critical">Critical</option>
                    <option value="high">High</option>
                    <option value="normal">Normal</option>
                  </select>
                </div>

                <div className="space-y-1.5">
                  <label htmlFor="auto-ctype" className="block text-xs font-medium lux-text">
                    Contact Type
                  </label>
                  <select
                    id="auto-ctype"
                    value={conditionContactType}
                    onChange={(e) => setConditionContactType(e.target.value as '' | ContactType)}
                    className="w-full h-10 rounded-lg border lux-border lux-surface px-2.5 text-xs lux-text"
                  >
                    <option value="">Any</option>
                    <option value="work">Work</option>
                    <option value="client">Client</option>
                    <option value="family">Family</option>
                    <option value="personal">Personal</option>
                  </select>
                </div>

                <div className="space-y-1.5">
                  <label htmlFor="auto-qs" className="block text-xs font-medium lux-text">
                    Quiet Start
                  </label>
                  <input
                    id="auto-qs"
                    type="time"
                    value={quietHoursStart}
                    onChange={(e) => setQuietHoursStart(e.target.value)}
                    className="w-full h-10 rounded-lg border lux-border lux-surface px-2.5 text-xs lux-text"
                  />
                </div>

                <div className="space-y-1.5">
                  <label htmlFor="auto-qe" className="block text-xs font-medium lux-text">
                    Quiet End
                  </label>
                  <input
                    id="auto-qe"
                    type="time"
                    value={quietHoursEnd}
                    onChange={(e) => setQuietHoursEnd(e.target.value)}
                    className="w-full h-10 rounded-lg border lux-border lux-surface px-2.5 text-xs lux-text"
                  />
                </div>
              </div>

              <div className="grid grid-cols-3 gap-3">
                <div className="space-y-1.5">
                  <label htmlFor="auto-delay" className="block text-xs font-medium lux-text">
                    Delay (Min)
                  </label>
                  <input
                    id="auto-delay"
                    type="number"
                    min={0}
                    max={1440}
                    value={actionDelayMinutes}
                    onChange={(e) => setActionDelayMinutes(e.target.value)}
                    className="w-full h-10 rounded-lg border lux-border lux-surface px-3 text-xs lux-text"
                  />
                </div>

                <div className="space-y-1.5">
                  <label htmlFor="auto-dedup" className="block text-xs font-medium lux-text">
                    Dedup Window (Min)
                  </label>
                  <input
                    id="auto-dedup"
                    type="number"
                    min={0}
                    max={1440}
                    value={dedupWindowMinutes}
                    onChange={(e) => setDedupWindowMinutes(e.target.value)}
                    className="w-full h-10 rounded-lg border lux-border lux-surface px-3 text-xs lux-text"
                  />
                </div>

                <div className="space-y-1.5">
                  <label htmlFor="auto-retries" className="block text-xs font-medium lux-text">
                    Max Retries
                  </label>
                  <input
                    id="auto-retries"
                    type="number"
                    min={0}
                    max={5}
                    value={maxRetries}
                    onChange={(e) => setMaxRetries(e.target.value)}
                    className="w-full h-10 rounded-lg border lux-border lux-surface px-3 text-xs lux-text"
                  />
                </div>
              </div>

              <div className="space-y-1.5">
                <label htmlFor="auto-template" className="block text-xs font-medium lux-text">
                  Action Template (Supports {'{{sender}}'}, {'{{summary}}'})
                </label>
                <textarea
                  id="auto-template"
                  dir="auto"
                  rows={2}
                  maxLength={600}
                  value={actionTemplate}
                  onChange={(e) => setActionTemplate(e.target.value)}
                  className="w-full rounded-lg border lux-border lux-surface px-3 py-2 text-xs lux-text resize-none"
                />
              </div>

              <label className="flex items-center gap-2.5 text-xs lux-text cursor-pointer">
                <input
                  type="checkbox"
                  checked={
                    actionType === 'prepare_whatsapp_reply_draft' ? true : requiresUserApproval
                  }
                  disabled={actionType === 'prepare_whatsapp_reply_draft'}
                  onChange={(e) => setRequiresUserApproval(e.target.checked)}
                  className="h-4 w-4 rounded"
                  style={{ accentColor: 'var(--lux-primary)' }}
                />
                <span>
                  Require explicit approval before WhatsApp replies or sensitive actions (Mandatory for drafts)
                </span>
              </label>

              {errorMsg && (
                <p className="text-xs" style={{ color: 'var(--lux-danger)' }}>
                  {errorMsg}
                </p>
              )}

              <div className="flex items-center justify-end gap-2 pt-2 border-t lux-border">
                <LuxuryButton
                  type="button"
                  variant="secondary"
                  onClick={() => setShowModal(false)}
                  className="h-9 px-4 text-xs"
                >
                  Cancel
                </LuxuryButton>
                <LuxuryButton
                  type="submit"
                  variant="primary"
                  disabled={busyId === 'save' || emergencyPause}
                  className="h-9 px-5 text-xs"
                >
                  {busyId === 'save'
                    ? 'Saving...'
                    : editingRule
                      ? 'Save Rule'
                      : 'Create Rule'}
                </LuxuryButton>
              </div>
            </form>
          </div>
        </div>
      )}
    </LuxuryPanel>
  );
}

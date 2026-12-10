import { useMemo, useState } from 'react';
import {
  AlertTriangle,
  Bell,
  BellOff,
  CheckCircle2,
  Clock,
  Plus,
  RefreshCw,
  Repeat,
  Sparkles,
  Trash2,
  X,
} from 'lucide-react';
import { safeTrim } from '../utils/safeString';
import type {
  ContactRecord,
  ReminderRecurrence,
  ReminderRecord,
} from '../types/system';
import {
  LuxuryButton,
  LuxuryCard,
  LuxuryPanel,
} from './LuxuryUI';

interface RemindersViewProps {
  emergencyPause: boolean;
  reducedMotion: boolean;
  reminders: ReminderRecord[];
  contacts: ContactRecord[];
  notificationPermission: NotificationPermission | 'unsupported';
  onRequestBrowserPermission: () => Promise<NotificationPermission | 'unsupported'>;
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

function detectClientTimezone(): string {
  try {
    return Intl.DateTimeFormat().resolvedOptions().timeZone || 'UTC';
  } catch {
    return 'UTC';
  }
}

function deliveryStatusLabel(status: ReminderRecord['deliveryStatus']): {
  label: string;
  color: string;
} {
  switch (status) {
    case 'delivered':
      return { label: 'Delivered', color: 'var(--lux-success)' };
    case 'missed_catchup':
      return { label: 'Missed · Catch-Up Active', color: 'var(--lux-warning)' };
    case 'snoozed':
      return { label: 'Snoozed', color: 'var(--lux-primary)' };
    case 'completed':
      return { label: 'Completed', color: 'var(--lux-success)' };
    case 'cancelled':
      return { label: 'Dismissed', color: 'var(--lux-muted)' };
    case 'permission_blocked':
      return { label: 'Notification Permission Blocked', color: 'var(--lux-danger)' };
    case 'pending':
    default:
      return { label: 'Scheduled', color: 'var(--lux-muted)' };
  }
}

export function RemindersView({
  emergencyPause,
  reducedMotion,
  reminders,
  contacts,
  notificationPermission,
  onRequestBrowserPermission,
  onCreateReminder,
  onSnoozeReminder,
  onRescheduleReminder,
  onCompleteReminder,
  onCancelReminder,
  onDeleteReminder,
  onReconcileReminders,
}: RemindersViewProps) {
  const todayIso = getLocalTodayIso();
  const detectedTz = detectClientTimezone();

  const [filter, setFilter] = useState<'active' | 'missed' | 'completed' | 'all'>('active');
  const [showModal, setShowModal] = useState(false);
  const [title, setTitle] = useState('');
  const [message, setMessage] = useState('');
  const [scheduledDate, setScheduledDate] = useState(todayIso);
  const [scheduledTime, setScheduledTime] = useState('10:00');
  const [recurrence, setRecurrence] = useState<ReminderRecurrence>('none');
  const [repeatIntervalDays, setRepeatIntervalDays] = useState('2');
  const [scheduleText, setScheduleText] = useState('');
  const [contactId, setContactId] = useState('');
  const [rescheduleTargetId, setRescheduleTargetId] = useState<string | null>(null);
  const [rescheduleDate, setRescheduleDate] = useState(todayIso);
  const [rescheduleTime, setRescheduleTime] = useState('10:00');
  const [busyId, setBusyId] = useState<string | null>(null);
  const [errorMsg, setErrorMsg] = useState<string | null>(null);

  const dueOrMissedList = useMemo(
    () =>
      reminders.filter(
        (r) =>
          r.status === 'triggered' ||
          r.deliveryStatus === 'missed_catchup' ||
          r.deliveryStatus === 'permission_blocked',
      ),
    [reminders],
  );

  const filteredReminders = useMemo(() => {
    return reminders.filter((r) => {
      if (filter === 'active') {
        return r.status === 'upcoming' || r.status === 'snoozed' || r.status === 'triggered';
      }
      if (filter === 'missed') {
        return r.deliveryStatus === 'missed_catchup' || r.status === 'triggered';
      }
      if (filter === 'completed') {
        return r.status === 'completed' || r.status === 'cancelled';
      }
      return true;
    });
  }, [reminders, filter]);

  const handleSubmit = async (e: React.FormEvent) => {
    e.preventDefault();
    const cleanTitle = safeTrim(title, 160);
    if (!cleanTitle) {
      setErrorMsg('Reminder title is required.');
      return;
    }
    setBusyId('create');
    setErrorMsg(null);
    try {
      const matchedContact = contacts.find((c) => c.id === contactId);
      const customDays =
        recurrence === 'custom_days'
          ? Math.max(1, Math.min(365, Number(repeatIntervalDays) || 2))
          : null;
      await onCreateReminder({
        title: cleanTitle,
        message: safeTrim(message, 600),
        scheduledDate: safeTrim(scheduleText) ? undefined : scheduledDate,
        scheduledTime: safeTrim(scheduleText) ? undefined : scheduledTime,
        timezone: detectedTz,
        recurrence,
        repeatIntervalDays: customDays,
        scheduleText: safeTrim(scheduleText, 300) || undefined,
        contactId: matchedContact?.id ?? null,
        contactName: matchedContact?.displayName ?? null,
      });
      setTitle('');
      setMessage('');
      setScheduleText('');
      setShowModal(false);
    } catch (err) {
      setErrorMsg(err instanceof Error ? err.message : 'Unable to schedule reminder.');
    } finally {
      setBusyId(null);
    }
  };

  return (
    <LuxuryPanel reducedMotion={reducedMotion} className="space-y-6">
      <LuxuryCard className="p-5 sm:p-6 space-y-5">
        <div className="flex flex-col lg:flex-row lg:items-center justify-between gap-4 border-b lux-border pb-4">
          <div className="flex items-start gap-3">
            <Bell className="h-5 w-5 lux-accent shrink-0 mt-0.5" />
            <div>
              <h2 className="font-display text-lg font-semibold lux-text">
                Smart Reminders &amp; Catch-Up Scheduler
              </h2>
              <p className="text-sm lux-muted mt-0.5">
                Timezone-aware reminders ({detectedTz}), recurring schedules, snooze presets, and offline catch-up recovery.
              </p>
            </div>
          </div>

          <div className="flex flex-wrap items-center gap-2 shrink-0">
            <LuxuryButton
              type="button"
              variant="secondary"
              disabled={busyId === 'reconcile' || emergencyPause}
              onClick={() => {
                setBusyId('reconcile');
                void onReconcileReminders().finally(() => setBusyId(null));
              }}
              className="h-9 px-3.5 text-xs"
            >
              <RefreshCw className="h-3.5 w-3.5" />
              <span>{busyId === 'reconcile' ? 'Checking...' : 'Check Due Now'}</span>
            </LuxuryButton>

            <LuxuryButton
              type="button"
              variant="primary"
              disabled={emergencyPause}
              onClick={() => {
                setErrorMsg(null);
                setShowModal(true);
              }}
              className="h-9 px-4 text-xs"
            >
              <Plus className="h-3.5 w-3.5" />
              <span>Schedule Reminder</span>
            </LuxuryButton>
          </div>
        </div>

        {/* Honest Notification Permission Status Banner */}
        <div className="rounded-xl border lux-border lux-surface-elevated p-4 flex flex-col sm:flex-row sm:items-center justify-between gap-3 text-xs">
          <div className="flex items-start gap-2.5">
            {notificationPermission === 'granted' ? (
              <CheckCircle2 className="h-4 w-4 shrink-0 mt-0.5" style={{ color: 'var(--lux-success)' }} />
            ) : (
              <BellOff className="h-4 w-4 shrink-0 mt-0.5" style={{ color: 'var(--lux-warning)' }} />
            )}
            <div className="space-y-0.5">
              <p className="font-semibold lux-text">
                Browser Alert Permission:{' '}
                {notificationPermission === 'granted'
                  ? 'Granted (Desktop + Soft Chime Active)'
                  : notificationPermission === 'denied'
                    ? 'Denied by Browser'
                    : notificationPermission === 'unsupported'
                      ? 'Unsupported in Browser'
                      : 'Not Requested Yet'}
              </p>
              <p className="lux-muted">
                {notificationPermission === 'granted'
                  ? 'Due reminders will chime gently when this console is open and display native notifications.'
                  : 'In-app catch-up banners and backend scheduling continue working; grant browser notifications for OS alerts while active.'}
              </p>
            </div>
          </div>

          {notificationPermission === 'default' && (
            <LuxuryButton
              type="button"
              variant="secondary"
              onClick={() => void onRequestBrowserPermission()}
              className="h-8 px-3 text-xs shrink-0"
            >
              Enable Browser Notifications
            </LuxuryButton>
          )}
        </div>
      </LuxuryCard>

      {/* Missed / Due Catch-Up Alert Banner */}
      {dueOrMissedList.length > 0 && (
        <LuxuryCard
          elevated
          role="alert"
          className="p-5 space-y-3"
          style={{ borderColor: 'var(--lux-warning)' }}
        >
          <div className="flex items-center gap-2 text-sm font-semibold lux-text">
            <AlertTriangle className="h-4 w-4 shrink-0" style={{ color: 'var(--lux-warning)' }} />
            <span>{dueOrMissedList.length} Due / Missed Catch-Up Reminder(s)</span>
          </div>
          <div className="divide-y divide-[var(--lux-border)]">
            {dueOrMissedList.map((rem) => (
              <div
                key={rem.id}
                className="py-2.5 first:pt-0 last:pb-0 flex flex-col sm:flex-row sm:items-center justify-between gap-3 text-xs"
              >
                <div className="space-y-0.5">
                  <p dir="auto" className="font-semibold lux-text">
                    {rem.title} · {rem.scheduledDate} {rem.scheduledTime}
                  </p>
                  {rem.message && <p dir="auto" className="lux-muted">{rem.message}</p>}
                </div>
                <div className="flex flex-wrap items-center gap-1.5 shrink-0">
                  {[10, 30, 60].map((mins) => (
                    <button
                      key={mins}
                      type="button"
                      disabled={emergencyPause || busyId === rem.id}
                      onClick={() => {
                        setBusyId(rem.id);
                        void onSnoozeReminder(rem.id, mins).finally(() => setBusyId(null));
                      }}
                      className="lux-btn-secondary h-7 px-2.5 rounded-md text-xs"
                    >
                      Snooze {mins >= 60 ? '1h' : `${mins}m`}
                    </button>
                  ))}
                  <button
                    type="button"
                    disabled={emergencyPause || busyId === rem.id}
                    onClick={() => {
                      setBusyId(rem.id);
                      void onCompleteReminder(rem.id).finally(() => setBusyId(null));
                    }}
                    className="lux-btn-primary h-7 px-3 rounded-md text-xs font-semibold"
                  >
                    Mark Done
                  </button>
                </div>
              </div>
            ))}
          </div>
        </LuxuryCard>
      )}

      {errorMsg && !showModal && (
        <div
          role="alert"
          className="rounded-xl border lux-border lux-surface-elevated p-3 text-xs"
          style={{ borderColor: 'var(--lux-danger)', color: 'var(--lux-danger)' }}
        >
          {errorMsg}
        </div>
      )}

      {/* Reminder Queue */}
      <LuxuryCard className="p-5 sm:p-6 space-y-4">
        <div className="flex flex-wrap items-center justify-between gap-3">
          <div className="flex flex-wrap items-center gap-1.5">
            {(
              [
                { id: 'active', label: 'Upcoming & Snoozed' },
                { id: 'missed', label: `Due / Catch-Up (${dueOrMissedList.length})` },
                { id: 'completed', label: 'Completed / Dismissed' },
                { id: 'all', label: 'All' },
              ] as const
            ).map((tab) => (
              <button
                key={tab.id}
                type="button"
                onClick={() => setFilter(tab.id)}
                className={`px-3 py-1.5 rounded-lg text-xs font-medium whitespace-nowrap ${
                  filter === tab.id ? 'lux-btn-primary font-semibold' : 'lux-btn-secondary'
                }`}
              >
                {tab.label}
              </button>
            ))}
          </div>
          <span className="text-xs font-mono-tabular lux-muted">
            {filteredReminders.length} reminder(s)
          </span>
        </div>

        {filteredReminders.length === 0 ? (
          <div className="rounded-xl border border-dashed lux-border p-8 text-center space-y-3">
            <p className="text-sm font-medium lux-text">No reminders in this view</p>
            <p className="text-xs lux-muted max-w-md mx-auto">
              Schedule reminders using English, Urdu, or Roman Urdu phrases or convert extracted WhatsApp commitment cards.
            </p>
          </div>
        ) : (
          <div className="divide-y divide-[var(--lux-border)]">
            {filteredReminders.map((rem) => {
              const ds = deliveryStatusLabel(rem.deliveryStatus);
              const isFinal = rem.status === 'completed' || rem.status === 'cancelled';
              const isRescheduling = rescheduleTargetId === rem.id;
              return (
                <div key={rem.id} className="py-3.5 first:pt-1 last:pb-1 space-y-2.5">
                  <div className="flex flex-col sm:flex-row sm:items-center justify-between gap-3">
                    <div className="space-y-1 min-w-0">
                      <div className="flex flex-wrap items-center gap-2">
                        <span
                          dir="auto"
                          className={`text-sm font-medium ${isFinal ? 'line-through lux-muted' : 'lux-text'}`}
                        >
                          {rem.title}
                        </span>
                        <span className="text-xs font-mono" style={{ color: ds.color }}>
                          · {ds.label}
                        </span>
                      </div>
                      {rem.message && (
                        <p dir="auto" className="text-xs lux-muted">
                          {rem.message}
                        </p>
                      )}
                      <div className="flex flex-wrap items-center gap-x-3 gap-y-1 text-xs font-mono-tabular lux-muted">
                        <span className="inline-flex items-center gap-1">
                          <Clock className="h-3 w-3" />
                          <span>
                            {rem.scheduledDate} {rem.scheduledTime} ({rem.timezone})
                          </span>
                        </span>
                        {rem.recurrence !== 'none' && (
                          <span className="inline-flex items-center gap-1 lux-accent">
                            <Repeat className="h-3 w-3" />
                            <span>
                              {rem.recurrence === 'custom_days'
                                ? `Every ${rem.repeatIntervalDays ?? 2}d`
                                : rem.recurrence}
                            </span>
                          </span>
                        )}
                        {rem.contactName && <span>Contact: {rem.contactName}</span>}
                      </div>
                    </div>

                    <div className="flex flex-wrap items-center gap-1.5 shrink-0">
                      {!isFinal && (
                        <>
                          <button
                            type="button"
                            disabled={emergencyPause || busyId === rem.id}
                            onClick={() => void onSnoozeReminder(rem.id, 15)}
                            className="lux-btn-secondary h-8 px-2.5 rounded-md text-xs"
                          >
                            Snooze 15m
                          </button>
                          <button
                            type="button"
                            disabled={emergencyPause || busyId === rem.id}
                            onClick={() => {
                              setRescheduleTargetId(isRescheduling ? null : rem.id);
                              setRescheduleDate(rem.scheduledDate);
                              setRescheduleTime(rem.scheduledTime);
                            }}
                            className="lux-btn-secondary h-8 px-2.5 rounded-md text-xs"
                          >
                            Reschedule
                          </button>
                          <button
                            type="button"
                            disabled={emergencyPause || busyId === rem.id}
                            onClick={() => void onCompleteReminder(rem.id)}
                            className="lux-btn-primary h-8 px-3 rounded-md text-xs font-semibold"
                          >
                            Done
                          </button>
                          <button
                            type="button"
                            disabled={emergencyPause || busyId === rem.id}
                            onClick={() => void onCancelReminder(rem.id)}
                            className="lux-btn-secondary h-8 px-2.5 rounded-md text-xs"
                          >
                            Dismiss
                          </button>
                        </>
                      )}

                      <button
                        type="button"
                        disabled={emergencyPause || busyId === rem.id}
                        onClick={() => void onDeleteReminder(rem.id)}
                        aria-label={`Delete reminder ${rem.title}`}
                        className="lux-btn-secondary h-8 w-8 inline-flex items-center justify-center rounded-md"
                        style={{ color: 'var(--lux-danger)' }}
                      >
                        <Trash2 className="h-3.5 w-3.5" />
                      </button>
                    </div>
                  </div>

                  {isRescheduling && (
                    <div className="rounded-lg border lux-border lux-surface-elevated p-3 flex flex-wrap items-center gap-2 text-xs">
                      <input
                        type="date"
                        value={rescheduleDate}
                        onChange={(e) => setRescheduleDate(e.target.value)}
                        className="h-8 rounded-md border lux-border lux-surface px-2 lux-text"
                      />
                      <input
                        type="time"
                        value={rescheduleTime}
                        onChange={(e) => setRescheduleTime(e.target.value)}
                        className="h-8 rounded-md border lux-border lux-surface px-2 lux-text"
                      />
                      <LuxuryButton
                        type="button"
                        variant="primary"
                        disabled={emergencyPause}
                        onClick={() =>
                          void onRescheduleReminder(
                            rem.id,
                            rescheduleDate,
                            rescheduleTime,
                            rem.timezone || detectedTz,
                          ).then(() => setRescheduleTargetId(null))
                        }
                        className="h-8 px-3 text-xs"
                      >
                        Save Time
                      </LuxuryButton>
                      <button
                        type="button"
                        onClick={() => setRescheduleTargetId(null)}
                        className="lux-btn-secondary h-8 px-2.5 rounded-md text-xs"
                      >
                        Cancel
                      </button>
                    </div>
                  )}
                </div>
              );
            })}
          </div>
        )}
      </LuxuryCard>

      {/* Schedule Reminder Modal */}
      {showModal && (
        <div
          role="dialog"
          aria-modal="true"
          aria-label="Schedule Smart Reminder"
          className="fixed inset-0 z-50 flex items-center justify-center lux-backdrop p-4"
        >
          <div className="lux-modal rounded-xl lux-modal-enter w-full max-w-lg p-6 space-y-4">
            <div className="flex items-center justify-between border-b lux-border pb-3">
              <h3 className="font-display text-base font-semibold lux-text">
                Schedule Smart Reminder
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
              <div className="space-y-1.5">
                <label htmlFor="rem-title" className="block text-xs font-medium lux-text">
                  Reminder Title
                </label>
                <input
                  id="rem-title"
                  dir="auto"
                  required
                  maxLength={160}
                  value={title}
                  onChange={(e) => setTitle(e.target.value)}
                  placeholder="e.g. Call Ahmed back / احمد کو کال کریں"
                  className="w-full h-10 rounded-lg border lux-border lux-surface px-3 text-sm lux-text"
                />
              </div>

              <div className="space-y-1.5">
                <label
                  htmlFor="rem-nl"
                  className="flex items-center gap-1.5 text-xs font-medium lux-text"
                >
                  <Sparkles className="h-3.5 w-3.5 lux-accent" />
                  <span>Natural Language Timing (English / اردو / Roman Urdu)</span>
                </label>
                <input
                  id="rem-nl"
                  dir="auto"
                  maxLength={240}
                  value={scheduleText}
                  onChange={(e) => setScheduleText(e.target.value)}
                  placeholder='e.g. "kal subah 10 baje", "in 30 minutes", "har roz 8pm"'
                  className="w-full h-10 rounded-lg border lux-border lux-surface px-3 text-xs lux-text"
                />
              </div>

              <div className="grid grid-cols-2 gap-3">
                <div className="space-y-1.5">
                  <label htmlFor="rem-date" className="block text-xs font-medium lux-text">
                    Date
                  </label>
                  <input
                    id="rem-date"
                    type="date"
                    value={scheduledDate}
                    disabled={Boolean(safeTrim(scheduleText))}
                    onChange={(e) => setScheduledDate(e.target.value)}
                    className="w-full h-10 rounded-lg border lux-border lux-surface px-3 text-xs lux-text disabled:opacity-50"
                  />
                </div>
                <div className="space-y-1.5">
                  <label htmlFor="rem-time" className="block text-xs font-medium lux-text">
                    Time ({detectedTz})
                  </label>
                  <input
                    id="rem-time"
                    type="time"
                    value={scheduledTime}
                    disabled={Boolean(safeTrim(scheduleText))}
                    onChange={(e) => setScheduledTime(e.target.value)}
                    className="w-full h-10 rounded-lg border lux-border lux-surface px-3 text-xs lux-text disabled:opacity-50"
                  />
                </div>
              </div>

              <div className="grid grid-cols-2 gap-3">
                <div className="space-y-1.5">
                  <label htmlFor="rem-repeat" className="block text-xs font-medium lux-text">
                    Recurrence
                  </label>
                  <select
                    id="rem-repeat"
                    value={recurrence}
                    onChange={(e) => setRecurrence(e.target.value as ReminderRecurrence)}
                    className="w-full h-10 rounded-lg border lux-border lux-surface px-3 text-xs lux-text"
                  >
                    <option value="none">One-Time</option>
                    <option value="daily">Daily</option>
                    <option value="weekdays">Weekdays</option>
                    <option value="weekly">Weekly</option>
                    <option value="monthly">Monthly</option>
                    <option value="custom_days">Every N Days</option>
                  </select>
                </div>

                <div className="space-y-1.5">
                  <label htmlFor="rem-contact" className="block text-xs font-medium lux-text">
                    Contact (Optional)
                  </label>
                  <select
                    id="rem-contact"
                    value={contactId}
                    onChange={(e) => setContactId(e.target.value)}
                    className="w-full h-10 rounded-lg border lux-border lux-surface px-3 text-xs lux-text"
                  >
                    <option value="">None</option>
                    {contacts.map((c) => (
                      <option key={c.id} value={c.id}>
                        {c.displayName}
                      </option>
                    ))}
                  </select>
                </div>
              </div>

              {recurrence === 'custom_days' && (
                <div className="space-y-1.5">
                  <label htmlFor="rem-days" className="block text-xs font-medium lux-text">
                    Repeat Every (Days)
                  </label>
                  <input
                    id="rem-days"
                    type="number"
                    min={1}
                    max={365}
                    value={repeatIntervalDays}
                    onChange={(e) => setRepeatIntervalDays(e.target.value)}
                    className="w-full h-10 rounded-lg border lux-border lux-surface px-3 text-xs lux-text"
                  />
                </div>
              )}

              <div className="space-y-1.5">
                <label htmlFor="rem-msg" className="block text-xs font-medium lux-text">
                  Details / Note
                </label>
                <textarea
                  id="rem-msg"
                  dir="auto"
                  rows={2}
                  maxLength={600}
                  value={message}
                  onChange={(e) => setMessage(e.target.value)}
                  className="w-full rounded-lg border lux-border lux-surface px-3 py-2 text-xs lux-text resize-none"
                />
              </div>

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
                  disabled={busyId === 'create' || emergencyPause}
                  className="h-9 px-5 text-xs"
                >
                  {busyId === 'create' ? 'Scheduling...' : 'Save Reminder'}
                </LuxuryButton>
              </div>
            </form>
          </div>
        </div>
      )}
    </LuxuryPanel>
  );
}

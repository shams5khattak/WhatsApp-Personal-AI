import { useMemo, useState } from 'react';
import {
  AlertTriangle,
  CalendarDays,
  Check,
  ChevronLeft,
  ChevronRight,
  Clock,
  Edit3,
  ListChecks,
  Plus,
  Repeat,
  Search,
  Sparkles,
  Trash2,
  X,
} from 'lucide-react';
import { safeTrim } from '../utils/safeString';
import type {
  ContactRecord,
  ReminderRecord,
  TaskCategory,
  TaskPriority,
  TaskRecord,
  TaskRecurrence,
  TaskStatisticsSummary,
  TaskStatus,
} from '../types/system';
import {
  LuxuryButton,
  LuxuryCard,
  LuxuryCounter,
  LuxuryPanel,
  LuxuryPriorityText,
  LuxuryProgressRing,
} from './LuxuryUI';

interface TasksPlannerViewProps {
  emergencyPause: boolean;
  reducedMotion: boolean;
  tasks: TaskRecord[];
  reminders: ReminderRecord[];
  stats: TaskStatisticsSummary;
  contacts: ContactRecord[];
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
}

const PRIORITY_OPTIONS: ReadonlyArray<{ id: TaskPriority; label: string }> = [
  { id: 'critical', label: 'Critical' },
  { id: 'high', label: 'High' },
  { id: 'normal', label: 'Normal' },
  { id: 'low', label: 'Low' },
];

const CATEGORY_OPTIONS: ReadonlyArray<{ id: TaskCategory; label: string }> = [
  { id: 'work', label: 'Work' },
  { id: 'personal', label: 'Personal' },
  { id: 'whatsapp_followup', label: 'WhatsApp Follow-Up' },
  { id: 'finance', label: 'Finance' },
  { id: 'health', label: 'Health' },
  { id: 'study', label: 'Study' },
  { id: 'general', label: 'General' },
];

const RECURRENCE_OPTIONS: ReadonlyArray<{ id: TaskRecurrence; label: string }> = [
  { id: 'none', label: 'One-Time' },
  { id: 'daily', label: 'Daily' },
  { id: 'weekdays', label: 'Weekdays (Mon–Fri)' },
  { id: 'weekly', label: 'Weekly' },
  { id: 'monthly', label: 'Monthly' },
  { id: 'custom_days', label: 'Every N Days' },
];

function formatCategoryLabel(cat: TaskCategory): string {
  return CATEGORY_OPTIONS.find((c) => c.id === cat)?.label ?? cat;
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

function checkTaskOverdue(task: TaskRecord): boolean {
  if (task.status === 'completed' || task.status === 'cancelled') return false;
  if (!task.dueDate) return false;
  const today = getLocalTodayIso();
  if (task.dueDate < today) return true;
  if (task.dueDate > today) return false;
  if (!task.dueTime) return false;
  const nowHm = new Date().toTimeString().slice(0, 5);
  return task.dueTime < nowHm;
}

function buildCalendarDays(year: number, monthIndex: number): Array<{ dateIso: string | null; dayNum: number | null }> {
  const firstDay = new Date(Date.UTC(year, monthIndex, 1));
  const startWeekday = firstDay.getUTCDay();
  const daysInMonth = new Date(Date.UTC(year, monthIndex + 1, 0)).getUTCDate();
  const cells: Array<{ dateIso: string | null; dayNum: number | null }> = [];
  for (let i = 0; i < startWeekday; i += 1) {
    cells.push({ dateIso: null, dayNum: null });
  }
  for (let d = 1; d <= daysInMonth; d += 1) {
    const mStr = String(monthIndex + 1).padStart(2, '0');
    const dStr = String(d).padStart(2, '0');
    cells.push({ dateIso: `${year}-${mStr}-${dStr}`, dayNum: d });
  }
  return cells;
}

export function TasksPlannerView({
  emergencyPause,
  reducedMotion,
  tasks,
  reminders,
  stats,
  contacts,
  onCreateTask,
  onUpdateTask,
  onCompleteTask,
  onDeleteTask,
}: TasksPlannerViewProps) {
  const todayIso = getLocalTodayIso();
  const detectedTz = detectClientTimezone();

  const [viewMode, setViewMode] = useState<'list' | 'calendar'>('list');
  const [statusFilter, setStatusFilter] = useState<'all' | 'active' | 'overdue' | 'completed'>('all');
  const [priorityFilter, setPriorityFilter] = useState<'all' | TaskPriority>('all');
  const [categoryFilter, setCategoryFilter] = useState<'all' | TaskCategory>('all');
  const [searchQuery, setSearchQuery] = useState('');
  const [sortBy, setSortBy] = useState<'due' | 'priority' | 'recent'>('due');

  const [calendarYear, setCalendarYear] = useState(() => Number(todayIso.slice(0, 4)) || 2026);
  const [calendarMonth, setCalendarMonth] = useState(() => (Number(todayIso.slice(5, 7)) || 1) - 1);
  const [selectedDateIso, setSelectedDateIso] = useState<string>(todayIso);

  const [showModal, setShowModal] = useState(false);
  const [editingTask, setEditingTask] = useState<TaskRecord | null>(null);
  const [title, setTitle] = useState('');
  const [description, setDescription] = useState('');
  const [priority, setPriority] = useState<TaskPriority>('normal');
  const [category, setCategory] = useState<TaskCategory>('personal');
  const [dueDate, setDueDate] = useState(todayIso);
  const [dueTime, setDueTime] = useState('10:00');
  const [recurrence, setRecurrence] = useState<TaskRecurrence>('none');
  const [repeatIntervalDays, setRepeatIntervalDays] = useState('3');
  const [scheduleText, setScheduleText] = useState('');
  const [contactId, setContactId] = useState('');
  const [busyAction, setBusyAction] = useState<string | null>(null);
  const [errorMsg, setErrorMsg] = useState<string | null>(null);
  const [confirmDeleteId, setConfirmDeleteId] = useState<string | null>(null);

  const openCreateModal = (presetDate?: string) => {
    setEditingTask(null);
    setTitle('');
    setDescription('');
    setPriority('normal');
    setCategory('personal');
    setDueDate(presetDate ?? todayIso);
    setDueTime('10:00');
    setRecurrence('none');
    setRepeatIntervalDays('3');
    setScheduleText('');
    setContactId('');
    setErrorMsg(null);
    setShowModal(true);
  };

  const openEditModal = (task: TaskRecord) => {
    setEditingTask(task);
    setTitle(task.title);
    setDescription(task.description || '');
    setPriority(task.priority);
    setCategory(task.category);
    setDueDate(task.dueDate ?? '');
    setDueTime(task.dueTime ?? '');
    setRecurrence(task.recurrence);
    setRepeatIntervalDays(String(task.repeatIntervalDays ?? 3));
    setScheduleText('');
    setContactId(task.contactId ?? '');
    setErrorMsg(null);
    setShowModal(true);
  };

  const handleSubmitModal = async (e: React.FormEvent) => {
    e.preventDefault();
    const cleanTitle = safeTrim(title, 160);
    if (!cleanTitle) {
      setErrorMsg('Task title is required.');
      return;
    }
    setBusyAction('save');
    setErrorMsg(null);
    try {
      const matchedContact = contacts.find((c) => c.id === contactId);
      const cleanDate = safeTrim(dueDate, 20) || null;
      const cleanTime = safeTrim(dueTime, 20) || null;
      const customDays =
        recurrence === 'custom_days'
          ? Math.max(1, Math.min(365, Number(repeatIntervalDays) || 3))
          : null;

      if (editingTask) {
        await onUpdateTask(editingTask.id, {
          title: cleanTitle,
          description: safeTrim(description, 1000),
          priority,
          category,
          dueDate: cleanDate,
          dueTime: cleanTime,
          timezone: editingTask.timezone || detectedTz,
          recurrence,
          repeatIntervalDays: customDays,
          contactId: matchedContact?.id ?? null,
          contactName: matchedContact?.displayName ?? null,
        });
      } else {
        await onCreateTask({
          title: cleanTitle,
          description: safeTrim(description, 1000),
          priority,
          category,
          dueDate: safeTrim(scheduleText) ? null : cleanDate,
          dueTime: safeTrim(scheduleText) ? null : cleanTime,
          timezone: detectedTz,
          recurrence,
          repeatIntervalDays: customDays,
          scheduleText: safeTrim(scheduleText, 300) || undefined,
          contactId: matchedContact?.id ?? null,
          contactName: matchedContact?.displayName ?? null,
        });
      }
      setShowModal(false);
    } catch (err) {
      setErrorMsg(err instanceof Error ? err.message : 'Unable to save task.');
    } finally {
      setBusyAction(null);
    }
  };

  const filteredTasks = useMemo(() => {
    const q = safeTrim(searchQuery).toLowerCase();
    const priorityWeight: Record<TaskPriority, number> = {
      critical: 0,
      high: 1,
      normal: 2,
      low: 3,
    };

    const list = tasks.filter((t) => {
      const overdue = checkTaskOverdue(t);
      if (statusFilter === 'active' && (t.status === 'completed' || t.status === 'cancelled')) {
        return false;
      }
      if (statusFilter === 'overdue' && !overdue) return false;
      if (statusFilter === 'completed' && t.status !== 'completed') return false;
      if (priorityFilter !== 'all' && t.priority !== priorityFilter) return false;
      if (categoryFilter !== 'all' && t.category !== categoryFilter) return false;
      if (!q) return true;
      return (
        t.title.toLowerCase().includes(q) ||
        t.description.toLowerCase().includes(q) ||
        (t.contactName ?? '').toLowerCase().includes(q) ||
        t.category.toLowerCase().includes(q)
      );
    });

    return [...list].sort((a, b) => {
      if (sortBy === 'priority') {
        const pw = priorityWeight[a.priority] - priorityWeight[b.priority];
        if (pw !== 0) return pw;
      }
      if (sortBy === 'due') {
        const ad = `${a.dueDate ?? '9999-12-31'}T${a.dueTime ?? '23:59'}`;
        const bd = `${b.dueDate ?? '9999-12-31'}T${b.dueTime ?? '23:59'}`;
        if (ad !== bd) return ad.localeCompare(bd);
      }
      return new Date(b.updatedAt).getTime() - new Date(a.updatedAt).getTime();
    });
  }, [tasks, statusFilter, priorityFilter, categoryFilter, searchQuery, sortBy]);

  const calendarCells = useMemo(
    () => buildCalendarDays(calendarYear, calendarMonth),
    [calendarYear, calendarMonth],
  );

  const monthLabel = useMemo(() => {
    try {
      return new Intl.DateTimeFormat('en-US', { month: 'long', year: 'numeric', timeZone: 'UTC' }).format(
        new Date(Date.UTC(calendarYear, calendarMonth, 1)),
      );
    } catch {
      return `${calendarYear}-${String(calendarMonth + 1).padStart(2, '0')}`;
    }
  }, [calendarYear, calendarMonth]);

  const tasksByDate = useMemo(() => {
    const map = new Map<string, TaskRecord[]>();
    for (const t of tasks) {
      if (!t.dueDate) continue;
      const arr = map.get(t.dueDate) ?? [];
      arr.push(t);
      map.set(t.dueDate, arr);
    }
    return map;
  }, [tasks]);

  const remindersByDate = useMemo(() => {
    const map = new Map<string, ReminderRecord[]>();
    for (const r of reminders) {
      if (r.status === 'cancelled') continue;
      const arr = map.get(r.scheduledDate) ?? [];
      arr.push(r);
      map.set(r.scheduledDate, arr);
    }
    return map;
  }, [reminders]);

  const selectedDayTasks = tasksByDate.get(selectedDateIso) ?? [];
  const selectedDayReminders = remindersByDate.get(selectedDateIso) ?? [];

  const shiftMonth = (delta: number) => {
    const d = new Date(Date.UTC(calendarYear, calendarMonth + delta, 1));
    setCalendarYear(d.getUTCFullYear());
    setCalendarMonth(d.getUTCMonth());
  };

  return (
    <LuxuryPanel reducedMotion={reducedMotion} className="space-y-6">
      {/* Header & View Controls */}
      <LuxuryCard className="p-5 sm:p-6 space-y-5">
        <div className="flex flex-col lg:flex-row lg:items-center justify-between gap-4 border-b lux-border pb-4">
          <div className="flex items-start gap-3">
            <ListChecks className="h-5 w-5 lux-accent shrink-0 mt-0.5" />
            <div>
              <h2 className="font-display text-lg font-semibold lux-text">
                Daily Planner, Tasks &amp; Calendar
              </h2>
              <p className="text-sm lux-muted mt-0.5">
                Organize deadlines, recurring routines, WhatsApp follow-ups, and priorities in {detectedTz}.
              </p>
            </div>
          </div>

          <div className="flex flex-wrap items-center gap-2 shrink-0">
            <div className="inline-flex rounded-lg border lux-border lux-surface-elevated p-0.5">
              <button
                type="button"
                onClick={() => setViewMode('list')}
                className={`px-3 py-1.5 text-xs font-medium rounded-md transition-colors ${
                  viewMode === 'list' ? 'lux-btn-primary font-semibold' : 'lux-muted hover:text-[var(--lux-text)]'
                }`}
              >
                Task List
              </button>
              <button
                type="button"
                onClick={() => setViewMode('calendar')}
                className={`px-3 py-1.5 text-xs font-medium rounded-md transition-colors ${
                  viewMode === 'calendar' ? 'lux-btn-primary font-semibold' : 'lux-muted hover:text-[var(--lux-text)]'
                }`}
              >
                Calendar &amp; Timeline
              </button>
            </div>

            <LuxuryButton
              type="button"
              variant="primary"
              disabled={emergencyPause}
              onClick={() => openCreateModal()}
              className="h-9 px-4 text-xs"
            >
              <Plus className="h-3.5 w-3.5" />
              <span>New Task</span>
            </LuxuryButton>
          </div>
        </div>

        {/* Task Completion & Productivity Statistics */}
        <div className="grid grid-cols-2 lg:grid-cols-5 gap-4 items-center">
          <div className="col-span-2 lg:col-span-1 rounded-xl border lux-border lux-surface-elevated p-4 flex items-center gap-3.5">
            <LuxuryProgressRing
              percent={stats.completionRatePercent}
              size={54}
              strokeWidth={5}
              reducedMotion={reducedMotion}
            />
            <div className="min-w-0">
              <p className="text-xs lux-muted">Completion Rate</p>
              <p className="font-display text-sm font-semibold lux-text">
                {stats.completedCount}/{stats.totalCount} Done
              </p>
            </div>
          </div>

          <div className="rounded-xl border lux-border lux-surface-elevated p-4">
            <p className="text-xs lux-muted">Pending / Active</p>
            <LuxuryCounter
              value={stats.pendingCount + stats.inProgressCount}
              reducedMotion={reducedMotion}
              className="text-xl font-semibold lux-text block mt-1"
            />
          </div>

          <div className="rounded-xl border lux-border lux-surface-elevated p-4">
            <p className="text-xs lux-muted">Due Today</p>
            <LuxuryCounter
              value={stats.dueTodayCount}
              reducedMotion={reducedMotion}
              className="text-xl font-semibold lux-accent block mt-1"
            />
          </div>

          <div className="rounded-xl border lux-border lux-surface-elevated p-4">
            <p className="text-xs lux-muted">Overdue</p>
            <LuxuryCounter
              value={stats.overdueCount}
              reducedMotion={reducedMotion}
              className="text-xl font-semibold block mt-1"
              style={{ color: stats.overdueCount > 0 ? 'var(--lux-danger)' : 'var(--lux-text)' }}
            />
          </div>

          <div className="rounded-xl border lux-border lux-surface-elevated p-4">
            <p className="text-xs lux-muted">Done (7 Days)</p>
            <LuxuryCounter
              value={stats.completedLast7Days}
              reducedMotion={reducedMotion}
              className="text-xl font-semibold block mt-1"
              style={{ color: 'var(--lux-success)' }}
            />
          </div>
        </div>
      </LuxuryCard>

      {errorMsg && !showModal && (
        <div
          role="alert"
          className="rounded-xl border lux-border lux-surface-elevated p-3.5 text-xs flex items-center justify-between gap-3"
          style={{ borderColor: 'var(--lux-danger)', color: 'var(--lux-danger)' }}
        >
          <span>{errorMsg}</span>
          <button type="button" onClick={() => setErrorMsg(null)} className="underline">
            Dismiss
          </button>
        </div>
      )}

      {viewMode === 'list' ? (
        <LuxuryCard className="p-5 sm:p-6 space-y-4">
          {/* Search & Filters */}
          <div className="flex flex-col md:flex-row md:items-center justify-between gap-3">
            <div className="flex flex-wrap items-center gap-1.5">
              {(
                [
                  { id: 'all', label: 'All Tasks' },
                  { id: 'active', label: 'Active' },
                  { id: 'overdue', label: `Overdue (${stats.overdueCount})` },
                  { id: 'completed', label: 'Completed' },
                ] as const
              ).map((tab) => (
                <button
                  key={tab.id}
                  type="button"
                  onClick={() => setStatusFilter(tab.id)}
                  className={`px-3 py-1.5 rounded-lg text-xs font-medium transition-colors whitespace-nowrap ${
                    statusFilter === tab.id
                      ? 'lux-btn-primary font-semibold'
                      : 'lux-btn-secondary'
                  }`}
                >
                  {tab.label}
                </button>
              ))}
            </div>

            <div className="flex flex-wrap items-center gap-2">
              <div className="relative">
                <Search className="h-3.5 w-3.5 lux-muted absolute left-3 top-1/2 -translate-y-1/2 pointer-events-none" />
                <input
                  type="search"
                  value={searchQuery}
                  onChange={(e) => setSearchQuery(e.target.value)}
                  placeholder="Search tasks..."
                  className="h-9 pl-8 pr-3 rounded-lg border lux-border lux-surface text-xs lux-text focus:outline-none focus:ring-2 focus:ring-[var(--lux-primary)]"
                />
              </div>

              <select
                aria-label="Filter priority"
                value={priorityFilter}
                onChange={(e) => setPriorityFilter(e.target.value as 'all' | TaskPriority)}
                className="h-9 rounded-lg border lux-border lux-surface px-2.5 text-xs lux-text"
              >
                <option value="all">All Priorities</option>
                {PRIORITY_OPTIONS.map((p) => (
                  <option key={p.id} value={p.id}>
                    {p.label}
                  </option>
                ))}
              </select>

              <select
                aria-label="Filter category"
                value={categoryFilter}
                onChange={(e) => setCategoryFilter(e.target.value as 'all' | TaskCategory)}
                className="h-9 rounded-lg border lux-border lux-surface px-2.5 text-xs lux-text"
              >
                <option value="all">All Categories</option>
                {CATEGORY_OPTIONS.map((c) => (
                  <option key={c.id} value={c.id}>
                    {c.label}
                  </option>
                ))}
              </select>

              <select
                aria-label="Sort tasks"
                value={sortBy}
                onChange={(e) => setSortBy(e.target.value as 'due' | 'priority' | 'recent')}
                className="h-9 rounded-lg border lux-border lux-surface px-2.5 text-xs lux-text"
              >
                <option value="due">Sort: Due Date</option>
                <option value="priority">Sort: Priority</option>
                <option value="recent">Sort: Updated</option>
              </select>
            </div>
          </div>

          {filteredTasks.length === 0 ? (
            <div className="rounded-xl border border-dashed lux-border p-8 text-center space-y-3">
              <p className="text-sm font-medium lux-text">No tasks match the current view</p>
              <p className="text-xs lux-muted max-w-md mx-auto">
                Create a task manually, use natural language in English, Urdu, or Roman Urdu, or convert an extracted WhatsApp suggestion card.
              </p>
              <LuxuryButton
                type="button"
                variant="primary"
                disabled={emergencyPause}
                onClick={() => openCreateModal()}
                className="h-9 px-4 text-xs"
              >
                <Plus className="h-3.5 w-3.5" />
                <span>Create First Task</span>
              </LuxuryButton>
            </div>
          ) : (
            <div className="divide-y divide-[var(--lux-border)]">
              {filteredTasks.map((task) => {
                const overdue = checkTaskOverdue(task);
                const isDone = task.status === 'completed';
                const isCancelled = task.status === 'cancelled';
                const isBusy = busyAction === task.id;
                return (
                  <div
                    key={task.id}
                    className="py-3.5 first:pt-1 last:pb-1 flex flex-col sm:flex-row sm:items-center justify-between gap-3"
                  >
                    <div className="flex items-start gap-3 min-w-0">
                      <button
                        type="button"
                        disabled={emergencyPause || isDone || isCancelled || isBusy}
                        aria-label={`Mark "${task.title}" complete`}
                        onClick={() => {
                          setBusyAction(task.id);
                          void onCompleteTask(task.id)
                            .catch((err) =>
                              setErrorMsg(
                                err instanceof Error ? err.message : 'Unable to complete task.',
                              ),
                            )
                            .finally(() => setBusyAction(null));
                        }}
                        className="mt-0.5 h-5 w-5 rounded-md border lux-border flex items-center justify-center shrink-0 transition-colors hover:border-[var(--lux-primary)] disabled:opacity-60"
                        style={{
                          backgroundColor: isDone ? 'var(--lux-success-btn)' : 'transparent',
                          borderColor: isDone ? 'var(--lux-success)' : undefined,
                          color: 'var(--lux-success-ink)',
                        }}
                      >
                        {isDone && (
                          <Check className="h-3.5 w-3.5 lux-check-draw" />
                        )}
                      </button>

                      <div className="min-w-0 space-y-1">
                        <div className="flex flex-wrap items-center gap-x-2.5 gap-y-0.5">
                          <span
                            dir="auto"
                            className={`text-sm font-medium ${
                              isDone ? 'line-through lux-muted' : 'lux-text'
                            }`}
                          >
                            {task.title}
                          </span>
                          <LuxuryPriorityText priority={task.priority} />
                          <span className="text-xs font-mono lux-muted">
                            · {formatCategoryLabel(task.category)}
                          </span>
                          {overdue && (
                            <span
                              className="inline-flex items-center gap-1 text-xs font-semibold"
                              style={{ color: 'var(--lux-danger)' }}
                            >
                              <AlertTriangle className="h-3 w-3" />
                              <span>Overdue</span>
                            </span>
                          )}
                        </div>

                        {task.description && (
                          <p dir="auto" className="text-xs lux-muted leading-relaxed">
                            {task.description}
                          </p>
                        )}

                        <div className="flex flex-wrap items-center gap-x-3 gap-y-1 text-xs font-mono-tabular lux-muted">
                          {task.dueDate && (
                            <span className="inline-flex items-center gap-1">
                              <Clock className="h-3 w-3" />
                              <span>
                                {task.dueDate}
                                {task.dueTime ? ` ${task.dueTime}` : ''}
                              </span>
                            </span>
                          )}
                          {task.recurrence !== 'none' && (
                            <span className="inline-flex items-center gap-1 lux-accent">
                              <Repeat className="h-3 w-3" />
                              <span>
                                {task.recurrence === 'custom_days'
                                  ? `Every ${task.repeatIntervalDays ?? 3}d`
                                  : task.recurrence}
                              </span>
                            </span>
                          )}
                          {task.contactName && <span>Contact: {task.contactName}</span>}
                          <span className="capitalize">Status: {task.status.replace('_', ' ')}</span>
                        </div>
                      </div>
                    </div>

                    <div className="flex items-center gap-1.5 shrink-0 self-end sm:self-center">
                      {!isDone && !isCancelled && (
                        <>
                          <button
                            type="button"
                            disabled={emergencyPause || isBusy}
                            onClick={() =>
                              void onUpdateTask(task.id, {
                                status: task.status === 'in_progress' ? 'pending' : 'in_progress',
                              })
                            }
                            className="lux-btn-secondary h-8 px-2.5 rounded-md text-xs"
                          >
                            {task.status === 'in_progress' ? 'Pause' : 'Start'}
                          </button>
                          <button
                            type="button"
                            disabled={emergencyPause || isBusy}
                            onClick={() => openEditModal(task)}
                            aria-label={`Edit ${task.title}`}
                            className="lux-btn-secondary h-8 w-8 inline-flex items-center justify-center rounded-md"
                          >
                            <Edit3 className="h-3.5 w-3.5" />
                          </button>
                        </>
                      )}

                      {confirmDeleteId === task.id ? (
                        <div className="inline-flex items-center gap-1">
                          <button
                            type="button"
                            disabled={emergencyPause || isBusy}
                            onClick={() => {
                              setBusyAction(task.id);
                              void onDeleteTask(task.id)
                                .then(() => setConfirmDeleteId(null))
                                .finally(() => setBusyAction(null));
                            }}
                            className="lux-btn-danger h-8 px-2.5 rounded-md text-xs font-medium"
                          >
                            Confirm
                          </button>
                          <button
                            type="button"
                            onClick={() => setConfirmDeleteId(null)}
                            className="lux-btn-secondary h-8 px-2 rounded-md text-xs"
                          >
                            No
                          </button>
                        </div>
                      ) : (
                        <button
                          type="button"
                          disabled={emergencyPause || isBusy}
                          onClick={() => setConfirmDeleteId(task.id)}
                          aria-label={`Delete ${task.title}`}
                          className="lux-btn-secondary h-8 w-8 inline-flex items-center justify-center rounded-md"
                          style={{ color: 'var(--lux-danger)' }}
                        >
                          <Trash2 className="h-3.5 w-3.5" />
                        </button>
                      )}
                    </div>
                  </div>
                );
              })}
            </div>
          )}
        </LuxuryCard>
      ) : (
        <div className="grid grid-cols-1 lg:grid-cols-3 gap-6">
          {/* Calendar Grid */}
          <LuxuryCard className="lg:col-span-2 p-5 sm:p-6 space-y-4">
            <div className="flex items-center justify-between gap-3">
              <div className="flex items-center gap-2">
                <CalendarDays className="h-4 w-4 lux-accent" />
                <h3 className="font-display text-base font-semibold lux-text">{monthLabel}</h3>
              </div>
              <div className="flex items-center gap-1.5">
                <button
                  type="button"
                  onClick={() => shiftMonth(-1)}
                  aria-label="Previous month"
                  className="lux-btn-secondary h-8 w-8 inline-flex items-center justify-center rounded-md"
                >
                  <ChevronLeft className="h-4 w-4" />
                </button>
                <button
                  type="button"
                  onClick={() => {
                    setCalendarYear(Number(todayIso.slice(0, 4)));
                    setCalendarMonth(Number(todayIso.slice(5, 7)) - 1);
                    setSelectedDateIso(todayIso);
                  }}
                  className="lux-btn-secondary h-8 px-3 rounded-md text-xs"
                >
                  Today
                </button>
                <button
                  type="button"
                  onClick={() => shiftMonth(1)}
                  aria-label="Next month"
                  className="lux-btn-secondary h-8 w-8 inline-flex items-center justify-center rounded-md"
                >
                  <ChevronRight className="h-4 w-4" />
                </button>
              </div>
            </div>

            <div className="grid grid-cols-7 gap-1.5 text-center text-xs font-medium lux-muted">
              {['Sun', 'Mon', 'Tue', 'Wed', 'Thu', 'Fri', 'Sat'].map((d) => (
                <div key={d} className="py-1">
                  {d}
                </div>
              ))}
            </div>

            <div className="grid grid-cols-7 gap-1.5">
              {calendarCells.map((cell, idx) => {
                if (!cell.dateIso || !cell.dayNum) {
                  return <div key={`empty-${idx}`} className="h-20 rounded-lg opacity-30" />;
                }
                const dayTasks = tasksByDate.get(cell.dateIso) ?? [];
                const dayReminders = remindersByDate.get(cell.dateIso) ?? [];
                const isSelected = selectedDateIso === cell.dateIso;
                const isToday = todayIso === cell.dateIso;
                const activeCount = dayTasks.filter((t) => t.status !== 'completed').length;

                return (
                  <button
                    key={cell.dateIso}
                    type="button"
                    onClick={() => setSelectedDateIso(cell.dateIso!)}
                    className={`h-20 rounded-lg border p-2 text-left flex flex-col justify-between transition-colors ${
                      isSelected ? 'lux-surface-elevated' : 'lux-surface hover:border-[var(--lux-primary)]/50'
                    }`}
                    style={
                      isSelected
                        ? { borderColor: 'var(--lux-primary)' }
                        : isToday
                          ? { borderColor: 'var(--lux-secondary)' }
                          : undefined
                    }
                  >
                    <span
                      className={`text-xs font-mono-tabular font-semibold ${
                        isToday ? 'lux-accent' : 'lux-text'
                      }`}
                    >
                      {cell.dayNum}
                    </span>
                    <div className="space-y-0.5 text-[10px] font-mono-tabular">
                      {activeCount > 0 && (
                        <p className="truncate lux-text">{activeCount} task(s)</p>
                      )}
                      {dayReminders.length > 0 && (
                        <p className="truncate lux-accent">{dayReminders.length} rem</p>
                      )}
                    </div>
                  </button>
                );
              })}
            </div>
          </LuxuryCard>

          {/* Selected Day Schedule */}
          <LuxuryCard className="p-5 sm:p-6 space-y-4">
            <div className="flex items-center justify-between gap-2 border-b lux-border pb-3">
              <div>
                <h3 className="font-display text-sm font-semibold lux-text">
                  Schedule · {selectedDateIso}
                </h3>
                <p className="text-xs lux-muted">
                  {selectedDayTasks.length} task(s) · {selectedDayReminders.length} reminder(s)
                </p>
              </div>
              <LuxuryButton
                type="button"
                variant="primary"
                disabled={emergencyPause}
                onClick={() => openCreateModal(selectedDateIso)}
                className="h-8 px-3 text-xs"
              >
                <Plus className="h-3.5 w-3.5" />
                <span>Add</span>
              </LuxuryButton>
            </div>

            {selectedDayTasks.length === 0 && selectedDayReminders.length === 0 ? (
              <p className="text-xs lux-muted py-4">
                Nothing scheduled on {selectedDateIso} yet.
              </p>
            ) : (
              <div className="space-y-3">
                {selectedDayTasks.map((t) => (
                  <div
                    key={t.id}
                    className="rounded-lg border lux-border lux-surface-elevated p-3 text-xs space-y-1"
                  >
                    <div className="flex items-center justify-between gap-2">
                      <span className={`font-medium ${t.status === 'completed' ? 'line-through lux-muted' : 'lux-text'}`}>
                        {t.title}
                      </span>
                      <span className="font-mono-tabular lux-muted">{t.dueTime ?? 'Anytime'}</span>
                    </div>
                    <div className="flex items-center justify-between">
                      <LuxuryPriorityText priority={t.priority} />
                      {t.status !== 'completed' && (
                        <button
                          type="button"
                          disabled={emergencyPause}
                          onClick={() => void onCompleteTask(t.id)}
                          className="lux-accent hover:underline font-medium"
                        >
                          Complete
                        </button>
                      )}
                    </div>
                  </div>
                ))}

                {selectedDayReminders.map((r) => (
                  <div
                    key={r.id}
                    className="rounded-lg border lux-border lux-surface p-3 text-xs space-y-1"
                  >
                    <div className="flex items-center justify-between gap-2">
                      <span className="font-medium lux-text">Reminder: {r.title}</span>
                      <span className="font-mono-tabular lux-accent">{r.scheduledTime}</span>
                    </div>
                    <p className="lux-muted">{r.message}</p>
                  </div>
                ))}
              </div>
            )}
          </LuxuryCard>
        </div>
      )}

      {/* Create / Edit Task Modal */}
      {showModal && (
        <div
          role="dialog"
          aria-modal="true"
          aria-label={editingTask ? 'Edit Task' : 'Create Task'}
          className="fixed inset-0 z-50 flex items-center justify-center lux-backdrop p-4"
        >
          <div className="lux-modal rounded-xl lux-modal-enter w-full max-w-lg p-6 space-y-4 max-h-[90vh] overflow-y-auto">
            <div className="flex items-center justify-between border-b lux-border pb-3">
              <h3 className="font-display text-base font-semibold lux-text">
                {editingTask ? 'Edit Task' : 'Create New Task'}
              </h3>
              <button
                type="button"
                onClick={() => setShowModal(false)}
                aria-label="Close modal"
                className="lux-muted hover:text-[var(--lux-text)]"
              >
                <X className="h-4 w-4" />
              </button>
            </div>

            <form onSubmit={handleSubmitModal} className="space-y-4">
              <div className="space-y-1.5">
                <label htmlFor="task-title-input" className="block text-xs font-medium lux-text">
                  Title (English, Urdu, or Roman Urdu)
                </label>
                <input
                  id="task-title-input"
                  dir="auto"
                  required
                  maxLength={160}
                  value={title}
                  onChange={(e) => setTitle(e.target.value)}
                  placeholder="e.g. Review contract for Ahmed or کل رپورٹ بھیجنا"
                  className="w-full h-10 rounded-lg border lux-border lux-surface px-3 text-sm lux-text focus:outline-none focus:ring-2 focus:ring-[var(--lux-primary)]"
                />
              </div>

              {!editingTask && (
                <div className="space-y-1.5">
                  <label
                    htmlFor="task-nl-schedule"
                    className="flex items-center gap-1.5 text-xs font-medium lux-text"
                  >
                    <Sparkles className="h-3.5 w-3.5 lux-accent" />
                    <span>Quick Natural-Language Schedule (Optional)</span>
                  </label>
                  <input
                    id="task-nl-schedule"
                    dir="auto"
                    maxLength={240}
                    value={scheduleText}
                    onChange={(e) => setScheduleText(e.target.value)}
                    placeholder='e.g. "kal subah 10 baje", "every monday 9am", "جمعہ شام 5 بجے"'
                    className="w-full h-10 rounded-lg border lux-border lux-surface px-3 text-xs lux-text focus:outline-none focus:ring-2 focus:ring-[var(--lux-primary)]"
                  />
                </div>
              )}

              <div className="grid grid-cols-2 gap-3">
                <div className="space-y-1.5">
                  <label htmlFor="task-priority" className="block text-xs font-medium lux-text">
                    Priority
                  </label>
                  <select
                    id="task-priority"
                    value={priority}
                    onChange={(e) => setPriority(e.target.value as TaskPriority)}
                    className="w-full h-10 rounded-lg border lux-border lux-surface px-3 text-xs lux-text"
                  >
                    {PRIORITY_OPTIONS.map((p) => (
                      <option key={p.id} value={p.id}>
                        {p.label}
                      </option>
                    ))}
                  </select>
                </div>

                <div className="space-y-1.5">
                  <label htmlFor="task-category" className="block text-xs font-medium lux-text">
                    Category
                  </label>
                  <select
                    id="task-category"
                    value={category}
                    onChange={(e) => setCategory(e.target.value as TaskCategory)}
                    className="w-full h-10 rounded-lg border lux-border lux-surface px-3 text-xs lux-text"
                  >
                    {CATEGORY_OPTIONS.map((c) => (
                      <option key={c.id} value={c.id}>
                        {c.label}
                      </option>
                    ))}
                  </select>
                </div>
              </div>

              <div className="grid grid-cols-2 gap-3">
                <div className="space-y-1.5">
                  <label htmlFor="task-due-date" className="block text-xs font-medium lux-text">
                    Due Date
                  </label>
                  <input
                    id="task-due-date"
                    type="date"
                    value={dueDate}
                    disabled={Boolean(safeTrim(scheduleText))}
                    onChange={(e) => setDueDate(e.target.value)}
                    className="w-full h-10 rounded-lg border lux-border lux-surface px-3 text-xs lux-text disabled:opacity-50"
                  />
                </div>

                <div className="space-y-1.5">
                  <label htmlFor="task-due-time" className="block text-xs font-medium lux-text">
                    Due Time
                  </label>
                  <input
                    id="task-due-time"
                    type="time"
                    value={dueTime}
                    disabled={Boolean(safeTrim(scheduleText))}
                    onChange={(e) => setDueTime(e.target.value)}
                    className="w-full h-10 rounded-lg border lux-border lux-surface px-3 text-xs lux-text disabled:opacity-50"
                  />
                </div>
              </div>

              <div className="grid grid-cols-2 gap-3">
                <div className="space-y-1.5">
                  <label htmlFor="task-recurrence" className="block text-xs font-medium lux-text">
                    Recurrence
                  </label>
                  <select
                    id="task-recurrence"
                    value={recurrence}
                    onChange={(e) => setRecurrence(e.target.value as TaskRecurrence)}
                    className="w-full h-10 rounded-lg border lux-border lux-surface px-3 text-xs lux-text"
                  >
                    {RECURRENCE_OPTIONS.map((r) => (
                      <option key={r.id} value={r.id}>
                        {r.label}
                      </option>
                    ))}
                  </select>
                </div>

                <div className="space-y-1.5">
                  <label htmlFor="task-contact" className="block text-xs font-medium lux-text">
                    Linked Contact (Optional)
                  </label>
                  <select
                    id="task-contact"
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
                  <label htmlFor="task-custom-days" className="block text-xs font-medium lux-text">
                    Repeat Every (Days)
                  </label>
                  <input
                    id="task-custom-days"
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
                <label htmlFor="task-description" className="block text-xs font-medium lux-text">
                  Notes / Description
                </label>
                <textarea
                  id="task-description"
                  dir="auto"
                  rows={2}
                  maxLength={1000}
                  value={description}
                  onChange={(e) => setDescription(e.target.value)}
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
                  disabled={busyAction === 'save' || emergencyPause}
                  className="h-9 px-5 text-xs"
                >
                  {busyAction === 'save'
                    ? 'Saving...'
                    : editingTask
                      ? 'Save Changes'
                      : 'Create Task'}
                </LuxuryButton>
              </div>
            </form>
          </div>
        </div>
      )}
    </LuxuryPanel>
  );
}

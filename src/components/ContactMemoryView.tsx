import { useMemo, useState } from 'react';
import {
  AlertTriangle,
  Brain,
  CheckCircle2,
  Clock,
  Edit3,
  Info,
  Loader2,
  PauseCircle,
  Plus,
  Search,
  ShieldCheck,
  Sparkles,
  Trash2,
  UserPlus,
  Users,
  XCircle,
} from 'lucide-react';
import {
  ALLOWED_CONTACT_TYPES,
  MEMORY_CATEGORY_META,
  type ContactMemoryRecord,
  type ContactRecord,
  type ContactType,
  type MemoryCategory,
  type MemoryExtractionResponse,
  type MemoryImportance,
  type MemoryStatus,
  type SystemStatusResponse,
} from '../types/system';
import { safeTrim } from '../utils/safeString';

interface ContactMemoryViewProps {
  status: SystemStatusResponse;
  contacts: ContactRecord[];
  memories: ContactMemoryRecord[];
  autoExtractNonSensitiveMemories: boolean;
  hasConversationEvents: boolean;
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
}

function formatDateTime(iso: string | null): string {
  if (!iso) return 'Never';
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

function getCategoryLabel(cat: MemoryCategory): string {
  return MEMORY_CATEGORY_META.find((m) => m.id === cat)?.label ?? cat;
}

function getStatusColorVar(status: MemoryStatus): string {
  switch (status) {
    case 'approved':
      return 'var(--lux-success)';
    case 'conflicted':
      return 'var(--lux-warning)';
    case 'rejected':
      return 'var(--lux-danger)';
    case 'outdated':
      return 'var(--lux-muted)';
    default:
      return 'var(--lux-info)';
  }
}

export function ContactMemoryView({
  status,
  contacts,
  memories,
  autoExtractNonSensitiveMemories,
  hasConversationEvents,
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
}: ContactMemoryViewProps) {
  const [selectedContactId, setSelectedContactId] = useState<string | null>(
    contacts[0]?.id ?? null,
  );
  const [contactSearch, setContactSearch] = useState('');
  const [showAddContact, setShowAddContact] = useState(false);
  const [newContactName, setNewContactName] = useState('');
  const [newContactType, setNewContactType] = useState<ContactType>('personal');
  const [newContactPhone, setNewContactPhone] = useState('');
  const [contactBusy, setContactBusy] = useState(false);

  // Memory filtering & creation state (strictly scoped to selected contact)
  const [memorySearch, setMemorySearch] = useState('');
  const [categoryFilter, setCategoryFilter] = useState<'all' | 'review' | MemoryCategory>('all');
  const [showAddMemory, setShowAddMemory] = useState(false);
  const [memCategory, setMemCategory] = useState<MemoryCategory>('personal_info');
  const [memTitle, setMemTitle] = useState('');
  const [memContent, setMemContent] = useState('');
  const [memImportance, setMemImportance] = useState<MemoryImportance>('medium');
  const [memExpiration, setMemExpiration] = useState('');
  const [savingMemory, setSavingMemory] = useState(false);

  // AI extraction state
  const [customSnippet, setCustomSnippet] = useState('');
  const [extracting, setExtracting] = useState(false);
  const [extractionReport, setExtractionReport] = useState<string | null>(null);

  // Editing / confirmation / inline feedback
  const [editingMemoryId, setEditingMemoryId] = useState<string | null>(null);
  const [editTitle, setEditTitle] = useState('');
  const [editContent, setEditContent] = useState('');
  const [editCategory, setEditCategory] = useState<MemoryCategory>('personal_info');
  const [editImportance, setEditImportance] = useState<MemoryImportance>('medium');
  const [confirmClearContactId, setConfirmClearContactId] = useState<string | null>(null);
  const [confirmDeleteContactId, setConfirmDeleteContactId] = useState<string | null>(null);
  const [busyMemoryId, setBusyMemoryId] = useState<string | null>(null);
  const [feedback, setFeedback] = useState<{ type: 'ok' | 'err'; text: string } | null>(null);

  const selectedContact = useMemo(
    () => contacts.find((c) => c.id === selectedContactId) ?? contacts[0] ?? null,
    [contacts, selectedContactId],
  );

  const filteredContacts = useMemo(() => {
    const q = safeTrim(contactSearch).toLowerCase();
    if (!q) return contacts;
    return contacts.filter(
      (c) =>
        c.displayName.toLowerCase().includes(q) ||
        c.contactType.toLowerCase().includes(q) ||
        (c.phoneNumber?.toLowerCase().includes(q) ?? false),
    );
  }, [contacts, contactSearch]);

  const contactStatsById = useMemo(() => {
    const map = new Map<string, { approved: number; review: number; total: number }>();
    for (const mem of memories) {
      const current = map.get(mem.contactId) ?? { approved: 0, review: 0, total: 0 };
      current.total += 1;
      if (mem.status === 'approved') current.approved += 1;
      if (mem.status === 'proposed' || mem.status === 'conflicted') current.review += 1;
      map.set(mem.contactId, current);
    }
    return map;
  }, [memories]);

  // Strict contact isolation: only ever examine memories matching selectedContact.id
  const selectedContactMemories = useMemo(() => {
    if (!selectedContact) return [];
    return memories.filter((m) => m.contactId === selectedContact.id);
  }, [memories, selectedContact]);

  const filteredMemories = useMemo(() => {
    const q = safeTrim(memorySearch).toLowerCase();
    return selectedContactMemories.filter((m) => {
      if (categoryFilter === 'review') {
        if (m.status !== 'proposed' && m.status !== 'conflicted') return false;
      } else if (categoryFilter !== 'all' && m.category !== categoryFilter) {
        return false;
      }
      if (!q) return true;
      return (
        m.memoryTitle.toLowerCase().includes(q) ||
        m.memoryContent.toLowerCase().includes(q) ||
        getCategoryLabel(m.category).toLowerCase().includes(q)
      );
    });
  }, [selectedContactMemories, categoryFilter, memorySearch]);

  const handleAddContactSubmit = async (e: React.FormEvent) => {
    e.preventDefault();
    const trimmedName = safeTrim(newContactName);
    if (!trimmedName || contactBusy) return;
    setContactBusy(true);
    setFeedback(null);
    try {
      const created = await onCreateContact({
        displayName: trimmedName,
        contactType: newContactType,
        phoneNumber: safeTrim(newContactPhone) || null,
      });
      setSelectedContactId(created.id);
      setNewContactName('');
      setNewContactPhone('');
      setNewContactType('personal');
      setShowAddContact(false);
      setFeedback({ type: 'ok', text: `Created isolated contact profile for "${created.displayName}".` });
    } catch (err) {
      setFeedback({
        type: 'err',
        text: err instanceof Error ? err.message : 'Failed to create contact.',
      });
    } finally {
      setContactBusy(false);
    }
  };

  const handleAddMemorySubmit = async (e: React.FormEvent) => {
    e.preventDefault();
    if (!selectedContact || savingMemory || status.emergencyPause) return;
    setSavingMemory(true);
    setFeedback(null);
    try {
      const res = await onCreateMemory(selectedContact.id, {
        category: memCategory,
        memoryTitle: memTitle,
        memoryContent: memContent,
        importance: memImportance,
        expirationAt: memExpiration ? new Date(memExpiration).toISOString() : null,
      });
      if (!res.ok) {
        setFeedback({ type: 'err', text: res.error || 'Could not save memory entry.' });
      } else {
        setMemTitle('');
        setMemContent('');
        setMemExpiration('');
        setShowAddMemory(false);
        setFeedback({
          type: 'ok',
          text: `Saved verified memory entry strictly under "${selectedContact.displayName}".`,
        });
      }
    } finally {
      setSavingMemory(false);
    }
  };

  const handleRunExtraction = async () => {
    if (!selectedContact || extracting || status.emergencyPause || !selectedContact.memoryEnabled) {
      return;
    }
    setExtracting(true);
    setExtractionReport(null);
    setFeedback(null);
    try {
      const result = await onExtractMemoriesForContact(selectedContact, customSnippet);
      setCustomSnippet('');
      setExtractionReport(
        `Extracted ${result.candidates.length} candidate(s) in ${result.extractionMs}ms (${result.model}). Skipped sensitive: ${result.skippedSensitiveCount} · Skipped uncertain: ${result.skippedUncertainCount}.`,
      );
    } catch (err) {
      setFeedback({
        type: 'err',
        text: err instanceof Error ? err.message : 'Failed to extract memory candidates.',
      });
    } finally {
      setExtracting(false);
    }
  };

  const startEditingMemory = (mem: ContactMemoryRecord) => {
    setEditingMemoryId(mem.id);
    setEditTitle(mem.memoryTitle);
    setEditContent(mem.memoryContent);
    setEditCategory(mem.category);
    setEditImportance(mem.importance);
  };

  const handleSaveEdit = async (mem: ContactMemoryRecord) => {
    if (!selectedContact || busyMemoryId) return;
    setBusyMemoryId(mem.id);
    setFeedback(null);
    try {
      const res = await onUpdateMemory(selectedContact.id, mem.id, {
        category: editCategory,
        memoryTitle: editTitle,
        memoryContent: editContent,
        importance: editImportance,
        confidence: mem.confidence,
        status: mem.status === 'conflicted' ? 'approved' : mem.status,
        userApproved: mem.status === 'conflicted' ? true : mem.userApproved,
        conflictWithMemoryId: null,
        expirationAt: mem.expirationAt,
      });
      if (!res.ok) {
        setFeedback({ type: 'err', text: res.error || 'Failed to update memory.' });
      } else {
        setEditingMemoryId(null);
        setFeedback({ type: 'ok', text: 'Memory entry updated cleanly.' });
      }
    } finally {
      setBusyMemoryId(null);
    }
  };

  const findConflictingMemory = (conflictId: string | null): ContactMemoryRecord | undefined => {
    if (!conflictId) return undefined;
    return selectedContactMemories.find((m) => m.id === conflictId);
  };

  return (
    <div className="space-y-6">
      {/* Header & Global Opt-In Control */}
      <div className="lux-card p-5 flex flex-col lg:flex-row lg:items-center justify-between gap-4">
        <div className="flex items-start gap-3">
          <Brain className="h-5 w-5 lux-accent shrink-0 mt-0.5" />
          <div>
            <h2 className="font-display text-lg font-semibold lux-text">
              Contact-Isolated AI Memory
            </h2>
            <p className="text-sm lux-muted mt-0.5">
              Each contact maintains a strictly separated memory profile. Supported languages: English, Urdu, and Roman Urdu only.
            </p>
          </div>
        </div>

        <label className="flex items-center gap-3 rounded-lg border lux-border px-3.5 py-2.5 cursor-pointer lux-surface-elevated shrink-0">
          <input
            type="checkbox"
            checked={autoExtractNonSensitiveMemories}
            onChange={(e) => void onToggleAutoExtract(e.target.checked)}
            style={{ accentColor: 'var(--lux-primary)' }}
            className="h-4 w-4 rounded"
          />
          <div className="text-xs">
            <span className="block font-medium lux-text">
              Auto-approve high-confidence ordinary memories
            </span>
            <span className="block lux-muted">
              Off by default · Sensitive items &amp; conflicts always require manual review
            </span>
          </div>
        </label>
      </div>

      {status.emergencyPause && (
        <div
          role="alert"
          className="rounded-xl lux-alert-danger p-4 flex items-center gap-3 text-sm"
        >
          <PauseCircle className="h-4 w-4 shrink-0" style={{ color: 'var(--lux-danger)' }} />
          <span>
            Emergency Pause is active. Memory extraction, validation, and AI retrieval are paused until you resume the system.
          </span>
        </div>
      )}

      {feedback && (
        <div
          role="status"
          className={`rounded-xl p-4 flex items-center justify-between gap-3 text-sm ${
            feedback.type === 'err' ? 'lux-alert-danger' : 'lux-alert-success'
          }`}
        >
          <span>{feedback.text}</span>
          <button
            type="button"
            onClick={() => setFeedback(null)}
            className="text-xs font-medium lux-accent hover:underline shrink-0"
          >
            Dismiss
          </button>
        </div>
      )}

      {/* Main Split Workspace: Contacts Directory (Left) + Isolated Profile (Right) */}
      <div className="grid grid-cols-1 lg:grid-cols-12 gap-6 items-start">
        {/* Left Directory */}
        <section className="lg:col-span-4 lux-card overflow-hidden">
          <div className="p-4 border-b lux-border space-y-3">
            <div className="flex items-center justify-between gap-2">
              <div className="flex items-center gap-2">
                <Users className="h-4 w-4 lux-accent" />
                <h3 className="font-display text-sm font-semibold lux-text">
                  Contacts ({contacts.length})
                </h3>
              </div>
              <button
                type="button"
                onClick={() => setShowAddContact((v) => !v)}
                className="lux-btn-primary inline-flex items-center gap-1.5 h-8 px-3 rounded-lg text-xs font-semibold whitespace-nowrap"
              >
                <UserPlus className="h-3.5 w-3.5" />
                <span>Add Contact</span>
              </button>
            </div>

            {showAddContact && (
              <form
                onSubmit={handleAddContactSubmit}
                className="rounded-lg border lux-border lux-surface-elevated p-3 space-y-2.5"
              >
                <div>
                  <label
                    htmlFor="new-contact-name"
                    className="block text-xs font-medium lux-muted mb-1"
                  >
                    Display Name
                  </label>
                  <input
                    id="new-contact-name"
                    type="text"
                    required
                    maxLength={100}
                    value={newContactName}
                    onChange={(e) => setNewContactName(e.target.value)}
                    placeholder="e.g. Ali Khan"
                    className="w-full h-9 px-2.5 rounded-lg lux-input text-sm"
                  />
                </div>
                <div className="grid grid-cols-2 gap-2">
                  <div>
                    <label
                      htmlFor="new-contact-type"
                      className="block text-xs font-medium lux-muted mb-1"
                    >
                      Type
                    </label>
                    <select
                      id="new-contact-type"
                      value={newContactType}
                      onChange={(e) => setNewContactType(e.target.value as ContactType)}
                      className="w-full h-9 px-2 rounded-lg lux-input text-xs capitalize"
                    >
                      {ALLOWED_CONTACT_TYPES.map((t) => (
                        <option key={t} value={t}>
                          {t}
                        </option>
                      ))}
                    </select>
                  </div>
                  <div>
                    <label
                      htmlFor="new-contact-phone"
                      className="block text-xs font-medium lux-muted mb-1"
                    >
                      Phone (optional)
                    </label>
                    <input
                      id="new-contact-phone"
                      type="text"
                      maxLength={30}
                      value={newContactPhone}
                      onChange={(e) => setNewContactPhone(e.target.value)}
                      placeholder="+92..."
                      className="w-full h-9 px-2.5 rounded-lg lux-input text-xs"
                    />
                  </div>
                </div>
                <div className="flex items-center justify-end gap-2 pt-1">
                  <button
                    type="button"
                    onClick={() => setShowAddContact(false)}
                    className="lux-btn-secondary h-8 px-3 rounded-lg text-xs font-medium"
                  >
                    Cancel
                  </button>
                  <button
                    type="submit"
                    disabled={contactBusy || !safeTrim(newContactName)}
                    className="lux-btn-primary h-8 px-3 rounded-lg text-xs font-semibold disabled:opacity-50"
                  >
                    {contactBusy ? 'Creating...' : 'Create'}
                  </button>
                </div>
              </form>
            )}

            <div className="relative">
              <Search className="h-3.5 w-3.5 lux-muted absolute left-3 top-1/2 -translate-y-1/2 pointer-events-none" />
              <input
                type="search"
                value={contactSearch}
                onChange={(e) => setContactSearch(e.target.value)}
                placeholder="Filter contacts..."
                className="w-full h-9 pl-8 pr-3 rounded-lg lux-input text-xs"
              />
            </div>
          </div>

          {contacts.length === 0 ? (
            <div className="p-6 text-center space-y-2 text-sm">
              <p className="font-medium lux-text">
                No contacts saved yet
              </p>
              <p className="text-xs lux-muted leading-relaxed">
                Zero fake or sample contacts are included. Add a real contact above to start building an isolated memory profile.
              </p>
            </div>
          ) : filteredContacts.length === 0 ? (
            <div className="p-6 text-center text-xs lux-muted">
              No contacts match &ldquo;{contactSearch}&rdquo;.
            </div>
          ) : (
            <div className="divide-y divide-[var(--lux-border)] max-h-[560px] overflow-y-auto">
              {filteredContacts.map((contact) => {
                const stats = contactStatsById.get(contact.id) ?? {
                  approved: 0,
                  review: 0,
                  total: 0,
                };
                const isSelected = selectedContact?.id === contact.id;
                return (
                  <button
                    key={contact.id}
                    type="button"
                    onClick={() => {
                      setSelectedContactId(contact.id);
                      setEditingMemoryId(null);
                      setExtractionReport(null);
                    }}
                    className={`w-full text-left px-4 py-3.5 transition-colors ${
                      isSelected
                        ? 'lux-nav-active'
                        : 'hover:bg-[var(--lux-surface-elevated)]'
                    }`}
                  >
                    <div className="flex items-center justify-between gap-2">
                      <span
                        className={`font-medium text-sm truncate ${
                          isSelected ? 'lux-accent' : 'lux-text'
                        }`}
                      >
                        {contact.displayName}
                      </span>
                      <span className="text-[11px] font-mono uppercase lux-muted shrink-0">
                        {contact.contactType}
                      </span>
                    </div>
                    <div className="mt-1 flex items-center justify-between gap-2 text-xs lux-muted">
                      <span className="font-mono tabular-nums">
                        {stats.approved} approved
                        {stats.review > 0 ? ` · ${stats.review} pending` : ''}
                      </span>
                      <span
                        style={{
                          color: contact.memoryEnabled
                            ? 'var(--lux-success)'
                            : 'var(--lux-warning)',
                        }}
                      >
                        {contact.memoryEnabled ? 'Memory On' : 'Memory Off'}
                      </span>
                    </div>
                  </button>
                );
              })}
            </div>
          )}
        </section>

        {/* Right Isolated Contact Memory Profile */}
        <section className="lg:col-span-8 space-y-5">
          {!selectedContact ? (
            <div className="lux-card p-8 text-center space-y-2">
              <p className="font-display text-base font-semibold lux-text">
                Select or Create a Contact
              </p>
              <p className="text-sm lux-muted max-w-md mx-auto">
                All memories live inside strict single-contact profiles indexed by owner and contact ID, preventing cross-contact leakage.
              </p>
            </div>
          ) : (
            <>
              {/* Profile Controls + Privacy Notice */}
              <div className="lux-card p-5 space-y-4">
                <div className="flex flex-col sm:flex-row sm:items-center justify-between gap-4 border-b lux-border pb-4">
                  <div>
                    <div className="flex flex-wrap items-center gap-2">
                      <h3 className="font-display text-lg font-semibold lux-text">
                        {selectedContact.displayName}
                      </h3>
                      <span className="text-xs font-mono uppercase lux-muted">
                        · {selectedContact.contactType}
                      </span>
                    </div>
                    <p className="text-xs lux-muted font-mono tabular-nums mt-1">
                      ID: {selectedContact.id}
                      {selectedContact.phoneNumber ? ` · ${selectedContact.phoneNumber}` : ''}
                      {' · '}Updated {formatDateTime(selectedContact.updatedAt)}
                    </p>
                  </div>

                  <div className="flex flex-wrap items-center gap-2 shrink-0">
                    <button
                      type="button"
                      onClick={() =>
                        void onToggleContactMemory(
                          selectedContact.id,
                          !selectedContact.memoryEnabled,
                        )
                      }
                      className={`inline-flex items-center gap-1.5 h-9 px-3 rounded-lg text-xs font-medium whitespace-nowrap ${
                        selectedContact.memoryEnabled
                          ? 'lux-alert-success'
                          : 'lux-alert-warning'
                      }`}
                      style={{
                        color: selectedContact.memoryEnabled
                          ? 'var(--lux-success)'
                          : 'var(--lux-warning)',
                      }}
                    >
                      <ShieldCheck className="h-3.5 w-3.5" />
                      <span>
                        {selectedContact.memoryEnabled ? 'Memory Enabled' : 'Memory Disabled'}
                      </span>
                    </button>

                    <button
                      type="button"
                      disabled={status.emergencyPause}
                      onClick={() => void onToggleContactApproval(selectedContact.id, !selectedContact.approved)}
                      className={`inline-flex items-center gap-1.5 h-9 px-3 rounded-lg text-xs font-medium whitespace-nowrap ${
                        selectedContact.approved ? 'lux-alert-success' : 'lux-alert-warning'
                      }`}
                      style={{
                        color: selectedContact.approved ? 'var(--lux-success)' : 'var(--lux-warning)',
                      }}
                      title={selectedContact.approved
                        ? 'Revoke trust. This contact will no longer match incoming senders.'
                        : 'Approve this contact for trusted sender matching.'}
                    >
                      <ShieldCheck className="h-3.5 w-3.5" />
                      <span>{selectedContact.approved ? 'Trusted Contact' : 'Approve Contact'}</span>
                    </button>

                    {confirmClearContactId === selectedContact.id ? (
                      <div className="flex items-center gap-1.5">
                        <button
                          type="button"
                          onClick={async () => {
                            await onClearContactMemories(selectedContact.id);
                            setConfirmClearContactId(null);
                            setFeedback({
                              type: 'ok',
                              text: `Cleared memories for "${selectedContact.displayName}". Stored conversation events were preserved.`,
                            });
                          }}
                          className="lux-btn-danger h-9 px-3 rounded-lg text-xs font-medium whitespace-nowrap"
                        >
                          Confirm Clear
                        </button>
                        <button
                          type="button"
                          onClick={() => setConfirmClearContactId(null)}
                          className="lux-btn-secondary h-9 px-2.5 rounded-lg text-xs"
                        >
                          Cancel
                        </button>
                      </div>
                    ) : (
                      <button
                        type="button"
                        disabled={selectedContactMemories.length === 0}
                        onClick={() => setConfirmClearContactId(selectedContact.id)}
                        className="lux-btn-secondary inline-flex items-center gap-1.5 h-9 px-3 rounded-lg text-xs font-medium disabled:opacity-40 whitespace-nowrap"
                      >
                        <Trash2 className="h-3.5 w-3.5" />
                        <span>Clear Memories</span>
                      </button>
                    )}

                    {confirmDeleteContactId === selectedContact.id ? (
                      <div className="flex items-center gap-1.5">
                        <button
                          type="button"
                          onClick={async () => {
                            const name = selectedContact.displayName;
                            await onDeleteContact(selectedContact.id);
                            setConfirmDeleteContactId(null);
                            setSelectedContactId(null);
                            setFeedback({
                              type: 'ok',
                              text: `Deleted contact "${name}" and its memories. Conversation history remained untouched.`,
                            });
                          }}
                          className="lux-btn-danger h-9 px-3 rounded-lg text-xs font-medium whitespace-nowrap"
                        >
                          Delete Contact
                        </button>
                        <button
                          type="button"
                          onClick={() => setConfirmDeleteContactId(null)}
                          className="lux-btn-secondary h-9 px-2.5 rounded-lg text-xs"
                        >
                          Cancel
                        </button>
                      </div>
                    ) : (
                      <button
                        type="button"
                        onClick={() => setConfirmDeleteContactId(selectedContact.id)}
                        className="lux-btn-secondary h-9 px-3 rounded-lg text-xs font-medium whitespace-nowrap"
                        style={{ color: 'var(--lux-danger)' }}
                      >
                        Delete Contact
                      </button>
                    )}
                  </div>
                </div>

                {/* Honest Privacy Scope Notice */}
                <div className="flex items-start gap-2.5 rounded-lg lux-surface-elevated border lux-border px-3.5 py-2.5 text-xs lux-muted">
                  <Info className="h-4 w-4 lux-accent shrink-0 mt-0.5" />
                  <span>
                    Privacy scope: Clearing or deleting contact memories deletes ONLY extracted memory records for this contact. Existing conversation history in Firestore remains preserved unless cleared separately from AI Assistant.
                  </span>
                </div>

                {/* AI Memory Extraction Box */}
                <div className="pt-1 space-y-3">
                  <div className="flex flex-col sm:flex-row sm:items-center justify-between gap-2">
                    <div>
                      <h4 className="text-xs font-semibold uppercase tracking-wider lux-muted">
                        AI Memory Extraction (Structured Gemini Analysis)
                      </h4>
                      <p className="text-xs lux-muted mt-0.5">
                        Analyzes either a pasted conversation excerpt below or your recent AI Assistant history to propose non-sensitive facts. Sensitive credentials, medical records, and uncertain guesses are filtered automatically.
                      </p>
                    </div>
                    <button
                      type="button"
                      disabled={
                        extracting ||
                        status.emergencyPause ||
                        !selectedContact.memoryEnabled ||
                        (!safeTrim(customSnippet) && !hasConversationEvents)
                      }
                      onClick={() => void handleRunExtraction()}
                      className="lux-btn-primary inline-flex items-center gap-1.5 h-9 px-4 rounded-lg text-xs font-semibold disabled:opacity-40 whitespace-nowrap shrink-0"
                    >
                      {extracting ? (
                        <Loader2 className="h-3.5 w-3.5 animate-spin" />
                      ) : (
                        <Sparkles className="h-3.5 w-3.5" />
                      )}
                      <span>{extracting ? 'Extracting...' : 'Extract Memory Candidates'}</span>
                    </button>
                  </div>

                  <textarea
                    rows={2}
                    maxLength={1200}
                    value={customSnippet}
                    onChange={(e) => setCustomSnippet(e.target.value)}
                    disabled={!selectedContact.memoryEnabled || status.emergencyPause}
                    placeholder={`Optional excerpt about ${selectedContact.displayName} (English, Urdu, or Roman Urdu) — leave blank to analyze recent chat history...`}
                    className="w-full rounded-lg lux-input px-3 py-2 text-xs resize-none disabled:opacity-50"
                  />

                  {extractionReport && (
                    <p
                      className="text-xs font-mono"
                      style={{ color: 'var(--lux-success)' }}
                    >
                      {extractionReport}
                    </p>
                  )}
                </div>
              </div>

              {/* Search, Category Filter & Add Manual Memory Bar */}
              <div className="lux-card p-4 space-y-4">
                <div className="flex flex-col sm:flex-row sm:items-center justify-between gap-3">
                  <div className="relative flex-1">
                    <Search className="h-4 w-4 lux-muted absolute left-3 top-1/2 -translate-y-1/2 pointer-events-none" />
                    <input
                      type="search"
                      value={memorySearch}
                      onChange={(e) => setMemorySearch(e.target.value)}
                      placeholder={`Keyword search within ${selectedContact.displayName}'s memories...`}
                      className="w-full h-10 pl-9 pr-3 rounded-lg lux-input text-sm"
                    />
                  </div>
                  <button
                    type="button"
                    disabled={status.emergencyPause || !selectedContact.memoryEnabled}
                    onClick={() => setShowAddMemory((v) => !v)}
                    className="lux-btn-secondary inline-flex items-center justify-center gap-1.5 h-10 px-4 rounded-lg text-xs font-medium disabled:opacity-40 whitespace-nowrap shrink-0"
                  >
                    <Plus className="h-4 w-4" />
                    <span>Add Memory</span>
                  </button>
                </div>

                {/* Category Filter Tabs */}
                <div className="flex flex-wrap items-center gap-1.5">
                  <button
                    type="button"
                    onClick={() => setCategoryFilter('all')}
                    className={`px-3 py-1.5 rounded-lg text-xs font-medium transition-colors ${
                      categoryFilter === 'all'
                        ? 'lux-btn-primary font-semibold'
                        : 'lux-btn-secondary'
                    }`}
                  >
                    All ({selectedContactMemories.length})
                  </button>
                  <button
                    type="button"
                    onClick={() => setCategoryFilter('review')}
                    className={`px-3 py-1.5 rounded-lg text-xs font-medium transition-colors ${
                      categoryFilter === 'review'
                        ? 'lux-alert-warning font-semibold'
                        : 'lux-btn-secondary'
                    }`}
                    style={
                      categoryFilter === 'review'
                        ? { color: 'var(--lux-warning)', borderColor: 'var(--lux-warning)' }
                        : undefined
                    }
                  >
                    Needs Review (
                    {
                      selectedContactMemories.filter(
                        (m) => m.status === 'proposed' || m.status === 'conflicted',
                      ).length
                    }
                    )
                  </button>
                  {MEMORY_CATEGORY_META.map((cat) => (
                    <button
                      key={cat.id}
                      type="button"
                      onClick={() => setCategoryFilter(cat.id)}
                      className={`px-3 py-1.5 rounded-lg text-xs font-medium transition-colors ${
                        categoryFilter === cat.id
                          ? 'lux-nav-active lux-accent border'
                          : 'lux-btn-secondary'
                      }`}
                    >
                      {cat.label}
                    </button>
                  ))}
                </div>

                {/* Manual Add Memory Form */}
                {showAddMemory && (
                  <form
                    onSubmit={handleAddMemorySubmit}
                    className="rounded-lg border lux-border lux-surface-elevated p-4 space-y-3"
                  >
                    <h4 className="text-xs font-semibold uppercase tracking-wider lux-muted">
                      Add Verified Memory for {selectedContact.displayName}
                    </h4>
                    <div className="grid grid-cols-1 sm:grid-cols-3 gap-3">
                      <div>
                        <label
                          htmlFor="mem-cat"
                          className="block text-xs font-medium lux-muted mb-1"
                        >
                          Category
                        </label>
                        <select
                          id="mem-cat"
                          value={memCategory}
                          onChange={(e) => setMemCategory(e.target.value as MemoryCategory)}
                          className="w-full h-9 px-2.5 rounded-lg lux-input text-xs"
                        >
                          {MEMORY_CATEGORY_META.map((c) => (
                            <option key={c.id} value={c.id}>
                              {c.label}
                            </option>
                          ))}
                        </select>
                      </div>
                      <div>
                        <label
                          htmlFor="mem-imp"
                          className="block text-xs font-medium lux-muted mb-1"
                        >
                          Importance
                        </label>
                        <select
                          id="mem-imp"
                          value={memImportance}
                          onChange={(e) => setMemImportance(e.target.value as MemoryImportance)}
                          className="w-full h-9 px-2.5 rounded-lg lux-input text-xs capitalize"
                        >
                          <option value="low">Low</option>
                          <option value="medium">Medium</option>
                          <option value="high">High</option>
                        </select>
                      </div>
                      <div>
                        <label
                          htmlFor="mem-exp"
                          className="block text-xs font-medium lux-muted mb-1"
                        >
                          Optional Expiration
                        </label>
                        <input
                          id="mem-exp"
                          type="date"
                          value={memExpiration}
                          onChange={(e) => setMemExpiration(e.target.value)}
                          className="w-full h-9 px-2.5 rounded-lg lux-input text-xs"
                        />
                      </div>
                    </div>

                    <div>
                      <label
                        htmlFor="mem-title"
                        className="block text-xs font-medium lux-muted mb-1"
                      >
                        Title (English, Urdu, or Roman Urdu)
                      </label>
                      <input
                        id="mem-title"
                        type="text"
                        required
                        maxLength={140}
                        value={memTitle}
                        onChange={(e) => setMemTitle(e.target.value)}
                        placeholder="e.g. Preferred meeting time"
                        className="w-full h-9 px-3 rounded-lg lux-input text-sm"
                      />
                    </div>

                    <div>
                      <label
                        htmlFor="mem-content"
                        className="block text-xs font-medium lux-muted mb-1"
                      >
                        Factual Memory Detail
                      </label>
                      <textarea
                        id="mem-content"
                        rows={2}
                        required
                        maxLength={600}
                        value={memContent}
                        onChange={(e) => setMemContent(e.target.value)}
                        placeholder="e.g. Prefers Roman Urdu updates after 5 PM on weekdays."
                        className="w-full px-3 py-2 rounded-lg lux-input text-sm resize-none"
                      />
                    </div>

                    <div className="flex items-center justify-end gap-2">
                      <button
                        type="button"
                        onClick={() => setShowAddMemory(false)}
                        className="lux-btn-secondary h-9 px-3.5 rounded-lg text-xs font-medium"
                      >
                        Cancel
                      </button>
                      <button
                        type="submit"
                        disabled={savingMemory || !safeTrim(memTitle) || !safeTrim(memContent)}
                        className="lux-btn-primary h-9 px-4 rounded-lg text-xs font-semibold disabled:opacity-50"
                      >
                        {savingMemory ? 'Validating...' : 'Validate & Save Memory'}
                      </button>
                    </div>
                  </form>
                )}

                {/* Memory List */}
                {filteredMemories.length === 0 ? (
                  <div className="py-8 text-center text-sm lux-muted">
                    {selectedContactMemories.length === 0
                      ? `No memory entries stored yet for ${selectedContact.displayName}.`
                      : 'No memory entries match your current keyword or category filter.'}
                  </div>
                ) : (
                  <div className="space-y-3">
                    {filteredMemories.map((mem) => {
                      const conflictTarget = findConflictingMemory(mem.conflictWithMemoryId);
                      const isEditing = editingMemoryId === mem.id;
                      const isBusy = busyMemoryId === mem.id;

                      return (
                        <article
                          key={mem.id}
                          className="rounded-lg border lux-border p-4 space-y-2.5 lux-surface-elevated"
                        >
                          {isEditing ? (
                            <div className="space-y-2.5">
                              <div className="grid grid-cols-1 sm:grid-cols-2 gap-2.5">
                                <select
                                  value={editCategory}
                                  onChange={(e) =>
                                    setEditCategory(e.target.value as MemoryCategory)
                                  }
                                  className="h-9 px-2.5 rounded-lg lux-input text-xs"
                                >
                                  {MEMORY_CATEGORY_META.map((c) => (
                                    <option key={c.id} value={c.id}>
                                      {c.label}
                                    </option>
                                  ))}
                                </select>
                                <select
                                  value={editImportance}
                                  onChange={(e) =>
                                    setEditImportance(e.target.value as MemoryImportance)
                                  }
                                  className="h-9 px-2.5 rounded-lg lux-input text-xs capitalize"
                                >
                                  <option value="low">Low importance</option>
                                  <option value="medium">Medium importance</option>
                                  <option value="high">High importance</option>
                                </select>
                              </div>
                              <input
                                type="text"
                                maxLength={140}
                                value={editTitle}
                                onChange={(e) => setEditTitle(e.target.value)}
                                className="w-full h-9 px-3 rounded-lg lux-input text-sm"
                              />
                              <textarea
                                rows={2}
                                maxLength={600}
                                value={editContent}
                                onChange={(e) => setEditContent(e.target.value)}
                                className="w-full px-3 py-2 rounded-lg lux-input text-sm resize-none"
                              />
                              <div className="flex items-center justify-end gap-2">
                                <button
                                  type="button"
                                  onClick={() => setEditingMemoryId(null)}
                                  className="lux-btn-secondary h-8 px-3 rounded-lg text-xs"
                                >
                                  Cancel
                                </button>
                                <button
                                  type="button"
                                  disabled={isBusy}
                                  onClick={() => void handleSaveEdit(mem)}
                                  className="lux-btn-primary h-8 px-3 rounded-lg text-xs font-semibold disabled:opacity-50"
                                >
                                  {isBusy ? 'Saving...' : 'Save Changes'}
                                </button>
                              </div>
                            </div>
                          ) : (
                            <>
                              <div className="flex flex-wrap items-center justify-between gap-2">
                                <div className="flex flex-wrap items-center gap-x-2 gap-y-1 text-xs">
                                  <span className="font-medium lux-text">
                                    {getCategoryLabel(mem.category)}
                                  </span>
                                  <span aria-hidden="true" className="lux-muted opacity-60">
                                    ·
                                  </span>
                                  <span
                                    className="font-medium capitalize"
                                    style={{ color: getStatusColorVar(mem.status) }}
                                  >
                                    {mem.status}
                                  </span>
                                  <span aria-hidden="true" className="lux-muted opacity-60">
                                    ·
                                  </span>
                                  <span className="font-mono tabular-nums lux-muted capitalize">
                                    {mem.importance} · {Math.round(mem.confidence * 100)}%
                                  </span>
                                </div>

                                <div className="flex items-center gap-2 text-xs">
                                  <button
                                    type="button"
                                    onClick={() => startEditingMemory(mem)}
                                    className="inline-flex items-center gap-1 lux-muted hover:text-[var(--lux-text)]"
                                  >
                                    <Edit3 className="h-3.5 w-3.5" />
                                    <span>Edit</span>
                                  </button>
                                  <button
                                    type="button"
                                    disabled={isBusy}
                                    onClick={async () => {
                                      setBusyMemoryId(mem.id);
                                      try {
                                        await onDeleteMemory(mem.id);
                                      } finally {
                                        setBusyMemoryId(null);
                                      }
                                    }}
                                    className="inline-flex items-center gap-1 disabled:opacity-40"
                                    style={{ color: 'var(--lux-danger)' }}
                                  >
                                    <Trash2 className="h-3.5 w-3.5" />
                                    <span>Delete</span>
                                  </button>
                                </div>
                              </div>

                              <div>
                                <h4 className="font-medium text-sm lux-text">
                                  {mem.memoryTitle}
                                </h4>
                                <p className="text-sm lux-muted mt-0.5 leading-relaxed">
                                  {mem.memoryContent}
                                </p>
                              </div>

                              {conflictTarget && (
                                <div className="rounded-lg lux-alert-warning p-2.5 text-xs flex items-start gap-2">
                                  <AlertTriangle
                                    className="h-4 w-4 shrink-0 mt-0.5"
                                    style={{ color: 'var(--lux-warning)' }}
                                  />
                                  <div>
                                    <p className="font-medium" style={{ color: 'var(--lux-warning)' }}>
                                      Conflict detected with existing memory (preserved for review):
                                    </p>
                                    <p className="mt-0.5 lux-text">
                                      &ldquo;{conflictTarget.memoryTitle}:{' '}
                                      {conflictTarget.memoryContent}&rdquo;
                                    </p>
                                  </div>
                                </div>
                              )}

                              <div className="flex flex-wrap items-center justify-between gap-3 pt-1 text-[11px] font-mono tabular-nums lux-muted">
                                <div className="flex flex-wrap items-center gap-3">
                                  <span>
                                    Sources: {mem.sourceEventIds.length > 0 ? mem.sourceEventIds.join(', ') : 'Manual entry'}
                                  </span>
                                  {mem.lastUsedAt && (
                                    <span className="inline-flex items-center gap-1">
                                      <Clock className="h-3 w-3" />
                                      Last used {formatDateTime(mem.lastUsedAt)}
                                    </span>
                                  )}
                                  {mem.expirationAt && (
                                    <span>Expires {formatDateTime(mem.expirationAt)}</span>
                                  )}
                                </div>

                                {(mem.status === 'proposed' || mem.status === 'conflicted') && (
                                  <div className="flex flex-wrap items-center gap-1.5 font-sans">
                                    <button
                                      type="button"
                                      disabled={isBusy}
                                      onClick={async () => {
                                        setBusyMemoryId(mem.id);
                                        try {
                                          await onResolveMemory(mem.id, 'approve');
                                        } finally {
                                          setBusyMemoryId(null);
                                        }
                                      }}
                                      className="lux-btn-success inline-flex items-center gap-1 h-7 px-2.5 rounded-md text-xs font-medium disabled:opacity-50"
                                    >
                                      <CheckCircle2 className="h-3 w-3" />
                                      <span>Approve</span>
                                    </button>
                                    <button
                                      type="button"
                                      disabled={isBusy}
                                      onClick={async () => {
                                        setBusyMemoryId(mem.id);
                                        try {
                                          await onResolveMemory(mem.id, 'reject');
                                        } finally {
                                          setBusyMemoryId(null);
                                        }
                                      }}
                                      className="lux-btn-secondary inline-flex items-center gap-1 h-7 px-2.5 rounded-md text-xs font-medium disabled:opacity-50"
                                    >
                                      <XCircle className="h-3 w-3" />
                                      <span>Reject</span>
                                    </button>
                                    {conflictTarget && (
                                      <button
                                        type="button"
                                        disabled={isBusy}
                                        onClick={async () => {
                                          setBusyMemoryId(mem.id);
                                          try {
                                            await onResolveMemory(conflictTarget.id, 'outdated');
                                            await onResolveMemory(mem.id, 'approve');
                                          } finally {
                                            setBusyMemoryId(null);
                                          }
                                        }}
                                        className="lux-alert-warning h-7 px-2.5 rounded-md text-xs font-medium hover:opacity-90 disabled:opacity-50"
                                        style={{ color: 'var(--lux-warning)' }}
                                      >
                                        Replace Older
                                      </button>
                                    )}
                                  </div>
                                )}
                              </div>
                            </>
                          )}
                        </article>
                      );
                    })}
                  </div>
                )}
              </div>
            </>
          )}
        </section>
      </div>
    </div>
  );
}

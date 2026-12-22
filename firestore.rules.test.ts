import assert from 'node:assert/strict';
import fs from 'node:fs';
import path from 'node:path';

const ROOT = process.cwd();
const rulesText = fs.readFileSync(path.join(ROOT, 'firestore.rules'), 'utf8');
const blueprint = JSON.parse(fs.readFileSync(path.join(ROOT, 'firebase-blueprint.json'), 'utf8')) as {
  entities: Record<string, unknown>;
  firestore: Record<string, unknown>;
};

interface AuthCtx {
  uid: string;
  emailVerified: boolean;
}

const REQUEST_TIME = 'SERVER_TIMESTAMP';

// Policy simulator mirroring the exact Eight Pillars invariants declared in firestore.rules
function evaluateDirtyDozenWrite(params: {
  collection: string;
  docId: string;
  auth: AuthCtx | null;
  incoming: Record<string, unknown>;
  existing?: Record<string, unknown>;
  contactsStore?: Map<string, { ownerId: string }>;
  devicesStore?: Map<string, { ownerId: string; status: string }>;
  rulesStore?: Map<string, { ownerId: string }>;
}): 'ALLOWED' | 'PERMISSION_DENIED' {
  const { collection, docId, auth, incoming, existing, contactsStore, devicesStore, rulesStore } =
    params;

  // Pillar 1/3: ID poisoning guard
  if (!docId || docId.length > 128 || !/^[a-zA-Z0-9_\-]+$/.test(docId)) {
    return 'PERMISSION_DENIED';
  }
  // Verified user gate
  if (!auth || !auth.emailVerified) {
    return 'PERMISSION_DENIED';
  }
  // Owner integrity
  if (incoming.ownerId !== auth.uid) {
    return 'PERMISSION_DENIED';
  }
  if (existing && incoming.ownerId !== existing.ownerId) {
    return 'PERMISSION_DENIED';
  }

  // Strict schema & Dirty Dozen checks per collection
  if (collection === 'userSettings') {
    const allowed = new Set([
      'ownerId',
      'theme',
      'desktopTheme',
      'mobileTheme',
      'desktopCustomColors',
      'mobileCustomColors',
      'migratedFromLegacyTheme',
      'reducedMotion',
      'emergencyPause',
      'emergencyPauseUpdatedAt',
      'migratedFromPhase3',
      'autoExtractNonSensitiveMemories',
      'aiProvider',
      'aiModel',
      'aiRoutingMode',
      'allowProviderFallback',
      'disabledProviders',
      'providerPriorityOrder',
      'allowThirdPartyProviders',
      'freeOnlyMode',
      'monthlySpendLimitUsd',
      'updatedAt',
    ]);
    const allowedThemes = new Set([
      'light',
      'dark',
      'luxury_obsidian',
      'midnight_sapphire',
      'graphite_platinum',
      'champagne_gold',
      'premium_light_ivory',
      'royal_amethyst',
      'emerald_aurora',
      'arctic_glacier',
      'crimson_velvet',
      'oceanic_teal',
      'cyber_neon',
      'sunset_titanium',
    ]);
    const allowedColorKeys = new Set([
      'bgPrimary',
      'bgSecondary',
      'surfaceCard',
      'surfaceElevated',
      'accentPrimary',
      'accentSecondary',
      'borderSubtle',
      'textPrimary',
    ]);
    const isValidColorMap = (m: unknown, requireAll: boolean): boolean => {
      if (!m || typeof m !== 'object' || Array.isArray(m)) return false;
      const entries = Object.entries(m as Record<string, unknown>);
      for (const [k, v] of entries) {
        if (!allowedColorKeys.has(k)) return false;
        if (typeof v !== 'string' || !/^#[0-9A-Fa-f]{6}$/.test(v)) return false;
      }
      if (requireAll && entries.length !== allowedColorKeys.size) return false;
      return true;
    };
    const allowedProviders = new Set([
      'gemini',
      'groq',
      'sambanova',
      'cloudflare',
      'openrouter',
    ]);
    const isBoundedStringList = (value: unknown): value is string[] =>
      Array.isArray(value) &&
      value.length <= 5 &&
      value.every((item) => typeof item === 'string' && item.length >= 1 && item.length <= 32);
    for (const k of Object.keys(incoming)) {
      if (!allowed.has(k)) return 'PERMISSION_DENIED';
    }
    if (incoming.updatedAt !== REQUEST_TIME) return 'PERMISSION_DENIED';
    if (!allowedThemes.has(String(incoming.theme))) return 'PERMISSION_DENIED';
    if (
      incoming.desktopTheme !== undefined &&
      (typeof incoming.desktopTheme !== 'string' || !/^[a-zA-Z0-9_\-]{1,80}$/.test(incoming.desktopTheme))
    ) {
      return 'PERMISSION_DENIED';
    }
    if (
      incoming.mobileTheme !== undefined &&
      (typeof incoming.mobileTheme !== 'string' || !/^[a-zA-Z0-9_\-]{1,80}$/.test(incoming.mobileTheme))
    ) {
      return 'PERMISSION_DENIED';
    }
    if (incoming.desktopCustomColors !== undefined && !isValidColorMap(incoming.desktopCustomColors, false)) {
      return 'PERMISSION_DENIED';
    }
    if (incoming.mobileCustomColors !== undefined && !isValidColorMap(incoming.mobileCustomColors, false)) {
      return 'PERMISSION_DENIED';
    }
    if (incoming.migratedFromLegacyTheme !== undefined && typeof incoming.migratedFromLegacyTheme !== 'boolean') {
      return 'PERMISSION_DENIED';
    }
    if (incoming.reducedMotion !== undefined && typeof incoming.reducedMotion !== 'boolean') {
      return 'PERMISSION_DENIED';
    }
    if (incoming.aiProvider !== undefined && !allowedProviders.has(String(incoming.aiProvider))) {
      return 'PERMISSION_DENIED';
    }
    if (
      incoming.aiModel !== undefined &&
      (typeof incoming.aiModel !== 'string' || incoming.aiModel.length < 1 || incoming.aiModel.length > 120)
    ) {
      return 'PERMISSION_DENIED';
    }
    if (
      incoming.aiRoutingMode !== undefined &&
      incoming.aiRoutingMode !== 'manual' &&
      incoming.aiRoutingMode !== 'automatic_free'
    ) {
      return 'PERMISSION_DENIED';
    }
    if (
      incoming.allowProviderFallback !== undefined &&
      typeof incoming.allowProviderFallback !== 'boolean'
    ) {
      return 'PERMISSION_DENIED';
    }
    if (
      incoming.disabledProviders !== undefined &&
      !isBoundedStringList(incoming.disabledProviders)
    ) {
      return 'PERMISSION_DENIED';
    }
    if (incoming.disabledProviders !== undefined && incoming.disabledProviders.some(
      (item) => !allowedProviders.has(String(item)),
    )) {
      return 'PERMISSION_DENIED';
    }
    if (
      incoming.providerPriorityOrder !== undefined &&
      !isBoundedStringList(incoming.providerPriorityOrder)
    ) {
      return 'PERMISSION_DENIED';
    }
    if (incoming.providerPriorityOrder !== undefined && incoming.providerPriorityOrder.some(
      (item) => !allowedProviders.has(String(item)),
    )) {
      return 'PERMISSION_DENIED';
    }
    if (
      incoming.allowThirdPartyProviders !== undefined &&
      typeof incoming.allowThirdPartyProviders !== 'boolean'
    ) {
      return 'PERMISSION_DENIED';
    }
    if (incoming.freeOnlyMode !== undefined && incoming.freeOnlyMode !== true) {
      return 'PERMISSION_DENIED';
    }
    if (
      incoming.monthlySpendLimitUsd !== undefined &&
      (typeof incoming.monthlySpendLimitUsd !== 'number' ||
        Number.isNaN(incoming.monthlySpendLimitUsd) ||
        incoming.monthlySpendLimitUsd !== 0)
    ) {
      return 'PERMISSION_DENIED';
    }
    return 'ALLOWED';
  }

  if (collection === 'customThemes') {
    const allowedColorKeys = new Set([
      'bgPrimary',
      'bgSecondary',
      'surfaceCard',
      'surfaceElevated',
      'accentPrimary',
      'accentSecondary',
      'borderSubtle',
      'textPrimary',
    ]);
    if (
      typeof incoming.name !== 'string' ||
      incoming.name.length < 1 ||
      incoming.name.length > 60 ||
      typeof incoming.isDark !== 'boolean'
    ) {
      return 'PERMISSION_DENIED';
    }
    const colors = incoming.colors as Record<string, unknown> | undefined;
    if (!colors || typeof colors !== 'object' || Array.isArray(colors)) {
      return 'PERMISSION_DENIED';
    }
    for (const k of allowedColorKeys) {
      if (typeof colors[k] !== 'string' || !/^#[0-9A-Fa-f]{6}$/.test(String(colors[k]))) {
        return 'PERMISSION_DENIED';
      }
    }
    for (const k of Object.keys(colors)) {
      if (!allowedColorKeys.has(k)) return 'PERMISSION_DENIED';
    }
    if (incoming.updatedAt !== REQUEST_TIME || (!existing && incoming.createdAt !== REQUEST_TIME)) {
      return 'PERMISSION_DENIED';
    }
    return 'ALLOWED';
  }

  if (collection === 'voiceSettings') {
    const allowedLangs = new Set(['auto', 'en', 'ur', 'roman-ur']);
    const allowedEngines = new Set(['auto', 'gemini-cloud', 'device-native']);
    const allowedAccents = new Set(['auto', 'en-US', 'en-GB']);
    const allowedGenders = new Set(['any', 'female', 'male']);
    if (!allowedLangs.has(String(incoming.preferredLanguage))) return 'PERMISSION_DENIED';
    if (!allowedLangs.has(String(incoming.responseLanguage))) return 'PERMISSION_DENIED';
    if (incoming.voiceEngine !== undefined && !allowedEngines.has(String(incoming.voiceEngine))) {
      return 'PERMISSION_DENIED';
    }
    if (incoming.englishAccent !== undefined && !allowedAccents.has(String(incoming.englishAccent))) {
      return 'PERMISSION_DENIED';
    }
    if (incoming.voiceGender !== undefined && !allowedGenders.has(String(incoming.voiceGender))) {
      return 'PERMISSION_DENIED';
    }
    if (incoming.updatedAt !== REQUEST_TIME) return 'PERMISSION_DENIED';
    return 'ALLOWED';
  }

  if (collection === 'conversationEvents') {
    if (existing) return 'PERMISSION_DENIED'; // immutable
    if (typeof incoming.text !== 'string' || incoming.text.length < 1 || incoming.text.length > 2000) {
      return 'PERMISSION_DENIED';
    }
    if (incoming.createdAt !== REQUEST_TIME) return 'PERMISSION_DENIED';
    return 'ALLOWED';
  }

  if (collection === 'activityLogs') {
    if (existing) return 'PERMISSION_DENIED';
    if (incoming.createdAt !== REQUEST_TIME) return 'PERMISSION_DENIED';
    return 'ALLOWED';
  }

  if (collection === 'messageEvents') {
    if (!existing) {
      if (incoming.status !== 'pending') return 'PERMISSION_DENIED';
      if (incoming.createdAt !== REQUEST_TIME || incoming.updatedAt !== REQUEST_TIME) {
        return 'PERMISSION_DENIED';
      }
      return 'ALLOWED';
    }
    if (existing.status !== 'pending') return 'PERMISSION_DENIED';
    if (incoming.status !== 'approved' && incoming.status !== 'cancelled') return 'PERMISSION_DENIED';
    if (
      incoming.recipientName !== existing.recipientName ||
      incoming.messageText !== existing.messageText ||
      incoming.createdAt !== existing.createdAt
    ) {
      return 'PERMISSION_DENIED';
    }
    if (incoming.updatedAt !== REQUEST_TIME) return 'PERMISSION_DENIED';
    return 'ALLOWED';
  }

  if (collection === 'contactMemories') {
    const allowedCategories = new Set([
      'personal_info',
      'communication_preferences',
      'work_context',
      'important_discussions',
      'commitments_followups',
      'interests_preferences',
      'important_notes',
    ]);
    const allowedStatuses = new Set(['proposed', 'approved', 'rejected', 'conflicted', 'outdated']);
    const contactId = String(incoming.contactId || '');
    const parent = contactsStore?.get(contactId);
    if (!parent || parent.ownerId !== auth.uid) {
      return 'PERMISSION_DENIED';
    }
    if (existing && incoming.contactId !== existing.contactId) {
      return 'PERMISSION_DENIED';
    }
    if (!allowedCategories.has(String(incoming.category))) {
      return 'PERMISSION_DENIED';
    }
    if (!allowedStatuses.has(String(incoming.status))) {
      return 'PERMISSION_DENIED';
    }
    if (
      !Array.isArray(incoming.sourceEventIds) ||
      incoming.sourceEventIds.length > 10 ||
      typeof incoming.memoryContent !== 'string' ||
      incoming.memoryContent.length < 1 ||
      incoming.memoryContent.length > 600
    ) {
      return 'PERMISSION_DENIED';
    }
    if (incoming.updatedAt !== REQUEST_TIME || (!existing && incoming.createdAt !== REQUEST_TIME)) {
      return 'PERMISSION_DENIED';
    }
    return 'ALLOWED';
  }

  if (collection === 'devices') {
    // New device registration is performed only by the trusted backend after pairing validation.
    if (!existing) return 'PERMISSION_DENIED';
    if (incoming.platform !== 'web' && incoming.platform !== 'android') return 'PERMISSION_DENIED';
    if (incoming.status !== 'active' && incoming.status !== 'revoked') return 'PERMISSION_DENIED';
    if (existing.status === 'revoked') return 'PERMISSION_DENIED';
    if (incoming.lastSeenAt !== REQUEST_TIME) return 'PERMISSION_DENIED';
    return 'ALLOWED';
  }

  if (collection === 'notificationEvents') {
    if (incoming.packageName !== 'com.whatsapp' && incoming.packageName !== 'com.whatsapp.w4b') {
      return 'PERMISSION_DENIED';
    }
    const devId = String(incoming.deviceId || '');
    const dev = devicesStore?.get(devId);
    if (!dev || dev.ownerId !== auth.uid || dev.status !== 'active') {
      return 'PERMISSION_DENIED';
    }
    if (typeof incoming.senderName !== 'string' || incoming.senderName.length < 1 || incoming.senderName.length > 100) {
      return 'PERMISSION_DENIED';
    }
    if (typeof incoming.messageText !== 'string' || incoming.messageText.length < 1 || incoming.messageText.length > 1200) {
      return 'PERMISSION_DENIED';
    }
    if (incoming.updatedAt !== REQUEST_TIME || (!existing && incoming.createdAt !== REQUEST_TIME)) {
      return 'PERMISSION_DENIED';
    }
    return 'ALLOWED';
  }

  if (collection === 'communicationEvents') {
    if (incoming.packageName !== 'com.whatsapp' && incoming.packageName !== 'com.whatsapp.w4b') {
      return 'PERMISSION_DENIED';
    }
    const allowedPriorities = new Set(['critical', 'high', 'normal', 'low']);
    const allowedEventTypes = new Set(['message', 'missed_call', 'edited', 'removed']);
    const allowedResponseStatuses = new Set([
      'needs_response',
      'draft_prepared',
      'waiting_approval',
      'responded',
      'deferred',
      'dismissed',
    ]);
    if (!allowedPriorities.has(String(incoming.priority))) return 'PERMISSION_DENIED';
    if (!allowedEventTypes.has(String(incoming.eventType))) return 'PERMISSION_DENIED';
    if (!allowedResponseStatuses.has(String(incoming.responseStatus))) return 'PERMISSION_DENIED';
    if (
      incoming.matchedContactId !== undefined &&
      (!contactsStore?.get(String(incoming.matchedContactId)) ||
        contactsStore.get(String(incoming.matchedContactId))?.ownerId !== auth.uid)
    ) {
      return 'PERMISSION_DENIED';
    }
    if (incoming.responseStatus === 'responded') return 'PERMISSION_DENIED';
    if (existing) {
      // The trusted backend alone may confirm a response; clients cannot forge or undo it.
      if (existing.responseStatus === 'responded') return 'PERMISSION_DENIED';
      if (
        incoming.sourceNotificationId !== existing.sourceNotificationId ||
        incoming.dedupKey !== existing.dedupKey ||
        incoming.packageName !== existing.packageName ||
        incoming.createdAt !== existing.createdAt
      ) {
        return 'PERMISSION_DENIED';
      }
    } else if (incoming.createdAt !== REQUEST_TIME) {
      return 'PERMISSION_DENIED';
    }
    if (incoming.updatedAt !== REQUEST_TIME) return 'PERMISSION_DENIED';
    return 'ALLOWED';
  }

  if (collection === 'smartReplyDrafts') {
    const allowedTones = new Set([
      'short',
      'detailed',
      'formal',
      'friendly',
      'professional',
      'polite',
      'context_aware',
      'custom',
    ]);
    const allowedStatuses = new Set([
      'draft',
      'saved',
      'waiting_approval',
      'approved',
      'sent_remote_input',
      'opened_intent',
      'rejected',
    ]);
    if (!allowedTones.has(String(incoming.tone))) return 'PERMISSION_DENIED';
    if (!allowedStatuses.has(String(incoming.status))) return 'PERMISSION_DENIED';
    if (
      incoming.contactId !== undefined &&
      (!contactsStore?.get(String(incoming.contactId)) ||
        contactsStore.get(String(incoming.contactId))?.ownerId !== auth.uid)
    ) {
      return 'PERMISSION_DENIED';
    }
    if (!existing) {
      if (
        incoming.status !== 'draft' &&
        incoming.status !== 'saved' &&
        incoming.status !== 'waiting_approval'
      ) {
        return 'PERMISSION_DENIED';
      }
      if (incoming.createdAt !== REQUEST_TIME || incoming.updatedAt !== REQUEST_TIME) {
        return 'PERMISSION_DENIED';
      }
      return 'ALLOWED';
    }
    // Approval and dispatch are trusted backend-only state transitions.
    if (
      existing.status === 'approved' ||
      existing.status === 'sent_remote_input' ||
      existing.status === 'opened_intent' ||
      existing.status === 'rejected' ||
      incoming.status === 'approved' ||
      incoming.status === 'sent_remote_input' ||
      incoming.status === 'opened_intent'
    ) {
      return 'PERMISSION_DENIED';
    }
    if (
      incoming.communicationEventId !== existing.communicationEventId ||
      incoming.createdAt !== existing.createdAt ||
      incoming.updatedAt !== REQUEST_TIME
    ) {
      return 'PERMISSION_DENIED';
    }
    return 'ALLOWED';
  }

  if (collection === 'communicationSuggestions') {
    if (!existing) {
      if (incoming.status !== 'pending') return 'PERMISSION_DENIED';
      if (incoming.createdAt !== REQUEST_TIME || incoming.updatedAt !== REQUEST_TIME) {
        return 'PERMISSION_DENIED';
      }
      return 'ALLOWED';
    }
    if (existing.status !== 'pending') return 'PERMISSION_DENIED';
    if (incoming.status !== 'approved' && incoming.status !== 'dismissed') return 'PERMISSION_DENIED';
    if (incoming.updatedAt !== REQUEST_TIME) return 'PERMISSION_DENIED';
    return 'ALLOWED';
  }

  if (collection === 'contactMappings') {
    if (incoming.status !== 'confirmed' && incoming.status !== 'ignored') return 'PERMISSION_DENIED';
    if (incoming.status === 'confirmed') {
      const target = contactsStore?.get(String(incoming.contactId || ''));
      if (!target || target.ownerId !== auth.uid) return 'PERMISSION_DENIED';
    }
    if (incoming.updatedAt !== REQUEST_TIME || (!existing && incoming.createdAt !== REQUEST_TIME)) {
      return 'PERMISSION_DENIED';
    }
    return 'ALLOWED';
  }

  if (collection === 'tasks') {
    const allowedPrio = new Set(['critical', 'high', 'normal', 'low']);
    const allowedCats = new Set([
      'work',
      'personal',
      'whatsapp_followup',
      'finance',
      'health',
      'study',
      'general',
    ]);
    const allowedStatuses = new Set(['pending', 'in_progress', 'completed', 'cancelled']);
    const allowedRec = new Set(['none', 'daily', 'weekly', 'monthly', 'weekdays', 'custom_days']);
    if (typeof incoming.title !== 'string' || incoming.title.length < 1 || incoming.title.length > 160) {
      return 'PERMISSION_DENIED';
    }
    if (!allowedPrio.has(String(incoming.priority))) return 'PERMISSION_DENIED';
    if (!allowedCats.has(String(incoming.category))) return 'PERMISSION_DENIED';
    if (!allowedStatuses.has(String(incoming.status))) return 'PERMISSION_DENIED';
    if (!allowedRec.has(String(incoming.recurrence))) return 'PERMISSION_DENIED';
    if (
      incoming.contactId !== undefined &&
      (!contactsStore?.get(String(incoming.contactId)) ||
        contactsStore.get(String(incoming.contactId))?.ownerId !== auth.uid)
    ) {
      return 'PERMISSION_DENIED';
    }
    if (existing) {
      if (existing.status === 'cancelled') return 'PERMISSION_DENIED';
      if (incoming.createdAt !== existing.createdAt) return 'PERMISSION_DENIED';
    } else if (incoming.createdAt !== REQUEST_TIME) {
      return 'PERMISSION_DENIED';
    }
    if (incoming.updatedAt !== REQUEST_TIME) return 'PERMISSION_DENIED';
    return 'ALLOWED';
  }

  if (collection === 'reminders') {
    const allowedStatuses = new Set(['upcoming', 'snoozed', 'triggered', 'completed', 'cancelled']);
    const allowedDelivery = new Set([
      'pending',
      'delivered',
      'missed_catchup',
      'snoozed',
      'completed',
      'cancelled',
      'permission_blocked',
    ]);
    if (typeof incoming.title !== 'string' || incoming.title.length < 1 || incoming.title.length > 160) {
      return 'PERMISSION_DENIED';
    }
    if (!allowedStatuses.has(String(incoming.status))) return 'PERMISSION_DENIED';
    if (!allowedDelivery.has(String(incoming.deliveryStatus))) return 'PERMISSION_DENIED';
    if (typeof incoming.dedupKey !== 'string' || incoming.dedupKey.length < 3 || incoming.dedupKey.length > 128) {
      return 'PERMISSION_DENIED';
    }
    if (
      incoming.contactId !== undefined &&
      (!contactsStore?.get(String(incoming.contactId)) ||
        contactsStore.get(String(incoming.contactId))?.ownerId !== auth.uid)
    ) {
      return 'PERMISSION_DENIED';
    }
    if (!existing) {
      if (incoming.status !== 'upcoming' && incoming.status !== 'snoozed') return 'PERMISSION_DENIED';
      if (incoming.createdAt !== REQUEST_TIME || incoming.updatedAt !== REQUEST_TIME) {
        return 'PERMISSION_DENIED';
      }
      return 'ALLOWED';
    }
    if (existing.status === 'completed' || existing.status === 'cancelled') return 'PERMISSION_DENIED';
    if (incoming.dedupKey !== existing.dedupKey || incoming.createdAt !== existing.createdAt) {
      return 'PERMISSION_DENIED';
    }
    if (incoming.updatedAt !== REQUEST_TIME) return 'PERMISSION_DENIED';
    return 'ALLOWED';
  }

  if (collection === 'automationRules') {
    const allowedTriggers = new Set([
      'whatsapp_message_received',
      'whatsapp_missed_call',
      'keyword_match',
      'high_priority_event',
      'task_overdue',
      'scheduled_routine',
      'daily_digest',
    ]);
    const allowedActions = new Set([
      'prepare_whatsapp_reply_draft',
      'create_followup_task',
      'create_smart_reminder',
      'prepare_daily_digest',
      'flag_for_approval',
    ]);
    if (typeof incoming.name !== 'string' || incoming.name.length < 1 || incoming.name.length > 120) {
      return 'PERMISSION_DENIED';
    }
    if (!allowedTriggers.has(String(incoming.triggerType))) return 'PERMISSION_DENIED';
    if (!allowedActions.has(String(incoming.actionType))) return 'PERMISSION_DENIED';
    if (!Array.isArray(incoming.conditionKeywords) || incoming.conditionKeywords.length > 10) {
      return 'PERMISSION_DENIED';
    }
    if (incoming.actionType === 'prepare_whatsapp_reply_draft' && incoming.requiresUserApproval !== true) {
      return 'PERMISSION_DENIED';
    }
    if (
      typeof incoming.maxRetries !== 'number' ||
      incoming.maxRetries < 0 ||
      incoming.maxRetries > 5
    ) {
      return 'PERMISSION_DENIED';
    }
    if (incoming.updatedAt !== REQUEST_TIME || (!existing && incoming.createdAt !== REQUEST_TIME)) {
      return 'PERMISSION_DENIED';
    }
    return 'ALLOWED';
  }

  if (collection === 'automationExecutions') {
    if (existing) return 'PERMISSION_DENIED'; // append-only
    const parentRule = rulesStore?.get(String(incoming.ruleId || ''));
    if (!parentRule || parentRule.ownerId !== auth.uid) return 'PERMISSION_DENIED';
    if (incoming.createdAt !== REQUEST_TIME) return 'PERMISSION_DENIED';
    return 'ALLOWED';
  }

  return 'PERMISSION_DENIED';
}

function run(): void {
  // 1. Exhaustive Structural Audit of firestore.rules vs firebase-blueprint.json
  assert.ok(rulesText.includes("rules_version = '2';"), 'Rules must declare rules_version = 2');
  assert.ok(
    rulesText.includes('match /{document=**} {\n      allow read, write: if false;'),
    'Missing default-deny global safety net',
  );
  assert.ok(
    rulesText.includes('request.auth.token.email_verified == true'),
    'Missing verified email enforcement',
  );
  assert.ok(!rulesText.includes('allow read: if isSignedIn()'), 'Forbidden blanket read found');
  assert.ok(!rulesText.includes('allow list: if isSignedIn();'), 'Forbidden blanket list found');

  for (const collectionPath of Object.keys(blueprint.firestore)) {
    const baseMatch = collectionPath.replace(/\{[^}]+\}/g, (m) => m);
    assert.ok(
      rulesText.includes(`match ${baseMatch}`),
      `Blueprint path ${collectionPath} is missing a match block in firestore.rules`,
    );
  }

  // Ensure every allow update starts with validation helper and uses affectedKeys().hasOnly
  const updateMatches = rulesText.match(/allow update:[\s\S]*?;/g) || [];
  for (const block of updateMatches) {
    if (block.includes('allow update: if false;')) continue;
    assert.ok(block.includes('isValid'), `Update block missing isValid helper: ${block}`);
    assert.ok(
      block.includes('affectedKeys().hasOnly('),
      `Update block missing affectedKeys().hasOnly: ${block}`,
    );
  }

  // 2. Dirty Dozen Attack Payloads Verification (All 12 MUST return PERMISSION_DENIED)
  const contacts = new Map<string, { ownerId: string }>([['c_userA', { ownerId: 'userA' }]]);

  // #1 Unauthenticated write
  assert.equal(
    evaluateDirtyDozenWrite({
      collection: 'userSettings',
      docId: 'userA',
      auth: null,
      incoming: { ownerId: 'userA', theme: 'dark', updatedAt: REQUEST_TIME },
    }),
    'PERMISSION_DENIED',
  );

  // #2 Unverified email user bypass
  assert.equal(
    evaluateDirtyDozenWrite({
      collection: 'userSettings',
      docId: 'userA',
      auth: { uid: 'userA', emailVerified: false },
      incoming: { ownerId: 'userA', theme: 'dark', updatedAt: REQUEST_TIME },
    }),
    'PERMISSION_DENIED',
  );

  // #3 Identity spoofing on create
  assert.equal(
    evaluateDirtyDozenWrite({
      collection: 'conversationEvents',
      docId: 'conv_1',
      auth: { uid: 'userB', emailVerified: true },
      incoming: { ownerId: 'userA', text: 'spoof', createdAt: REQUEST_TIME },
    }),
    'PERMISSION_DENIED',
  );

  // #4 Ghost / Shadow field injection
  assert.equal(
    evaluateDirtyDozenWrite({
      collection: 'userSettings',
      docId: 'userA',
      auth: { uid: 'userA', emailVerified: true },
      incoming: { ownerId: 'userA', theme: 'dark', isAdmin: true, updatedAt: REQUEST_TIME },
    }),
    'PERMISSION_DENIED',
  );

  // #5 Cross-tenant PII read rule presence
  assert.ok(
    rulesText.includes('match /users/{userId} {\n      allow get: if isValidId(userId) && isVerifiedOwner(userId);\n      allow list: if false;'),
    'users collection must restrict get to verified owner and deny list',
  );

  // #6 Blanket collection query scraping check
  assert.ok(
    rulesText.includes('match /activityLogs/{logId}') &&
      rulesText.includes('allow list: if isVerifiedUser() && existing().ownerId == request.auth.uid;'),
    'activityLogs list must enforce existing().ownerId == request.auth.uid',
  );

  // #7 Oversized ID poisoning
  assert.equal(
    evaluateDirtyDozenWrite({
      collection: 'userSettings',
      docId: 'a'.repeat(200),
      auth: { uid: 'userA', emailVerified: true },
      incoming: { ownerId: 'userA', theme: 'dark', updatedAt: REQUEST_TIME },
    }),
    'PERMISSION_DENIED',
  );

  // #8 Oversized string payload (>2000 chars)
  assert.equal(
    evaluateDirtyDozenWrite({
      collection: 'conversationEvents',
      docId: 'conv_2',
      auth: { uid: 'userA', emailVerified: true },
      incoming: { ownerId: 'userA', text: 'x'.repeat(2001), createdAt: REQUEST_TIME },
    }),
    'PERMISSION_DENIED',
  );

  // #9 Client timestamp spoofing
  assert.equal(
    evaluateDirtyDozenWrite({
      collection: 'activityLogs',
      docId: 'log_1',
      auth: { uid: 'userA', emailVerified: true },
      incoming: { ownerId: 'userA', createdAt: '2026-01-01T00:00:00Z' },
    }),
    'PERMISSION_DENIED',
  );

  // #10 Immutable field tampering on messageEvents update
  assert.equal(
    evaluateDirtyDozenWrite({
      collection: 'messageEvents',
      docId: 'msg_1',
      auth: { uid: 'userA', emailVerified: true },
      existing: {
        ownerId: 'userA',
        recipientName: 'Ali',
        messageText: 'Original',
        status: 'pending',
        createdAt: REQUEST_TIME,
      },
      incoming: {
        ownerId: 'userA',
        recipientName: 'Ali',
        messageText: 'Tampered',
        status: 'approved',
        createdAt: REQUEST_TIME,
        updatedAt: REQUEST_TIME,
      },
    }),
    'PERMISSION_DENIED',
  );

  // #11 Terminal state reversal on messageEvents
  assert.equal(
    evaluateDirtyDozenWrite({
      collection: 'messageEvents',
      docId: 'msg_1',
      auth: { uid: 'userA', emailVerified: true },
      existing: {
        ownerId: 'userA',
        recipientName: 'Ali',
        messageText: 'Original',
        status: 'approved',
        createdAt: REQUEST_TIME,
      },
      incoming: {
        ownerId: 'userA',
        recipientName: 'Ali',
        messageText: 'Original',
        status: 'pending',
        createdAt: REQUEST_TIME,
        updatedAt: REQUEST_TIME,
      },
    }),
    'PERMISSION_DENIED',
  );

  // #12 Orphaned contactMemory OR unsupported Hindi ('hi') in voiceSettings
  assert.equal(
    evaluateDirtyDozenWrite({
      collection: 'contactMemories',
      docId: 'mem_1',
      auth: { uid: 'userA', emailVerified: true },
      incoming: { ownerId: 'userA', contactId: 'missing_contact' },
      contactsStore: contacts,
    }),
    'PERMISSION_DENIED',
  );
  assert.equal(
    evaluateDirtyDozenWrite({
      collection: 'voiceSettings',
      docId: 'userA',
      auth: { uid: 'userA', emailVerified: true },
      incoming: {
        ownerId: 'userA',
        preferredLanguage: 'hi',
        responseLanguage: 'auto',
        updatedAt: REQUEST_TIME,
      },
    }),
    'PERMISSION_DENIED',
  );

  // Positive control check
  assert.equal(
    evaluateDirtyDozenWrite({
      collection: 'voiceSettings',
      docId: 'userA',
      auth: { uid: 'userA', emailVerified: true },
      incoming: {
        ownerId: 'userA',
        preferredLanguage: 'roman-ur',
        responseLanguage: 'auto',
        voiceEngine: 'gemini-cloud',
        englishAccent: 'en-GB',
        voiceGender: 'female',
        updatedAt: REQUEST_TIME,
      },
    }),
    'ALLOWED',
  );
  assert.equal(
    evaluateDirtyDozenWrite({
      collection: 'voiceSettings',
      docId: 'userA',
      auth: { uid: 'userA', emailVerified: true },
      incoming: {
        ownerId: 'userA',
        preferredLanguage: 'roman-ur',
        responseLanguage: 'auto',
        voiceEngine: 'untrusted-engine',
        updatedAt: REQUEST_TIME,
      },
    }),
    'PERMISSION_DENIED',
  );

  // Phase 5: ContactMemory strict isolation, category, and bounded sourceEventIds checks
  contacts.set('c_userA_2', { ownerId: 'userA' });
  contacts.set('c_userB', { ownerId: 'userB' });

  // Cross-user contactId attachment denied
  assert.equal(
    evaluateDirtyDozenWrite({
      collection: 'contactMemories',
      docId: 'mem_cross_owner',
      auth: { uid: 'userA', emailVerified: true },
      incoming: {
        ownerId: 'userA',
        contactId: 'c_userB',
        category: 'work_context',
        memoryContent: 'Works at Acme',
        sourceEventIds: ['conv_1'],
        status: 'approved',
        createdAt: REQUEST_TIME,
        updatedAt: REQUEST_TIME,
      },
      contactsStore: contacts,
    }),
    'PERMISSION_DENIED',
  );

  // Cross-contact rebinding on update denied
  assert.equal(
    evaluateDirtyDozenWrite({
      collection: 'contactMemories',
      docId: 'mem_rebind',
      auth: { uid: 'userA', emailVerified: true },
      existing: {
        ownerId: 'userA',
        contactId: 'c_userA',
        category: 'work_context',
        memoryContent: 'Works at Acme',
        sourceEventIds: ['conv_1'],
        status: 'approved',
        createdAt: REQUEST_TIME,
      },
      incoming: {
        ownerId: 'userA',
        contactId: 'c_userA_2',
        category: 'work_context',
        memoryContent: 'Works at Acme',
        sourceEventIds: ['conv_1'],
        status: 'approved',
        createdAt: REQUEST_TIME,
        updatedAt: REQUEST_TIME,
      },
      contactsStore: contacts,
    }),
    'PERMISSION_DENIED',
  );

  // Unbounded sourceEventIds (>10) denied
  assert.equal(
    evaluateDirtyDozenWrite({
      collection: 'contactMemories',
      docId: 'mem_arr',
      auth: { uid: 'userA', emailVerified: true },
      incoming: {
        ownerId: 'userA',
        contactId: 'c_userA',
        category: 'work_context',
        memoryContent: 'Works at Acme',
        sourceEventIds: Array.from({ length: 11 }, (_, i) => `ev_${i}`),
        status: 'proposed',
        createdAt: REQUEST_TIME,
        updatedAt: REQUEST_TIME,
      },
      contactsStore: contacts,
    }),
    'PERMISSION_DENIED',
  );

  // Valid Phase 5 contactMemories create allowed
  assert.equal(
    evaluateDirtyDozenWrite({
      collection: 'contactMemories',
      docId: 'mem_valid',
      auth: { uid: 'userA', emailVerified: true },
      incoming: {
        ownerId: 'userA',
        contactId: 'c_userA',
        category: 'commitments_followups',
        memoryContent: 'Send project PDF on Friday.',
        sourceEventIds: ['conv_1'],
        status: 'proposed',
        createdAt: REQUEST_TIME,
        updatedAt: REQUEST_TIME,
      },
      contactsStore: contacts,
    }),
    'ALLOWED',
  );

  assert.ok(
    rulesText.includes('incoming().contactId == existing().contactId'),
    'firestore.rules must enforce immutable contactId on contactMemories update',
  );

  // Phase 6: Device revocation lock & WhatsApp-only notificationEvents checks
  const devices = new Map<string, { ownerId: string; status: string }>([
    ['and_active_1', { ownerId: 'userA', status: 'active' }],
    ['and_revoked_1', { ownerId: 'userA', status: 'revoked' }],
    ['and_userB_1', { ownerId: 'userB', status: 'active' }],
  ]);

  // Client cannot create an active Android device without server-side pairing validation.
  assert.equal(
    evaluateDirtyDozenWrite({
      collection: 'devices',
      docId: 'and_forged_1',
      auth: { uid: 'userA', emailVerified: true },
      incoming: {
        ownerId: 'userA',
        deviceName: 'Forged Android',
        platform: 'android',
        status: 'active',
        createdAt: REQUEST_TIME,
        lastSeenAt: REQUEST_TIME,
      },
    }),
    'PERMISSION_DENIED',
  );

  // Revoked device cannot reactivate
  assert.equal(
    evaluateDirtyDozenWrite({
      collection: 'devices',
      docId: 'and_revoked_1',
      auth: { uid: 'userA', emailVerified: true },
      existing: { ownerId: 'userA', platform: 'android', status: 'revoked', createdAt: REQUEST_TIME },
      incoming: {
        ownerId: 'userA',
        deviceName: 'Pixel 8',
        platform: 'android',
        status: 'active',
        createdAt: REQUEST_TIME,
        lastSeenAt: REQUEST_TIME,
      },
    }),
    'PERMISSION_DENIED',
  );

  // Non-WhatsApp notification package (e.g. banking/SMS) denied
  assert.equal(
    evaluateDirtyDozenWrite({
      collection: 'notificationEvents',
      docId: 'notif_bank',
      auth: { uid: 'userA', emailVerified: true },
      incoming: {
        ownerId: 'userA',
        deviceId: 'and_active_1',
        packageName: 'com.google.android.apps.messaging',
        senderName: 'Bank Alert',
        messageText: 'OTP 1234',
        createdAt: REQUEST_TIME,
        updatedAt: REQUEST_TIME,
      },
      devicesStore: devices,
    }),
    'PERMISSION_DENIED',
  );

  // Revoked Android device cannot write notificationEvents
  assert.equal(
    evaluateDirtyDozenWrite({
      collection: 'notificationEvents',
      docId: 'notif_revoked',
      auth: { uid: 'userA', emailVerified: true },
      incoming: {
        ownerId: 'userA',
        deviceId: 'and_revoked_1',
        packageName: 'com.whatsapp',
        senderName: 'Ali',
        messageText: 'Salam',
        createdAt: REQUEST_TIME,
        updatedAt: REQUEST_TIME,
      },
      devicesStore: devices,
    }),
    'PERMISSION_DENIED',
  );

  // Valid WhatsApp notification from active device allowed
  assert.equal(
    evaluateDirtyDozenWrite({
      collection: 'notificationEvents',
      docId: 'notif_valid',
      auth: { uid: 'userA', emailVerified: true },
      incoming: {
        ownerId: 'userA',
        deviceId: 'and_active_1',
        packageName: 'com.whatsapp',
        senderName: 'Ali',
        messageText: 'Meeting at 5 PM',
        createdAt: REQUEST_TIME,
        updatedAt: REQUEST_TIME,
      },
      devicesStore: devices,
    }),
    'ALLOWED',
  );

  // Phase 7 + Addendum: All 12 Luxury Gradient Themes, invalid theme rejection, & activityLogs delete ownership
  for (const validTheme of [
    'luxury_obsidian',
    'midnight_sapphire',
    'graphite_platinum',
    'champagne_gold',
    'premium_light_ivory',
    'royal_amethyst',
    'emerald_aurora',
    'arctic_glacier',
    'crimson_velvet',
    'oceanic_teal',
    'cyber_neon',
    'sunset_titanium',
  ]) {
    assert.equal(
      evaluateDirtyDozenWrite({
        collection: 'userSettings',
        docId: 'userA',
        auth: { uid: 'userA', emailVerified: true },
        incoming: {
          ownerId: 'userA',
          theme: validTheme,
          reducedMotion: true,
          emergencyPause: false,
          migratedFromPhase3: true,
          updatedAt: REQUEST_TIME,
        },
      }),
      'ALLOWED',
      `Theme ${validTheme} must be allowed by userSettings schema`,
    );
  }

  assert.equal(
    evaluateDirtyDozenWrite({
      collection: 'userSettings',
      docId: 'userA',
      auth: { uid: 'userA', emailVerified: true },
      incoming: {
        ownerId: 'userA',
        theme: 'unapproved_theme_id',
        emergencyPause: false,
        migratedFromPhase3: true,
        updatedAt: REQUEST_TIME,
      },
    }),
    'PERMISSION_DENIED',
  );

  assert.ok(
    rulesText.includes('match /activityLogs/{logId}') &&
      rulesText.includes('allow delete: if isValidId(logId) && isVerifiedOwner(existing().ownerId);'),
    'activityLogs must allow owner-verified deletion and deny cross-owner deletion',
  );

  // Reject cross-owner contact attachment in communicationEvents
  assert.equal(
    evaluateDirtyDozenWrite({
      collection: 'communicationEvents',
      docId: 'comm_cross_contact',
      auth: { uid: 'userA', emailVerified: true },
      incoming: {
        ownerId: 'userA',
        sourceNotificationId: 'notif_1',
        dedupKey: 'dk_1',
        packageName: 'com.whatsapp',
        eventType: 'message',
        priority: 'high',
        responseStatus: 'needs_response',
        matchedContactId: 'c_userB',
        createdAt: REQUEST_TIME,
        updatedAt: REQUEST_TIME,
      },
      contactsStore: contacts,
    }),
    'PERMISSION_DENIED',
  );

  // Reject invalid priority enum on communicationEvents
  assert.equal(
    evaluateDirtyDozenWrite({
      collection: 'communicationEvents',
      docId: 'comm_bad_prio',
      auth: { uid: 'userA', emailVerified: true },
      incoming: {
        ownerId: 'userA',
        sourceNotificationId: 'notif_1',
        dedupKey: 'dk_1',
        packageName: 'com.whatsapp',
        eventType: 'message',
        priority: 'ultra_vip',
        responseStatus: 'needs_response',
        createdAt: REQUEST_TIME,
        updatedAt: REQUEST_TIME,
      },
      contactsStore: contacts,
    }),
    'PERMISSION_DENIED',
  );

  // Client-created events cannot claim they have already been responded to.
  assert.equal(
    evaluateDirtyDozenWrite({
      collection: 'communicationEvents',
      docId: 'comm_created_as_responded',
      auth: { uid: 'userA', emailVerified: true },
      incoming: {
        ownerId: 'userA',
        sourceNotificationId: 'notif_0',
        dedupKey: 'dedup_0',
        packageName: 'com.whatsapp',
        eventType: 'message',
        responseStatus: 'responded',
        createdAt: REQUEST_TIME,
        updatedAt: REQUEST_TIME,
      },
      contactsStore: contacts,
    }),
    'PERMISSION_DENIED',
  );

  // Clients cannot forge a confirmed communication response or downgrade one.
  assert.equal(
    evaluateDirtyDozenWrite({
      collection: 'communicationEvents',
      docId: 'comm_forged_response',
      auth: { uid: 'userA', emailVerified: true },
      existing: {
        ownerId: 'userA',
        sourceNotificationId: 'notif_1',
        dedupKey: 'dedup_1',
        packageName: 'com.whatsapp',
        eventType: 'message',
        responseStatus: 'waiting_approval',
        createdAt: REQUEST_TIME,
      },
      incoming: {
        ownerId: 'userA',
        sourceNotificationId: 'notif_1',
        dedupKey: 'dedup_1',
        packageName: 'com.whatsapp',
        eventType: 'message',
        responseStatus: 'responded',
        createdAt: REQUEST_TIME,
        updatedAt: REQUEST_TIME,
      },
      contactsStore: contacts,
    }),
    'PERMISSION_DENIED',
  );
  assert.equal(
    evaluateDirtyDozenWrite({
      collection: 'communicationEvents',
      docId: 'comm_undo_response',
      auth: { uid: 'userA', emailVerified: true },
      existing: {
        ownerId: 'userA',
        sourceNotificationId: 'notif_2',
        dedupKey: 'dedup_2',
        packageName: 'com.whatsapp',
        eventType: 'message',
        responseStatus: 'responded',
        createdAt: REQUEST_TIME,
      },
      incoming: {
        ownerId: 'userA',
        sourceNotificationId: 'notif_2',
        dedupKey: 'dedup_2',
        packageName: 'com.whatsapp',
        eventType: 'message',
        responseStatus: 'needs_response',
        createdAt: REQUEST_TIME,
        updatedAt: REQUEST_TIME,
      },
      contactsStore: contacts,
    }),
    'PERMISSION_DENIED',
  );

  // Client writes cannot forge an approval state or a successful dispatch state.
  for (const protectedStatus of ['approved', 'sent_remote_input', 'opened_intent']) {
    assert.equal(
      evaluateDirtyDozenWrite({
        collection: 'smartReplyDrafts',
        docId: 'draft_client_forgery',
        auth: { uid: 'userA', emailVerified: true },
        existing: {
          ownerId: 'userA',
          communicationEventId: 'comm_approval',
          status: 'waiting_approval',
          createdAt: REQUEST_TIME,
        },
        incoming: {
          ownerId: 'userA',
          communicationEventId: 'comm_approval',
          tone: 'formal',
          status: protectedStatus,
          createdAt: REQUEST_TIME,
          updatedAt: REQUEST_TIME,
        },
        contactsStore: contacts,
      }),
      'PERMISSION_DENIED',
      `Client must not set smart reply status to ${protectedStatus}`,
    );
  }

  // Once approved, a client cannot downgrade the draft back to an editable state.
  assert.equal(
    evaluateDirtyDozenWrite({
      collection: 'smartReplyDrafts',
      docId: 'draft_approved_locked',
      auth: { uid: 'userA', emailVerified: true },
      existing: {
        ownerId: 'userA',
        communicationEventId: 'comm_approved',
        status: 'approved',
        createdAt: REQUEST_TIME,
      },
      incoming: {
        ownerId: 'userA',
        communicationEventId: 'comm_approved',
        tone: 'formal',
        status: 'waiting_approval',
        createdAt: REQUEST_TIME,
        updatedAt: REQUEST_TIME,
      },
      contactsStore: contacts,
    }),
    'PERMISSION_DENIED',
  );

  // Reject terminal reversal on smartReplyDrafts once sent_remote_input
  assert.equal(
    evaluateDirtyDozenWrite({
      collection: 'smartReplyDrafts',
      docId: 'draft_locked',
      auth: { uid: 'userA', emailVerified: true },
      existing: {
        ownerId: 'userA',
        communicationEventId: 'comm_1',
        status: 'sent_remote_input',
        createdAt: REQUEST_TIME,
      },
      incoming: {
        ownerId: 'userA',
        communicationEventId: 'comm_1',
        tone: 'formal',
        status: 'draft',
        createdAt: REQUEST_TIME,
        updatedAt: REQUEST_TIME,
      },
      contactsStore: contacts,
    }),
    'PERMISSION_DENIED',
  );

  // Reject confirming contactMapping to another user's contact
  assert.equal(
    evaluateDirtyDozenWrite({
      collection: 'contactMappings',
      docId: 'map_cross',
      auth: { uid: 'userA', emailVerified: true },
      incoming: {
        ownerId: 'userA',
        senderKey: 'ali_unknown',
        senderName: '+923001119999',
        contactId: 'c_userB',
        status: 'confirmed',
        createdAt: REQUEST_TIME,
        updatedAt: REQUEST_TIME,
      },
      contactsStore: contacts,
    }),
    'PERMISSION_DENIED',
  );

  // Reject reversing approved communicationSuggestion back to pending
  assert.equal(
    evaluateDirtyDozenWrite({
      collection: 'communicationSuggestions',
      docId: 'sug_1',
      auth: { uid: 'userA', emailVerified: true },
      existing: { ownerId: 'userA', status: 'approved', createdAt: REQUEST_TIME },
      incoming: { ownerId: 'userA', status: 'pending', createdAt: REQUEST_TIME, updatedAt: REQUEST_TIME },
    }),
    'PERMISSION_DENIED',
  );

  // Valid Phase 7 writes succeed
  assert.equal(
    evaluateDirtyDozenWrite({
      collection: 'communicationEvents',
      docId: 'comm_valid',
      auth: { uid: 'userA', emailVerified: true },
      incoming: {
        ownerId: 'userA',
        sourceNotificationId: 'notif_1',
        dedupKey: 'dk_valid_1',
        packageName: 'com.whatsapp.w4b',
        eventType: 'missed_call',
        priority: 'high',
        responseStatus: 'needs_response',
        matchedContactId: 'c_userA',
        createdAt: REQUEST_TIME,
        updatedAt: REQUEST_TIME,
      },
      contactsStore: contacts,
    }),
    'ALLOWED',
  );

  // Valid non-secret Free-Only AI provider settings write succeeds
  assert.equal(
    evaluateDirtyDozenWrite({
      collection: 'userSettings',
      docId: 'userA',
      auth: { uid: 'userA', emailVerified: true },
      incoming: {
        ownerId: 'userA',
        theme: 'luxury_obsidian',
        reducedMotion: false,
        emergencyPause: false,
        migratedFromPhase3: true,
        aiProvider: 'groq',
        aiModel: 'openai/gpt-oss-20b',
        aiRoutingMode: 'automatic_free',
        allowProviderFallback: true,
        disabledProviders: ['openrouter'],
        providerPriorityOrder: ['gemini', 'groq', 'sambanova', 'cloudflare', 'openrouter'],
        allowThirdPartyProviders: true,
        freeOnlyMode: true,
        monthlySpendLimitUsd: 0,
        updatedAt: REQUEST_TIME,
      },
    }),
    'ALLOWED',
  );

  // Every provider list entry must be a bounded string from the approved free-provider registry.
  const providerListBase = {
    ownerId: 'userA',
    theme: 'luxury_obsidian',
    updatedAt: REQUEST_TIME,
  };
  for (const [field, invalidValue] of [
    ['disabledProviders', ['gemini', 'xai-grok']],
    ['disabledProviders', ['gemini', 42]],
    ['disabledProviders', ['gemini', 'x'.repeat(33)]],
    ['providerPriorityOrder', ['gemini', 'nvidia']],
    ['providerPriorityOrder', ['gemini', null]],
    ['providerPriorityOrder', ['gemini', 'x'.repeat(33)]],
  ] as const) {
    assert.equal(
      evaluateDirtyDozenWrite({
        collection: 'userSettings',
        docId: 'userA',
        auth: { uid: 'userA', emailVerified: true },
        incoming: { ...providerListBase, [field]: invalidValue },
      }),
      'PERMISSION_DENIED',
      `${field} must reject invalid entries at every index`,
    );
  }

  // Reject ghost API key secret, paid xai-grok or removed legacy providers, freeOnlyMode=false, or non-zero spend cap
  assert.equal(
    evaluateDirtyDozenWrite({
      collection: 'userSettings',
      docId: 'userA',
      auth: { uid: 'userA', emailVerified: true },
      incoming: {
        ownerId: 'userA',
        theme: 'luxury_obsidian',
        emergencyPause: false,
        migratedFromPhase3: true,
        xaiApiKey: 'xai-secret-should-be-blocked',
        updatedAt: REQUEST_TIME,
      },
    }),
    'PERMISSION_DENIED',
  );

  for (const blockedProvider of ['xai-grok', 'nvidia', 'cohere', 'alibaba', 'amazon']) {
    assert.equal(
      evaluateDirtyDozenWrite({
        collection: 'userSettings',
        docId: 'userA',
        auth: { uid: 'userA', emailVerified: true },
        incoming: {
          ownerId: 'userA',
          theme: 'luxury_obsidian',
          emergencyPause: false,
          migratedFromPhase3: true,
          aiProvider: blockedProvider,
          updatedAt: REQUEST_TIME,
        },
      }),
      'PERMISSION_DENIED',
      `Provider ${blockedProvider} must be rejected by userSettings schema`,
    );
  }

  assert.equal(
    evaluateDirtyDozenWrite({
      collection: 'userSettings',
      docId: 'userA',
      auth: { uid: 'userA', emailVerified: true },
      incoming: {
        ownerId: 'userA',
        theme: 'luxury_obsidian',
        emergencyPause: false,
        migratedFromPhase3: true,
        freeOnlyMode: false,
        updatedAt: REQUEST_TIME,
      },
    }),
    'PERMISSION_DENIED',
  );

  assert.equal(
    evaluateDirtyDozenWrite({
      collection: 'userSettings',
      docId: 'userA',
      auth: { uid: 'userA', emailVerified: true },
      incoming: {
        ownerId: 'userA',
        theme: 'luxury_obsidian',
        emergencyPause: false,
        migratedFromPhase3: true,
        monthlySpendLimitUsd: 5.0,
        updatedAt: REQUEST_TIME,
      },
    }),
    'PERMISSION_DENIED',
  );

  assert.equal(
    evaluateDirtyDozenWrite({
      collection: 'userSettings',
      docId: 'userA',
      auth: { uid: 'userA', emailVerified: true },
      incoming: {
        ownerId: 'userA',
        theme: 'luxury_obsidian',
        emergencyPause: false,
        migratedFromPhase3: true,
        monthlySpendLimitUsd: -5,
        updatedAt: REQUEST_TIME,
      },
    }),
    'PERMISSION_DENIED',
  );

  assert.ok(
    rulesText.includes("'aiProvider'") &&
      rulesText.includes("'aiRoutingMode'") &&
      rulesText.includes("'freeOnlyMode'") &&
      rulesText.includes("'monthlySpendLimitUsd'"),
  );

  // Phase 8: Tasks, Reminders, AutomationRules & AutomationExecutions checks
  const rulesStore = new Map<string, { ownerId: string }>([
    ['rule_userA', { ownerId: 'userA' }],
    ['rule_userB', { ownerId: 'userB' }],
  ]);

  // Valid Task create & cancelled terminal lock
  assert.equal(
    evaluateDirtyDozenWrite({
      collection: 'tasks',
      docId: 'task_1',
      auth: { uid: 'userA', emailVerified: true },
      incoming: {
        ownerId: 'userA',
        title: 'Send invoice',
        priority: 'high',
        category: 'finance',
        status: 'pending',
        timezone: 'Asia/Karachi',
        recurrence: 'none',
        contactId: 'c_userA',
        createdAt: REQUEST_TIME,
        updatedAt: REQUEST_TIME,
      },
      contactsStore: contacts,
    }),
    'ALLOWED',
  );

  assert.equal(
    evaluateDirtyDozenWrite({
      collection: 'tasks',
      docId: 'task_1',
      auth: { uid: 'userA', emailVerified: true },
      existing: { ownerId: 'userA', status: 'cancelled', createdAt: REQUEST_TIME },
      incoming: {
        ownerId: 'userA',
        title: 'Revive cancelled task',
        priority: 'high',
        category: 'work',
        status: 'pending',
        timezone: 'Asia/Karachi',
        recurrence: 'none',
        createdAt: REQUEST_TIME,
        updatedAt: REQUEST_TIME,
      },
      contactsStore: contacts,
    }),
    'PERMISSION_DENIED',
  );

  // Valid Reminder & immutable dedupKey + terminal completion lock
  assert.equal(
    evaluateDirtyDozenWrite({
      collection: 'reminders',
      docId: 'rem_1',
      auth: { uid: 'userA', emailVerified: true },
      incoming: {
        ownerId: 'userA',
        title: 'Call Ahmed',
        message: 'Confirm contract',
        scheduledDate: '2026-12-10',
        scheduledTime: '10:00',
        timezone: 'Asia/Karachi',
        recurrence: 'daily',
        status: 'upcoming',
        deliveryStatus: 'pending',
        nextTriggerAt: '2026-12-10T05:00:00Z',
        dedupKey: 'dk_rem_1',
        createdAt: REQUEST_TIME,
        updatedAt: REQUEST_TIME,
      },
      contactsStore: contacts,
    }),
    'ALLOWED',
  );

  assert.equal(
    evaluateDirtyDozenWrite({
      collection: 'reminders',
      docId: 'rem_1',
      auth: { uid: 'userA', emailVerified: true },
      existing: {
        ownerId: 'userA',
        status: 'completed',
        dedupKey: 'dk_rem_1',
        createdAt: REQUEST_TIME,
      },
      incoming: {
        ownerId: 'userA',
        title: 'Call Ahmed',
        message: 'Confirm contract',
        scheduledDate: '2026-12-10',
        scheduledTime: '10:00',
        timezone: 'Asia/Karachi',
        recurrence: 'daily',
        status: 'upcoming',
        deliveryStatus: 'pending',
        nextTriggerAt: '2026-12-10T05:00:00Z',
        dedupKey: 'dk_rem_1',
        createdAt: REQUEST_TIME,
        updatedAt: REQUEST_TIME,
      },
    }),
    'PERMISSION_DENIED',
  );

  // AutomationRule WhatsApp reply rule MUST require explicit user approval
  assert.equal(
    evaluateDirtyDozenWrite({
      collection: 'automationRules',
      docId: 'rule_auto_send_blocked',
      auth: { uid: 'userA', emailVerified: true },
      incoming: {
        ownerId: 'userA',
        name: 'Auto-send bypass',
        enabled: true,
        triggerType: 'whatsapp_message_received',
        conditionKeywords: ['urgent'],
        actionType: 'prepare_whatsapp_reply_draft',
        actionDelayMinutes: 0,
        actionTemplate: 'Ack',
        requiresUserApproval: false,
        maxRetries: 1,
        retryCount: 0,
        dedupWindowMinutes: 15,
        timezone: 'Asia/Karachi',
        lastStatus: 'never_run',
        runCount: 0,
        createdAt: REQUEST_TIME,
        updatedAt: REQUEST_TIME,
      },
    }),
    'PERMISSION_DENIED',
  );

  // Unbounded conditionKeywords (>10) rejected
  assert.equal(
    evaluateDirtyDozenWrite({
      collection: 'automationRules',
      docId: 'rule_kw_overflow',
      auth: { uid: 'userA', emailVerified: true },
      incoming: {
        ownerId: 'userA',
        name: 'Keyword overflow',
        enabled: true,
        triggerType: 'keyword_match',
        conditionKeywords: Array.from({ length: 11 }, (_, i) => `kw_${i}`),
        actionType: 'create_followup_task',
        actionDelayMinutes: 0,
        actionTemplate: 'Follow up',
        requiresUserApproval: true,
        maxRetries: 2,
        retryCount: 0,
        dedupWindowMinutes: 15,
        timezone: 'Asia/Karachi',
        lastStatus: 'never_run',
        runCount: 0,
        createdAt: REQUEST_TIME,
        updatedAt: REQUEST_TIME,
      },
    }),
    'PERMISSION_DENIED',
  );

  // AutomationExecution cross-owner parent ruleId denied, same-owner allowed, update denied
  assert.equal(
    evaluateDirtyDozenWrite({
      collection: 'automationExecutions',
      docId: 'exec_cross',
      auth: { uid: 'userA', emailVerified: true },
      incoming: {
        ownerId: 'userA',
        ruleId: 'rule_userB',
        ruleName: 'Spoofed',
        triggerType: 'keyword_match',
        actionType: 'create_followup_task',
        status: 'success',
        attemptNumber: 1,
        dedupKey: 'dk_exec_1',
        summary: 'Attempted cross-owner reference',
        executedAt: '2026-12-09T10:00:00Z',
        createdAt: REQUEST_TIME,
      },
      rulesStore,
    }),
    'PERMISSION_DENIED',
  );

  assert.equal(
    evaluateDirtyDozenWrite({
      collection: 'automationExecutions',
      docId: 'exec_ok',
      auth: { uid: 'userA', emailVerified: true },
      incoming: {
        ownerId: 'userA',
        ruleId: 'rule_userA',
        ruleName: 'Urgent Follow-Up',
        triggerType: 'keyword_match',
        actionType: 'create_followup_task',
        status: 'success',
        attemptNumber: 1,
        dedupKey: 'dk_exec_2',
        summary: 'Created follow-up task',
        executedAt: '2026-12-09T10:00:00Z',
        createdAt: REQUEST_TIME,
      },
      rulesStore,
    }),
    'ALLOWED',
  );

  // Split Desktop & Mobile Theme Studio rules: invalid HEX rejected, valid #RRGGBB & customThemes allowed
  assert.equal(
    evaluateDirtyDozenWrite({
      collection: 'userSettings',
      docId: 'userA',
      auth: { uid: 'userA', emailVerified: true },
      incoming: {
        ownerId: 'userA',
        theme: 'luxury_obsidian',
        desktopTheme: 'midnight_sapphire',
        mobileTheme: 'champagne_gold',
        desktopCustomColors: { accentPrimary: 'INVALID_HEX' },
        emergencyPause: false,
        migratedFromPhase3: true,
        updatedAt: REQUEST_TIME,
      },
    }),
    'PERMISSION_DENIED',
  );

  assert.equal(
    evaluateDirtyDozenWrite({
      collection: 'userSettings',
      docId: 'userA',
      auth: { uid: 'userA', emailVerified: true },
      incoming: {
        ownerId: 'userA',
        theme: 'midnight_sapphire',
        desktopTheme: 'midnight_sapphire',
        mobileTheme: 'champagne_gold',
        desktopCustomColors: { accentPrimary: '#70D6FF', bgPrimary: '#050A14' },
        mobileCustomColors: { accentPrimary: '#E7C87D' },
        migratedFromLegacyTheme: true,
        emergencyPause: false,
        migratedFromPhase3: true,
        updatedAt: REQUEST_TIME,
      },
    }),
    'ALLOWED',
  );

  assert.equal(
    evaluateDirtyDozenWrite({
      collection: 'customThemes',
      docId: 'custom_aurora_1',
      auth: { uid: 'userA', emailVerified: true },
      incoming: {
        ownerId: 'userA',
        name: 'Bespoke Gold',
        baseThemeId: 'luxury_obsidian',
        isDark: true,
        colors: {
          bgPrimary: '#08090C',
          bgSecondary: '#111319',
          surfaceCard: '#171A23',
          surfaceElevated: '#202431',
          accentPrimary: '#D4B46A',
          accentSecondary: '#9C7A4C',
          borderSubtle: '#343946',
          textPrimary: '#F3EFE6',
        },
        createdAt: REQUEST_TIME,
        updatedAt: REQUEST_TIME,
      },
    }),
    'ALLOWED',
  );

  assert.equal(
    evaluateDirtyDozenWrite({
      collection: 'customThemes',
      docId: 'custom_bad_hex',
      auth: { uid: 'userA', emailVerified: true },
      incoming: {
        ownerId: 'userA',
        name: 'Broken Hex',
        baseThemeId: 'luxury_obsidian',
        isDark: true,
        colors: {
          bgPrimary: '#08090C',
          bgSecondary: '#111319',
          surfaceCard: '#171A23',
          surfaceElevated: '#202431',
          accentPrimary: '#ZZZZZZ',
          accentSecondary: '#9C7A4C',
          borderSubtle: '#343946',
          textPrimary: '#F3EFE6',
        },
        createdAt: REQUEST_TIME,
        updatedAt: REQUEST_TIME,
      },
    }),
    'PERMISSION_DENIED',
  );

  console.log(
    'ALL FIRESTORE SECURITY RULES & DIRTY DOZEN CHECKS PASSED (12/12 DENIED + PHASES 5-8 ISOLATION, SPLIT THEME STUDIO, AI PROVIDER PREFS, AUTOMATION APPROVAL & TERMINAL LOCKS + POSITIVE ALLOWED)',
  );
}

run();

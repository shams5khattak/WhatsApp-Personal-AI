import type { NavSectionId } from '../types/system';

export interface NavItemConfig {
  id: NavSectionId;
  label: string;
  group: 'Overview' | 'WhatsApp & People' | 'Intelligence & Schedule' | 'System & Controls';
  phase: number;
  summary: string;
}

export const NAVIGATION_ITEMS: NavItemConfig[] = [
  {
    id: 'dashboard',
    label: 'Dashboard',
    group: 'Overview',
    phase: 1,
    summary: 'Real-time workspace readiness, live counts, connection checks, and emergency pause.',
  },
  {
    id: 'ai-assistant',
    label: 'AI Assistant',
    group: 'Overview',
    phase: 2,
    summary: 'Gemini multilingual intelligence engine with structured function calling and confirmation prompts.',
  },
  {
    id: 'whatsapp-connection',
    label: 'WhatsApp Connection',
    group: 'WhatsApp & People',
    phase: 7,
    summary: 'Personal WhatsApp notification listener status, supported reply actions, and platform boundaries.',
  },
  {
    id: 'conversations',
    label: 'Conversations',
    group: 'WhatsApp & People',
    phase: 7,
    summary: 'Communication intelligence stream: priority triage, smart reply drafting, contact matching, and summaries.',
  },
  {
    id: 'contacts',
    label: 'Contacts',
    group: 'WhatsApp & People',
    phase: 9,
    summary: 'Approved personal contact profiles with isolated memory and automation permissions.',
  },
  {
    id: 'unknown-contacts',
    label: 'Unknown Contacts',
    group: 'WhatsApp & People',
    phase: 9,
    summary: 'Unverified senders awaiting manual identification and explicit user approval.',
  },
  {
    id: 'ai-memory',
    label: 'Contact Memory',
    group: 'Intelligence & Schedule',
    phase: 5,
    summary: 'Contact-isolated personal memory, approval queue, conflict detection, and relationship context.',
  },
  {
    id: 'daily-planner',
    label: 'Daily Planner',
    group: 'Intelligence & Schedule',
    phase: 8,
    summary: 'Tasks CRUD, priorities, recurrence, calendar & timeline views, and completion statistics.',
  },
  {
    id: 'reminders',
    label: 'Reminders',
    group: 'Intelligence & Schedule',
    phase: 8,
    summary: 'Timezone-aware smart reminders with snooze, reschedule, delivery status, and catch-up alerts.',
  },
  {
    id: 'missed-calls',
    label: 'Missed Calls',
    group: 'Intelligence & Schedule',
    phase: 7,
    summary: 'Missed WhatsApp call alerts prioritized with instant callback reply drafts.',
  },
  {
    id: 'automation',
    label: 'Automation',
    group: 'Intelligence & Schedule',
    phase: 8,
    summary: 'Approval-gated automation rules, execution history, retries, and Emergency Pause guard.',
  },
  {
    id: 'voice-settings',
    label: 'Voice Settings',
    group: 'System & Controls',
    phase: 3,
    summary: 'Multilingual speech recognition, response language, speech rate, and interruption controls.',
  },
  {
    id: 'android-device',
    label: 'Android Device',
    group: 'System & Controls',
    phase: 6,
    summary: 'Kotlin + Jetpack Compose companion pairing, device revocation, sync timestamps, and battery guidance.',
  },
  {
    id: 'security',
    label: 'Security',
    group: 'System & Controls',
    phase: 1,
    summary: 'Emergency pause, secret isolation policy, rate limiting, and session controls.',
  },
  {
    id: 'activity-history',
    label: 'Activity History',
    group: 'System & Controls',
    phase: 1,
    summary: 'Verifiable audit trail of system initialization, preference updates, and security actions.',
  },
];

export const NAV_GROUPS: Array<NavItemConfig['group']> = [
  'Overview',
  'WhatsApp & People',
  'Intelligence & Schedule',
  'System & Controls',
];

import type { GranularPhaseStatus } from '../types/system';
import { PHASE_STATUS_REGISTRY } from './phaseStatusRegistry';

export interface PhaseBlueprint {
  phase: number;
  title: string;
  status: GranularPhaseStatus;
  collections: string[];
  deliverables: string[];
}

const PHASE_COLLECTIONS: Record<number, string[]> = {
  1: ['runtimeState (Phase 1 local server)'],
  2: ['conversationEvents'],
  3: ['voiceSettings'],
  4: [
    'users',
    'userSettings',
    'voiceSettings',
    'conversationEvents',
    'activityLogs',
    'devices',
  ],
  5: ['contacts', 'contactMemories'],
  6: ['devices', 'notificationEvents'],
  7: [
    'communicationEvents',
    'smartReplyDrafts',
    'communicationSuggestions',
    'contactMappings',
    'communicationSummaries',
    'callEvents',
    'userSettings (aiPreferences)',
  ],
  8: ['tasks', 'reminders', 'automationRules', 'automationExecutions'],
  9: ['contacts'],
  10: ['All collections audited'],
};

export const PHASE_ROADMAP: PhaseBlueprint[] = PHASE_STATUS_REGISTRY.map((entry) => ({
  phase: entry.phase,
  title: entry.title,
  status: entry.status,
  collections: PHASE_COLLECTIONS[entry.phase] ?? [],
  deliverables: entry.deliverables,
}));


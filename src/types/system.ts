export type NavSectionId =
  | 'dashboard'
  | 'ai-assistant'
  | 'whatsapp-connection'
  | 'conversations'
  | 'contacts'
  | 'unknown-contacts'
  | 'ai-memory'
  | 'daily-planner'
  | 'reminders'
  | 'missed-calls'
  | 'automation'
  | 'voice-settings'
  | 'android-device'
  | 'security'
  | 'activity-history';

export type ActivityCategory =
  | 'security'
  | 'system'
  | 'preferences'
  | 'ai'
  | 'voice'
  | 'auth'
  | 'android';

export type ActivityActor =
  | 'Web Console'
  | 'Android Companion'
  | 'System'
  | 'AI Engine'
  | 'Voice Pipeline'
  | 'Auth';

export interface ActivityLogEntry {
  id: string;
  timestamp: string;
  category: ActivityCategory;
  action: string;
  detail: string;
  actor: ActivityActor;
}

// Strict 3-language policy: Auto-detect among English, Urdu, and Roman Urdu only.
export type PreferredLanguage = 'auto' | 'en' | 'ur' | 'roman-ur';

export const ALLOWED_PREFERRED_LANGUAGES: ReadonlyArray<PreferredLanguage> = [
  'auto',
  'en',
  'ur',
  'roman-ur',
];

export type VoiceEngineMode = 'auto' | 'gemini-cloud' | 'device-native';
export type EnglishAccentOption = 'auto' | 'en-US' | 'en-GB';
export type VoiceGenderFilter = 'any' | 'female' | 'male';

export interface VoicePreferenceState {
  preferredLanguage: PreferredLanguage;
  responseLanguage: PreferredLanguage;
  voiceResponsesEnabled: boolean;
  speechRate: number;
  speechPitch: number;
  selectedVoiceURI: string | null;
  voiceEngine?: VoiceEngineMode;
  urduVoiceId?: string | null;
  englishAccent?: EnglishAccentOption;
  voiceGender?: VoiceGenderFilter;
  interruptOnSpeech: boolean;
  updatedAt: string | null;
}

export type AiIntentType =
  | 'general_conversation'
  | 'question_answer'
  | 'contact_search'
  | 'prepare_message'
  | 'create_reminder'
  | 'list_reminders'
  | 'create_task'
  | 'list_tasks'
  | 'search_conversations'
  | 'memory_request'
  | 'voice_command'
  | 'app_navigation'
  | 'unsupported_or_ambiguous';

export interface IntentEntities {
  contactName: string | null;
  messageText: string | null;
  title: string | null;
  date: string | null;
  time: string | null;
  targetSection: NavSectionId | null;
  query: string | null;
}

export interface IntentAnalysis {
  intent: AiIntentType;
  confidence: number;
  detected_language: string;
  entities: IntentEntities;
  requires_clarification: boolean;
  clarification_question: string | null;
}

export type FunctionExecutionStatus =
  | 'executed'
  | 'requires_approval'
  | 'capability_unavailable'
  | 'validation_error';

export interface FunctionExecutionRecord {
  id: string;
  name: string;
  args: Record<string, unknown>;
  status: FunctionExecutionStatus;
  summary: string;
  data?: Record<string, unknown>;
}

export interface PendingSensitiveAction {
  actionId: string;
  functionName: 'prepare_whatsapp_message' | 'create_reminder' | 'create_task' | 'create_automation_rule';
  title: string;
  summary: string;
  payload: Record<string, unknown>;
  deliveryLimitation: string;
  status: 'pending' | 'approved' | 'cancelled';
}

export interface AiChatTurnInput {
  role: 'user' | 'assistant';
  text: string;
}

export type AiRoutingPath =
  | 'fast-local'
  | 'single-pass-gemini'
  | 'tool-gemini'
  | 'stream-gemini'
  | 'single-pass-provider'
  | 'tool-provider'
  | 'stream-provider';

export interface AiChatResponse {
  reply: string;
  detectedLanguage: string;
  intentAnalysis: IntentAnalysis;
  functionExecutions: FunctionExecutionRecord[];
  pendingAction: PendingSensitiveAction | null;
  navigateTo: NavSectionId | null;
  model: string;
  providerUsed?: AiProviderId;
  fallbackTriggered?: boolean;
  fallbackReason?: string | null;
  estimatedCostUsd?: number;
  latencyMs?: number;
  routingPath?: AiRoutingPath;
  memoryRetrieval?: MemoryRetrievalMeta;
  quota: {
    requestsUsedToday: number;
    dailyRequestLimit: number;
  };
}

export interface CloudVoiceCatalogEntry {
  id: string;
  label: string;
  gender: 'female' | 'male';
  provider: 'gemini-3.8-flash-lite-tts';
  languages: string[];
  accentDisclosure: string;
}

export interface SpeechSegmentInfo {
  text: string;
  spokenText: string;
  language: 'en' | 'ur' | 'roman-ur';
  direction: 'ltr' | 'rtl';
}

export interface VoiceTtsResponse {
  audioBase64: string;
  mimeType: 'audio/wav';
  model: string;
  voiceName: string;
  detectedLanguage: string;
  normalizedSpeechText: string;
  segments: SpeechSegmentInfo[];
  latencyMs: number;
  quota: {
    requestsUsedToday: number;
    dailyRequestLimit: number;
  };
}

export interface VoiceCapabilitiesResponse {
  transcriptionModel: string;
  ttsModel: string;
  ttsTechnology: string;
  interactionMode: 'push-to-talk';
  supportedLanguages: string[];
  cloudVoices: CloudVoiceCatalogEntry[];
  pakistaniUrduAccentNote: string;
  maxAudioBytes: number;
  supportedMimeTypes: string[];
  aiConfigured: boolean;
  emergencyPause: boolean;
  quota: {
    requestsUsedToday: number;
    dailyRequestLimit: number;
  };
}

export interface VoiceTranscribeResponse {
  transcript: string;
  detectedLanguage: string;
  model: string;
  emptyAudio: boolean;
  unsupportedLanguage?: boolean;
  convertedFromHindi?: boolean;
  confidence?: number;
  requiresClarification?: boolean;
  clarificationReason?: string | null;
  latencyMs?: number;
  quota: {
    requestsUsedToday: number;
    dailyRequestLimit: number;
  };
}

export interface VoiceRespondResponse {
  transcript: string;
  emptyAudio: boolean;
  convertedFromHindi?: boolean;
  requiresClarification?: boolean;
  chatResponse: AiChatResponse | null;
  quota: {
    requestsUsedToday: number;
    dailyRequestLimit: number;
  };
}

export interface AuthSessionUser {
  uid: string;
  email: string | null;
  displayName: string | null;
  emailVerified: boolean;
}

export interface DeviceSummary {
  id: string;
  deviceName: string;
  userNickname?: string | null;
  platform: 'web' | 'android';
  status: 'active' | 'revoked';
  appVersion?: string | null;
  androidVersion?: string | null;
  notificationPermissionGranted?: boolean;
  listenerActive?: boolean;
  pairedAt?: string | null;
  revokedAt?: string | null;
  lastSeenAt: string;
}

export interface DevicePairingCodeResponse {
  pairingCode: string;
  expiresAt: string;
  ttlSeconds: number;
  singleUse: boolean;
}

export type WhatsAppPackageName = 'com.whatsapp' | 'com.whatsapp.w4b';

export type NotificationActionStatus =
  | 'captured'
  | 'draft_prepared'
  | 'replied_remote_input'
  | 'opened_intent'
  | 'failed';

export type CommunicationEventType = 'message' | 'missed_call' | 'edited' | 'removed';

export interface WhatsAppNotificationEvent {
  id: string;
  ownerId: string;
  deviceId: string;
  packageName: WhatsAppPackageName;
  senderName: string;
  senderPhone?: string | null;
  messageText: string;
  conversationTitle?: string | null;
  isGroup: boolean;
  eventType?: CommunicationEventType;
  remoteInputAvailable: boolean;
  actionStatus: NotificationActionStatus;
  dedupKey: string;
  receivedAt: string;
  expiresAt?: string | null;
}

export type ContactType = 'personal' | 'work' | 'family' | 'client' | 'other';

export const ALLOWED_CONTACT_TYPES: ReadonlyArray<ContactType> = [
  'personal',
  'work',
  'family',
  'client',
  'other',
];

export type MemoryCategory =
  | 'personal_info'
  | 'communication_preferences'
  | 'work_context'
  | 'important_discussions'
  | 'commitments_followups'
  | 'interests_preferences'
  | 'important_notes';

export const MEMORY_CATEGORY_META: ReadonlyArray<{
  id: MemoryCategory;
  label: string;
  description: string;
}> = [
  {
    id: 'personal_info',
    label: 'Personal Information',
    description: 'Preferred name, relationship, location, timezone, and personal milestones.',
  },
  {
    id: 'communication_preferences',
    label: 'Communication Preferences',
    description: 'Preferred language (English, Urdu, Roman Urdu), tone, and reply timing.',
  },
  {
    id: 'work_context',
    label: 'Work & Professional Context',
    description: 'Role, company, active projects, deadlines, and work schedule.',
  },
  {
    id: 'important_discussions',
    label: 'Important Discussions',
    description: 'Key topic summaries and agreed decisions from past conversations.',
  },
  {
    id: 'commitments_followups',
    label: 'Commitments & Follow-ups',
    description: 'Promises made by or to this contact and pending follow-up actions.',
  },
  {
    id: 'interests_preferences',
    label: 'Interests & Preferences',
    description: 'Hobbies, likes, dislikes, and scheduling habits.',
  },
  {
    id: 'important_notes',
    label: 'Important Notes',
    description: 'Other user-approved non-sensitive personal notes for this contact.',
  },
];

export const ALLOWED_MEMORY_CATEGORIES: ReadonlySet<MemoryCategory> = new Set(
  MEMORY_CATEGORY_META.map((c) => c.id),
);

export type MemoryImportance = 'low' | 'medium' | 'high';
export type MemoryStatus = 'proposed' | 'approved' | 'rejected' | 'conflicted' | 'outdated';

export interface ContactRecord {
  id: string;
  ownerId: string;
  displayName: string;
  contactType: ContactType;
  phoneNumber: string | null;
  approved: boolean;
  memoryEnabled: boolean;
  lastInteractionAt: string | null;
  createdAt: string;
  updatedAt: string;
}

export interface ContactMemoryRecord {
  id: string;
  ownerId: string;
  contactId: string;
  category: MemoryCategory;
  memoryTitle: string;
  memoryContent: string;
  sourceEventIds: string[];
  confidence: number;
  importance: MemoryImportance;
  status: MemoryStatus;
  userApproved: boolean;
  conflictWithMemoryId: string | null;
  expirationAt: string | null;
  lastUsedAt: string | null;
  createdAt: string;
  updatedAt: string;
}

export interface MemoryExtractionCandidate {
  category: MemoryCategory;
  memoryTitle: string;
  memoryContent: string;
  confidence: number;
  importance: MemoryImportance;
  sourceEventIds: string[];
  expirationAt: string | null;
  duplicateDecision: 'new' | 'duplicate' | 'conflict' | 'outdated';
  conflictWithMemoryId: string | null;
  conflictReason: string | null;
  suggestedStatus: MemoryStatus;
}

export interface MemoryExtractionResponse {
  contactId: string;
  candidates: MemoryExtractionCandidate[];
  skippedSensitiveCount: number;
  skippedUncertainCount: number;
  model: string;
  extractionMs: number;
  quota: {
    requestsUsedToday: number;
    dailyRequestLimit: number;
  };
}

export interface MemoryRetrievalMeta {
  status: 'matched' | 'ambiguous' | 'none' | 'disabled' | 'skipped';
  matchedContactId: string | null;
  matchedContactName: string | null;
  ambiguousContactNames: string[];
  memoriesUsedCount: number;
  usedMemoryIds: string[];
  retrievalMs: number;
}

export interface SystemStatusResponse {
  currentPhase: number;
  phaseTitle: string;
  serverTime: string;
  uptimeSeconds: number;
  authenticatedUid?: string | null;
  emergencyPause: boolean;
  emergencyPauseUpdatedAt: string | null;
  aiEngine: {
    apiKeyConfigured: boolean;
    initialized: boolean;
    model: string;
    fallbackModel: string;
    statusLabel: string;
    dailyRequestLimit: number;
    requestsUsedToday: number;
  };
  androidCompanion: {
    pairedDevicesCount: number;
    connectedDevicesCount: number;
    lastSyncAt: string | null;
    statusLabel: string;
  };
  whatsappIntegration: {
    notificationPermissionGranted: boolean;
    listenerActive: boolean;
    statusLabel: string;
  };
  database: {
    firebaseConfigured: boolean;
    authVerified: boolean;
    firestoreConnected: boolean;
    statusLabel: string;
  };
  counts: {
    contacts: number;
    unknownContacts: number;
    pendingTasks: number;
    upcomingReminders: number;
    incomingNotifications: number;
    missedCalls: number;
    activeAutomationRules: number;
    memoryEntries: number;
  };
  voicePreferences: VoicePreferenceState;
  themePreferences?: WorkspaceThemePreferences;
  aiPreferences?: AiProviderPreferences;
  aiUsage?: AiProviderUsageSummary;
  aiProviders?: AiProviderCatalogEntry[];
  excludedPaidProviders?: ExcludedPaidProviderNotice[];
  diagnosticLogs?: AiRoutingDiagnosticEntry[];
  freeOnlyMode?: boolean;
  phaseStatuses?: PhaseStatusRecord[];
  activityLogs: ActivityLogEntry[];
}

export type LuxuryThemeId =
  | 'luxury_obsidian'
  | 'midnight_sapphire'
  | 'graphite_platinum'
  | 'champagne_gold'
  | 'premium_light_ivory'
  | 'royal_amethyst'
  | 'emerald_aurora'
  | 'arctic_glacier'
  | 'crimson_velvet'
  | 'oceanic_teal'
  | 'cyber_neon'
  | 'sunset_titanium';

export interface LuxuryThemePalette {
  bgPrimary: string;
  bgSecondary: string;
  surfaceCard: string;
  surfaceElevated: string;
  accentPrimary: string;
  accentSecondary: string;
  borderSubtle: string;
  textPrimary: string;
  textSecondary: string;
  inputBg: string;
  success: string;
  warning: string;
  danger: string;
  info: string;
}

export interface LuxuryThemeMeta {
  id: LuxuryThemeId;
  name: string;
  subtitle: string;
  isDark: boolean;
  swatchPrimary: string;
  swatchSecondary: string;
  swatchSurface: string;
  gradientPreview: string;
  palette: LuxuryThemePalette;
  paletteNames: ReadonlyArray<string>;
}

export const LUXURY_THEMES: ReadonlyArray<LuxuryThemeMeta> = [
  {
    id: 'luxury_obsidian',
    name: 'Luxury Obsidian',
    subtitle: 'Deep black & charcoal layers with champagne gold, muted bronze & platinum silver',
    isDark: true,
    swatchPrimary: '#D4B46A',
    swatchSecondary: '#9C7A4C',
    swatchSurface: '#171A23',
    gradientPreview: 'linear-gradient(135deg, #08090C 0%, #111319 52%, #2B2316 100%)',
    palette: {
      bgPrimary: '#08090C',
      bgSecondary: '#111319',
      surfaceCard: '#171A23',
      surfaceElevated: '#202431',
      accentPrimary: '#D4B46A',
      accentSecondary: '#9C7A4C',
      borderSubtle: '#343946',
      textPrimary: '#F3EFE6',
      textSecondary: '#9FA6B5',
      inputBg: '#0D1016',
      success: '#38B889',
      warning: '#DFAC54',
      danger: '#DF6C74',
      info: '#88A6CC',
    },
    paletteNames: ['Deep Black', 'Charcoal', 'Champagne Gold', 'Platinum', 'Muted Bronze', 'Silver', 'Obsidian Slate', 'Ivory Ink'],
  },
  {
    id: 'midnight_sapphire',
    name: 'Midnight Sapphire',
    subtitle: 'Midnight navy & royal blue depth paired with sapphire, ice blue, silver & subtle cyan',
    isDark: true,
    swatchPrimary: '#60C5FA',
    swatchSecondary: '#2EC4D6',
    swatchSurface: '#111D3B',
    gradientPreview: 'linear-gradient(135deg, #060B18 0%, #0B142A 52%, #182952 100%)',
    palette: {
      bgPrimary: '#060B18',
      bgSecondary: '#0B142A',
      surfaceCard: '#111D3B',
      surfaceElevated: '#182952',
      accentPrimary: '#60C5FA',
      accentSecondary: '#2EC4D6',
      borderSubtle: '#283D6D',
      textPrimary: '#EAF2FF',
      textSecondary: '#98B0D3',
      inputBg: '#091124',
      success: '#34D399',
      warning: '#F6B747',
      danger: '#F47272',
      info: '#3B6FE0',
    },
    paletteNames: ['Midnight Navy', 'Royal Blue', 'Sapphire', 'Ice Blue', 'Silver', 'Subtle Cyan', 'Steel Blue', 'Frost Ink'],
  },
  {
    id: 'graphite_platinum',
    name: 'Graphite Platinum',
    subtitle: 'Dark charcoal & graphite architecture with titanium, steel grey & brushed silver',
    isDark: true,
    swatchPrimary: '#E4E7EC',
    swatchSecondary: '#9AA3B2',
    swatchSurface: '#1E222B',
    gradientPreview: 'linear-gradient(135deg, #0E1014 0%, #161920 52%, #272C37 100%)',
    palette: {
      bgPrimary: '#0E1014',
      bgSecondary: '#161920',
      surfaceCard: '#1E222B',
      surfaceElevated: '#272C37',
      accentPrimary: '#E4E7EC',
      accentSecondary: '#9AA3B2',
      borderSubtle: '#373D4B',
      textPrimary: '#F8F9FA',
      textSecondary: '#A4ACB9',
      inputBg: '#12141A',
      success: '#3AC292',
      warning: '#E5A94C',
      danger: '#EA7474',
      info: '#7CA4D4',
    },
    paletteNames: ['Dark Charcoal', 'Graphite', 'Titanium', 'Steel Grey', 'Platinum', 'Brushed Silver', 'Alloy Edge', 'Crisp White'],
  },
  {
    id: 'champagne_gold',
    name: 'Champagne Gold',
    subtitle: 'Elegant brown & deep bronze surfaces accented with warm champagne, muted gold & ivory',
    isDark: true,
    swatchPrimary: '#E7C87D',
    swatchSecondary: '#BA8B4E',
    swatchSurface: '#241B12',
    gradientPreview: 'linear-gradient(135deg, #120D08 0%, #1B140D 52%, #3B2B1A 100%)',
    palette: {
      bgPrimary: '#120D08',
      bgSecondary: '#1B140D',
      surfaceCard: '#241B12',
      surfaceElevated: '#302418',
      accentPrimary: '#E7C87D',
      accentSecondary: '#BA8B4E',
      borderSubtle: '#473626',
      textPrimary: '#FAF3E3',
      textSecondary: '#C2B097',
      inputBg: '#17110B',
      success: '#43BC8E',
      warning: '#ECA748',
      danger: '#E6736D',
      info: '#C8A87A',
    },
    paletteNames: ['Elegant Brown', 'Deep Bronze', 'Umber', 'Warm Champagne', 'Muted Gold', 'Ivory', 'Cream', 'Antique Brass'],
  },
  {
    id: 'premium_light_ivory',
    name: 'Premium Light Ivory',
    subtitle: 'Warm ivory & soft beige daylight canvas with pearl white cards, taupe & champagne',
    isDark: false,
    swatchPrimary: '#8A6528',
    swatchSecondary: '#6E5E4F',
    swatchSurface: '#FFFFFF',
    gradientPreview: 'linear-gradient(135deg, #F5F1E8 0%, #EAE3D4 54%, #DFD5C2 100%)',
    palette: {
      bgPrimary: '#F5F1E8',
      bgSecondary: '#EAE3D4',
      surfaceCard: '#FFFFFF',
      surfaceElevated: '#FAF7F0',
      accentPrimary: '#8A6528',
      accentSecondary: '#6E5E4F',
      borderSubtle: '#D6CCB9',
      textPrimary: '#1B1916',
      textSecondary: '#5A554E',
      inputBg: '#FFFFFF',
      success: '#157A56',
      warning: '#A9610B',
      danger: '#B92B2B',
      info: '#2B6CB0',
    },
    paletteNames: ['Warm Ivory', 'Soft Beige', 'Pearl White', 'Champagne', 'Taupe', 'Refined Grey', 'Linen', 'Espresso Ink'],
  },
  {
    id: 'royal_amethyst',
    name: 'Royal Amethyst',
    subtitle: 'Deep purple & velvet plum layers illuminated by royal violet, lavender & soft lilac',
    isDark: true,
    swatchPrimary: '#C792FA',
    swatchSecondary: '#8B5CF6',
    swatchSurface: '#1E1532',
    gradientPreview: 'linear-gradient(135deg, #0D0814 0%, #150E22 52%, #2D1E4D 100%)',
    palette: {
      bgPrimary: '#0D0814',
      bgSecondary: '#150E22',
      surfaceCard: '#1E1532',
      surfaceElevated: '#291D43',
      accentPrimary: '#C792FA',
      accentSecondary: '#8B5CF6',
      borderSubtle: '#3C2D5E',
      textPrimary: '#F4EFFC',
      textSecondary: '#B0A2CB',
      inputBg: '#120C1E',
      success: '#38C998',
      warning: '#F3B749',
      danger: '#F2728B',
      info: '#E2CCFC',
    },
    paletteNames: ['Deep Purple', 'Plum', 'Royal Violet', 'Lavender', 'Soft Lilac', 'Silver', 'Amethyst Dusk', 'Pearl Mist'],
  },
  {
    id: 'emerald_aurora',
    name: 'Emerald Aurora',
    subtitle: 'Forest green & dark teal canopy paired with emerald, jade, mint, champagne & soft sage',
    isDark: true,
    swatchPrimary: '#3AD69C',
    swatchSecondary: '#D4BA82',
    swatchSurface: '#102822',
    gradientPreview: 'linear-gradient(135deg, #05110E 0%, #0A1C17 52%, #163A30 100%)',
    palette: {
      bgPrimary: '#05110E',
      bgSecondary: '#0A1C17',
      surfaceCard: '#102822',
      surfaceElevated: '#16362E',
      accentPrimary: '#3AD69C',
      accentSecondary: '#D4BA82',
      borderSubtle: '#234B40',
      textPrimary: '#EAF8F3',
      textSecondary: '#96BCB0',
      inputBg: '#081814',
      success: '#3AD69C',
      warning: '#E5B558',
      danger: '#EC7476',
      info: '#2EC4B6',
    },
    paletteNames: ['Forest Green', 'Dark Teal', 'Emerald', 'Jade', 'Mint', 'Champagne', 'Soft Sage', 'Botanical Mist'],
  },
  {
    id: 'arctic_glacier',
    name: 'Arctic Glacier',
    subtitle: 'Ice blue & glacier white daylight surfaces anchored by steel blue, pale cyan & deep navy',
    isDark: false,
    swatchPrimary: '#1D5E91',
    swatchSecondary: '#0E7C86',
    swatchSurface: '#FFFFFF',
    gradientPreview: 'linear-gradient(135deg, #E9F1F8 0%, #DCE7F2 54%, #CCE0F0 100%)',
    palette: {
      bgPrimary: '#E9F1F8',
      bgSecondary: '#DCE7F2',
      surfaceCard: '#FFFFFF',
      surfaceElevated: '#F3F8FD',
      accentPrimary: '#1D5E91',
      accentSecondary: '#0E7C86',
      borderSubtle: '#C4D5E6',
      textPrimary: '#0F1E33',
      textSecondary: '#465B75',
      inputBg: '#FFFFFF',
      success: '#0F7A5A',
      warning: '#B45E09',
      danger: '#BE1E3E',
      info: '#3B82A6',
    },
    paletteNames: ['Ice Blue', 'Glacier White', 'Steel Blue', 'Pale Cyan', 'Silver', 'Deep Navy', 'Frost Slate', 'Arctic Ink'],
  },
  {
    id: 'crimson_velvet',
    name: 'Crimson Velvet',
    subtitle: 'Velvet charcoal & burgundy layers finished with wine red, rose gold & muted blush',
    isDark: true,
    swatchPrimary: '#E6B098',
    swatchSecondary: '#D94662',
    swatchSurface: '#28131B',
    gradientPreview: 'linear-gradient(135deg, #120A0D 0%, #1D0E14 52%, #3B1723 100%)',
    palette: {
      bgPrimary: '#120A0D',
      bgSecondary: '#1D0E14',
      surfaceCard: '#28131B',
      surfaceElevated: '#351A24',
      accentPrimary: '#E6B098',
      accentSecondary: '#D94662',
      borderSubtle: '#4D2835',
      textPrimary: '#FCF2F4',
      textSecondary: '#C49EA7',
      inputBg: '#170C10',
      success: '#3AC897',
      warning: '#EAB152',
      danger: '#F25C69',
      info: '#D493A3',
    },
    paletteNames: ['Charcoal', 'Burgundy', 'Wine Red', 'Deep Crimson', 'Rose Gold', 'Muted Blush', 'Claret', 'Ivory Blush'],
  },
  {
    id: 'oceanic_teal',
    name: 'Oceanic Teal',
    subtitle: 'Deep ocean blue & abyssal teal depth balanced with turquoise, aqua, sea green & platinum',
    isDark: true,
    swatchPrimary: '#38D6C4',
    swatchSecondary: '#5EC7A4',
    swatchSurface: '#0F2A38',
    gradientPreview: 'linear-gradient(135deg, #05131B 0%, #091E29 52%, #133A4B 100%)',
    palette: {
      bgPrimary: '#05131B',
      bgSecondary: '#091E29',
      surfaceCard: '#0F2A38',
      surfaceElevated: '#153848',
      accentPrimary: '#38D6C4',
      accentSecondary: '#5EC7A4',
      borderSubtle: '#214A5C',
      textPrimary: '#ECF9FC',
      textSecondary: '#92B7C4',
      inputBg: '#071923',
      success: '#38C998',
      warning: '#ECB64D',
      danger: '#EE7378',
      info: '#45B8E0',
    },
    paletteNames: ['Deep Ocean', 'Teal', 'Turquoise', 'Aqua', 'Sea Green', 'Platinum', 'Reef Slate', 'Seafoam Ink'],
  },
  {
    id: 'cyber_neon',
    name: 'Cyber Neon',
    subtitle: 'Deep space black & graphite architecture with neon cyan, electric blue, violet & magenta',
    isDark: true,
    swatchPrimary: '#22D3EE',
    swatchSecondary: '#D946B8',
    swatchSurface: '#151B2E',
    gradientPreview: 'linear-gradient(135deg, #07080F 0%, #0F1220 52%, #1E1B3A 100%)',
    palette: {
      bgPrimary: '#07080F',
      bgSecondary: '#0F1220',
      surfaceCard: '#151B2E',
      surfaceElevated: '#1D253E',
      accentPrimary: '#22D3EE',
      accentSecondary: '#D946B8',
      borderSubtle: '#283558',
      textPrimary: '#EEF6FF',
      textSecondary: '#98A9CB',
      inputBg: '#0B0E1A',
      success: '#2EE09A',
      warning: '#F4B844',
      danger: '#F45D7A',
      info: '#3B82F6',
    },
    paletteNames: ['Space Black', 'Graphite', 'Electric Blue', 'Violet', 'Neon Cyan', 'Controlled Magenta', 'Tech Slate', 'Ice White'],
  },
  {
    id: 'sunset_titanium',
    name: 'Sunset Titanium',
    subtitle: 'Warm charcoal & titanium depth infused with deep bronze, copper, burnt orange & warm gold',
    isDark: true,
    swatchPrimary: '#F2AE49',
    swatchSecondary: '#E67648',
    swatchSurface: '#251D1C',
    gradientPreview: 'linear-gradient(135deg, #120F11 0%, #1B1618 52%, #3D251D 100%)',
    palette: {
      bgPrimary: '#120F11',
      bgSecondary: '#1B1618',
      surfaceCard: '#251D1C',
      surfaceElevated: '#322623',
      accentPrimary: '#F2AE49',
      accentSecondary: '#E67648',
      borderSubtle: '#483734',
      textPrimary: '#FDF4EB',
      textSecondary: '#C1ABA3',
      inputBg: '#171213',
      success: '#3AC897',
      warning: '#F2AE49',
      danger: '#ED6B6E',
      info: '#D98D62',
    },
    paletteNames: ['Charcoal', 'Titanium', 'Deep Bronze', 'Copper', 'Burnt Orange', 'Muted Coral', 'Warm Gold', 'Warm Ivory'],
  },
];

export function normalizeThemeId(raw: string | null | undefined): LuxuryThemeId {
  if (raw === 'light') return 'premium_light_ivory';
  if (raw === 'dark') return 'luxury_obsidian';
  const match = LUXURY_THEMES.find((t) => t.id === raw);
  return match ? match.id : 'luxury_obsidian';
}

export type ThemeDeviceScope = 'desktop' | 'mobile';

export type EditableThemeColorKey =
  | 'bgPrimary'
  | 'bgSecondary'
  | 'surfaceCard'
  | 'surfaceElevated'
  | 'accentPrimary'
  | 'accentSecondary'
  | 'borderSubtle'
  | 'textPrimary';

export const EDITABLE_THEME_COLOR_KEYS: ReadonlyArray<EditableThemeColorKey> = [
  'bgPrimary',
  'bgSecondary',
  'surfaceCard',
  'surfaceElevated',
  'accentPrimary',
  'accentSecondary',
  'borderSubtle',
  'textPrimary',
];

export const EDITABLE_THEME_COLOR_META: ReadonlyArray<{
  key: EditableThemeColorKey;
  label: string;
  description: string;
}> = [
  {
    key: 'bgPrimary',
    label: 'Primary Background',
    description: 'Main workspace / app backdrop canvas.',
  },
  {
    key: 'bgSecondary',
    label: 'Secondary Background',
    description: 'Navigation rail, sidebar, and header strip.',
  },
  {
    key: 'surfaceCard',
    label: 'Card / Surface Background',
    description: 'Primary cards, panels, and list containers.',
  },
  {
    key: 'surfaceElevated',
    label: 'Elevated Surface / Modal',
    description: 'Modals, popovers, selected cards, and nested widgets.',
  },
  {
    key: 'accentPrimary',
    label: 'Primary Accent',
    description: 'Primary action buttons, active highlights, and key focus rings.',
  },
  {
    key: 'accentSecondary',
    label: 'Secondary Accent',
    description: 'Secondary badges, gradients, and complementary UI accents.',
  },
  {
    key: 'borderSubtle',
    label: 'Border / Divider',
    description: 'Hairline dividers, card outlines, and input borders.',
  },
  {
    key: 'textPrimary',
    label: 'Text Color',
    description: 'Primary typography and headings across surfaces.',
  },
];

export type EditableThemeColors = Record<EditableThemeColorKey, string>;

export interface CustomThemePreset {
  id: string;
  ownerId?: string;
  name: string;
  baseThemeId: LuxuryThemeId;
  isDark: boolean;
  colors: EditableThemeColors;
  createdAt: string;
  updatedAt: string;
}

export interface DeviceThemePreference {
  selectedThemeId: string;
  customColors: Partial<EditableThemeColors>;
  updatedAt: string | null;
}

export interface WorkspaceThemePreferences {
  desktop: DeviceThemePreference;
  mobile: DeviceThemePreference;
  customThemes: CustomThemePreset[];
  migratedFromLegacyTheme: boolean;
}

export function createDefaultDeviceThemePreference(
  themeId: LuxuryThemeId = 'luxury_obsidian',
): DeviceThemePreference {
  return {
    selectedThemeId: normalizeThemeId(themeId),
    customColors: {},
    updatedAt: null,
  };
}

export function createDefaultWorkspaceThemePreferences(
  legacyTheme: LuxuryThemeId = 'luxury_obsidian',
): WorkspaceThemePreferences {
  const safeId = normalizeThemeId(legacyTheme);
  return {
    desktop: createDefaultDeviceThemePreference(safeId),
    mobile: createDefaultDeviceThemePreference(safeId),
    customThemes: [],
    migratedFromLegacyTheme: false,
  };
}

export type CommunicationPriority = 'critical' | 'high' | 'normal' | 'low';
export type CommunicationAnalysisStatus =
  | 'processed'
  | 'partial'
  | 'unsupported'
  | 'expired'
  | 'removed';
export type CommunicationResponseStatus =
  | 'needs_response'
  | 'draft_prepared'
  | 'waiting_approval'
  | 'responded'
  | 'deferred'
  | 'dismissed';

export interface CommunicationEventRecord {
  id: string;
  ownerId: string;
  sourceNotificationId: string;
  dedupKey: string;
  packageName: WhatsAppPackageName;
  eventType: CommunicationEventType;
  senderName: string;
  senderPhone?: string | null;
  conversationTitle?: string | null;
  isGroup: boolean;
  messageText: string;
  matchedContactId?: string | null;
  matchedContactName?: string | null;
  matchingConfidence: number;
  mappingConfirmed: boolean;
  priority: CommunicationPriority;
  priorityReason: string;
  priorityConfidence: number;
  requiresConfirmation: boolean;
  analysisStatus: CommunicationAnalysisStatus;
  analysisError?: string | null;
  summary: string;
  detectedIntents: string[];
  deadlines: string[];
  commitments: string[];
  responseRequired: boolean;
  responseStatus: CommunicationResponseStatus;
  remoteInputAvailable: boolean;
  receivedAt: string;
  expiresAt?: string | null;
  createdAt: string;
  updatedAt: string;
}

export type SmartReplyTone =
  | 'short'
  | 'detailed'
  | 'formal'
  | 'friendly'
  | 'professional'
  | 'polite'
  | 'context_aware'
  | 'custom';

export type SmartReplyLanguage = 'English' | 'Urdu' | 'Roman Urdu' | 'Mixed';

export type SmartReplyStatus =
  | 'draft'
  | 'saved'
  | 'waiting_approval'
  | 'approved'
  | 'sent_remote_input'
  | 'opened_intent'
  | 'rejected';

export interface SmartReplyDraftRecord {
  id: string;
  ownerId: string;
  communicationEventId: string;
  contactId?: string | null;
  recipientName: string;
  tone: SmartReplyTone;
  language: SmartReplyLanguage;
  draftText: string;
  status: SmartReplyStatus;
  userEdited: boolean;
  sourceEventIds: string[];
  model?: string;
  usedMemoryCount?: number;
  createdAt: string;
  updatedAt: string;
}

export type CommunicationSuggestionType = 'task' | 'reminder' | 'follow_up';
export type CommunicationSuggestionStatus = 'pending' | 'approved' | 'dismissed';

export interface CommunicationSuggestionRecord {
  id: string;
  ownerId: string;
  communicationEventId: string;
  suggestionType: CommunicationSuggestionType;
  title: string;
  explanation: string;
  suggestedDate?: string | null;
  suggestedTime?: string | null;
  confidence: number;
  status: CommunicationSuggestionStatus;
  createdAt: string;
  updatedAt: string;
}

export interface ContactMappingRecord {
  id: string;
  ownerId: string;
  senderKey: string;
  senderName: string;
  phoneNumber?: string | null;
  contactId?: string | null;
  status: 'confirmed' | 'ignored';
  createdAt: string;
  updatedAt: string;
}

export type CommunicationSummaryScope =
  | 'individual'
  | 'contact'
  | 'recent'
  | 'pending'
  | 'important';

export interface CommunicationSummaryRecord {
  id: string;
  ownerId: string;
  scope: CommunicationSummaryScope;
  contactId?: string | null;
  contactName?: string | null;
  timePeriodLabel: string;
  coverageDisclosure: string;
  summaryText: string;
  eventCount: number;
  sourceEventIds: string[];
  language: SmartReplyLanguage;
  createdAt: string;
}

export interface CommunicationDashboardMetrics {
  totalProcessedEvents: number;
  needsResponseCount: number;
  criticalCount: number;
  highPriorityCount: number;
  draftPreparedCount: number;
  waitingApprovalCount: number;
  respondedCount: number;
  missedCallsCount: number;
  unknownSendersCount: number;
  pendingSuggestionsCount: number;
  lastEventAt: string | null;
  coverageNote: string;
}

export type CommunicationIntelligenceFilter =
  | 'all'
  | 'critical'
  | 'high'
  | 'needs_response'
  | 'drafts'
  | 'waiting_approval'
  | 'completed';

export type AiProviderId =
  | 'gemini'
  | 'groq'
  | 'sambanova'
  | 'cloudflare'
  | 'openrouter';

export const ALLOWED_AI_PROVIDERS: ReadonlyArray<AiProviderId> = [
  'gemini',
  'groq',
  'sambanova',
  'cloudflare',
  'openrouter',
];

export const DEFAULT_PROVIDER_PRIORITY_ORDER: ReadonlyArray<AiProviderId> = [
  'gemini',
  'groq',
  'sambanova',
  'cloudflare',
  'openrouter',
];

export type AiProviderEligibilityStatus =
  | 'free_verified'
  | 'free_limited'
  | 'starter_quota'
  | 'quota_exhausted'
  | 'paid_blocked'
  | 'not_configured'
  | 'unavailable';

export type AiProviderVerificationStatus =
  | 'verified'
  | 'unverified'
  | 'unavailable'
  | 'starter_quota'
  | 'quota_exhausted';

export type AiResetWindowRule =
  | 'daily_utc'
  | 'sliding_headers'
  | 'starter_quota'
  | 'unknown';

export type AiRoutingMode = 'manual' | 'automatic_free';

export type AiTaskType =
  | 'general_conversation'
  | 'reasoning'
  | 'classification'
  | 'smart_reply'
  | 'summary'
  | 'embeddings';

export interface ExcludedPaidProviderNotice {
  id: string;
  displayName: string;
  reason: string;
}

export const EXCLUDED_PAID_PROVIDERS: ReadonlyArray<ExcludedPaidProviderNotice> = [
  {
    id: 'xai-grok',
    displayName: 'xAI Grok',
    reason: 'Paid Only — No Free API Tier. Permanently excluded under Free-Only API Policy.',
  },
];

export function coerceFreeAiProviderId(raw: unknown): {
  provider: AiProviderId;
  coercedFromPaid: boolean;
  coercedFromRemoved?: boolean;
} {
  if (typeof raw === 'string') {
    const clean = raw.trim().toLowerCase();
    if ((ALLOWED_AI_PROVIDERS as ReadonlyArray<string>).includes(clean)) {
      return { provider: clean as AiProviderId, coercedFromPaid: false, coercedFromRemoved: false };
    }
    if (clean === 'xai-grok') {
      return { provider: 'gemini', coercedFromPaid: true, coercedFromRemoved: false };
    }
    if (clean === 'nvidia' || clean === 'cohere' || clean === 'alibaba' || clean === 'dashscope' || clean === 'amazon' || clean === 'bedrock') {
      return { provider: 'gemini', coercedFromPaid: false, coercedFromRemoved: true };
    }
  }
  return { provider: 'gemini', coercedFromPaid: false, coercedFromRemoved: false };
}

export function normalizeProviderPriorityOrder(raw: unknown): AiProviderId[] {
  const seen = new Set<AiProviderId>();
  const ordered: AiProviderId[] = [];
  if (Array.isArray(raw)) {
    for (const item of raw) {
      if (typeof item !== 'string') continue;
      const clean = item.trim().toLowerCase();
      if (
        (ALLOWED_AI_PROVIDERS as ReadonlyArray<string>).includes(clean) &&
        !seen.has(clean as AiProviderId)
      ) {
        seen.add(clean as AiProviderId);
        ordered.push(clean as AiProviderId);
      }
    }
  }
  for (const fallbackId of DEFAULT_PROVIDER_PRIORITY_ORDER) {
    if (!seen.has(fallbackId)) {
      seen.add(fallbackId);
      ordered.push(fallbackId);
    }
  }
  return ordered;
}

export interface AiProviderModelInfo {
  id: string;
  label: string;
  contextWindow: number;
  isFreeTierEligible: boolean;
  inputPricePer1MUsd: number;
  outputPricePer1MUsd: number;
  pricingSummary: string;
  supportedTasks?: AiTaskType[];
  note?: string;
}

export interface AiProviderCapabilities {
  chat: boolean;
  streaming: boolean;
  structuredJson: boolean;
  toolCalling: boolean;
  vision: boolean;
  embeddings: boolean;
  audioTranscription: boolean;
  tts: boolean;
  maxContextWindow: number;
}

export interface AiProviderQuotaStatus {
  requestsToday: number;
  requestsLimit: number | null;
  requestsRemaining: number | null;
  estimatedInputTokens: number;
  estimatedOutputTokens: number;
  neuronsUsedToday: number | null;
  neuronsDailyLimit: number | null;
  rateLimitRemainingRequests: number | null;
  rateLimitRemainingTokens: number | null;
  rateLimitResetAt: string | null;
  resetWindowRule: AiResetWindowRule;
  quotaLabel: string;
}

export interface AiProviderHealthState {
  providerId: AiProviderId;
  configured: boolean;
  available: boolean;
  enabled: boolean;
  eligibilityStatus: AiProviderEligibilityStatus;
  verificationStatus: AiProviderVerificationStatus;
  lastVerifiedAt: string | null;
  cooldownUntil: string | null;
  cooldownReason: string | null;
  consecutiveFailures: number;
  fallbackUsageCount: number;
  recentErrors: string[];
  lastSuccessAt: string | null;
  lastFailureAt: string | null;
  lastError: string | null;
  lastLatencyMs: number | null;
  requestedModel: string | null;
  actualModel: string | null;
  quota: AiProviderQuotaStatus;
}

export interface AiProviderCatalogEntry {
  id: AiProviderId;
  displayName: string;
  configured: boolean;
  enabled: boolean;
  keyConfiguredLabel: string;
  billingTier: 'free-only' | 'free-and-paid' | 'starter-quota';
  eligibilityStatus: AiProviderEligibilityStatus;
  verificationStatus: AiProviderVerificationStatus;
  lastVerifiedAt: string | null;
  cooldownUntil: string | null;
  cooldownReason: string | null;
  supportsFreeTier: boolean;
  starterQuotaOnly: boolean;
  autoRoutingEligible: boolean;
  pricingDisclosure: string;
  rateLimitDisclosure: string;
  privacyDisclosure: string;
  capabilities: AiProviderCapabilities;
  defaultModel: string;
  models: AiProviderModelInfo[];
  health?: AiProviderHealthState;
}

export interface AiProviderPreferences {
  aiProvider: AiProviderId;
  aiModel: string;
  routingMode: AiRoutingMode;
  allowProviderFallback: boolean;
  disabledProviders: AiProviderId[];
  providerPriorityOrder: AiProviderId[];
  allowThirdPartyProviders: boolean;
  freeOnlyMode: boolean;
  monthlySpendLimitUsd: number;
  updatedAt: string | null;
}

export interface AiRoutingDiagnosticEntry {
  id: string;
  timestamp: string;
  taskType: AiTaskType;
  requestedProvider: AiProviderId;
  requestedModel: string;
  actualProvider: AiProviderId | null;
  actualModel: string | null;
  fallbackTriggered: boolean;
  fallbackReason: string | null;
  latencyMs: number;
  inputTokens: number;
  outputTokens: number;
  success: boolean;
  errorCode?: string | null;
  errorSummary?: string | null;
}

export interface AiProviderUsageCounter {
  requestsToday: number;
  requestsLimit: number | null;
  requestsRemaining: number | null;
  estimatedInputTokens: number;
  estimatedOutputTokens: number;
  neuronsUsedToday: number | null;
  neuronsDailyLimit: number | null;
  quotaLabel: string;
  resetWindowRule: AiResetWindowRule;
  rateLimitRemainingRequests: number | null;
  rateLimitRemainingTokens: number | null;
  rateLimitResetAt: string | null;
  cooldownUntil: string | null;
  cooldownReason: string | null;
  verificationStatus: AiProviderVerificationStatus;
  lastVerifiedAt: string | null;
  lastError: string | null;
  lastLatencyMs: number | null;
  lastSuccessAt: string | null;
  lastFailureAt: string | null;
  requestedModel: string | null;
  actualModel: string | null;
}

export interface AiProviderUsageSummary {
  provider: AiProviderId;
  model: string;
  routingMode: AiRoutingMode;
  freeOnlyMode: boolean;
  allowThirdPartyProviders: boolean;
  providerPriorityOrder: AiProviderId[];
  requestsToday: number;
  estimatedInputTokens: number;
  estimatedOutputTokens: number;
  neuronsUsedToday: number | null;
  neuronsDailyLimit: number | null;
  quotaLabel: string;
  estimatedSpendUsdMonth: number;
  monthlySpendLimitUsd: number;
  fallbackUsedCount: number;
  lastError?: string | null;
  byProvider?: Partial<Record<AiProviderId, AiProviderUsageCounter>>;
}

export type GranularPhaseStatus =
  | 'Planned'
  | 'In Progress'
  | 'Implemented'
  | 'Tested'
  | 'Build Verified'
  | 'Accepted'
  | 'Blocked';

export interface PhaseStatusRecord {
  phase: number;
  title: string;
  status: GranularPhaseStatus;
  webStatus: GranularPhaseStatus;
  backendStatus: GranularPhaseStatus;
  androidStatus: GranularPhaseStatus;
  verificationScope: string;
  summary: string;
  deliverables: string[];
}

export type TaskPriority = 'critical' | 'high' | 'normal' | 'low';
export type TaskCategory =
  | 'work'
  | 'personal'
  | 'whatsapp_followup'
  | 'finance'
  | 'health'
  | 'study'
  | 'general';
export type TaskStatus = 'pending' | 'in_progress' | 'completed' | 'cancelled';
export type TaskRecurrence =
  | 'none'
  | 'daily'
  | 'weekly'
  | 'monthly'
  | 'weekdays'
  | 'custom_days';

export interface TaskRecord {
  id: string;
  ownerId: string;
  title: string;
  description: string;
  priority: TaskPriority;
  category: TaskCategory;
  status: TaskStatus;
  dueDate: string | null;
  dueTime: string | null;
  timezone: string;
  recurrence: TaskRecurrence;
  repeatIntervalDays: number | null;
  sourceEventId: string | null;
  sourceSuggestionId: string | null;
  contactId: string | null;
  contactName: string | null;
  dedupKey: string | null;
  completedAt: string | null;
  createdAt: string;
  updatedAt: string;
}

export interface TaskStatisticsSummary {
  totalCount: number;
  pendingCount: number;
  inProgressCount: number;
  completedCount: number;
  cancelledCount: number;
  overdueCount: number;
  dueTodayCount: number;
  completionRatePercent: number;
  completedLast7Days: number;
  byCategory: Record<TaskCategory, number>;
  byPriority: Record<TaskPriority, number>;
}

export type ReminderStatus = 'upcoming' | 'snoozed' | 'triggered' | 'completed' | 'cancelled';
export type ReminderDeliveryStatus =
  | 'pending'
  | 'delivered'
  | 'missed_catchup'
  | 'snoozed'
  | 'completed'
  | 'cancelled'
  | 'permission_blocked';
export type ReminderRecurrence = TaskRecurrence;

export interface ReminderRecord {
  id: string;
  ownerId: string;
  title: string;
  message: string;
  scheduledDate: string;
  scheduledTime: string;
  timezone: string;
  recurrence: ReminderRecurrence;
  repeatIntervalDays: number | null;
  status: ReminderStatus;
  deliveryStatus: ReminderDeliveryStatus;
  snoozeMinutes: number | null;
  snoozedUntil: string | null;
  nextTriggerAt: string;
  lastTriggeredAt: string | null;
  dedupKey: string;
  sourceEventId: string | null;
  sourceTaskId: string | null;
  contactId: string | null;
  contactName: string | null;
  createdAt: string;
  updatedAt: string;
}

export type AutomationTriggerType =
  | 'whatsapp_message_received'
  | 'whatsapp_missed_call'
  | 'keyword_match'
  | 'high_priority_event'
  | 'task_overdue'
  | 'scheduled_routine'
  | 'daily_digest';

export type AutomationActionType =
  | 'prepare_whatsapp_reply_draft'
  | 'create_followup_task'
  | 'create_smart_reminder'
  | 'prepare_daily_digest'
  | 'flag_for_approval';

export type AutomationExecutionStatus =
  | 'success'
  | 'failed'
  | 'retrying'
  | 'skipped_paused'
  | 'skipped_quiet_hours'
  | 'skipped_duplicate'
  | 'awaiting_approval';

export interface AutomationRuleRecord {
  id: string;
  ownerId: string;
  name: string;
  description: string;
  enabled: boolean;
  triggerType: AutomationTriggerType;
  conditionSenderMatch: string | null;
  conditionKeywords: string[];
  conditionMinPriority: CommunicationPriority | null;
  conditionContactType: ContactType | null;
  quietHoursStart: string | null;
  quietHoursEnd: string | null;
  actionType: AutomationActionType;
  actionDelayMinutes: number;
  actionTemplate: string;
  requiresUserApproval: boolean;
  maxRetries: number;
  retryCount: number;
  dedupWindowMinutes: number;
  scheduleCronOrTime: string | null;
  timezone: string;
  lastRunAt: string | null;
  lastStatus: 'never_run' | AutomationExecutionStatus;
  lastError: string | null;
  runCount: number;
  createdAt: string;
  updatedAt: string;
}

export interface AutomationExecutionRecord {
  id: string;
  ownerId: string;
  ruleId: string;
  ruleName: string;
  triggerType: AutomationTriggerType;
  actionType: AutomationActionType;
  status: AutomationExecutionStatus;
  attemptNumber: number;
  dedupKey: string;
  sourceEntityId: string | null;
  createdEntityId: string | null;
  summary: string;
  errorMessage: string | null;
  executedAt: string;
  createdAt: string;
}

export interface PlannerDashboardSummary {
  stats: TaskStatisticsSummary;
  todaysTasks: TaskRecord[];
  overdueTasks: TaskRecord[];
  completedTasks: TaskRecord[];
  upcomingReminders: ReminderRecord[];
  dueOrMissedReminders: ReminderRecord[];
  activeAutomations: AutomationRuleRecord[];
  recentExecutions: AutomationExecutionRecord[];
  aiInsights: string[];
  emergencyPause: boolean;
}




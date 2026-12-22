import type { PhaseStatusRecord } from '../types/system';

/**
 * Single Canonical Source of Truth for Phase 1–10 statuses across
 * Web Dashboard, Navigation Views, Backend `/api/system/status` & `/api/phases/status`,
 * Android Companion Dashboard, and Documentation.
 *
 * Truthfulness rules:
 * - Web & Backend phases executed and verified at runtime are marked Accepted / Tested / Build Verified.
 * - Android phases remain Implemented until real-device acceptance; Windows GitHub Actions
 *   unit tests and Debug APK assembly are CI evidence, not proof of device runtime behavior.
 * - Phase 9 remains Partial/Planned until authenticated Web + Android E2E acceptance; Phase 10 remains Planned.
 */
export const PHASE_STATUS_REGISTRY: PhaseStatusRecord[] = [
  {
    phase: 1,
    title: 'Web Project Foundation & Dashboard',
    status: 'Accepted',
    webStatus: 'Accepted',
    backendStatus: 'Accepted',
    androidStatus: 'Planned',
    verificationScope: 'Web + Backend Runtime Tested',
    summary:
      'Responsive 15-section workspace shell, live backend status API, Emergency Pause switch, and Activity History audit table.',
    deliverables: [
      'Responsive 15-section workspace shell',
      'Light and dark theme foundation',
      'Real Express /api/system/status and /api/health routes',
      'Working Emergency Pause and Activity History',
    ],
  },
  {
    phase: 2,
    title: 'Gemini AI Engine & Function Calling',
    status: 'Accepted',
    webStatus: 'Accepted',
    backendStatus: 'Accepted',
    androidStatus: 'Planned',
    verificationScope: 'Web + Backend Runtime Tested',
    summary:
      'Server-side Gemini integration with streaming SSE, structured tool calling, clarification prompts, and strict English/Urdu/Roman Urdu enforcement.',
    deliverables: [
      'Server-side Gemini SDK with free-tier quota tracking',
      'Strict English, Urdu, and Roman Urdu intent parsing',
      'Structured function calling with approval-gated WhatsApp drafts',
    ],
  },
  {
    phase: 3,
    title: 'Push-to-Talk Voice Assistant & TTS',
    status: 'Accepted',
    webStatus: 'Accepted',
    backendStatus: 'Accepted',
    androidStatus: 'Planned',
    verificationScope: 'Web + Backend Runtime Tested',
    summary:
      'Explicit push-to-talk microphone capture, Gemini audio transcription, editable transcript review, and speech playback controls.',
    deliverables: [
      'Explicit microphone capture and Gemini speech transcription',
      'Listening, thinking, and speaking state machine with interruption',
      'Editable transcript preview and text input fallback',
    ],
  },
  {
    phase: 4,
    title: 'Firebase Auth & User-Isolated Firestore Persistence',
    status: 'Accepted',
    webStatus: 'Accepted',
    backendStatus: 'Accepted',
    androidStatus: 'Accepted',
    verificationScope: 'Web + Backend + Firestore Rules Tested',
    summary:
      'Verified Firebase Authentication, backend ID token verification, hardened Firestore security rules, and cross-device persistent collections.',
    deliverables: [
      'Firebase Auth sign-in and email verification enforcement',
      'Strict ownerId-isolated Firestore collections and Dirty Dozen rules test',
      'Cross-device preference, history, and activity log persistence',
    ],
  },
  {
    phase: 5,
    title: 'Contact-Isolated AI Memory & Relationship Intelligence',
    status: 'Accepted',
    webStatus: 'Accepted',
    backendStatus: 'Accepted',
    androidStatus: 'Implemented',
    verificationScope: 'Web + Backend + Firestore Rules Tested',
    summary:
      'Per-contact isolated 7-category memory architecture with approval queues, duplicate/conflict detection, sensitive-data exclusion, and prompt-injection guards.',
    deliverables: [
      '7-category contact-isolated memory architecture with approval workflow',
      'Duplicate & conflict preservation and sensitive-data exclusion',
      'Zero cross-contact leakage during AI context retrieval',
    ],
  },
  {
    phase: 6,
    title: 'Native Android Companion & Pakistani Urdu Voice Engine',
    status: 'Tested',
    webStatus: 'Tested',
    backendStatus: 'Tested',
    androidStatus: 'Implemented',
    verificationScope:
      'Web/Backend + Cloud TTS Runtime Tested; Android Windows CI Build + JUnit4 Unit Tests Passed; Real-Device Runtime Not Yet Verified',
    summary:
      'Kotlin + Jetpack Compose companion with single-use pairing codes, device revocation, WhatsApp-only NotificationListenerService, RemoteInput reply, and Gemini Cloud Urdu TTS.',
    deliverables: [
      'Single-use 5-minute pairing codes, device sync, and instant revocation',
      'WhatsApp-only NotificationListenerService and RemoteInput dispatch',
      'Pakistani Urdu, Roman Urdu & English Gemini 3.8 Flash Lite TTS + mixed-language segmentation',
    ],
  },
  {
    phase: 7,
    title: 'Communication Intelligence, Free Multi-Provider AI & Luxury UI',
    status: 'Tested',
    webStatus: 'Tested',
    backendStatus: 'Tested',
    androidStatus: 'Implemented',
    verificationScope:
      'Web/Backend Runtime Tested; Android Windows CI JUnit4 Unit Tests + Debug APK Assembly Passed; Real-Device Runtime Pending',
    summary:
      'WhatsApp notification triage, missed-call intelligence, approval-gated Smart Reply drafting, confirmation-only suggestion cards, strict free-only 5-provider AI routing (Gemini 4 Hydrogen + Groq + SambaNova Cloud + Cloudflare + OpenRouter :free, paid & removed providers blocked), clean TTS speech normalization, and unified 12-theme Luxury Design System.',
    deliverables: [
      'WhatsApp event normalization, priority scoring, deadlines & missed-call triage',
      'Approval-gated Smart Reply drafting, contact mapping, and coverage-disclosed summaries',
      'Free-only 5-provider AI router with configurable priority order, quota cooldown rotation, privacy consent, and $0.00 enforcement',
      'Natural expressive TTS text normalization (separating clean spoken text from UI display)',
      'Unified 12-theme Luxury Design System across Web & Android with Theme Studio, Activity History management, and reduced-motion support',
    ],
  },
  {
    phase: 8,
    title: 'Tasks, Reminders, Automations & Luxury Theme Studio',
    status: 'Tested',
    webStatus: 'Tested',
    backendStatus: 'Tested',
    androidStatus: 'Implemented',
    verificationScope:
      'Web/Backend + Firestore Rules Runtime Tested; Android Windows CI JUnit4 Unit Tests + Debug APK Assembly Passed; Real-Device Runtime Pending',
    summary:
      'Full Tasks management, timezone-aware smart reminders with snooze/reschedule/catch-up, approval-gated automation rules & execution history, Emergency Pause enforcement, multilingual NL commands (English/Urdu/Roman Urdu), WhatsApp-to-Task/Reminder conversion, and 12 animated Luxury Gradient Themes.',
    deliverables: [
      'Full Task CRUD, priorities, categories, recurrence, overdue tracking, Calendar & Timeline views, and completion statistics',
      'Smart Reminders with snooze, reschedule, recurrence, duplicate prevention, delivery/permission state, and restart catch-up reconciliation',
      'Automation Rules CRUD, triggers/conditions/actions, execution audit logs, retry caps, deduplication, and Emergency Pause lock',
      'English/Urdu/Roman Urdu AI task/reminder commands & confirmed WhatsApp suggestion conversion',
    ],
  },
  {
    phase: 9,
    title: 'Contact Intelligence & End-to-End Reply Orchestration',
    status: 'In Progress',
    webStatus: 'Implemented',
    backendStatus: 'Implemented',
    androidStatus: 'Implemented',
    verificationScope: 'Partial security implementation and CI tests verified; authenticated Web + Android E2E acceptance pending',
    summary:
      'Complete contact authorization policies, unknown-sender workflows, and cross-device Android reply orchestration remain in progress; existing trust controls and persisted approval gates are not yet end-to-end accepted.',
    deliverables: [
      'Individual contact authorization rules and unknown contact policies',
      'Automated RemoteInput inline reply and Android intent fallback orchestration',
    ],
  },
  {
    phase: 10,
    title: 'Final Security Audit, E2E Verification & Production Deployment',
    status: 'Planned',
    webStatus: 'Planned',
    backendStatus: 'Planned',
    androidStatus: 'Planned',
    verificationScope: 'Planned — Not Implemented Yet',
    summary:
      'Full cross-app Web + Android synchronization verification, production hardening audit, and deployment readiness.',
    deliverables: [
      'Cross-app Web + Android end-to-end verification',
      'Final security audit and production deployment sign-off',
    ],
  },
];

export const CURRENT_ACTIVE_PHASE = 9;

export function getPhaseStatusRecord(phase: number): PhaseStatusRecord | undefined {
  return PHASE_STATUS_REGISTRY.find((p) => p.phase === phase);
}

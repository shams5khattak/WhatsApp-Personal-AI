import { useEffect, useRef, useState } from 'react';
import {
  AlertTriangle,
  ArrowRight,
  Bot,
  CheckCircle2,
  Clock,
  HelpCircle,
  Loader2,
  Mic,
  PauseCircle,
  PlayCircle,
  RefreshCw,
  RotateCcw,
  Send,
  Square,
  Trash2,
  Volume2,
  VolumeX,
  X,
  XCircle,
} from 'lucide-react';
import { NAVIGATION_ITEMS } from '../data/navigation';
import { safeTrim } from '../utils/safeString';
import type {
  MicPermissionState,
  PlaybackStatus,
  VoicePhaseState,
} from '../hooks/useVoiceAssistant';
import type {
  AiChatResponse,
  NavSectionId,
  PendingSensitiveAction,
  SystemStatusResponse,
} from '../types/system';

export interface AssistantMessageItem {
  id: string;
  role: 'user' | 'assistant';
  text: string;
  timestamp: string;
  meta?: Omit<AiChatResponse, 'reply'>;
}

interface AiAssistantViewProps {
  status: SystemStatusResponse;
  messages: AssistantMessageItem[];
  onSendMessage: (text: string) => Promise<void>;
  onClearConversation: () => void;
  onResolvePendingAction: (
    messageId: string,
    actionId: string,
    decision: 'approve' | 'cancel',
  ) => Promise<void>;
  onNavigate: (section: NavSectionId) => void;
  onToggleEmergencyPause: () => void;
  pauseUpdating: boolean;
  sending: boolean;
  streamingReply: string | null;
  processingStage: string | null;
  onCancelStreaming: () => void;
  error: string | null;
  lastFailedPrompt: string | null;
  onRetryLastPrompt: () => void;
  voiceControls: {
    micSupported: boolean;
    ttsSupported: boolean;
    micPermission: MicPermissionState;
    isRecording: boolean;
    isTranscribing: boolean;
    isSpeaking: boolean;
    playbackStatus: PlaybackStatus;
    activeVoiceLabel: string | null;
    audioLevel: number;
    recordingSeconds: number;
    voiceError: string | null;
    clearVoiceError: () => void;
    cloudTtsAvailable: boolean;
    lastSpokenText: string | null;
    onStartRecording: () => Promise<boolean>;
    onStopAndTranscribe: () => Promise<{ transcript: string; detectedLanguage: string; emptyAudio: boolean } | null>;
    onCancelRecording: () => void;
    onSpeakText: (text: string, detectedLanguage?: string, forceSpeak?: boolean) => Promise<void> | void;
    onPauseSpeaking: () => void;
    onResumeSpeaking: () => void;
    onStopSpeaking: () => void;
    onRepeatLast: () => boolean;
    onToggleSpokenMute: () => Promise<void>;
  };
}

const EXAMPLE_COMMANDS: Array<{ label: string; prompt: string }> = [
  {
    label: 'Roman Urdu reminder',
    prompt: 'Kal subah 10 baje mujhe study ke liye yaad dilana.',
  },
  {
    label: 'Clarification (missing time)',
    prompt: 'Kal mujhe yaad dilana.',
  },
  {
    label: 'Clarification (missing message)',
    prompt: 'Ahmed ko message bhejo.',
  },
  {
    label: 'Prepare WhatsApp draft',
    prompt: 'Umar ko WhatsApp message tayyar karo ke main 10 baje aa raha hoon.',
  },
  {
    label: 'List pending tasks',
    prompt: 'Aaj ke tamam pending tasks dikhao.',
  },
  {
    label: 'Open Voice Settings',
    prompt: 'Voice settings kholo.',
  },
];

function formatTime(iso: string): string {
  try {
    return new Intl.DateTimeFormat('en-US', {
      hour: '2-digit',
      minute: '2-digit',
    }).format(new Date(iso));
  } catch {
    return '';
  }
}

function formatDuration(seconds: number): string {
  const m = Math.floor(seconds / 60);
  const s = seconds % 60;
  return `${String(m).padStart(2, '0')}:${String(s).padStart(2, '0')}`;
}

function getSectionLabel(section: NavSectionId): string {
  return NAVIGATION_ITEMS.find((i) => i.id === section)?.label ?? section;
}

function renderExecutionStatusLabel(status: string): string {
  switch (status) {
    case 'executed':
      return 'Executed';
    case 'requires_approval':
      return 'Awaiting Approval';
    case 'capability_unavailable':
      return 'Requires Later Phase';
    case 'validation_error':
      return 'Validation Error';
    default:
      return status;
  }
}

function getMicPermissionLabel(perm: MicPermissionState): string {
  switch (perm) {
    case 'granted':
      return 'Mic Allowed';
    case 'denied':
      return 'Mic Denied';
    case 'unsupported':
      return 'Mic Unsupported';
    default:
      return 'Mic Ready on Click';
  }
}

function getVoicePhaseLabel(phase: VoicePhaseState): string {
  switch (phase) {
    case 'listening':
      return 'Listening';
    case 'transcribing':
      return 'Transcribing';
    case 'thinking':
      return 'Thinking';
    case 'loading':
      return 'Loading Audio';
    case 'speaking':
      return 'Playing';
    case 'paused':
      return 'Paused';
    case 'stopped':
      return 'Stopped';
    case 'error':
      return 'Error';
    default:
      return 'Idle';
  }
}

export function AiAssistantView({
  status,
  messages,
  onSendMessage,
  onClearConversation,
  onResolvePendingAction,
  onNavigate,
  onToggleEmergencyPause,
  pauseUpdating,
  sending,
  streamingReply,
  processingStage,
  onCancelStreaming,
  error,
  lastFailedPrompt,
  onRetryLastPrompt,
  voiceControls,
}: AiAssistantViewProps) {
  const [input, setInput] = useState('');
  const [transcriptReviewLang, setTranscriptReviewLang] = useState<string | null>(null);
  const [confirmClear, setConfirmClear] = useState(false);
  const [resolvingActionId, setResolvingActionId] = useState<string | null>(null);
  const [localPlaybackNotice, setLocalPlaybackNotice] = useState<string | null>(null);
  const scrollEndRef = useRef<HTMLDivElement | null>(null);

  const voicePhase: VoicePhaseState = voiceControls.isRecording
    ? 'listening'
    : voiceControls.isTranscribing
      ? 'transcribing'
      : sending
        ? 'thinking'
        : voiceControls.playbackStatus === 'loading'
          ? 'loading'
          : voiceControls.playbackStatus === 'playing'
            ? 'speaking'
            : voiceControls.playbackStatus === 'paused'
              ? 'paused'
              : voiceControls.playbackStatus === 'stopped'
                ? 'stopped'
                : voiceControls.playbackStatus === 'error'
                  ? 'error'
                  : 'idle';

  useEffect(() => {
    scrollEndRef.current?.scrollIntoView({ behavior: 'smooth' });
  }, [messages.length, sending, voiceControls.isTranscribing]);

  const handleVoicePlaybackShortcut = (text: string): boolean => {
    const normalized = safeTrim(text).toLowerCase().replace(/[.!?]+$/, '');
    if (
      normalized === 'stop speaking' ||
      normalized === 'stop talking' ||
      normalized === 'chup ho jao' ||
      normalized === 'awaz band karo'
    ) {
      voiceControls.onStopSpeaking();
      setLocalPlaybackNotice('Spoken output stopped.');
      return true;
    }
    if (
      normalized === 'repeat your last answer' ||
      normalized === 'repeat last answer' ||
      normalized === 'repeat last response' ||
      normalized === 'dobara bolo'
    ) {
      const lastAssistant = [...messages].reverse().find((m) => m.role === 'assistant');
      const ok = voiceControls.onRepeatLast() || Boolean(lastAssistant);
      if (lastAssistant && !voiceControls.lastSpokenText) {
        voiceControls.onSpeakText(
          lastAssistant.text,
          lastAssistant.meta?.detectedLanguage,
          true,
        );
      }
      setLocalPlaybackNotice(
        ok ? 'Replaying last AI response.' : 'No previous AI response to repeat yet.',
      );
      return true;
    }
    return false;
  };

  const handleSubmit = async (e?: React.FormEvent) => {
    if (e) e.preventDefault();
    const trimmed = safeTrim(input);
    if (!trimmed || sending || voiceControls.isTranscribing || status.emergencyPause) return;
    setLocalPlaybackNotice(null);
    setTranscriptReviewLang(null);
    setInput('');

    if (handleVoicePlaybackShortcut(trimmed)) {
      return;
    }

    voiceControls.onStopSpeaking();
    await onSendMessage(trimmed);
  };

  const handleKeyDown = (e: React.KeyboardEvent<HTMLTextAreaElement>) => {
    if (e.key === 'Enter' && !e.shiftKey) {
      e.preventDefault();
      void handleSubmit();
    }
  };

  const handleStopAndTranscribe = async () => {
    const result = await voiceControls.onStopAndTranscribe();
    if (result && !result.emptyAudio && safeTrim(result.transcript)) {
      setInput(safeTrim(result.transcript));
      setTranscriptReviewLang(result.detectedLanguage || 'English');
      setLocalPlaybackNotice(null);
    }
  };

  const handleActionDecision = async (
    messageId: string,
    action: PendingSensitiveAction,
    decision: 'approve' | 'cancel',
  ) => {
    setResolvingActionId(action.actionId);
    try {
      await onResolvePendingAction(messageId, action.actionId, decision);
    } finally {
      setResolvingActionId(null);
    }
  };

  const lastAssistantMessage = [...messages].reverse().find((m) => m.role === 'assistant');

  return (
    <div className="flex flex-col rounded-xl border lux-border lux-card min-h-[600px] lg:h-[calc(100vh-8.5rem)] overflow-hidden">
      {/* Assistant & Voice Control Header */}
      <div className="px-5 py-3.5 border-b lux-border lux-surface flex flex-col xl:flex-row xl:items-center justify-between gap-3 shrink-0">
        <div>
          <div className="flex flex-wrap items-center gap-2">
            <Bot className="h-4 w-4 lux-accent shrink-0" />
            <h2 className="font-display text-base font-semibold lux-text">
              AI Voice &amp; Text Assistant
            </h2>
            <span className="text-xs lux-muted opacity-50" aria-hidden="true">
              ·
            </span>
            <span
              className="text-xs font-medium"
              style={{
                color:
                  voicePhase === 'listening'
                    ? 'var(--lux-danger)'
                    : voicePhase === 'speaking'
                      ? 'var(--lux-success)'
                      : voicePhase === 'thinking' || voicePhase === 'transcribing'
                        ? 'var(--lux-warning)'
                        : 'var(--lux-muted)',
              }}
            >
              State: {getVoicePhaseLabel(voicePhase)}
            </span>
          </div>
          <div className="flex flex-wrap items-center gap-2 text-xs lux-muted mt-0.5 font-mono-tabular">
            <span>
              {(status.aiProviders?.find((p) => p.id === status.aiPreferences?.aiProvider)?.displayName ??
                status.aiPreferences?.aiProvider ??
                'Gemini')}{' '}
              · {status.aiEngine.model} · Push-to-talk · {getMicPermissionLabel(voiceControls.micPermission)} · Quota{' '}
              {status.aiEngine.requestsUsedToday}/{status.aiEngine.dailyRequestLimit}
              {status.aiPreferences
                ? ` · Cap $${status.aiPreferences.monthlySpendLimitUsd.toFixed(2)}`
                : ''}
            </span>
            <button
              type="button"
              onClick={() => onNavigate('security')}
              className="font-sans font-medium lux-accent hover:underline whitespace-nowrap"
            >
              Provider Settings
            </button>
          </div>
        </div>

        <div className="flex flex-wrap items-center gap-2 shrink-0">
          {voiceControls.playbackStatus === 'playing' && (
            <button
              type="button"
              onClick={voiceControls.onPauseSpeaking}
              className="inline-flex items-center gap-1.5 h-9 px-3 rounded-lg lux-alert-warning text-xs font-medium hover:opacity-90 whitespace-nowrap"
              style={{ color: 'var(--lux-warning)' }}
            >
              <PauseCircle className="h-3.5 w-3.5" />
              <span>Pause</span>
            </button>
          )}

          {voiceControls.playbackStatus === 'paused' && (
            <button
              type="button"
              onClick={voiceControls.onResumeSpeaking}
              className="lux-btn-success inline-flex items-center gap-1.5 h-9 px-3 rounded-lg text-xs font-medium whitespace-nowrap"
            >
              <PlayCircle className="h-3.5 w-3.5" />
              <span>Resume</span>
            </button>
          )}

          {(voiceControls.playbackStatus === 'playing' ||
            voiceControls.playbackStatus === 'paused' ||
            voiceControls.playbackStatus === 'loading') && (
            <button
              type="button"
              onClick={voiceControls.onStopSpeaking}
              className="lux-btn-danger inline-flex items-center gap-1.5 h-9 px-3 rounded-lg text-xs font-medium whitespace-nowrap"
            >
              <Square className="h-3 w-3 fill-current" />
              <span>Stop</span>
            </button>
          )}

          <button
            type="button"
            disabled={!lastAssistantMessage && !voiceControls.lastSpokenText}
            onClick={() => {
              if (lastAssistantMessage) {
                void voiceControls.onSpeakText(
                  lastAssistantMessage.text,
                  lastAssistantMessage.meta?.detectedLanguage,
                  true,
                );
              } else {
                voiceControls.onRepeatLast();
              }
            }}
            className="lux-btn-secondary inline-flex items-center gap-1.5 h-9 px-3 rounded-lg text-xs font-medium disabled:opacity-40 whitespace-nowrap"
          >
            <RotateCcw className="h-3.5 w-3.5" />
            <span>Repeat</span>
          </button>

          <button
            type="button"
            onClick={() => void voiceControls.onToggleSpokenMute()}
            className="lux-btn-secondary inline-flex items-center gap-1.5 h-9 px-3 rounded-lg text-xs font-medium whitespace-nowrap"
          >
            {status.voicePreferences.voiceResponsesEnabled ? (
              <>
                <Volume2 className="h-3.5 w-3.5" style={{ color: 'var(--lux-success)' }} />
                <span>Voice On</span>
              </>
            ) : (
              <>
                <VolumeX className="h-3.5 w-3.5 lux-muted" />
                <span>Muted</span>
              </>
            )}
          </button>

          {confirmClear ? (
            <div className="flex items-center gap-2">
              <button
                type="button"
                onClick={() => {
                  voiceControls.onStopSpeaking();
                  onClearConversation();
                  setConfirmClear(false);
                }}
                className="lux-btn-danger h-9 px-3 rounded-lg text-xs font-medium whitespace-nowrap"
              >
                Confirm Clear
              </button>
              <button
                type="button"
                onClick={() => setConfirmClear(false)}
                className="lux-btn-secondary h-9 px-3 rounded-lg text-xs font-medium whitespace-nowrap"
              >
                Cancel
              </button>
            </div>
          ) : (
            <button
              type="button"
              onClick={() => setConfirmClear(true)}
              disabled={messages.length === 0 || sending}
              className="lux-btn-secondary inline-flex items-center gap-1.5 h-9 px-3 rounded-lg text-xs font-medium disabled:opacity-40 whitespace-nowrap"
            >
              <Trash2 className="h-3.5 w-3.5" />
              <span>Clear Chat</span>
            </button>
          )}
        </div>
      </div>

      {/* Emergency Pause Lock Notice */}
      {status.emergencyPause && (
        <div
          role="alert"
          className="px-5 py-3.5 lux-alert-danger border-x-0 border-t-0 flex flex-col sm:flex-row sm:items-center justify-between gap-3 shrink-0"
        >
          <div className="flex items-center gap-2.5 text-sm">
            <PauseCircle className="h-4 w-4 shrink-0" style={{ color: 'var(--lux-danger)' }} />
            <span>
              Emergency Pause is active. Microphone recording, transcription, and AI execution are blocked.
            </span>
          </div>
          <button
            type="button"
            onClick={onToggleEmergencyPause}
            disabled={pauseUpdating}
            className="lux-btn-success inline-flex items-center gap-1.5 h-9 px-3.5 rounded-lg text-xs font-medium whitespace-nowrap shrink-0 disabled:opacity-60"
          >
            <PlayCircle className="h-3.5 w-3.5" />
            <span>Resume System</span>
          </button>
        </div>
      )}

      {/* Conversation Thread */}
      <div className="flex-1 overflow-y-auto px-4 sm:px-6 py-5 space-y-5 lux-canvas">
        {messages.length === 0 ? (
          <div className="max-w-2xl mx-auto py-6 space-y-6">
            <div className="space-y-2">
              <h3 className="font-display text-lg font-semibold lux-text">
                Voice &amp; Text Personal Secretary
              </h3>
              <p className="text-sm lux-muted leading-relaxed">
                Click <strong>Start Recording</strong> for push-to-talk speech input or type directly in English, Urdu, or Roman Urdu (including mixed English + Urdu/Roman Urdu). Recognized speech appears in the editor so you can review or edit names, dates, and times before sending.
              </p>
              <p className="text-xs lux-muted">
                Supported languages: English, Urdu, Roman Urdu only · Microphone activates only on explicit click · Conversation turns persist in your isolated Firestore account.
              </p>
            </div>

            <div className="space-y-2">
              <p className="text-xs font-medium lux-muted">
                Try a command
              </p>
              <div className="grid grid-cols-1 sm:grid-cols-2 gap-2.5">
                {EXAMPLE_COMMANDS.map((item) => (
                  <button
                    key={item.label}
                    type="button"
                    disabled={sending || status.emergencyPause}
                    onClick={() => void onSendMessage(item.prompt)}
                    className="rounded-lg border lux-border lux-surface p-3 text-left hover:border-[var(--lux-primary)] transition-colors disabled:opacity-50"
                  >
                    <span className="block text-xs font-medium lux-accent">
                      {item.label}
                    </span>
                    <span className="block text-sm lux-text mt-1">
                      {item.prompt}
                    </span>
                  </button>
                ))}
              </div>
            </div>
          </div>
        ) : (
          messages.map((msg) => {
            if (msg.role === 'user') {
              return (
                <div key={msg.id} className="flex justify-end">
                  <div className="max-w-[85%] sm:max-w-[70%] rounded-xl lux-btn-primary px-4 py-3 space-y-1">
                    <p dir="auto" className="text-sm whitespace-pre-wrap leading-relaxed">{msg.text}</p>
                    <p className="text-[11px] font-mono-tabular opacity-80 text-right">
                      You · {formatTime(msg.timestamp)}
                    </p>
                  </div>
                </div>
              );
            }

            const meta = msg.meta;
            const intentAnalysis = meta?.intentAnalysis;
            const entities = intentAnalysis?.entities;
            const entitySummary = entities
              ? ([
                  entities.contactName ? `Contact: ${entities.contactName}` : null,
                  entities.title ? `Title: ${entities.title}` : null,
                  entities.date ? `Date: ${entities.date}` : null,
                  entities.time ? `Time: ${entities.time}` : null,
                  entities.query ? `Query: ${entities.query}` : null,
                ].filter(Boolean) as string[])
              : [];

            return (
              <div key={msg.id} className="flex justify-start">
                <div className="max-w-[92%] sm:max-w-[82%] rounded-xl border lux-border lux-surface p-4 space-y-3">
                  <div className="flex flex-wrap items-center justify-between gap-2 border-b lux-border pb-2">
                    <div className="flex flex-wrap items-center gap-x-2 gap-y-1 text-xs lux-muted">
                      <span className="font-medium lux-text">
                        AI Secretary
                      </span>
                      {meta?.detectedLanguage && (
                        <>
                          <span aria-hidden="true">·</span>
                          <span>{meta.detectedLanguage}</span>
                        </>
                      )}
                      {intentAnalysis && (
                        <>
                          <span aria-hidden="true">·</span>
                          <span className="font-mono">{intentAnalysis.intent}</span>
                          <span aria-hidden="true">·</span>
                          <span className="font-mono tabular-nums">
                            {Math.round((intentAnalysis.confidence ?? 0) * 100)}%
                          </span>
                        </>
                      )}
                      {meta?.providerUsed && (
                        <>
                          <span aria-hidden="true">·</span>
                          <span className="font-mono">{meta.providerUsed}</span>
                        </>
                      )}
                      {meta?.model && (
                        <>
                          <span aria-hidden="true">·</span>
                          <span className="font-mono">{meta.model}</span>
                        </>
                      )}
                      {typeof meta?.estimatedCostUsd === 'number' && meta.estimatedCostUsd > 0 && (
                        <>
                          <span aria-hidden="true">·</span>
                          <span className="font-mono tabular-nums">
                            ~${meta.estimatedCostUsd.toFixed(5)}
                          </span>
                        </>
                      )}
                      {typeof meta?.latencyMs === 'number' && (
                        <>
                          <span aria-hidden="true">·</span>
                          <span className="font-mono tabular-nums">{meta.latencyMs}ms</span>
                        </>
                      )}
                      <span aria-hidden="true">·</span>
                      <span className="font-mono tabular-nums">{formatTime(msg.timestamp)}</span>
                    </div>

                    {(voiceControls.ttsSupported || voiceControls.cloudTtsAvailable) && (
                      <button
                        type="button"
                        onClick={() =>
                          void voiceControls.onSpeakText(
                            msg.text,
                            meta?.detectedLanguage,
                            true,
                          )
                        }
                        className="inline-flex items-center gap-1 text-xs font-medium lux-accent hover:underline whitespace-nowrap"
                      >
                        <Volume2 className="h-3.5 w-3.5" />
                        <span>Speak</span>
                      </button>
                    )}
                  </div>

                  {meta?.fallbackTriggered && (
                    <div className="rounded-lg lux-alert-warning px-3 py-2 text-xs">
                      Fallback disclosure: {meta.fallbackReason || 'Switched to fallback provider as explicitly permitted.'}
                    </div>
                  )}

                  <p dir="auto" className="text-sm lux-text whitespace-pre-wrap leading-relaxed">
                    {msg.text}
                  </p>

                  {intentAnalysis?.requires_clarification && (
                    <div
                      className="flex items-start gap-2 pt-2 border-t lux-border text-xs"
                      style={{ color: 'var(--lux-warning)' }}
                    >
                      <HelpCircle className="h-4 w-4 shrink-0 mt-0.5" />
                      <span>
                        Clarification required: missing details were not invented. Reply by voice or text below.
                      </span>
                    </div>
                  )}

                  {entitySummary.length > 0 && (
                    <div className="pt-2 border-t lux-border text-xs lux-muted">
                      Extracted: {entitySummary.join(' · ')}
                    </div>
                  )}

                  {meta?.memoryRetrieval?.status === 'matched' &&
                    meta.memoryRetrieval.memoriesUsedCount > 0 && (
                      <div
                        className="pt-2 border-t lux-border text-xs font-mono tabular-nums"
                        style={{ color: 'var(--lux-success)' }}
                      >
                        Contact context: {meta.memoryRetrieval.matchedContactName} (
                        {meta.memoryRetrieval.memoriesUsedCount} isolated{' '}
                        {meta.memoryRetrieval.memoriesUsedCount === 1 ? 'memory' : 'memories'},{' '}
                        {meta.memoryRetrieval.retrievalMs}ms)
                      </div>
                    )}

                  {meta?.memoryRetrieval?.status === 'disabled' && (
                    <div className="pt-2 border-t lux-border text-xs lux-muted">
                      Contact memory is disabled for{' '}
                      {meta.memoryRetrieval.matchedContactName ?? 'this contact'}.
                    </div>
                  )}

                  {meta?.functionExecutions && meta.functionExecutions.length > 0 && (
                    <div className="pt-2 border-t lux-border space-y-2">
                      <p className="text-xs font-medium lux-muted">
                        Function Execution Status
                      </p>
                      <div className="divide-y divide-[var(--lux-border)]">
                        {meta.functionExecutions.map((fn) => (
                          <div key={fn.id} className="py-1.5 text-xs space-y-0.5">
                            <div className="flex items-center justify-between gap-3">
                              <span className="font-mono font-medium lux-text">
                                {fn.name}
                              </span>
                              <span
                                className="font-medium whitespace-nowrap"
                                style={{
                                  color:
                                    fn.status === 'executed'
                                      ? 'var(--lux-success)'
                                      : fn.status === 'validation_error'
                                        ? 'var(--lux-danger)'
                                        : 'var(--lux-warning)',
                                }}
                              >
                                {renderExecutionStatusLabel(fn.status)}
                              </span>
                            </div>
                            <p className="lux-muted">{fn.summary}</p>
                          </div>
                        ))}
                      </div>
                    </div>
                  )}

                  {meta?.pendingAction && (
                    <div className="pt-3 border-t lux-border space-y-2.5">
                      <div className="flex items-center justify-between gap-2">
                        <span className="text-xs font-semibold lux-text">
                          {meta.pendingAction.title}
                        </span>
                        <span className="text-xs font-mono lux-muted capitalize">
                          {meta.pendingAction.status}
                        </span>
                      </div>

                      {meta.pendingAction.functionName === 'prepare_whatsapp_message' ? (
                        <p className="text-xs lux-text lux-surface-elevated border lux-border rounded-lg p-2.5">
                          {String(meta.pendingAction.payload.messageText ?? '')}
                        </p>
                      ) : meta.pendingAction.functionName === 'create_task' ? (
                        <div className="text-xs lux-text lux-surface-elevated border lux-border rounded-lg p-2.5 space-y-1">
                          <p className="font-semibold">
                            Task: {String(meta.pendingAction.payload.title ?? 'Untitled Task')}
                          </p>
                          <p className="font-mono-tabular lux-muted">
                            Priority: {String(meta.pendingAction.payload.priority ?? 'normal')} · Category:{' '}
                            {String(meta.pendingAction.payload.category ?? 'general')} · Recurrence:{' '}
                            {String(meta.pendingAction.payload.recurrence ?? 'none')}
                          </p>
                          {Boolean(
                            meta.pendingAction.payload.dueDate ||
                              meta.pendingAction.payload.dueTime,
                          ) && (
                            <p className="font-mono-tabular lux-muted">
                              Deadline:{' '}
                              {[
                                meta.pendingAction.payload.dueDate,
                                meta.pendingAction.payload.dueTime,
                                meta.pendingAction.payload.timezone,
                              ]
                                .filter(Boolean)
                                .map((item) => String(item))
                                .join(' · ')}
                            </p>
                          )}
                        </div>
                      ) : meta.pendingAction.functionName === 'create_reminder' ? (
                        <div className="text-xs lux-text lux-surface-elevated border lux-border rounded-lg p-2.5 space-y-1">
                          <p className="font-semibold">
                            Reminder: {String(meta.pendingAction.payload.title ?? 'Smart Reminder')}
                          </p>
                          <p className="font-mono-tabular lux-muted">
                            Schedule:{' '}
                            {[
                              meta.pendingAction.payload.scheduledDate,
                              meta.pendingAction.payload.scheduledTime,
                              meta.pendingAction.payload.timezone,
                            ]
                              .filter(Boolean)
                              .map((item) => String(item))
                              .join(' · ')}{' '}
                            · Repeat: {String(meta.pendingAction.payload.recurrence ?? 'none')}
                          </p>
                          {Boolean(meta.pendingAction.payload.message) && (
                            <p>{String(meta.pendingAction.payload.message)}</p>
                          )}
                        </div>
                      ) : (
                        <div className="text-xs lux-text lux-surface-elevated border lux-border rounded-lg p-2.5 space-y-1">
                          <p className="font-semibold">
                            Automation Rule: {String(meta.pendingAction.payload.name ?? 'Safe Rule')}
                          </p>
                          <p className="font-mono-tabular lux-muted">
                            Trigger: {String(meta.pendingAction.payload.triggerType ?? '')} → Action:{' '}
                            {String(meta.pendingAction.payload.actionType ?? '')}
                          </p>
                        </div>
                      )}

                      <p className="text-xs lux-muted">
                        {meta.pendingAction.deliveryLimitation}
                      </p>

                      {meta.pendingAction.status === 'pending' ? (
                        <div className="flex flex-wrap items-center gap-2 pt-1">
                          <button
                            type="button"
                            disabled={
                              resolvingActionId === meta.pendingAction.actionId ||
                              status.emergencyPause
                            }
                            onClick={() =>
                              void handleActionDecision(
                                msg.id,
                                meta.pendingAction!,
                                'approve',
                              )
                            }
                            className="lux-btn-primary inline-flex items-center gap-1.5 h-9 px-3.5 rounded-lg text-xs font-semibold disabled:opacity-50 whitespace-nowrap"
                          >
                            <CheckCircle2 className="h-3.5 w-3.5" />
                            <span>
                              {meta.pendingAction.functionName === 'prepare_whatsapp_message'
                                ? 'Approve Draft'
                                : 'Confirm & Save'}
                            </span>
                          </button>
                          <button
                            type="button"
                            disabled={
                              resolvingActionId === meta.pendingAction.actionId ||
                              status.emergencyPause
                            }
                            onClick={() =>
                              void handleActionDecision(
                                msg.id,
                                meta.pendingAction!,
                                'cancel',
                              )
                            }
                            className="lux-btn-secondary inline-flex items-center gap-1.5 h-9 px-3.5 rounded-lg text-xs font-medium disabled:opacity-50 whitespace-nowrap"
                          >
                            <XCircle className="h-3.5 w-3.5" />
                            <span>Cancel</span>
                          </button>
                        </div>
                      ) : (
                        <p
                          className="text-xs font-medium"
                          style={{ color: 'var(--lux-success)' }}
                        >
                          {meta.pendingAction.status === 'approved'
                            ? meta.pendingAction.functionName === 'prepare_whatsapp_message'
                              ? 'Draft approved by user. Waiting for Android companion to dispatch.'
                              : 'Confirmed and saved to your workspace.'
                            : 'Action cancelled by user.'}
                        </p>
                      )}
                    </div>
                  )}

                  {meta?.navigateTo && (
                    <div className="pt-2 border-t lux-border">
                      <button
                        type="button"
                        onClick={() => onNavigate(meta.navigateTo!)}
                        className="lux-btn-secondary inline-flex items-center gap-1.5 h-9 px-3.5 rounded-lg text-xs font-medium whitespace-nowrap"
                      >
                        <span>Open {getSectionLabel(meta.navigateTo)}</span>
                        <ArrowRight className="h-3.5 w-3.5" />
                      </button>
                    </div>
                  )}
                </div>
              </div>
            );
          })
        )}

        {voiceControls.isTranscribing && (
          <div className="flex justify-start">
            <div className="rounded-xl border lux-border lux-surface px-4 py-3 flex items-center gap-2.5 text-sm lux-muted">
              <Loader2 className="h-4 w-4 animate-spin lux-accent" />
              <span>Transcribing recorded speech with Gemini...</span>
            </div>
          </div>
        )}

        {sending && (
          <div className="flex justify-start">
            <div className="max-w-[92%] sm:max-w-[82%] rounded-xl border lux-border lux-surface p-4 space-y-2.5">
              <div className="flex items-center justify-between gap-4">
                <div className="flex items-center gap-2 text-xs font-medium lux-muted">
                  <Loader2 className="h-3.5 w-3.5 animate-spin lux-accent" />
                  <span>{processingStage ?? 'Processing request...'}</span>
                </div>
                <button
                  type="button"
                  onClick={onCancelStreaming}
                  className="inline-flex items-center gap-1 text-xs font-medium hover:underline whitespace-nowrap"
                  style={{ color: 'var(--lux-danger)' }}
                >
                  <Square className="h-3 w-3 fill-current" />
                  <span>Cancel</span>
                </button>
              </div>
              {streamingReply && (
                <p className="text-sm lux-text whitespace-pre-wrap leading-relaxed">
                  {streamingReply}
                </p>
              )}
            </div>
          </div>
        )}

        <div ref={scrollEndRef} />
      </div>

      {/* Live Recording Meter Bar (active only during actual microphone capture) */}
      {voiceControls.isRecording && (
        <div className="px-5 py-3 lux-alert-danger border-x-0 border-b-0 flex flex-col sm:flex-row sm:items-center justify-between gap-3 shrink-0">
          <div className="flex items-center gap-3 min-w-0 flex-1">
            <Mic className="h-4 w-4 shrink-0" style={{ color: 'var(--lux-danger)' }} />
            <span
              className="text-xs font-semibold whitespace-nowrap"
              style={{ color: 'var(--lux-danger)' }}
            >
              Recording
            </span>
            <span className="font-mono text-xs tabular-nums lux-text whitespace-nowrap">
              {formatDuration(voiceControls.recordingSeconds)}
            </span>
            <div
              aria-label="Live microphone input level"
              className="flex-1 max-w-xs h-2 rounded-full lux-surface-interactive overflow-hidden"
            >
              <div
                className="h-full transition-transform duration-75 origin-left"
                style={{
                  backgroundColor: 'var(--lux-danger)',
                  transform: `scaleX(${Math.max(0.04, voiceControls.audioLevel / 100)})`,
                }}
              />
            </div>
          </div>
          <div className="flex items-center gap-2 shrink-0">
            <button
              type="button"
              onClick={() => void handleStopAndTranscribe()}
              className="lux-btn-success inline-flex items-center gap-1.5 h-9 px-3.5 rounded-lg text-xs font-medium whitespace-nowrap"
            >
              <Square className="h-3 w-3 fill-current" />
              <span>Stop &amp; Transcribe</span>
            </button>
            <button
              type="button"
              onClick={voiceControls.onCancelRecording}
              className="lux-btn-secondary inline-flex items-center gap-1 h-9 px-3 rounded-lg text-xs font-medium whitespace-nowrap"
              style={{ color: 'var(--lux-danger)' }}
            >
              <X className="h-3.5 w-3.5" />
              <span>Cancel</span>
            </button>
          </div>
        </div>
      )}

      {/* Transcript Review Notice */}
      {transcriptReviewLang && !voiceControls.isRecording && (
        <div className="px-5 py-2.5 lux-alert-success border-x-0 border-b-0 flex items-center justify-between gap-3 text-xs shrink-0">
          <span>
            Recognized speech ({transcriptReviewLang}): review or edit names, dates, and message text below before sending.
          </span>
          <button
            type="button"
            onClick={() => setTranscriptReviewLang(null)}
            className="font-medium lux-accent hover:underline whitespace-nowrap shrink-0"
          >
            Dismiss
          </button>
        </div>
      )}

      {/* Playback / Voice / API Error Notices */}
      {localPlaybackNotice && (
        <div className="px-5 py-2 lux-surface-elevated border-t lux-border flex items-center justify-between text-xs lux-text shrink-0">
          <span>{localPlaybackNotice}</span>
          <button
            type="button"
            onClick={() => setLocalPlaybackNotice(null)}
            className="font-medium lux-accent hover:underline"
          >
            Dismiss
          </button>
        </div>
      )}

      {(voiceControls.voiceError || error) && (
        <div
          role="alert"
          className="px-5 py-3 lux-alert-warning border-x-0 border-b-0 flex flex-col sm:flex-row sm:items-center justify-between gap-3 shrink-0"
        >
          <div className="flex items-center gap-2 text-xs sm:text-sm">
            <AlertTriangle className="h-4 w-4 shrink-0" style={{ color: 'var(--lux-warning)' }} />
            <span>{voiceControls.voiceError ?? error}</span>
          </div>
          <div className="flex items-center gap-2 shrink-0">
            {voiceControls.voiceError && (
              <button
                type="button"
                onClick={voiceControls.clearVoiceError}
                className="lux-btn-secondary h-8 px-3 rounded-lg text-xs font-medium whitespace-nowrap"
              >
                Dismiss
              </button>
            )}
            {lastFailedPrompt && error && (
              <button
                type="button"
                onClick={onRetryLastPrompt}
                disabled={sending || status.emergencyPause}
                className="lux-btn-secondary inline-flex items-center gap-1.5 h-8 px-3 rounded-lg text-xs font-medium whitespace-nowrap disabled:opacity-50"
              >
                <RefreshCw className="h-3.5 w-3.5" />
                <span>Retry</span>
              </button>
            )}
          </div>
        </div>
      )}

      {/* Composer with Push-to-Talk Voice + Text Fallback */}
      <form
        onSubmit={handleSubmit}
        className="p-4 border-t lux-border lux-surface shrink-0"
      >
        <div className="flex flex-col sm:flex-row items-stretch sm:items-end gap-3">
          <div className="flex-1">
            <label htmlFor="ai-command-input" className="sr-only">
              Message or edit recognized speech
            </label>
            <textarea
              id="ai-command-input"
              dir="auto"
              rows={2}
              maxLength={2000}
              value={input}
              onChange={(e) => setInput(e.target.value)}
              onKeyDown={handleKeyDown}
              disabled={sending || voiceControls.isTranscribing || status.emergencyPause}
              placeholder={
                status.emergencyPause
                  ? 'Resume system to use voice or text commands...'
                  : 'Speak with Start Recording or type in English, Urdu, or Roman Urdu...'
              }
              className="w-full rounded-lg border lux-border lux-surface-elevated px-3.5 py-2.5 text-sm lux-text placeholder:text-[var(--lux-muted)] focus:outline-none focus:ring-2 focus:ring-[var(--lux-primary)] resize-none disabled:opacity-50"
            />
          </div>

          <div className="flex flex-wrap items-center justify-between sm:justify-end gap-2.5 shrink-0">
            <span className="text-xs font-mono-tabular lux-muted flex items-center gap-1 mr-1">
              <Clock className="h-3 w-3" />
              {input.length}/2000
            </span>

            {!voiceControls.isRecording ? (
              <button
                type="button"
                disabled={
                  !voiceControls.micSupported ||
                  voiceControls.isTranscribing ||
                  sending ||
                  status.emergencyPause
                }
                onClick={() => void voiceControls.onStartRecording()}
                className="inline-flex items-center justify-center gap-1.5 h-10 px-4 rounded-lg lux-btn-secondary text-xs sm:text-sm font-medium disabled:opacity-40 whitespace-nowrap shrink-0"
              >
                <Mic className="h-4 w-4 lux-accent" />
                <span>Start Recording</span>
              </button>
            ) : (
              <button
                type="button"
                onClick={() => void handleStopAndTranscribe()}
                className="lux-btn-danger inline-flex items-center justify-center gap-1.5 h-10 px-4 rounded-lg text-xs sm:text-sm font-medium whitespace-nowrap shrink-0"
              >
                <Square className="h-3.5 w-3.5 fill-current" />
                <span>Stop Recording</span>
              </button>
            )}

            <button
              type="submit"
              disabled={
                !safeTrim(input) ||
                sending ||
                voiceControls.isRecording ||
                voiceControls.isTranscribing ||
                status.emergencyPause
              }
              className="inline-flex items-center justify-center gap-2 h-10 px-5 rounded-lg lux-btn-primary text-sm font-semibold disabled:opacity-50 whitespace-nowrap shrink-0"
            >
              <Send className="h-4 w-4" />
              <span>Send</span>
            </button>
          </div>
        </div>
      </form>
    </div>
  );
}

import { useCallback, useEffect, useMemo, useRef, useState } from 'react';
import { safeTrim } from '../utils/safeString';
import { prepareSpeechTextForTts } from '../utils/speechTextNormalizer';
import type {
  CloudVoiceCatalogEntry,
  EnglishAccentOption,
  PreferredLanguage,
  VoiceCapabilitiesResponse,
  VoiceEngineMode,
  VoiceGenderFilter,
  VoicePreferenceState,
  VoiceTranscribeResponse,
  VoiceTtsResponse,
} from '../types/system';

export type MicPermissionState =
  | 'prompt'
  | 'granted'
  | 'denied'
  | 'unsupported';

export type VoicePhaseState =
  | 'idle'
  | 'listening'
  | 'transcribing'
  | 'thinking'
  | 'loading'
  | 'speaking'
  | 'paused'
  | 'stopped'
  | 'error';

export type PlaybackStatus =
  | 'idle'
  | 'loading'
  | 'playing'
  | 'paused'
  | 'stopped'
  | 'error';

export interface BrowserVoiceInfo {
  voiceURI: string;
  name: string;
  lang: string;
  localService: boolean;
}

export interface SpeakPreviewOverrides {
  responseLanguage?: PreferredLanguage;
  speechRate?: number;
  speechPitch?: number;
  selectedVoiceURI?: string | null;
  voiceEngine?: VoiceEngineMode;
  urduVoiceId?: string | null;
  englishAccent?: EnglishAccentOption;
  voiceGender?: VoiceGenderFilter;
}

const PREFERRED_MIME_CANDIDATES = [
  'audio/webm;codecs=opus',
  'audio/webm',
  'audio/mp4',
  'audio/ogg;codecs=opus',
  'audio/ogg',
];

function selectSupportedMimeType(): string | undefined {
  if (typeof window === 'undefined' || typeof MediaRecorder === 'undefined') {
    return undefined;
  }
  if (typeof MediaRecorder.isTypeSupported !== 'function') {
    return undefined;
  }
  return PREFERRED_MIME_CANDIDATES.find((mime) => MediaRecorder.isTypeSupported(mime));
}

function blobToBase64(blob: Blob): Promise<string> {
  return new Promise((resolve, reject) => {
    const reader = new FileReader();
    reader.onloadend = () => {
      if (typeof reader.result === 'string') {
        resolve(reader.result);
      } else {
        reject(new Error('Failed to read recorded audio data.'));
      }
    };
    reader.onerror = () => reject(new Error('Audio file reader error.'));
    reader.readAsDataURL(blob);
  });
}

function base64WavToObjectUrl(base64: string): string {
  const binary = atob(base64);
  const bytes = new Uint8Array(binary.length);
  for (let i = 0; i < binary.length; i++) {
    bytes[i] = binary.charCodeAt(i);
  }
  const blob = new Blob([bytes], { type: 'audio/wav' });
  return URL.createObjectURL(blob);
}

function containsUrduArabicScript(text: string): boolean {
  return /[\u0600-\u06FF\u0750-\u077F\uFB50-\uFDFF\uFE70-\uFEFF]/.test(text);
}

function resolveTargetLangTag(
  responsePref: PreferredLanguage,
  englishAccent: EnglishAccentOption,
  detectedLanguage?: string,
  text?: string,
): string {
  const effective =
    responsePref === 'auto'
      ? (detectedLanguage ?? '').toLowerCase()
      : responsePref;

  if (
    effective === 'ur' ||
    (effective.includes('urdu') && !effective.includes('roman')) ||
    (text && containsUrduArabicScript(text))
  ) {
    return 'ur-PK';
  }
  if (englishAccent === 'en-GB') return 'en-GB';
  if (englishAccent === 'en-US') return 'en-US';
  return 'en';
}

export function useVoiceAssistant(params: {
  voicePreferences: VoicePreferenceState;
  emergencyPause: boolean;
  onQuotaOrStatusSync: () => void;
  getAuthToken: () => Promise<string | null>;
}) {
  const { voicePreferences, emergencyPause, onQuotaOrStatusSync, getAuthToken } = params;

  const micSupported =
    typeof window !== 'undefined' &&
    Boolean(navigator.mediaDevices?.getUserMedia) &&
    typeof window.MediaRecorder !== 'undefined';

  const ttsSupported =
    typeof window !== 'undefined' && 'speechSynthesis' in window;

  const [micPermission, setMicPermission] = useState<MicPermissionState>(
    micSupported ? 'prompt' : 'unsupported',
  );
  const [isRecording, setIsRecording] = useState(false);
  const [isTranscribing, setIsTranscribing] = useState(false);
  const [playbackStatus, setPlaybackStatus] = useState<PlaybackStatus>('idle');
  const [activeVoiceLabel, setActiveVoiceLabel] = useState<string | null>(null);
  const [audioLevel, setAudioLevel] = useState(0);
  const [recordingSeconds, setRecordingSeconds] = useState(0);
  const [voiceError, setVoiceError] = useState<string | null>(null);
  const [availableVoices, setAvailableVoices] = useState<BrowserVoiceInfo[]>([]);
  const [cloudVoices, setCloudVoices] = useState<CloudVoiceCatalogEntry[]>([]);
  const [pakistaniUrduAccentNote, setPakistaniUrduAccentNote] = useState<string>('');
  const [cloudTtsAvailable, setCloudTtsAvailable] = useState<boolean>(false);
  const [lastSpokenText, setLastSpokenText] = useState<string | null>(null);
  const [lastDetectedLang, setLastDetectedLang] = useState<string | undefined>(undefined);

  const mediaRecorderRef = useRef<MediaRecorder | null>(null);
  const mediaStreamRef = useRef<MediaStream | null>(null);
  const audioChunksRef = useRef<Blob[]>([]);
  const cancelledRef = useRef(false);
  const audioContextRef = useRef<AudioContext | null>(null);
  const rafRef = useRef<number | null>(null);
  const timerRef = useRef<number | null>(null);
  const stopResolverRef = useRef<((blob: Blob | null) => void) | null>(null);

  const htmlAudioRef = useRef<HTMLAudioElement | null>(null);
  const htmlAudioObjectUrlRef = useRef<string | null>(null);
  const ttsAbortRef = useRef<AbortController | null>(null);
  const activeUtteranceModeRef = useRef<'none' | 'cloud' | 'browser'>('none');

  const isSpeaking = playbackStatus === 'playing';

  // Fetch verified TTS capabilities & Cloud Voice Catalog from backend
  useEffect(() => {
    let mounted = true;
    fetch('/api/voice/capabilities')
      .then((res) => (res.ok ? res.json() : null))
      .then((data: VoiceCapabilitiesResponse | null) => {
        if (!mounted || !data) return;
        setCloudVoices(Array.isArray(data.cloudVoices) ? data.cloudVoices : []);
        setPakistaniUrduAccentNote(data.pakistaniUrduAccentNote || '');
        setCloudTtsAvailable(Boolean(data.aiConfigured));
      })
      .catch(() => {
        // Non-blocking metadata load
      });
    return () => {
      mounted = false;
    };
  }, []);

  // Silent permission check without activating microphone
  useEffect(() => {
    if (!micSupported) {
      setMicPermission('unsupported');
      return;
    }
    let mounted = true;
    let statusObj: PermissionStatus | null = null;

    if (navigator.permissions?.query) {
      navigator.permissions
        .query({ name: 'microphone' as PermissionName })
        .then((res) => {
          if (!mounted) return;
          statusObj = res;
          if (res.state === 'granted' || res.state === 'denied' || res.state === 'prompt') {
            setMicPermission(res.state);
          }
          res.onchange = () => {
            if (!mounted) return;
            if (res.state === 'granted' || res.state === 'denied' || res.state === 'prompt') {
              setMicPermission(res.state);
            }
          };
        })
        .catch(() => {
          // Some browsers disallow querying microphone permission
        });
    }

    return () => {
      mounted = false;
      if (statusObj) {
        statusObj.onchange = null;
      }
    };
  }, [micSupported]);

  // Enumerate real browser SpeechSynthesis voices
  useEffect(() => {
    if (!ttsSupported) return;

    const loadVoices = () => {
      const voices = window.speechSynthesis.getVoices().map((v) => ({
        voiceURI: v.voiceURI,
        name: v.name,
        lang: v.lang,
        localService: v.localService,
      }));
      setAvailableVoices(voices);
    };

    loadVoices();
    window.speechSynthesis.addEventListener?.('voiceschanged', loadVoices);
    return () => {
      window.speechSynthesis.removeEventListener?.('voiceschanged', loadVoices);
    };
  }, [ttsSupported]);

  const cleanupRecordingResources = useCallback(() => {
    if (rafRef.current !== null) {
      cancelAnimationFrame(rafRef.current);
      rafRef.current = null;
    }
    if (timerRef.current !== null) {
      window.clearInterval(timerRef.current);
      timerRef.current = null;
    }
    if (mediaStreamRef.current) {
      mediaStreamRef.current.getTracks().forEach((track) => track.stop());
      mediaStreamRef.current = null;
    }
    if (audioContextRef.current) {
      audioContextRef.current.close().catch(() => {});
      audioContextRef.current = null;
    }
    mediaRecorderRef.current = null;
    setAudioLevel(0);
    setRecordingSeconds(0);
    setIsRecording(false);
  }, []);

  const cleanupAudioPlayer = useCallback(() => {
    if (ttsAbortRef.current) {
      ttsAbortRef.current.abort();
      ttsAbortRef.current = null;
    }
    if (htmlAudioRef.current) {
      htmlAudioRef.current.onended = null;
      htmlAudioRef.current.onerror = null;
      htmlAudioRef.current.pause();
      htmlAudioRef.current.src = '';
      htmlAudioRef.current = null;
    }
    if (htmlAudioObjectUrlRef.current) {
      URL.revokeObjectURL(htmlAudioObjectUrlRef.current);
      htmlAudioObjectUrlRef.current = null;
    }
    if (ttsSupported) {
      window.speechSynthesis.cancel();
    }
    activeUtteranceModeRef.current = 'none';
  }, [ttsSupported]);

  useEffect(() => {
    return () => {
      cleanupRecordingResources();
      cleanupAudioPlayer();
    };
  }, [cleanupAudioPlayer, cleanupRecordingResources]);

  const stopSpeaking = useCallback(() => {
    cleanupAudioPlayer();
    setActiveVoiceLabel(null);
    setPlaybackStatus((prev) => (prev === 'playing' || prev === 'paused' || prev === 'loading' ? 'stopped' : 'idle'));
  }, [cleanupAudioPlayer]);

  const pauseSpeaking = useCallback(() => {
    if (playbackStatus !== 'playing') return;
    if (activeUtteranceModeRef.current === 'cloud' && htmlAudioRef.current) {
      htmlAudioRef.current.pause();
      setPlaybackStatus('paused');
    } else if (activeUtteranceModeRef.current === 'browser' && ttsSupported) {
      window.speechSynthesis.pause();
      setPlaybackStatus('paused');
    }
  }, [playbackStatus, ttsSupported]);

  const resumeSpeaking = useCallback(() => {
    if (playbackStatus !== 'paused') return;
    if (activeUtteranceModeRef.current === 'cloud' && htmlAudioRef.current) {
      htmlAudioRef.current
        .play()
        .then(() => setPlaybackStatus('playing'))
        .catch(() => {
          setPlaybackStatus('error');
          setVoiceError('Unable to resume cloud audio playback.');
        });
    } else if (activeUtteranceModeRef.current === 'browser' && ttsSupported) {
      window.speechSynthesis.resume();
      setPlaybackStatus('playing');
    }
  }, [playbackStatus, ttsSupported]);

  const hasUrduVoice = useMemo(
    () => availableVoices.some((v) => v.lang.toLowerCase().startsWith('ur')),
    [availableVoices],
  );

  const hasPakistaniUrduVoice = useMemo(
    () => availableVoices.some((v) => v.lang.toLowerCase() === 'ur-pk'),
    [availableVoices],
  );

  const speakViaBrowserSynthesis = useCallback(
    (
      trimmed: string,
      detectedLanguage: string | undefined,
      effectivePrefs: Required<SpeakPreviewOverrides>,
    ) => {
      if (!ttsSupported) {
        setPlaybackStatus('error');
        setVoiceError('Browser SpeechSynthesis is unavailable in this environment.');
        return;
      }

      cleanupAudioPlayer();
      activeUtteranceModeRef.current = 'browser';

      const spokenClean = prepareSpeechTextForTts(trimmed) || trimmed;
      const utterance = new SpeechSynthesisUtterance(spokenClean);
      utterance.rate = effectivePrefs.speechRate;
      utterance.pitch = effectivePrefs.speechPitch;

      const rawVoices = window.speechSynthesis.getVoices();
      const targetLang = resolveTargetLangTag(
        effectivePrefs.responseLanguage,
        effectivePrefs.englishAccent,
        detectedLanguage,
        trimmed,
      );

      let chosenVoice: SpeechSynthesisVoice | undefined;
      if (effectivePrefs.selectedVoiceURI) {
        chosenVoice = rawVoices.find((v) => v.voiceURI === effectivePrefs.selectedVoiceURI);
      }
      if (!chosenVoice && rawVoices.length > 0) {
        const prefix = targetLang.toLowerCase().split('-')[0];
        chosenVoice =
          rawVoices.find((v) => v.lang.toLowerCase() === targetLang.toLowerCase()) ??
          rawVoices.find((v) => v.lang.toLowerCase().startsWith(prefix));
      }

      if (chosenVoice) {
        utterance.voice = chosenVoice;
        utterance.lang = chosenVoice.lang;
        setActiveVoiceLabel(`${chosenVoice.name} (${chosenVoice.lang})`);
      } else {
        utterance.lang = targetLang;
        setActiveVoiceLabel(`Browser default (${targetLang})`);
      }

      utterance.onstart = () => setPlaybackStatus('playing');
      utterance.onpause = () => setPlaybackStatus('paused');
      utterance.onresume = () => setPlaybackStatus('playing');
      utterance.onend = () => {
        activeUtteranceModeRef.current = 'none';
        setPlaybackStatus('idle');
        setActiveVoiceLabel(null);
      };
      utterance.onerror = () => {
        activeUtteranceModeRef.current = 'none';
        setPlaybackStatus('error');
        setActiveVoiceLabel(null);
      };

      setPlaybackStatus('playing');
      window.speechSynthesis.speak(utterance);
    },
    [cleanupAudioPlayer, ttsSupported],
  );

  const speakText = useCallback(
    async (
      text: string,
      detectedLanguage?: string,
      forceSpeak = false,
      overrides?: SpeakPreviewOverrides,
    ) => {
      const trimmed = safeTrim(text);
      if (!trimmed) return;
      setLastSpokenText(trimmed);
      setLastDetectedLang(detectedLanguage);

      if (!forceSpeak && !voicePreferences.voiceResponsesEnabled) return;
      if (emergencyPause) {
        setVoiceError('Emergency Pause is active. Speech output is paused.');
        return;
      }

      setVoiceError(null);

      const effectivePrefs: Required<SpeakPreviewOverrides> = {
        responseLanguage: overrides?.responseLanguage ?? voicePreferences.responseLanguage,
        speechRate: overrides?.speechRate ?? voicePreferences.speechRate,
        speechPitch: overrides?.speechPitch ?? voicePreferences.speechPitch,
        selectedVoiceURI:
          overrides?.selectedVoiceURI !== undefined
            ? overrides.selectedVoiceURI
            : voicePreferences.selectedVoiceURI,
        voiceEngine: overrides?.voiceEngine ?? voicePreferences.voiceEngine ?? 'auto',
        urduVoiceId:
          overrides?.urduVoiceId !== undefined
            ? overrides.urduVoiceId
            : voicePreferences.urduVoiceId ?? 'Kore',
        englishAccent: overrides?.englishAccent ?? voicePreferences.englishAccent ?? 'auto',
        voiceGender: overrides?.voiceGender ?? voicePreferences.voiceGender ?? 'any',
      };

      const targetIsUrduOrRomanOrMixed =
        effectivePrefs.responseLanguage === 'ur' ||
        effectivePrefs.responseLanguage === 'roman-ur' ||
        containsUrduArabicScript(trimmed) ||
        Boolean(detectedLanguage && detectedLanguage.toLowerCase().includes('urdu')) ||
        Boolean(detectedLanguage && detectedLanguage.toLowerCase().includes('mixed'));

      const shouldUseCloudTts =
        effectivePrefs.voiceEngine === 'gemini-cloud' ||
        (effectivePrefs.voiceEngine === 'auto' &&
          cloudTtsAvailable &&
          (targetIsUrduOrRomanOrMixed || !hasUrduVoice));

      if (!shouldUseCloudTts) {
        speakViaBrowserSynthesis(trimmed, detectedLanguage, effectivePrefs);
        return;
      }

      cleanupAudioPlayer();
      const abort = new AbortController();
      ttsAbortRef.current = abort;
      setPlaybackStatus('loading');
      setActiveVoiceLabel(`Gemini Cloud (${effectivePrefs.urduVoiceId || 'Kore'})`);

      try {
        const token = await getAuthToken();
        if (!token) {
          throw new Error('Authentication required for cloud speech synthesis.');
        }

        const resp = await fetch('/api/voice/tts', {
          method: 'POST',
          signal: abort.signal,
          headers: {
            'Content-Type': 'application/json',
            Authorization: `Bearer ${token}`,
          },
          body: JSON.stringify({
            text: trimmed,
            responseLanguage: effectivePrefs.responseLanguage,
            urduVoiceId: effectivePrefs.urduVoiceId,
            englishAccent: effectivePrefs.englishAccent,
            voiceGender: effectivePrefs.voiceGender,
            speechRate: effectivePrefs.speechRate,
          }),
        });

        const payload = (await resp.json().catch(() => ({}))) as
          | VoiceTtsResponse
          | { error?: string };

        if (!resp.ok || !('audioBase64' in payload) || !payload.audioBase64) {
          const errMsg =
            'error' in payload && payload.error
              ? payload.error
              : `Cloud TTS failed (${resp.status})`;
          throw new Error(errMsg);
        }

        if (abort.signal.aborted) return;

        onQuotaOrStatusSync();
        const objectUrl = base64WavToObjectUrl(payload.audioBase64);
        htmlAudioObjectUrlRef.current = objectUrl;
        const audio = new Audio(objectUrl);
        audio.playbackRate = effectivePrefs.speechRate;
        htmlAudioRef.current = audio;
        activeUtteranceModeRef.current = 'cloud';
        setActiveVoiceLabel(`${payload.voiceName} · ${payload.model}`);

        audio.onended = () => {
          cleanupAudioPlayer();
          setPlaybackStatus('idle');
          setActiveVoiceLabel(null);
        };
        audio.onerror = () => {
          cleanupAudioPlayer();
          setPlaybackStatus('error');
          setVoiceError('Audio playback failed for synthesized WAV clip.');
          setActiveVoiceLabel(null);
        };

        await audio.play();
        setPlaybackStatus('playing');
      } catch (err) {
        if (err instanceof DOMException && err.name === 'AbortError') {
          return;
        }
        if (effectivePrefs.voiceEngine === 'auto' && ttsSupported) {
          speakViaBrowserSynthesis(trimmed, detectedLanguage, effectivePrefs);
          return;
        }
        setPlaybackStatus('error');
        setActiveVoiceLabel(null);
        setVoiceError(err instanceof Error ? err.message : 'Unable to synthesize speech.');
      }
    },
    [
      cleanupAudioPlayer,
      cloudTtsAvailable,
      emergencyPause,
      getAuthToken,
      hasUrduVoice,
      onQuotaOrStatusSync,
      speakViaBrowserSynthesis,
      ttsSupported,
      voicePreferences.englishAccent,
      voicePreferences.responseLanguage,
      voicePreferences.selectedVoiceURI,
      voicePreferences.speechPitch,
      voicePreferences.speechRate,
      voicePreferences.urduVoiceId,
      voicePreferences.voiceEngine,
      voicePreferences.voiceGender,
      voicePreferences.voiceResponsesEnabled,
    ],
  );

  const previewVoice = useCallback(
    async (sampleText: string, overrides?: SpeakPreviewOverrides) => {
      await speakText(sampleText, undefined, true, overrides);
    },
    [speakText],
  );

  const repeatLastResponse = useCallback(
    (fallbackText?: string) => {
      const target = lastSpokenText ?? fallbackText;
      if (!target) return false;
      void speakText(target, lastDetectedLang, true);
      return true;
    },
    [lastDetectedLang, lastSpokenText, speakText],
  );

  const startRecording = useCallback(async (): Promise<boolean> => {
    setVoiceError(null);

    if (emergencyPause) {
      setVoiceError('Emergency Pause is active. Resume the system before recording.');
      return false;
    }

    if (!micSupported) {
      setMicPermission('unsupported');
      setVoiceError(
        'Microphone capture is not supported in this browser. Use the text input below.',
      );
      return false;
    }

    if (isRecording || isTranscribing) {
      return false;
    }

    if (voicePreferences.interruptOnSpeech) {
      stopSpeaking();
    }

    try {
      const stream = await navigator.mediaDevices.getUserMedia({
        audio: {
          echoCancellation: true,
          noiseSuppression: true,
          autoGainControl: true,
        },
      });
      setMicPermission('granted');
      mediaStreamRef.current = stream;
      audioChunksRef.current = [];
      cancelledRef.current = false;

      const mimeType = selectSupportedMimeType();
      const recorder = mimeType
        ? new MediaRecorder(stream, { mimeType })
        : new MediaRecorder(stream);

      recorder.ondataavailable = (event) => {
        if (event.data && event.data.size > 0) {
          audioChunksRef.current.push(event.data);
        }
      };

      recorder.onstop = () => {
        const wasCancelled = cancelledRef.current;
        const chunks = audioChunksRef.current;
        const finalMime = recorder.mimeType || mimeType || 'audio/webm';
        cleanupRecordingResources();

        const resolve = stopResolverRef.current;
        stopResolverRef.current = null;
        if (resolve) {
          if (wasCancelled || chunks.length === 0) {
            resolve(null);
          } else {
            resolve(new Blob(chunks, { type: finalMime }));
          }
        }
      };

      recorder.onerror = () => {
        cleanupRecordingResources();
        setVoiceError('Microphone recording encountered an error.');
        const resolve = stopResolverRef.current;
        stopResolverRef.current = null;
        if (resolve) resolve(null);
      };

      const AudioCtx =
        window.AudioContext ||
        (window as unknown as { webkitAudioContext?: typeof AudioContext })
          .webkitAudioContext;
      if (AudioCtx) {
        const audioCtx = new AudioCtx();
        audioContextRef.current = audioCtx;
        const source = audioCtx.createMediaStreamSource(stream);
        const analyser = audioCtx.createAnalyser();
        analyser.fftSize = 256;
        source.connect(analyser);
        const dataArray = new Uint8Array(analyser.frequencyBinCount);

        const updateMeter = () => {
          if (!mediaRecorderRef.current || mediaRecorderRef.current.state !== 'recording') {
            return;
          }
          analyser.getByteTimeDomainData(dataArray);
          let sumSq = 0;
          for (let i = 0; i < dataArray.length; i++) {
            const norm = (dataArray[i] - 128) / 128;
            sumSq += norm * norm;
          }
          const rms = Math.sqrt(sumSq / dataArray.length);
          setAudioLevel(Math.min(100, Math.round(rms * 260)));
          rafRef.current = requestAnimationFrame(updateMeter);
        };
        rafRef.current = requestAnimationFrame(updateMeter);
      }

      mediaRecorderRef.current = recorder;
      recorder.start(250);
      setIsRecording(true);
      setRecordingSeconds(0);
      timerRef.current = window.setInterval(() => {
        setRecordingSeconds((prev) => prev + 1);
      }, 1000);

      return true;
    } catch (err) {
      cleanupRecordingResources();
      const name = err instanceof DOMException ? err.name : '';
      if (name === 'NotAllowedError' || name === 'PermissionDeniedError') {
        setMicPermission('denied');
        setVoiceError(
          'Microphone permission was denied. Allow microphone access in browser settings or use text fallback.',
        );
      } else if (name === 'NotFoundError' || name === 'DevicesNotFoundError') {
        setVoiceError('No microphone hardware was detected on this device.');
      } else {
        setVoiceError(
          err instanceof Error
            ? `Microphone access failed: ${err.message}`
            : 'Unable to access microphone.',
        );
      }
      return false;
    }
  }, [
    cleanupRecordingResources,
    emergencyPause,
    isRecording,
    isTranscribing,
    micSupported,
    stopSpeaking,
    voicePreferences.interruptOnSpeech,
  ]);

  const cancelRecording = useCallback(() => {
    if (!mediaRecorderRef.current || mediaRecorderRef.current.state === 'inactive') {
      cleanupRecordingResources();
      return;
    }
    cancelledRef.current = true;
    mediaRecorderRef.current.stop();
  }, [cleanupRecordingResources]);

  const stopAndTranscribe = useCallback(async (): Promise<VoiceTranscribeResponse | null> => {
    const recorder = mediaRecorderRef.current;
    if (!recorder || recorder.state === 'inactive') {
      return null;
    }

    const blob = await new Promise<Blob | null>((resolve) => {
      stopResolverRef.current = resolve;
      cancelledRef.current = false;
      recorder.stop();
    });

    if (!blob || blob.size < 256) {
      setVoiceError('Recording was empty or too short. Please speak clearly and try again.');
      return null;
    }

    if (blob.size > 4 * 1024 * 1024) {
      setVoiceError('Recording exceeded the 4 MB audio limit. Please keep voice commands shorter.');
      return null;
    }

    setIsTranscribing(true);
    setVoiceError(null);

    try {
      const audioBase64 = await blobToBase64(blob);
      const token = await getAuthToken();
      const headers: Record<string, string> = {
        'Content-Type': 'application/json',
      };
      if (token) {
        headers.Authorization = `Bearer ${token}`;
      }
      const response = await fetch('/api/voice/transcribe', {
        method: 'POST',
        headers,
        body: JSON.stringify({
          audioBase64,
          mimeType: blob.type || 'audio/webm',
          preferredLanguage: voicePreferences.preferredLanguage,
        }),
      });

      const payload = (await response.json().catch(() => ({}))) as
        | VoiceTranscribeResponse
        | { error?: string };

      if (!response.ok) {
        const msg =
          'error' in payload && payload.error
            ? payload.error
            : `Speech transcription failed (${response.status})`;
        throw new Error(msg);
      }

      const data = payload as VoiceTranscribeResponse;
      onQuotaOrStatusSync();

      if (data.unsupportedLanguage) {
        setVoiceError('Currently, I support only English, Urdu, and Roman Urdu.');
        return data;
      }

      if (data.emptyAudio) {
        setVoiceError('No intelligible speech was detected in that recording.');
        return {
          ...data,
          transcript: safeTrim(data.transcript),
        };
      }

      if (typeof data.transcript !== 'string') {
        throw new Error('Speech transcription response returned an invalid transcript field.');
      }

      const cleanedTranscript = safeTrim(data.transcript);
      if (!cleanedTranscript) {
        setVoiceError('No intelligible speech was detected in that recording.');
        return {
          ...data,
          emptyAudio: true,
          transcript: '',
        };
      }

      return {
        ...data,
        transcript: cleanedTranscript,
      };
    } catch (err) {
      setVoiceError(
        err instanceof Error ? err.message : 'Unable to transcribe audio recording.',
      );
      return null;
    } finally {
      setIsTranscribing(false);
    }
  }, [getAuthToken, onQuotaOrStatusSync, voicePreferences.preferredLanguage]);

  const requestMicrophoneCheck = useCallback(async () => {
    if (!micSupported) {
      setMicPermission('unsupported');
      return false;
    }
    try {
      const stream = await navigator.mediaDevices.getUserMedia({ audio: true });
      stream.getTracks().forEach((t) => t.stop());
      setMicPermission('granted');
      setVoiceError(null);
      return true;
    } catch (err) {
      const name = err instanceof DOMException ? err.name : '';
      if (name === 'NotAllowedError' || name === 'PermissionDeniedError') {
        setMicPermission('denied');
        setVoiceError('Microphone permission denied.');
      } else {
        setVoiceError(
          err instanceof Error ? err.message : 'Microphone check failed.',
        );
      }
      return false;
    }
  }, [micSupported]);

  return {
    micSupported,
    ttsSupported,
    micPermission,
    isRecording,
    isTranscribing,
    isSpeaking,
    playbackStatus,
    activeVoiceLabel,
    audioLevel,
    recordingSeconds,
    voiceError,
    clearVoiceError: () => setVoiceError(null),
    availableVoices,
    cloudVoices,
    cloudTtsAvailable,
    pakistaniUrduAccentNote,
    hasUrduVoice,
    hasPakistaniUrduVoice,
    lastSpokenText,
    startRecording,
    stopAndTranscribe,
    cancelRecording,
    speakText,
    previewVoice,
    pauseSpeaking,
    resumeSpeaking,
    stopSpeaking,
    repeatLastResponse,
    requestMicrophoneCheck,
  };
}

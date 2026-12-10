package com.whatsapppersonalai.companion.data.voice

import android.content.Context
import android.media.AudioAttributes
import android.media.AudioFocusRequest
import android.media.AudioManager
import android.media.MediaPlayer
import android.media.PlaybackParams
import android.os.Bundle
import android.speech.tts.TextToSpeech
import android.speech.tts.UtteranceProgressListener
import android.speech.tts.Voice
import com.whatsapppersonalai.companion.core.security.LanguagePolicy
import kotlinx.coroutines.flow.MutableStateFlow
import kotlinx.coroutines.flow.StateFlow
import kotlinx.coroutines.flow.asStateFlow
import kotlinx.coroutines.flow.update
import java.io.File
import java.util.Locale

enum class VoicePlaybackState(val label: String) {
    IDLE("Idle"),
    LOADING("Preparing Audio..."),
    PLAYING("Playing"),
    PAUSED("Paused"),
    STOPPED("Stopped"),
    ERROR("Audio Error"),
}

enum class VoiceEngineChoice(val storageKey: String, val displayName: String) {
    AUTO("auto", "Auto (Best Quality)"),
    GEMINI_CLOUD("gemini-cloud", "Gemini Cloud TTS"),
    DEVICE_NATIVE("device-native", "Device Native TTS");

    companion object {
        fun fromKey(key: String?): VoiceEngineChoice =
            entries.firstOrNull { it.storageKey == key } ?: AUTO
    }
}

data class VerifiedDeviceVoice(
    val name: String,
    val localeTag: String,
    val engineName: String,
    val requiresNetwork: Boolean,
    val isPakistaniUrdu: Boolean,
    val isUrdu: Boolean,
    val genderHint: String,
)

data class VoiceCapabilityReport(
    val engineReady: Boolean,
    val defaultEnginePackage: String?,
    val installedEngines: List<String>,
    val verifiedVoices: List<VerifiedDeviceVoice>,
    val hasPakistaniUrduVoice: Boolean,
    val hasAnyUrduVoice: Boolean,
    val hasEnglishVoice: Boolean,
    val warningMessage: String?,
) {
    companion object {
        val EMPTY = VoiceCapabilityReport(
            engineReady = false,
            defaultEnginePackage = null,
            installedEngines = emptyList(),
            verifiedVoices = emptyList(),
            hasPakistaniUrduVoice = false,
            hasAnyUrduVoice = false,
            hasEnglishVoice = false,
            warningMessage = "Inspecting Android TTS engines...",
        )
    }
}

data class VoicePlaybackSnapshot(
    val state: VoicePlaybackState = VoicePlaybackState.IDLE,
    val activeVoiceLabel: String? = null,
    val lastError: String? = null,
    val currentSegmentIndex: Int = 0,
    val totalSegments: Int = 0,
    val canResume: Boolean = false,
    val canRepeat: Boolean = false,
)

/**
 * Pure JVM-testable helper that inspects verified device voice records and builds
 * honest ur-PK capability reporting without fabricating unsupported voices.
 */
object DeviceVoiceCapabilityEvaluator {
    fun inferGenderHint(voiceName: String): String {
        val lower = voiceName.lowercase(Locale.ROOT)
        return when {
            lower.contains("female") || lower.contains("woman") || lower.contains("-sfg") || lower.contains("-tpf") -> "female"
            lower.contains("male") || lower.contains("man") || lower.contains("-iom") || lower.contains("-tpd") -> "male"
            else -> "any"
        }
    }

    fun evaluate(
        engineReady: Boolean,
        defaultEnginePackage: String?,
        installedEngines: List<String>,
        voices: List<VerifiedDeviceVoice>,
    ): VoiceCapabilityReport {
        val hasUrPk = voices.any { it.isPakistaniUrdu }
        val hasAnyUrdu = voices.any { it.isUrdu }
        val hasEn = voices.any { it.localeTag.lowercase(Locale.ROOT).startsWith("en") }

        val warning = when {
            !engineReady -> "No local Android Text-to-Speech engine is ready. Switch to Gemini Cloud TTS or install Speech Services by Google."
            !hasUrPk && hasAnyUrdu -> "Pakistani Urdu (ur-PK) native voice is not installed locally. Generic Urdu or Gemini Cloud TTS will be used."
            !hasAnyUrdu -> "No native Urdu (ur-PK or ur-IN) TTS voice is installed on this device. Use Gemini Cloud TTS for authentic Urdu & Roman Urdu speech, or download Urdu in Android TTS settings."
            else -> null
        }

        return VoiceCapabilityReport(
            engineReady = engineReady,
            defaultEnginePackage = defaultEnginePackage,
            installedEngines = installedEngines,
            verifiedVoices = voices,
            hasPakistaniUrduVoice = hasUrPk,
            hasAnyUrduVoice = hasAnyUrdu,
            hasEnglishVoice = hasEn,
            warningMessage = warning,
        )
    }

    fun selectBestDeviceVoice(
        voices: List<VerifiedDeviceVoice>,
        segmentLanguage: SpeechLanguage,
        englishAccent: String,
        preferredGender: String,
        explicitVoiceName: String?,
    ): VerifiedDeviceVoice? {
        if (!explicitVoiceName.isNullOrBlank()) {
            voices.firstOrNull { it.name == explicitVoiceName }?.let { return it }
        }

        val candidates = when (segmentLanguage) {
            SpeechLanguage.URDU -> voices.filter { it.isUrdu }
            SpeechLanguage.ROMAN_URDU -> {
                val ur = voices.filter { it.isUrdu }
                ur.ifEmpty { voices.filter { it.localeTag.lowercase(Locale.ROOT).startsWith("en") } }
            }
            SpeechLanguage.ENGLISH -> {
                val accentLower = englishAccent.lowercase(Locale.ROOT)
                val exact = if (accentLower == "en-gb" || accentLower == "en-us") {
                    voices.filter { it.localeTag.lowercase(Locale.ROOT) == accentLower }
                } else emptyList()
                exact.ifEmpty { voices.filter { it.localeTag.lowercase(Locale.ROOT).startsWith("en") } }
            }
        }

        if (candidates.isEmpty()) return null

        val genderFiltered = if (preferredGender == "female" || preferredGender == "male") {
            candidates.filter { it.genderHint == preferredGender }.ifEmpty { candidates }
        } else candidates

        return genderFiltered.firstOrNull { it.isPakistaniUrdu }
            ?: genderFiltered.firstOrNull { !it.requiresNetwork }
            ?: genderFiltered.first()
    }
}

/**
 * Pure JVM-testable state machine tracking multi-segment playback transitions.
 */
class SegmentPlaybackCoordinator {
    private var segments: List<SpeechSegment> = emptyList()
    private var currentIndex: Int = 0
    private var state: VoicePlaybackState = VoicePlaybackState.IDLE

    fun loadSegments(newSegments: List<SpeechSegment>) {
        segments = newSegments
        currentIndex = 0
        state = if (newSegments.isNotEmpty()) VoicePlaybackState.PLAYING else VoicePlaybackState.IDLE
    }

    fun currentSegment(): SpeechSegment? = segments.getOrNull(currentIndex)

    fun onSegmentFinished(): Boolean {
        if (state != VoicePlaybackState.PLAYING) return false
        currentIndex += 1
        return if (currentIndex < segments.size) {
            true
        } else {
            state = VoicePlaybackState.IDLE
            false
        }
    }

    fun pause(): Boolean {
        if (state != VoicePlaybackState.PLAYING) return false
        state = VoicePlaybackState.PAUSED
        return true
    }

    fun resume(): SpeechSegment? {
        if (state != VoicePlaybackState.PAUSED) return null
        val seg = segments.getOrNull(currentIndex) ?: return null
        state = VoicePlaybackState.PLAYING
        return seg
    }

    fun stop() {
        currentIndex = 0
        state = if (segments.isNotEmpty()) VoicePlaybackState.STOPPED else VoicePlaybackState.IDLE
    }

    fun repeat(): SpeechSegment? {
        if (segments.isEmpty()) return null
        currentIndex = 0
        state = VoicePlaybackState.PLAYING
        return segments.firstOrNull()
    }

    fun snapshotState(): Triple<VoicePlaybackState, Int, Int> =
        Triple(state, currentIndex, segments.size)
}

/**
 * Unified Android audio coordinator managing:
 * - Local Android TextToSpeech inspection (engines, ur-PK / en-GB / en-US voices)
 * - Mixed English + Urdu + Roman Urdu segment-by-segment native playback with real Pause/Resume
 * - Gemini Cloud TTS WAV playback via MediaPlayer with speed adjustment, Pause/Resume/Stop/Repeat
 * - Android AudioFocus management and clean resource teardown
 */
class UrduVoiceEngineManager(context: Context) : TextToSpeech.OnInitListener {
    private val appContext = context.applicationContext
    private val audioManager = appContext.getSystemService(Context.AUDIO_SERVICE) as? AudioManager

    private val _capabilities = MutableStateFlow(VoiceCapabilityReport.EMPTY)
    val capabilities: StateFlow<VoiceCapabilityReport> = _capabilities.asStateFlow()

    private val _playback = MutableStateFlow(VoicePlaybackSnapshot())
    val playback: StateFlow<VoicePlaybackSnapshot> = _playback.asStateFlow()

    private var tts: TextToSpeech? = TextToSpeech(appContext, this)
    private var ttsReady = false

    private var mediaPlayer: MediaPlayer? = null
    private var activeCloudWavFile: File? = null
    private var lastCloudWavBytes: ByteArray? = null
    private var lastCloudVoiceLabel: String? = null
    private var lastCloudSpeechRate: Float = 1.0f

    private val segmentCoordinator = SegmentPlaybackCoordinator()
    private var activeSpeechRate: Float = 1.0f
    private var activeSpeechPitch: Float = 1.0f
    private var activeEnglishAccent: String = "auto"
    private var activePreferredGender: String = "any"
    private var activeExplicitVoiceName: String? = null
    private var activeMode: String = "none" // "none" | "cloud" | "native"

    private var focusRequest: AudioFocusRequest? = null

    override fun onInit(status: Int) {
        ttsReady = status == TextToSpeech.SUCCESS
        if (ttsReady) {
            attachUtteranceListener()
        }
        refreshCapabilities()
    }

    fun refreshCapabilities() {
        val instance = tts
        if (!ttsReady || instance == null) {
            _capabilities.value = DeviceVoiceCapabilityEvaluator.evaluate(
                engineReady = false,
                defaultEnginePackage = null,
                installedEngines = emptyList(),
                voices = emptyList(),
            )
            return
        }

        val engineNames = runCatching {
            instance.engines.map { "${it.label} (${it.name})" }
        }.getOrDefault(emptyList())

        val defaultPkg = runCatching { instance.defaultEngine }.getOrNull()

        val verified = runCatching {
            val rawVoices: Set<Voice> = instance.voices ?: emptySet()
            rawVoices
                .filter { v ->
                    val lang = v.locale.language.lowercase(Locale.ROOT)
                    lang == "ur" || lang == "en"
                }
                .map { v ->
                    val tag = v.locale.toLanguageTag()
                    val lowerTag = tag.lowercase(Locale.ROOT)
                    VerifiedDeviceVoice(
                        name = v.name,
                        localeTag = tag,
                        engineName = defaultPkg ?: "android-tts",
                        requiresNetwork = v.isNetworkConnectionRequired,
                        isPakistaniUrdu = lowerTag == "ur-pk",
                        isUrdu = lowerTag.startsWith("ur"),
                        genderHint = DeviceVoiceCapabilityEvaluator.inferGenderHint(v.name),
                    )
                }
                .sortedWith(
                    compareByDescending<VerifiedDeviceVoice> { it.isPakistaniUrdu }
                        .thenByDescending { it.isUrdu }
                        .thenBy { it.requiresNetwork }
                        .thenBy { it.localeTag },
                )
        }.getOrDefault(emptyList())

        _capabilities.value = DeviceVoiceCapabilityEvaluator.evaluate(
            engineReady = true,
            defaultEnginePackage = defaultPkg,
            installedEngines = engineNames,
            voices = verified,
        )
    }

    private fun attachUtteranceListener() {
        tts?.setOnUtteranceProgressListener(
            object : UtteranceProgressListener() {
                override fun onStart(utteranceId: String?) {}

                override fun onDone(utteranceId: String?) {
                    if (activeMode != "native") return
                    val hasNext = segmentCoordinator.onSegmentFinished()
                    if (hasNext) {
                        speakCurrentNativeSegment()
                    } else {
                        abandonAudioFocus()
                        activeMode = "none"
                        _playback.update {
                            it.copy(
                                state = VoicePlaybackState.IDLE,
                                activeVoiceLabel = null,
                                canResume = false,
                            )
                        }
                    }
                }

                @Deprecated("Deprecated in Java")
                override fun onError(utteranceId: String?) {
                    handleNativeSegmentError("Native Android TTS failed to synthesize segment.")
                }

                override fun onError(utteranceId: String?, errorCode: Int) {
                    handleNativeSegmentError("Native Android TTS failed (code $errorCode).")
                }
            },
        )
    }

    private fun handleNativeSegmentError(message: String) {
        if (activeMode != "native") return
        abandonAudioFocus()
        activeMode = "none"
        _playback.update {
            it.copy(
                state = VoicePlaybackState.ERROR,
                lastError = message,
                activeVoiceLabel = null,
                canResume = false,
            )
        }
    }

    fun setLoading(label: String) {
        stopPlaybackOnly()
        _playback.value = VoicePlaybackSnapshot(
            state = VoicePlaybackState.LOADING,
            activeVoiceLabel = label,
            lastError = null,
            canResume = false,
            canRepeat = lastCloudWavBytes != null || segmentCoordinator.snapshotState().third > 0,
        )
    }

    fun setError(message: String) {
        stopPlaybackOnly()
        _playback.value = VoicePlaybackSnapshot(
            state = VoicePlaybackState.ERROR,
            activeVoiceLabel = null,
            lastError = message,
            canResume = false,
            canRepeat = lastCloudWavBytes != null || segmentCoordinator.snapshotState().third > 0,
        )
    }

    fun playCloudWav(
        wavBytes: ByteArray,
        voiceLabel: String,
        speechRate: Float,
    ) {
        stopPlaybackOnly()
        if (wavBytes.isEmpty()) {
            setError("Synthesized audio payload was empty.")
            return
        }

        lastCloudWavBytes = wavBytes
        lastCloudVoiceLabel = voiceLabel
        lastCloudSpeechRate = speechRate.coerceIn(0.7f, 1.5f)
        activeMode = "cloud"

        runCatching {
            requestAudioFocus()
            val tempFile = File.createTempFile("wpa_tts_", ".wav", appContext.cacheDir)
            tempFile.writeBytes(wavBytes)
            activeCloudWavFile = tempFile

            val player = MediaPlayer().apply {
                setAudioAttributes(
                    AudioAttributes.Builder()
                        .setUsage(AudioAttributes.USAGE_ASSISTANT)
                        .setContentType(AudioAttributes.CONTENT_TYPE_SPEECH)
                        .build(),
                )
                setDataSource(tempFile.absolutePath)
                prepare()
                playbackParams = PlaybackParams().setSpeed(lastCloudSpeechRate)
                setOnCompletionListener {
                    abandonAudioFocus()
                    activeMode = "none"
                    cleanupCloudTempFile()
                    mediaPlayer?.release()
                    mediaPlayer = null
                    _playback.update {
                        it.copy(
                            state = VoicePlaybackState.IDLE,
                            activeVoiceLabel = null,
                            canResume = false,
                            canRepeat = true,
                        )
                    }
                }
                setOnErrorListener { _, what, extra ->
                    abandonAudioFocus()
                    activeMode = "none"
                    cleanupCloudTempFile()
                    _playback.update {
                        it.copy(
                            state = VoicePlaybackState.ERROR,
                            lastError = "MediaPlayer error ($what/$extra)",
                            activeVoiceLabel = null,
                            canResume = false,
                            canRepeat = true,
                        )
                    }
                    true
                }
                start()
            }
            mediaPlayer = player
            _playback.value = VoicePlaybackSnapshot(
                state = VoicePlaybackState.PLAYING,
                activeVoiceLabel = voiceLabel,
                lastError = null,
                currentSegmentIndex = 0,
                totalSegments = 1,
                canResume = false,
                canRepeat = true,
            )
        }.onFailure { err ->
            abandonAudioFocus()
            activeMode = "none"
            cleanupCloudTempFile()
            setError(err.message ?: "Failed to play Gemini Cloud TTS audio.")
        }
    }

    fun speakNative(
        rawText: String,
        responseLanguage: String,
        speechRate: Float,
        speechPitch: Float,
        englishAccent: String,
        preferredGender: String,
        explicitVoiceName: String?,
    ) {
        stopPlaybackOnly()
        val instance = tts
        if (!ttsReady || instance == null) {
            setError("Android Text-to-Speech engine is not ready.")
            return
        }

        val safeDisplay = LanguagePolicy.sanitizeOutboundAiDisplayText(rawText)
        val cleanSpoken = RomanUrduPronunciationNormalizer.prepareSpeechTextForTts(safeDisplay)
        val segments = MixedLanguageSpeechSegmenter.segmentMixedLanguageSpeech(cleanSpoken, responseLanguage)
        if (segments.isEmpty()) {
            setError("No speakable English, Urdu, or Roman Urdu content found.")
            return
        }

        activeSpeechRate = speechRate.coerceIn(0.7f, 1.5f)
        activeSpeechPitch = speechPitch.coerceIn(0.7f, 1.4f)
        activeEnglishAccent = englishAccent
        activePreferredGender = preferredGender
        activeExplicitVoiceName = explicitVoiceName
        activeMode = "native"

        segmentCoordinator.loadSegments(segments)
        requestAudioFocus()
        speakCurrentNativeSegment()
    }

    private fun speakCurrentNativeSegment() {
        val instance = tts ?: return
        val segment = segmentCoordinator.currentSegment() ?: return
        val (_, idx, total) = segmentCoordinator.snapshotState()

        val chosen = DeviceVoiceCapabilityEvaluator.selectBestDeviceVoice(
            voices = _capabilities.value.verifiedVoices,
            segmentLanguage = segment.language,
            englishAccent = activeEnglishAccent,
            preferredGender = activePreferredGender,
            explicitVoiceName = activeExplicitVoiceName,
        )

        var selectedLabel = "Device Default"
        if (chosen != null) {
            val matchingVoice = instance.voices?.firstOrNull { it.name == chosen.name }
            if (matchingVoice != null) {
                instance.voice = matchingVoice
                selectedLabel = "${chosen.name} (${chosen.localeTag})"
            }
        } else {
            val fallbackLocale = when (segment.language) {
                SpeechLanguage.URDU -> Locale("ur", "PK")
                SpeechLanguage.ROMAN_URDU -> if (_capabilities.value.hasPakistaniUrduVoice) Locale("ur", "PK") else Locale.US
                SpeechLanguage.ENGLISH -> if (activeEnglishAccent == "en-GB") Locale.UK else Locale.US
            }
            instance.language = fallbackLocale
            selectedLabel = "Device (${fallbackLocale.toLanguageTag()})"
        }

        instance.setSpeechRate(activeSpeechRate)
        instance.setPitch(activeSpeechPitch)

        _playback.value = VoicePlaybackSnapshot(
            state = VoicePlaybackState.PLAYING,
            activeVoiceLabel = selectedLabel,
            lastError = null,
            currentSegmentIndex = idx,
            totalSegments = total,
            canResume = false,
            canRepeat = true,
        )

        val params = Bundle()
        instance.speak(
            segment.spokenText,
            TextToSpeech.QUEUE_FLUSH,
            params,
            "wpa_seg_${System.currentTimeMillis()}_$idx",
        )
    }

    fun pause() {
        when (activeMode) {
            "cloud" -> {
                val player = mediaPlayer ?: return
                if (player.isPlaying) {
                    player.pause()
                    _playback.update {
                        it.copy(
                            state = VoicePlaybackState.PAUSED,
                            canResume = true,
                        )
                    }
                }
            }
            "native" -> {
                if (segmentCoordinator.pause()) {
                    tts?.stop()
                    _playback.update {
                        it.copy(
                            state = VoicePlaybackState.PAUSED,
                            canResume = true,
                        )
                    }
                }
            }
        }
    }

    fun resume() {
        when (activeMode) {
            "cloud" -> {
                val player = mediaPlayer ?: return
                requestAudioFocus()
                player.start()
                _playback.update {
                    it.copy(
                        state = VoicePlaybackState.PLAYING,
                        canResume = false,
                    )
                }
            }
            "native" -> {
                if (segmentCoordinator.resume() != null) {
                    requestAudioFocus()
                    speakCurrentNativeSegment()
                }
            }
        }
    }

    fun stop() {
        val hadActive = _playback.value.state == VoicePlaybackState.PLAYING ||
            _playback.value.state == VoicePlaybackState.PAUSED ||
            _playback.value.state == VoicePlaybackState.LOADING
        stopPlaybackOnly()
        segmentCoordinator.stop()
        _playback.update {
            it.copy(
                state = if (hadActive) VoicePlaybackState.STOPPED else VoicePlaybackState.IDLE,
                activeVoiceLabel = null,
                canResume = false,
                canRepeat = lastCloudWavBytes != null || segmentCoordinator.snapshotState().third > 0,
            )
        }
    }

    fun repeatLast(): Boolean {
        val cloudBytes = lastCloudWavBytes
        val cloudLabel = lastCloudVoiceLabel
        if (cloudBytes != null && cloudLabel != null) {
            playCloudWav(cloudBytes, cloudLabel, lastCloudSpeechRate)
            return true
        }
        val firstSeg = segmentCoordinator.repeat()
        if (firstSeg != null && ttsReady) {
            activeMode = "native"
            requestAudioFocus()
            speakCurrentNativeSegment()
            return true
        }
        return false
    }

    private fun stopPlaybackOnly() {
        abandonAudioFocus()
        tts?.stop()
        mediaPlayer?.runCatching {
            if (isPlaying) stop()
            release()
        }
        mediaPlayer = null
        cleanupCloudTempFile()
        activeMode = "none"
    }

    private fun cleanupCloudTempFile() {
        activeCloudWavFile?.runCatching { delete() }
        activeCloudWavFile = null
    }

    private fun requestAudioFocus() {
        val am = audioManager ?: return
        val req = focusRequest ?: AudioFocusRequest.Builder(AudioManager.AUDIOFOCUS_GAIN_TRANSIENT_MAY_DUCK)
            .setAudioAttributes(
                AudioAttributes.Builder()
                    .setUsage(AudioAttributes.USAGE_ASSISTANT)
                    .setContentType(AudioAttributes.CONTENT_TYPE_SPEECH)
                    .build(),
            )
            .setOnAudioFocusChangeListener { change ->
                if (change == AudioManager.AUDIOFOCUS_LOSS || change == AudioManager.AUDIOFOCUS_LOSS_TRANSIENT) {
                    pause()
                }
            }
            .build()
            .also { focusRequest = it }
        am.requestAudioFocus(req)
    }

    private fun abandonAudioFocus() {
        val req = focusRequest ?: return
        audioManager?.abandonAudioFocusRequest(req)
    }

    fun release() {
        stopPlaybackOnly()
        tts?.shutdown()
        tts = null
    }
}

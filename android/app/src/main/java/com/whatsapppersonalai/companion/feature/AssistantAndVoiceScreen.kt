package com.whatsapppersonalai.companion.feature

import android.Manifest
import android.content.Intent
import android.content.pm.PackageManager
import android.os.Bundle
import android.speech.RecognitionListener
import android.speech.RecognizerIntent
import android.speech.SpeechRecognizer
import androidx.activity.compose.rememberLauncherForActivityResult
import androidx.activity.result.contract.ActivityResultContracts
import androidx.compose.foundation.BorderStroke
import androidx.compose.foundation.layout.Arrangement
import androidx.compose.foundation.layout.Column
import androidx.compose.foundation.layout.Row
import androidx.compose.foundation.layout.fillMaxSize
import androidx.compose.foundation.layout.fillMaxWidth
import androidx.compose.foundation.layout.padding
import androidx.compose.foundation.lazy.LazyColumn
import androidx.compose.foundation.lazy.items
import androidx.compose.material.icons.Icons
import androidx.compose.material.icons.filled.Mic
import androidx.compose.material.icons.filled.Pause
import androidx.compose.material.icons.filled.PlayArrow
import androidx.compose.material.icons.filled.Replay
import androidx.compose.material.icons.filled.Send
import androidx.compose.material.icons.filled.Stop
import androidx.compose.material.icons.filled.VolumeUp
import androidx.compose.material3.Button
import androidx.compose.material3.Card
import androidx.compose.material3.CardDefaults
import androidx.compose.material3.Icon
import androidx.compose.material3.IconButton
import androidx.compose.material3.MaterialTheme
import androidx.compose.material3.OutlinedButton
import androidx.compose.material3.OutlinedTextField
import androidx.compose.material3.OutlinedTextFieldDefaults
import androidx.compose.material3.Text
import androidx.compose.runtime.Composable
import androidx.compose.runtime.CompositionLocalProvider
import androidx.compose.runtime.DisposableEffect
import androidx.compose.runtime.getValue
import androidx.compose.runtime.mutableStateOf
import androidx.compose.runtime.remember
import androidx.compose.runtime.setValue
import androidx.compose.ui.Alignment
import androidx.compose.ui.Modifier
import androidx.compose.ui.platform.LocalContext
import androidx.compose.ui.platform.LocalLayoutDirection
import androidx.compose.ui.unit.LayoutDirection
import androidx.compose.ui.unit.dp
import androidx.core.content.ContextCompat
import com.whatsapppersonalai.companion.core.theme.LocalLuxuryTokens
import com.whatsapppersonalai.companion.data.voice.MixedLanguageSpeechSegmenter
import com.whatsapppersonalai.companion.data.voice.VoicePlaybackState

@Composable
fun AssistantAndVoiceScreen(
    state: CompanionUiState,
    onSendMessage: (String) -> Unit,
    onSubmitSpeech: (String, Float?) -> Unit,
    onResolveDraft: (String, String, String) -> Unit,
    onSpeakTurn: (String, String) -> Unit,
    onPauseSpeaking: () -> Unit,
    onResumeSpeaking: () -> Unit,
    onStopSpeaking: () -> Unit,
    onRepeatLastSpeech: () -> Unit,
) {
    val context = LocalContext.current
    val luxury = LocalLuxuryTokens.current
    var inputText by remember { mutableStateOf("") }
    var isListening by remember { mutableStateOf(false) }
    var lastConfidence by remember { mutableStateOf<Float?>(null) }

    val recognizer = remember {
        if (SpeechRecognizer.isRecognitionAvailable(context)) {
            SpeechRecognizer.createSpeechRecognizer(context)
        } else null
    }

    DisposableEffect(recognizer) {
        recognizer?.setRecognitionListener(
            object : RecognitionListener {
                override fun onReadyForSpeech(params: Bundle?) { isListening = true }
                override fun onBeginningOfSpeech() {}
                override fun onRmsChanged(rmsdB: Float) {}
                override fun onBufferReceived(buffer: ByteArray?) {}
                override fun onEndOfSpeech() { isListening = false }
                override fun onError(error: Int) { isListening = false }
                override fun onResults(results: Bundle?) {
                    isListening = false
                    val matches = results?.getStringArrayList(SpeechRecognizer.RESULTS_RECOGNITION)
                    val scores = results?.getFloatArray(SpeechRecognizer.CONFIDENCE_SCORES)
                    val best = matches?.firstOrNull().orEmpty()
                    if (best.isNotBlank()) {
                        inputText = best
                        lastConfidence = scores?.firstOrNull()
                    }
                }
                override fun onPartialResults(partialResults: Bundle?) {
                    val partial = partialResults?.getStringArrayList(SpeechRecognizer.RESULTS_RECOGNITION)?.firstOrNull()
                    if (!partial.isNullOrBlank()) inputText = partial
                }
                override fun onEvent(eventType: Int, params: Bundle?) {}
            },
        )
        onDispose { recognizer?.destroy() }
    }

    val startSpeechCapture = {
        if (state.interruptOnSpeech) {
            onStopSpeaking()
        }
        val langTag = when (state.status?.preferredLanguage) {
            "ur" -> "ur-PK"
            "en" -> if (state.englishAccent == "en-GB") "en-GB" else "en-US"
            "roman-ur" -> "en-PK"
            else -> null
        }
        val intent = Intent(RecognizerIntent.ACTION_RECOGNIZE_SPEECH).apply {
            putExtra(RecognizerIntent.EXTRA_LANGUAGE_MODEL, RecognizerIntent.LANGUAGE_MODEL_FREE_FORM)
            putExtra(RecognizerIntent.EXTRA_PARTIAL_RESULTS, true)
            putExtra(RecognizerIntent.EXTRA_MAX_RESULTS, 1)
            if (langTag != null) {
                putExtra(RecognizerIntent.EXTRA_LANGUAGE, langTag)
                putExtra(RecognizerIntent.EXTRA_LANGUAGE_PREFERENCE, langTag)
            }
        }
        recognizer?.startListening(intent)
    }

    val micPermissionLauncher = rememberLauncherForActivityResult(
        ActivityResultContracts.RequestPermission(),
    ) { granted ->
        if (granted) startSpeechCapture()
    }

    val playback = state.voicePlayback

    Column(
        modifier = Modifier
            .fillMaxSize()
            .padding(16.dp),
        verticalArrangement = Arrangement.spacedBy(10.dp),
    ) {
        if (playback.state != VoicePlaybackState.IDLE || !playback.lastError.isNullOrBlank() || playback.canRepeat) {
            Card(colors = CardDefaults.cardColors(containerColor = MaterialTheme.colorScheme.surfaceVariant)) {
                Column(
                    modifier = Modifier.fillMaxWidth().padding(12.dp),
                    verticalArrangement = Arrangement.spacedBy(6.dp),
                ) {
                    Row(
                        modifier = Modifier.fillMaxWidth(),
                        horizontalArrangement = Arrangement.SpaceBetween,
                        verticalAlignment = Alignment.CenterVertically,
                    ) {
                        Column(modifier = Modifier.weight(1f)) {
                            Text(
                                text = "Voice Playback: ${playback.state.label}",
                                style = MaterialTheme.typography.labelLarge,
                                color = if (playback.state == VoicePlaybackState.ERROR) {
                                    MaterialTheme.colorScheme.error
                                } else {
                                    MaterialTheme.colorScheme.primary
                                },
                            )
                            if (!playback.activeVoiceLabel.isNullOrBlank()) {
                                Text(
                                    text = playback.activeVoiceLabel,
                                    style = MaterialTheme.typography.labelSmall,
                                    color = MaterialTheme.colorScheme.onSurfaceVariant,
                                )
                            }
                            if (!playback.lastError.isNullOrBlank()) {
                                Text(
                                    text = playback.lastError,
                                    style = MaterialTheme.typography.labelSmall,
                                    color = MaterialTheme.colorScheme.error,
                                )
                            }
                        }

                        Row(horizontalArrangement = Arrangement.spacedBy(2.dp)) {
                            if (playback.state == VoicePlaybackState.PLAYING) {
                                IconButton(onClick = onPauseSpeaking) {
                                    Icon(Icons.Default.Pause, contentDescription = "Pause spoken output")
                                }
                            }
                            if (playback.state == VoicePlaybackState.PAUSED) {
                                IconButton(onClick = onResumeSpeaking) {
                                    Icon(Icons.Default.PlayArrow, contentDescription = "Resume spoken output")
                                }
                            }
                            if (playback.state == VoicePlaybackState.PLAYING ||
                                playback.state == VoicePlaybackState.PAUSED ||
                                playback.state == VoicePlaybackState.LOADING
                            ) {
                                IconButton(onClick = onStopSpeaking) {
                                    Icon(Icons.Default.Stop, contentDescription = "Stop spoken output")
                                }
                            }
                            if (playback.canRepeat && playback.state != VoicePlaybackState.LOADING) {
                                IconButton(onClick = onRepeatLastSpeech) {
                                    Icon(Icons.Default.Replay, contentDescription = "Repeat last response")
                                }
                            }
                        }
                    }
                }
            }
        }

        if (!state.speechConvertedNotice.isNullOrBlank()) {
            Card(colors = CardDefaults.cardColors(containerColor = MaterialTheme.colorScheme.surfaceVariant)) {
                Text(
                    text = state.speechConvertedNotice,
                    style = MaterialTheme.typography.labelMedium,
                    modifier = Modifier.padding(10.dp),
                )
            }
        }

        LazyColumn(
            modifier = Modifier.weight(1f),
            verticalArrangement = Arrangement.spacedBy(10.dp),
        ) {
            items(state.chatTurns, key = { it.id }) { turn ->
                val isAssistant = turn.role == "assistant"
                val isRtl = MixedLanguageSpeechSegmenter.isRtlDominant(turn.text)
                Card(
                    border = BorderStroke(1.dp, luxury.borderSubtle),
                    colors = CardDefaults.cardColors(
                        containerColor = if (isAssistant) {
                            luxury.surfaceCard
                        } else {
                            luxury.surfaceElevated
                        },
                    ),
                ) {
                    Column(
                        modifier = Modifier.padding(14.dp),
                        verticalArrangement = Arrangement.spacedBy(6.dp),
                    ) {
                        Row(
                            modifier = Modifier.fillMaxWidth(),
                            horizontalArrangement = Arrangement.SpaceBetween,
                            verticalAlignment = Alignment.CenterVertically,
                        ) {
                            val providerMeta = if (isAssistant) {
                                buildList {
                                    add("AI Secretary")
                                    add(turn.detectedLanguage)
                                    turn.providerUsed?.let { add(it) }
                                    turn.model?.let { add(it) }
                                    turn.estimatedCostUsd?.let { add("$${"%.4f".format(it)}") }
                                }.joinToString(" · ")
                            } else {
                                "You"
                            }
                            Text(
                                text = providerMeta,
                                style = MaterialTheme.typography.labelMedium,
                                color = MaterialTheme.colorScheme.primary,
                                modifier = Modifier.weight(1f),
                            )
                            if (isAssistant) {
                                IconButton(onClick = { onSpeakTurn(turn.text, turn.detectedLanguage) }) {
                                    Icon(Icons.Default.VolumeUp, contentDescription = "Read aloud")
                                }
                            }
                        }

                        if (isAssistant && turn.fallbackTriggered) {
                            Text(
                                text = "Explicit Opt-In Fallback Used: ${turn.fallbackReason ?: "Primary provider failed; fell back to Gemini."}",
                                style = MaterialTheme.typography.labelSmall,
                                color = MaterialTheme.colorScheme.error,
                            )
                        }

                        CompositionLocalProvider(
                            LocalLayoutDirection provides if (isRtl) LayoutDirection.Rtl else LayoutDirection.Ltr,
                        ) {
                            Text(
                                text = turn.text,
                                style = MaterialTheme.typography.bodyMedium,
                                modifier = Modifier.fillMaxWidth(),
                            )
                        }

                        val pending = turn.pendingAction
                        if (pending != null) {
                            Card(
                                colors = CardDefaults.cardColors(
                                    containerColor = MaterialTheme.colorScheme.surfaceVariant,
                                ),
                            ) {
                                Column(
                                    modifier = Modifier.padding(12.dp),
                                    verticalArrangement = Arrangement.spacedBy(6.dp),
                                ) {
                                    Text("${pending.title} (${pending.status})", style = MaterialTheme.typography.titleMedium)
                                    Text(pending.summary, style = MaterialTheme.typography.bodyMedium)
                                    val detailLine = buildList {
                                        pending.payloadTitle?.let { add("Title: $it") }
                                        pending.payloadRuleName?.let { add("Rule: $it") }
                                        pending.payloadSchedule?.let { add("When: $it") }
                                        pending.payloadPriority?.let { add("Priority: ${it.uppercase()}") }
                                        pending.recipientName?.let { add("To: $it") }
                                    }.joinToString(" · ")
                                    if (detailLine.isNotBlank()) {
                                        Text(
                                            text = detailLine,
                                            style = MaterialTheme.typography.labelSmall,
                                            color = MaterialTheme.colorScheme.primary,
                                        )
                                    }
                                    if (pending.status == "pending") {
                                        Row(horizontalArrangement = Arrangement.spacedBy(8.dp)) {
                                            Button(onClick = { onResolveDraft(turn.id, pending.actionId, "approve") }) {
                                                Text("Approve & Save")
                                            }
                                            OutlinedButton(onClick = { onResolveDraft(turn.id, pending.actionId, "cancel") }) {
                                                Text("Cancel")
                                            }
                                        }
                                    }
                                }
                            }
                        }
                    }
                }
            }

            if (state.streamingReply != null) {
                item {
                    val isStreamRtl = MixedLanguageSpeechSegmenter.isRtlDominant(state.streamingReply)
                    Card(colors = CardDefaults.cardColors(containerColor = MaterialTheme.colorScheme.surface)) {
                        Column(modifier = Modifier.padding(14.dp)) {
                            Text("AI Secretary (streaming...)", style = MaterialTheme.typography.labelMedium, color = MaterialTheme.colorScheme.primary)
                            CompositionLocalProvider(
                                LocalLayoutDirection provides if (isStreamRtl) LayoutDirection.Rtl else LayoutDirection.Ltr,
                            ) {
                                Text(
                                    text = state.streamingReply.ifEmpty { "Thinking..." },
                                    style = MaterialTheme.typography.bodyMedium,
                                    modifier = Modifier.fillMaxWidth(),
                                )
                            }
                        }
                    }
                }
            }
        }

        Row(
            modifier = Modifier.fillMaxWidth(),
            horizontalArrangement = Arrangement.spacedBy(8.dp),
            verticalAlignment = Alignment.CenterVertically,
        ) {
            OutlinedTextField(
                value = inputText,
                onValueChange = {
                    inputText = it
                    lastConfidence = null
                },
                label = { Text("English, Urdu, or Roman Urdu...") },
                colors = OutlinedTextFieldDefaults.colors(
                    focusedContainerColor = luxury.inputSurface,
                    unfocusedContainerColor = luxury.inputSurface,
                    focusedBorderColor = luxury.accentPrimary,
                    unfocusedBorderColor = luxury.borderSubtle,
                ),
                modifier = Modifier.weight(1f),
                enabled = state.status?.emergencyPause != true && !state.isRevoked,
            )

            IconButton(
                enabled = recognizer != null && state.status?.emergencyPause != true && !state.isRevoked,
                onClick = {
                    if (isListening) {
                        recognizer?.stopListening()
                        isListening = false
                    } else {
                        val granted = ContextCompat.checkSelfPermission(
                            context,
                            Manifest.permission.RECORD_AUDIO,
                        ) == PackageManager.PERMISSION_GRANTED
                        if (granted) startSpeechCapture()
                        else micPermissionLauncher.launch(Manifest.permission.RECORD_AUDIO)
                    }
                },
            ) {
                Icon(
                    imageVector = if (isListening) Icons.Default.Stop else Icons.Default.Mic,
                    contentDescription = if (isListening) "Stop listening" else "Push to talk",
                    tint = if (isListening) MaterialTheme.colorScheme.error else MaterialTheme.colorScheme.primary,
                )
            }

            IconButton(
                enabled = inputText.isNotBlank() && !state.aiBusy && state.status?.emergencyPause != true && !state.isRevoked,
                onClick = {
                    val msg = inputText
                    val conf = lastConfidence
                    inputText = ""
                    lastConfidence = null
                    if (conf != null) onSubmitSpeech(msg, conf) else onSendMessage(msg)
                },
            ) {
                Icon(Icons.Default.Send, contentDescription = "Send", tint = MaterialTheme.colorScheme.primary)
            }
        }
    }
}

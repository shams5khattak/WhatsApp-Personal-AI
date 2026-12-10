package com.whatsapppersonalai.companion.core.security

/**
 * Enforces WhatsApp Personal AI's strict 3-language policy on Android:
 * ONLY English, Urdu (اردو), and Roman Urdu are allowed in UI output and commands.
 * Hindi Devanagari script (U+0900..U+097F) is never displayed as app output;
 * spoken transcripts misclassified into Devanagari are flagged for backend Roman Urdu conversion.
 */
object LanguagePolicy {
    private val DEVANAGARI_REGEX = Regex("[\\u0900-\\u097F]")
    private val ARABIC_URDU_REGEX = Regex("[\\u0600-\\u06FF]")
    private val NON_ALLOWED_SCRIPT_REGEX =
        Regex("[\\u4E00-\\u9FFF\\u3040-\\u30FF\\uAC00-\\uD7AF\\u0400-\\u04FF\\u0980-\\u0DFF]")

    val SUPPORTED_LANGUAGE_LABELS = listOf("auto", "en", "ur", "roman-ur")

    fun containsDevanagari(text: String): Boolean = DEVANAGARI_REGEX.containsMatchIn(text)

    fun containsUrduScript(text: String): Boolean = ARABIC_URDU_REGEX.containsMatchIn(text)

    fun containsUnsupportedScript(text: String): Boolean =
        NON_ALLOWED_SCRIPT_REGEX.containsMatchIn(text)

    fun sanitizeOutboundAiDisplayText(text: String): String {
        if (!containsDevanagari(text) && !containsUnsupportedScript(text)) {
            return text
        }
        return "Currently, only English, Urdu, and Roman Urdu are supported."
    }

    fun shouldNormalizeSpeechOnBackend(transcript: String, confidence: Float? = null): Boolean {
        if (transcript.isBlank()) return false
        if (containsDevanagari(transcript)) return true
        if (confidence != null && confidence in 0f..0.44f) return true
        return false
    }

    fun isLowConfidenceClarificationNeeded(transcript: String, confidence: Float?): Boolean {
        if (transcript.trim().length < 2) return true
        return confidence != null && confidence in 0f..0.44f
    }
}

package com.whatsapppersonalai.companion.data.voice

import com.whatsapppersonalai.companion.core.security.LanguagePolicy

enum class SpeechLanguage(val code: String, val displayLabel: String) {
    ENGLISH("en", "English"),
    URDU("ur", "Urdu"),
    ROMAN_URDU("roman-ur", "Roman Urdu"),
}

data class SpeechSegment(
    val text: String,
    val spokenText: String,
    val language: SpeechLanguage,
    val isRtl: Boolean,
)

/**
 * Splits mixed English + Urdu and English + Roman Urdu text at script transitions and clause
 * boundaries, returning phonetic spoken strings while keeping original display text intact.
 */
object MixedLanguageSpeechSegmenter {
    private val URDU_CHAR_REGEX =
        Regex("[\\u0600-\\u06FF\\u0750-\\u077F\\uFB50-\\uFDFF\\uFE70-\\uFEFF]")
    private val NEUTRAL_CHAR_REGEX = Regex("[\\s0-9.,!?;:()\\-–—'\"،۔؟]")
    private val CLAUSE_SPLIT_REGEX = Regex("(?<=[.!?;])\\s+")
    private val NON_LATIN_WORD_CHAR_REGEX = Regex("[^a-z0-9'\\s-]")

    private val ROMAN_URDU_WORDS = setOf(
        "kal", "aaj", "subah", "shaam", "raat", "baje", "yaad", "dilana", "dila",
        "mujhe", "mera", "meri", "mere", "aap", "aapko", "aapka", "kya", "hai",
        "hain", "hoon", "karo", "kardo", "karna", "karden", "bhejo", "bhejna",
        "dikhao", "kholo", "tayyar", "tamam", "shukriya", "salam", "assalam",
        "alaikum", "theek", "zaroor", "batayein", "batao", "madad", "chahiye",
        "mein", "kaam", "waqt", "ko", "ke", "ki", "se", "ka", "par", "pe",
        "nahi", "haan", "ji", "paigham", "abhi", "phir", "jaldi", "bohat", "bohot",
        "bahut", "kyun", "kaise", "kahan", "yahan", "wahan", "inshallah", "mashallah",
        "khuda", "hafiz", "aur", "lekin", "agar", "bilkul", "samajh",
    )

    fun isRtlDominant(text: String): Boolean {
        var urduCount = 0
        var latinCount = 0
        for (ch in text) {
            val s = ch.toString()
            if (URDU_CHAR_REGEX.matches(s)) urduCount++
            else if (ch in 'A'..'Z' || ch in 'a'..'z') latinCount++
        }
        return urduCount > 0 && urduCount >= latinCount
    }

    private fun classifyLatinClause(clause: String, responsePref: String): SpeechLanguage {
        val cleaned = NON_LATIN_WORD_CHAR_REGEX.replace(clause.lowercase(), " ")
        val words = cleaned.split(Regex("\\s+")).filter { it.isNotBlank() }
        if (words.isEmpty()) {
            return if (responsePref == "roman-ur") SpeechLanguage.ROMAN_URDU else SpeechLanguage.ENGLISH
        }

        val romanHits = words.count { ROMAN_URDU_WORDS.contains(it) }
        if (romanHits >= 2 || (romanHits >= 1 && romanHits.toFloat() / words.size >= 0.22f)) {
            return SpeechLanguage.ROMAN_URDU
        }
        if (romanHits == 0 && responsePref == "roman-ur" && words.size <= 2) {
            return SpeechLanguage.ROMAN_URDU
        }
        return SpeechLanguage.ENGLISH
    }

    fun segmentMixedLanguageSpeech(
        rawText: String,
        responsePref: String = "auto",
    ): List<SpeechSegment> {
        val clean = rawText.trim()
        if (clean.isEmpty() || LanguagePolicy.containsDevanagari(clean) || LanguagePolicy.containsUnsupportedScript(clean)) {
            return emptyList()
        }

        data class ScriptChunk(val text: String, val isUrduScript: Boolean)

        val scriptChunks = mutableListOf<ScriptChunk>()
        val current = StringBuilder()
        var currentIsUrdu: Boolean? = null

        for (ch in clean) {
            val s = ch.toString()
            val isUrduChar = URDU_CHAR_REGEX.matches(s)
            val isNeutral = NEUTRAL_CHAR_REGEX.matches(s)

            if (currentIsUrdu == null) {
                if (!isNeutral || isUrduChar) {
                    currentIsUrdu = isUrduChar
                }
                current.append(ch)
                continue
            }

            if (isNeutral || isUrduChar == currentIsUrdu) {
                current.append(ch)
            } else {
                val flushed = current.toString().trim()
                if (flushed.isNotEmpty()) {
                    scriptChunks.add(ScriptChunk(flushed, currentIsUrdu))
                }
                current.clear()
                current.append(ch)
                currentIsUrdu = isUrduChar
            }
        }

        val trailing = current.toString().trim()
        if (trailing.isNotEmpty()) {
            scriptChunks.add(ScriptChunk(trailing, currentIsUrdu == true))
        }

        val result = mutableListOf<SpeechSegment>()
        for (chunk in scriptChunks) {
            if (chunk.isUrduScript) {
                result.add(
                    SpeechSegment(
                        text = chunk.text,
                        spokenText = RomanUrduPronunciationNormalizer.normalizeUrduScriptForSpeech(chunk.text),
                        language = SpeechLanguage.URDU,
                        isRtl = true,
                    ),
                )
                continue
            }

            val clauses = CLAUSE_SPLIT_REGEX.split(chunk.text)
                .map { it.trim() }
                .filter { it.isNotEmpty() }

            for (clause in clauses) {
                val lang = classifyLatinClause(clause, responsePref)
                val spoken = if (lang == SpeechLanguage.ROMAN_URDU) {
                    RomanUrduPronunciationNormalizer.normalizeRomanUrduForSpeech(clause)
                } else {
                    clause
                }
                result.add(
                    SpeechSegment(
                        text = clause,
                        spokenText = spoken,
                        language = lang,
                        isRtl = false,
                    ),
                )
            }
        }

        return result
    }

    fun resolveSpeechLanguageSummary(
        segments: List<SpeechSegment>,
        fallbackText: String,
        responsePref: String = "auto",
    ): String {
        val langs = segments.map { it.language }.toSet()
        if (langs.contains(SpeechLanguage.URDU) && langs.contains(SpeechLanguage.ENGLISH)) {
            return "Mixed Urdu-English"
        }
        if (langs.contains(SpeechLanguage.ROMAN_URDU) && langs.contains(SpeechLanguage.ENGLISH)) {
            return "Mixed English-Roman Urdu"
        }
        if (langs.contains(SpeechLanguage.URDU)) return "Urdu"
        if (langs.contains(SpeechLanguage.ROMAN_URDU)) return "Roman Urdu"
        return when {
            RomanUrduPronunciationNormalizer.containsUrduArabicScript(fallbackText) -> "Urdu"
            responsePref == "roman-ur" -> "Roman Urdu"
            responsePref == "ur" -> "Urdu"
            else -> "English"
        }
    }
}

package com.whatsapppersonalai.companion.data.voice

/**
 * Normalizes Roman Urdu and Urdu script strictly for spoken TTS pronunciation and cadence.
 * Displayed UI text must NEVER be overwritten by this phonetic helper.
 */
object RomanUrduPronunciationNormalizer {
    private val URDU_SCRIPT_REGEX =
        Regex("[\\u0600-\\u06FF\\u0750-\\u077F\\uFB50-\\uFDFF\\uFE70-\\uFEFF]")
    private val ZERO_WIDTH_REGEX = Regex("[\\u200B\\u200C\\u200D]")
    private val ALPHA_NEWLINE_REGEX = Regex("([A-Za-z0-9])\\s*\\n+\\s*")
    private val OTHER_NEWLINE_REGEX = Regex("\\s*\\n+\\s*")
    private val COMMA_SPACE_REGEX = Regex("\\s*,\\s*")
    private val URDU_SEMICOLON_REGEX = Regex("\\s*؛\\s*")
    private val MULTI_SPACE_REGEX = Regex("\\s+")

    private val PRONUNCIATION_RULES: List<Pair<Regex, String>> = listOf(
        Regex("\\bassalam[\\s-]*o[\\s-]*alaikum\\b", RegexOption.IGNORE_CASE) to "assalaam o alaikum",
        Regex("\\bsalam\\b", RegexOption.IGNORE_CASE) to "salaam",
        Regex("\\bkhuda hafiz\\b", RegexOption.IGNORE_CASE) to "khudaa haafiz",
        Regex("\\binshallah\\b", RegexOption.IGNORE_CASE) to "in shaa Allaah",
        Regex("\\bmashallah\\b", RegexOption.IGNORE_CASE) to "maa shaa Allaah",
        Regex("\\bshukriya\\b", RegexOption.IGNORE_CASE) to "shukriyaa",
        Regex("\\bmujhe\\b", RegexOption.IGNORE_CASE) to "mujh-ay",
        Regex("\\btumhe\\b", RegexOption.IGNORE_CASE) to "tumh-ay",
        Regex("\\baapko\\b", RegexOption.IGNORE_CASE) to "aap ko",
        Regex("\\baapka\\b", RegexOption.IGNORE_CASE) to "aap kaa",
        Regex("\\baapki\\b", RegexOption.IGNORE_CASE) to "aap kee",
        Regex("\\baapke\\b", RegexOption.IGNORE_CASE) to "aap kay",
        Regex("\\bchahiye\\b", RegexOption.IGNORE_CASE) to "chaahiye",
        Regex("\\btayyar\\b", RegexOption.IGNORE_CASE) to "taiyaar",
        Regex("\\bkardo\\b", RegexOption.IGNORE_CASE) to "kar do",
        Regex("\\bkarden\\b", RegexOption.IGNORE_CASE) to "kar dein",
        Regex("\\bkarna\\b", RegexOption.IGNORE_CASE) to "karnaa",
        Regex("\\bbatayein\\b", RegexOption.IGNORE_CASE) to "bataayein",
        Regex("\\bbatao\\b", RegexOption.IGNORE_CASE) to "bataao",
        Regex("\\bbhejo\\b", RegexOption.IGNORE_CASE) to "bhej-o",
        Regex("\\bbhejna\\b", RegexOption.IGNORE_CASE) to "bhejnaa",
        Regex("\\bdikhao\\b", RegexOption.IGNORE_CASE) to "dikhaa-o",
        Regex("\\bkholo\\b", RegexOption.IGNORE_CASE) to "khol-o",
        Regex("\\byaad dilana\\b", RegexOption.IGNORE_CASE) to "yaad dilaanaa",
        Regex("\\bpaigham\\b", RegexOption.IGNORE_CASE) to "paighaam",
        Regex("\\bbaje\\b", RegexOption.IGNORE_CASE) to "bajay",
        Regex("\\bkyun\\b", RegexOption.IGNORE_CASE) to "kyoon",
        Regex("\\bkaise\\b", RegexOption.IGNORE_CASE) to "kaisay",
        Regex("\\bkahan\\b", RegexOption.IGNORE_CASE) to "kahaan",
        Regex("\\byahan\\b", RegexOption.IGNORE_CASE) to "yahaan",
        Regex("\\bwahan\\b", RegexOption.IGNORE_CASE) to "wahaan",
        Regex("\\bnahi\\b", RegexOption.IGNORE_CASE) to "naheen",
        Regex("\\bbohot\\b", RegexOption.IGNORE_CASE) to "bohat",
        Regex("\\bbahut\\b", RegexOption.IGNORE_CASE) to "bohat",
        Regex("\\baccha\\b", RegexOption.IGNORE_CASE) to "achhaa",
        Regex("\\bacha\\b", RegexOption.IGNORE_CASE) to "achhaa",
        Regex("\\btamam\\b", RegexOption.IGNORE_CASE) to "tamaam",
        Regex("\\bkya\\b", RegexOption.IGNORE_CASE) to "kyaa",
        Regex("\\bhoon\\b", RegexOption.IGNORE_CASE) to "hoon",
        Regex("\\bhain\\b", RegexOption.IGNORE_CASE) to "hain",
    )

    private val FENCED_CODE_REGEX = Regex("```[\\s\\S]*?```")
    private val MD_LINK_REGEX = Regex("\\[([^\\]]+)\\]\\((?:https?://|mailto:|tel:)[^)]+\\)", RegexOption.IGNORE_CASE)
    private val BARE_URL_REGEX = Regex("\\bhttps?://[^\\s)]+", RegexOption.IGNORE_CASE)
    private val INLINE_CODE_REGEX = Regex("`([^`]+)`")
    private val STAGE_CUE_BRACKET_REGEX = Regex(
        "\\[\\s*(?:pause|long\\s+pause|short\\s+pause|sigh|sighs|laugh|laughs|chuckle|chuckles|whisper|whispers|gasp|gasps|music|applause|cough|clears?\\s+throat|beat|silence)[^\\]]*\\]",
        RegexOption.IGNORE_CASE,
    )
    private val STAGE_CUE_PAREN_REGEX = Regex(
        "\\(\\s*(?:pause|sighs?|laughs?|chuckles?|whispers?|clears?\\s+throat)\\s*\\)",
        RegexOption.IGNORE_CASE,
    )
    private val HTML_TAG_REGEX = Regex("</?[a-zA-Z][^>]{0,120}>")
    private val EMBEDDED_JSON_REGEX = Regex("\\{[^{}]*\"[^\"]+\"\\s*:[^{}]*\\}")
    private val DIVIDER_LINE_REGEX = Regex("^[-*_=\\s]{3,}$")
    private val TABLE_ALIGN_REGEX = Regex("^\\|?[\\s:|-]{3,}\\|?$")
    private val HEADING_PREFIX_REGEX = Regex("^#{1,6}\\s+")
    private val QUOTE_PREFIX_REGEX = Regex("^>\\s?")
    private val BULLET_PREFIX_REGEX = Regex("^[-*•+]\\s+")
    private val NUMBERED_PREFIX_REGEX = Regex("^(\\d+)[.)]\\s+")
    private val EMOJI_SURROGATE_AND_VARIATION_REGEX = Regex(
    "[\\uD83C-\\uDBFF\\uDC00-\\uDFFF\\u23E9-\\u23FA\\u2600-\\u27BF\\uFE0E\\uFE0F\\u200B\\u200C\\u200D\\u2060]",
)
    private val STRAY_SYMBOLS_REGEX = Regex("[*#~`^|\\\\<>{}\\[\\]]+")

    fun containsUrduArabicScript(text: String): Boolean = URDU_SCRIPT_REGEX.containsMatchIn(text)

    /**
     * Strips Markdown, fenced code blocks, raw JSON, URLs, HTML tags, stage cues like [pause]/[laughs],
     * underscores, and emojis strictly for spoken TTS output without mutating UI display text.
     */
    fun prepareSpeechTextForTts(rawText: String): String {
        if (rawText.isBlank()) return ""
        var text = rawText.trim()
        text = FENCED_CODE_REGEX.replace(text, ", ")
        text = MD_LINK_REGEX.replace(text, "$1")
        text = BARE_URL_REGEX.replace(text, "")
        text = INLINE_CODE_REGEX.replace(text, "$1")
        text = STAGE_CUE_BRACKET_REGEX.replace(text, ", ")
        text = STAGE_CUE_PAREN_REGEX.replace(text, ", ")
        text = HTML_TAG_REGEX.replace(text, " ")
        text = EMBEDDED_JSON_REGEX.replace(text, " ")

        val lines = text.split(Regex("\\r?\\n"))
        val spokenLines = mutableListOf<String>()
        for (rawLine in lines) {
            var line = rawLine.trim()
            if (line.isEmpty()) continue
            if (DIVIDER_LINE_REGEX.matches(line) || TABLE_ALIGN_REGEX.matches(line)) continue

            line = HEADING_PREFIX_REGEX.replace(line, "")
            line = QUOTE_PREFIX_REGEX.replace(line, "")
            line = BULLET_PREFIX_REGEX.replace(line, "")
            line = NUMBERED_PREFIX_REGEX.replace(line, "$1, ")

            if (line.contains("|")) {
                line = line.split("|").map { it.trim() }.filter { it.isNotEmpty() }.joinToString(", ")
            }
            if (line.isEmpty()) continue
            val lastChar = line.last()
            if (lastChar !in charArrayOf('.', '!', '?', '،', '۔', '؟', ',', ':', ';')) {
                line = "$line."
            }
            spokenLines.add(line)
        }

        text = spokenLines.joinToString(" ")
        text = Regex("\\*\\*\\*([^*]+)\\*\\*\\*").replace(text, "$1")
        text = Regex("\\*\\*([^*]+)\\*\\*").replace(text, "$1")
        text = Regex("__([^_]+)__").replace(text, "$1")
        text = Regex("~~([^~]+)~~").replace(text, "$1")
        text = Regex("(^|\\s)\\*([^*\\n]+)\\*(?=\\s|[.,!?;:]|$)").replace(text, "$1$2")
        text = Regex("(^|\\s)_([^_\\n]+)_(?=\\s|[.,!?;:]|$)").replace(text, "$1$2")
        text = EMOJI_SURROGATE_AND_VARIATION_REGEX.replace(text, " ")
        text = Regex("\\s*[—–]+\\s*").replace(text, ", ")
        text = Regex("\\s+--+\\s+").replace(text, ", ")
        text = Regex("\\s+-\\s+").replace(text, ", ")
        text = Regex("\\.{3,}|…").replace(text, ", ")
        text = text.replace("_", " ")
        text = STRAY_SYMBOLS_REGEX.replace(text, " ")
        text = Regex("\\s*,\\s*(?:,\\s*)+").replace(text, ", ")
        text = Regex("\\.\\s*\\.(?:\\s*\\.)+").replace(text, ".")
        text = Regex("([,;:])\\s*\\.").replace(text, "$1")
        text = Regex("\\s+([.,!?;:،۔؟])").replace(text, "$1")
        text = Regex("^[,.;:\\s]+").replace(text, "")
        text = MULTI_SPACE_REGEX.replace(text, " ").trim()
        return text
    }

    fun normalizeRomanUrduForSpeech(text: String): String {
        if (text.isBlank()) return ""
        var out = ZERO_WIDTH_REGEX.replace(text, "")
        out = ALPHA_NEWLINE_REGEX.replace(out, "$1. ")
        out = OTHER_NEWLINE_REGEX.replace(out, "۔ ")
        out = COMMA_SPACE_REGEX.replace(out, ", ")
        out = URDU_SEMICOLON_REGEX.replace(out, "; ")
        out = MULTI_SPACE_REGEX.replace(out, " ").trim()

        for ((pattern, phonetic) in PRONUNCIATION_RULES) {
            out = pattern.replace(out, phonetic)
        }
        return out
    }

    fun normalizeUrduScriptForSpeech(text: String): String {
        if (text.isBlank()) return ""
        return text
            .replace(Regex("\\r?\\n+"), " ۔ ")
            .replace(Regex("،\\s*"), "، ")
            .replace(Regex("۔\\s*"), "۔ ")
            .replace(MULTI_SPACE_REGEX, " ")
            .trim()
    }
}

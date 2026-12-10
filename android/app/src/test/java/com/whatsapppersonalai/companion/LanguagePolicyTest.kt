package com.whatsapppersonalai.companion

import com.whatsapppersonalai.companion.core.security.LanguagePolicy
import org.junit.Assert.assertEquals
import org.junit.Assert.assertFalse
import org.junit.Assert.assertTrue
import org.junit.Test

class LanguagePolicyTest {
    @Test
    fun allowsEnglishUrduAndRomanUrduDisplayText() {
        assertEquals(
            "Assalam o Alaikum, I have scheduled your reminder.",
            LanguagePolicy.sanitizeOutboundAiDisplayText(
                "Assalam o Alaikum, I have scheduled your reminder.",
            ),
        )
        assertEquals(
            "جی بالکل، میں نے آپ کا پیغام تیار کر دیا ہے۔",
            LanguagePolicy.sanitizeOutboundAiDisplayText(
                "جی بالکل، میں نے آپ کا پیغام تیار کر دیا ہے۔",
            ),
        )
    }

    @Test
    fun blocksHindiDevanagariOutput() {
        val sanitized = LanguagePolicy.sanitizeOutboundAiDisplayText("नमस्ते, मैं आपकी कैसे मदद कर सकता हूँ?")
        assertFalse(LanguagePolicy.containsDevanagari(sanitized))
        assertTrue(sanitized.contains("English, Urdu, and Roman Urdu"))
    }

    @Test
    fun flagsDevanagariSpeechForRomanUrduConversion() {
        assertTrue(LanguagePolicy.shouldNormalizeSpeechOnBackend("कल सुबह नौ बजे मीटिंग है", 0.90f))
        assertTrue(LanguagePolicy.shouldNormalizeSpeechOnBackend("kal subah meeting hai", 0.30f))
        assertFalse(LanguagePolicy.shouldNormalizeSpeechOnBackend("kal subah meeting hai", 0.92f))
    }

    @Test
    fun detectsLowConfidenceClarificationRequirement() {
        assertTrue(LanguagePolicy.isLowConfidenceClarificationNeeded("a", 0.95f))
        assertTrue(LanguagePolicy.isLowConfidenceClarificationNeeded("meeting kal", 0.35f))
        assertFalse(LanguagePolicy.isLowConfidenceClarificationNeeded("meeting kal 9 baje", 0.85f))
    }
}

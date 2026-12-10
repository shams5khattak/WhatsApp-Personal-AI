package com.whatsapppersonalai.companion

import com.whatsapppersonalai.companion.data.voice.DeviceVoiceCapabilityEvaluator
import com.whatsapppersonalai.companion.data.voice.MixedLanguageSpeechSegmenter
import com.whatsapppersonalai.companion.data.voice.RomanUrduPronunciationNormalizer
import com.whatsapppersonalai.companion.data.voice.SegmentPlaybackCoordinator
import com.whatsapppersonalai.companion.data.voice.SpeechLanguage
import com.whatsapppersonalai.companion.data.voice.VerifiedDeviceVoice
import com.whatsapppersonalai.companion.data.voice.VoicePlaybackState
import org.junit.Assert.assertEquals
import org.junit.Assert.assertFalse
import org.junit.Assert.assertNotNull
import org.junit.Assert.assertNull
import org.junit.Assert.assertTrue
import org.junit.Test

class VoiceEngineAndSegmentationTest {
    @Test
    fun romanUrduNormalizerImprovesPhoneticsWithoutAlteringDisplayText() {
        val originalDisplay = "Assalam-o-Alaikum, kal subah 10 baje mujhe shukriya bhejna hai."
        val spoken = RomanUrduPronunciationNormalizer.normalizeRomanUrduForSpeech(originalDisplay)

        // Original UI display string remains untouched by value semantics
        assertEquals("Assalam-o-Alaikum, kal subah 10 baje mujhe shukriya bhejna hai.", originalDisplay)
        assertTrue(spoken.contains("assalaam o alaikum"))
        assertTrue(spoken.contains("bajay"))
        assertTrue(spoken.contains("mujh-ay"))
        assertTrue(spoken.contains("shukriyaa"))
        assertTrue(spoken.contains("bhejnaa"))
    }

    @Test
    fun segmentsMixedEnglishAndUrduWithAccurateRtlAndLanguageTags() {
        val mixed = "Meeting starts at 5:30 PM، براہ کرم وقت پر آئیں۔"
        val segments = MixedLanguageSpeechSegmenter.segmentMixedLanguageSpeech(mixed)

        assertTrue("Expected at least 2 script segments", segments.size >= 2)
        assertEquals(SpeechLanguage.ENGLISH, segments.first().language)
        assertFalse(segments.first().isRtl)
        assertEquals(SpeechLanguage.URDU, segments.last().language)
        assertTrue(segments.last().isRtl)

        val summary = MixedLanguageSpeechSegmenter.resolveSpeechLanguageSummary(segments, mixed)
        assertEquals("Mixed Urdu-English", summary)
    }

    @Test
    fun segmentsMixedEnglishAndRomanUrduClauses() {
        val mixed = "Your meeting is confirmed. Kal subah 9 baje mujhe yaad dilana."
        val segments = MixedLanguageSpeechSegmenter.segmentMixedLanguageSpeech(mixed)

        assertEquals(2, segments.size)
        assertEquals(SpeechLanguage.ENGLISH, segments[0].language)
        assertEquals(SpeechLanguage.ROMAN_URDU, segments[1].language)
        assertTrue(segments[1].spokenText.contains("bajay"))
        assertEquals(
            "Mixed English-Roman Urdu",
            MixedLanguageSpeechSegmenter.resolveSpeechLanguageSummary(segments, mixed),
        )
    }

    @Test
    fun detectsRtlDominantUrduTextAndRejectsDevanagariInSegmenter() {
        assertTrue(MixedLanguageSpeechSegmenter.isRtlDominant("السلام علیکم، میٹنگ کل صبح ہے۔"))
        assertFalse(MixedLanguageSpeechSegmenter.isRtlDominant("Please remind Ali tomorrow."))
        assertTrue(
            MixedLanguageSpeechSegmenter.segmentMixedLanguageSpeech("नमस्ते कल सुबह याद दिलाना").isEmpty(),
        )
    }

    @Test
    fun deviceCapabilityEvaluatorHonestyReportsMissingUrPk() {
        val englishOnlyVoices = listOf(
            VerifiedDeviceVoice(
                name = "en-us-x-sfg-local",
                localeTag = "en-US",
                engineName = "com.google.android.tts",
                requiresNetwork = false,
                isPakistaniUrdu = false,
                isUrdu = false,
                genderHint = "female",
            ),
        )

        val reportMissing = DeviceVoiceCapabilityEvaluator.evaluate(
            engineReady = true,
            defaultEnginePackage = "com.google.android.tts",
            installedEngines = listOf("Speech Services by Google (com.google.android.tts)"),
            voices = englishOnlyVoices,
        )
        assertFalse(reportMissing.hasPakistaniUrduVoice)
        assertFalse(reportMissing.hasAnyUrduVoice)
        assertTrue(reportMissing.hasEnglishVoice)
        assertNotNull(reportMissing.warningMessage)
        assertTrue(reportMissing.warningMessage!!.contains("Gemini Cloud TTS"))

        val withUrPk = englishOnlyVoices + VerifiedDeviceVoice(
            name = "ur-pk-x-oda-local",
            localeTag = "ur-PK",
            engineName = "com.google.android.tts",
            requiresNetwork = false,
            isPakistaniUrdu = true,
            isUrdu = true,
            genderHint = "female",
        )
        val reportReady = DeviceVoiceCapabilityEvaluator.evaluate(
            engineReady = true,
            defaultEnginePackage = "com.google.android.tts",
            installedEngines = listOf("Speech Services by Google (com.google.android.tts)"),
            voices = withUrPk,
        )
        assertTrue(reportReady.hasPakistaniUrduVoice)
        assertTrue(reportReady.hasAnyUrduVoice)
        assertNull(reportReady.warningMessage)

        val pickedUrdu = DeviceVoiceCapabilityEvaluator.selectBestDeviceVoice(
            voices = withUrPk,
            segmentLanguage = SpeechLanguage.URDU,
            englishAccent = "en-US",
            preferredGender = "female",
            explicitVoiceName = null,
        )
        assertEquals("ur-pk-x-oda-local", pickedUrdu?.name)
    }

    @Test
    fun playbackCoordinatorTransitionsCleanlyThroughPlayPauseResumeStopRepeat() {
        val segs = MixedLanguageSpeechSegmenter.segmentMixedLanguageSpeech(
            "Meeting at 9 AM. Kal subah mujhe yaad dilana.",
        )
        assertEquals(2, segs.size)

        val coordinator = SegmentPlaybackCoordinator()
        coordinator.loadSegments(segs)
        assertEquals(VoicePlaybackState.PLAYING, coordinator.snapshotState().first)
        assertEquals(0, coordinator.snapshotState().second)

        assertTrue(coordinator.pause())
        assertEquals(VoicePlaybackState.PAUSED, coordinator.snapshotState().first)

        val resumed = coordinator.resume()
        assertNotNull(resumed)
        assertEquals(VoicePlaybackState.PLAYING, coordinator.snapshotState().first)

        // Advance to segment 2
        assertTrue(coordinator.onSegmentFinished())
        assertEquals(1, coordinator.snapshotState().second)

        coordinator.stop()
        assertEquals(VoicePlaybackState.STOPPED, coordinator.snapshotState().first)

        val repeated = coordinator.repeat()
        assertNotNull(repeated)
        assertEquals(VoicePlaybackState.PLAYING, coordinator.snapshotState().first)
        assertEquals(0, coordinator.snapshotState().second)
    }

    @Test
    fun preparesExpressiveSpeechTextByStrippingMarkdownJsonCodeHtmlStageCuesAndEmojis() {
        val rawUiText = """
            ### Urgent Reminder 📋
            **Ali** ne kaha hai: [pause] ```json {"task":"call"} ```
            <b>Meeting</b> at https://meet.example.com/room_1 (laughs) ⏰
            - Call_back soon — ok?
        """.trimIndent()
        val copyOfOriginal = rawUiText

        val spoken = RomanUrduPronunciationNormalizer.prepareSpeechTextForTts(rawUiText)

        // Original UI display text remains completely intact
        assertEquals(copyOfOriginal, rawUiText)
        assertFalse(spoken.contains("**"))
        assertFalse(spoken.contains("###"))
        assertFalse(spoken.contains("```"))
        assertFalse(spoken.contains("{\"task\""))
        assertFalse(spoken.contains("https://"))
        assertFalse(spoken.contains("<b>"))
        assertFalse(spoken.contains("[pause]"))
        assertFalse(spoken.contains("(laughs)"))
        assertFalse(spoken.contains("_"))
        assertFalse(spoken.contains("📋"))
        assertFalse(spoken.contains("⏰"))
        assertTrue(spoken.contains("Urgent Reminder."))
        assertTrue(spoken.contains("Ali ne kaha hai:"))
        assertTrue(spoken.contains("Meeting at"))
        assertTrue(spoken.contains("Call back soon, ok?"))
    }
}

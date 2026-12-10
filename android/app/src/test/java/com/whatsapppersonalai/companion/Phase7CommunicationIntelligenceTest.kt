package com.whatsapppersonalai.companion

import com.whatsapppersonalai.companion.core.network.CompanionSystemStatus
import com.whatsapppersonalai.companion.core.network.OutboundWhatsAppNotification
import com.whatsapppersonalai.companion.core.security.CompanionVault
import com.whatsapppersonalai.companion.core.theme.LuxuryThemeId
import com.whatsapppersonalai.companion.data.cache.OfflineQueueAndCache
import org.json.JSONArray
import org.json.JSONObject
import org.junit.Assert.assertEquals
import org.junit.Assert.assertFalse
import org.junit.Assert.assertTrue
import org.junit.Test

class Phase7CommunicationIntelligenceTest {
    @Test
    fun companionVaultPersistsFreeOnlyAiProviderPreferencesAndBlocksLegacyOrPaidProviders() {
        val rawVault = InMemoryKeyValueVault()
        val vault = CompanionVault(rawVault)

        assertEquals("gemini", vault.getAiProvider())
        assertEquals("gemini-4-hydrogen", vault.getAiModel())
        assertEquals("manual", vault.getAiRoutingMode())
        assertTrue(vault.getAllowProviderFallback())
        assertTrue(vault.getAllowThirdPartyProviders())
        assertEquals(
            listOf("gemini", "groq", "sambanova", "cloudflare", "openrouter"),
            vault.getProviderPriorityOrder(),
        )
        assertEquals(0.0, vault.getMonthlySpendLimitUsd(), 0.0001)

        // Paid-only or removed providers are strictly rejected and coerced back to gemini
        for (blockedId in listOf("xai-grok", "nvidia", "cohere", "alibaba", "amazon")) {
            vault.setAiProvider(blockedId)
            assertEquals("gemini", vault.getAiProvider())
        }

        // Approved 5 free providers persist cleanly
        for (freeId in listOf("groq", "sambanova", "cloudflare", "openrouter")) {
            vault.setAiProvider(freeId)
            assertEquals(freeId, vault.getAiProvider())
        }

        vault.setAiModel("Meta-Llama-3.3-70B-Instruct")
        vault.setAiRoutingMode("automatic_free")
        vault.setAllowProviderFallback(false)
        vault.setDisabledProviders(listOf("openrouter", "xai-grok", "nvidia", "cohere", "alibaba"))
        vault.setProviderPriorityOrder(listOf("groq", "sambanova", "nvidia", "alibaba", "gemini"))
        vault.setAllowThirdPartyProviders(false)
        vault.setMonthlySpendLimitUsd(999.0)

        assertEquals("openrouter", vault.getAiProvider())
        assertEquals("Meta-Llama-3.3-70B-Instruct", vault.getAiModel())
        assertEquals("automatic_free", vault.getAiRoutingMode())
        assertFalse(vault.getAllowProviderFallback())
        assertEquals(listOf("openrouter"), vault.getDisabledProviders())
        assertEquals(
            listOf("groq", "sambanova", "gemini", "cloudflare", "openrouter"),
            vault.getProviderPriorityOrder(),
        )
        assertFalse(vault.getAllowThirdPartyProviders())
        assertEquals(0.0, vault.getMonthlySpendLimitUsd(), 0.0001)

        // Unknown provider falls back cleanly to gemini without storing arbitrary strings
        vault.setAiProvider("unknown-provider")
        assertEquals("gemini", vault.getAiProvider())
        assertEquals(12, LuxuryThemeId.entries.size)
    }

    @Test
    fun companionSystemStatusDefaultsToPhase7AndParsesFreeProvidersPriorityAndDiagnostics() {
        val json = JSONObject().apply {
            put("currentPhase", 7)
            put("emergencyPause", false)
            put("freeOnlyMode", true)
            put("aiPreferences", JSONObject().apply {
                put("aiProvider", "sambanova")
                put("aiModel", "Meta-Llama-3.3-70B-Instruct")
                put("routingMode", "automatic_free")
                put("allowProviderFallback", true)
                put("disabledProviders", JSONArray().put("openrouter").put("cohere").put("alibaba"))
                put(
                    "providerPriorityOrder",
                    JSONArray().put("sambanova").put("groq").put("nvidia").put("alibaba").put("gemini"),
                )
                put("allowThirdPartyProviders", true)
                put("monthlySpendLimitUsd", 0.0)
            })
            put("aiUsage", JSONObject().apply {
                put("requestsToday", 4)
                put("estimatedInputTokens", 1200)
                put("estimatedOutputTokens", 340)
                put("neuronsUsedToday", 250)
                put("neuronsDailyLimit", 10000)
                put("quotaLabel", "10,000 free Neurons/day")
                put("estimatedSpendUsdMonth", 0.0)
            })
            put("counts", JSONObject().apply {
                put("incomingNotifications", 12)
                put("missedCalls", 3)
            })
            put("aiProviders", JSONArray().apply {
                put(JSONObject().apply {
                    put("id", "cloudflare")
                    put("displayName", "Cloudflare Workers AI")
                    put("configured", true)
                    put("enabled", true)
                    put("keyConfiguredLabel", "CLOUDFLARE_ACCOUNT_ID + CLOUDFLARE_API_TOKEN")
                    put("billingTier", "free-and-paid")
                    put("eligibilityStatus", "free_limited")
                    put("verificationStatus", "verified")
                    put("supportsFreeTier", true)
                    put("starterQuotaOnly", false)
                    put("autoRoutingEligible", true)
                    put("pricingDisclosure", "10,000 free Neurons/day")
                    put("defaultModel", "@cf/meta/llama-3.1-8b-instruct-fast")
                })
            })
            put("excludedPaidProviders", JSONArray().apply {
                put(JSONObject().apply {
                    put("id", "xai-grok")
                    put("displayName", "xAI Grok")
                    put("reason", "Paid Only — No Free Tier")
                })
            })
            put("diagnosticLogs", JSONArray().apply {
                put(JSONObject().apply {
                    put("id", "diag_1")
                    put("timestamp", "2026-12-08T07:00:00Z")
                    put("providerId", "groq")
                    put("model", "openai/gpt-oss-20b")
                    put("mode", "automatic_free")
                    put("outcome", "success")
                    put("reason", "Completed free-tier chat request.")
                    put("latencyMs", 240)
                })
            })
            put("phaseStatuses", JSONArray().apply {
                put(JSONObject().apply {
                    put("phase", 7)
                    put("title", "Communication Intelligence")
                    put("status", "Implemented & Hardening")
                    put("webStatus", "Implemented")
                    put("backendStatus", "Implemented")
                    put("androidStatus", "Implemented (CI Build Pending)")
                })
            })
        }

        val parsed = CompanionSystemStatus.fromJson(json)
        assertEquals(7, parsed.currentPhase)
        assertTrue(parsed.freeOnlyMode)
        assertEquals("sambanova", parsed.aiProvider)
        assertEquals("Meta-Llama-3.3-70B-Instruct", parsed.aiModel)
        assertEquals("automatic_free", parsed.aiRoutingMode)
        assertTrue(parsed.allowProviderFallback)
        assertEquals(listOf("openrouter"), parsed.disabledProviders)
        assertEquals(
            listOf("sambanova", "groq", "gemini", "cloudflare", "openrouter"),
            parsed.providerPriorityOrder,
        )
        assertTrue(parsed.allowThirdPartyProviders)
        assertEquals(0.0, parsed.monthlySpendLimitUsd, 0.0001)
        assertEquals(4, parsed.aiRequestsToday)
        assertEquals(250, parsed.aiNeuronsUsedToday)
        assertEquals(3, parsed.missedCallsCount)
        assertEquals(1, parsed.aiProviders.size)
        assertEquals("free-and-paid", parsed.aiProviders.first().billingTier)
        assertEquals("verified", parsed.aiProviders.first().verificationStatus)
        assertTrue(parsed.aiProviders.first().supportsFreeTier)
        assertEquals(1, parsed.diagnosticLogs.size)
        assertEquals("groq", parsed.diagnosticLogs.first().providerId)
        assertEquals(1, parsed.excludedPaidProviders.size)
        assertEquals("xai-grok", parsed.excludedPaidProviders.first().id)
        assertEquals(1, parsed.phaseStatuses.size)
        assertEquals(7, parsed.phaseStatuses.first().phase)
    }

    @Test
    fun offlineQueuePreservesEventTypeAndSenderPhoneAcrossSerialization() {
        val rawVault = InMemoryKeyValueVault()
        val cache = OfflineQueueAndCache(rawVault)
        val item = OutboundWhatsAppNotification(
            packageName = "com.whatsapp",
            eventType = "missed_call",
            senderName = "+92 300 7654321",
            senderPhone = "+923007654321",
            messageText = "Missed voice call",
            conversationTitle = null,
            isGroup = false,
            remoteInputAvailable = false,
            dedupKey = "call_dedup_1",
            receivedAt = "2026-12-07T05:00:00Z",
        )

        cache.enqueuePendingNotifications("user_1", listOf(item))
        val restored = cache.getPendingNotifications("user_1")

        assertEquals(1, restored.size)
        assertEquals("missed_call", restored.first().eventType)
        assertEquals("+923007654321", restored.first().senderPhone)
    }
}

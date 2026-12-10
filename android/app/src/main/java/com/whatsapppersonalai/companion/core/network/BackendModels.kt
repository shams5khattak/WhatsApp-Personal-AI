package com.whatsapppersonalai.companion.core.network

import com.whatsapppersonalai.companion.core.theme.CustomMobileThemePreset
import com.whatsapppersonalai.companion.core.theme.EDITABLE_MOBILE_COLOR_KEYS
import com.whatsapppersonalai.companion.core.theme.LuxuryThemeId
import com.whatsapppersonalai.companion.core.theme.MobileColorOverrides
import com.whatsapppersonalai.companion.core.theme.formatColorHex
import com.whatsapppersonalai.companion.core.theme.isArgbDark
import com.whatsapppersonalai.companion.core.theme.normalizeHexString
import com.whatsapppersonalai.companion.core.theme.parseHexColorOrNull
import org.json.JSONArray
import org.json.JSONObject

data class MobileThemePreferenceItem(
    val selectedThemeId: String,
    val customColors: Map<String, String>,
    val updatedAt: String?,
) {
    fun toOverrides(): MobileColorOverrides = MobileColorOverrides.fromStringMap(customColors)

    companion object {
        fun fromJson(json: JSONObject?): MobileThemePreferenceItem? {
            if (json == null) return null
            val selectedId = json.optString("selectedThemeId", "luxury_obsidian")
                .trim()
                .ifEmpty { "luxury_obsidian" }
            val rawColors = json.optJSONObject("customColors")
            val validColors = linkedMapOf<String, String>()
            if (rawColors != null) {
                EDITABLE_MOBILE_COLOR_KEYS.forEach { key ->
                    val normalized = normalizeHexString(rawColors.optString(key))
                    if (normalized != null) {
                        validColors[key] = normalized
                    }
                }
            }
            val updatedAt = json.optString("updatedAt").takeIf { it.isNotBlank() && it != "null" }
            return MobileThemePreferenceItem(
                selectedThemeId = selectedId,
                customColors = validColors,
                updatedAt = updatedAt,
            )
        }
    }
}

data class CustomThemePresetDto(
    val id: String,
    val name: String,
    val baseThemeId: String,
    val isDark: Boolean,
    val colors: Map<String, String>,
) {
    fun toPreset(): CustomMobileThemePreset {
        val baseEnum = LuxuryThemeId.fromKey(baseThemeId)
        val parsed = linkedMapOf<String, Long>()
        EDITABLE_MOBILE_COLOR_KEYS.forEach { key ->
            val argb = parseHexColorOrNull(colors[key])
            if (argb != null) parsed[key] = argb
        }
        val bg = parsed["bgPrimary"] ?: baseEnum.paletteSpec.bgPrimary
        return CustomMobileThemePreset(
            id = id,
            name = name,
            baseThemeId = baseEnum,
            isDark = if (parsed.containsKey("bgPrimary")) isArgbDark(bg) else isDark,
            colors = parsed,
        )
    }

    companion object {
        fun fromJson(json: JSONObject): CustomThemePresetDto? {
            val id = json.optString("id").trim()
            val name = json.optString("name").trim()
            if (id.isEmpty() || name.isEmpty()) return null
            val baseId = LuxuryThemeId.fromKey(json.optString("baseThemeId", "luxury_obsidian")).storageKey
            val rawColors = json.optJSONObject("colors") ?: JSONObject()
            val map = linkedMapOf<String, String>()
            EDITABLE_MOBILE_COLOR_KEYS.forEach { key ->
                val norm = normalizeHexString(rawColors.optString(key))
                if (norm != null) map[key] = norm
            }
            return CustomThemePresetDto(
                id = id,
                name = name.take(60),
                baseThemeId = baseId,
                isDark = json.optBoolean("isDark", true),
                colors = map,
            )
        }
    }
}

data class AiProviderModelItem(
    val id: String,
    val label: String,
    val contextWindow: Int,
    val isFreeTierEligible: Boolean,
    val pricingSummary: String,
) {
    companion object {
        fun fromJson(json: JSONObject): AiProviderModelItem = AiProviderModelItem(
            id = json.optString("id"),
            label = json.optString("label", json.optString("id")),
            contextWindow = json.optInt("contextWindow", 128000),
            isFreeTierEligible = json.optBoolean("isFreeTierEligible", false),
            pricingSummary = json.optString("pricingSummary", ""),
        )
    }
}

data class ExcludedPaidProviderItem(
    val id: String,
    val displayName: String,
    val reason: String,
) {
    companion object {
        fun fromJson(json: JSONObject): ExcludedPaidProviderItem = ExcludedPaidProviderItem(
            id = json.optString("id"),
            displayName = json.optString("displayName", json.optString("id")),
            reason = json.optString("reason", "Paid Only — No Free Tier"),
        )
    }
}

data class ProviderTestResultItem(
    val providerId: String,
    val ok: Boolean,
    val modelTested: String,
    val latencyMs: Long?,
    val quotaLabel: String,
    val error: String?,
) {
    companion object {
        fun fromJson(json: JSONObject): ProviderTestResultItem = ProviderTestResultItem(
            providerId = json.optString("providerId"),
            ok = json.optBoolean("ok", false),
            modelTested = json.optString("modelTested", ""),
            latencyMs = if (json.has("latencyMs") && !json.isNull("latencyMs")) json.optLong("latencyMs") else null,
            quotaLabel = json.optString("quotaLabel", "Quota information unavailable"),
            error = json.optString("error").takeIf { it.isNotBlank() && it != "null" },
        )
    }
}

val ALLOWED_FREE_AI_PROVIDERS: Set<String> = setOf(
    "gemini",
    "groq",
    "sambanova",
    "cloudflare",
    "openrouter",
)

val DEFAULT_AI_PROVIDER_PRIORITY: List<String> = listOf(
    "gemini",
    "groq",
    "sambanova",
    "cloudflare",
    "openrouter",
)

fun normalizeAiProviderPriorityOrder(raw: List<String>): List<String> {
    val seen = LinkedHashSet<String>()
    for (entry in raw) {
        val clean = entry.trim().lowercase()
        if (clean in ALLOWED_FREE_AI_PROVIDERS && !seen.contains(clean)) {
            seen.add(clean)
        }
    }
    for (fallback in DEFAULT_AI_PROVIDER_PRIORITY) {
        if (!seen.contains(fallback)) {
            seen.add(fallback)
        }
    }
    return seen.toList()
}

data class AiProviderCatalogItem(
    val id: String,
    val displayName: String,
    val configured: Boolean,
    val enabled: Boolean = true,
    val keyConfiguredLabel: String = "",
    val billingTier: String,
    val eligibilityStatus: String = "free_verified",
    val verificationStatus: String = "unverified",
    val lastVerifiedAt: String? = null,
    val cooldownUntil: String? = null,
    val cooldownReason: String? = null,
    val supportsFreeTier: Boolean,
    val starterQuotaOnly: Boolean = false,
    val autoRoutingEligible: Boolean = true,
    val pricingDisclosure: String,
    val rateLimitDisclosure: String,
    val privacyDisclosure: String,
    val defaultModel: String,
    val models: List<AiProviderModelItem>,
    val requestsToday: Int = 0,
    val estimatedInputTokens: Int = 0,
    val estimatedOutputTokens: Int = 0,
    val neuronsUsedToday: Int? = null,
    val neuronsDailyLimit: Int? = null,
    val rateLimitResetAt: String? = null,
    val quotaLabel: String = "Quota information unavailable",
    val lastError: String? = null,
) {
    companion object {
        fun fromJson(json: JSONObject): AiProviderCatalogItem {
            val modelsArr = json.optJSONArray("models") ?: JSONArray()
            val models = buildList {
                for (i in 0 until modelsArr.length()) {
                    val obj = modelsArr.optJSONObject(i) ?: continue
                    add(AiProviderModelItem.fromJson(obj))
                }
            }
            val health = json.optJSONObject("health")
            val quota = health?.optJSONObject("quota")
            return AiProviderCatalogItem(
                id = json.optString("id"),
                displayName = json.optString("displayName", json.optString("id")),
                configured = json.optBoolean("configured", false),
                enabled = json.optBoolean("enabled", health?.optBoolean("enabled", true) ?: true),
                keyConfiguredLabel = json.optString("keyConfiguredLabel", ""),
                billingTier = json.optString("billingTier", "free-and-paid"),
                eligibilityStatus = json.optString("eligibilityStatus", health?.optString("eligibilityStatus") ?: "free_verified"),
                verificationStatus = json.optString("verificationStatus", health?.optString("verificationStatus") ?: "unverified"),
                lastVerifiedAt = json.optString("lastVerifiedAt", health?.optString("lastVerifiedAt") ?: "").takeIf { it.isNotBlank() && it != "null" },
                cooldownUntil = json.optString("cooldownUntil", health?.optString("cooldownUntil") ?: "").takeIf { it.isNotBlank() && it != "null" },
                cooldownReason = json.optString("cooldownReason", health?.optString("cooldownReason") ?: "").takeIf { it.isNotBlank() && it != "null" },
                supportsFreeTier = json.optBoolean("supportsFreeTier", false),
                starterQuotaOnly = json.optBoolean("starterQuotaOnly", false),
                autoRoutingEligible = json.optBoolean("autoRoutingEligible", true),
                pricingDisclosure = json.optString("pricingDisclosure", ""),
                rateLimitDisclosure = json.optString("rateLimitDisclosure", ""),
                privacyDisclosure = json.optString("privacyDisclosure", ""),
                defaultModel = json.optString("defaultModel", ""),
                models = models,
                requestsToday = quota?.optInt("requestsToday", 0) ?: 0,
                estimatedInputTokens = quota?.optInt("estimatedInputTokens", 0) ?: 0,
                estimatedOutputTokens = quota?.optInt("estimatedOutputTokens", 0) ?: 0,
                neuronsUsedToday = if (quota != null && quota.has("neuronsUsedToday") && !quota.isNull("neuronsUsedToday")) quota.optInt("neuronsUsedToday") else null,
                neuronsDailyLimit = if (quota != null && quota.has("neuronsDailyLimit") && !quota.isNull("neuronsDailyLimit")) quota.optInt("neuronsDailyLimit") else null,
                rateLimitResetAt = quota?.optString("rateLimitResetAt")?.takeIf { it.isNotBlank() && it != "null" },
                quotaLabel = quota?.optString("quotaLabel")?.takeIf { it.isNotBlank() } ?: "Quota information unavailable",
                lastError = health?.optString("lastError")?.takeIf { it.isNotBlank() && it != "null" },
            )
        }
    }
}

data class AiRoutingDiagnosticItem(
    val id: String,
    val timestamp: String,
    val providerId: String,
    val model: String,
    val mode: String,
    val outcome: String,
    val reason: String,
    val latencyMs: Long? = null,
    val quotaSnapshot: String? = null,
) {
    companion object {
        fun fromJson(json: JSONObject): AiRoutingDiagnosticItem = AiRoutingDiagnosticItem(
            id = json.optString("id"),
            timestamp = json.optString("timestamp"),
            providerId = json.optString("providerId"),
            model = json.optString("model"),
            mode = json.optString("mode", "manual"),
            outcome = json.optString("outcome", "success"),
            reason = json.optString("reason", ""),
            latencyMs = if (json.has("latencyMs") && !json.isNull("latencyMs")) json.optLong("latencyMs") else null,
            quotaSnapshot = json.optString("quotaSnapshot").takeIf { it.isNotBlank() && it != "null" },
        )
    }
}

data class PhaseStatusItem(
    val phase: Int,
    val title: String,
    val status: String,
    val webStatus: String,
    val backendStatus: String,
    val androidStatus: String,
    val verificationScope: String,
    val summary: String,
) {
    companion object {
        fun fromJson(json: JSONObject): PhaseStatusItem = PhaseStatusItem(
            phase = json.optInt("phase", 0),
            title = json.optString("title", ""),
            status = json.optString("status", "Planned"),
            webStatus = json.optString("webStatus", "Planned"),
            backendStatus = json.optString("backendStatus", "Planned"),
            androidStatus = json.optString("androidStatus", "Planned"),
            verificationScope = json.optString("verificationScope", ""),
            summary = json.optString("summary", ""),
        )
    }
}

data class CompanionSystemStatus(
    val currentPhase: Int,
    val phaseTitle: String,
    val emergencyPause: Boolean,
    val requestsUsedToday: Int,
    val dailyRequestLimit: Int,
    val aiStatusLabel: String,
    val aiProvider: String,
    val aiModel: String,
    val aiRoutingMode: String = "manual",
    val allowProviderFallback: Boolean,
    val disabledProviders: List<String> = emptyList(),
    val providerPriorityOrder: List<String> = DEFAULT_AI_PROVIDER_PRIORITY,
    val allowThirdPartyProviders: Boolean = true,
    val freeOnlyMode: Boolean = true,
    val monthlySpendLimitUsd: Double,
    val estimatedSpendUsdMonth: Double,
    val aiRequestsToday: Int = 0,
    val aiEstimatedInputTokens: Int = 0,
    val aiEstimatedOutputTokens: Int = 0,
    val aiNeuronsUsedToday: Int? = null,
    val aiNeuronsDailyLimit: Int? = null,
    val aiQuotaLabel: String = "Quota information unavailable",
    val aiProviders: List<AiProviderCatalogItem>,
    val excludedPaidProviders: List<ExcludedPaidProviderItem> = emptyList(),
    val diagnosticLogs: List<AiRoutingDiagnosticItem> = emptyList(),
    val phaseStatuses: List<PhaseStatusItem>,
    val pairedDevicesCount: Int,
    val connectedDevicesCount: Int,
    val lastSyncAt: String?,
    val notificationPermissionGranted: Boolean,
    val listenerActive: Boolean,
    val incomingNotificationsCount: Int,
    val missedCallsCount: Int,
    val preferredLanguage: String,
    val responseLanguage: String,
    val voiceResponsesEnabled: Boolean,
    val speechRate: Float,
    val speechPitch: Float,
    val selectedVoiceUri: String?,
    val interruptOnSpeech: Boolean,
    val voiceEngine: String,
    val urduVoiceId: String?,
    val englishAccent: String,
    val voiceGender: String,
    val mobileThemePreference: MobileThemePreferenceItem? = null,
    val customThemes: List<CustomThemePresetDto> = emptyList(),
) {
    companion object {
        fun fromJson(json: JSONObject): CompanionSystemStatus {
            val ai = json.optJSONObject("aiEngine") ?: JSONObject()
            val aiPrefs = json.optJSONObject("aiPreferences") ?: JSONObject()
            val aiUsage = json.optJSONObject("aiUsage") ?: JSONObject()
            val androidComp = json.optJSONObject("androidCompanion") ?: JSONObject()
            val wa = json.optJSONObject("whatsappIntegration") ?: JSONObject()
            val counts = json.optJSONObject("counts") ?: JSONObject()
            val voice = json.optJSONObject("voicePreferences") ?: JSONObject()

            val providersArr = json.optJSONArray("aiProviders") ?: JSONArray()
            val providers = buildList {
                for (i in 0 until providersArr.length()) {
                    val obj = providersArr.optJSONObject(i) ?: continue
                    add(AiProviderCatalogItem.fromJson(obj))
                }
            }

            val excludedArr = json.optJSONArray("excludedPaidProviders") ?: JSONArray()
            val excludedProviders = buildList {
                for (i in 0 until excludedArr.length()) {
                    val obj = excludedArr.optJSONObject(i) ?: continue
                    add(ExcludedPaidProviderItem.fromJson(obj))
                }
            }

            val diagArr = json.optJSONArray("diagnosticLogs") ?: JSONArray()
            val diagnostics = buildList {
                for (i in 0 until diagArr.length()) {
                    val obj = diagArr.optJSONObject(i) ?: continue
                    add(AiRoutingDiagnosticItem.fromJson(obj))
                }
            }

            val disabledArr = aiPrefs.optJSONArray("disabledProviders") ?: JSONArray()
            val disabledProviders = buildList {
                for (i in 0 until disabledArr.length()) {
                    val v = disabledArr.optString(i).trim().lowercase()
                    if (v in ALLOWED_FREE_AI_PROVIDERS && !contains(v)) add(v)
                }
            }

            val priorityArr = aiPrefs.optJSONArray("providerPriorityOrder") ?: JSONArray()
            val rawPriority = buildList {
                for (i in 0 until priorityArr.length()) {
                    val v = priorityArr.optString(i).trim().lowercase()
                    if (v.isNotBlank()) add(v)
                }
            }
            val priorityOrder = normalizeAiProviderPriorityOrder(rawPriority)

            val phasesArr = json.optJSONArray("phaseStatuses") ?: JSONArray()
            val phases = buildList {
                for (i in 0 until phasesArr.length()) {
                    val obj = phasesArr.optJSONObject(i) ?: continue
                    add(PhaseStatusItem.fromJson(obj))
                }
            }

            val rawProvider = aiPrefs.optString("aiProvider", "gemini").trim().lowercase()
            val safeProvider = if (rawProvider in ALLOWED_FREE_AI_PROVIDERS) {
                rawProvider
            } else {
                "gemini"
            }

            val themePrefs = json.optJSONObject("themePreferences")
            // Android intentionally consumes ONLY mobile + customThemes and ignores desktop settings.
            val mobileThemePref = MobileThemePreferenceItem.fromJson(themePrefs?.optJSONObject("mobile"))
            val customThemesArr = themePrefs?.optJSONArray("customThemes") ?: JSONArray()
            val customThemesList = buildList {
                for (i in 0 until customThemesArr.length()) {
                    customThemesArr.optJSONObject(i)?.let { obj ->
                        CustomThemePresetDto.fromJson(obj)?.let(::add)
                    }
                }
            }

            return CompanionSystemStatus(
                currentPhase = json.optInt("currentPhase", 8),
                phaseTitle = json.optString("phaseTitle", "Tasks, Reminders & Automations"),
                emergencyPause = json.optBoolean("emergencyPause", false),
                requestsUsedToday = ai.optInt("requestsUsedToday", 0),
                dailyRequestLimit = ai.optInt("dailyRequestLimit", 250),
                aiStatusLabel = ai.optString("statusLabel", ""),
                aiProvider = safeProvider,
                aiModel = aiPrefs.optString("aiModel", ai.optString("model", "gemini-4-hydrogen")),
                aiRoutingMode = if (aiPrefs.optString("routingMode") == "automatic_free") "automatic_free" else "manual",
                allowProviderFallback = aiPrefs.optBoolean("allowProviderFallback", false),
                disabledProviders = disabledProviders,
                providerPriorityOrder = priorityOrder,
                allowThirdPartyProviders = aiPrefs.optBoolean("allowThirdPartyProviders", true),
                freeOnlyMode = json.optBoolean("freeOnlyMode", true),
                monthlySpendLimitUsd = 0.0,
                estimatedSpendUsdMonth = 0.0,
                aiRequestsToday = aiUsage.optInt("requestsToday", ai.optInt("requestsUsedToday", 0)),
                aiEstimatedInputTokens = aiUsage.optInt("estimatedInputTokens", 0),
                aiEstimatedOutputTokens = aiUsage.optInt("estimatedOutputTokens", 0),
                aiNeuronsUsedToday = if (aiUsage.has("neuronsUsedToday") && !aiUsage.isNull("neuronsUsedToday")) aiUsage.optInt("neuronsUsedToday") else null,
                aiNeuronsDailyLimit = if (aiUsage.has("neuronsDailyLimit") && !aiUsage.isNull("neuronsDailyLimit")) aiUsage.optInt("neuronsDailyLimit") else null,
                aiQuotaLabel = aiUsage.optString("quotaLabel").takeIf { it.isNotBlank() && it != "null" } ?: "Quota information unavailable",
                aiProviders = providers,
                excludedPaidProviders = excludedProviders,
                diagnosticLogs = diagnostics,
                phaseStatuses = phases,
                pairedDevicesCount = androidComp.optInt("pairedDevicesCount", 0),
                connectedDevicesCount = androidComp.optInt("connectedDevicesCount", 0),
                lastSyncAt = androidComp.optString("lastSyncAt").takeIf { it.isNotBlank() && it != "null" },
                notificationPermissionGranted = wa.optBoolean("notificationPermissionGranted", false),
                listenerActive = wa.optBoolean("listenerActive", false),
                incomingNotificationsCount = counts.optInt("incomingNotifications", 0),
                missedCallsCount = counts.optInt("missedCalls", 0),
                preferredLanguage = voice.optString("preferredLanguage", "auto"),
                responseLanguage = voice.optString("responseLanguage", "auto"),
                voiceResponsesEnabled = voice.optBoolean("voiceResponsesEnabled", true),
                speechRate = voice.optDouble("speechRate", 1.0).toFloat(),
                speechPitch = voice.optDouble("speechPitch", 1.0).toFloat(),
                selectedVoiceUri = voice.optString("selectedVoiceURI").takeIf { it.isNotBlank() && it != "null" },
                interruptOnSpeech = voice.optBoolean("interruptOnSpeech", true),
                voiceEngine = voice.optString("voiceEngine", "auto"),
                urduVoiceId = voice.optString("urduVoiceId").takeIf { it.isNotBlank() && it != "null" },
                englishAccent = voice.optString("englishAccent", "auto"),
                voiceGender = voice.optString("voiceGender", "any"),
                mobileThemePreference = mobileThemePref,
                customThemes = customThemesList,
            )
        }
    }
}

data class CloudVoiceEntry(
    val id: String,
    val label: String,
    val gender: String,
    val provider: String,
    val accentDisclosure: String,
) {
    companion object {
        fun fromJson(json: JSONObject): CloudVoiceEntry = CloudVoiceEntry(
            id = json.optString("id"),
            label = json.optString("label"),
            gender = json.optString("gender", "any"),
            provider = json.optString("provider", "gemini-3.8-flash-lite-tts"),
            accentDisclosure = json.optString("accentDisclosure"),
        )
    }
}

data class CloudVoiceCapabilities(
    val aiConfigured: Boolean,
    val ttsModel: String,
    val pakistaniUrduAccentNote: String,
    val cloudVoices: List<CloudVoiceEntry>,
) {
    companion object {
        fun fromJson(json: JSONObject): CloudVoiceCapabilities {
            val arr = json.optJSONArray("cloudVoices") ?: JSONArray()
            val list = buildList {
                for (i in 0 until arr.length()) {
                    add(CloudVoiceEntry.fromJson(arr.getJSONObject(i)))
                }
            }
            return CloudVoiceCapabilities(
                aiConfigured = json.optBoolean("aiConfigured", false),
                ttsModel = json.optString("ttsModel", "gemini-3.8-flash-lite-tts"),
                pakistaniUrduAccentNote = json.optString("pakistaniUrduAccentNote"),
                cloudVoices = list,
            )
        }
    }
}

data class TtsSynthesisResult(
    val wavBytes: ByteArray,
    val model: String,
    val voiceName: String,
    val detectedLanguage: String,
    val normalizedSpeechText: String,
    val latencyMs: Long,
)

data class OutboundWhatsAppNotification(
    val id: String? = null,
    val packageName: String,
    val eventType: String = "message",
    val senderName: String,
    val senderPhone: String? = null,
    val messageText: String,
    val conversationTitle: String?,
    val isGroup: Boolean,
    val remoteInputAvailable: Boolean,
    val dedupKey: String,
    val receivedAt: String,
) {
    fun toJson(): JSONObject = JSONObject().apply {
        if (!id.isNullOrBlank()) put("id", id)
        put("packageName", packageName)
        put("eventType", eventType)
        put("senderName", senderName)
        if (!senderPhone.isNullOrBlank()) put("senderPhone", senderPhone)
        put("messageText", messageText)
        if (!conversationTitle.isNullOrBlank()) put("conversationTitle", conversationTitle)
        put("isGroup", isGroup)
        put("remoteInputAvailable", remoteInputAvailable)
        put("dedupKey", dedupKey)
        put("receivedAt", receivedAt)
    }
}

data class SyncedWhatsAppNotification(
    val id: String,
    val deviceId: String,
    val packageName: String,
    val eventType: String = "message",
    val senderName: String,
    val senderPhone: String? = null,
    val messageText: String,
    val conversationTitle: String?,
    val isGroup: Boolean,
    val remoteInputAvailable: Boolean,
    val actionStatus: String,
    val dedupKey: String,
    val receivedAt: String,
) {
    companion object {
        fun fromJson(json: JSONObject): SyncedWhatsAppNotification = SyncedWhatsAppNotification(
            id = json.optString("id"),
            deviceId = json.optString("deviceId"),
            packageName = json.optString("packageName"),
            eventType = json.optString("eventType", "message"),
            senderName = json.optString("senderName"),
            senderPhone = json.optString("senderPhone").takeIf { it.isNotBlank() && it != "null" },
            messageText = json.optString("messageText"),
            conversationTitle = json.optString("conversationTitle").takeIf { it.isNotBlank() && it != "null" },
            isGroup = json.optBoolean("isGroup", false),
            remoteInputAvailable = json.optBoolean("remoteInputAvailable", false),
            actionStatus = json.optString("actionStatus", "captured"),
            dedupKey = json.optString("dedupKey"),
            receivedAt = json.optString("receivedAt"),
        )
    }
}

data class PendingDraftAction(
    val actionId: String,
    val functionName: String,
    val title: String,
    val summary: String,
    val recipientName: String?,
    val messageText: String?,
    val payloadTitle: String? = null,
    val payloadSchedule: String? = null,
    val payloadPriority: String? = null,
    val payloadRuleName: String? = null,
    val status: String,
) {
    companion object {
        fun fromJson(json: JSONObject?): PendingDraftAction? {
            if (json == null) return null
            val actionId = json.optString("actionId")
            if (actionId.isBlank()) return null
            val payload = json.optJSONObject("payload") ?: JSONObject()
            val dDate = payload.optString("dueDate").takeIf { it.isNotBlank() && it != "null" }
                ?: payload.optString("scheduledDate").takeIf { it.isNotBlank() && it != "null" }
            val dTime = payload.optString("dueTime").takeIf { it.isNotBlank() && it != "null" }
                ?: payload.optString("scheduledTime").takeIf { it.isNotBlank() && it != "null" }
            val scheduleLabel = listOfNotNull(dDate, dTime).joinToString(" ").takeIf { it.isNotBlank() }
            return PendingDraftAction(
                actionId = actionId,
                functionName = json.optString("functionName"),
                title = json.optString("title"),
                summary = json.optString("summary"),
                recipientName = payload.optString("recipientName").takeIf { it.isNotBlank() && it != "null" },
                messageText = payload.optString("messageText").takeIf { it.isNotBlank() && it != "null" },
                payloadTitle = payload.optString("title").takeIf { it.isNotBlank() && it != "null" },
                payloadSchedule = scheduleLabel,
                payloadPriority = payload.optString("priority").takeIf { it.isNotBlank() && it != "null" },
                payloadRuleName = payload.optString("name").takeIf { it.isNotBlank() && it != "null" },
                status = json.optString("status", "pending"),
            )
        }
    }
}

data class AiAssistantTurn(
    val id: String,
    val role: String,
    val text: String,
    val detectedLanguage: String,
    val pendingAction: PendingDraftAction? = null,
    val model: String? = null,
    val providerUsed: String? = null,
    val fallbackTriggered: Boolean = false,
    val fallbackReason: String? = null,
    val estimatedCostUsd: Double? = null,
    val latencyMs: Long? = null,
    val timestamp: String,
)

data class AiChatResult(
    val reply: String,
    val detectedLanguage: String,
    val model: String,
    val providerUsed: String?,
    val fallbackTriggered: Boolean,
    val fallbackReason: String?,
    val estimatedCostUsd: Double?,
    val latencyMs: Long?,
    val pendingAction: PendingDraftAction?,
) {
    companion object {
        fun fromJson(json: JSONObject): AiChatResult = AiChatResult(
            reply = json.optString("reply"),
            detectedLanguage = json.optString("detectedLanguage", "English"),
            model = json.optString("model", ""),
            providerUsed = json.optString("providerUsed").takeIf { it.isNotBlank() && it != "null" },
            fallbackTriggered = json.optBoolean("fallbackTriggered", false),
            fallbackReason = json.optString("fallbackReason").takeIf { it.isNotBlank() && it != "null" },
            estimatedCostUsd = if (json.has("estimatedCostUsd")) json.optDouble("estimatedCostUsd") else null,
            latencyMs = if (json.has("latencyMs")) json.optLong("latencyMs") else null,
            pendingAction = PendingDraftAction.fromJson(json.optJSONObject("pendingAction")),
        )
    }
}

data class SpeechNormalizationResult(
    val transcript: String,
    val detectedLanguage: String,
    val convertedFromHindi: Boolean,
    val requiresClarification: Boolean,
    val clarificationReason: String?,
) {
    companion object {
        fun fromJson(json: JSONObject): SpeechNormalizationResult = SpeechNormalizationResult(
            transcript = json.optString("transcript"),
            detectedLanguage = json.optString("detectedLanguage", "Roman Urdu"),
            convertedFromHindi = json.optBoolean("convertedFromHindi", false),
            requiresClarification = json.optBoolean("requiresClarification", false),
            clarificationReason = json.optString("clarificationReason").takeIf { it.isNotBlank() && it != "null" },
        )
    }
}

data class CommunicationEventItem(
    val id: String,
    val sourceNotificationId: String,
    val dedupKey: String,
    val packageName: String,
    val eventType: String,
    val senderName: String,
    val senderPhone: String?,
    val conversationTitle: String?,
    val isGroup: Boolean,
    val messageText: String,
    val matchedContactId: String?,
    val matchedContactName: String?,
    val matchingConfidence: Double,
    val mappingConfirmed: Boolean,
    val priority: String,
    val priorityReason: String,
    val priorityConfidence: Double,
    val analysisStatus: String,
    val summary: String,
    val detectedIntents: List<String>,
    val deadlines: List<String>,
    val responseRequired: Boolean,
    val responseStatus: String,
    val remoteInputAvailable: Boolean,
    val receivedAt: String,
) {
    companion object {
        private fun jsonArrayToList(arr: JSONArray?): List<String> {
            if (arr == null) return emptyList()
            return buildList {
                for (i in 0 until arr.length()) {
                    val v = arr.optString(i)
                    if (v.isNotBlank()) add(v)
                }
            }
        }

        fun fromJson(json: JSONObject): CommunicationEventItem = CommunicationEventItem(
            id = json.optString("id"),
            sourceNotificationId = json.optString("sourceNotificationId"),
            dedupKey = json.optString("dedupKey"),
            packageName = json.optString("packageName", "com.whatsapp"),
            eventType = json.optString("eventType", "message"),
            senderName = json.optString("senderName"),
            senderPhone = json.optString("senderPhone").takeIf { it.isNotBlank() && it != "null" },
            conversationTitle = json.optString("conversationTitle").takeIf { it.isNotBlank() && it != "null" },
            isGroup = json.optBoolean("isGroup", false),
            messageText = json.optString("messageText"),
            matchedContactId = json.optString("matchedContactId").takeIf { it.isNotBlank() && it != "null" },
            matchedContactName = json.optString("matchedContactName").takeIf { it.isNotBlank() && it != "null" },
            matchingConfidence = json.optDouble("matchingConfidence", 0.0),
            mappingConfirmed = json.optBoolean("mappingConfirmed", false),
            priority = json.optString("priority", "normal"),
            priorityReason = json.optString("priorityReason", ""),
            priorityConfidence = json.optDouble("priorityConfidence", 0.0),
            analysisStatus = json.optString("analysisStatus", "processed"),
            summary = json.optString("summary", ""),
            detectedIntents = jsonArrayToList(json.optJSONArray("detectedIntents")),
            deadlines = jsonArrayToList(json.optJSONArray("deadlines")),
            responseRequired = json.optBoolean("responseRequired", true),
            responseStatus = json.optString("responseStatus", "needs_response"),
            remoteInputAvailable = json.optBoolean("remoteInputAvailable", false),
            receivedAt = json.optString("receivedAt"),
        )
    }
}

data class SmartReplyDraftItem(
    val id: String,
    val communicationEventId: String,
    val contactId: String?,
    val recipientName: String,
    val tone: String,
    val language: String,
    val draftText: String,
    val status: String,
    val userEdited: Boolean,
    val model: String?,
    val createdAt: String,
) {
    companion object {
        fun fromJson(json: JSONObject): SmartReplyDraftItem = SmartReplyDraftItem(
            id = json.optString("id"),
            communicationEventId = json.optString("communicationEventId"),
            contactId = json.optString("contactId").takeIf { it.isNotBlank() && it != "null" },
            recipientName = json.optString("recipientName"),
            tone = json.optString("tone", "polite"),
            language = json.optString("language", "English"),
            draftText = json.optString("draftText"),
            status = json.optString("status", "draft"),
            userEdited = json.optBoolean("userEdited", false),
            model = json.optString("model").takeIf { it.isNotBlank() && it != "null" },
            createdAt = json.optString("createdAt"),
        )
    }
}

data class CommunicationSuggestionItem(
    val id: String,
    val communicationEventId: String,
    val suggestionType: String,
    val title: String,
    val explanation: String,
    val suggestedDate: String?,
    val suggestedTime: String?,
    val confidence: Double,
    val status: String,
) {
    companion object {
        fun fromJson(json: JSONObject): CommunicationSuggestionItem = CommunicationSuggestionItem(
            id = json.optString("id"),
            communicationEventId = json.optString("communicationEventId"),
            suggestionType = json.optString("suggestionType", "follow_up"),
            title = json.optString("title"),
            explanation = json.optString("explanation"),
            suggestedDate = json.optString("suggestedDate").takeIf { it.isNotBlank() && it != "null" },
            suggestedTime = json.optString("suggestedTime").takeIf { it.isNotBlank() && it != "null" },
            confidence = json.optDouble("confidence", 0.5),
            status = json.optString("status", "pending"),
        )
    }
}

data class CommunicationSummaryItem(
    val id: String,
    val scope: String,
    val timePeriodLabel: String,
    val coverageDisclosure: String,
    val summaryText: String,
    val eventCount: Int,
    val language: String,
    val createdAt: String,
) {
    companion object {
        fun fromJson(json: JSONObject): CommunicationSummaryItem = CommunicationSummaryItem(
            id = json.optString("id"),
            scope = json.optString("scope", "recent"),
            timePeriodLabel = json.optString("timePeriodLabel", "Captured Notifications"),
            coverageDisclosure = json.optString("coverageDisclosure", ""),
            summaryText = json.optString("summaryText"),
            eventCount = json.optInt("eventCount", 0),
            language = json.optString("language", "English"),
            createdAt = json.optString("createdAt"),
        )
    }
}

data class CommunicationDashboardCounts(
    val totalProcessedEvents: Int = 0,
    val needsResponseCount: Int = 0,
    val criticalCount: Int = 0,
    val highPriorityCount: Int = 0,
    val draftPreparedCount: Int = 0,
    val waitingApprovalCount: Int = 0,
    val respondedCount: Int = 0,
    val missedCallsCount: Int = 0,
    val unknownSendersCount: Int = 0,
    val pendingSuggestionsCount: Int = 0,
    val coverageNote: String = "Metrics reflect captured WhatsApp notifications only.",
) {
    companion object {
        fun fromJson(json: JSONObject?): CommunicationDashboardCounts {
            if (json == null) return CommunicationDashboardCounts()
            return CommunicationDashboardCounts(
                totalProcessedEvents = json.optInt("totalProcessedEvents", 0),
                needsResponseCount = json.optInt("needsResponseCount", 0),
                criticalCount = json.optInt("criticalCount", 0),
                highPriorityCount = json.optInt("highPriorityCount", 0),
                draftPreparedCount = json.optInt("draftPreparedCount", 0),
                waitingApprovalCount = json.optInt("waitingApprovalCount", 0),
                respondedCount = json.optInt("respondedCount", 0),
                missedCallsCount = json.optInt("missedCallsCount", 0),
                unknownSendersCount = json.optInt("unknownSendersCount", 0),
                pendingSuggestionsCount = json.optInt("pendingSuggestionsCount", 0),
                coverageNote = json.optString(
                    "coverageNote",
                    "Metrics reflect captured WhatsApp notifications only.",
                ),
            )
        }
    }
}

data class IntelligenceSnapshot(
    val events: List<CommunicationEventItem>,
    val drafts: List<SmartReplyDraftItem>,
    val suggestions: List<CommunicationSuggestionItem>,
    val metrics: CommunicationDashboardCounts,
)

fun buildHistoryJsonArray(turns: List<AiAssistantTurn>): JSONArray = JSONArray().apply {
    turns.takeLast(8).forEach { turn ->
        put(
            JSONObject().apply {
                put("role", if (turn.role == "assistant") "assistant" else "user")
                put("text", turn.text.take(2000))
            },
        )
    }
}

data class TaskItem(
    val id: String,
    val ownerId: String,
    val title: String,
    val description: String,
    val priority: String,
    val category: String,
    val status: String,
    val dueDate: String?,
    val dueTime: String?,
    val timezone: String,
    val recurrence: String,
    val repeatIntervalDays: Int?,
    val sourceEventId: String?,
    val sourceSuggestionId: String?,
    val contactName: String?,
    val dedupKey: String?,
    val completedAt: String?,
    val createdAt: String,
    val updatedAt: String,
) {
    companion object {
        fun fromJson(json: JSONObject): TaskItem = TaskItem(
            id = json.optString("id"),
            ownerId = json.optString("ownerId"),
            title = json.optString("title"),
            description = json.optString("description", ""),
            priority = json.optString("priority", "normal"),
            category = json.optString("category", "general"),
            status = json.optString("status", "pending"),
            dueDate = json.optString("dueDate").takeIf { it.isNotBlank() && it != "null" },
            dueTime = json.optString("dueTime").takeIf { it.isNotBlank() && it != "null" },
            timezone = json.optString("timezone", "UTC"),
            recurrence = json.optString("recurrence", "none"),
            repeatIntervalDays = if (json.has("repeatIntervalDays") && !json.isNull("repeatIntervalDays")) json.optInt("repeatIntervalDays") else null,
            sourceEventId = json.optString("sourceEventId").takeIf { it.isNotBlank() && it != "null" },
            sourceSuggestionId = json.optString("sourceSuggestionId").takeIf { it.isNotBlank() && it != "null" },
            contactName = json.optString("contactName").takeIf { it.isNotBlank() && it != "null" },
            dedupKey = json.optString("dedupKey").takeIf { it.isNotBlank() && it != "null" },
            completedAt = json.optString("completedAt").takeIf { it.isNotBlank() && it != "null" },
            createdAt = json.optString("createdAt"),
            updatedAt = json.optString("updatedAt"),
        )
    }
}

data class TaskStatsItem(
    val totalCount: Int = 0,
    val pendingCount: Int = 0,
    val inProgressCount: Int = 0,
    val completedCount: Int = 0,
    val cancelledCount: Int = 0,
    val overdueCount: Int = 0,
    val dueTodayCount: Int = 0,
    val completionRatePercent: Int = 0,
    val completedLast7Days: Int = 0,
) {
    companion object {
        fun fromJson(json: JSONObject?): TaskStatsItem {
            if (json == null) return TaskStatsItem()
            return TaskStatsItem(
                totalCount = json.optInt("totalCount", 0),
                pendingCount = json.optInt("pendingCount", 0),
                inProgressCount = json.optInt("inProgressCount", 0),
                completedCount = json.optInt("completedCount", 0),
                cancelledCount = json.optInt("cancelledCount", 0),
                overdueCount = json.optInt("overdueCount", 0),
                dueTodayCount = json.optInt("dueTodayCount", 0),
                completionRatePercent = json.optInt("completionRatePercent", 0),
                completedLast7Days = json.optInt("completedLast7Days", 0),
            )
        }
    }
}

data class ReminderItem(
    val id: String,
    val ownerId: String,
    val title: String,
    val message: String,
    val scheduledDate: String,
    val scheduledTime: String,
    val timezone: String,
    val recurrence: String,
    val repeatIntervalDays: Int?,
    val status: String,
    val deliveryStatus: String,
    val snoozeMinutes: Int?,
    val snoozedUntil: String?,
    val nextTriggerAt: String,
    val lastTriggeredAt: String?,
    val dedupKey: String,
    val sourceEventId: String?,
    val sourceTaskId: String?,
    val contactName: String?,
    val createdAt: String,
    val updatedAt: String,
) {
    companion object {
        fun fromJson(json: JSONObject): ReminderItem = ReminderItem(
            id = json.optString("id"),
            ownerId = json.optString("ownerId"),
            title = json.optString("title"),
            message = json.optString("message", ""),
            scheduledDate = json.optString("scheduledDate"),
            scheduledTime = json.optString("scheduledTime", "09:00"),
            timezone = json.optString("timezone", "UTC"),
            recurrence = json.optString("recurrence", "none"),
            repeatIntervalDays = if (json.has("repeatIntervalDays") && !json.isNull("repeatIntervalDays")) json.optInt("repeatIntervalDays") else null,
            status = json.optString("status", "upcoming"),
            deliveryStatus = json.optString("deliveryStatus", "pending"),
            snoozeMinutes = if (json.has("snoozeMinutes") && !json.isNull("snoozeMinutes")) json.optInt("snoozeMinutes") else null,
            snoozedUntil = json.optString("snoozedUntil").takeIf { it.isNotBlank() && it != "null" },
            nextTriggerAt = json.optString("nextTriggerAt"),
            lastTriggeredAt = json.optString("lastTriggeredAt").takeIf { it.isNotBlank() && it != "null" },
            dedupKey = json.optString("dedupKey"),
            sourceEventId = json.optString("sourceEventId").takeIf { it.isNotBlank() && it != "null" },
            sourceTaskId = json.optString("sourceTaskId").takeIf { it.isNotBlank() && it != "null" },
            contactName = json.optString("contactName").takeIf { it.isNotBlank() && it != "null" },
            createdAt = json.optString("createdAt"),
            updatedAt = json.optString("updatedAt"),
        )
    }
}

data class AutomationRuleItem(
    val id: String,
    val ownerId: String,
    val name: String,
    val description: String,
    val enabled: Boolean,
    val triggerType: String,
    val conditionSenderMatch: String?,
    val conditionKeywords: List<String>,
    val conditionMinPriority: String?,
    val quietHoursStart: String?,
    val quietHoursEnd: String?,
    val actionType: String,
    val actionDelayMinutes: Int,
    val actionTemplate: String,
    val requiresUserApproval: Boolean,
    val maxRetries: Int,
    val retryCount: Int,
    val dedupWindowMinutes: Int,
    val timezone: String,
    val lastRunAt: String?,
    val lastStatus: String,
    val lastError: String?,
    val runCount: Int,
) {
    companion object {
        fun fromJson(json: JSONObject): AutomationRuleItem {
            val kwArr = json.optJSONArray("conditionKeywords") ?: JSONArray()
            val keywords = buildList {
                for (i in 0 until kwArr.length()) {
                    val v = kwArr.optString(i)
                    if (v.isNotBlank()) add(v)
                }
            }
            return AutomationRuleItem(
                id = json.optString("id"),
                ownerId = json.optString("ownerId"),
                name = json.optString("name"),
                description = json.optString("description", ""),
                enabled = json.optBoolean("enabled", true),
                triggerType = json.optString("triggerType", "whatsapp_message_received"),
                conditionSenderMatch = json.optString("conditionSenderMatch").takeIf { it.isNotBlank() && it != "null" },
                conditionKeywords = keywords,
                conditionMinPriority = json.optString("conditionMinPriority").takeIf { it.isNotBlank() && it != "null" },
                quietHoursStart = json.optString("quietHoursStart").takeIf { it.isNotBlank() && it != "null" },
                quietHoursEnd = json.optString("quietHoursEnd").takeIf { it.isNotBlank() && it != "null" },
                actionType = json.optString("actionType", "create_followup_task"),
                actionDelayMinutes = json.optInt("actionDelayMinutes", 0),
                actionTemplate = json.optString("actionTemplate", ""),
                requiresUserApproval = json.optBoolean("requiresUserApproval", true),
                maxRetries = json.optInt("maxRetries", 2),
                retryCount = json.optInt("retryCount", 0),
                dedupWindowMinutes = json.optInt("dedupWindowMinutes", 15),
                timezone = json.optString("timezone", "UTC"),
                lastRunAt = json.optString("lastRunAt").takeIf { it.isNotBlank() && it != "null" },
                lastStatus = json.optString("lastStatus", "never_run"),
                lastError = json.optString("lastError").takeIf { it.isNotBlank() && it != "null" },
                runCount = json.optInt("runCount", 0),
            )
        }
    }
}

data class AutomationExecutionItem(
    val id: String,
    val ruleId: String,
    val ruleName: String,
    val triggerType: String,
    val actionType: String,
    val status: String,
    val attemptNumber: Int,
    val dedupKey: String,
    val summary: String,
    val errorMessage: String?,
    val executedAt: String,
) {
    companion object {
        fun fromJson(json: JSONObject): AutomationExecutionItem = AutomationExecutionItem(
            id = json.optString("id"),
            ruleId = json.optString("ruleId"),
            ruleName = json.optString("ruleName"),
            triggerType = json.optString("triggerType"),
            actionType = json.optString("actionType"),
            status = json.optString("status"),
            attemptNumber = json.optInt("attemptNumber", 1),
            dedupKey = json.optString("dedupKey"),
            summary = json.optString("summary", ""),
            errorMessage = json.optString("errorMessage").takeIf { it.isNotBlank() && it != "null" },
            executedAt = json.optString("executedAt"),
        )
    }
}

data class PlannerDashboardItem(
    val stats: TaskStatsItem = TaskStatsItem(),
    val todaysTasks: List<TaskItem> = emptyList(),
    val overdueTasks: List<TaskItem> = emptyList(),
    val completedTasks: List<TaskItem> = emptyList(),
    val upcomingReminders: List<ReminderItem> = emptyList(),
    val dueOrMissedReminders: List<ReminderItem> = emptyList(),
    val activeAutomations: List<AutomationRuleItem> = emptyList(),
    val recentExecutions: List<AutomationExecutionItem> = emptyList(),
    val aiInsights: List<String> = emptyList(),
    val emergencyPause: Boolean = false,
) {
    companion object {
        private fun parseTaskArray(arr: JSONArray?): List<TaskItem> {
            if (arr == null) return emptyList()
            return buildList {
                for (i in 0 until arr.length()) {
                    arr.optJSONObject(i)?.let { add(TaskItem.fromJson(it)) }
                }
            }
        }

        private fun parseReminderArray(arr: JSONArray?): List<ReminderItem> {
            if (arr == null) return emptyList()
            return buildList {
                for (i in 0 until arr.length()) {
                    arr.optJSONObject(i)?.let { add(ReminderItem.fromJson(it)) }
                }
            }
        }

        fun fromJson(json: JSONObject?): PlannerDashboardItem {
            if (json == null) return PlannerDashboardItem()
            val rulesArr = json.optJSONArray("activeAutomations") ?: JSONArray()
            val execsArr = json.optJSONArray("recentExecutions") ?: JSONArray()
            val insightsArr = json.optJSONArray("aiInsights") ?: JSONArray()
            return PlannerDashboardItem(
                stats = TaskStatsItem.fromJson(json.optJSONObject("stats")),
                todaysTasks = parseTaskArray(json.optJSONArray("todaysTasks")),
                overdueTasks = parseTaskArray(json.optJSONArray("overdueTasks")),
                completedTasks = parseTaskArray(json.optJSONArray("completedTasks")),
                upcomingReminders = parseReminderArray(json.optJSONArray("upcomingReminders")),
                dueOrMissedReminders = parseReminderArray(json.optJSONArray("dueOrMissedReminders")),
                activeAutomations = buildList {
                    for (i in 0 until rulesArr.length()) {
                        rulesArr.optJSONObject(i)?.let { add(AutomationRuleItem.fromJson(it)) }
                    }
                },
                recentExecutions = buildList {
                    for (i in 0 until execsArr.length()) {
                        execsArr.optJSONObject(i)?.let { add(AutomationExecutionItem.fromJson(it)) }
                    }
                },
                aiInsights = buildList {
                    for (i in 0 until insightsArr.length()) {
                        val s = insightsArr.optString(i)
                        if (s.isNotBlank()) add(s)
                    }
                },
                emergencyPause = json.optBoolean("emergencyPause", false),
            )
        }
    }
}

data class ResolveActionResult(
    val entityType: String,
    val message: String,
    val createdTask: TaskItem? = null,
    val createdReminder: ReminderItem? = null,
    val createdRule: AutomationRuleItem? = null,
)

data class SuggestionConvertResult(
    val suggestion: CommunicationSuggestionItem,
    val createdType: String,
    val task: TaskItem? = null,
    val reminder: ReminderItem? = null,
    val metrics: CommunicationDashboardCounts,
)

data class ReconcileRemindersResult(
    val dueNow: List<ReminderItem>,
    val missedCatchup: List<ReminderItem>,
    val reminders: List<ReminderItem>,
)

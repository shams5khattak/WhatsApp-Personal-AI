package com.whatsapppersonalai.companion.core.network

import android.os.Build
import android.util.Base64
import com.whatsapppersonalai.companion.BuildConfig
import com.whatsapppersonalai.companion.core.security.CompanionVault
import com.whatsapppersonalai.companion.core.security.LanguagePolicy
import kotlinx.coroutines.Dispatchers
import kotlinx.coroutines.withContext
import okhttp3.MediaType.Companion.toMediaType
import okhttp3.OkHttpClient
import okhttp3.Request
import okhttp3.RequestBody.Companion.toRequestBody
import org.json.JSONArray
import org.json.JSONObject
import java.io.BufferedReader
import java.io.InputStreamReader
import java.time.ZoneId
import java.util.concurrent.TimeUnit

class DeviceRevokedException(message: String) : Exception(message)
class EmergencyPauseException(message: String) : Exception(message)
class BackendApiException(val statusCode: Int, val code: String?, message: String) : Exception(message)

class BackendApiClient(
    private val vault: CompanionVault,
    tokenProvider: suspend () -> String?,
) {
    private val jsonMediaType = "application/json; charset=utf-8".toMediaType()

    private val httpClient: OkHttpClient = OkHttpClient.Builder()
        .addInterceptor(AuthInterceptor(tokenProvider) { vault.getOrCreateDeviceId() })
        .connectTimeout(15, TimeUnit.SECONDS)
        .readTimeout(45, TimeUnit.SECONDS)
        .writeTimeout(20, TimeUnit.SECONDS)
        .build()

    private fun baseUrl(): String = vault.getBackendUrl()

    private fun parseErrorAndThrow(statusCode: Int, rawBody: String): Nothing {
        val parsed = runCatching { JSONObject(rawBody) }.getOrNull()
        val code = parsed?.optString("code")?.takeIf { it.isNotBlank() }
        val message = parsed?.optString("error")?.takeIf { it.isNotBlank() }
            ?: "Server returned HTTP $statusCode"
        if (statusCode == 403 && code == "DEVICE_REVOKED") {
            vault.setDeviceRevoked(true)
            vault.setPaired(false)
            throw DeviceRevokedException(message)
        }
        if (statusCode == 423 || code == "EMERGENCY_PAUSE_ACTIVE") {
            vault.setEmergencyPauseCached(true)
            throw EmergencyPauseException(message)
        }
        throw BackendApiException(statusCode, code, message)
    }

data class ProviderTestResponse(
    val result: ProviderTestResultItem,
    val providers: List<AiProviderCatalogItem>,
    val diagnosticLogs: List<AiRoutingDiagnosticItem>,
)

    suspend fun getSystemStatus(): CompanionSystemStatus = withContext(Dispatchers.IO) {
        val request = Request.Builder()
            .url("${baseUrl()}/api/system/status")
            .get()
            .build()
        httpClient.newCall(request).execute().use { response ->
            val body = response.body?.string().orEmpty()
            if (!response.isSuccessful) parseErrorAndThrow(response.code, body)
            val status = CompanionSystemStatus.fromJson(JSONObject(body))
            vault.setEmergencyPauseCached(status.emergencyPause)
            vault.setAiProvider(status.aiProvider)
            vault.setAiModel(status.aiModel)
            vault.setAiRoutingMode(status.aiRoutingMode)
            vault.setAllowProviderFallback(status.allowProviderFallback)
            vault.setDisabledProviders(status.disabledProviders)
            vault.setProviderPriorityOrder(status.providerPriorityOrder)
            vault.setAllowThirdPartyProviders(status.allowThirdPartyProviders)
            vault.setMonthlySpendLimitUsd(0.0)
            status
        }
    }

    suspend fun fetchPhaseStatuses(): List<PhaseStatusItem> = withContext(Dispatchers.IO) {
        val request = Request.Builder()
            .url("${baseUrl()}/api/phases/status")
            .get()
            .build()
        httpClient.newCall(request).execute().use { response ->
            val body = response.body?.string().orEmpty()
            if (!response.isSuccessful) parseErrorAndThrow(response.code, body)
            val arr = JSONObject(body).optJSONArray("phases") ?: JSONArray()
            buildList {
                for (i in 0 until arr.length()) {
                    val obj = arr.optJSONObject(i) ?: continue
                    add(PhaseStatusItem.fromJson(obj))
                }
            }
        }
    }

    suspend fun saveAiProviderPreferences(
        aiProvider: String,
        aiModel: String,
        routingMode: String,
        allowProviderFallback: Boolean,
        disabledProviders: List<String>,
        providerPriorityOrder: List<String>,
        allowThirdPartyProviders: Boolean,
    ): CompanionSystemStatus = withContext(Dispatchers.IO) {
        val disabledArr = JSONArray().apply {
            disabledProviders.forEach { put(it) }
        }
        val priorityArr = JSONArray().apply {
            providerPriorityOrder.forEach { put(it) }
        }
        val payload = JSONObject().apply {
            put("aiProvider", aiProvider)
            put("aiModel", aiModel)
            put("routingMode", if (routingMode == "automatic_free") "automatic_free" else "manual")
            put("allowProviderFallback", allowProviderFallback)
            put("disabledProviders", disabledArr)
            put("providerPriorityOrder", priorityArr)
            put("allowThirdPartyProviders", allowThirdPartyProviders)
            put("freeOnlyMode", true)
            put("monthlySpendLimitUsd", 0.0)
        }
        val request = Request.Builder()
            .url("${baseUrl()}/api/preferences/ai-provider")
            .post(payload.toString().toRequestBody(jsonMediaType))
            .build()
        httpClient.newCall(request).execute().use { response ->
            val body = response.body?.string().orEmpty()
            if (!response.isSuccessful) parseErrorAndThrow(response.code, body)
            val status = CompanionSystemStatus.fromJson(JSONObject(body))
            vault.setAiProvider(status.aiProvider)
            vault.setAiModel(status.aiModel)
            vault.setAiRoutingMode(status.aiRoutingMode)
            vault.setAllowProviderFallback(status.allowProviderFallback)
            vault.setDisabledProviders(status.disabledProviders)
            vault.setProviderPriorityOrder(status.providerPriorityOrder)
            vault.setAllowThirdPartyProviders(status.allowThirdPartyProviders)
            vault.setMonthlySpendLimitUsd(0.0)
            status
        }
    }

    suspend fun testAiProviderConnection(
        providerId: String,
    ): ProviderTestResponse = withContext(Dispatchers.IO) {
        val cleanId = providerId.trim().lowercase()
        val request = Request.Builder()
            .url("${baseUrl()}/api/ai/providers/$cleanId/test")
            .post("{}".toRequestBody(jsonMediaType))
            .build()
        httpClient.newCall(request).execute().use { response ->
            val body = response.body?.string().orEmpty()
            if (!response.isSuccessful) parseErrorAndThrow(response.code, body)
            val json = JSONObject(body)
            val result = ProviderTestResultItem.fromJson(json.optJSONObject("result") ?: JSONObject())
            val providersArr = json.optJSONArray("providers") ?: JSONArray()
            val providers = buildList {
                for (i in 0 until providersArr.length()) {
                    providersArr.optJSONObject(i)?.let { add(AiProviderCatalogItem.fromJson(it)) }
                }
            }
            val diagArr = json.optJSONArray("diagnosticLogs") ?: JSONArray()
            val diagnosticLogs = buildList {
                for (i in 0 until diagArr.length()) {
                    diagArr.optJSONObject(i)?.let { add(AiRoutingDiagnosticItem.fromJson(it)) }
                }
            }
            ProviderTestResponse(
                result = result,
                providers = providers,
                diagnosticLogs = diagnosticLogs,
            )
        }
    }

    suspend fun fetchIntelligenceSnapshot(limit: Int = 80): IntelligenceSnapshot =
        withContext(Dispatchers.IO) {
            val request = Request.Builder()
                .url("${baseUrl()}/api/intelligence/events?limit=$limit")
                .get()
                .build()
            httpClient.newCall(request).execute().use { response ->
                val body = response.body?.string().orEmpty()
                if (!response.isSuccessful) parseErrorAndThrow(response.code, body)
                val json = JSONObject(body)
                val evArr = json.optJSONArray("events") ?: JSONArray()
                val drArr = json.optJSONArray("drafts") ?: JSONArray()
                val suArr = json.optJSONArray("suggestions") ?: JSONArray()
                IntelligenceSnapshot(
                    events = buildList {
                        for (i in 0 until evArr.length()) {
                            evArr.optJSONObject(i)?.let { add(CommunicationEventItem.fromJson(it)) }
                        }
                    },
                    drafts = buildList {
                        for (i in 0 until drArr.length()) {
                            drArr.optJSONObject(i)?.let { add(SmartReplyDraftItem.fromJson(it)) }
                        }
                    },
                    suggestions = buildList {
                        for (i in 0 until suArr.length()) {
                            suArr.optJSONObject(i)?.let { add(CommunicationSuggestionItem.fromJson(it)) }
                        }
                    },
                    metrics = CommunicationDashboardCounts.fromJson(json.optJSONObject("metrics")),
                )
            }
        }

    suspend fun processCommunicationEvents(
        notifications: List<SyncedWhatsAppNotification>,
        useAi: Boolean = true,
    ): IntelligenceSnapshot = withContext(Dispatchers.IO) {
        val evArr = JSONArray()
        notifications.forEach { n ->
            evArr.put(
                JSONObject().apply {
                    put("id", n.id)
                    put("dedupKey", n.dedupKey)
                    put("packageName", n.packageName)
                    put("eventType", n.eventType)
                    put("senderName", n.senderName)
                    if (!n.senderPhone.isNullOrBlank()) put("senderPhone", n.senderPhone)
                    if (!n.conversationTitle.isNullOrBlank()) put("conversationTitle", n.conversationTitle)
                    put("isGroup", n.isGroup)
                    put("messageText", n.messageText)
                    put("remoteInputAvailable", n.remoteInputAvailable)
                    put("receivedAt", n.receivedAt)
                },
            )
        }
        val payload = JSONObject().apply {
            put("events", evArr)
            put("useAi", useAi)
        }
        val request = Request.Builder()
            .url("${baseUrl()}/api/intelligence/events/process")
            .post(payload.toString().toRequestBody(jsonMediaType))
            .build()
        httpClient.newCall(request).execute().use { response ->
            val body = response.body?.string().orEmpty()
            if (!response.isSuccessful) parseErrorAndThrow(response.code, body)
            fetchIntelligenceSnapshot()
        }
    }

    suspend fun updateCommunicationEventStatus(
        eventId: String,
        responseStatus: String,
    ): CommunicationEventItem = withContext(Dispatchers.IO) {
        val payload = JSONObject().apply { put("responseStatus", responseStatus) }
        val request = Request.Builder()
            .url("${baseUrl()}/api/intelligence/events/$eventId/status")
            .patch(payload.toString().toRequestBody(jsonMediaType))
            .build()
        httpClient.newCall(request).execute().use { response ->
            val body = response.body?.string().orEmpty()
            if (!response.isSuccessful) parseErrorAndThrow(response.code, body)
            CommunicationEventItem.fromJson(JSONObject(body).getJSONObject("event"))
        }
    }

    suspend fun generateSmartReplyDraft(
        eventId: String,
        tone: String = "polite",
        language: String = "auto",
        customInstruction: String? = null,
    ): SmartReplyDraftItem = withContext(Dispatchers.IO) {
        val payload = JSONObject().apply {
            put("eventId", eventId)
            put("tone", tone)
            put("language", language)
            if (!customInstruction.isNullOrBlank()) put("customInstruction", customInstruction)
        }
        val request = Request.Builder()
            .url("${baseUrl()}/api/intelligence/drafts")
            .post(payload.toString().toRequestBody(jsonMediaType))
            .build()
        httpClient.newCall(request).execute().use { response ->
            val body = response.body?.string().orEmpty()
            if (!response.isSuccessful) parseErrorAndThrow(response.code, body)
            SmartReplyDraftItem.fromJson(JSONObject(body).getJSONObject("draft"))
        }
    }

    suspend fun executeSmartReplyDraftAction(
        draftId: String,
        action: String,
        editedText: String? = null,
    ): SmartReplyDraftItem = withContext(Dispatchers.IO) {
        val payload = JSONObject().apply {
            put("action", action)
            if (!editedText.isNullOrBlank()) put("editedText", editedText)
        }
        val request = Request.Builder()
            .url("${baseUrl()}/api/intelligence/drafts/$draftId/action")
            .post(payload.toString().toRequestBody(jsonMediaType))
            .build()
        httpClient.newCall(request).execute().use { response ->
            val body = response.body?.string().orEmpty()
            if (!response.isSuccessful) parseErrorAndThrow(response.code, body)
            SmartReplyDraftItem.fromJson(JSONObject(body).getJSONObject("draft"))
        }
    }

    suspend fun decideCommunicationSuggestion(
        suggestionId: String,
        decision: String,
    ): CommunicationSuggestionItem = withContext(Dispatchers.IO) {
        val payload = JSONObject().apply { put("decision", decision) }
        val request = Request.Builder()
            .url("${baseUrl()}/api/intelligence/suggestions/$suggestionId/decision")
            .post(payload.toString().toRequestBody(jsonMediaType))
            .build()
        httpClient.newCall(request).execute().use { response ->
            val body = response.body?.string().orEmpty()
            if (!response.isSuccessful) parseErrorAndThrow(response.code, body)
            CommunicationSuggestionItem.fromJson(JSONObject(body).getJSONObject("suggestion"))
        }
    }

    suspend fun generateCommunicationSummary(
        scope: String,
        language: String = "auto",
    ): CommunicationSummaryItem = withContext(Dispatchers.IO) {
        val payload = JSONObject().apply {
            put("scope", scope)
            put("language", language)
        }
        val request = Request.Builder()
            .url("${baseUrl()}/api/intelligence/summaries")
            .post(payload.toString().toRequestBody(jsonMediaType))
            .build()
        httpClient.newCall(request).execute().use { response ->
            val body = response.body?.string().orEmpty()
            if (!response.isSuccessful) parseErrorAndThrow(response.code, body)
            CommunicationSummaryItem.fromJson(JSONObject(body).getJSONObject("summary"))
        }
    }

    suspend fun registerOrSyncDevice(
        pairingCode: String?,
        userNickname: String,
        notificationPermissionGranted: Boolean,
        listenerActive: Boolean,
    ): CompanionSystemStatus = withContext(Dispatchers.IO) {
        val payload = JSONObject().apply {
            put("deviceId", vault.getOrCreateDeviceId())
            put("deviceName", "${Build.MANUFACTURER} ${Build.MODEL}".trim().take(80))
            put("userNickname", userNickname.trim().take(60))
            put("platform", "android")
            put("appVersion", BuildConfig.VERSION_NAME)
            put("androidVersion", Build.VERSION.RELEASE ?: "14")
            put("notificationPermissionGranted", notificationPermissionGranted)
            put("listenerActive", listenerActive)
            if (!pairingCode.isNullOrBlank()) {
                put("pairingCode", pairingCode.trim())
            }
        }
        val request = Request.Builder()
            .url("${baseUrl()}/api/devices/register")
            .post(payload.toString().toRequestBody(jsonMediaType))
            .build()
        httpClient.newCall(request).execute().use { response ->
            val body = response.body?.string().orEmpty()
            if (!response.isSuccessful) parseErrorAndThrow(response.code, body)
            vault.setDeviceRevoked(false)
            vault.setPaired(true)
            val json = JSONObject(body)
            CompanionSystemStatus.fromJson(json.optJSONObject("status") ?: json)
        }
    }

    suspend fun setEmergencyPause(paused: Boolean): CompanionSystemStatus = withContext(Dispatchers.IO) {
        val payload = JSONObject().apply { put("paused", paused) }
        val request = Request.Builder()
            .url("${baseUrl()}/api/security/emergency-pause")
            .post(payload.toString().toRequestBody(jsonMediaType))
            .build()
        httpClient.newCall(request).execute().use { response ->
            val body = response.body?.string().orEmpty()
            if (!response.isSuccessful) parseErrorAndThrow(response.code, body)
            val status = CompanionSystemStatus.fromJson(JSONObject(body))
            vault.setEmergencyPauseCached(status.emergencyPause)
            status
        }
    }

    suspend fun saveVoicePreferences(
        preferredLanguage: String,
        responseLanguage: String,
        voiceResponsesEnabled: Boolean,
        speechRate: Float,
        speechPitch: Float,
        selectedVoiceUri: String?,
        interruptOnSpeech: Boolean,
        voiceEngine: String,
        urduVoiceId: String?,
        englishAccent: String,
        voiceGender: String,
    ): CompanionSystemStatus = withContext(Dispatchers.IO) {
        val payload = JSONObject().apply {
            put("preferredLanguage", preferredLanguage)
            put("responseLanguage", responseLanguage)
            put("voiceResponsesEnabled", voiceResponsesEnabled)
            put("speechRate", speechRate.toDouble())
            put("speechPitch", speechPitch.toDouble())
            put("selectedVoiceURI", selectedVoiceUri ?: JSONObject.NULL)
            put("interruptOnSpeech", interruptOnSpeech)
            put("voiceEngine", voiceEngine)
            put("urduVoiceId", urduVoiceId ?: JSONObject.NULL)
            put("englishAccent", englishAccent)
            put("voiceGender", voiceGender)
        }
        val request = Request.Builder()
            .url("${baseUrl()}/api/preferences/voice")
            .post(payload.toString().toRequestBody(jsonMediaType))
            .build()
        httpClient.newCall(request).execute().use { response ->
            val body = response.body?.string().orEmpty()
            if (!response.isSuccessful) parseErrorAndThrow(response.code, body)
            CompanionSystemStatus.fromJson(JSONObject(body))
        }
    }

    suspend fun saveMobileThemePreference(
        selectedThemeId: String,
        customColors: Map<String, String>,
    ): CompanionSystemStatus = withContext(Dispatchers.IO) {
        val customObj = JSONObject()
        customColors.forEach { (k, v) -> customObj.put(k, v) }
        val mobileObj = JSONObject().apply {
            put("selectedThemeId", selectedThemeId)
            put("customColors", customObj)
        }
        val payload = JSONObject().apply {
            put("scope", "mobile")
            put("mobile", mobileObj)
        }
        val request = Request.Builder()
            .url("${baseUrl()}/api/preferences/theme")
            .header("x-device-id", vault.getOrCreateDeviceId())
            .put(payload.toString().toRequestBody(jsonMediaType))
            .build()
        httpClient.newCall(request).execute().use { response ->
            val body = response.body?.string().orEmpty()
            if (!response.isSuccessful) parseErrorAndThrow(response.code, body)
            CompanionSystemStatus.fromJson(JSONObject(body))
        }
    }

    suspend fun saveMobileThemePreference(
        selectedThemeId: String,
        customColors: Map<String, String>,
    ): CompanionSystemStatus = withContext(Dispatchers.IO) {
        val customObj = JSONObject()
        customColors.forEach { (k, v) -> customObj.put(k, v) }
        val mobileObj = JSONObject().apply {
            put("selectedThemeId", selectedThemeId)
            put("customColors", customObj)
        }
        val payload = JSONObject().apply {
            put("scope", "mobile")
            put("mobile", mobileObj)
        }
        val request = Request.Builder()
            .url("${baseUrl()}/api/preferences/theme")
            .header("x-device-id", vault.getOrCreateDeviceId())
            .put(payload.toString().toRequestBody(jsonMediaType))
            .build()
        httpClient.newCall(request).execute().use { response ->
            val body = response.body?.string().orEmpty()
            if (!response.isSuccessful) parseErrorAndThrow(response.code, body)
            CompanionSystemStatus.fromJson(JSONObject(body))
        }
    }

    suspend fun fetchVoiceCapabilities(): CloudVoiceCapabilities = withContext(Dispatchers.IO) {
        val request = Request.Builder()
            .url("${baseUrl()}/api/voice/capabilities")
            .get()
            .build()
        httpClient.newCall(request).execute().use { response ->
            val body = response.body?.string().orEmpty()
            if (!response.isSuccessful) parseErrorAndThrow(response.code, body)
            CloudVoiceCapabilities.fromJson(JSONObject(body))
        }
    }

    suspend fun synthesizeCloudTts(
        text: String,
        responseLanguage: String,
        urduVoiceId: String?,
        englishAccent: String,
        voiceGender: String,
        speechRate: Float,
    ): TtsSynthesisResult = withContext(Dispatchers.IO) {
        val payload = JSONObject().apply {
            put("text", text)
            put("responseLanguage", responseLanguage)
            if (!urduVoiceId.isNullOrBlank()) put("urduVoiceId", urduVoiceId)
            put("englishAccent", englishAccent)
            put("voiceGender", voiceGender)
            put("speechRate", speechRate.toDouble())
        }
        val request = Request.Builder()
            .url("${baseUrl()}/api/voice/tts")
            .post(payload.toString().toRequestBody(jsonMediaType))
            .build()
        httpClient.newCall(request).execute().use { response ->
            val body = response.body?.string().orEmpty()
            if (!response.isSuccessful) parseErrorAndThrow(response.code, body)
            val json = JSONObject(body)
            val b64 = json.optString("audioBase64")
            val wavBytes = if (b64.isNotBlank()) Base64.decode(b64, Base64.DEFAULT) else ByteArray(0)
            TtsSynthesisResult(
                wavBytes = wavBytes,
                model = json.optString("model", "gemini-3.8-flash-lite-tts"),
                voiceName = json.optString("voiceName", urduVoiceId ?: "Kore"),
                detectedLanguage = json.optString("detectedLanguage", "Roman Urdu"),
                normalizedSpeechText = json.optString("normalizedSpeechText", text),
                latencyMs = json.optLong("latencyMs", 0L),
            )
        }
    }

    suspend fun ingestNotifications(
        notifications: List<OutboundWhatsAppNotification>,
    ): List<SyncedWhatsAppNotification> = withContext(Dispatchers.IO) {
        val arr = JSONArray()
        notifications.forEach { arr.put(it.toJson()) }
        val payload = JSONObject().apply {
            put("deviceId", vault.getOrCreateDeviceId())
            put("notifications", arr)
        }
        val request = Request.Builder()
            .url("${baseUrl()}/api/notifications/ingest")
            .post(payload.toString().toRequestBody(jsonMediaType))
            .build()
        httpClient.newCall(request).execute().use { response ->
            val body = response.body?.string().orEmpty()
            if (!response.isSuccessful) parseErrorAndThrow(response.code, body)
            val accepted = JSONObject(body).optJSONArray("accepted") ?: JSONArray()
            buildList {
                for (i in 0 until accepted.length()) {
                    add(SyncedWhatsAppNotification.fromJson(accepted.getJSONObject(i)))
                }
            }
        }
    }

    suspend fun fetchNotifications(limit: Int = 50): List<SyncedWhatsAppNotification> =
        withContext(Dispatchers.IO) {
            val request = Request.Builder()
                .url("${baseUrl()}/api/notifications?limit=$limit")
                .get()
                .build()
            httpClient.newCall(request).execute().use { response ->
                val body = response.body?.string().orEmpty()
                if (!response.isSuccessful) parseErrorAndThrow(response.code, body)
                val arr = JSONObject(body).optJSONArray("notifications") ?: JSONArray()
                buildList {
                    for (i in 0 until arr.length()) {
                        add(SyncedWhatsAppNotification.fromJson(arr.getJSONObject(i)))
                    }
                }
            }
        }

    suspend fun reportNotificationActionResult(
        notificationId: String,
        actionStatus: String,
        remoteInputAvailable: Boolean,
    ) = withContext(Dispatchers.IO) {
        val payload = JSONObject().apply {
            put("actionStatus", actionStatus)
            put("remoteInputAvailable", remoteInputAvailable)
        }
        val request = Request.Builder()
            .url("${baseUrl()}/api/notifications/$notificationId/action-result")
            .post(payload.toString().toRequestBody(jsonMediaType))
            .build()
        httpClient.newCall(request).execute().use { response ->
            val body = response.body?.string().orEmpty()
            if (!response.isSuccessful && response.code != 404) {
                parseErrorAndThrow(response.code, body)
            }
        }
    }

    suspend fun normalizeSpeechTranscript(
        transcript: String,
        preferredLanguage: String,
    ): SpeechNormalizationResult = withContext(Dispatchers.IO) {
        val payload = JSONObject().apply {
            put("transcript", transcript)
            put("preferredLanguage", preferredLanguage)
        }
        val request = Request.Builder()
            .url("${baseUrl()}/api/voice/normalize-speech")
            .post(payload.toString().toRequestBody(jsonMediaType))
            .build()
        httpClient.newCall(request).execute().use { response ->
            val body = response.body?.string().orEmpty()
            if (!response.isSuccessful) parseErrorAndThrow(response.code, body)
            SpeechNormalizationResult.fromJson(JSONObject(body))
        }
    }

    suspend fun streamAiChat(
        message: String,
        history: List<AiAssistantTurn>,
        onDelta: (String) -> Unit,
    ): AiChatResult = withContext(Dispatchers.IO) {
        val tzId = runCatching { ZoneId.systemDefault().id }.getOrDefault("UTC")
        val payload = JSONObject().apply {
            put("message", message)
            put("history", buildHistoryJsonArray(history))
            put("memoryScope", JSONObject().apply {
                put("timezone", tzId)
            })
        }
        val request = Request.Builder()
            .url("${baseUrl()}/api/ai/chat/stream")
            .post(payload.toString().toRequestBody(jsonMediaType))
            .build()
        httpClient.newCall(request).execute().use { response ->
            if (!response.isSuccessful) {
                parseErrorAndThrow(response.code, response.body?.string().orEmpty())
            }
            val stream = response.body?.byteStream()
                ?: throw BackendApiException(500, "EMPTY_STREAM", "Streaming body missing.")
            var finalResult: AiChatResult? = null
            BufferedReader(InputStreamReader(stream)).use { reader ->
                while (true) {
                    val line = reader.readLine()?.trim() ?: break
                    if (line.isEmpty()) continue
                    val event = JSONObject(line)
                    when (event.optString("type")) {
                        "delta" -> {
                            val chunk = event.optString("text")
                            if (chunk.isNotEmpty() && !LanguagePolicy.containsDevanagari(chunk)) {
                                onDelta(chunk)
                            }
                        }
                        "done" -> {
                            val respObj = event.getJSONObject("response")
                            val raw = AiChatResult.fromJson(respObj)
                            finalResult = raw.copy(
                                reply = LanguagePolicy.sanitizeOutboundAiDisplayText(raw.reply),
                            )
                        }
                        "error" -> {
                            val status = event.optInt("statusCode", 500)
                            val code = event.optString("code")
                            val errMsg = event.optString("error", "AI streaming error.")
                            if (status == 423 || code == "EMERGENCY_PAUSE_ACTIVE") {
                                vault.setEmergencyPauseCached(true)
                                throw EmergencyPauseException(errMsg)
                            }
                            throw BackendApiException(status, code, errMsg)
                        }
                    }
                }
            }
            finalResult ?: throw BackendApiException(500, "INCOMPLETE_STREAM", "Stream ended unexpectedly.")
        }
    }

    suspend fun resolvePendingAction(actionId: String, decision: String): ResolveActionResult =
        withContext(Dispatchers.IO) {
            val payload = JSONObject().apply {
                put("actionId", actionId)
                put("decision", decision)
            }
            val request = Request.Builder()
                .url("${baseUrl()}/api/ai/approve-action")
                .post(payload.toString().toRequestBody(jsonMediaType))
                .build()
            httpClient.newCall(request).execute().use { response ->
                val body = response.body?.string().orEmpty()
                if (!response.isSuccessful) parseErrorAndThrow(response.code, body)
                val json = runCatching { JSONObject(body) }.getOrDefault(JSONObject())
                val entityType = json.optString("entityType", "whatsapp_draft")
                val createdObj = json.optJSONObject("createdEntity")
                ResolveActionResult(
                    entityType = entityType,
                    message = json.optString("message", "Action updated."),
                    createdTask = if (entityType == "task" && createdObj != null) TaskItem.fromJson(createdObj) else null,
                    createdReminder = if (entityType == "reminder" && createdObj != null) ReminderItem.fromJson(createdObj) else null,
                    createdRule = if (entityType == "automation_rule" && createdObj != null) AutomationRuleItem.fromJson(createdObj) else null,
                )
            }
        }

    suspend fun fetchPlannerDashboard(): PlannerDashboardItem = withContext(Dispatchers.IO) {
        val request = Request.Builder()
            .url("${baseUrl()}/api/planner/dashboard")
            .get()
            .build()
        httpClient.newCall(request).execute().use { response ->
            val body = response.body?.string().orEmpty()
            if (!response.isSuccessful) parseErrorAndThrow(response.code, body)
            val json = JSONObject(body)
            PlannerDashboardItem.fromJson(json.optJSONObject("dashboard"))
        }
    }

    suspend fun fetchTasks(): Pair<List<TaskItem>, TaskStatsItem> = withContext(Dispatchers.IO) {
        val request = Request.Builder()
            .url("${baseUrl()}/api/tasks")
            .get()
            .build()
        httpClient.newCall(request).execute().use { response ->
            val body = response.body?.string().orEmpty()
            if (!response.isSuccessful) parseErrorAndThrow(response.code, body)
            val json = JSONObject(body)
            val arr = json.optJSONArray("tasks") ?: JSONArray()
            val list = buildList {
                for (i in 0 until arr.length()) {
                    arr.optJSONObject(i)?.let { add(TaskItem.fromJson(it)) }
                }
            }
            list to TaskStatsItem.fromJson(json.optJSONObject("stats"))
        }
    }

    suspend fun createTask(
        title: String,
        description: String = "",
        priority: String = "normal",
        category: String = "general",
        dueDate: String? = null,
        dueTime: String? = null,
        recurrence: String = "none",
        scheduleText: String? = null,
    ): TaskItem = withContext(Dispatchers.IO) {
        val tzId = runCatching { ZoneId.systemDefault().id }.getOrDefault("UTC")
        val payload = JSONObject().apply {
            put("title", title.trim())
            put("description", description.trim())
            put("priority", priority)
            put("category", category)
            if (!dueDate.isNullOrBlank()) put("dueDate", dueDate.trim())
            if (!dueTime.isNullOrBlank()) put("dueTime", dueTime.trim())
            put("timezone", tzId)
            put("recurrence", recurrence)
            if (!scheduleText.isNullOrBlank()) put("scheduleText", scheduleText.trim())
        }
        val request = Request.Builder()
            .url("${baseUrl()}/api/tasks")
            .post(payload.toString().toRequestBody(jsonMediaType))
            .build()
        httpClient.newCall(request).execute().use { response ->
            val body = response.body?.string().orEmpty()
            if (!response.isSuccessful) parseErrorAndThrow(response.code, body)
            TaskItem.fromJson(JSONObject(body).getJSONObject("task"))
        }
    }

    suspend fun completeTask(taskId: String): Pair<TaskItem, TaskStatsItem> = withContext(Dispatchers.IO) {
        val request = Request.Builder()
            .url("${baseUrl()}/api/tasks/$taskId/complete")
            .post("{}".toRequestBody(jsonMediaType))
            .build()
        httpClient.newCall(request).execute().use { response ->
            val body = response.body?.string().orEmpty()
            if (!response.isSuccessful) parseErrorAndThrow(response.code, body)
            val json = JSONObject(body)
            TaskItem.fromJson(json.getJSONObject("completedTask")) to TaskStatsItem.fromJson(json.optJSONObject("stats"))
        }
    }

    suspend fun deleteTask(taskId: String) = withContext(Dispatchers.IO) {
        val request = Request.Builder()
            .url("${baseUrl()}/api/tasks/$taskId")
            .delete()
            .build()
        httpClient.newCall(request).execute().use { response ->
            val body = response.body?.string().orEmpty()
            if (!response.isSuccessful) parseErrorAndThrow(response.code, body)
        }
    }

    suspend fun fetchReminders(): List<ReminderItem> = withContext(Dispatchers.IO) {
        val request = Request.Builder()
            .url("${baseUrl()}/api/reminders")
            .get()
            .build()
        httpClient.newCall(request).execute().use { response ->
            val body = response.body?.string().orEmpty()
            if (!response.isSuccessful) parseErrorAndThrow(response.code, body)
            val arr = JSONObject(body).optJSONArray("reminders") ?: JSONArray()
            buildList {
                for (i in 0 until arr.length()) {
                    arr.optJSONObject(i)?.let { add(ReminderItem.fromJson(it)) }
                }
            }
        }
    }

    suspend fun createReminder(
        title: String,
        message: String = "",
        scheduledDate: String? = null,
        scheduledTime: String? = null,
        recurrence: String = "none",
        scheduleText: String? = null,
    ): ReminderItem = withContext(Dispatchers.IO) {
        val tzId = runCatching { ZoneId.systemDefault().id }.getOrDefault("UTC")
        val payload = JSONObject().apply {
            put("title", title.trim())
            put("message", message.trim())
            if (!scheduledDate.isNullOrBlank()) put("scheduledDate", scheduledDate.trim())
            if (!scheduledTime.isNullOrBlank()) put("scheduledTime", scheduledTime.trim())
            put("timezone", tzId)
            put("recurrence", recurrence)
            if (!scheduleText.isNullOrBlank()) put("scheduleText", scheduleText.trim())
        }
        val request = Request.Builder()
            .url("${baseUrl()}/api/reminders")
            .post(payload.toString().toRequestBody(jsonMediaType))
            .build()
        httpClient.newCall(request).execute().use { response ->
            val body = response.body?.string().orEmpty()
            if (!response.isSuccessful) parseErrorAndThrow(response.code, body)
            ReminderItem.fromJson(JSONObject(body).getJSONObject("reminder"))
        }
    }

    suspend fun reconcileReminders(permissionGranted: Boolean): ReconcileRemindersResult =
        withContext(Dispatchers.IO) {
            val payload = JSONObject().apply { put("permissionGranted", permissionGranted) }
            val request = Request.Builder()
                .url("${baseUrl()}/api/reminders/reconcile")
                .post(payload.toString().toRequestBody(jsonMediaType))
                .build()
            httpClient.newCall(request).execute().use { response ->
                val body = response.body?.string().orEmpty()
                if (!response.isSuccessful) parseErrorAndThrow(response.code, body)
                val json = JSONObject(body)
                fun parseList(key: String): List<ReminderItem> {
                    val arr = json.optJSONArray(key) ?: JSONArray()
                    return buildList {
                        for (i in 0 until arr.length()) {
                            arr.optJSONObject(i)?.let { add(ReminderItem.fromJson(it)) }
                        }
                    }
                }
                ReconcileRemindersResult(
                    dueNow = parseList("triggeredNow"),
                    missedCatchup = parseList("missedCatchups"),
                    reminders = parseList("reminders"),
                )
            }
        }

    suspend fun snoozeReminder(reminderId: String, minutes: Int): ReminderItem = withContext(Dispatchers.IO) {
        val payload = JSONObject().apply { put("minutes", minutes) }
        val request = Request.Builder()
            .url("${baseUrl()}/api/reminders/$reminderId/snooze")
            .post(payload.toString().toRequestBody(jsonMediaType))
            .build()
        httpClient.newCall(request).execute().use { response ->
            val body = response.body?.string().orEmpty()
            if (!response.isSuccessful) parseErrorAndThrow(response.code, body)
            ReminderItem.fromJson(JSONObject(body).getJSONObject("reminder"))
        }
    }

    suspend fun rescheduleReminder(
        reminderId: String,
        scheduledDate: String,
        scheduledTime: String,
    ): ReminderItem = withContext(Dispatchers.IO) {
        val tzId = runCatching { ZoneId.systemDefault().id }.getOrDefault("UTC")
        val payload = JSONObject().apply {
            put("scheduledDate", scheduledDate.trim())
            put("scheduledTime", scheduledTime.trim())
            put("timezone", tzId)
        }
        val request = Request.Builder()
            .url("${baseUrl()}/api/reminders/$reminderId/reschedule")
            .post(payload.toString().toRequestBody(jsonMediaType))
            .build()
        httpClient.newCall(request).execute().use { response ->
            val body = response.body?.string().orEmpty()
            if (!response.isSuccessful) parseErrorAndThrow(response.code, body)
            ReminderItem.fromJson(JSONObject(body).getJSONObject("reminder"))
        }
    }

    suspend fun completeReminder(reminderId: String): ReminderItem = withContext(Dispatchers.IO) {
        val request = Request.Builder()
            .url("${baseUrl()}/api/reminders/$reminderId/complete")
            .post("{}".toRequestBody(jsonMediaType))
            .build()
        httpClient.newCall(request).execute().use { response ->
            val body = response.body?.string().orEmpty()
            if (!response.isSuccessful) parseErrorAndThrow(response.code, body)
            ReminderItem.fromJson(JSONObject(body).getJSONObject("completedReminder"))
        }
    }

    suspend fun cancelReminder(reminderId: String): ReminderItem = withContext(Dispatchers.IO) {
        val payload = JSONObject().apply {
            put("status", "cancelled")
            put("deliveryStatus", "cancelled")
        }
        val request = Request.Builder()
            .url("${baseUrl()}/api/reminders/$reminderId")
            .patch(payload.toString().toRequestBody(jsonMediaType))
            .build()
        httpClient.newCall(request).execute().use { response ->
            val body = response.body?.string().orEmpty()
            if (!response.isSuccessful) parseErrorAndThrow(response.code, body)
            ReminderItem.fromJson(JSONObject(body).getJSONObject("reminder"))
        }
    }

    suspend fun reportReminderDeliveryStatus(reminderId: String, deliveryStatus: String): ReminderItem =
        withContext(Dispatchers.IO) {
            val payload = JSONObject().apply { put("deliveryStatus", deliveryStatus) }
            val request = Request.Builder()
                .url("${baseUrl()}/api/reminders/$reminderId/delivery-status")
                .post(payload.toString().toRequestBody(jsonMediaType))
                .build()
            httpClient.newCall(request).execute().use { response ->
                val body = response.body?.string().orEmpty()
                if (!response.isSuccessful) parseErrorAndThrow(response.code, body)
                ReminderItem.fromJson(JSONObject(body).getJSONObject("reminder"))
            }
        }

    suspend fun deleteReminder(reminderId: String) = withContext(Dispatchers.IO) {
        val request = Request.Builder()
            .url("${baseUrl()}/api/reminders/$reminderId")
            .delete()
            .build()
        httpClient.newCall(request).execute().use { response ->
            val body = response.body?.string().orEmpty()
            if (!response.isSuccessful) parseErrorAndThrow(response.code, body)
        }
    }

    suspend fun fetchAutomations(): Pair<List<AutomationRuleItem>, List<AutomationExecutionItem>> =
        withContext(Dispatchers.IO) {
            val request = Request.Builder()
                .url("${baseUrl()}/api/automations")
                .get()
                .build()
            httpClient.newCall(request).execute().use { response ->
                val body = response.body?.string().orEmpty()
                if (!response.isSuccessful) parseErrorAndThrow(response.code, body)
                val json = JSONObject(body)
                val rArr = json.optJSONArray("rules") ?: JSONArray()
                val eArr = json.optJSONArray("executions") ?: JSONArray()
                val rules = buildList {
                    for (i in 0 until rArr.length()) {
                        rArr.optJSONObject(i)?.let { add(AutomationRuleItem.fromJson(it)) }
                    }
                }
                val execs = buildList {
                    for (i in 0 until eArr.length()) {
                        eArr.optJSONObject(i)?.let { add(AutomationExecutionItem.fromJson(it)) }
                    }
                }
                rules to execs
            }
        }

    suspend fun createAutomationRule(
        name: String,
        triggerType: String,
        actionType: String,
        keywordsCsv: String = "",
        senderMatch: String = "",
        actionTemplate: String = "",
        quietHoursStart: String? = null,
        quietHoursEnd: String? = null,
    ): AutomationRuleItem = withContext(Dispatchers.IO) {
        val tzId = runCatching { ZoneId.systemDefault().id }.getOrDefault("UTC")
        val keywordsArr = JSONArray().apply {
            keywordsCsv.split(",").map { it.trim() }.filter { it.isNotBlank() }.forEach { put(it) }
        }
        val payload = JSONObject().apply {
            put("name", name.trim())
            put("triggerType", triggerType)
            put("actionType", actionType)
            put("conditionKeywords", keywordsArr)
            if (senderMatch.isNotBlank()) put("conditionSenderMatch", senderMatch.trim())
            if (actionTemplate.isNotBlank()) put("actionTemplate", actionTemplate.trim())
            if (!quietHoursStart.isNullOrBlank() && !quietHoursEnd.isNullOrBlank()) {
                put("quietHoursStart", quietHoursStart.trim())
                put("quietHoursEnd", quietHoursEnd.trim())
            }
            put("requiresUserApproval", true)
            put("timezone", tzId)
        }
        val request = Request.Builder()
            .url("${baseUrl()}/api/automations")
            .post(payload.toString().toRequestBody(jsonMediaType))
            .build()
        httpClient.newCall(request).execute().use { response ->
            val body = response.body?.string().orEmpty()
            if (!response.isSuccessful) parseErrorAndThrow(response.code, body)
            AutomationRuleItem.fromJson(JSONObject(body).getJSONObject("rule"))
        }
    }

    suspend fun toggleAutomationRule(ruleId: String, enabled: Boolean): AutomationRuleItem =
        withContext(Dispatchers.IO) {
            val payload = JSONObject().apply { put("enabled", enabled) }
            val request = Request.Builder()
                .url("${baseUrl()}/api/automations/$ruleId/toggle")
                .post(payload.toString().toRequestBody(jsonMediaType))
                .build()
            httpClient.newCall(request).execute().use { response ->
                val body = response.body?.string().orEmpty()
                if (!response.isSuccessful) parseErrorAndThrow(response.code, body)
                AutomationRuleItem.fromJson(JSONObject(body).getJSONObject("rule"))
            }
        }

    suspend fun runAutomationRule(ruleId: String): Pair<AutomationExecutionItem, List<AutomationExecutionItem>> =
        withContext(Dispatchers.IO) {
            val request = Request.Builder()
                .url("${baseUrl()}/api/automations/$ruleId/run")
                .post("{}".toRequestBody(jsonMediaType))
                .build()
            httpClient.newCall(request).execute().use { response ->
                val body = response.body?.string().orEmpty()
                if (!response.isSuccessful) parseErrorAndThrow(response.code, body)
                val json = JSONObject(body)
                val exec = AutomationExecutionItem.fromJson(json.getJSONObject("execution"))
                val eArr = json.optJSONArray("executions") ?: JSONArray()
                val history = buildList {
                    for (i in 0 until eArr.length()) {
                        eArr.optJSONObject(i)?.let { add(AutomationExecutionItem.fromJson(it)) }
                    }
                }
                exec to history
            }
        }

    suspend fun deleteAutomationRule(ruleId: String) = withContext(Dispatchers.IO) {
        val request = Request.Builder()
            .url("${baseUrl()}/api/automations/$ruleId")
            .delete()
            .build()
        httpClient.newCall(request).execute().use { response ->
            val body = response.body?.string().orEmpty()
            if (!response.isSuccessful) parseErrorAndThrow(response.code, body)
        }
    }

    suspend fun convertCommunicationSuggestion(
        suggestionId: String,
        targetType: String,
    ): SuggestionConvertResult = withContext(Dispatchers.IO) {
        val tzId = runCatching { ZoneId.systemDefault().id }.getOrDefault("UTC")
        val payload = JSONObject().apply {
            put("targetType", targetType)
            put("timezone", tzId)
        }
        val request = Request.Builder()
            .url("${baseUrl()}/api/intelligence/suggestions/$suggestionId/convert")
            .post(payload.toString().toRequestBody(jsonMediaType))
            .build()
        httpClient.newCall(request).execute().use { response ->
            val body = response.body?.string().orEmpty()
            if (!response.isSuccessful) parseErrorAndThrow(response.code, body)
            val json = JSONObject(body)
            val createdType = json.optString("createdType", targetType)
            SuggestionConvertResult(
                suggestion = CommunicationSuggestionItem.fromJson(json.getJSONObject("suggestion")),
                createdType = createdType,
                task = json.optJSONObject("task")?.let { TaskItem.fromJson(it) },
                reminder = json.optJSONObject("reminder")?.let { ReminderItem.fromJson(it) },
                metrics = CommunicationDashboardCounts.fromJson(json.optJSONObject("metrics")),
            )
        }
    }
}

package com.whatsapppersonalai.companion.feature

import android.app.Application
import androidx.lifecycle.AndroidViewModel
import androidx.lifecycle.viewModelScope
import com.whatsapppersonalai.companion.core.network.AiAssistantTurn
import com.whatsapppersonalai.companion.core.network.AiProviderCatalogItem
import com.whatsapppersonalai.companion.core.network.AiRoutingDiagnosticItem
import com.whatsapppersonalai.companion.core.network.AutomationExecutionItem
import com.whatsapppersonalai.companion.core.network.AutomationRuleItem
import com.whatsapppersonalai.companion.core.network.BackendApiClient
import com.whatsapppersonalai.companion.core.network.CloudVoiceEntry
import com.whatsapppersonalai.companion.core.network.CommunicationDashboardCounts
import com.whatsapppersonalai.companion.core.network.CommunicationEventItem
import com.whatsapppersonalai.companion.core.network.CommunicationSuggestionItem
import com.whatsapppersonalai.companion.core.network.CommunicationSummaryItem
import com.whatsapppersonalai.companion.core.network.CompanionSystemStatus
import com.whatsapppersonalai.companion.core.network.DeviceRevokedException
import com.whatsapppersonalai.companion.core.network.EmergencyPauseException
import com.whatsapppersonalai.companion.core.network.ExcludedPaidProviderItem
import com.whatsapppersonalai.companion.core.network.PhaseStatusItem
import com.whatsapppersonalai.companion.core.network.PlannerDashboardItem
import com.whatsapppersonalai.companion.core.network.ReminderItem
import com.whatsapppersonalai.companion.core.network.SmartReplyDraftItem
import com.whatsapppersonalai.companion.core.network.SyncedWhatsAppNotification
import com.whatsapppersonalai.companion.core.network.TaskItem
import com.whatsapppersonalai.companion.core.network.TaskStatsItem
import com.whatsapppersonalai.companion.core.security.CompanionVault
import com.whatsapppersonalai.companion.core.security.EncryptedSharedPreferencesVault
import com.whatsapppersonalai.companion.core.security.LanguagePolicy
import com.whatsapppersonalai.companion.core.theme.CustomMobileThemePreset
import com.whatsapppersonalai.companion.core.theme.LuxuryThemeId
import com.whatsapppersonalai.companion.core.theme.MobileColorOverrides
import com.whatsapppersonalai.companion.core.theme.resolveMobileThemeSpec
import com.whatsapppersonalai.companion.data.auth.AuthRepository
import com.whatsapppersonalai.companion.data.auth.AuthUserSnapshot
import com.whatsapppersonalai.companion.data.cache.OfflineQueueAndCache
import com.whatsapppersonalai.companion.data.device.DevicePairingRepository
import com.whatsapppersonalai.companion.data.reminders.ReminderNotificationHelper
import com.whatsapppersonalai.companion.data.voice.RomanUrduPronunciationNormalizer
import com.whatsapppersonalai.companion.data.voice.UrduVoiceEngineManager
import com.whatsapppersonalai.companion.data.voice.VoiceCapabilityReport
import com.whatsapppersonalai.companion.data.voice.VoicePlaybackSnapshot
import com.whatsapppersonalai.companion.data.voice.VoicePlaybackState
import com.whatsapppersonalai.companion.data.whatsapp.LiveReplyActionRegistry
import com.whatsapppersonalai.companion.data.whatsapp.RemoteInputExecutor
import com.whatsapppersonalai.companion.data.whatsapp.ReplyDispatchOutcome
import kotlinx.coroutines.flow.MutableStateFlow
import kotlinx.coroutines.flow.StateFlow
import kotlinx.coroutines.flow.asStateFlow
import kotlinx.coroutines.flow.update
import kotlinx.coroutines.launch
import java.time.Instant
import java.util.UUID

enum class CompanionTab {
    DASHBOARD,
    PLANNER,
    INTELLIGENCE,
    ASSISTANT,
    PAIRING,
    SETTINGS,
}

data class CompanionUiState(
    val user: AuthUserSnapshot? = null,
    val selectedTheme: LuxuryThemeId = LuxuryThemeId.LUXURY_OBSIDIAN,
    val selectedThemeId: String = LuxuryThemeId.LUXURY_OBSIDIAN.storageKey,
    val mobileColorOverrides: MobileColorOverrides = MobileColorOverrides(),
    val customThemes: List<CustomMobileThemePreset> = emptyList(),
    val reducedMotion: Boolean = false,
    val activeTab: CompanionTab = CompanionTab.DASHBOARD,
    val isPaired: Boolean = false,
    val isRevoked: Boolean = false,
    val isOffline: Boolean = false,
    val loading: Boolean = false,
    val backendUrl: String = "",
    val deviceId: String = "",
    val deviceNickname: String = "My Android Companion",
    val notificationPermissionGranted: Boolean = false,
    val postNotificationsGranted: Boolean = false,
    val listenerOptInEnabled: Boolean = false,
    val batteryOptimizationIgnored: Boolean = false,
    val status: CompanionSystemStatus? = null,
    val aiProvider: String = "gemini",
    val aiModel: String = "gemini-4-hydrogen",
    val aiRoutingMode: String = "manual",
    val allowProviderFallback: Boolean = true,
    val disabledProviders: List<String> = emptyList(),
    val providerPriorityOrder: List<String> = CompanionVault.DEFAULT_PRIORITY_ORDER,
    val allowThirdPartyProviders: Boolean = true,
    val freeOnlyMode: Boolean = true,
    val monthlySpendLimitUsd: Double = 0.0,
    val estimatedSpendUsdMonth: Double = 0.0,
    val aiRequestsToday: Int = 0,
    val aiEstimatedInputTokens: Int = 0,
    val aiEstimatedOutputTokens: Int = 0,
    val aiNeuronsUsedToday: Int? = null,
    val aiNeuronsDailyLimit: Int? = null,
    val aiQuotaLabel: String = "Quota information unavailable",
    val testingProviderId: String? = null,
    val providerTestNotice: String? = null,
    val aiProviders: List<AiProviderCatalogItem> = emptyList(),
    val excludedPaidProviders: List<ExcludedPaidProviderItem> = emptyList(),
    val diagnosticLogs: List<AiRoutingDiagnosticItem> = emptyList(),
    val phaseStatuses: List<PhaseStatusItem> = emptyList(),
    val notifications: List<SyncedWhatsAppNotification> = emptyList(),
    val intelligenceEvents: List<CommunicationEventItem> = emptyList(),
    val smartReplyDrafts: List<SmartReplyDraftItem> = emptyList(),
    val commSuggestions: List<CommunicationSuggestionItem> = emptyList(),
    val commSummaries: List<CommunicationSummaryItem> = emptyList(),
    val commMetrics: CommunicationDashboardCounts = CommunicationDashboardCounts(),
    val intelBusy: Boolean = false,
    val plannerBusy: Boolean = false,
    val plannerDashboard: PlannerDashboardItem = PlannerDashboardItem(),
    val tasks: List<TaskItem> = emptyList(),
    val taskStats: TaskStatsItem = TaskStatsItem(),
    val reminders: List<ReminderItem> = emptyList(),
    val automationRules: List<AutomationRuleItem> = emptyList(),
    val automationExecutions: List<AutomationExecutionItem> = emptyList(),
    val chatTurns: List<AiAssistantTurn> = emptyList(),
    val streamingReply: String? = null,
    val aiBusy: Boolean = false,
    val spokenOutputEnabled: Boolean = true,
    val interruptOnSpeech: Boolean = true,
    val voiceEngine: String = "auto",
    val urduVoiceId: String? = "Kore",
    val englishAccent: String = "auto",
    val voiceGender: String = "any",
    val cloudTtsAvailable: Boolean = false,
    val cloudVoiceCatalog: List<CloudVoiceEntry> = emptyList(),
    val pakistaniUrduAccentNote: String = "",
    val voiceCapabilities: VoiceCapabilityReport = VoiceCapabilityReport.EMPTY,
    val voicePlayback: VoicePlaybackSnapshot = VoicePlaybackSnapshot(),
    val hasUrduTtsVoice: Boolean = false,
    val hasPakistaniUrduLocalVoice: Boolean = false,
    val isSpeaking: Boolean = false,
    val speechConvertedNotice: String? = null,
    val errorBanner: String? = null,
    val infoBanner: String? = null,
)

class MainViewModel(application: Application) : AndroidViewModel(application) {
    private val rawVault = EncryptedSharedPreferencesVault(application)
    val vault = CompanionVault(rawVault)
    private val cache = OfflineQueueAndCache(rawVault)
    private val authRepo = AuthRepository(vault)
    private val apiClient = BackendApiClient(vault) { authRepo.getFreshIdToken(false) }
    private val pairingRepo = DevicePairingRepository(application, vault, apiClient)
    private val replyExecutor = RemoteInputExecutor(application, vault, apiClient)
    private val voiceManager = UrduVoiceEngineManager(application)

    private val _uiState = MutableStateFlow(
        run {
            val initThemeId = vault.getMobileSelectedThemeId()
            val initOverrides = vault.getMobileColorOverrides()
            val initCustoms = vault.getMobileCustomThemes()
            val initResolved = resolveMobileThemeSpec(initThemeId, initOverrides, initCustoms)
            CompanionUiState(
                user = authRepo.currentUser(),
                selectedTheme = initResolved.baseThemeId,
                selectedThemeId = initResolved.selectedThemeId,
                mobileColorOverrides = initOverrides,
                customThemes = initCustoms,
                reducedMotion = vault.isReducedMotion(),
            isPaired = vault.isPaired(),
            isRevoked = vault.isDeviceRevoked(),
            backendUrl = vault.getBackendUrl(),
            deviceId = vault.getOrCreateDeviceId(),
            deviceNickname = vault.getDeviceNickname(),
            notificationPermissionGranted = pairingRepo.isNotificationServiceEnabled(),
            postNotificationsGranted = ReminderNotificationHelper.hasNotificationPermission(application),
            listenerOptInEnabled = vault.isListenerOptInEnabled(),
            batteryOptimizationIgnored = pairingRepo.isBatteryOptimizationIgnored(),
            aiProvider = vault.getAiProvider(),
            aiModel = vault.getAiModel(),
            aiRoutingMode = vault.getAiRoutingMode(),
            allowProviderFallback = vault.getAllowProviderFallback(),
            disabledProviders = vault.getDisabledProviders(),
            providerPriorityOrder = vault.getProviderPriorityOrder(),
            allowThirdPartyProviders = vault.getAllowThirdPartyProviders(),
            monthlySpendLimitUsd = 0.0,
            voiceEngine = vault.getVoiceEngine(),
            urduVoiceId = vault.getUrduVoiceId() ?: "Kore",
            englishAccent = vault.getEnglishAccent(),
                voiceGender = vault.getVoiceGender(),
            )
        },
    )
    val uiState: StateFlow<CompanionUiState> = _uiState.asStateFlow()

    init {
        viewModelScope.launch {
            voiceManager.capabilities.collect { cap ->
                _uiState.update {
                    it.copy(
                        voiceCapabilities = cap,
                        hasUrduTtsVoice = cap.hasAnyUrduVoice,
                        hasPakistaniUrduLocalVoice = cap.hasPakistaniUrduVoice,
                    )
                }
            }
        }
        viewModelScope.launch {
            voiceManager.playback.collect { snap ->
                _uiState.update {
                    it.copy(
                        voicePlayback = snap,
                        isSpeaking = snap.state == VoicePlaybackState.PLAYING,
                    )
                }
            }
        }

        val current = authRepo.currentUser()
        if (current != null && current.emailVerified) {
            hydrateForUser(current)
        }
    }

    fun selectTab(tab: CompanionTab) {
        _uiState.update { it.copy(activeTab = tab, errorBanner = null) }
    }

    fun refreshPermissions() {
        voiceManager.refreshCapabilities()
        ReminderNotificationHelper.ensureChannel(getApplication())
        _uiState.update {
            it.copy(
                notificationPermissionGranted = pairingRepo.isNotificationServiceEnabled(),
                postNotificationsGranted = ReminderNotificationHelper.hasNotificationPermission(getApplication()),
                batteryOptimizationIgnored = pairingRepo.isBatteryOptimizationIgnored(),
                listenerOptInEnabled = vault.isListenerOptInEnabled(),
            )
        }
    }

    fun refreshVoiceEngines() {
        voiceManager.refreshCapabilities()
        viewModelScope.launch {
            runCatching { apiClient.fetchVoiceCapabilities() }.onSuccess { caps ->
                _uiState.update {
                    it.copy(
                        cloudTtsAvailable = caps.aiConfigured,
                        cloudVoiceCatalog = caps.cloudVoices,
                        pakistaniUrduAccentNote = caps.pakistaniUrduAccentNote,
                    )
                }
            }
        }
    }

    fun signInWithEmail(email: String, password: String) {
        viewModelScope.launch {
            _uiState.update { it.copy(loading = true, errorBanner = null, infoBanner = null) }
            runCatching {
                authRepo.signInWithEmail(email, password)
            }.onSuccess { user ->
                _uiState.update { it.copy(user = user, loading = false) }
                if (user.emailVerified) hydrateForUser(user)
            }.onFailure { err ->
                _uiState.update { it.copy(loading = false, errorBanner = err.message ?: "Sign-in failed.") }
            }
        }
    }

    fun registerWithEmail(email: String, password: String) {
        viewModelScope.launch {
            _uiState.update { it.copy(loading = true, errorBanner = null, infoBanner = null) }
            runCatching {
                authRepo.registerWithEmail(email, password)
            }.onSuccess { user ->
                _uiState.update {
                    it.copy(
                        user = user,
                        loading = false,
                        infoBanner = "Verification email sent. Verify your email, then tap Refresh Verification.",
                    )
                }
            }.onFailure { err ->
                _uiState.update { it.copy(loading = false, errorBanner = err.message ?: "Registration failed.") }
            }
        }
    }

    fun signInWithGoogleToken(idToken: String) {
        viewModelScope.launch {
            _uiState.update { it.copy(loading = true, errorBanner = null) }
            runCatching {
                authRepo.signInWithGoogleIdToken(idToken)
            }.onSuccess { user ->
                _uiState.update { it.copy(user = user, loading = false) }
                if (user.emailVerified) hydrateForUser(user)
            }.onFailure { err ->
                _uiState.update { it.copy(loading = false, errorBanner = err.message ?: "Google Sign-In failed.") }
            }
        }
    }

    fun refreshEmailVerification() {
        viewModelScope.launch {
            _uiState.update { it.copy(loading = true, errorBanner = null) }
            runCatching {
                authRepo.reloadAndCheckVerified()
            }.onSuccess { user ->
                _uiState.update { it.copy(user = user, loading = false) }
                if (user?.emailVerified == true) hydrateForUser(user)
            }.onFailure { err ->
                _uiState.update { it.copy(loading = false, errorBanner = err.message ?: "Failed to refresh verification.") }
            }
        }
    }

    fun resendVerificationEmail() {
        viewModelScope.launch {
            runCatching { authRepo.resendVerificationEmail() }
                .onSuccess { _uiState.update { it.copy(infoBanner = "Verification email sent.") } }
                .onFailure { err -> _uiState.update { it.copy(errorBanner = err.message) } }
        }
    }

    fun sendPasswordReset(email: String) {
        if (email.isBlank()) {
            _uiState.update { it.copy(errorBanner = "Enter your email address first.") }
            return
        }
        viewModelScope.launch {
            runCatching { authRepo.sendPasswordReset(email) }
                .onSuccess { _uiState.update { it.copy(infoBanner = "Password reset email sent.") } }
                .onFailure { err -> _uiState.update { it.copy(errorBanner = err.message) } }
        }
    }

    private fun hydrateForUser(user: AuthUserSnapshot) {
        viewModelScope.launch {
            val cachedTurns = cache.getCachedChatTurns(user.uid)
            val cachedNotifs = cache.getCachedNotifications(user.uid)
            _uiState.update {
                it.copy(
                    user = user,
                    chatTurns = cachedTurns,
                    notifications = cachedNotifs,
                    loading = true,
                    errorBanner = null,
                )
            }

            if (pairingRepo.checkFirestoreRevoked(user.uid)) {
                LiveReplyActionRegistry.clearAll()
                _uiState.update { it.copy(isRevoked = true, isPaired = false, loading = false) }
                return@launch
            }

            syncNow(user.uid)
        }
    }

    fun syncNow(explicitUid: String? = null) {
        val uid = explicitUid ?: _uiState.value.user?.uid ?: return
        viewModelScope.launch {
            _uiState.update { it.copy(loading = true, errorBanner = null) }
            try {
                val pending = cache.getPendingNotifications(uid)
                if (pending.isNotEmpty() && vault.isPaired() && !vault.isDeviceRevoked()) {
                    apiClient.ingestNotifications(pending)
                    cache.clearPendingNotifications(uid)
                }

                val status = if (vault.isPaired()) {
                    pairingRepo.syncHeartbeat(uid)
                } else {
                    apiClient.getSystemStatus()
                }
                val notifs = apiClient.fetchNotifications(50)
                cache.cacheNotifications(uid, notifs)

                val voiceCaps = runCatching { apiClient.fetchVoiceCapabilities() }.getOrNull()
                val intel = runCatching { apiClient.fetchIntelligenceSnapshot() }.getOrNull()
                val plannerDash = runCatching { apiClient.fetchPlannerDashboard() }.getOrNull()
                val tasksPair = runCatching { apiClient.fetchTasks() }.getOrNull()
                val automationsPair = runCatching { apiClient.fetchAutomations() }.getOrNull()
                val postPermGranted = ReminderNotificationHelper.hasNotificationPermission(getApplication())
                val reconcileOutcome = if (!status.emergencyPause) {
                    runCatching { apiClient.reconcileReminders(postPermGranted) }.getOrNull()
                } else null
                val remindersList = reconcileOutcome?.reminders
                    ?: runCatching { apiClient.fetchReminders() }.getOrNull()
                    ?: _uiState.value.reminders

                if (!status.emergencyPause && reconcileOutcome != null) {
                    (reconcileOutcome.dueNow + reconcileOutcome.missedCatchup).forEach { rem ->
                        val isCatchup = reconcileOutcome.missedCatchup.any { it.id == rem.id }
                        if (postPermGranted) {
                            val shown = ReminderNotificationHelper.showReminderNotification(
                                context = getApplication(),
                                reminderId = rem.id,
                                title = rem.title,
                                message = rem.message,
                                isCatchup = isCatchup,
                            )
                            if (shown) {
                                runCatching {
                                    apiClient.reportReminderDeliveryStatus(
                                        rem.id,
                                        if (isCatchup) "missed_catchup" else "delivered",
                                    )
                                }
                            }
                        } else {
                            runCatching {
                                apiClient.reportReminderDeliveryStatus(rem.id, "permission_blocked")
                            }
                        }
                    }
                }
                ReminderNotificationHelper.syncReminderAlarms(
                    context = getApplication(),
                    reminders = remindersList,
                    emergencyPaused = status.emergencyPause || vault.isDeviceRevoked(),
                )

                vault.setVoiceEngine(status.voiceEngine)
                vault.setUrduVoiceId(status.urduVoiceId)
                vault.setEnglishAccent(status.englishAccent)
                vault.setVoiceGender(status.voiceGender)

                val hasServerThemePayload = status.mobileThemePreference != null || status.customThemes.isNotEmpty()
                val syncedCustomThemes = if (hasServerThemePayload) {
                    status.customThemes.map { it.toPreset() }.also { vault.setMobileCustomThemes(it) }
                } else {
                    vault.getMobileCustomThemes()
                }
                val serverMobile = status.mobileThemePreference
                val localUpdatedAt = vault.getMobileThemeUpdatedAt()
                var effectiveMobileThemeId = vault.getMobileSelectedThemeId()
                var effectiveMobileOverrides = vault.getMobileColorOverrides()

                if (serverMobile != null && !serverMobile.updatedAt.isNullOrBlank()) {
                    if (localUpdatedAt.isNullOrBlank() || serverMobile.updatedAt >= localUpdatedAt) {
                        effectiveMobileThemeId = serverMobile.selectedThemeId
                        effectiveMobileOverrides = serverMobile.toOverrides()
                        vault.setMobileSelectedThemeId(effectiveMobileThemeId)
                        vault.setMobileColorOverrides(effectiveMobileOverrides)
                        vault.setMobileThemeUpdatedAt(serverMobile.updatedAt)
                    } else if (vault.isPaired() && !vault.isDeviceRevoked()) {
                        runCatching {
                            apiClient.saveMobileThemePreference(effectiveMobileThemeId, effectiveMobileOverrides.toHexMap())
                        }.onSuccess { pushed ->
                            pushed.mobileThemePreference?.updatedAt?.let { vault.setMobileThemeUpdatedAt(it) }
                        }
                    }
                } else if (!localUpdatedAt.isNullOrBlank() && vault.isPaired() && !vault.isDeviceRevoked()) {
                    runCatching {
                        apiClient.saveMobileThemePreference(effectiveMobileThemeId, effectiveMobileOverrides.toHexMap())
                    }.onSuccess { pushed ->
                        pushed.mobileThemePreference?.updatedAt?.let { vault.setMobileThemeUpdatedAt(it) }
                    }
                }

                val resolvedMobileTheme = resolveMobileThemeSpec(
                    selectedThemeId = effectiveMobileThemeId,
                    overrides = effectiveMobileOverrides,
                    customThemes = syncedCustomThemes,
                )

                _uiState.update {
                    it.copy(
                        loading = false,
                        isOffline = false,
                        isRevoked = vault.isDeviceRevoked(),
                        isPaired = vault.isPaired(),
                        status = status,
                        selectedTheme = resolvedMobileTheme.baseThemeId,
                        selectedThemeId = resolvedMobileTheme.selectedThemeId,
                        mobileColorOverrides = effectiveMobileOverrides,
                        customThemes = syncedCustomThemes,
                        aiProvider = status.aiProvider,
                        aiModel = status.aiModel,
                        aiRoutingMode = status.aiRoutingMode,
                        allowProviderFallback = status.allowProviderFallback,
                        disabledProviders = status.disabledProviders,
                        providerPriorityOrder = status.providerPriorityOrder,
                        allowThirdPartyProviders = status.allowThirdPartyProviders,
                        freeOnlyMode = status.freeOnlyMode,
                        monthlySpendLimitUsd = 0.0,
                        estimatedSpendUsdMonth = 0.0,
                        aiRequestsToday = status.aiRequestsToday,
                        aiEstimatedInputTokens = status.aiEstimatedInputTokens,
                        aiEstimatedOutputTokens = status.aiEstimatedOutputTokens,
                        aiNeuronsUsedToday = status.aiNeuronsUsedToday,
                        aiNeuronsDailyLimit = status.aiNeuronsDailyLimit,
                        aiQuotaLabel = status.aiQuotaLabel,
                        aiProviders = status.aiProviders,
                        excludedPaidProviders = status.excludedPaidProviders,
                        diagnosticLogs = status.diagnosticLogs,
                        phaseStatuses = status.phaseStatuses,
                        notifications = notifs,
                        intelligenceEvents = intel?.events ?: it.intelligenceEvents,
                        smartReplyDrafts = intel?.drafts ?: it.smartReplyDrafts,
                        commSuggestions = intel?.suggestions ?: it.commSuggestions,
                        commMetrics = intel?.metrics ?: it.commMetrics,
                        plannerDashboard = plannerDash ?: it.plannerDashboard,
                        tasks = tasksPair?.first ?: it.tasks,
                        taskStats = tasksPair?.second ?: it.taskStats,
                        reminders = remindersList,
                        automationRules = automationsPair?.first ?: it.automationRules,
                        automationExecutions = automationsPair?.second ?: it.automationExecutions,
                        notificationPermissionGranted = pairingRepo.isNotificationServiceEnabled(),
                        postNotificationsGranted = postPermGranted,
                        batteryOptimizationIgnored = pairingRepo.isBatteryOptimizationIgnored(),
                        spokenOutputEnabled = status.voiceResponsesEnabled,
                        interruptOnSpeech = status.interruptOnSpeech,
                        voiceEngine = status.voiceEngine,
                        urduVoiceId = status.urduVoiceId ?: it.urduVoiceId,
                        englishAccent = status.englishAccent,
                        voiceGender = status.voiceGender,
                        cloudTtsAvailable = voiceCaps?.aiConfigured ?: it.cloudTtsAvailable,
                        cloudVoiceCatalog = voiceCaps?.cloudVoices ?: it.cloudVoiceCatalog,
                        pakistaniUrduAccentNote = voiceCaps?.pakistaniUrduAccentNote ?: it.pakistaniUrduAccentNote,
                    )
                }
            } catch (err: DeviceRevokedException) {
                LiveReplyActionRegistry.clearAll()
                _uiState.update {
                    it.copy(
                        loading = false,
                        isRevoked = true,
                        isPaired = false,
                        errorBanner = err.message,
                    )
                }
            } catch (err: Exception) {
                _uiState.update {
                    it.copy(
                        loading = false,
                        isOffline = true,
                        errorBanner = "Offline or unreachable backend (${err.message ?: "network error"}). Showing cached authorized state.",
                    )
                }
            }
        }
    }

    fun updateBackendUrl(url: String) {
        runCatching {
            vault.setBackendUrl(url)
            _uiState.update {
                it.copy(backendUrl = vault.getBackendUrl(), infoBanner = "Backend URL saved securely.")
            }
        }.onFailure { err ->
            _uiState.update { it.copy(errorBanner = err.message ?: "Invalid URL.") }
        }
    }

    fun pairWithCode(pairingCode: String, nickname: String) {
        val uid = _uiState.value.user?.uid ?: return
        if (pairingCode.trim().length < 4) {
            _uiState.update { it.copy(errorBanner = "Enter the single-use pairing code from the Web Console.") }
            return
        }
        viewModelScope.launch {
            _uiState.update { it.copy(loading = true, errorBanner = null, infoBanner = null) }
            try {
                val status = pairingRepo.pairDeviceWithCode(uid, pairingCode, nickname)
                _uiState.update {
                    it.copy(
                        loading = false,
                        isPaired = true,
                        isRevoked = false,
                        deviceNickname = vault.getDeviceNickname(),
                        status = status,
                        activeTab = CompanionTab.DASHBOARD,
                        infoBanner = "Android companion paired and synchronized.",
                    )
                }
            } catch (err: Exception) {
                _uiState.update {
                    it.copy(loading = false, errorBanner = err.message ?: "Pairing failed.")
                }
            }
        }
    }

    fun setListenerOptIn(enabled: Boolean) {
        vault.setListenerOptInEnabled(enabled)
        _uiState.update { it.copy(listenerOptInEnabled = vault.isListenerOptInEnabled()) }
        if (_uiState.value.isPaired) {
            syncNow()
        }
    }

    fun toggleEmergencyPause() {
        val current = _uiState.value.status?.emergencyPause ?: vault.isEmergencyPauseCached()
        val next = !current
        if (next) {
            stopSpeaking()
            LiveReplyActionRegistry.clearAll()
            ReminderNotificationHelper.syncReminderAlarms(
                context = getApplication(),
                reminders = _uiState.value.reminders,
                emergencyPaused = true,
            )
        }
        viewModelScope.launch {
            runCatching {
                apiClient.setEmergencyPause(next)
            }.onSuccess { updated ->
                ReminderNotificationHelper.syncReminderAlarms(
                    context = getApplication(),
                    reminders = _uiState.value.reminders,
                    emergencyPaused = updated.emergencyPause,
                )
                _uiState.update {
                    it.copy(
                        status = updated,
                        plannerDashboard = it.plannerDashboard.copy(emergencyPause = updated.emergencyPause),
                        infoBanner = if (updated.emergencyPause) "Emergency Pause activated across ecosystem." else "System resumed standby.",
                    )
                }
            }.onFailure { err ->
                _uiState.update { it.copy(errorBanner = err.message ?: "Failed to toggle Emergency Pause.") }
            }
        }
    }

    fun normalizeAndSubmitSpeech(transcript: String, confidence: Float?) {
        if (LanguagePolicy.isLowConfidenceClarificationNeeded(transcript, confidence)) {
            _uiState.update {
                it.copy(
                    errorBanner = "Speech recognition confidence was too low. Please repeat clearly in English, Urdu, or Roman Urdu, or edit the text.",
                )
            }
            return
        }
        viewModelScope.launch {
            var finalPrompt = transcript.trim()
            if (LanguagePolicy.shouldNormalizeSpeechOnBackend(finalPrompt, confidence)) {
                val langHint = _uiState.value.status?.preferredLanguage ?: "auto"
                val normalized = runCatching {
                    apiClient.normalizeSpeechTranscript(finalPrompt, langHint)
                }.getOrNull()
                if (normalized != null && normalized.transcript.isNotBlank()) {
                    finalPrompt = normalized.transcript
                    if (normalized.convertedFromHindi) {
                        _uiState.update {
                            it.copy(
                                speechConvertedNotice = "Spoken Hindi converted to Roman Urdu: \"$finalPrompt\"",
                            )
                        }
                    }
                    if (normalized.requiresClarification) {
                        _uiState.update {
                            it.copy(
                                infoBanner = normalized.clarificationReason ?: "Please verify the Roman Urdu transcript before sending.",
                            )
                        }
                    }
                }
            }
            sendAiMessage(finalPrompt)
        }
    }

    fun sendAiMessage(rawMessage: String) {
        val uid = _uiState.value.user?.uid ?: return
        val message = rawMessage.trim()
        if (message.isEmpty() || _uiState.value.aiBusy) return

        val userTurn = AiAssistantTurn(
            id = "u_${UUID.randomUUID()}",
            role = "user",
            text = message,
            detectedLanguage = "Auto",
            timestamp = Instant.now().toString(),
        )
        val priorHistory = _uiState.value.chatTurns

        _uiState.update {
            it.copy(
                chatTurns = it.chatTurns + userTurn,
                aiBusy = true,
                streamingReply = "",
                errorBanner = null,
            )
        }

        viewModelScope.launch {
            try {
                val result = apiClient.streamAiChat(message, priorHistory) { delta ->
                    _uiState.update { state ->
                        state.copy(streamingReply = (state.streamingReply ?: "") + delta)
                    }
                }
                val assistantTurn = AiAssistantTurn(
                    id = "a_${UUID.randomUUID()}",
                    role = "assistant",
                    text = result.reply,
                    detectedLanguage = result.detectedLanguage,
                    pendingAction = result.pendingAction,
                    model = result.model,
                    providerUsed = result.providerUsed,
                    fallbackTriggered = result.fallbackTriggered,
                    fallbackReason = result.fallbackReason,
                    estimatedCostUsd = result.estimatedCostUsd,
                    latencyMs = result.latencyMs,
                    timestamp = Instant.now().toString(),
                )
                val updatedTurns = _uiState.value.chatTurns + assistantTurn
                cache.cacheChatTurns(uid, updatedTurns)
                _uiState.update {
                    it.copy(
                        chatTurns = updatedTurns,
                        aiBusy = false,
                        streamingReply = null,
                    )
                }
                if (_uiState.value.spokenOutputEnabled) {
                    speakText(result.reply, result.detectedLanguage, forceSpeak = false)
                }
            } catch (err: DeviceRevokedException) {
                LiveReplyActionRegistry.clearAll()
                _uiState.update {
                    it.copy(
                        aiBusy = false,
                        streamingReply = null,
                        isRevoked = true,
                        isPaired = false,
                        errorBanner = err.message,
                    )
                }
            } catch (err: EmergencyPauseException) {
                _uiState.update {
                    it.copy(
                        aiBusy = false,
                        streamingReply = null,
                        errorBanner = err.message,
                    )
                }
            } catch (err: Exception) {
                _uiState.update {
                    it.copy(
                        aiBusy = false,
                        streamingReply = null,
                        errorBanner = err.message ?: "AI request failed.",
                    )
                }
            }
        }
    }

    fun resolvePendingDraft(turnId: String, actionId: String, decision: String) {
        viewModelScope.launch {
            runCatching {
                apiClient.resolvePendingAction(actionId, decision)
            }.onSuccess { res ->
                _uiState.update { state ->
                    state.copy(
                        chatTurns = state.chatTurns.map { turn ->
                            if (turn.id == turnId && turn.pendingAction != null) {
                                turn.copy(
                                    pendingAction = turn.pendingAction.copy(
                                        status = if (decision == "approve") "approved" else "cancelled",
                                    ),
                                )
                            } else {
                                turn
                            }
                        },
                        infoBanner = res.message,
                    )
                }
                if (decision == "approve" && res.entityType in listOf("task", "reminder", "automation_rule")) {
                    refreshPlannerState()
                }
            }.onFailure { err ->
                _uiState.update { it.copy(errorBanner = err.message ?: "Failed to update draft.") }
            }
        }
    }

    fun executeApprovedWhatsAppReply(
        notification: SyncedWhatsAppNotification,
        replyText: String,
    ) {
        viewModelScope.launch {
            val liveStatus = try {
                apiClient.getSystemStatus()
            } catch (err: Exception) {
                _uiState.update {
                    it.copy(errorBanner = err.message ?: "Could not verify server safety status. Reply was not sent.")
                }
                return@launch
            }
            if (liveStatus.emergencyPause || vault.isDeviceRevoked()) {
                _uiState.update {
                    it.copy(errorBanner = if (liveStatus.emergencyPause) {
                        "Emergency Pause is active on the server. Reply was blocked."
                    } else {
                        "This device has been revoked. Reply was blocked."
                    })
                }
                return@launch
            }

            val outcome = replyExecutor.executeApprovedReply(
                notificationId = notification.id,
                dedupKey = notification.dedupKey,
                packageName = notification.packageName,
                senderName = notification.senderName,
                replyText = replyText,
                userExplicitlyApproved = true,
            )
            when (outcome) {
                is ReplyDispatchOutcome.RepliedInline -> {
                    _uiState.update {
                        it.copy(infoBanner = "Reply sent inline to ${outcome.senderName} via Android RemoteInput.")
                    }
                    syncNow()
                }
                is ReplyDispatchOutcome.OpenedWhatsAppFallback -> {
                    val clipMsg = if (outcome.copiedToClipboard) " Draft copied to clipboard." else ""
                    _uiState.update {
                        it.copy(infoBanner = "RemoteInput unavailable; opened WhatsApp for ${outcome.senderName}.$clipMsg")
                    }
                    syncNow()
                }
                is ReplyDispatchOutcome.Blocked -> {
                    _uiState.update { it.copy(errorBanner = outcome.reason) }
                }
            }
        }
    }

    fun saveAiProviderPreferences(
        aiProvider: String,
        aiModel: String,
        aiRoutingMode: String,
        allowProviderFallback: Boolean,
        disabledProviders: List<String>,
        providerPriorityOrder: List<String>,
        allowThirdPartyProviders: Boolean,
    ) {
        vault.setAiProvider(aiProvider)
        vault.setAiModel(aiModel)
        vault.setAiRoutingMode(aiRoutingMode)
        vault.setAllowProviderFallback(allowProviderFallback)
        vault.setDisabledProviders(disabledProviders)
        vault.setProviderPriorityOrder(providerPriorityOrder)
        vault.setAllowThirdPartyProviders(allowThirdPartyProviders)
        vault.setMonthlySpendLimitUsd(0.0)

        viewModelScope.launch {
            _uiState.update { it.copy(loading = true, errorBanner = null, infoBanner = null) }
            runCatching {
                apiClient.saveAiProviderPreferences(
                    aiProvider = aiProvider,
                    aiModel = aiModel,
                    routingMode = aiRoutingMode,
                    allowProviderFallback = allowProviderFallback,
                    disabledProviders = disabledProviders,
                    providerPriorityOrder = providerPriorityOrder,
                    allowThirdPartyProviders = allowThirdPartyProviders,
                )
            }.onSuccess { updated ->
                _uiState.update {
                    it.copy(
                        loading = false,
                        status = updated,
                        aiProvider = updated.aiProvider,
                        aiModel = updated.aiModel,
                        aiRoutingMode = updated.aiRoutingMode,
                        allowProviderFallback = updated.allowProviderFallback,
                        disabledProviders = updated.disabledProviders,
                        providerPriorityOrder = updated.providerPriorityOrder,
                        allowThirdPartyProviders = updated.allowThirdPartyProviders,
                        freeOnlyMode = updated.freeOnlyMode,
                        monthlySpendLimitUsd = 0.0,
                        estimatedSpendUsdMonth = 0.0,
                        aiRequestsToday = updated.aiRequestsToday,
                        aiEstimatedInputTokens = updated.aiEstimatedInputTokens,
                        aiEstimatedOutputTokens = updated.aiEstimatedOutputTokens,
                        aiNeuronsUsedToday = updated.aiNeuronsUsedToday,
                        aiNeuronsDailyLimit = updated.aiNeuronsDailyLimit,
                        aiQuotaLabel = updated.aiQuotaLabel,
                        aiProviders = updated.aiProviders,
                        excludedPaidProviders = updated.excludedPaidProviders,
                        diagnosticLogs = updated.diagnosticLogs,
                        infoBanner = "Free AI preferences (${updated.aiProvider} · ${updated.aiModel}, ${updated.aiRoutingMode}) synced ($0.00 paid spend).",
                    )
                }
            }.onFailure { err ->
                _uiState.update {
                    it.copy(
                        loading = false,
                        errorBanner = err.message ?: "Failed to save AI provider preferences.",
                    )
                }
            }
        }
    }

    fun testAiProviderConnection(providerId: String) {
        val cleanId = providerId.trim().lowercase()
        viewModelScope.launch {
            _uiState.update {
                it.copy(
                    testingProviderId = cleanId,
                    providerTestNotice = null,
                    errorBanner = null,
                )
            }
            runCatching {
                apiClient.testAiProviderConnection(cleanId)
            }.onSuccess { resp ->
                val result = resp.result
                val summary = if (result.ok) {
                    "Provider ${result.providerId} verified (${result.modelTested}, ${result.latencyMs ?: 0}ms) · ${result.quotaLabel}"
                } else {
                    "Provider ${result.providerId}: ${result.error ?: "Check failed"} · ${result.quotaLabel}"
                }
                _uiState.update { state ->
                    state.copy(
                        testingProviderId = null,
                        aiProviders = resp.providers.ifEmpty { state.aiProviders },
                        diagnosticLogs = resp.diagnosticLogs.ifEmpty { state.diagnosticLogs },
                        providerTestNotice = summary,
                        infoBanner = if (result.ok) summary else state.infoBanner,
                        errorBanner = if (!result.ok) summary else state.errorBanner,
                    )
                }
            }.onFailure { err ->
                val msg = err.message ?: "Failed to test $cleanId."
                _uiState.update {
                    it.copy(
                        testingProviderId = null,
                        providerTestNotice = msg,
                        errorBanner = msg,
                    )
                }
            }
        }
    }

    fun analyzeCapturedNotifications() {
        val currentNotifs = _uiState.value.notifications
        if (currentNotifs.isEmpty() || _uiState.value.intelBusy) return
        viewModelScope.launch {
            _uiState.update { it.copy(intelBusy = true, errorBanner = null, infoBanner = null) }
            runCatching {
                apiClient.processCommunicationEvents(currentNotifs, useAi = true)
            }.onSuccess { snapshot ->
                _uiState.update {
                    it.copy(
                        intelBusy = false,
                        intelligenceEvents = snapshot.events,
                        smartReplyDrafts = snapshot.drafts,
                        commSuggestions = snapshot.suggestions,
                        commMetrics = snapshot.metrics,
                        infoBanner = "Analyzed ${snapshot.events.size} WhatsApp communication events.",
                    )
                }
            }.onFailure { err ->
                _uiState.update {
                    it.copy(intelBusy = false, errorBanner = err.message ?: "Communication analysis failed.")
                }
            }
        }
    }

    fun generateSmartDraft(eventId: String, tone: String, language: String) {
        viewModelScope.launch {
            _uiState.update { it.copy(intelBusy = true, errorBanner = null) }
            runCatching {
                apiClient.generateSmartReplyDraft(eventId = eventId, tone = tone, language = language)
            }.onSuccess { draft ->
                val snapshot = runCatching { apiClient.fetchIntelligenceSnapshot() }.getOrNull()
                _uiState.update { state ->
                    state.copy(
                        intelBusy = false,
                        smartReplyDrafts = snapshot?.drafts
                            ?: (listOf(draft) + state.smartReplyDrafts.filterNot { it.id == draft.id }),
                        commMetrics = snapshot?.metrics ?: state.commMetrics,
                        infoBanner = "Smart reply draft prepared for ${draft.recipientName}. Explicit approval required before sending.",
                    )
                }
            }.onFailure { err ->
                _uiState.update { it.copy(intelBusy = false, errorBanner = err.message ?: "Failed to generate smart draft.") }
            }
        }
    }

    fun handleSmartDraftAction(draft: SmartReplyDraftItem, action: String, editedText: String?) {
        viewModelScope.launch {
            _uiState.update { it.copy(intelBusy = true, errorBanner = null) }
            runCatching {
                apiClient.executeSmartReplyDraftAction(draft.id, action, editedText)
            }.onSuccess { updatedDraft ->
                val snapshot = runCatching { apiClient.fetchIntelligenceSnapshot() }.getOrNull()
                _uiState.update { state ->
                    state.copy(
                        intelBusy = false,
                        smartReplyDrafts = snapshot?.drafts
                            ?: state.smartReplyDrafts.map { if (it.id == updatedDraft.id) updatedDraft else it },
                        commMetrics = snapshot?.metrics ?: state.commMetrics,
                        infoBanner = "Draft ${updatedDraft.status}.",
                    )
                }
            }.onFailure { err ->
                _uiState.update { it.copy(intelBusy = false, errorBanner = err.message ?: "Failed to update draft.") }
            }
        }
    }

    fun approveAndDispatchSmartDraft(draft: SmartReplyDraftItem, editedText: String) {
        val cleanText = editedText.trim()
        if (cleanText.isEmpty()) return
        val state = _uiState.value
        val matchingEvent = state.intelligenceEvents.firstOrNull { it.id == draft.communicationEventId }
        val matchingNotif = state.notifications.firstOrNull { notif ->
            (matchingEvent != null && (notif.id == matchingEvent.sourceNotificationId || notif.dedupKey == matchingEvent.dedupKey)) ||
                notif.senderName == draft.recipientName
        }

        viewModelScope.launch {
            _uiState.update { it.copy(intelBusy = true, errorBanner = null, infoBanner = null) }
            val liveStatus = try {
                apiClient.getSystemStatus()
            } catch (err: Exception) {
                _uiState.update {
                    it.copy(
                        intelBusy = false,
                        errorBanner = err.message ?: "Could not verify server safety status. Reply was not sent.",
                    )
                }
                return@launch
            }
            if (liveStatus.emergencyPause || vault.isDeviceRevoked()) {
                _uiState.update {
                    it.copy(
                        intelBusy = false,
                        errorBanner = if (liveStatus.emergencyPause) {
                            "Emergency Pause is active on the server. Reply was blocked."
                        } else {
                            "This device has been revoked. Reply was blocked."
                        },
                    )
                }
                return@launch
            }

            // Persist the user's explicit approval before any Android RemoteInput or
            // WhatsApp fallback action. The backend rejects dispatch states without this gate.
            try {
                apiClient.executeSmartReplyDraftAction(draft.id, "approve", cleanText)
            } catch (err: Exception) {
                _uiState.update {
                    it.copy(
                        intelBusy = false,
                        errorBanner = err.message ?: "Could not record reply approval. Reply was not sent.",
                    )
                }
                return@launch
            }

            val notifId = matchingNotif?.id ?: matchingEvent?.sourceNotificationId ?: draft.communicationEventId
            val dedupKey = matchingNotif?.dedupKey ?: matchingEvent?.dedupKey ?: draft.communicationEventId
            val packageName = matchingNotif?.packageName ?: matchingEvent?.packageName ?: "com.whatsapp"
            val recipientName = matchingNotif?.senderName ?: matchingEvent?.senderName ?: draft.recipientName

            val outcome = replyExecutor.executeApprovedReply(
                notificationId = notifId,
                dedupKey = dedupKey,
                packageName = packageName,
                senderName = recipientName,
                replyText = cleanText,
                userExplicitlyApproved = true,
            )

            when (outcome) {
                is ReplyDispatchOutcome.RepliedInline -> {
                    runCatching {
                        apiClient.executeSmartReplyDraftAction(draft.id, "sent_remote_input", cleanText)
                    }
                    val snapshot = runCatching { apiClient.fetchIntelligenceSnapshot() }.getOrNull()
                    _uiState.update {
                        it.copy(
                            intelBusy = false,
                            intelligenceEvents = snapshot?.events ?: it.intelligenceEvents,
                            smartReplyDrafts = snapshot?.drafts ?: it.smartReplyDrafts,
                            commMetrics = snapshot?.metrics ?: it.commMetrics,
                            infoBanner = "Approved draft sent inline to ${outcome.senderName} via Android RemoteInput.",
                        )
                    }
                }
                is ReplyDispatchOutcome.OpenedWhatsAppFallback -> {
                    runCatching {
                        apiClient.executeSmartReplyDraftAction(draft.id, "opened_intent", cleanText)
                    }
                    val snapshot = runCatching { apiClient.fetchIntelligenceSnapshot() }.getOrNull()
                    val clipMsg = if (outcome.copiedToClipboard) " Draft copied to clipboard." else ""
                    _uiState.update {
                        it.copy(
                            intelBusy = false,
                            intelligenceEvents = snapshot?.events ?: it.intelligenceEvents,
                            smartReplyDrafts = snapshot?.drafts ?: it.smartReplyDrafts,
                            commMetrics = snapshot?.metrics ?: it.commMetrics,
                            infoBanner = "RemoteInput unavailable; opened WhatsApp for ${outcome.senderName}.$clipMsg",
                        )
                    }
                }
                is ReplyDispatchOutcome.Blocked -> {
                    _uiState.update {
                        it.copy(intelBusy = false, errorBanner = outcome.reason)
                    }
                }
            }
        }
    }

    fun updateCommunicationEventStatus(eventId: String, responseStatus: String) {
        viewModelScope.launch {
            runCatching {
                apiClient.updateCommunicationEventStatus(eventId, responseStatus)
            }.onSuccess { updatedEvent ->
                val snapshot = runCatching { apiClient.fetchIntelligenceSnapshot() }.getOrNull()
                _uiState.update { state ->
                    state.copy(
                        intelligenceEvents = snapshot?.events
                            ?: state.intelligenceEvents.map { if (it.id == updatedEvent.id) updatedEvent else it },
                        commMetrics = snapshot?.metrics ?: state.commMetrics,
                        infoBanner = "Event marked as ${updatedEvent.responseStatus}.",
                    )
                }
            }.onFailure { err ->
                _uiState.update { it.copy(errorBanner = err.message ?: "Failed to update event status.") }
            }
        }
    }

    fun decideCommunicationSuggestion(suggestionId: String, decision: String) {
        viewModelScope.launch {
            runCatching {
                apiClient.decideCommunicationSuggestion(suggestionId, decision)
            }.onSuccess { updated ->
                val snapshot = runCatching { apiClient.fetchIntelligenceSnapshot() }.getOrNull()
                _uiState.update { state ->
                    state.copy(
                        commSuggestions = snapshot?.suggestions
                            ?: state.commSuggestions.map { if (it.id == updated.id) updated else it },
                        commMetrics = snapshot?.metrics ?: state.commMetrics,
                        infoBanner = "Suggestion ${updated.status}.",
                    )
                }
            }.onFailure { err ->
                _uiState.update { it.copy(errorBanner = err.message ?: "Failed to update suggestion.") }
            }
        }
    }

    fun convertCommunicationSuggestion(suggestionId: String, targetType: String) {
        viewModelScope.launch {
            _uiState.update { it.copy(intelBusy = true, errorBanner = null) }
            runCatching {
                apiClient.convertCommunicationSuggestion(suggestionId, targetType)
            }.onSuccess { result ->
                val snapshot = runCatching { apiClient.fetchIntelligenceSnapshot() }.getOrNull()
                _uiState.update { state ->
                    state.copy(
                        intelBusy = false,
                        commSuggestions = snapshot?.suggestions
                            ?: state.commSuggestions.map { if (it.id == result.suggestion.id) result.suggestion else it },
                        commMetrics = result.metrics,
                        infoBanner = if (result.createdType == "reminder") {
                            "Suggestion scheduled as Smart Reminder: ${result.reminder?.title ?: result.suggestion.title}."
                        } else {
                            "Suggestion converted to Daily Planner task: ${result.task?.title ?: result.suggestion.title}."
                        },
                    )
                }
                refreshPlannerState()
            }.onFailure { err ->
                _uiState.update { it.copy(intelBusy = false, errorBanner = err.message ?: "Failed to convert suggestion.") }
            }
        }
    }

    fun refreshPlannerState() {
        viewModelScope.launch {
            _uiState.update { it.copy(plannerBusy = true, errorBanner = null) }
            runCatching {
                val dash = apiClient.fetchPlannerDashboard()
                val (tasks, stats) = apiClient.fetchTasks()
                val reminders = apiClient.fetchReminders()
                val (rules, execs) = apiClient.fetchAutomations()
                ReminderNotificationHelper.syncReminderAlarms(
                    context = getApplication(),
                    reminders = reminders,
                    emergencyPaused = dash.emergencyPause || vault.isDeviceRevoked(),
                )
                Triple(dash, tasks to stats, reminders to (rules to execs))
            }.onSuccess { (dash, tasksPair, remAuto) ->
                _uiState.update {
                    it.copy(
                        plannerBusy = false,
                        plannerDashboard = dash,
                        tasks = tasksPair.first,
                        taskStats = tasksPair.second,
                        reminders = remAuto.first,
                        automationRules = remAuto.second.first,
                        automationExecutions = remAuto.second.second,
                    )
                }
            }.onFailure { err ->
                _uiState.update { it.copy(plannerBusy = false, errorBanner = err.message ?: "Failed to refresh planner.") }
            }
        }
    }

    fun createTask(
        title: String,
        priority: String,
        category: String,
        scheduleText: String,
        recurrence: String,
    ) {
        viewModelScope.launch {
            _uiState.update { it.copy(plannerBusy = true, errorBanner = null) }
            runCatching {
                apiClient.createTask(
                    title = title,
                    priority = priority,
                    category = category,
                    recurrence = recurrence,
                    scheduleText = scheduleText.takeIf { it.isNotBlank() },
                )
            }.onSuccess { created ->
                _uiState.update { it.copy(plannerBusy = false, infoBanner = "Task saved: ${created.title}") }
                refreshPlannerState()
            }.onFailure { err ->
                _uiState.update { it.copy(plannerBusy = false, errorBanner = err.message ?: "Failed to create task.") }
            }
        }
    }

    fun completeTask(taskId: String) {
        viewModelScope.launch {
            _uiState.update { it.copy(plannerBusy = true, errorBanner = null) }
            runCatching { apiClient.completeTask(taskId) }
                .onSuccess { (doneTask, _) ->
                    _uiState.update { it.copy(plannerBusy = false, infoBanner = "Completed: ${doneTask.title}") }
                    refreshPlannerState()
                }
                .onFailure { err ->
                    _uiState.update { it.copy(plannerBusy = false, errorBanner = err.message ?: "Failed to complete task.") }
                }
        }
    }

    fun deleteTask(taskId: String) {
        viewModelScope.launch {
            _uiState.update { it.copy(plannerBusy = true, errorBanner = null) }
            runCatching { apiClient.deleteTask(taskId) }
                .onSuccess {
                    _uiState.update { it.copy(plannerBusy = false, infoBanner = "Task deleted.") }
                    refreshPlannerState()
                }
                .onFailure { err ->
                    _uiState.update { it.copy(plannerBusy = false, errorBanner = err.message ?: "Failed to delete task.") }
                }
        }
    }

    fun createReminder(
        title: String,
        message: String,
        scheduleText: String,
        recurrence: String,
    ) {
        viewModelScope.launch {
            _uiState.update { it.copy(plannerBusy = true, errorBanner = null) }
            runCatching {
                apiClient.createReminder(
                    title = title,
                    message = message,
                    recurrence = recurrence,
                    scheduleText = scheduleText.takeIf { it.isNotBlank() },
                )
            }.onSuccess { created ->
                ReminderNotificationHelper.scheduleReminderAlarm(getApplication(), created)
                _uiState.update {
                    it.copy(
                        plannerBusy = false,
                        infoBanner = "Reminder set for ${created.scheduledDate} ${created.scheduledTime}.",
                    )
                }
                refreshPlannerState()
            }.onFailure { err ->
                _uiState.update { it.copy(plannerBusy = false, errorBanner = err.message ?: "Failed to schedule reminder.") }
            }
        }
    }

    fun reconcileRemindersNow() {
        viewModelScope.launch {
            _uiState.update { it.copy(plannerBusy = true, errorBanner = null) }
            val perm = ReminderNotificationHelper.hasNotificationPermission(getApplication())
            runCatching { apiClient.reconcileReminders(perm) }
                .onSuccess { outcome ->
                    (outcome.dueNow + outcome.missedCatchup).forEach { rem ->
                        val isCatchup = outcome.missedCatchup.any { it.id == rem.id }
                        if (perm) {
                            ReminderNotificationHelper.showReminderNotification(
                                context = getApplication(),
                                reminderId = rem.id,
                                title = rem.title,
                                message = rem.message,
                                isCatchup = isCatchup,
                            )
                        }
                    }
                    _uiState.update {
                        it.copy(
                            plannerBusy = false,
                            reminders = outcome.reminders,
                            postNotificationsGranted = perm,
                            infoBanner = "Checked reminders: ${outcome.dueNow.size} due, ${outcome.missedCatchup.size} catch-up.",
                        )
                    }
                }
                .onFailure { err ->
                    _uiState.update { it.copy(plannerBusy = false, errorBanner = err.message ?: "Reminder check failed.") }
                }
        }
    }

    fun snoozeReminder(reminderId: String, minutes: Int) {
        viewModelScope.launch {
            _uiState.update { it.copy(plannerBusy = true, errorBanner = null) }
            runCatching { apiClient.snoozeReminder(reminderId, minutes) }
                .onSuccess { updated ->
                    ReminderNotificationHelper.scheduleReminderAlarm(getApplication(), updated)
                    _uiState.update { it.copy(plannerBusy = false, infoBanner = "Snoozed for $minutes minutes.") }
                    refreshPlannerState()
                }
                .onFailure { err ->
                    _uiState.update { it.copy(plannerBusy = false, errorBanner = err.message ?: "Failed to snooze reminder.") }
                }
        }
    }

    fun completeReminder(reminderId: String) {
        viewModelScope.launch {
            _uiState.update { it.copy(plannerBusy = true, errorBanner = null) }
            runCatching { apiClient.completeReminder(reminderId) }
                .onSuccess {
                    ReminderNotificationHelper.cancelReminderAlarm(getApplication(), reminderId)
                    _uiState.update { it.copy(plannerBusy = false, infoBanner = "Reminder completed.") }
                    refreshPlannerState()
                }
                .onFailure { err ->
                    _uiState.update { it.copy(plannerBusy = false, errorBanner = err.message ?: "Failed to complete reminder.") }
                }
        }
    }

    fun cancelReminder(reminderId: String) {
        viewModelScope.launch {
            _uiState.update { it.copy(plannerBusy = true, errorBanner = null) }
            runCatching { apiClient.cancelReminder(reminderId) }
                .onSuccess {
                    ReminderNotificationHelper.cancelReminderAlarm(getApplication(), reminderId)
                    _uiState.update { it.copy(plannerBusy = false, infoBanner = "Reminder cancelled.") }
                    refreshPlannerState()
                }
                .onFailure { err ->
                    _uiState.update { it.copy(plannerBusy = false, errorBanner = err.message ?: "Failed to cancel reminder.") }
                }
        }
    }

    fun deleteReminder(reminderId: String) {
        viewModelScope.launch {
            _uiState.update { it.copy(plannerBusy = true, errorBanner = null) }
            runCatching { apiClient.deleteReminder(reminderId) }
                .onSuccess {
                    ReminderNotificationHelper.cancelReminderAlarm(getApplication(), reminderId)
                    _uiState.update { it.copy(plannerBusy = false, infoBanner = "Reminder deleted.") }
                    refreshPlannerState()
                }
                .onFailure { err ->
                    _uiState.update { it.copy(plannerBusy = false, errorBanner = err.message ?: "Failed to delete reminder.") }
                }
        }
    }

    fun createAutomationRule(
        name: String,
        triggerType: String,
        actionType: String,
        keywordsCsv: String,
        senderMatch: String,
    ) {
        viewModelScope.launch {
            _uiState.update { it.copy(plannerBusy = true, errorBanner = null) }
            runCatching {
                apiClient.createAutomationRule(
                    name = name,
                    triggerType = triggerType,
                    actionType = actionType,
                    keywordsCsv = keywordsCsv,
                    senderMatch = senderMatch,
                )
            }.onSuccess { created ->
                _uiState.update { it.copy(plannerBusy = false, infoBanner = "Automation rule active: ${created.name}") }
                refreshPlannerState()
            }.onFailure { err ->
                _uiState.update { it.copy(plannerBusy = false, errorBanner = err.message ?: "Failed to create rule.") }
            }
        }
    }

    fun toggleAutomationRule(ruleId: String, enabled: Boolean) {
        viewModelScope.launch {
            _uiState.update { it.copy(plannerBusy = true, errorBanner = null) }
            runCatching { apiClient.toggleAutomationRule(ruleId, enabled) }
                .onSuccess { rule ->
                    _uiState.update {
                        it.copy(
                            plannerBusy = false,
                            infoBanner = "${rule.name} ${if (rule.enabled) "enabled" else "disabled"}.",
                        )
                    }
                    refreshPlannerState()
                }
                .onFailure { err ->
                    _uiState.update { it.copy(plannerBusy = false, errorBanner = err.message ?: "Failed to toggle rule.") }
                }
        }
    }

    fun runAutomationRule(ruleId: String) {
        viewModelScope.launch {
            _uiState.update { it.copy(plannerBusy = true, errorBanner = null) }
            runCatching { apiClient.runAutomationRule(ruleId) }
                .onSuccess { (exec, _) ->
                    _uiState.update { it.copy(plannerBusy = false, infoBanner = "${exec.ruleName}: ${exec.summary}") }
                    refreshPlannerState()
                }
                .onFailure { err ->
                    _uiState.update { it.copy(plannerBusy = false, errorBanner = err.message ?: "Automation run failed.") }
                }
        }
    }

    fun deleteAutomationRule(ruleId: String) {
        viewModelScope.launch {
            _uiState.update { it.copy(plannerBusy = true, errorBanner = null) }
            runCatching { apiClient.deleteAutomationRule(ruleId) }
                .onSuccess {
                    _uiState.update { it.copy(plannerBusy = false, infoBanner = "Automation rule deleted.") }
                    refreshPlannerState()
                }
                .onFailure { err ->
                    _uiState.update { it.copy(plannerBusy = false, errorBanner = err.message ?: "Failed to delete rule.") }
                }
        }
    }

    fun generateCommunicationSummary(scope: String, language: String = "auto") {
        viewModelScope.launch {
            _uiState.update { it.copy(intelBusy = true, errorBanner = null) }
            runCatching {
                apiClient.generateCommunicationSummary(scope = scope, language = language)
            }.onSuccess { summary ->
                _uiState.update { state ->
                    state.copy(
                        intelBusy = false,
                        commSummaries = listOf(summary) + state.commSummaries,
                        infoBanner = "Communication summary generated (${summary.eventCount} events).",
                    )
                }
            }.onFailure { err ->
                _uiState.update { it.copy(intelBusy = false, errorBanner = err.message ?: "Summary generation failed.") }
            }
        }
    }

    fun selectTheme(themeId: LuxuryThemeId) {
        selectThemeById(themeId.storageKey)
    }

    fun selectThemeById(themeId: String) {
        val currentCustoms = _uiState.value.customThemes
        val cleanOverrides = MobileColorOverrides()
        val resolved = resolveMobileThemeSpec(themeId, cleanOverrides, currentCustoms)
        val nowIso = Instant.now().toString()
        vault.setMobileSelectedThemeId(resolved.selectedThemeId)
        vault.setMobileColorOverrides(cleanOverrides)
        vault.setMobileThemeUpdatedAt(nowIso)
        _uiState.update {
            it.copy(
                selectedTheme = resolved.baseThemeId,
                selectedThemeId = resolved.selectedThemeId,
                mobileColorOverrides = cleanOverrides,
                infoBanner = "Mobile theme set to ${resolved.themeName}.",
            )
        }
        syncMobileThemeInBackground(resolved.selectedThemeId, cleanOverrides)
    }

    fun saveMobileColorOverrides(overrides: MobileColorOverrides) {
        val currentId = _uiState.value.selectedThemeId
        val currentCustoms = _uiState.value.customThemes
        val resolved = resolveMobileThemeSpec(currentId, overrides, currentCustoms)
        val nowIso = Instant.now().toString()
        vault.setMobileSelectedThemeId(resolved.selectedThemeId)
        vault.setMobileColorOverrides(overrides)
        vault.setMobileThemeUpdatedAt(nowIso)
        _uiState.update {
            it.copy(
                selectedTheme = resolved.baseThemeId,
                selectedThemeId = resolved.selectedThemeId,
                mobileColorOverrides = overrides,
                infoBanner = "Saved custom mobile colors (${resolved.themeName}).",
            )
        }
        syncMobileThemeInBackground(resolved.selectedThemeId, overrides)
    }

    fun resetMobileColorOverrides() {
        saveMobileColorOverrides(MobileColorOverrides())
    }

    private fun syncMobileThemeInBackground(
        selectedId: String,
        overrides: MobileColorOverrides,
    ) {
        if (_uiState.value.user?.emailVerified != true) return
        viewModelScope.launch {
            runCatching {
                apiClient.saveMobileThemePreference(selectedId, overrides.toHexMap())
            }.onSuccess { updatedStatus ->
                updatedStatus.mobileThemePreference?.updatedAt?.let { vault.setMobileThemeUpdatedAt(it) }
                _uiState.update { it.copy(status = updatedStatus) }
            }
        }
    }

    fun setReducedMotion(enabled: Boolean) {
        vault.setReducedMotion(enabled)
        _uiState.update { it.copy(reducedMotion = enabled) }
    }

    fun updateVoicePreferences(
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
    ) {
        vault.setVoiceEngine(voiceEngine)
        vault.setUrduVoiceId(urduVoiceId)
        vault.setEnglishAccent(englishAccent)
        vault.setVoiceGender(voiceGender)

        viewModelScope.launch {
            runCatching {
                apiClient.saveVoicePreferences(
                    preferredLanguage = preferredLanguage,
                    responseLanguage = responseLanguage,
                    voiceResponsesEnabled = voiceResponsesEnabled,
                    speechRate = speechRate,
                    speechPitch = speechPitch,
                    selectedVoiceUri = selectedVoiceUri,
                    interruptOnSpeech = interruptOnSpeech,
                    voiceEngine = voiceEngine,
                    urduVoiceId = urduVoiceId,
                    englishAccent = englishAccent,
                    voiceGender = voiceGender,
                )
            }.onSuccess { updated ->
                _uiState.update {
                    it.copy(
                        status = updated,
                        spokenOutputEnabled = updated.voiceResponsesEnabled,
                        interruptOnSpeech = updated.interruptOnSpeech,
                        voiceEngine = updated.voiceEngine,
                        urduVoiceId = updated.urduVoiceId,
                        englishAccent = updated.englishAccent,
                        voiceGender = updated.voiceGender,
                        infoBanner = "Voice & Urdu TTS preferences synced across ecosystem.",
                    )
                }
            }.onFailure { err ->
                _uiState.update { it.copy(errorBanner = err.message ?: "Failed to save voice settings.") }
            }
        }
    }

    fun speakText(
        text: String,
        detectedLanguage: String,
        forceSpeak: Boolean = true,
        overrideEngine: String? = null,
        overrideResponseLanguage: String? = null,
        overrideUrduVoiceId: String? = null,
        overrideEnglishAccent: String? = null,
        overrideVoiceGender: String? = null,
        overrideSpeechRate: Float? = null,
        overrideSpeechPitch: Float? = null,
        overrideSelectedDeviceVoice: String? = null,
    ) {
        val current = _uiState.value
        if (!forceSpeak && !current.spokenOutputEnabled) return
        if (vault.isEmergencyPauseCached() || current.status?.emergencyPause == true) {
            _uiState.update { it.copy(errorBanner = "Emergency Pause is active. Speech output is paused.") }
            return
        }

        val safeText = LanguagePolicy.sanitizeOutboundAiDisplayText(text).trim()
        if (safeText.isEmpty()) return

        val status = current.status
        val engine = overrideEngine ?: current.voiceEngine
        val respLang = overrideResponseLanguage ?: status?.responseLanguage ?: "auto"
        val urduVoice = overrideUrduVoiceId ?: current.urduVoiceId ?: "Kore"
        val accent = overrideEnglishAccent ?: current.englishAccent
        val gender = overrideVoiceGender ?: current.voiceGender
        val rate = overrideSpeechRate ?: status?.speechRate ?: 1.0f
        val pitch = overrideSpeechPitch ?: status?.speechPitch ?: 1.0f
        val deviceVoice = overrideSelectedDeviceVoice ?: status?.selectedVoiceUri

        val lowerDetected = detectedLanguage.lowercase()
        val isUrduOrRomanOrMixed = respLang == "ur" ||
            respLang == "roman-ur" ||
            RomanUrduPronunciationNormalizer.containsUrduArabicScript(safeText) ||
            lowerDetected.contains("urdu") ||
            lowerDetected.contains("mixed")

        val shouldUseCloud = engine == "gemini-cloud" ||
            (engine == "auto" && current.cloudTtsAvailable && (isUrduOrRomanOrMixed || !current.hasUrduTtsVoice))

        if (!shouldUseCloud) {
            voiceManager.speakNative(
                rawText = safeText,
                responseLanguage = respLang,
                speechRate = rate,
                speechPitch = pitch,
                englishAccent = accent,
                preferredGender = gender,
                explicitVoiceName = deviceVoice,
            )
            return
        }

        voiceManager.setLoading("Gemini Cloud ($urduVoice)")
        viewModelScope.launch {
            runCatching {
                apiClient.synthesizeCloudTts(
                    text = safeText,
                    responseLanguage = respLang,
                    urduVoiceId = urduVoice,
                    englishAccent = accent,
                    voiceGender = gender,
                    speechRate = rate,
                )
            }.onSuccess { result ->
                voiceManager.playCloudWav(
                    wavBytes = result.wavBytes,
                    voiceLabel = "${result.voiceName} · ${result.model}",
                    speechRate = rate,
                )
            }.onFailure { err ->
                if (engine == "auto") {
                    voiceManager.speakNative(
                        rawText = safeText,
                        responseLanguage = respLang,
                        speechRate = rate,
                        speechPitch = pitch,
                        englishAccent = accent,
                        preferredGender = gender,
                        explicitVoiceName = deviceVoice,
                    )
                } else {
                    voiceManager.setError(err.message ?: "Gemini Cloud TTS failed.")
                }
            }
        }
    }

    fun pauseSpeaking() {
        voiceManager.pause()
    }

    fun resumeSpeaking() {
        voiceManager.resume()
    }

    fun stopSpeaking() {
        voiceManager.stop()
    }

    fun repeatLastSpeech() {
        if (!voiceManager.repeatLast()) {
            val latestAssistant = _uiState.value.chatTurns.lastOrNull { it.role == "assistant" }
            if (latestAssistant != null) {
                speakText(latestAssistant.text, latestAssistant.detectedLanguage, forceSpeak = true)
            }
        }
    }

    fun signOut() {
        stopSpeaking()
        LiveReplyActionRegistry.clearAll()
        val uid = _uiState.value.user?.uid
        if (uid != null) cache.clearUserCache(uid)
        authRepo.signOut()
        _uiState.update {
            val savedId = vault.getMobileSelectedThemeId()
            val savedOverrides = vault.getMobileColorOverrides()
            val savedCustoms = vault.getMobileCustomThemes()
            val resolved = resolveMobileThemeSpec(savedId, savedOverrides, savedCustoms)
            CompanionUiState(
                selectedTheme = resolved.baseThemeId,
                selectedThemeId = resolved.selectedThemeId,
                mobileColorOverrides = savedOverrides,
                customThemes = savedCustoms,
                reducedMotion = vault.isReducedMotion(),
                backendUrl = vault.getBackendUrl(),
                deviceId = vault.getOrCreateDeviceId(),
                deviceNickname = vault.getDeviceNickname(),
            )
        }
    }

    override fun onCleared() {
        super.onCleared()
        voiceManager.release()
    }
}

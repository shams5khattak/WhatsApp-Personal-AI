package com.whatsapppersonalai.companion

import android.content.Intent
import android.net.Uri
import android.os.Bundle
import android.provider.Settings
import androidx.activity.ComponentActivity
import androidx.activity.compose.setContent
import androidx.activity.viewModels
import androidx.compose.foundation.BorderStroke
import androidx.compose.foundation.background
import androidx.compose.foundation.layout.Arrangement
import androidx.compose.foundation.layout.Column
import androidx.compose.foundation.layout.fillMaxSize
import androidx.compose.foundation.layout.fillMaxWidth
import androidx.compose.foundation.layout.padding
import androidx.compose.material.icons.Icons
import androidx.compose.material.icons.filled.Assistant
import androidx.compose.material.icons.filled.Block
import androidx.compose.material.icons.filled.Checklist
import androidx.compose.material.icons.filled.Dashboard
import androidx.compose.material.icons.filled.Inbox
import androidx.compose.material.icons.filled.PhonelinkSetup
import androidx.compose.material.icons.filled.Settings
import androidx.compose.material3.Button
import androidx.compose.material3.ButtonDefaults
import androidx.compose.material3.Card
import androidx.compose.material3.CardDefaults
import androidx.compose.material3.ExperimentalMaterial3Api
import androidx.compose.material3.HorizontalDivider
import androidx.compose.material3.Icon
import androidx.compose.material3.IconButton
import androidx.compose.material3.MaterialTheme
import androidx.compose.material3.NavigationBar
import androidx.compose.material3.NavigationBarItem
import androidx.compose.material3.NavigationBarItemDefaults
import androidx.compose.material3.Scaffold
import androidx.compose.material3.Surface
import androidx.compose.material3.Text
import androidx.compose.material3.TopAppBar
import androidx.compose.material3.TopAppBarDefaults
import androidx.compose.runtime.Composable
import androidx.compose.runtime.collectAsState
import androidx.compose.runtime.getValue
import androidx.compose.runtime.rememberCoroutineScope
import androidx.compose.ui.Alignment
import androidx.compose.ui.Modifier
import androidx.compose.ui.graphics.Color
import androidx.compose.ui.unit.dp
import androidx.credentials.CredentialManager
import androidx.credentials.GetCredentialRequest
import com.google.android.libraries.identity.googleid.GetGoogleIdOption
import com.google.android.libraries.identity.googleid.GoogleIdTokenCredential
import com.whatsapppersonalai.companion.core.theme.LocalLuxuryTokens
import com.whatsapppersonalai.companion.core.theme.WhatsAppPersonalAiTheme
import com.whatsapppersonalai.companion.feature.AssistantAndVoiceScreen
import com.whatsapppersonalai.companion.feature.AuthScreen
import com.whatsapppersonalai.companion.feature.CommunicationIntelligenceScreen
import com.whatsapppersonalai.companion.feature.CompanionTab
import com.whatsapppersonalai.companion.feature.DashboardScreen
import com.whatsapppersonalai.companion.feature.MainViewModel
import com.whatsapppersonalai.companion.feature.PairingAndDeviceScreen
import com.whatsapppersonalai.companion.feature.PlannerAndAutomationScreen
import com.whatsapppersonalai.companion.feature.ThemeAndVoiceSettingsScreen
import kotlinx.coroutines.launch

class MainActivity : ComponentActivity() {
    private val viewModel: MainViewModel by viewModels()

    override fun onCreate(savedInstanceState: Bundle?) {
        super.onCreate(savedInstanceState)
        setContent {
            val state by viewModel.uiState.collectAsState()
            val scope = rememberCoroutineScope()

            WhatsAppPersonalAiTheme(
                themeId = state.selectedTheme,
                reducedMotion = state.reducedMotion,
                selectedThemeId = state.selectedThemeId,
                colorOverrides = state.mobileColorOverrides,
                customThemes = state.customThemes,
            ) {
                val user = state.user
                when {
                    user == null || !user.emailVerified -> {
                        AuthScreen(
                            unverifiedUser = user,
                            loading = state.loading,
                            errorBanner = state.errorBanner,
                            infoBanner = state.infoBanner,
                            onSignInEmail = viewModel::signInWithEmail,
                            onRegisterEmail = viewModel::registerWithEmail,
                            onGoogleSignInClick = {
                                scope.launch { launchGoogleSignIn() }
                            },
                            onSendPasswordReset = viewModel::sendPasswordReset,
                            onRefreshVerification = viewModel::refreshEmailVerification,
                            onResendVerification = viewModel::resendVerificationEmail,
                            onSignOut = viewModel::signOut,
                        )
                    }

                    state.isRevoked -> {
                        RevokedDeviceLockScreen(
                            deviceId = state.deviceId,
                            onSignOut = viewModel::signOut,
                        )
                    }

                    else -> {
                        CompanionShell(
                            state = state,
                            onSelectTab = viewModel::selectTab,
                            onOpenNotificationSettings = {
                                startActivity(Intent(Settings.ACTION_NOTIFICATION_LISTENER_SETTINGS))
                            },
                            onRequestBatteryExemption = {
                                val intent = Intent(
                                    Settings.ACTION_REQUEST_IGNORE_BATTERY_OPTIMIZATIONS,
                                    Uri.parse("package:$packageName"),
                                )
                                startActivity(intent)
                            },
                            viewModel = viewModel,
                        )
                    }
                }
            }
        }
    }

    override fun onResume() {
        super.onResume()
        viewModel.refreshPermissions()
    }

    private suspend fun launchGoogleSignIn() {
        val resId = resources.getIdentifier("default_web_client_id", "string", packageName)
        if (resId == 0) {
            return
        }
        val webClientId = getString(resId)
        if (webClientId.isBlank() || webClientId.startsWith("REPLACE_WITH")) {
            return
        }
        runCatching {
            val credentialManager = CredentialManager.create(this)
            val option = GetGoogleIdOption.Builder()
                .setFilterByAuthorizedAccounts(false)
                .setServerClientId(webClientId)
                .build()
            val request = GetCredentialRequest.Builder()
                .addCredentialOption(option)
                .build()
            val result = credentialManager.getCredential(this, request)
            val googleCred = GoogleIdTokenCredential.createFrom(result.credential.data)
            viewModel.signInWithGoogleToken(googleCred.idToken)
        }
    }
}

@OptIn(ExperimentalMaterial3Api::class)
@Composable
private fun CompanionShell(
    state: com.whatsapppersonalai.companion.feature.CompanionUiState,
    onSelectTab: (CompanionTab) -> Unit,
    onOpenNotificationSettings: () -> Unit,
    onRequestBatteryExemption: () -> Unit,
    viewModel: MainViewModel,
) {
    val luxury = LocalLuxuryTokens.current
    val navItemColors = NavigationBarItemDefaults.colors(
        selectedIconColor = luxury.accentPrimary,
        selectedTextColor = luxury.accentPrimary,
        indicatorColor = luxury.accentPrimary.copy(alpha = 0.16f),
        unselectedIconColor = luxury.textSecondary,
        unselectedTextColor = luxury.textSecondary,
    )

    Scaffold(
        containerColor = luxury.bgPrimary,
        topBar = {
            Column {
                TopAppBar(
                    colors = TopAppBarDefaults.topAppBarColors(
                        containerColor = luxury.bgSecondary,
                        titleContentColor = luxury.textPrimary,
                        actionIconContentColor = luxury.textSecondary,
                    ),
                    title = {
                        Column {
                            Text("WhatsApp Personal AI", style = MaterialTheme.typography.titleMedium)
                            Text(
                                text = state.user?.email ?: "Companion",
                                style = MaterialTheme.typography.labelMedium,
                                color = luxury.textSecondary,
                            )
                        }
                    },
                    actions = {
                        IconButton(onClick = { onSelectTab(CompanionTab.PAIRING) }) {
                            Icon(
                                imageVector = Icons.Default.PhonelinkSetup,
                                contentDescription = "Pairing & Android Device",
                                tint = if (state.activeTab == CompanionTab.PAIRING) {
                                    luxury.accentPrimary
                                } else {
                                    luxury.textSecondary
                                },
                            )
                        }
                    },
                )
                HorizontalDivider(color = luxury.borderSubtle, thickness = 1.dp)
            }
        },
        bottomBar = {
            Column {
                HorizontalDivider(color = luxury.borderSubtle, thickness = 1.dp)
                NavigationBar(
                    containerColor = luxury.bgSecondary,
                    tonalElevation = 0.dp,
                ) {
                    NavigationBarItem(
                        selected = state.activeTab == CompanionTab.DASHBOARD,
                        onClick = { onSelectTab(CompanionTab.DASHBOARD) },
                        icon = { Icon(Icons.Default.Dashboard, contentDescription = null) },
                        label = { Text("Home") },
                        colors = navItemColors,
                    )
                    NavigationBarItem(
                        selected = state.activeTab == CompanionTab.PLANNER,
                        onClick = { onSelectTab(CompanionTab.PLANNER) },
                        icon = { Icon(Icons.Default.Checklist, contentDescription = null) },
                        label = { Text("Planner") },
                        colors = navItemColors,
                    )
                    NavigationBarItem(
                        selected = state.activeTab == CompanionTab.INTELLIGENCE,
                        onClick = { onSelectTab(CompanionTab.INTELLIGENCE) },
                        icon = { Icon(Icons.Default.Inbox, contentDescription = null) },
                        label = { Text("Inbox") },
                        colors = navItemColors,
                    )
                    NavigationBarItem(
                        selected = state.activeTab == CompanionTab.ASSISTANT,
                        onClick = { onSelectTab(CompanionTab.ASSISTANT) },
                        icon = { Icon(Icons.Default.Assistant, contentDescription = null) },
                        label = { Text("AI") },
                        colors = navItemColors,
                    )
                    NavigationBarItem(
                        selected = state.activeTab == CompanionTab.SETTINGS,
                        onClick = { onSelectTab(CompanionTab.SETTINGS) },
                        icon = { Icon(Icons.Default.Settings, contentDescription = null) },
                        label = { Text("Settings") },
                        colors = navItemColors,
                    )
                }
            }
        },
    ) { innerPadding ->
        Column(
            modifier = Modifier
                .padding(innerPadding)
                .fillMaxSize()
                .background(luxury.bgPrimary),
        ) {
            if (!state.errorBanner.isNullOrBlank()) {
                Card(
                    modifier = Modifier.fillMaxWidth().padding(horizontal = 16.dp, vertical = 4.dp),
                    border = BorderStroke(1.dp, luxury.danger.copy(alpha = 0.45f)),
                    colors = CardDefaults.cardColors(containerColor = luxury.danger.copy(alpha = 0.14f)),
                ) {
                    Text(
                        text = state.errorBanner,
                        color = luxury.danger,
                        style = MaterialTheme.typography.labelMedium,
                        modifier = Modifier.padding(horizontal = 12.dp, vertical = 8.dp),
                    )
                }
            }
            if (!state.infoBanner.isNullOrBlank()) {
                Card(
                    modifier = Modifier.fillMaxWidth().padding(horizontal = 16.dp, vertical = 4.dp),
                    border = BorderStroke(1.dp, luxury.info.copy(alpha = 0.42f)),
                    colors = CardDefaults.cardColors(containerColor = luxury.info.copy(alpha = 0.13f)),
                ) {
                    Text(
                        text = state.infoBanner,
                        color = luxury.info,
                        style = MaterialTheme.typography.labelMedium,
                        modifier = Modifier.padding(horizontal = 12.dp, vertical = 8.dp),
                    )
                }
            }

            when (state.activeTab) {
                CompanionTab.DASHBOARD -> DashboardScreen(
                    state = state,
                    onSyncNow = { viewModel.syncNow() },
                    onToggleEmergencyPause = viewModel::toggleEmergencyPause,
                    onOpenPairing = { onSelectTab(CompanionTab.PAIRING) },
                    onOpenIntelligence = { onSelectTab(CompanionTab.INTELLIGENCE) },
                    onOpenPlanner = { onSelectTab(CompanionTab.PLANNER) },
                    onQuickCompleteTask = viewModel::completeTask,
                    onQuickSnoozeReminder = viewModel::snoozeReminder,
                    onExecuteApprovedReply = viewModel::executeApprovedWhatsAppReply,
                )
                CompanionTab.PLANNER -> PlannerAndAutomationScreen(
                    state = state,
                    onRefreshPlanner = viewModel::refreshPlannerState,
                    onCreateTask = viewModel::createTask,
                    onCompleteTask = viewModel::completeTask,
                    onDeleteTask = viewModel::deleteTask,
                    onCreateReminder = viewModel::createReminder,
                    onReconcileReminders = viewModel::reconcileRemindersNow,
                    onSnoozeReminder = viewModel::snoozeReminder,
                    onCompleteReminder = viewModel::completeReminder,
                    onCancelReminder = viewModel::cancelReminder,
                    onDeleteReminder = viewModel::deleteReminder,
                    onCreateAutomation = viewModel::createAutomationRule,
                    onToggleAutomation = viewModel::toggleAutomationRule,
                    onRunAutomation = viewModel::runAutomationRule,
                    onDeleteAutomation = viewModel::deleteAutomationRule,
                    onPermissionUpdated = viewModel::refreshPermissions,
                )
                CompanionTab.INTELLIGENCE -> CommunicationIntelligenceScreen(
                    state = state,
                    onAnalyzeNotifications = viewModel::analyzeCapturedNotifications,
                    onGenerateDraft = viewModel::generateSmartDraft,
                    onDraftAction = viewModel::handleSmartDraftAction,
                    onApproveAndDispatchDraft = viewModel::approveAndDispatchSmartDraft,
                    onUpdateEventStatus = viewModel::updateCommunicationEventStatus,
                    onDecideSuggestion = viewModel::decideCommunicationSuggestion,
                    onConvertSuggestion = viewModel::convertCommunicationSuggestion,
                    onGenerateSummary = { scope -> viewModel.generateCommunicationSummary(scope) },
                )
                CompanionTab.ASSISTANT -> AssistantAndVoiceScreen(
                    state = state,
                    onSendMessage = viewModel::sendAiMessage,
                    onSubmitSpeech = viewModel::normalizeAndSubmitSpeech,
                    onResolveDraft = viewModel::resolvePendingDraft,
                    onSpeakTurn = { text, lang -> viewModel.speakText(text, lang, forceSpeak = true) },
                    onPauseSpeaking = viewModel::pauseSpeaking,
                    onResumeSpeaking = viewModel::resumeSpeaking,
                    onStopSpeaking = viewModel::stopSpeaking,
                    onRepeatLastSpeech = viewModel::repeatLastSpeech,
                )
                CompanionTab.PAIRING -> PairingAndDeviceScreen(
                    state = state,
                    onSaveBackendUrl = viewModel::updateBackendUrl,
                    onPairWithCode = viewModel::pairWithCode,
                    onToggleListenerOptIn = viewModel::setListenerOptIn,
                    onOpenNotificationListenerSettings = onOpenNotificationSettings,
                    onRequestBatteryExemption = onRequestBatteryExemption,
                    onSyncNow = { viewModel.syncNow() },
                )
                CompanionTab.SETTINGS -> ThemeAndVoiceSettingsScreen(
                    state = state,
                    onSelectTheme = viewModel::selectTheme,
                    onSelectThemeId = viewModel::selectThemeById,
                    onSaveMobileColorOverrides = viewModel::saveMobileColorOverrides,
                    onResetMobileColorOverrides = viewModel::resetMobileColorOverrides,
                    onToggleReducedMotion = viewModel::setReducedMotion,
                    onSaveAiPreferences = viewModel::saveAiProviderPreferences,
                    onTestAiProvider = viewModel::testAiProviderConnection,
                    onSaveVoicePreferences = viewModel::updateVoicePreferences,
                    onPreviewVoice = { sample, engine, respLang, urduVoiceId, accent, gender, rate, pitch, deviceVoice ->
                        viewModel.speakText(
                            text = sample,
                            detectedLanguage = respLang,
                            forceSpeak = true,
                            overrideEngine = engine,
                            overrideResponseLanguage = respLang,
                            overrideUrduVoiceId = urduVoiceId,
                            overrideEnglishAccent = accent,
                            overrideVoiceGender = gender,
                            overrideSpeechRate = rate,
                            overrideSpeechPitch = pitch,
                            overrideSelectedDeviceVoice = deviceVoice,
                        )
                    },
                    onPauseSpeaking = viewModel::pauseSpeaking,
                    onResumeSpeaking = viewModel::resumeSpeaking,
                    onStopSpeaking = viewModel::stopSpeaking,
                    onRepeatLastSpeech = viewModel::repeatLastSpeech,
                    onRefreshVoiceEngines = viewModel::refreshVoiceEngines,
                    onSignOut = viewModel::signOut,
                )
            }
        }
    }
}

@Composable
private fun RevokedDeviceLockScreen(
    deviceId: String,
    onSignOut: () -> Unit,
) {
    val luxury = LocalLuxuryTokens.current
    Surface(
        modifier = Modifier.fillMaxSize(),
        color = luxury.bgPrimary,
    ) {
        Column(
            modifier = Modifier.fillMaxSize().padding(24.dp),
            verticalArrangement = Arrangement.Center,
            horizontalAlignment = Alignment.CenterHorizontally,
        ) {
            Card(
                colors = CardDefaults.cardColors(containerColor = luxury.surfaceCard),
                border = BorderStroke(1.dp, luxury.danger.copy(alpha = 0.45f)),
                modifier = Modifier.fillMaxWidth(),
            ) {
                Column(
                    modifier = Modifier.padding(24.dp),
                    verticalArrangement = Arrangement.spacedBy(12.dp),
                    horizontalAlignment = Alignment.CenterHorizontally,
                ) {
                    Icon(Icons.Default.Block, contentDescription = null, tint = luxury.danger)
                    Text("Device Access Revoked", style = MaterialTheme.typography.headlineSmall, color = luxury.textPrimary)
                    Text(
                        text = "Device $deviceId was permanently revoked from your Web Console. All WhatsApp notification listening, RemoteInput actions, and API synchronization are locked.",
                        style = MaterialTheme.typography.bodyMedium,
                        color = luxury.textSecondary,
                    )
                    Button(
                        onClick = onSignOut,
                        modifier = Modifier.fillMaxWidth(),
                        colors = ButtonDefaults.buttonColors(
                            containerColor = luxury.dangerButton,
                            contentColor = Color.White,
                        ),
                    ) {
                        Text("Sign Out & Clear Local Cache")
                    }
                }
            }
        }
    }
}

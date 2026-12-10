package com.whatsapppersonalai.companion.feature

import androidx.compose.foundation.BorderStroke
import androidx.compose.foundation.background
import androidx.compose.foundation.border
import androidx.compose.foundation.clickable
import androidx.compose.foundation.horizontalScroll
import androidx.compose.foundation.layout.Arrangement
import androidx.compose.foundation.layout.Box
import androidx.compose.foundation.layout.Column
import androidx.compose.foundation.layout.Row
import androidx.compose.foundation.layout.fillMaxHeight
import androidx.compose.foundation.layout.fillMaxSize
import androidx.compose.foundation.layout.fillMaxWidth
import androidx.compose.foundation.layout.height
import androidx.compose.foundation.layout.padding
import androidx.compose.foundation.layout.size
import androidx.compose.foundation.layout.width
import androidx.compose.foundation.rememberScrollState
import androidx.compose.foundation.shape.CircleShape
import androidx.compose.foundation.shape.RoundedCornerShape
import androidx.compose.foundation.verticalScroll
import androidx.compose.material.icons.Icons
import androidx.compose.material.icons.filled.Pause
import androidx.compose.material.icons.filled.PlayArrow
import androidx.compose.material.icons.filled.Refresh
import androidx.compose.material.icons.filled.Replay
import androidx.compose.material.icons.filled.Stop
import androidx.compose.material.icons.filled.VolumeUp
import androidx.compose.material3.Button
import androidx.compose.material3.Card
import androidx.compose.material3.CardDefaults
import androidx.compose.material3.Icon
import androidx.compose.material3.IconButton
import androidx.compose.material3.MaterialTheme
import androidx.compose.material3.OutlinedButton
import androidx.compose.material3.OutlinedTextField
import androidx.compose.material3.Slider
import androidx.compose.material3.Switch
import androidx.compose.material3.Text
import androidx.compose.runtime.Composable
import androidx.compose.runtime.getValue
import androidx.compose.runtime.mutableFloatStateOf
import androidx.compose.runtime.mutableStateOf
import androidx.compose.runtime.remember
import androidx.compose.runtime.setValue
import androidx.compose.ui.Alignment
import androidx.compose.ui.Modifier
import androidx.compose.ui.draw.clip
import androidx.compose.ui.graphics.Brush
import androidx.compose.ui.graphics.Color
import androidx.compose.ui.unit.dp
import com.whatsapppersonalai.companion.core.network.AiProviderCatalogItem
import com.whatsapppersonalai.companion.core.network.AiProviderModelItem
import com.whatsapppersonalai.companion.core.network.ExcludedPaidProviderItem
import com.whatsapppersonalai.companion.core.theme.EDITABLE_MOBILE_COLOR_KEYS
import com.whatsapppersonalai.companion.core.theme.LocalLuxuryTokens
import com.whatsapppersonalai.companion.core.theme.LuxuryThemeId
import com.whatsapppersonalai.companion.core.theme.MobileColorOverrides
import com.whatsapppersonalai.companion.core.theme.formatColorHex
import com.whatsapppersonalai.companion.core.theme.normalizeHexString
import com.whatsapppersonalai.companion.core.theme.parseHexColorOrNull
import com.whatsapppersonalai.companion.core.theme.resolveMobileThemeSpec
import com.whatsapppersonalai.companion.data.voice.RomanUrduPronunciationNormalizer
import com.whatsapppersonalai.companion.data.voice.VoiceEngineChoice
import com.whatsapppersonalai.companion.data.voice.VoicePlaybackState

private val OFFLINE_FALLBACK_AI_PROVIDERS: List<AiProviderCatalogItem> = listOf(
    AiProviderCatalogItem(
        id = "gemini",
        displayName = "Google Gemini (Free Primary)",
        configured = true,
        enabled = true,
        keyConfiguredLabel = "GEMINI_API_KEY",
        billingTier = "free-only",
        eligibilityStatus = "free_verified",
        verificationStatus = "verified",
        supportsFreeTier = true,
        starterQuotaOnly = false,
        autoRoutingEligible = true,
        pricingDisclosure = "Free Tier Only — Server-managed GEMINI_API_KEY.",
        rateLimitDisclosure = "Gemini 4 primary with Gemini 3.1/3.5 Flash-Lite free fallbacks.",
        privacyDisclosure = "First-party Google Gemini processing via server-side key only.",
        defaultModel = "gemini-4-hydrogen",
        models = listOf(
            AiProviderModelItem("gemini-4-hydrogen", "Gemini 4 Hydrogen (Primary)", 1048576, true, "Free Tier"),
            AiProviderModelItem("gemini-3.1-flash-lite", "Gemini 3.1 Flash-Lite", 1048576, true, "Free Tier"),
            AiProviderModelItem("gemini-3.5-flash-lite", "Gemini 3.5 Flash-Lite", 1048576, true, "Free Tier"),
        ),
    ),
    AiProviderCatalogItem(
        id = "groq",
        displayName = "Groq (Free Tier)",
        configured = false,
        enabled = true,
        keyConfiguredLabel = "GROQ_API_KEY",
        billingTier = "free-and-paid",
        eligibilityStatus = "not_configured",
        verificationStatus = "unverified",
        supportsFreeTier = true,
        starterQuotaOnly = false,
        autoRoutingEligible = true,
        pricingDisclosure = "Free Tier Only — $0.00 spend enforced.",
        rateLimitDisclosure = "Header-derived RPM/TPM free tier quotas.",
        privacyDisclosure = "Third-party provider using server-side GROQ_API_KEY only.",
        defaultModel = "openai/gpt-oss-20b",
        models = listOf(
            AiProviderModelItem("openai/gpt-oss-20b", "GPT-OSS 20B (Free Tier)", 131072, true, "Free Tier"),
            AiProviderModelItem("openai/gpt-oss-120b", "GPT-OSS 120B (Free Tier)", 131072, true, "Free Tier"),
            AiProviderModelItem("llama-3.3-70b-versatile", "Llama 3.3 70B Versatile", 131072, true, "Free Tier"),
            AiProviderModelItem("llama-3.1-8b-instant", "Llama 3.1 8B Instant", 131072, true, "Free Tier"),
        ),
    ),
    AiProviderCatalogItem(
        id = "sambanova",
        displayName = "SambaNova Cloud (Free Tier)",
        configured = false,
        enabled = true,
        keyConfiguredLabel = "SAMBANOVA_API_KEY",
        billingTier = "free-and-paid",
        eligibilityStatus = "not_configured",
        verificationStatus = "unverified",
        supportsFreeTier = true,
        starterQuotaOnly = false,
        autoRoutingEligible = false,
        pricingDisclosure = "Verified free developer tier only — auto-routing unlocked after Test Connection.",
        rateLimitDisclosure = "Rate limits tracked from live SambaNova response headers.",
        privacyDisclosure = "Third-party provider using server-side SAMBANOVA_API_KEY only.",
        defaultModel = "Meta-Llama-3.3-70B-Instruct",
        models = listOf(
            AiProviderModelItem("Meta-Llama-3.3-70B-Instruct", "Llama 3.3 70B Instruct", 131072, true, "Free Tier"),
            AiProviderModelItem("Meta-Llama-3.1-8B-Instruct", "Llama 3.1 8B Instruct", 131072, true, "Free Tier"),
        ),
    ),
    AiProviderCatalogItem(
        id = "cloudflare",
        displayName = "Cloudflare Workers AI (Free 10k Neurons/day)",
        configured = false,
        enabled = true,
        keyConfiguredLabel = "CLOUDFLARE_ACCOUNT_ID + CLOUDFLARE_API_TOKEN",
        billingTier = "free-and-paid",
        eligibilityStatus = "not_configured",
        verificationStatus = "unverified",
        supportsFreeTier = true,
        starterQuotaOnly = false,
        autoRoutingEligible = true,
        pricingDisclosure = "10,000 free Neurons/day UTC cap enforced.",
        rateLimitDisclosure = "Daily Neuron budget tracked separately.",
        privacyDisclosure = "Third-party provider using server-side CLOUDFLARE_* env vars only.",
        defaultModel = "@cf/meta/llama-3.1-8b-instruct-fast",
        models = listOf(
            AiProviderModelItem("@cf/meta/llama-3.1-8b-instruct-fast", "Llama 3.1 8B Fast", 128000, true, "10k Free Neurons/day"),
            AiProviderModelItem("@cf/meta/llama-3.3-70b-instruct-fp8-fast", "Llama 3.3 70B FP8 Fast", 128000, true, "10k Free Neurons/day"),
        ),
        neuronsUsedToday = 0,
        neuronsDailyLimit = 10000,
    ),
    AiProviderCatalogItem(
        id = "openrouter",
        displayName = "OpenRouter (:free only)",
        configured = false,
        enabled = true,
        keyConfiguredLabel = "OPENROUTER_API_KEY",
        billingTier = "free-and-paid",
        eligibilityStatus = "not_configured",
        verificationStatus = "unverified",
        supportsFreeTier = true,
        starterQuotaOnly = false,
        autoRoutingEligible = true,
        pricingDisclosure = "Strict :free models & openrouter/free only with live zero-cost check.",
        rateLimitDisclosure = "Header-derived free model quotas.",
        privacyDisclosure = "Third-party provider using server-side OPENROUTER_API_KEY only.",
        defaultModel = "meta-llama/llama-3.3-70b-instruct:free",
        models = listOf(
            AiProviderModelItem("meta-llama/llama-3.3-70b-instruct:free", "Llama 3.3 70B (:free)", 131072, true, "Free Tier (:free)"),
            AiProviderModelItem("openrouter/free", "OpenRouter Free Auto-Router", 131072, true, "Free Router ($0)"),
            AiProviderModelItem("qwen/qwen3-coder:free", "Qwen3 Coder (:free)", 262144, true, "Free Tier (:free)"),
        ),
    ),
)

private val OFFLINE_EXCLUDED_PAID_PROVIDERS: List<ExcludedPaidProviderItem> = listOf(
    ExcludedPaidProviderItem(
        id = "xai-grok",
        displayName = "xAI Grok",
        reason = "Paid Only — No Free Tier (Blocked under Free-Only API policy)",
    ),
)

private fun formatEligibilityLabel(status: String): String = when (status) {
    "free_verified" -> "Free Verified"
    "free_limited" -> "Free Limited"
    "starter_quota" -> "Starter Quota"
    "not_configured" -> "Not Configured"
    "unavailable" -> "Unavailable / Cooldown"
    "paid_blocked" -> "Paid Blocked"
    else -> status
}

private fun formatVerificationLabel(status: String): String = when (status) {
    "verified" -> "Verified Free"
    "starter_quota" -> "Verified Starter Quota"
    "unverified" -> "Unverified (Run Test)"
    "quota_exhausted" -> "Cooldown / Quota Limit"
    "unavailable" -> "Unavailable / Billing Blocked"
    else -> status
}

@Composable
fun ThemeAndVoiceSettingsScreen(
    state: CompanionUiState,
    onSelectTheme: (LuxuryThemeId) -> Unit,
    onSelectThemeId: (String) -> Unit = { id -> onSelectTheme(LuxuryThemeId.fromKey(id)) },
    onSaveMobileColorOverrides: (MobileColorOverrides) -> Unit = {},
    onResetMobileColorOverrides: () -> Unit = {},
    onToggleReducedMotion: (Boolean) -> Unit,
    onSaveAiPreferences: (
        aiProvider: String,
        aiModel: String,
        aiRoutingMode: String,
        allowProviderFallback: Boolean,
        disabledProviders: List<String>,
        providerPriorityOrder: List<String>,
        allowThirdPartyProviders: Boolean,
    ) -> Unit,
    onTestAiProvider: (providerId: String) -> Unit,
    onSaveVoicePreferences: (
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
    ) -> Unit,
    onPreviewVoice: (
        sampleText: String,
        engine: String,
        responseLang: String,
        urduVoiceId: String?,
        englishAccent: String,
        voiceGender: String,
        speechRate: Float,
        speechPitch: Float,
        selectedDeviceVoice: String?,
    ) -> Unit,
    onPauseSpeaking: () -> Unit,
    onResumeSpeaking: () -> Unit,
    onStopSpeaking: () -> Unit,
    onRepeatLastSpeech: () -> Unit,
    onRefreshVoiceEngines: () -> Unit,
    onSignOut: () -> Unit,
) {
    val currentStatus = state.status
    val providerCatalog = remember(state.aiProviders) {
        state.aiProviders.ifEmpty { OFFLINE_FALLBACK_AI_PROVIDERS }
    }
    val excludedPaidList = remember(state.excludedPaidProviders) {
        state.excludedPaidProviders.ifEmpty { OFFLINE_EXCLUDED_PAID_PROVIDERS }
    }
    var selectedAiProvider by remember(state.aiProvider) { mutableStateOf(state.aiProvider) }
    var selectedAiModel by remember(state.aiModel) { mutableStateOf(state.aiModel) }
    var aiRoutingMode by remember(state.aiRoutingMode) { mutableStateOf(state.aiRoutingMode) }
    var allowFallback by remember(state.allowProviderFallback) { mutableStateOf(state.allowProviderFallback) }
    var disabledProviders by remember(state.disabledProviders) { mutableStateOf(state.disabledProviders) }
    var priorityOrder by remember(state.providerPriorityOrder) { mutableStateOf(state.providerPriorityOrder) }
    var allowThirdPartyProviders by remember(state.allowThirdPartyProviders) { mutableStateOf(state.allowThirdPartyProviders) }
    var showDiagnostics by remember { mutableStateOf(false) }
    var preferredLang by remember(currentStatus) { mutableStateOf(currentStatus?.preferredLanguage ?: "auto") }
    var responseLang by remember(currentStatus) { mutableStateOf(currentStatus?.responseLanguage ?: "auto") }
    var voiceEnabled by remember(currentStatus) { mutableStateOf(currentStatus?.voiceResponsesEnabled ?: state.spokenOutputEnabled) }
    var interruptOnSpeech by remember(currentStatus) { mutableStateOf(currentStatus?.interruptOnSpeech ?: state.interruptOnSpeech) }
    var speechRate by remember(currentStatus) { mutableFloatStateOf(currentStatus?.speechRate ?: 1.0f) }
    var speechPitch by remember(currentStatus) { mutableFloatStateOf(currentStatus?.speechPitch ?: 1.0f) }

    var voiceEngine by remember(currentStatus, state.voiceEngine) {
        mutableStateOf(currentStatus?.voiceEngine ?: state.voiceEngine)
    }
    var urduVoiceId by remember(currentStatus, state.urduVoiceId) {
        mutableStateOf(currentStatus?.urduVoiceId ?: state.urduVoiceId ?: "Kore")
    }
    var englishAccent by remember(currentStatus, state.englishAccent) {
        mutableStateOf(currentStatus?.englishAccent ?: state.englishAccent)
    }
    var voiceGender by remember(currentStatus, state.voiceGender) {
        mutableStateOf(currentStatus?.voiceGender ?: state.voiceGender)
    }
    var selectedDeviceVoice by remember(currentStatus) {
        mutableStateOf(currentStatus?.selectedVoiceUri)
    }
    var previewSampleText by remember {
        mutableStateOf("Assalam-o-Alaikum, kal subah 10 baje Ali ke sath meeting hai. براہ کرم وقت پر یاد دلائیں۔")
    }

    val luxury = LocalLuxuryTokens.current
    var themeFilter by remember { mutableStateOf("all") } // all | dark | light | custom
    var showColorEditor by remember { mutableStateOf(false) }
    var confirmResetOverrides by remember { mutableStateOf(false) }
    var draftOverrides by remember(state.selectedThemeId, state.mobileColorOverrides) {
        mutableStateOf(state.mobileColorOverrides)
    }
    var hexDrafts by remember(state.selectedThemeId, state.mobileColorOverrides) {
        mutableStateOf<Map<String, String>>(emptyMap())
    }
    var hexErrors by remember(state.selectedThemeId, state.mobileColorOverrides) {
        mutableStateOf<Map<String, String?>>(emptyMap())
    }

    val previewResolved = remember(state.selectedThemeId, draftOverrides, state.customThemes) {
        resolveMobileThemeSpec(
            selectedThemeId = state.selectedThemeId,
            overrides = draftOverrides,
            customThemes = state.customThemes,
        )
    }
    val previewSpec = previewResolved.paletteSpec

    val visibleThemes = remember(themeFilter) {
        when (themeFilter) {
            "dark" -> LuxuryThemeId.entries.filter { it.isDark }
            "light" -> LuxuryThemeId.entries.filter { !it.isDark }
            "custom" -> emptyList()
            else -> LuxuryThemeId.entries
        }
    }
    val visibleCustomThemes = remember(themeFilter, state.customThemes) {
        when (themeFilter) {
            "dark" -> state.customThemes.filter { it.isDark }
            "light" -> state.customThemes.filter { !it.isDark }
            else -> state.customThemes
        }
    }

    val colorRoleLabels = remember {
        mapOf(
            "bgPrimary" to "1. Primary Background",
            "bgSecondary" to "2. Secondary Background",
            "surfaceCard" to "3. Card Surface",
            "surfaceElevated" to "4. Elevated Surface",
            "accentPrimary" to "5. Primary Accent",
            "accentSecondary" to "6. Secondary Accent",
            "borderSubtle" to "7. Border / Divider",
            "textPrimary" to "8. Text Color",
        )
    }

    val cap = state.voiceCapabilities
    val playback = state.voicePlayback

    Column(
        modifier = Modifier
            .fillMaxSize()
            .verticalScroll(rememberScrollState())
            .padding(16.dp),
        verticalArrangement = Arrangement.spacedBy(16.dp),
    ) {
        Text(
            text = "Mobile / Android Theme Studio (${LuxuryThemeId.entries.size} Presets + ${state.customThemes.size} Custom)",
            style = MaterialTheme.typography.titleMedium,
            color = luxury.textPrimary,
        )
        Text(
            text = "Independent Android Companion theme settings — edits here apply to mobile only and never overwrite your Web Console Desktop theme.",
            style = MaterialTheme.typography.labelSmall,
            color = luxury.textSecondary,
        )

        // Realistic Live Mobile Preview Card driven by active selection + live draft 8-color overrides
        Card(
            border = BorderStroke(1.2.dp, Color(previewSpec.accentPrimary).copy(alpha = 0.55f)),
            colors = CardDefaults.cardColors(containerColor = Color(previewSpec.bgSecondary)),
            modifier = Modifier.fillMaxWidth(),
        ) {
            Column(
                modifier = Modifier
                    .fillMaxWidth()
                    .padding(14.dp),
                verticalArrangement = Arrangement.spacedBy(10.dp),
            ) {
                Row(
                    modifier = Modifier.fillMaxWidth(),
                    horizontalArrangement = Arrangement.SpaceBetween,
                    verticalAlignment = Alignment.CenterVertically,
                ) {
                    Column(modifier = Modifier.weight(1f)) {
                        Text(
                            text = "Live Mobile Preview · ${previewResolved.themeName}",
                            style = MaterialTheme.typography.titleSmall,
                            color = Color(previewSpec.textPrimary),
                        )
                        Text(
                            text = if (draftOverrides.hasOverrides) {
                                "Mobile 8-color customization active (${draftOverrides.toHexMap().size} custom overrides)"
                            } else {
                                "Preset defaults active · Android Companion isolated"
                            },
                            style = MaterialTheme.typography.labelSmall,
                            color = Color(previewSpec.textSecondary),
                        )
                    }
                    Box(
                        modifier = Modifier
                            .clip(RoundedCornerShape(6.dp))
                            .background(Color(previewSpec.accentPrimary))
                            .padding(horizontal = 8.dp, vertical = 4.dp),
                    ) {
                        Text(
                            text = if (previewResolved.isDark) "Dark" else "Light",
                            style = MaterialTheme.typography.labelSmall,
                            color = Color(previewSpec.onPrimary),
                        )
                    }
                }

                Column(
                    modifier = Modifier
                        .fillMaxWidth()
                        .clip(RoundedCornerShape(12.dp))
                        .background(Color(previewSpec.bgPrimary))
                        .border(1.dp, Color(previewSpec.borderSubtle), RoundedCornerShape(12.dp))
                        .padding(10.dp),
                    verticalArrangement = Arrangement.spacedBy(8.dp),
                ) {
                    Row(
                        modifier = Modifier.fillMaxWidth(),
                        horizontalArrangement = Arrangement.SpaceBetween,
                        verticalAlignment = Alignment.CenterVertically,
                    ) {
                        Text(
                            text = "WhatsApp Personal AI",
                            style = MaterialTheme.typography.labelLarge,
                            color = Color(previewSpec.textPrimary),
                        )
                        Box(
                            modifier = Modifier
                                .clip(RoundedCornerShape(5.dp))
                                .background(Color(previewSpec.accentSecondary))
                                .padding(horizontal = 6.dp, vertical = 2.dp),
                        ) {
                            Text(
                                text = "Free AI Ready",
                                style = MaterialTheme.typography.labelSmall,
                                color = Color(previewSpec.onSecondary),
                            )
                        }
                    }

                    Row(
                        modifier = Modifier.fillMaxWidth(),
                        horizontalArrangement = Arrangement.spacedBy(8.dp),
                    ) {
                        Column(
                            modifier = Modifier
                                .weight(1f)
                                .clip(RoundedCornerShape(8.dp))
                                .background(Color(previewSpec.surfaceCard))
                                .border(1.dp, Color(previewSpec.borderSubtle), RoundedCornerShape(8.dp))
                                .padding(8.dp),
                        ) {
                            Text("Pending Tasks", style = MaterialTheme.typography.labelSmall, color = Color(previewSpec.textSecondary))
                            Text("4 Due Today", style = MaterialTheme.typography.labelLarge, color = Color(previewSpec.accentPrimary))
                        }
                        Column(
                            modifier = Modifier
                                .weight(1f)
                                .clip(RoundedCornerShape(8.dp))
                                .background(Color(previewSpec.surfaceElevated))
                                .border(1.dp, Color(previewSpec.borderSubtle), RoundedCornerShape(8.dp))
                                .padding(8.dp),
                        ) {
                            Text("Smart Drafts", style = MaterialTheme.typography.labelSmall, color = Color(previewSpec.textSecondary))
                            Text("2 Awaiting", style = MaterialTheme.typography.labelLarge, color = Color(previewSpec.accentSecondary))
                        }
                    }
                }
            }
        }

        // Toggleable 8-Color Mobile Customizer
        Card(
            border = BorderStroke(1.dp, luxury.borderSubtle),
            colors = CardDefaults.cardColors(containerColor = luxury.surfaceCard),
        ) {
            Column(
                modifier = Modifier
                    .fillMaxWidth()
                    .padding(14.dp),
                verticalArrangement = Arrangement.spacedBy(10.dp),
            ) {
                Row(
                    modifier = Modifier.fillMaxWidth(),
                    horizontalArrangement = Arrangement.SpaceBetween,
                    verticalAlignment = Alignment.CenterVertically,
                ) {
                    Column(modifier = Modifier.weight(1f)) {
                        Text(
                            text = "Customize 8 Mobile Colors",
                            style = MaterialTheme.typography.titleSmall,
                            color = luxury.textPrimary,
                        )
                        Text(
                            text = "Edit each role with validated #RRGGBB HEX codes for your Android Companion.",
                            style = MaterialTheme.typography.labelSmall,
                            color = luxury.textSecondary,
                        )
                    }
                    OutlinedButton(onClick = { showColorEditor = !showColorEditor }) {
                        Text(if (showColorEditor) "Hide" else "Customize")
                    }
                }

                if (showColorEditor) {
                    val baseSpec = resolveMobileThemeSpec(
                        selectedThemeId = state.selectedThemeId,
                        overrides = MobileColorOverrides(),
                        customThemes = state.customThemes,
                    ).paletteSpec

                    val baseMap = mapOf(
                        "bgPrimary" to baseSpec.bgPrimary,
                        "bgSecondary" to baseSpec.bgSecondary,
                        "surfaceCard" to baseSpec.surfaceCard,
                        "surfaceElevated" to baseSpec.surfaceElevated,
                        "accentPrimary" to baseSpec.accentPrimary,
                        "accentSecondary" to baseSpec.accentSecondary,
                        "borderSubtle" to baseSpec.borderSubtle,
                        "textPrimary" to baseSpec.textPrimary,
                    )

                    val quickSwatches = listOf(
                        "#08090C",
                        "#171A23",
                        "#D4B46A",
                        "#60C5FA",
                        "#3AD69C",
                        "#F3EFE6",
                    )

                    EDITABLE_MOBILE_COLOR_KEYS.forEach { key ->
                        val baseArgb = baseMap[key] ?: 0xFF171A23L
                        val effectiveArgb = draftOverrides.valueForKey(key) ?: baseArgb
                        val effectiveHex = formatColorHex(effectiveArgb)
                        val inputText = hexDrafts[key] ?: effectiveHex
                        val errorText = hexErrors[key]
                        val isOverridden = draftOverrides.valueForKey(key) != null

                        Column(
                            modifier = Modifier
                                .fillMaxWidth()
                                .clip(RoundedCornerShape(10.dp))
                                .background(luxury.surfaceElevated.copy(alpha = 0.55f))
                                .border(1.dp, luxury.borderSubtle, RoundedCornerShape(10.dp))
                                .padding(10.dp),
                            verticalArrangement = Arrangement.spacedBy(6.dp),
                        ) {
                            Row(
                                modifier = Modifier.fillMaxWidth(),
                                verticalAlignment = Alignment.CenterVertically,
                                horizontalArrangement = Arrangement.spacedBy(10.dp),
                            ) {
                                Box(
                                    modifier = Modifier
                                        .size(30.dp)
                                        .clip(CircleShape)
                                        .background(Color(effectiveArgb))
                                        .border(1.dp, luxury.borderSubtle, CircleShape),
                                )
                                Column(modifier = Modifier.weight(1f)) {
                                    Text(
                                        text = colorRoleLabels[key] ?: key,
                                        style = MaterialTheme.typography.labelLarge,
                                        color = luxury.textPrimary,
                                    )
                                    Text(
                                        text = if (isOverridden) "Custom override ($effectiveHex)" else "Preset default ($effectiveHex)",
                                        style = MaterialTheme.typography.labelSmall,
                                        color = if (isOverridden) luxury.accentPrimary else luxury.textSecondary,
                                    )
                                }
                                if (isOverridden) {
                                    OutlinedButton(
                                        onClick = {
                                            draftOverrides = draftOverrides.withKey(key, null)
                                            hexDrafts = hexDrafts - key
                                            hexErrors = hexErrors - key
                                        },
                                    ) {
                                        Text("Reset")
                                    }
                                }
                            }

                            OutlinedTextField(
                                value = inputText,
                                onValueChange = { raw ->
                                    hexDrafts = hexDrafts + (key to raw)
                                    val normalized = normalizeHexString(raw)
                                    val parsed = parseHexColorOrNull(normalized)
                                    if (normalized != null && parsed != null) {
                                        hexErrors = hexErrors - key
                                        draftOverrides = if (parsed == baseArgb) {
                                            draftOverrides.withKey(key, null)
                                        } else {
                                            draftOverrides.withKey(key, parsed)
                                        }
                                    } else {
                                        hexErrors = hexErrors + (key to "Enter valid 6-digit HEX (e.g. #D4B46A)")
                                    }
                                },
                                label = { Text("HEX (#RRGGBB)") },
                                singleLine = true,
                                isError = errorText != null,
                                modifier = Modifier.fillMaxWidth(),
                            )

                            if (errorText != null) {
                                Text(
                                    text = errorText,
                                    style = MaterialTheme.typography.labelSmall,
                                    color = luxury.danger,
                                )
                            }

                            Row(
                                modifier = Modifier.horizontalScroll(rememberScrollState()),
                                horizontalArrangement = Arrangement.spacedBy(8.dp),
                                verticalAlignment = Alignment.CenterVertically,
                            ) {
                                Text("Quick:", style = MaterialTheme.typography.labelSmall, color = luxury.textSecondary)
                                quickSwatches.forEach { hex ->
                                    val swatchArgb = parseHexColorOrNull(hex) ?: return@forEach
                                    Box(
                                        modifier = Modifier
                                            .size(22.dp)
                                            .clip(CircleShape)
                                            .background(Color(swatchArgb))
                                            .border(
                                                width = if (effectiveHex == hex) 2.dp else 1.dp,
                                                color = if (effectiveHex == hex) luxury.accentPrimary else luxury.borderSubtle,
                                                shape = CircleShape,
                                            )
                                            .clickable {
                                                hexDrafts = hexDrafts - key
                                                hexErrors = hexErrors - key
                                                draftOverrides = if (swatchArgb == baseArgb) {
                                                    draftOverrides.withKey(key, null)
                                                } else {
                                                    draftOverrides.withKey(key, swatchArgb)
                                                }
                                            },
                                    )
                                }
                            }
                        }
                    }

                    val hasHexValidationErrors = hexErrors.values.any { !it.isNullOrBlank() }
                    Row(
                        modifier = Modifier.fillMaxWidth(),
                        horizontalArrangement = Arrangement.spacedBy(8.dp),
                    ) {
                        Button(
                            onClick = { onSaveMobileColorOverrides(draftOverrides) },
                            enabled = !hasHexValidationErrors,
                            modifier = Modifier.weight(1f),
                        ) {
                            Text("Apply Mobile Colors")
                        }
                        if (draftOverrides.hasOverrides || state.mobileColorOverrides.hasOverrides) {
                            OutlinedButton(
                                onClick = { confirmResetOverrides = true },
                            ) {
                                Text("Reset All")
                            }
                        }
                    }

                    if (confirmResetOverrides) {
                        Card(
                            border = BorderStroke(1.dp, luxury.warning),
                            colors = CardDefaults.cardColors(containerColor = luxury.surfaceElevated),
                        ) {
                            Column(
                                modifier = Modifier.fillMaxWidth().padding(10.dp),
                                verticalArrangement = Arrangement.spacedBy(6.dp),
                            ) {
                                Text(
                                    text = "Reset all 8 mobile colors back to the base theme preset?",
                                    style = MaterialTheme.typography.labelMedium,
                                    color = luxury.textPrimary,
                                )
                                Row(horizontalArrangement = Arrangement.spacedBy(8.dp)) {
                                    Button(
                                        onClick = {
                                            confirmResetOverrides = false
                                            hexDrafts = emptyMap()
                                            hexErrors = emptyMap()
                                            draftOverrides = MobileColorOverrides()
                                            onResetMobileColorOverrides()
                                        },
                                    ) {
                                        Text("Confirm Reset")
                                    }
                                    OutlinedButton(onClick = { confirmResetOverrides = false }) {
                                        Text("Cancel")
                                    }
                                }
                            }
                        }
                    }
                }
            }
        }

        Row(
            modifier = Modifier.horizontalScroll(rememberScrollState()),
            horizontalArrangement = Arrangement.spacedBy(8.dp),
        ) {
            listOf(
                "all" to "All (${LuxuryThemeId.entries.size + state.customThemes.size})",
                "dark" to "Dark (${LuxuryThemeId.entries.count { it.isDark } + state.customThemes.count { it.isDark }})",
                "light" to "Light (${LuxuryThemeId.entries.count { !it.isDark } + state.customThemes.count { !it.isDark }})",
                "custom" to "Custom (${state.customThemes.size})",
            ).forEach { (key, label) ->
                if (themeFilter == key) {
                    Button(onClick = { themeFilter = key }) { Text(label) }
                } else {
                    OutlinedButton(onClick = { themeFilter = key }) { Text(label) }
                }
            }
        }

        if (visibleCustomThemes.isEmpty() && themeFilter == "custom") {
            Card(
                border = BorderStroke(1.dp, luxury.borderSubtle),
                colors = CardDefaults.cardColors(containerColor = luxury.surfaceCard),
            ) {
                Text(
                    text = "No synced custom themes yet. Save a custom preset in Theme Studio on Web Console and tap Sync to use it here.",
                    style = MaterialTheme.typography.labelMedium,
                    color = luxury.textSecondary,
                    modifier = Modifier.padding(14.dp),
                )
            }
        }

        visibleCustomThemes.forEach { preset ->
            val selected = state.selectedThemeId == preset.id
            val resolvedPreset = resolveMobileThemeSpec(
                selectedThemeId = preset.id,
                overrides = MobileColorOverrides(),
                customThemes = state.customThemes,
            )
            val spec = resolvedPreset.paletteSpec
            Card(
                modifier = Modifier
                    .fillMaxWidth()
                    .clickable {
                        confirmResetOverrides = false
                        onSelectThemeId(preset.id)
                    },
                border = if (selected) {
                    BorderStroke(1.8.dp, luxury.accentPrimary)
                } else {
                    BorderStroke(1.dp, luxury.borderSubtle)
                },
                colors = CardDefaults.cardColors(
                    containerColor = if (selected) luxury.surfaceElevated else luxury.surfaceCard,
                ),
            ) {
                Column(
                    modifier = Modifier
                        .fillMaxWidth()
                        .padding(14.dp),
                    verticalArrangement = Arrangement.spacedBy(10.dp),
                ) {
                    Row(
                        modifier = Modifier.fillMaxWidth(),
                        horizontalArrangement = Arrangement.SpaceBetween,
                        verticalAlignment = Alignment.CenterVertically,
                    ) {
                        Column(modifier = Modifier.weight(1f)) {
                            Text(
                                text = if (selected) "${preset.name} (Active)" else preset.name,
                                style = MaterialTheme.typography.titleMedium,
                                color = luxury.textPrimary,
                            )
                            Text(
                                text = "Custom Preset · Based on ${preset.baseThemeId.displayName}",
                                style = MaterialTheme.typography.labelSmall,
                                color = luxury.textSecondary,
                            )
                        }
                        Text(
                            text = if (preset.isDark) "Custom · Dark" else "Custom · Light",
                            style = MaterialTheme.typography.labelSmall,
                            color = luxury.accentPrimary,
                        )
                    }
                    Row(
                        modifier = Modifier
                            .fillMaxWidth()
                            .height(12.dp)
                            .clip(RoundedCornerShape(6.dp))
                            .border(0.8.dp, luxury.borderSubtle, RoundedCornerShape(6.dp)),
                    ) {
                        spec.paletteHexes.forEach { hex ->
                            Box(
                                modifier = Modifier
                                    .weight(1f)
                                    .fillMaxHeight()
                                    .background(Color(hex)),
                            )
                        }
                    }
                }
            }
        }

        visibleThemes.forEach { theme ->
            val selected = state.selectedThemeId == theme.storageKey
            val spec = theme.paletteSpec
            Card(
                modifier = Modifier
                    .fillMaxWidth()
                    .clickable {
                        confirmResetOverrides = false
                        onSelectThemeId(theme.storageKey)
                    },
                border = if (selected) {
                    BorderStroke(1.8.dp, luxury.accentPrimary)
                } else {
                    BorderStroke(1.dp, luxury.borderSubtle)
                },
                colors = CardDefaults.cardColors(
                    containerColor = if (selected) luxury.surfaceElevated else luxury.surfaceCard,
                ),
            ) {
                Column(
                    modifier = Modifier
                        .fillMaxWidth()
                        .padding(14.dp),
                    verticalArrangement = Arrangement.spacedBy(10.dp),
                ) {
                    Row(
                        modifier = Modifier.fillMaxWidth(),
                        verticalAlignment = Alignment.CenterVertically,
                        horizontalArrangement = Arrangement.spacedBy(12.dp),
                    ) {
                        // Multi-layer mini workspace preview (Canvas + Sidebar + Card + Elevated + Accents)
                        Row(
                            modifier = Modifier
                                .width(84.dp)
                                .height(54.dp)
                                .clip(RoundedCornerShape(10.dp))
                                .background(
                                    Brush.linearGradient(
                                        listOf(Color(spec.bgPrimary), Color(spec.bgSecondary)),
                                    ),
                                )
                                .border(1.dp, Color(spec.borderSubtle), RoundedCornerShape(10.dp)),
                        ) {
                            Column(
                                modifier = Modifier
                                    .width(22.dp)
                                    .fillMaxHeight()
                                    .background(Color(spec.bgSecondary))
                                    .padding(4.dp),
                                verticalArrangement = Arrangement.spacedBy(4.dp),
                            ) {
                                Box(
                                    modifier = Modifier
                                        .size(6.dp)
                                        .clip(CircleShape)
                                        .background(Color(spec.accentPrimary)),
                                )
                                Box(
                                    modifier = Modifier
                                        .fillMaxWidth()
                                        .height(3.dp)
                                        .clip(RoundedCornerShape(2.dp))
                                        .background(Color(spec.textSecondary).copy(alpha = 0.45f)),
                                )
                                Box(
                                    modifier = Modifier
                                        .fillMaxWidth(0.75f)
                                        .height(3.dp)
                                        .clip(RoundedCornerShape(2.dp))
                                        .background(Color(spec.textSecondary).copy(alpha = 0.35f)),
                                )
                            }
                            Column(
                                modifier = Modifier
                                    .weight(1f)
                                    .fillMaxHeight()
                                    .padding(5.dp),
                                verticalArrangement = Arrangement.SpaceBetween,
                            ) {
                                Box(
                                    modifier = Modifier
                                        .fillMaxWidth()
                                        .height(22.dp)
                                        .clip(RoundedCornerShape(5.dp))
                                        .background(Color(spec.surfaceCard))
                                        .border(0.7.dp, Color(spec.borderSubtle), RoundedCornerShape(5.dp))
                                        .padding(horizontal = 4.dp, vertical = 4.dp),
                                ) {
                                    Box(
                                        modifier = Modifier
                                            .fillMaxWidth(0.62f)
                                            .height(4.dp)
                                            .clip(RoundedCornerShape(2.dp))
                                            .background(Color(spec.textPrimary).copy(alpha = 0.85f)),
                                    )
                                }
                                Row(
                                    modifier = Modifier.fillMaxWidth(),
                                    horizontalArrangement = Arrangement.spacedBy(4.dp),
                                    verticalAlignment = Alignment.CenterVertically,
                                ) {
                                    Box(
                                        modifier = Modifier
                                            .weight(1f)
                                            .height(10.dp)
                                            .clip(RoundedCornerShape(3.dp))
                                            .background(Color(spec.surfaceElevated)),
                                    )
                                    Box(
                                        modifier = Modifier
                                            .width(14.dp)
                                            .height(10.dp)
                                            .clip(RoundedCornerShape(3.dp))
                                            .background(Color(spec.accentPrimary)),
                                    )
                                    Box(
                                        modifier = Modifier
                                            .width(10.dp)
                                            .height(10.dp)
                                            .clip(RoundedCornerShape(3.dp))
                                            .background(Color(spec.accentSecondary)),
                                    )
                                }
                            }
                        }

                        Column(modifier = Modifier.weight(1f)) {
                            Row(
                                modifier = Modifier.fillMaxWidth(),
                                horizontalArrangement = Arrangement.SpaceBetween,
                                verticalAlignment = Alignment.CenterVertically,
                            ) {
                                Text(
                                    text = if (selected) "${theme.displayName} (Active)" else theme.displayName,
                                    style = MaterialTheme.typography.titleMedium,
                                    color = luxury.textPrimary,
                                )
                                Text(
                                    text = if (theme.isDark) "Dark" else "Light",
                                    style = MaterialTheme.typography.labelSmall,
                                    color = if (theme.isDark) luxury.accentPrimary else luxury.accentSecondary,
                                )
                            }
                            Text(
                                text = theme.subtitle,
                                style = MaterialTheme.typography.labelMedium,
                                color = luxury.textSecondary,
                            )
                        }
                    }

                    // 8-color coordinated swatch strip
                    Row(
                        modifier = Modifier
                            .fillMaxWidth()
                            .height(12.dp)
                            .clip(RoundedCornerShape(6.dp))
                            .border(0.8.dp, luxury.borderSubtle, RoundedCornerShape(6.dp)),
                    ) {
                        theme.paletteHexes.forEach { hex ->
                            Box(
                                modifier = Modifier
                                    .weight(1f)
                                    .fillMaxHeight()
                                    .background(Color(hex)),
                            )
                        }
                    }
                }
            }
        }

        Card(
            border = BorderStroke(1.dp, luxury.borderSubtle),
            colors = CardDefaults.cardColors(containerColor = luxury.surfaceCard),
        ) {
            Row(
                modifier = Modifier.fillMaxWidth().padding(horizontal = 16.dp, vertical = 10.dp),
                verticalAlignment = Alignment.CenterVertically,
                horizontalArrangement = Arrangement.SpaceBetween,
            ) {
                Column(modifier = Modifier.weight(1f)) {
                    Text("Reduced Motion", style = MaterialTheme.typography.bodyMedium, color = luxury.textPrimary)
                    Text(
                        text = "Disables luxury transitions for sensitive viewing.",
                        style = MaterialTheme.typography.labelSmall,
                        color = luxury.textSecondary,
                    )
                }
                Switch(checked = state.reducedMotion, onCheckedChange = onToggleReducedMotion)
            }
        }

        Card(
            border = BorderStroke(1.dp, luxury.borderSubtle),
            colors = CardDefaults.cardColors(containerColor = luxury.surfaceCard),
        ) {
            Column(
                modifier = Modifier.padding(16.dp),
                verticalArrangement = Arrangement.spacedBy(10.dp),
            ) {
                Row(
                    modifier = Modifier.fillMaxWidth(),
                    horizontalArrangement = Arrangement.SpaceBetween,
                    verticalAlignment = Alignment.CenterVertically,
                ) {
                    Text("Free-Only Multi-Provider AI Router", style = MaterialTheme.typography.titleMedium)
                    Text(
                        text = "$0.00 Paid Spend Enforced",
                        style = MaterialTheme.typography.labelSmall,
                        color = MaterialTheme.colorScheme.primary,
                    )
                }
                Text(
                    text = "Server-managed credentials only (GEMINI_API_KEY, GROQ_API_KEY, SAMBANOVA_API_KEY, CLOUDFLARE_*, OPENROUTER_API_KEY). Paid APIs are permanently blocked and no keys are entered or stored on your phone.",
                    style = MaterialTheme.typography.labelSmall,
                    color = MaterialTheme.colorScheme.onSurfaceVariant,
                )

                Text(
                    text = "Today: ${state.aiRequestsToday} reqs · In ${state.aiEstimatedInputTokens} / Out ${state.aiEstimatedOutputTokens} tokens" +
                        (state.aiNeuronsUsedToday?.let { " · $it / ${state.aiNeuronsDailyLimit ?: 10000} Neurons" } ?: ""),
                    style = MaterialTheme.typography.labelMedium,
                    color = MaterialTheme.colorScheme.primary,
                )
                Text(
                    text = state.aiQuotaLabel,
                    style = MaterialTheme.typography.labelSmall,
                    color = MaterialTheme.colorScheme.onSurfaceVariant,
                )

                Text("Routing Mode", style = MaterialTheme.typography.labelMedium)
                Row(horizontalArrangement = Arrangement.spacedBy(8.dp)) {
                    if (aiRoutingMode == "manual") {
                        Button(onClick = { aiRoutingMode = "manual" }) { Text("Manual") }
                    } else {
                        OutlinedButton(onClick = { aiRoutingMode = "manual" }) { Text("Manual") }
                    }
                    if (aiRoutingMode == "automatic_free") {
                        Button(onClick = { aiRoutingMode = "automatic_free" }) { Text("Automatic Free") }
                    } else {
                        OutlinedButton(onClick = { aiRoutingMode = "automatic_free" }) { Text("Automatic Free") }
                    }
                }

                val orderedCatalog = remember(providerCatalog, priorityOrder) {
                    val map = providerCatalog.associateBy { it.id }
                    val ordered = priorityOrder.mapNotNull { map[it] }
                    val remaining = providerCatalog.filter { entry -> priorityOrder.none { it == entry.id } }
                    ordered + remaining
                }
                val activeProviderObj = orderedCatalog.firstOrNull { it.id == selectedAiProvider } ?: orderedCatalog.first()

                orderedCatalog.forEachIndexed { idx, provider ->
                    val isSelected = selectedAiProvider == provider.id
                    val isDisabled = disabledProviders.contains(provider.id)
                    val isTestingThis = state.testingProviderId == provider.id
                    val isThirdPartyBlocked = !allowThirdPartyProviders && provider.id != "gemini"
                    Card(
                        modifier = Modifier
                            .fillMaxWidth()
                            .clickable {
                                selectedAiProvider = provider.id
                                if (provider.models.none { it.id == selectedAiModel }) {
                                    selectedAiModel = provider.defaultModel
                                }
                            },
                        border = if (isSelected) BorderStroke(1.5.dp, MaterialTheme.colorScheme.primary) else null,
                        colors = CardDefaults.cardColors(containerColor = MaterialTheme.colorScheme.surfaceVariant),
                    ) {
                        Column(
                            modifier = Modifier.padding(12.dp),
                            verticalArrangement = Arrangement.spacedBy(6.dp),
                        ) {
                            Row(
                                modifier = Modifier.fillMaxWidth(),
                                horizontalArrangement = Arrangement.SpaceBetween,
                                verticalAlignment = Alignment.CenterVertically,
                            ) {
                                Text(
                                    text = "#${idx + 1} ${provider.displayName}",
                                    style = MaterialTheme.typography.titleSmall,
                                    modifier = Modifier.weight(1f),
                                )
                                Text(
                                    text = formatEligibilityLabel(provider.eligibilityStatus),
                                    style = MaterialTheme.typography.labelSmall,
                                    color = if (provider.configured) MaterialTheme.colorScheme.primary else MaterialTheme.colorScheme.onSurfaceVariant,
                                )
                            }
                            Text(
                                text = "Verification: ${formatVerificationLabel(provider.verificationStatus)} · Env: ${provider.keyConfiguredLabel.ifBlank { "Server Env" }} (${if (provider.configured) "Configured" else "Not Configured"})",
                                style = MaterialTheme.typography.labelSmall,
                                color = MaterialTheme.colorScheme.onSurfaceVariant,
                            )
                            Text(
                                text = "Reqs: ${provider.requestsToday} · In ${provider.estimatedInputTokens} / Out ${provider.estimatedOutputTokens} tok" +
                                    (provider.neuronsUsedToday?.let { " · $it/${provider.neuronsDailyLimit ?: 10000} Neurons" } ?: "") +
                                    if (isThirdPartyBlocked) " · Paused by Gemini-Only Privacy Setting" else "",
                                style = MaterialTheme.typography.labelSmall,
                                color = MaterialTheme.colorScheme.onSurfaceVariant,
                            )
                            Text(
                                text = "${provider.quotaLabel}. ${provider.pricingDisclosure}",
                                style = MaterialTheme.typography.labelSmall,
                                color = MaterialTheme.colorScheme.onSurfaceVariant,
                            )
                            if (!provider.cooldownUntil.isNullOrBlank()) {
                                Text(
                                    text = "Cooldown active until ${provider.cooldownUntil}${provider.cooldownReason?.let { " ($it)" } ?: ""}",
                                    style = MaterialTheme.typography.labelSmall,
                                    color = MaterialTheme.colorScheme.error,
                                )
                            } else if (!provider.rateLimitResetAt.isNullOrBlank()) {
                                Text(
                                    text = "Quota window reset: ${provider.rateLimitResetAt}",
                                    style = MaterialTheme.typography.labelSmall,
                                    color = MaterialTheme.colorScheme.onSurfaceVariant,
                                )
                            }
                            if (!provider.lastError.isNullOrBlank()) {
                                Text(
                                    text = provider.lastError,
                                    style = MaterialTheme.typography.labelSmall,
                                    color = MaterialTheme.colorScheme.error,
                                )
                            }
                            Row(
                                modifier = Modifier.fillMaxWidth(),
                                horizontalArrangement = Arrangement.SpaceBetween,
                                verticalAlignment = Alignment.CenterVertically,
                            ) {
                                Row(verticalAlignment = Alignment.CenterVertically, horizontalArrangement = Arrangement.spacedBy(6.dp)) {
                                    Switch(
                                        checked = !isDisabled,
                                        onCheckedChange = { enabledNow ->
                                            disabledProviders = if (enabledNow) {
                                                disabledProviders.filterNot { it == provider.id }
                                            } else {
                                                (disabledProviders + provider.id).distinct()
                                            }
                                        },
                                    )
                                    Text(if (!isDisabled) "Enabled" else "Disabled", style = MaterialTheme.typography.labelSmall)
                                }
                                Row(horizontalArrangement = Arrangement.spacedBy(6.dp)) {
                                    OutlinedButton(
                                        enabled = idx > 0,
                                        onClick = {
                                            val list = orderedCatalog.map { it.id }.toMutableList()
                                            if (idx > 0) {
                                                val tmp = list[idx - 1]
                                                list[idx - 1] = list[idx]
                                                list[idx] = tmp
                                                priorityOrder = list
                                            }
                                        },
                                    ) {
                                        Text("Up")
                                    }
                                    OutlinedButton(
                                        enabled = idx < orderedCatalog.lastIndex,
                                        onClick = {
                                            val list = orderedCatalog.map { it.id }.toMutableList()
                                            if (idx < list.lastIndex) {
                                                val tmp = list[idx + 1]
                                                list[idx + 1] = list[idx]
                                                list[idx] = tmp
                                                priorityOrder = list
                                            }
                                        },
                                    ) {
                                        Text("Down")
                                    }
                                }
                            }
                            OutlinedButton(
                                onClick = { onTestAiProvider(provider.id) },
                                enabled = state.testingProviderId == null,
                                modifier = Modifier.fillMaxWidth(),
                            ) {
                                Text(if (isTestingThis) "Testing & Verifying Free Access..." else "Test & Verify Free Access")
                            }
                        }
                    }
                }

                if (!state.providerTestNotice.isNullOrBlank()) {
                    Text(
                        text = state.providerTestNotice,
                        style = MaterialTheme.typography.labelSmall,
                        color = MaterialTheme.colorScheme.primary,
                    )
                }

                Text("Free Model (${selectedAiModel})", style = MaterialTheme.typography.labelMedium)
                Row(
                    modifier = Modifier.horizontalScroll(rememberScrollState()),
                    horizontalArrangement = Arrangement.spacedBy(6.dp),
                ) {
                    activeProviderObj.models.forEach { m ->
                        val active = selectedAiModel == m.id
                        if (active) {
                            Button(onClick = { selectedAiModel = m.id }) { Text(m.label) }
                        } else {
                            OutlinedButton(onClick = { selectedAiModel = m.id }) { Text(m.label) }
                        }
                    }
                }

                Row(
                    modifier = Modifier.fillMaxWidth(),
                    verticalAlignment = Alignment.CenterVertically,
                    horizontalArrangement = Arrangement.SpaceBetween,
                ) {
                    Column(modifier = Modifier.weight(1f).padding(end = 8.dp)) {
                        Text("Allow Fallback Across Free Providers", style = MaterialTheme.typography.bodyMedium)
                        Text(
                            text = "Switches only to another configured free tier following your #1–#5 priority order when quota or rate limits hit.",
                            style = MaterialTheme.typography.labelSmall,
                            color = MaterialTheme.colorScheme.onSurfaceVariant,
                        )
                    }
                    Switch(checked = allowFallback, onCheckedChange = { allowFallback = it })
                }

                Row(
                    modifier = Modifier.fillMaxWidth(),
                    verticalAlignment = Alignment.CenterVertically,
                    horizontalArrangement = Arrangement.SpaceBetween,
                ) {
                    Column(modifier = Modifier.weight(1f).padding(end = 8.dp)) {
                        Text("Allow Third-Party Free AI Providers", style = MaterialTheme.typography.bodyMedium)
                        Text(
                            text = "When disabled, Groq, SambaNova, Cloudflare, and OpenRouter are blocked so prompts remain restricted to first-party Google Gemini only.",
                            style = MaterialTheme.typography.labelSmall,
                            color = MaterialTheme.colorScheme.onSurfaceVariant,
                        )
                    }
                    Switch(checked = allowThirdPartyProviders, onCheckedChange = { allowThirdPartyProviders = it })
                }

                Card(colors = CardDefaults.cardColors(containerColor = MaterialTheme.colorScheme.surfaceVariant)) {
                    Column(
                        modifier = Modifier.fillMaxWidth().padding(10.dp),
                        verticalArrangement = Arrangement.spacedBy(4.dp),
                    ) {
                        Text("Excluded Paid Providers (Blocked)", style = MaterialTheme.typography.labelMedium)
                        excludedPaidList.forEach { ex ->
                            Text(
                                text = "• ${ex.displayName}: ${ex.reason}",
                                style = MaterialTheme.typography.labelSmall,
                                color = MaterialTheme.colorScheme.error,
                            )
                        }
                    }
                }

                OutlinedButton(
                    onClick = { showDiagnostics = !showDiagnostics },
                    modifier = Modifier.fillMaxWidth(),
                ) {
                    Text(
                        if (showDiagnostics) {
                            "Hide AI Routing Diagnostics (${state.diagnosticLogs.size})"
                        } else {
                            "Show AI Routing Diagnostics (${state.diagnosticLogs.size})"
                        },
                    )
                }

                if (showDiagnostics) {
                    Card(colors = CardDefaults.cardColors(containerColor = MaterialTheme.colorScheme.surfaceVariant)) {
                        Column(
                            modifier = Modifier.fillMaxWidth().padding(10.dp),
                            verticalArrangement = Arrangement.spacedBy(6.dp),
                        ) {
                            Text("Recent AI Routing Decisions (No Secrets)", style = MaterialTheme.typography.labelMedium)
                            if (state.diagnosticLogs.isEmpty()) {
                                Text(
                                    text = "No routing diagnostic events recorded yet.",
                                    style = MaterialTheme.typography.labelSmall,
                                    color = MaterialTheme.colorScheme.onSurfaceVariant,
                                )
                            } else {
                                state.diagnosticLogs.take(10).forEach { log ->
                                    Text(
                                        text = "${log.providerId} (${log.model}) · ${log.outcome}" +
                                            (log.latencyMs?.let { " · ${it}ms" } ?: "") +
                                            " — ${log.reason}",
                                        style = MaterialTheme.typography.labelSmall,
                                        color = if (log.outcome == "success") {
                                            MaterialTheme.colorScheme.primary
                                        } else {
                                            MaterialTheme.colorScheme.onSurfaceVariant
                                        },
                                    )
                                }
                            }
                        }
                    }
                }

                Button(
                    onClick = {
                        onSaveAiPreferences(
                            selectedAiProvider,
                            selectedAiModel,
                            aiRoutingMode,
                            allowFallback,
                            disabledProviders,
                            priorityOrder,
                            allowThirdPartyProviders,
                        )
                    },
                    modifier = Modifier.fillMaxWidth(),
                ) {
                    Text("Save & Sync Free AI Settings")
                }
            }
        }

        Card(colors = CardDefaults.cardColors(containerColor = MaterialTheme.colorScheme.surface)) {
            Column(
                modifier = Modifier.padding(16.dp),
                verticalArrangement = Arrangement.spacedBy(12.dp),
            ) {
                Row(
                    modifier = Modifier.fillMaxWidth(),
                    horizontalArrangement = Arrangement.SpaceBetween,
                    verticalAlignment = Alignment.CenterVertically,
                ) {
                    Column(modifier = Modifier.weight(1f)) {
                        Text("Urdu & Multilingual Voice Engine", style = MaterialTheme.typography.titleMedium)
                        Text(
                            text = "Playback state: ${playback.state.label}" +
                                (playback.activeVoiceLabel?.let { " · $it" } ?: ""),
                            style = MaterialTheme.typography.labelSmall,
                            color = MaterialTheme.colorScheme.primary,
                        )
                    }
                    IconButton(onClick = onRefreshVoiceEngines) {
                        Icon(Icons.Default.Refresh, contentDescription = "Refresh TTS capabilities")
                    }
                }

                // Honest ur-PK / local TTS availability disclosure card
                Card(colors = CardDefaults.cardColors(containerColor = MaterialTheme.colorScheme.surfaceVariant)) {
                    Column(
                        modifier = Modifier.fillMaxWidth().padding(12.dp),
                        verticalArrangement = Arrangement.spacedBy(4.dp),
                    ) {
                        Text(
                            text = if (cap.hasPakistaniUrduVoice) {
                                "Pakistani Urdu (ur-PK) native voice detected locally."
                            } else if (cap.hasAnyUrduVoice) {
                                "Generic Urdu voice detected locally (ur-PK not installed)."
                            } else {
                                "Local ur-PK / Urdu OS voice NOT installed on this Android device."
                            },
                            style = MaterialTheme.typography.labelMedium,
                            color = if (cap.hasPakistaniUrduVoice) {
                                MaterialTheme.colorScheme.primary
                            } else {
                                MaterialTheme.colorScheme.error
                            },
                        )
                        if (!cap.warningMessage.isNullOrBlank()) {
                            Text(
                                text = cap.warningMessage,
                                style = MaterialTheme.typography.labelSmall,
                                color = MaterialTheme.colorScheme.onSurfaceVariant,
                            )
                        }
                        Text(
                            text = if (state.cloudTtsAvailable) {
                                "Gemini Cloud TTS (gemini-3.8-flash-lite-tts): Available (${state.cloudVoiceCatalog.size} cloud voices verified)."
                            } else {
                                "Gemini Cloud TTS: Offline or unconfigured."
                            },
                            style = MaterialTheme.typography.labelSmall,
                            color = MaterialTheme.colorScheme.onSurfaceVariant,
                        )
                        if (state.pakistaniUrduAccentNote.isNotBlank()) {
                            Text(
                                text = state.pakistaniUrduAccentNote,
                                style = MaterialTheme.typography.labelSmall,
                                color = MaterialTheme.colorScheme.onSurfaceVariant,
                            )
                        }
                    }
                }

                // 1 & 2. Input & Output Language
                Text("1. Input Speech Language ($preferredLang)", style = MaterialTheme.typography.labelMedium)
                Row(
                    modifier = Modifier.horizontalScroll(rememberScrollState()),
                    horizontalArrangement = Arrangement.spacedBy(6.dp),
                ) {
                    listOf("auto", "en", "roman-ur", "ur").forEach { code ->
                        val active = preferredLang == code
                        if (active) {
                            Button(onClick = { preferredLang = code }) { Text(code) }
                        } else {
                            OutlinedButton(onClick = { preferredLang = code }) { Text(code) }
                        }
                    }
                }

                Text("2. Output Response Language ($responseLang)", style = MaterialTheme.typography.labelMedium)
                Row(
                    modifier = Modifier.horizontalScroll(rememberScrollState()),
                    horizontalArrangement = Arrangement.spacedBy(6.dp),
                ) {
                    listOf("auto", "en", "roman-ur", "ur").forEach { code ->
                        val active = responseLang == code
                        if (active) {
                            Button(onClick = { responseLang = code }) { Text(code) }
                        } else {
                            OutlinedButton(onClick = { responseLang = code }) { Text(code) }
                        }
                    }
                }

                // 3. Engine Selector
                Text("3. Speech Synthesis Engine", style = MaterialTheme.typography.labelMedium)
                Row(
                    modifier = Modifier.horizontalScroll(rememberScrollState()),
                    horizontalArrangement = Arrangement.spacedBy(6.dp),
                ) {
                    VoiceEngineChoice.entries.forEach { choice ->
                        val active = voiceEngine == choice.storageKey
                        if (active) {
                            Button(onClick = { voiceEngine = choice.storageKey }) { Text(choice.displayName) }
                        } else {
                            OutlinedButton(onClick = { voiceEngine = choice.storageKey }) { Text(choice.displayName) }
                        }
                    }
                }

                // 4. Urdu Voice Selection (Verified Cloud Catalog)
                Text("4. Verified Cloud Voice (Urdu / Bilingual)", style = MaterialTheme.typography.labelMedium)
                val filteredCloud = state.cloudVoiceCatalog.filter {
                    voiceGender == "any" || it.gender == voiceGender
                }
                if (filteredCloud.isEmpty()) {
                    Text(
                        text = "Sync with backend to load verified Gemini Cloud voices.",
                        style = MaterialTheme.typography.labelSmall,
                        color = MaterialTheme.colorScheme.onSurfaceVariant,
                    )
                } else {
                    Column(verticalArrangement = Arrangement.spacedBy(6.dp)) {
                        filteredCloud.forEach { cv ->
                            val active = urduVoiceId == cv.id
                            Card(
                                modifier = Modifier
                                    .fillMaxWidth()
                                    .clickable { urduVoiceId = cv.id },
                                border = if (active) BorderStroke(1.5.dp, MaterialTheme.colorScheme.primary) else null,
                                colors = CardDefaults.cardColors(
                                    containerColor = MaterialTheme.colorScheme.surfaceVariant,
                                ),
                            ) {
                                Column(modifier = Modifier.padding(10.dp)) {
                                    Text(cv.label, style = MaterialTheme.typography.labelLarge)
                                    Text(
                                        text = cv.accentDisclosure,
                                        style = MaterialTheme.typography.labelSmall,
                                        color = MaterialTheme.colorScheme.onSurfaceVariant,
                                    )
                                }
                            }
                        }
                    }
                }

                // 5. Verified Local Android Device Voices
                Text(
                    text = "5. Verified Device Native Voices (${cap.verifiedVoices.size} en/ur detected)",
                    style = MaterialTheme.typography.labelMedium,
                )
                if (cap.verifiedVoices.isEmpty()) {
                    Text(
                        text = "No native English/Urdu voices exposed yet by OS TTS service.",
                        style = MaterialTheme.typography.labelSmall,
                        color = MaterialTheme.colorScheme.onSurfaceVariant,
                    )
                } else {
                    Row(
                        modifier = Modifier.horizontalScroll(rememberScrollState()),
                        horizontalArrangement = Arrangement.spacedBy(6.dp),
                    ) {
                        val autoSelected = selectedDeviceVoice == null
                        if (autoSelected) {
                            Button(onClick = { selectedDeviceVoice = null }) { Text("Auto Match") }
                        } else {
                            OutlinedButton(onClick = { selectedDeviceVoice = null }) { Text("Auto Match") }
                        }
                        cap.verifiedVoices.take(8).forEach { dv ->
                            val active = selectedDeviceVoice == dv.name
                            val label = "${dv.localeTag}${if (dv.isPakistaniUrdu) " (PK)" else ""}"
                            if (active) {
                                Button(onClick = { selectedDeviceVoice = dv.name }) { Text(label) }
                            } else {
                                OutlinedButton(onClick = { selectedDeviceVoice = dv.name }) { Text(label) }
                            }
                        }
                    }
                }

                // 6. English Accent + 7. Gender Filter
                Text("6. English Accent ($englishAccent)", style = MaterialTheme.typography.labelMedium)
                Row(horizontalArrangement = Arrangement.spacedBy(6.dp)) {
                    listOf("auto" to "Auto", "en-US" to "US", "en-GB" to "UK").forEach { (key, label) ->
                        if (englishAccent == key) {
                            Button(onClick = { englishAccent = key }) { Text(label) }
                        } else {
                            OutlinedButton(onClick = { englishAccent = key }) { Text(label) }
                        }
                    }
                }

                Text("7. Voice Gender Filter ($voiceGender)", style = MaterialTheme.typography.labelMedium)
                Row(horizontalArrangement = Arrangement.spacedBy(6.dp)) {
                    listOf("any" to "Any", "female" to "Female", "male" to "Male").forEach { (key, label) ->
                        if (voiceGender == key) {
                            Button(onClick = { voiceGender = key }) { Text(label) }
                        } else {
                            OutlinedButton(onClick = { voiceGender = key }) { Text(label) }
                        }
                    }
                }

                // 8 & 9. Speed & Pitch Sliders
                Text("8. Speech Speed: ${"%.2f".format(speechRate)}x", style = MaterialTheme.typography.labelMedium)
                Slider(value = speechRate, onValueChange = { speechRate = it }, valueRange = 0.7f..1.5f)

                Text("9. Speech Pitch (Device Native): ${"%.2f".format(speechPitch)}", style = MaterialTheme.typography.labelMedium)
                Slider(value = speechPitch, onValueChange = { speechPitch = it }, valueRange = 0.7f..1.4f)

                // 10 & 11. Auto-play & Interrupt Toggles
                Row(
                    modifier = Modifier.fillMaxWidth(),
                    verticalAlignment = Alignment.CenterVertically,
                    horizontalArrangement = Arrangement.SpaceBetween,
                ) {
                    Text("10. Auto-Play Spoken Responses", style = MaterialTheme.typography.bodyMedium)
                    Switch(checked = voiceEnabled, onCheckedChange = { voiceEnabled = it })
                }

                Row(
                    modifier = Modifier.fillMaxWidth(),
                    verticalAlignment = Alignment.CenterVertically,
                    horizontalArrangement = Arrangement.SpaceBetween,
                ) {
                    Text("11. Interrupt Audio When Speaking", style = MaterialTheme.typography.bodyMedium)
                    Switch(checked = interruptOnSpeech, onCheckedChange = { interruptOnSpeech = it })
                }

                // 12, 13, 14. Voice Preview + Pause/Resume/Stop/Repeat
                OutlinedTextField(
                    value = previewSampleText,
                    onValueChange = { previewSampleText = it },
                    label = { Text("Voice Test Sample (Urdu / Roman Urdu / English)") },
                    modifier = Modifier.fillMaxWidth(),
                )

                val normalizedSpeechPreview = remember(previewSampleText) {
                    RomanUrduPronunciationNormalizer.prepareSpeechTextForTts(previewSampleText)
                }
                Card(colors = CardDefaults.cardColors(containerColor = MaterialTheme.colorScheme.surfaceVariant)) {
                    Column(
                        modifier = Modifier.fillMaxWidth().padding(10.dp),
                        verticalArrangement = Arrangement.spacedBy(2.dp),
                    ) {
                        Text(
                            text = "Normalized Spoken Text Sent to TTS Engine (UI display unchanged):",
                            style = MaterialTheme.typography.labelSmall,
                            color = MaterialTheme.colorScheme.primary,
                        )
                        Text(
                            text = normalizedSpeechPreview.ifBlank { "(empty)" },
                            style = MaterialTheme.typography.bodySmall,
                            color = MaterialTheme.colorScheme.onSurfaceVariant,
                        )
                    }
                }

                Row(
                    modifier = Modifier.fillMaxWidth(),
                    horizontalArrangement = Arrangement.spacedBy(8.dp),
                    verticalAlignment = Alignment.CenterVertically,
                ) {
                    Button(
                        onClick = {
                            onPreviewVoice(
                                previewSampleText,
                                voiceEngine,
                                responseLang,
                                urduVoiceId,
                                englishAccent,
                                voiceGender,
                                speechRate,
                                speechPitch,
                                selectedDeviceVoice,
                            )
                        },
                        enabled = previewSampleText.isNotBlank() && playback.state != VoicePlaybackState.LOADING,
                    ) {
                        Icon(Icons.Default.VolumeUp, contentDescription = null)
                        Text("  Preview Voice")
                    }

                    if (playback.state == VoicePlaybackState.PLAYING) {
                        OutlinedButton(onClick = onPauseSpeaking) {
                            Icon(Icons.Default.Pause, contentDescription = null)
                            Text(" Pause")
                        }
                    } else if (playback.state == VoicePlaybackState.PAUSED) {
                        OutlinedButton(onClick = onResumeSpeaking) {
                            Icon(Icons.Default.PlayArrow, contentDescription = null)
                            Text(" Resume")
                        }
                    }

                    if (playback.state == VoicePlaybackState.PLAYING ||
                        playback.state == VoicePlaybackState.PAUSED ||
                        playback.state == VoicePlaybackState.LOADING
                    ) {
                        IconButton(onClick = onStopSpeaking) {
                            Icon(Icons.Default.Stop, contentDescription = "Stop")
                        }
                    }

                    if (playback.canRepeat) {
                        IconButton(onClick = onRepeatLastSpeech) {
                            Icon(Icons.Default.Replay, contentDescription = "Repeat")
                        }
                    }
                }

                if (!playback.lastError.isNullOrBlank()) {
                    Text(
                        text = playback.lastError,
                        style = MaterialTheme.typography.labelSmall,
                        color = MaterialTheme.colorScheme.error,
                    )
                }

                Button(
                    onClick = {
                        onSaveVoicePreferences(
                            preferredLang,
                            responseLang,
                            voiceEnabled,
                            speechRate,
                            speechPitch,
                            selectedDeviceVoice,
                            interruptOnSpeech,
                            voiceEngine,
                            urduVoiceId,
                            englishAccent,
                            voiceGender,
                        )
                    },
                    modifier = Modifier.fillMaxWidth(),
                ) {
                    Text("Save & Sync Voice Preferences")
                }
            }
        }

        OutlinedButton(
            onClick = onSignOut,
            modifier = Modifier.fillMaxWidth(),
        ) {
            Text("Sign Out & Clear Device Session")
        }
    }
}

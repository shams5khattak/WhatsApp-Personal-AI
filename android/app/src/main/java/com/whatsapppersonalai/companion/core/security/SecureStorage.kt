package com.whatsapppersonalai.companion.core.security

import android.content.Context
import android.content.SharedPreferences
import androidx.security.crypto.EncryptedSharedPreferences
import androidx.security.crypto.MasterKey
import com.whatsapppersonalai.companion.BuildConfig
import com.whatsapppersonalai.companion.core.theme.CustomMobileThemePreset
import com.whatsapppersonalai.companion.core.theme.LuxuryThemeId
import com.whatsapppersonalai.companion.core.theme.MobileColorOverrides
import java.net.URI
import java.util.UUID

/**
 * Abstraction over EncryptedSharedPreferences so unit tests can run on the JVM without Keystore.
 */
interface KeyValueVault {
    fun getString(key: String, defaultValue: String? = null): String?
    fun putString(key: String, value: String?)
    fun getBoolean(key: String, defaultValue: Boolean = false): Boolean
    fun putBoolean(key: String, value: Boolean)
    fun remove(key: String)
    fun clear()
}

class EncryptedSharedPreferencesVault(context: Context) : KeyValueVault {
    private val prefs: SharedPreferences

    init {
        val masterKey = MasterKey.Builder(context.applicationContext)
            .setKeyScheme(MasterKey.KeyScheme.AES256_GCM)
            .build()
        prefs = EncryptedSharedPreferences.create(
            context.applicationContext,
            "wpa_companion_secure_vault",
            masterKey,
            EncryptedSharedPreferences.PrefKeyEncryptionScheme.AES256_SIV,
            EncryptedSharedPreferences.PrefValueEncryptionScheme.AES256_GCM,
        )
    }

    override fun getString(key: String, defaultValue: String?): String? =
        prefs.getString(key, defaultValue)

    override fun putString(key: String, value: String?) {
        prefs.edit().apply {
            if (value == null) remove(key) else putString(key, value)
        }.apply()
    }

    override fun getBoolean(key: String, defaultValue: Boolean): Boolean =
        prefs.getBoolean(key, defaultValue)

    override fun putBoolean(key: String, value: Boolean) {
        prefs.edit().putBoolean(key, value).apply()
    }

    override fun remove(key: String) {
        prefs.edit().remove(key).apply()
    }

    override fun clear() {
        prefs.edit().clear().apply()
    }
}

/**
 * Stores strictly non-secret companion configuration and authorization flags.
 * Never stores Gemini API keys or Firebase Admin service-account credentials.
 */
class CompanionVault(private val vault: KeyValueVault) {
    fun getOrCreateDeviceId(): String {
        val existing = vault.getString(KEY_DEVICE_ID)
        if (!existing.isNullOrBlank()) return existing
        val generated = "and_${UUID.randomUUID().toString().replace("-", "").take(20)}"
        vault.putString(KEY_DEVICE_ID, generated)
        return generated
    }

    fun getBackendUrl(): String {
        val saved = vault.getString(KEY_BACKEND_URL)?.trim()?.trimEnd('/')
        if (!saved.isNullOrBlank()) {
            if (isAllowedBackendUrl(saved)) return saved
            vault.remove(KEY_BACKEND_URL)
        }
        return BuildConfig.DEFAULT_BACKEND_URL.trim().trimEnd()
    }

    fun setBackendUrl(url: String) {
        val clean = url.trim().trimEnd('/')
        require(isAllowedBackendUrl(clean)) {
            "Backend URL must be a valid HTTPS origin (or http://10.0.2.2 for local Android emulator testing)."
        }
        vault.putString(KEY_BACKEND_URL, clean)
    }

    private fun isAllowedBackendUrl(url: String): Boolean {
        if (url.isBlank()) return false
        val parsed = runCatching { URI(url) }.getOrNull() ?: return false
        val isSecureHttps = parsed.scheme.equals("https", ignoreCase = true) &&
            !parsed.host.isNullOrBlank() && parsed.userInfo == null
        val isLocalEmulator = parsed.scheme.equals("http", ignoreCase = true) &&
            parsed.host == "10.0.2.2" && parsed.userInfo == null
        val isProtectedAiStudioPreview = parsed.host.equals(
            "ais-dev-64boqlv3wgjqlmnoty5v62-235028579549.asia-southeast1.run.app",
            ignoreCase = true,
        )
        return !isProtectedAiStudioPreview && (isSecureHttps || isLocalEmulator) &&
            parsed.rawQuery == null && parsed.rawFragment == null &&
            parsed.rawPath.orEmpty().let { it.isEmpty() || it == "/" }
    }

    fun getDeviceNickname(): String =
        vault.getString(KEY_DEVICE_NICKNAME)?.takeIf { it.isNotBlank() } ?: "My Android Companion"

    fun setDeviceNickname(nickname: String) {
        vault.putString(KEY_DEVICE_NICKNAME, nickname.trim().take(60))
    }

    fun isPaired(): Boolean = vault.getBoolean(KEY_IS_PAIRED, false)

    fun setPaired(paired: Boolean) {
        vault.putBoolean(KEY_IS_PAIRED, paired)
    }

    fun isDeviceRevoked(): Boolean = vault.getBoolean(KEY_IS_REVOKED, false)

    fun setDeviceRevoked(revoked: Boolean) {
        vault.putBoolean(KEY_IS_REVOKED, revoked)
        if (revoked) {
            vault.putBoolean(KEY_LISTENER_OPT_IN, false)
        }
    }

    fun isListenerOptInEnabled(): Boolean =
        !isDeviceRevoked() && vault.getBoolean(KEY_LISTENER_OPT_IN, false)

    fun setListenerOptInEnabled(enabled: Boolean) {
        vault.putBoolean(KEY_LISTENER_OPT_IN, enabled && !isDeviceRevoked())
    }

    fun isEmergencyPauseCached(): Boolean = vault.getBoolean(KEY_EMERGENCY_PAUSE, false)

    fun setEmergencyPauseCached(paused: Boolean) {
        vault.putBoolean(KEY_EMERGENCY_PAUSE, paused)
    }

    fun getTheme(): LuxuryThemeId = LuxuryThemeId.fromKey(getMobileSelectedThemeId())

    fun setTheme(themeId: LuxuryThemeId) {
        setMobileSelectedThemeId(themeId.storageKey)
    }

    fun getMobileSelectedThemeId(): String {
        val dedicated = vault.getString(KEY_MOBILE_SELECTED_THEME_ID)?.trim()
        if (!dedicated.isNullOrEmpty()) return dedicated
        val legacy = vault.getString(KEY_THEME_ID)?.trim()
        if (!legacy.isNullOrEmpty()) {
            val migrated = LuxuryThemeId.fromKey(legacy).storageKey
            vault.putString(KEY_MOBILE_SELECTED_THEME_ID, migrated)
            return migrated
        }
        return LuxuryThemeId.LUXURY_OBSIDIAN.storageKey
    }

    fun setMobileSelectedThemeId(themeId: String) {
        val clean = themeId.trim().ifEmpty { LuxuryThemeId.LUXURY_OBSIDIAN.storageKey }
        vault.putString(KEY_MOBILE_SELECTED_THEME_ID, clean)
        val builtIn = LuxuryThemeId.entries.firstOrNull { it.storageKey == clean }
        if (builtIn != null) {
            vault.putString(KEY_THEME_ID, builtIn.storageKey)
        }
    }

    fun getMobileColorOverrides(): MobileColorOverrides =
        MobileColorOverrides.fromJsonString(vault.getString(KEY_MOBILE_COLOR_OVERRIDES))

    fun setMobileColorOverrides(overrides: MobileColorOverrides) {
        if (!overrides.hasOverrides) {
            vault.remove(KEY_MOBILE_COLOR_OVERRIDES)
        } else {
            vault.putString(KEY_MOBILE_COLOR_OVERRIDES, overrides.toJsonString())
        }
    }

    fun getMobileCustomThemes(): List<CustomMobileThemePreset> =
        CustomMobileThemePreset.listFromJsonString(vault.getString(KEY_MOBILE_CUSTOM_THEMES))

    fun setMobileCustomThemes(presets: List<CustomMobileThemePreset>) {
        if (presets.isEmpty()) {
            vault.remove(KEY_MOBILE_CUSTOM_THEMES)
        } else {
            vault.putString(KEY_MOBILE_CUSTOM_THEMES, CustomMobileThemePreset.listToJsonString(presets))
        }
    }

    fun getMobileThemeUpdatedAt(): String? =
        vault.getString(KEY_MOBILE_THEME_UPDATED_AT)?.takeIf { it.isNotBlank() }

    fun setMobileThemeUpdatedAt(isoTimestamp: String?) {
        vault.putString(KEY_MOBILE_THEME_UPDATED_AT, isoTimestamp?.takeIf { it.isNotBlank() })
    }

    fun isReducedMotion(): Boolean = vault.getBoolean(KEY_REDUCED_MOTION, false)

    fun setReducedMotion(enabled: Boolean) {
        vault.putBoolean(KEY_REDUCED_MOTION, enabled)
    }

    fun getBoundUid(): String? = vault.getString(KEY_BOUND_UID)

    fun setBoundUid(uid: String?) {
        vault.putString(KEY_BOUND_UID, uid)
    }

    fun getVoiceEngine(): String = vault.getString(KEY_VOICE_ENGINE) ?: "auto"

    fun setVoiceEngine(engine: String) {
        vault.putString(KEY_VOICE_ENGINE, engine)
    }

    fun getUrduVoiceId(): String? = vault.getString(KEY_URDU_VOICE_ID)

    fun setUrduVoiceId(voiceId: String?) {
        vault.putString(KEY_URDU_VOICE_ID, voiceId)
    }

    fun getEnglishAccent(): String = vault.getString(KEY_ENGLISH_ACCENT) ?: "auto"

    fun setEnglishAccent(accent: String) {
        vault.putString(KEY_ENGLISH_ACCENT, accent)
    }

    fun getVoiceGender(): String = vault.getString(KEY_VOICE_GENDER) ?: "any"

    fun setVoiceGender(gender: String) {
        vault.putString(KEY_VOICE_GENDER, gender)
    }

    fun getAiProvider(): String {
        val raw = vault.getString(KEY_AI_PROVIDER)?.trim()?.lowercase()
        return if (raw != null && ALLOWED_PROVIDERS.contains(raw)) raw else "gemini"
    }

    fun setAiProvider(providerId: String) {
        val clean = providerId.trim().lowercase()
        vault.putString(KEY_AI_PROVIDER, if (ALLOWED_PROVIDERS.contains(clean)) clean else "gemini")
    }

    fun getAiModel(): String =
        vault.getString(KEY_AI_MODEL)?.takeIf { it.isNotBlank() } ?: "gemini-4-hydrogen"

    fun setAiModel(modelId: String) {
        vault.putString(KEY_AI_MODEL, modelId.trim().take(120))
    }

    fun getAiRoutingMode(): String =
        if (vault.getString(KEY_AI_ROUTING_MODE) == "automatic_free") "automatic_free" else "manual"

    fun setAiRoutingMode(mode: String) {
        val safe = if (mode == "automatic_free") "automatic_free" else "manual"
        vault.putString(KEY_AI_ROUTING_MODE, safe)
    }

    fun getAllowProviderFallback(): Boolean =
        vault.getBoolean(KEY_ALLOW_PROVIDER_FALLBACK, true)

    fun setAllowProviderFallback(allow: Boolean) {
        vault.putBoolean(KEY_ALLOW_PROVIDER_FALLBACK, allow)
    }

    fun getDisabledProviders(): List<String> {
        val raw = vault.getString(KEY_DISABLED_PROVIDERS).orEmpty()
        return raw.split(",").map { it.trim().lowercase() }.filter { ALLOWED_PROVIDERS.contains(it) }.distinct()
    }

    fun setDisabledProviders(providers: List<String>) {
        val clean = providers.map { it.trim().lowercase() }.filter { ALLOWED_PROVIDERS.contains(it) }.distinct()
        vault.putString(KEY_DISABLED_PROVIDERS, clean.joinToString(","))
    }

    fun getProviderPriorityOrder(): List<String> {
        val raw = vault.getString(KEY_PROVIDER_PRIORITY_ORDER).orEmpty()
        val parsed = raw.split(",").map { it.trim().lowercase() }.filter { ALLOWED_PROVIDERS.contains(it) }.distinct()
        val missing = DEFAULT_PRIORITY_ORDER.filterNot { parsed.contains(it) }
        return parsed + missing
    }

    fun setProviderPriorityOrder(order: List<String>) {
        val parsed = order.map { it.trim().lowercase() }.filter { ALLOWED_PROVIDERS.contains(it) }.distinct()
        val missing = DEFAULT_PRIORITY_ORDER.filterNot { parsed.contains(it) }
        vault.putString(KEY_PROVIDER_PRIORITY_ORDER, (parsed + missing).joinToString(","))
    }

    fun getAllowThirdPartyProviders(): Boolean =
        vault.getBoolean(KEY_ALLOW_THIRD_PARTY_PROVIDERS, true)

    fun setAllowThirdPartyProviders(allow: Boolean) {
        vault.putBoolean(KEY_ALLOW_THIRD_PARTY_PROVIDERS, allow)
    }

    fun getMonthlySpendLimitUsd(): Double = 0.0

    fun setMonthlySpendLimitUsd(limitUsd: Double) {
        // Free-Only API policy: spend cap is permanently $0.00
        vault.putString(KEY_MONTHLY_SPEND_LIMIT, "0.00")
    }

    /**
     * Clears pairing/auth session flags on sign-out while preserving device install UUID & theme.
     */
    fun clearUserSessionState() {
        vault.putBoolean(KEY_IS_PAIRED, false)
        vault.putBoolean(KEY_LISTENER_OPT_IN, false)
        vault.putBoolean(KEY_EMERGENCY_PAUSE, false)
        vault.putBoolean(KEY_IS_REVOKED, false)
        vault.remove(KEY_BOUND_UID)
    }

    companion object {
        val DEFAULT_PRIORITY_ORDER = listOf("gemini", "groq", "sambanova", "cloudflare", "openrouter")
        val ALLOWED_PROVIDERS = DEFAULT_PRIORITY_ORDER.toSet()

        private const val KEY_DEVICE_ID = "device_id"
        private const val KEY_BACKEND_URL = "backend_url"
        private const val KEY_DEVICE_NICKNAME = "device_nickname"
        private const val KEY_IS_PAIRED = "is_paired"
        private const val KEY_IS_REVOKED = "is_revoked"
        private const val KEY_LISTENER_OPT_IN = "listener_opt_in"
        private const val KEY_EMERGENCY_PAUSE = "emergency_pause_cached"
        private const val KEY_THEME_ID = "luxury_theme_id"
        private const val KEY_MOBILE_SELECTED_THEME_ID = "mobile_selected_theme_id"
        private const val KEY_MOBILE_COLOR_OVERRIDES = "mobile_color_overrides_json"
        private const val KEY_MOBILE_CUSTOM_THEMES = "mobile_custom_themes_json"
        private const val KEY_MOBILE_THEME_UPDATED_AT = "mobile_theme_updated_at"
        private const val KEY_REDUCED_MOTION = "reduced_motion"
        private const val KEY_BOUND_UID = "bound_uid"
        private const val KEY_VOICE_ENGINE = "voice_engine"
        private const val KEY_URDU_VOICE_ID = "urdu_voice_id"
        private const val KEY_ENGLISH_ACCENT = "english_accent"
        private const val KEY_VOICE_GENDER = "voice_gender"
        private const val KEY_AI_PROVIDER = "ai_provider_id"
        private const val KEY_AI_MODEL = "ai_model_id"
        private const val KEY_AI_ROUTING_MODE = "ai_routing_mode"
        private const val KEY_ALLOW_PROVIDER_FALLBACK = "ai_allow_provider_fallback"
        private const val KEY_DISABLED_PROVIDERS = "ai_disabled_providers"
        private const val KEY_PROVIDER_PRIORITY_ORDER = "ai_provider_priority_order"
        private const val KEY_ALLOW_THIRD_PARTY_PROVIDERS = "ai_allow_third_party_providers"
        private const val KEY_MONTHLY_SPEND_LIMIT = "ai_monthly_spend_limit_usd"
    }
}

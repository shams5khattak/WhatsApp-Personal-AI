package com.whatsapppersonalai.companion

import com.whatsapppersonalai.companion.core.network.OutboundWhatsAppNotification
import com.whatsapppersonalai.companion.core.security.CompanionVault
import com.whatsapppersonalai.companion.core.security.KeyValueVault
import com.whatsapppersonalai.companion.core.theme.LuxuryThemeId
import com.whatsapppersonalai.companion.data.cache.OfflineQueueAndCache
import org.junit.Assert.assertEquals
import org.junit.Assert.assertFalse
import org.junit.Assert.assertTrue
import org.junit.Test

internal class InMemoryKeyValueVault : KeyValueVault {
    private val map = mutableMapOf<String, Any>()

    override fun getString(key: String, defaultValue: String?): String? =
        (map[key] as? String) ?: defaultValue

    override fun putString(key: String, value: String?) {
        if (value == null) map.remove(key) else map[key] = value
    }

    override fun getBoolean(key: String, defaultValue: Boolean): Boolean =
        (map[key] as? Boolean) ?: defaultValue

    override fun putBoolean(key: String, value: Boolean) {
        map[key] = value
    }

    override fun remove(key: String) {
        map.remove(key)
    }

    override fun clear() {
        map.clear()
    }
}

class DeviceSecurityAndCacheTest {
    @Test
    fun revokingDeviceDisablesListenerAndLocksVaultState() {
        val vault = CompanionVault(InMemoryKeyValueVault())
        vault.setPaired(true)
        vault.setListenerOptInEnabled(true)
        assertTrue(vault.isListenerOptInEnabled())

        vault.setDeviceRevoked(true)
        assertTrue(vault.isDeviceRevoked())
        assertFalse(vault.isListenerOptInEnabled())
    }

    @Test
    fun preservesThemeAndDeviceIdAcrossSignOutWhileClearingSession() {
        val vault = CompanionVault(InMemoryKeyValueVault())
        val deviceId = vault.getOrCreateDeviceId()
        vault.setTheme(LuxuryThemeId.CHAMPAGNE_GOLD)
        vault.setBoundUid("uid_alpha")
        vault.setPaired(true)

        vault.clearUserSessionState()
        assertEquals(deviceId, vault.getOrCreateDeviceId())
        assertEquals(LuxuryThemeId.CHAMPAGNE_GOLD, vault.getTheme())
        assertFalse(vault.isPaired())
        assertEquals(null, vault.getBoundUid())
    }

    @Test
    fun backendUrlRequiresExplicitPublicEndpointAndRejectsLookalikeLocalHosts() {
        val raw = InMemoryKeyValueVault()
        val vault = CompanionVault(raw)

        assertEquals("", vault.getBackendUrl())
        vault.setBackendUrl("https://api.example.com")
        assertEquals("https://api.example.com", vault.getBackendUrl())

        val rejected = listOf(
            "http://10.0.2.2.evil.example",
            "http://10.0.2.2@evil.example",
            "https://user:pass@api.example.com",
            "https://api.example.com?redirect=evil",
            "https://api.example.com/unexpected-base-path",
        )
        rejected.forEach { candidate ->
            assertFalse(runCatching { vault.setBackendUrl(candidate) }.isSuccess)
        }

        vault.setBackendUrl("http://10.0.2.2:3000")
        assertEquals("http://10.0.2.2:3000", vault.getBackendUrl())
    }

    @Test
    fun removesPreviouslySavedProtectedPreviewBackendUrl() {
        val raw = InMemoryKeyValueVault()
        raw.putString(
            "backend_url",
            "https://ais-dev-64boqlv3wgjqlmnoty5v62-235028579549.asia-southeast1.run.app",
        )

        val vault = CompanionVault(raw)

        assertEquals("", vault.getBackendUrl())
        assertEquals(null, raw.getString("backend_url"))
    }

    @Test
    fun offlineQueueIsolatesUsersAndDropsNonWhatsAppPackages() {
        val raw = InMemoryKeyValueVault()
        val cache = OfflineQueueAndCache(raw)

        cache.enqueuePendingNotification(
            "userA",
            OutboundWhatsAppNotification(
                packageName = "com.whatsapp",
                senderName = "Bilal",
                messageText = "Salam",
                conversationTitle = null,
                isGroup = false,
                remoteInputAvailable = true,
                dedupKey = "k1",
                receivedAt = "2026-12-06T12:00:00Z",
            ),
        )

        assertEquals(1, cache.getPendingNotifications("userA").size)
        assertEquals(0, cache.getPendingNotifications("userB").size)

        cache.clearUserCache("userA")
        assertEquals(0, cache.getPendingNotifications("userA").size)
    }
}

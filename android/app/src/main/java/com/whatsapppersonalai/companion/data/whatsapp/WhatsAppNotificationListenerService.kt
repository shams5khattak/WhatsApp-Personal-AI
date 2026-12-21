package com.whatsapppersonalai.companion.data.whatsapp

import android.service.notification.NotificationListenerService
import android.service.notification.StatusBarNotification
import com.google.firebase.auth.FirebaseAuth
import com.whatsapppersonalai.companion.core.network.BackendApiClient
import com.whatsapppersonalai.companion.core.network.DeviceRevokedException
import com.whatsapppersonalai.companion.core.network.EmergencyPauseException
import com.whatsapppersonalai.companion.core.security.CompanionVault
import com.whatsapppersonalai.companion.core.security.EncryptedSharedPreferencesVault
import com.whatsapppersonalai.companion.data.cache.OfflineQueueAndCache
import kotlinx.coroutines.CoroutineScope
import kotlinx.coroutines.Dispatchers
import kotlinx.coroutines.SupervisorJob
import kotlinx.coroutines.cancel
import kotlinx.coroutines.launch
import kotlinx.coroutines.tasks.await
import java.util.Collections

/**
 * Android NotificationListenerService strictly filtering com.whatsapp and com.whatsapp.w4b.
 * Non-WhatsApp notifications (banking, SMS, third-party apps) are immediately ignored and never read/stored.
 */
class WhatsAppNotificationListenerService : NotificationListenerService() {
    private val serviceScope = CoroutineScope(SupervisorJob() + Dispatchers.IO)
    private val recentDedupKeys = Collections.synchronizedSet(LinkedHashSet<String>())

    private lateinit var vault: CompanionVault
    private lateinit var cache: OfflineQueueAndCache
    private lateinit var apiClient: BackendApiClient

    override fun onCreate() {
        super.onCreate()
        val rawVault = EncryptedSharedPreferencesVault(applicationContext)
        vault = CompanionVault(rawVault)
        cache = OfflineQueueAndCache(rawVault)
        apiClient = BackendApiClient(vault) {
            runCatching {
                FirebaseAuth.getInstance().currentUser?.getIdToken(false)?.await()?.token
            }.getOrNull()
        }
    }

    override fun onNotificationPosted(sbn: StatusBarNotification?) {
        if (sbn == null) return
        if (!WhatsAppNotificationParser.isAllowedPackage(sbn.packageName)) return
        if (!vault.isPaired() || vault.isDeviceRevoked()) return
        if (!vault.isListenerOptInEnabled() || vault.isEmergencyPauseCached()) return

        val extracted = WhatsAppNotificationParser.extractFromStatusBarNotification(sbn) ?: return
        val (event, capability) = extracted

        synchronized(recentDedupKeys) {
            if (!recentDedupKeys.add(event.dedupKey)) return
            if (recentDedupKeys.size > 150) {
                recentDedupKeys.iterator().let { it.next(); it.remove() }
            }
        }

        if (event.remoteInputAvailable) {
            LiveReplyActionRegistry.put(capability)
        }

        serviceScope.launch {
            try {
                apiClient.ingestNotifications(listOf(event))
            } catch (_: DeviceRevokedException) {
                LiveReplyActionRegistry.clearAll()
            } catch (_: EmergencyPauseException) {
                LiveReplyActionRegistry.clearAll()
            } catch (_: Exception) {
                // Offline or transient network error: buffer notification safely (never auto-reply)
                FirebaseAuth.getInstance().currentUser?.uid?.let { currentUid ->
                    cache.enqueuePendingNotification(currentUid, event)
                }
            }
        }
    }

    override fun onDestroy() {
        super.onDestroy()
        serviceScope.cancel()
    }
}

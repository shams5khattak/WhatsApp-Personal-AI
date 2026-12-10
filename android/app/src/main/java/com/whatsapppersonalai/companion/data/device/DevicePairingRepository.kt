package com.whatsapppersonalai.companion.data.device

import android.content.ComponentName
import android.content.Context
import android.os.Build
import android.os.PowerManager
import android.provider.Settings
import com.google.firebase.firestore.FieldValue
import com.google.firebase.firestore.FirebaseFirestore
import com.whatsapppersonalai.companion.BuildConfig
import com.whatsapppersonalai.companion.core.network.BackendApiClient
import com.whatsapppersonalai.companion.core.network.CompanionSystemStatus
import com.whatsapppersonalai.companion.core.security.CompanionVault
import com.whatsapppersonalai.companion.data.whatsapp.WhatsAppNotificationListenerService
import kotlinx.coroutines.tasks.await
import java.time.Instant

class DevicePairingRepository(
    private val context: Context,
    private val vault: CompanionVault,
    private val apiClient: BackendApiClient,
    private val firestore: FirebaseFirestore = FirebaseFirestore.getInstance(),
) {
    fun getDeviceId(): String = vault.getOrCreateDeviceId()

    fun isNotificationServiceEnabled(): Boolean {
        val cn = ComponentName(context, WhatsAppNotificationListenerService::class.java)
        val enabled = Settings.Secure.getString(
            context.contentResolver,
            "enabled_notification_listeners",
        ) ?: return false
        return enabled.split(':').any { ComponentName.unflattenFromString(it) == cn }
    }

    fun isBatteryOptimizationIgnored(): Boolean {
        val pm = context.getSystemService(Context.POWER_SERVICE) as? PowerManager ?: return false
        return pm.isIgnoringBatteryOptimizations(context.packageName)
    }

    suspend fun pairDeviceWithCode(
        uid: String,
        pairingCode: String,
        nickname: String,
    ): CompanionSystemStatus {
        vault.setDeviceNickname(nickname)
        val permissionGranted = isNotificationServiceEnabled()
        val listenerActive = permissionGranted && vault.isListenerOptInEnabled()
        val status = apiClient.registerOrSyncDevice(
            pairingCode = pairingCode,
            userNickname = nickname,
            notificationPermissionGranted = permissionGranted,
            listenerActive = listenerActive,
        )
        syncDeviceDocumentToFirestore(
            uid = uid,
            nickname = nickname,
            permissionGranted = permissionGranted,
            listenerActive = listenerActive,
            pairedNow = true,
        )
        return status
    }

    suspend fun syncHeartbeat(uid: String): CompanionSystemStatus {
        val permissionGranted = isNotificationServiceEnabled()
        val listenerActive = permissionGranted && vault.isListenerOptInEnabled() && !vault.isEmergencyPauseCached()
        val status = apiClient.registerOrSyncDevice(
            pairingCode = null,
            userNickname = vault.getDeviceNickname(),
            notificationPermissionGranted = permissionGranted,
            listenerActive = listenerActive,
        )
        syncDeviceDocumentToFirestore(
            uid = uid,
            nickname = vault.getDeviceNickname(),
            permissionGranted = permissionGranted,
            listenerActive = listenerActive,
            pairedNow = false,
        )
        return status
    }

    suspend fun checkFirestoreRevoked(uid: String): Boolean {
        val deviceId = getDeviceId()
        return runCatching {
            val snap = firestore.collection("devices").document(deviceId).get().await()
            val revoked = snap.exists() &&
                snap.getString("ownerId") == uid &&
                snap.getString("status") == "revoked"
            if (revoked) {
                vault.setDeviceRevoked(true)
                vault.setPaired(false)
            }
            revoked
        }.getOrDefault(false)
    }

    private suspend fun syncDeviceDocumentToFirestore(
        uid: String,
        nickname: String,
        permissionGranted: Boolean,
        listenerActive: Boolean,
        pairedNow: Boolean,
    ) {
        val deviceId = getDeviceId()
        val docRef = firestore.collection("devices").document(deviceId)
        val existing = runCatching { docRef.get().await() }.getOrNull()
        if (existing?.exists() == true && existing.getString("status") == "revoked") {
            vault.setDeviceRevoked(true)
            vault.setPaired(false)
            return
        }

        val data = hashMapOf<String, Any>(
            "ownerId" to uid,
            "deviceName" to "${Build.MANUFACTURER} ${Build.MODEL}".trim().take(80),
            "userNickname" to nickname.trim().take(60),
            "platform" to "android",
            "status" to "active",
            "appVersion" to BuildConfig.VERSION_NAME,
            "androidVersion" to (Build.VERSION.RELEASE ?: "14"),
            "notificationPermissionGranted" to permissionGranted,
            "listenerActive" to listenerActive,
            "lastSeenAt" to FieldValue.serverTimestamp(),
        )
        if (existing == null || !existing.exists()) {
            data["createdAt"] = FieldValue.serverTimestamp()
            data["pairedAt"] = Instant.now().toString()
            docRef.set(data).await()
        } else {
            if (pairedNow && existing.getString("pairedAt").isNullOrBlank()) {
                data["pairedAt"] = Instant.now().toString()
            }
            docRef.update(data).await()
        }
    }
}

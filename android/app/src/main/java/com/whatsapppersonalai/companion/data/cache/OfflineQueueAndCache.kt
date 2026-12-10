package com.whatsapppersonalai.companion.data.cache

import com.whatsapppersonalai.companion.core.network.AiAssistantTurn
import com.whatsapppersonalai.companion.core.network.OutboundWhatsAppNotification
import com.whatsapppersonalai.companion.core.network.SyncedWhatsAppNotification
import com.whatsapppersonalai.companion.core.security.KeyValueVault
import org.json.JSONArray
import org.json.JSONObject

/**
 * Encrypted, user-scoped offline cache and non-sensitive notification sync queue.
 *
 * Security Invariant:
 * This queue ONLY stores captured inbound WhatsApp notifications awaiting backend ingestion.
 * It NEVER stores or auto-executes outbound WhatsApp RemoteInput replies on reconnect.
 */
class OfflineQueueAndCache(private val vault: KeyValueVault) {
    private val lock = Any()

    fun cacheNotifications(uid: String, notifications: List<SyncedWhatsAppNotification>) {
        synchronized(lock) {
            val arr = JSONArray()
            notifications.take(40).forEach { n ->
                arr.put(
                    JSONObject().apply {
                        put("id", n.id)
                        put("deviceId", n.deviceId)
                        put("packageName", n.packageName)
                        put("eventType", n.eventType)
                        put("senderName", n.senderName)
                        if (!n.senderPhone.isNullOrBlank()) put("senderPhone", n.senderPhone)
                        put("messageText", n.messageText)
                        if (!n.conversationTitle.isNullOrBlank()) put("conversationTitle", n.conversationTitle)
                        put("isGroup", n.isGroup)
                        put("remoteInputAvailable", n.remoteInputAvailable)
                        put("actionStatus", n.actionStatus)
                        put("dedupKey", n.dedupKey)
                        put("receivedAt", n.receivedAt)
                    },
                )
            }
            vault.putString(keyFor(uid, "notifications"), arr.toString())
        }
    }

    fun getCachedNotifications(uid: String): List<SyncedWhatsAppNotification> = synchronized(lock) {
        val raw = vault.getString(keyFor(uid, "notifications")) ?: return emptyList()
        val arr = runCatching { JSONArray(raw) }.getOrNull() ?: return emptyList()
        buildList {
            for (i in 0 until arr.length()) {
                val obj = arr.optJSONObject(i) ?: continue
                add(SyncedWhatsAppNotification.fromJson(obj))
            }
        }
    }

    fun cacheChatTurns(uid: String, turns: List<AiAssistantTurn>) {
        synchronized(lock) {
            val arr = JSONArray()
            turns.takeLast(25).forEach { t ->
                arr.put(
                    JSONObject().apply {
                        put("id", t.id)
                        put("role", t.role)
                        put("text", t.text)
                        put("detectedLanguage", t.detectedLanguage)
                        put("timestamp", t.timestamp)
                    },
                )
            }
            vault.putString(keyFor(uid, "chat_turns"), arr.toString())
        }
    }

    fun getCachedChatTurns(uid: String): List<AiAssistantTurn> = synchronized(lock) {
        val raw = vault.getString(keyFor(uid, "chat_turns")) ?: return emptyList()
        val arr = runCatching { JSONArray(raw) }.getOrNull() ?: return emptyList()
        buildList {
            for (i in 0 until arr.length()) {
                val obj = arr.optJSONObject(i) ?: continue
                add(
                    AiAssistantTurn(
                        id = obj.optString("id"),
                        role = obj.optString("role", "assistant"),
                        text = obj.optString("text"),
                        detectedLanguage = obj.optString("detectedLanguage", "English"),
                        timestamp = obj.optString("timestamp"),
                    ),
                )
            }
        }
    }

    fun enqueuePendingNotification(uid: String, item: OutboundWhatsAppNotification) {
        synchronized(lock) {
            val current = getPendingNotifications(uid).toMutableList()
            if (current.any { it.dedupKey == item.dedupKey }) return
            current.add(item)
            val trimmed = current.takeLast(30)
            val arr = JSONArray()
            trimmed.forEach { arr.put(it.toJson()) }
            vault.putString(keyFor(uid, "pending_ingest"), arr.toString())
        }
    }

    fun getPendingNotifications(uid: String): List<OutboundWhatsAppNotification> = synchronized(lock) {
        val raw = vault.getString(keyFor(uid, "pending_ingest")) ?: return emptyList()
        val arr = runCatching { JSONArray(raw) }.getOrNull() ?: return emptyList()
        buildList {
            for (i in 0 until arr.length()) {
                val obj = arr.optJSONObject(i) ?: continue
                val pkg = obj.optString("packageName")
                if (pkg != "com.whatsapp" && pkg != "com.whatsapp.w4b") continue
                add(
                    OutboundWhatsAppNotification(
                        id = obj.optString("id").takeIf { it.isNotBlank() },
                        packageName = pkg,
                        eventType = obj.optString("eventType", "message").ifBlank { "message" },
                        senderName = obj.optString("senderName"),
                        senderPhone = obj.optString("senderPhone").takeIf { it.isNotBlank() },
                        messageText = obj.optString("messageText"),
                        conversationTitle = obj.optString("conversationTitle").takeIf { it.isNotBlank() },
                        isGroup = obj.optBoolean("isGroup", false),
                        remoteInputAvailable = obj.optBoolean("remoteInputAvailable", false),
                        dedupKey = obj.optString("dedupKey"),
                        receivedAt = obj.optString("receivedAt"),
                    ),
                )
            }
        }
    }

    fun clearPendingNotifications(uid: String) {
        synchronized(lock) {
            vault.remove(keyFor(uid, "pending_ingest"))
        }
    }

    fun clearUserCache(uid: String) {
        synchronized(lock) {
            vault.remove(keyFor(uid, "notifications"))
            vault.remove(keyFor(uid, "chat_turns"))
            vault.remove(keyFor(uid, "pending_ingest"))
        }
    }

    private fun keyFor(uid: String, suffix: String): String {
        val safeUid = uid.replace(Regex("[^a-zA-Z0-9_-]"), "").take(48)
        return "cache_${safeUid}_$suffix"
    }
}

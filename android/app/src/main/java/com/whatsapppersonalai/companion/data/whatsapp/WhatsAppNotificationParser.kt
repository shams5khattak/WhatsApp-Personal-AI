package com.whatsapppersonalai.companion.data.whatsapp

import android.app.Notification
import android.app.PendingIntent
import android.app.RemoteInput
import android.os.Build
import android.service.notification.StatusBarNotification
import com.whatsapppersonalai.companion.core.network.OutboundWhatsAppNotification
import java.security.MessageDigest
import java.time.Instant
import java.util.concurrent.ConcurrentHashMap

data class RawNotificationInput(
    val packageName: String,
    val title: String?,
    val text: String?,
    val conversationTitle: String?,
    val isGroupConversation: Boolean,
    val isGroupSummary: Boolean,
    val isOngoing: Boolean,
    val postTimeMillis: Long,
    val hasRemoteInput: Boolean,
    val notificationKey: String,
)

data class LiveReplyCapability(
    val dedupKey: String,
    val packageName: String,
    val senderName: String,
    val actionIntent: PendingIntent?,
    val remoteInput: RemoteInput?,
    val capturedAtMillis: Long,
)

/**
 * Volatile in-memory registry of active notification RemoteInput handles.
 * Never persisted to disk or Firestore. Cleared automatically on Emergency Pause / Revocation / Sign-out.
 */
object LiveReplyActionRegistry {
    private val actions = ConcurrentHashMap<String, LiveReplyCapability>()

    fun put(capability: LiveReplyCapability) {
        actions[capability.dedupKey] = capability
        if (actions.size > 50) {
            val oldest = actions.entries.minByOrNull { it.value.capturedAtMillis }?.key
            if (oldest != null) actions.remove(oldest)
        }
    }

    fun get(dedupKey: String): LiveReplyCapability? = actions[dedupKey]

    fun clearAll() {
        actions.clear()
    }
}

object WhatsAppNotificationParser {
    val ALLOWED_WHATSAPP_PACKAGES: Set<String> = setOf("com.whatsapp", "com.whatsapp.w4b")

    private val IGNORED_SUMMARY_TEXTS = setOf(
        "checking for new messages",
        "whatsapp web is currently active",
        "finished backup",
        "backing up messages",
    )

    private val PHONE_NUMBER_REGEX = Regex("\\+?\\d[\\d\\s()-]{6,18}\\d")
    private val MISSED_CALL_REGEX = Regex(
        "\\b(?:missed\\s+(?:voice\\s+|video\\s+|group\\s+)?call|call\\s+missed)\\b|مِ?سڈ\\s*کال",
        RegexOption.IGNORE_CASE,
    )
    private val EDITED_MESSAGE_REGEX = Regex(
        "(?:this\\s+message\\s+was\\s+edited|^edited:|\\(edited\\)$)",
        RegexOption.IGNORE_CASE,
    )
    private val REMOVED_MESSAGE_REGEX = Regex(
        "(?:this\\s+message\\s+was\\s+deleted|you\\s+deleted\\s+this\\s+message)",
        RegexOption.IGNORE_CASE,
    )

    fun isAllowedPackage(packageName: String?): Boolean =
        packageName != null && ALLOWED_WHATSAPP_PACKAGES.contains(packageName)

    fun classifyEventType(title: String, text: String): String {
        val combined = "$title $text"
        return when {
            MISSED_CALL_REGEX.containsMatchIn(combined) -> "missed_call"
            REMOVED_MESSAGE_REGEX.containsMatchIn(text) -> "removed"
            EDITED_MESSAGE_REGEX.containsMatchIn(text) -> "edited"
            else -> "message"
        }
    }

    fun extractSenderPhone(senderTitle: String): String? {
        val match = PHONE_NUMBER_REGEX.find(senderTitle) ?: return null
        val compact = match.value.replace(Regex("[\\s()-]"), "")
        return compact.takeIf { it.length in 7..18 }
    }

    fun parse(input: RawNotificationInput): OutboundWhatsAppNotification? {
        if (!isAllowedPackage(input.packageName)) return null
        if (input.isGroupSummary || input.isOngoing) return null

        val rawTitle = input.title?.trim().orEmpty()
        val rawText = input.text?.trim().orEmpty()
        if (rawTitle.isBlank() || rawText.isBlank()) return null

        val normalizedText = rawText.lowercase()
        if (IGNORED_SUMMARY_TEXTS.any { normalizedText.contains(it) }) return null
        if (Regex("^\\d+ new messages?$", RegexOption.IGNORE_CASE).matches(rawText)) return null

        // For group chats, Android MessagingStyle often formats title as "Group: Sender" or supplies conversationTitle
        val cleanConversationTitle = input.conversationTitle?.trim()?.take(100)
        val cleanSender = rawTitle.take(80)
        val cleanMessage = rawText.take(1000)
        val eventType = classifyEventType(cleanSender, cleanMessage)
        val senderPhone = extractSenderPhone(cleanSender)

        val timeBucket = input.postTimeMillis / 2000L
        val dedupKey = sha256Hex(
            "${input.packageName}|${input.notificationKey}|$eventType|$cleanSender|$cleanMessage|$timeBucket",
        ).take(40)

        return OutboundWhatsAppNotification(
            packageName = input.packageName,
            eventType = eventType,
            senderName = cleanSender,
            senderPhone = senderPhone,
            messageText = cleanMessage,
            conversationTitle = cleanConversationTitle?.takeIf { it.isNotBlank() },
            isGroup = input.isGroupConversation,
            remoteInputAvailable = input.hasRemoteInput,
            dedupKey = dedupKey,
            receivedAt = Instant.ofEpochMilli(input.postTimeMillis).toString(),
        )
    }

    fun extractFromStatusBarNotification(sbn: StatusBarNotification): Pair<OutboundWhatsAppNotification, LiveReplyCapability>? {
        if (!isAllowedPackage(sbn.packageName)) return null
        val notification = sbn.notification ?: return null
        val extras = notification.extras

        val title = extras.getCharSequence(Notification.EXTRA_TITLE)?.toString()
        val text = extras.getCharSequence(Notification.EXTRA_BIG_TEXT)?.toString()
            ?: extras.getCharSequence(Notification.EXTRA_TEXT)?.toString()
        val convTitle = extras.getCharSequence(Notification.EXTRA_CONVERSATION_TITLE)?.toString()
        val isGroup = if (Build.VERSION.SDK_INT >= Build.VERSION_CODES.P) {
            extras.getBoolean(Notification.EXTRA_IS_GROUP_CONVERSATION, false)
        } else {
            !convTitle.isNullOrBlank()
        }
        val isGroupSummary = (notification.flags and Notification.FLAG_GROUP_SUMMARY) != 0
        val isOngoing = (notification.flags and Notification.FLAG_ONGOING_EVENT) != 0

        val replyAction = findReplyAction(notification)
        val parsed = parse(
            RawNotificationInput(
                packageName = sbn.packageName,
                title = title,
                text = text,
                conversationTitle = convTitle,
                isGroupConversation = isGroup,
                isGroupSummary = isGroupSummary,
                isOngoing = isOngoing,
                postTimeMillis = sbn.postTime,
                hasRemoteInput = replyAction != null,
                notificationKey = sbn.key ?: sbn.id.toString(),
            ),
        ) ?: return null

        val capability = LiveReplyCapability(
            dedupKey = parsed.dedupKey,
            packageName = parsed.packageName,
            senderName = parsed.senderName,
            actionIntent = replyAction?.first,
            remoteInput = replyAction?.second,
            capturedAtMillis = sbn.postTime,
        )
        return parsed to capability
    }

    private fun findReplyAction(notification: Notification): Pair<PendingIntent, RemoteInput>? {
        val actions = notification.actions ?: return null
        for (action in actions) {
            val remoteInputs = action.remoteInputs ?: continue
            val firstInput = remoteInputs.firstOrNull { it.allowFreeFormInput } ?: remoteInputs.firstOrNull()
            if (firstInput != null && action.actionIntent != null) {
                return action.actionIntent to firstInput
            }
        }
        return null
    }

    private fun sha256Hex(raw: String): String {
        val digest = MessageDigest.getInstance("SHA-256").digest(raw.toByteArray(Charsets.UTF_8))
        return digest.joinToString("") { "%02x".format(it) }
    }
}

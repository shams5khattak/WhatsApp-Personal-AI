package com.whatsapppersonalai.companion.data.whatsapp

import android.app.RemoteInput
import android.content.ClipData
import android.content.ClipboardManager
import android.content.Context
import android.content.Intent
import android.os.Bundle
import com.whatsapppersonalai.companion.core.network.BackendApiClient
import com.whatsapppersonalai.companion.core.security.CompanionVault

sealed class ReplyDispatchOutcome {
    data class RepliedInline(val senderName: String) : ReplyDispatchOutcome()
    data class OpenedWhatsAppFallback(val senderName: String, val copiedToClipboard: Boolean) : ReplyDispatchOutcome()
    data class Blocked(val reason: String) : ReplyDispatchOutcome()
}

data class ReplySafetyCheckInput(
    val emergencyPause: Boolean,
    val deviceRevoked: Boolean,
    val userExplicitlyApproved: Boolean,
    val replyText: String,
)

object ReplySafetyGuard {
    fun evaluate(input: ReplySafetyCheckInput): String? {
        if (input.deviceRevoked) {
            return "Device access has been revoked. Inline replies are blocked."
        }
        if (input.emergencyPause) {
            return "Emergency Pause is active. Resume the system before sending replies."
        }
        if (!input.userExplicitlyApproved) {
            return "Explicit user approval is required before sending any WhatsApp reply."
        }
        if (input.replyText.trim().isEmpty()) {
            return "Reply text cannot be empty."
        }
        return null
    }
}

class RemoteInputExecutor(
    private val context: Context,
    private val vault: CompanionVault,
    private val apiClient: BackendApiClient,
) {
    suspend fun executeApprovedReply(
        notificationId: String,
        dedupKey: String,
        packageName: String,
        senderName: String,
        replyText: String,
        userExplicitlyApproved: Boolean,
    ): ReplyDispatchOutcome {
        val guardError = ReplySafetyGuard.evaluate(
            ReplySafetyCheckInput(
                emergencyPause = vault.isEmergencyPauseCached(),
                deviceRevoked = vault.isDeviceRevoked(),
                userExplicitlyApproved = userExplicitlyApproved,
                replyText = replyText,
            ),
        )
        if (guardError != null) {
            return ReplyDispatchOutcome.Blocked(guardError)
        }

        val liveCapability = LiveReplyActionRegistry.get(dedupKey)
        if (liveCapability?.actionIntent != null && liveCapability.remoteInput != null) {
            val sent = runCatching {
                val fillInIntent = Intent()
                val bundle = Bundle().apply {
                    putCharSequence(liveCapability.remoteInput.resultKey, replyText.trim())
                }
                RemoteInput.addResultsToIntent(arrayOf(liveCapability.remoteInput), fillInIntent, bundle)
                liveCapability.actionIntent.send(context, 0, fillInIntent)
            }.isSuccess

            if (sent) {
                runCatching {
                    apiClient.reportNotificationActionResult(
                        notificationId = notificationId,
                        actionStatus = "replied_remote_input",
                        remoteInputAvailable = true,
                    )
                }
                return ReplyDispatchOutcome.RepliedInline(senderName)
            }
        }

        // Honest fallback: copy draft to clipboard and open WhatsApp via standard supported launcher intent
        val copied = runCatching {
            val clipboard = context.getSystemService(Context.CLIPBOARD_SERVICE) as? ClipboardManager
            clipboard?.setPrimaryClip(ClipData.newPlainText("WhatsApp Draft Reply", replyText.trim()))
            clipboard != null
        }.getOrDefault(false)

        val opened = runCatching {
            val launchPkg = if (packageName == "com.whatsapp.w4b") "com.whatsapp.w4b" else "com.whatsapp"
            val intent = context.packageManager.getLaunchIntentForPackage(launchPkg)?.apply {
                addFlags(Intent.FLAG_ACTIVITY_NEW_TASK)
            }
            if (intent != null) {
                context.startActivity(intent)
                true
            } else {
                false
            }
        }.getOrDefault(false)

        runCatching {
            apiClient.reportNotificationActionResult(
                notificationId = notificationId,
                actionStatus = if (opened) "opened_intent" else "failed",
                remoteInputAvailable = false,
            )
        }

        return if (opened) {
            ReplyDispatchOutcome.OpenedWhatsAppFallback(senderName, copied)
        } else {
            ReplyDispatchOutcome.Blocked("WhatsApp is not installed or no active reply action is available.")
        }
    }
}

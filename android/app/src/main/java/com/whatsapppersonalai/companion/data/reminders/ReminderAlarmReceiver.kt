package com.whatsapppersonalai.companion.data.reminders

import android.content.BroadcastReceiver
import android.content.Context
import android.content.Intent
import com.whatsapppersonalai.companion.core.security.CompanionVault
import com.whatsapppersonalai.companion.core.security.EncryptedSharedPreferencesVault

class ReminderAlarmReceiver : BroadcastReceiver() {
    override fun onReceive(context: Context, intent: Intent) {
        if (intent.action != ACTION_FIRE_REMINDER) return
        val reminderId = intent.getStringExtra(EXTRA_REMINDER_ID)?.takeIf { it.isNotBlank() } ?: return
        val title = intent.getStringExtra(EXTRA_TITLE).orEmpty().ifBlank { "Smart Reminder" }
        val message = intent.getStringExtra(EXTRA_MESSAGE).orEmpty()

        val blockedBySecurityState = runCatching {
            val vault = CompanionVault(EncryptedSharedPreferencesVault(context))
            vault.isEmergencyPauseCached() || vault.isDeviceRevoked()
        }.getOrDefault(false)

        if (blockedBySecurityState) {
            return
        }

        ReminderNotificationHelper.showReminderNotification(
            context = context,
            reminderId = reminderId,
            title = title,
            message = message,
            isCatchup = false,
        )
    }

    companion object {
        const val ACTION_FIRE_REMINDER = "com.whatsapppersonalai.companion.ACTION_FIRE_REMINDER"
        const val EXTRA_REMINDER_ID = "extra_reminder_id"
        const val EXTRA_TITLE = "extra_title"
        const val EXTRA_MESSAGE = "extra_message"
    }
}

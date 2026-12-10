package com.whatsapppersonalai.companion.data.reminders

import android.Manifest
import android.app.AlarmManager
import android.app.NotificationChannel
import android.app.NotificationManager
import android.app.PendingIntent
import android.content.Context
import android.content.Intent
import android.content.pm.PackageManager
import android.media.RingtoneManager
import android.os.Build
import androidx.core.app.NotificationCompat
import androidx.core.app.NotificationManagerCompat
import androidx.core.content.ContextCompat
import com.whatsapppersonalai.companion.MainActivity
import com.whatsapppersonalai.companion.core.network.ReminderItem
import java.time.Instant
import kotlin.math.abs

object ReminderNotificationHelper {
    const val CHANNEL_ID = "whatsapp_ai_smart_reminders"
    private const val CHANNEL_NAME = "Smart Reminders"
    private const val CHANNEL_DESC = "Confirmed personal reminders and catch-up alerts"

    fun hasNotificationPermission(context: Context): Boolean {
        return if (Build.VERSION.SDK_INT >= Build.VERSION_CODES.TIRAMISU) {
            ContextCompat.checkSelfPermission(
                context,
                Manifest.permission.POST_NOTIFICATIONS,
            ) == PackageManager.PERMISSION_GRANTED
        } else {
            NotificationManagerCompat.from(context).areNotificationsEnabled()
        }
    }

    fun ensureChannel(context: Context) {
        if (Build.VERSION.SDK_INT >= Build.VERSION_CODES.O) {
            val manager = context.getSystemService(NotificationManager::class.java) ?: return
            if (manager.getNotificationChannel(CHANNEL_ID) == null) {
                val channel = NotificationChannel(
                    CHANNEL_ID,
                    CHANNEL_NAME,
                    NotificationManager.IMPORTANCE_HIGH,
                ).apply {
                    description = CHANNEL_DESC
                    enableVibration(true)
                }
                manager.createNotificationChannel(channel)
            }
        }
    }

    fun showReminderNotification(
        context: Context,
        reminderId: String,
        title: String,
        message: String,
        isCatchup: Boolean = false,
    ): Boolean {
        if (!hasNotificationPermission(context)) return false
        ensureChannel(context)

        val openIntent = Intent(context, MainActivity::class.java).apply {
            flags = Intent.FLAG_ACTIVITY_NEW_TASK or Intent.FLAG_ACTIVITY_CLEAR_TOP
        }
        val contentPending = PendingIntent.getActivity(
            context,
            stableRequestCode(reminderId),
            openIntent,
            PendingIntent.FLAG_UPDATE_CURRENT or PendingIntent.FLAG_IMMUTABLE,
        )

        val prefix = if (isCatchup) "Missed Reminder · " else "Smart Reminder · "
        val soundUri = RingtoneManager.getDefaultUri(RingtoneManager.TYPE_NOTIFICATION)
        val notification = NotificationCompat.Builder(context, CHANNEL_ID)
            .setSmallIcon(android.R.drawable.ic_lock_idle_alarm)
            .setContentTitle(prefix + title)
            .setContentText(message.ifBlank { "Scheduled personal reminder" })
            .setStyle(NotificationCompat.BigTextStyle().bigText(message.ifBlank { title }))
            .setPriority(NotificationCompat.PRIORITY_HIGH)
            .setAutoCancel(true)
            .setSound(soundUri)
            .setContentIntent(contentPending)
            .build()

        return runCatching {
            NotificationManagerCompat.from(context).notify(stableRequestCode(reminderId), notification)
            true
        }.getOrDefault(false)
    }

    fun scheduleReminderAlarm(context: Context, reminder: ReminderItem) {
        if (reminder.status == "completed" || reminder.status == "cancelled") {
            cancelReminderAlarm(context, reminder.id)
            return
        }
        val triggerMs = parseTriggerEpochMs(reminder.nextTriggerAt) ?: return
        val nowMs = System.currentTimeMillis()
        if (triggerMs <= nowMs + 1000L) return

        val alarmManager = context.getSystemService(Context.ALARM_SERVICE) as? AlarmManager ?: return
        val pending = buildAlarmPendingIntent(
            context = context,
            reminderId = reminder.id,
            title = reminder.title,
            message = reminder.message,
        )
        alarmManager.setAndAllowWhileIdle(AlarmManager.RTC_WAKEUP, triggerMs, pending)
    }

    fun syncReminderAlarms(context: Context, reminders: List<ReminderItem>, emergencyPaused: Boolean) {
        for (reminder in reminders) {
            if (emergencyPaused || reminder.status == "completed" || reminder.status == "cancelled") {
                cancelReminderAlarm(context, reminder.id)
            } else {
                scheduleReminderAlarm(context, reminder)
            }
        }
    }

    fun cancelReminderAlarm(context: Context, reminderId: String) {
        val alarmManager = context.getSystemService(Context.ALARM_SERVICE) as? AlarmManager ?: return
        val pending = buildAlarmPendingIntent(
            context = context,
            reminderId = reminderId,
            title = "",
            message = "",
        )
        alarmManager.cancel(pending)
        pending.cancel()
    }

    internal fun stableRequestCode(reminderId: String): Int =
        abs(reminderId.hashCode()).coerceAtLeast(1)

    internal fun parseTriggerEpochMs(iso: String): Long? =
        runCatching { Instant.parse(iso).toEpochMilli() }.getOrNull()

    private fun buildAlarmPendingIntent(
        context: Context,
        reminderId: String,
        title: String,
        message: String,
    ): PendingIntent {
        val intent = Intent(context, ReminderAlarmReceiver::class.java).apply {
            action = ReminderAlarmReceiver.ACTION_FIRE_REMINDER
            putExtra(ReminderAlarmReceiver.EXTRA_REMINDER_ID, reminderId)
            putExtra(ReminderAlarmReceiver.EXTRA_TITLE, title)
            putExtra(ReminderAlarmReceiver.EXTRA_MESSAGE, message)
        }
        return PendingIntent.getBroadcast(
            context,
            stableRequestCode(reminderId),
            intent,
            PendingIntent.FLAG_UPDATE_CURRENT or PendingIntent.FLAG_IMMUTABLE,
        )
    }
}

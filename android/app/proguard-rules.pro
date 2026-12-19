# Keep companion data models and notification listener service
-keep class com.whatsapppersonalai.companion.data.whatsapp.WhatsAppNotificationListenerService { *; }
-keep class com.whatsapppersonalai.companion.core.network.** { *; }
-keepclassmembers class * {
    @androidx.annotation.Keep <methods>;
}

# WorkManager restores local reminder alarms after reboot/package replacement.
-keep class com.whatsapppersonalai.companion.data.reminders.ReminderBootRestoreWorker { *; }

-keep class com.whatsapppersonalai.companion.data.reminders.AutomationReconcileWorker { *; }

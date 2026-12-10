# Keep companion data models and notification listener service
-keep class com.whatsapppersonalai.companion.data.whatsapp.WhatsAppNotificationListenerService { *; }
-keep class com.whatsapppersonalai.companion.core.network.** { *; }
-keepclassmembers class * {
    @androidx.annotation.Keep <methods>;
}

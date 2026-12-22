package com.whatsapppersonalai.companion

import android.app.Application
import android.util.Log
import com.google.firebase.FirebaseApp
import com.google.firebase.FirebaseOptions
import androidx.work.Constraints
import androidx.work.ExistingPeriodicWorkPolicy
import androidx.work.NetworkType
import androidx.work.PeriodicWorkRequestBuilder
import androidx.work.WorkManager
import com.whatsapppersonalai.companion.data.reminders.AutomationReconcileWorker
import java.util.concurrent.TimeUnit

class WhatsAppPersonalAiApp : Application() {
    override fun onCreate() {
        super.onCreate()

        val existingDefaultApp = FirebaseApp.getApps(this)
            .firstOrNull { it.name == "[DEFAULT]" }

        if (existingDefaultApp != null) {
            Log.i(TAG, "Default Firebase app is already initialized.")
            enqueueAutomationReconciliation()
            return
        }

        val options = FirebaseOptions.Builder()
            .setApplicationId(requiredFirebaseString("google_app_id"))
            .setApiKey(requiredFirebaseString("google_api_key"))
            .setProjectId(requiredFirebaseString("project_id"))
            .setGcmSenderId(requiredFirebaseString("gcm_defaultSenderId"))
            .build()

        val initializedApp = FirebaseApp.initializeApp(this, options)
        checkNotNull(initializedApp) {
            "Firebase initialization returned null. Verify the Android google-services.json configuration."
        }

        Log.i(TAG, "Default Firebase app initialized successfully for project ${initializedApp.options.projectId}.")
        enqueueAutomationReconciliation()
    }

    private fun enqueueAutomationReconciliation() {
        val constraints = Constraints.Builder()
            .setRequiredNetworkType(NetworkType.CONNECTED)
            .build()
        val request = PeriodicWorkRequestBuilder<AutomationReconcileWorker>(
            15, TimeUnit.MINUTES,
        )
            .setConstraints(constraints)
            .build()
        WorkManager.getInstance(this).enqueueUniquePeriodicWork(
            "whatsapp_personal_ai_scheduled_automation_reconcile",
            ExistingPeriodicWorkPolicy.KEEP,
            request,
        )
    }

    private fun requiredFirebaseString(resourceName: String): String {
        val resourceId = resources.getIdentifier(resourceName, "string", packageName)
        check(resourceId != 0) {
            "Missing Firebase string resource '$resourceName'. Ensure google-services.json is registered for $packageName and processed by the Google Services Gradle plugin."
        }

        return getString(resourceId).also { value ->
            check(value.isNotBlank()) {
                "Firebase string resource '$resourceName' is blank."
            }
        }
    }

    private companion object {
        const val TAG = "WhatsAppPersonalAiApp"
    }
}

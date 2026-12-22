package com.whatsapppersonalai.companion.data.reminders

import android.content.BroadcastReceiver
import android.content.Context
import android.content.Intent
import androidx.work.Constraints
import androidx.work.CoroutineWorker
import androidx.work.ExistingWorkPolicy
import androidx.work.NetworkType
import androidx.work.OneTimeWorkRequestBuilder
import androidx.work.WorkManager
import androidx.work.WorkerParameters
import com.google.firebase.auth.FirebaseAuth
import com.whatsapppersonalai.companion.core.network.BackendApiClient
import com.whatsapppersonalai.companion.core.network.BackendApiException
import com.whatsapppersonalai.companion.core.network.DeviceRevokedException
import com.whatsapppersonalai.companion.core.network.EmergencyPauseException
import com.whatsapppersonalai.companion.core.security.CompanionVault
import com.whatsapppersonalai.companion.core.security.EncryptedSharedPreferencesVault
import kotlinx.coroutines.tasks.await

/**
 * Re-registers device-local AlarmManager reminders after Android clears alarms on reboot
 * or package replacement. The server remains authoritative for Emergency Pause.
 */
class ReminderBootRestoreWorker(
    appContext: Context,
    params: WorkerParameters,
) : CoroutineWorker(appContext, params) {
    override suspend fun doWork(): Result {
        val vault = CompanionVault(EncryptedSharedPreferencesVault(applicationContext))
        if (!vault.isPaired() || vault.isDeviceRevoked()) return Result.success()
        if (vault.getBackendUrl().isBlank()) return Result.failure()

        val user = FirebaseAuth.getInstance().currentUser ?: return Result.retry()
        if (vault.getBoundUid() != user.uid) return Result.failure()

        val api = BackendApiClient(vault) {
            FirebaseAuth.getInstance().currentUser?.getIdToken(false)?.await()?.token
        }

        return try {
            val status = api.getSystemStatus()
            val reminders = api.fetchReminders()
            if (status.emergencyPause) {
                vault.setEmergencyPauseCached(true)
                ReminderNotificationHelper.syncReminderAlarms(
                    context = applicationContext,
                    reminders = reminders,
                    emergencyPaused = true,
                )
                return Result.success()
            }

            vault.setEmergencyPauseCached(false)
            ReminderNotificationHelper.syncReminderAlarms(
                context = applicationContext,
                reminders = reminders,
                emergencyPaused = vault.isDeviceRevoked(),
            )
            Result.success()
        } catch (_: DeviceRevokedException) {
            vault.setDeviceRevoked(true)
            ReminderNotificationHelper.syncReminderAlarms(applicationContext, emptyList(), true)
            Result.success()
        } catch (_: EmergencyPauseException) {
            vault.setEmergencyPauseCached(true)
            ReminderNotificationHelper.syncReminderAlarms(applicationContext, emptyList(), true)
            Result.success()
        } catch (_: Exception) {
            Result.retry()
        }
    }
}

class ReminderBootReceiver : BroadcastReceiver() {
    override fun onReceive(context: Context, intent: Intent) {
        if (
            intent.action != Intent.ACTION_BOOT_COMPLETED &&
            intent.action != Intent.ACTION_MY_PACKAGE_REPLACED
        ) return

        val constraints = Constraints.Builder()
            .setRequiredNetworkType(NetworkType.CONNECTED)
            .build()
        val request = OneTimeWorkRequestBuilder<ReminderBootRestoreWorker>()
            .setConstraints(constraints)
            .build()

        WorkManager.getInstance(context).enqueueUniqueWork(
            WORK_NAME,
            ExistingWorkPolicy.REPLACE,
            request,
        )
    }

    companion object {
        private const val WORK_NAME = "whatsapp_personal_ai_reminder_boot_restore"
    }
}


/**
 * Best-effort periodic reconciliation. WorkManager may defer execution; this is not
 * an exact-time scheduler. The server remains authoritative for due checks and pause.
 */
class AutomationReconcileWorker(
    appContext: Context,
    params: WorkerParameters,
) : CoroutineWorker(appContext, params) {
    override suspend fun doWork(): Result {
        val vault = CompanionVault(EncryptedSharedPreferencesVault(applicationContext))
        if (!vault.isPaired() || vault.isDeviceRevoked()) return Result.success()
        if (vault.getBackendUrl().isBlank()) return Result.success()

        val user = FirebaseAuth.getInstance().currentUser ?: return Result.retry()
        if (vault.getBoundUid() != user.uid) return Result.success()

        val api = BackendApiClient(vault) {
            FirebaseAuth.getInstance().currentUser?.getIdToken(false)?.await()?.token
        }

        return try {
            val status = api.getSystemStatus()
            if (status.emergencyPause) {
                vault.setEmergencyPauseCached(true)
                return Result.success()
            }
            vault.setEmergencyPauseCached(false)
            api.reconcileScheduledAutomations()
            Result.success()
        } catch (_: DeviceRevokedException) {
            vault.setDeviceRevoked(true)
            vault.setPaired(false)
            ReminderNotificationHelper.syncReminderAlarms(applicationContext, emptyList(), true)
            Result.success()
        } catch (_: EmergencyPauseException) {
            vault.setEmergencyPauseCached(true)
            Result.success()
        } catch (error: BackendApiException) {
            if (error.statusCode == 0 || error.statusCode == 400 || error.statusCode == 404) {
                Result.failure()
            } else {
                Result.retry()
            }
        } catch (_: Exception) {
            Result.retry()
        }
    }
}

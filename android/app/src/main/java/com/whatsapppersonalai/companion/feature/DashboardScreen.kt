package com.whatsapppersonalai.companion.feature

import androidx.compose.foundation.BorderStroke
import androidx.compose.foundation.layout.Arrangement
import androidx.compose.foundation.layout.Column
import androidx.compose.foundation.layout.Row
import androidx.compose.foundation.layout.fillMaxSize
import androidx.compose.foundation.layout.fillMaxWidth
import androidx.compose.foundation.layout.padding
import androidx.compose.foundation.rememberScrollState
import androidx.compose.foundation.verticalScroll
import androidx.compose.material.icons.Icons
import androidx.compose.material.icons.filled.PauseCircle
import androidx.compose.material.icons.filled.PlayCircle
import androidx.compose.material.icons.filled.Refresh
import androidx.compose.material.icons.filled.Reply
import androidx.compose.material.icons.filled.Warning
import androidx.compose.material3.AlertDialog
import androidx.compose.material3.Button
import androidx.compose.material3.ButtonDefaults
import androidx.compose.material3.Card
import androidx.compose.material3.CardDefaults
import androidx.compose.material3.Icon
import androidx.compose.material3.MaterialTheme
import androidx.compose.material3.OutlinedButton
import androidx.compose.material3.OutlinedTextField
import androidx.compose.material3.OutlinedTextFieldDefaults
import androidx.compose.material3.Text
import androidx.compose.material3.TextButton
import androidx.compose.runtime.Composable
import androidx.compose.runtime.getValue
import androidx.compose.runtime.mutableStateOf
import androidx.compose.runtime.remember
import androidx.compose.runtime.setValue
import androidx.compose.ui.Alignment
import androidx.compose.ui.Modifier
import androidx.compose.ui.graphics.Color
import androidx.compose.ui.unit.dp
import com.whatsapppersonalai.companion.core.network.SyncedWhatsAppNotification
import com.whatsapppersonalai.companion.core.theme.LocalLuxuryTokens

@Composable
fun DashboardScreen(
    state: CompanionUiState,
    onSyncNow: () -> Unit,
    onToggleEmergencyPause: () -> Unit,
    onOpenPairing: () -> Unit,
    onOpenIntelligence: () -> Unit,
    onOpenPlanner: () -> Unit,
    onQuickCompleteTask: (String) -> Unit,
    onQuickSnoozeReminder: (String, Int) -> Unit,
    onExecuteApprovedReply: (SyncedWhatsAppNotification, String) -> Unit,
) {
    val luxury = LocalLuxuryTokens.current
    var replyTarget by remember { mutableStateOf<SyncedWhatsAppNotification?>(null) }
    var draftReplyText by remember { mutableStateOf("") }

    Column(
        modifier = Modifier
            .fillMaxSize()
            .verticalScroll(rememberScrollState())
            .padding(16.dp),
        verticalArrangement = Arrangement.spacedBy(14.dp),
    ) {
        if (state.status?.emergencyPause == true) {
            Card(
                border = BorderStroke(1.dp, luxury.danger.copy(alpha = 0.45f)),
                colors = CardDefaults.cardColors(containerColor = luxury.danger.copy(alpha = 0.14f)),
            ) {
                Column(
                    modifier = Modifier.padding(16.dp),
                    verticalArrangement = Arrangement.spacedBy(8.dp),
                ) {
                    Row(
                        verticalAlignment = Alignment.CenterVertically,
                        horizontalArrangement = Arrangement.spacedBy(8.dp),
                    ) {
                        Icon(Icons.Default.Warning, contentDescription = null, tint = luxury.danger)
                        Text("Emergency Pause Active", style = MaterialTheme.typography.titleMedium, color = luxury.danger)
                    }
                    Text(
                        text = "AI inference, voice commands, notification ingestion, and RemoteInput replies are halted.",
                        style = MaterialTheme.typography.bodyMedium,
                    )
                    Button(
                        onClick = onToggleEmergencyPause,
                        colors = ButtonDefaults.buttonColors(
                            containerColor = luxury.successButton,
                            contentColor = Color.White,
                        ),
                    ) {
                        Icon(Icons.Default.PlayCircle, contentDescription = null)
                        Text("  Resume System")
                    }
                }
            }
        }

        Card(
            border = BorderStroke(1.dp, luxury.borderSubtle),
            colors = CardDefaults.cardColors(containerColor = luxury.surfaceCard),
        ) {
            Column(
                modifier = Modifier.padding(18.dp),
                verticalArrangement = Arrangement.spacedBy(10.dp),
            ) {
                Row(
                    modifier = Modifier.fillMaxWidth(),
                    horizontalArrangement = Arrangement.SpaceBetween,
                    verticalAlignment = Alignment.CenterVertically,
                ) {
                    Column(modifier = Modifier.weight(1f)) {
                        Text("Companion Overview", style = MaterialTheme.typography.titleMedium)
                        Text(
                            text = if (state.isOffline) {
                                "Offline — Cached Snapshot"
                            } else {
                                "Phase ${state.status?.currentPhase ?: 8} · ${state.status?.phaseTitle ?: "Tasks, Reminders & Automations"}"
                            },
                            style = MaterialTheme.typography.labelMedium,
                            color = if (state.isOffline) luxury.warning else luxury.success,
                        )
                    }
                    OutlinedButton(onClick = onSyncNow, enabled = !state.loading) {
                        Icon(Icons.Default.Refresh, contentDescription = null)
                        Text("  Sync")
                    }
                }

                Text(
                    text = "Pairing: ${if (state.isPaired) state.deviceNickname else "Not Paired"}\n" +
                        "Listener: ${if (state.notificationPermissionGranted && state.listenerOptInEnabled) "Active (WhatsApp Only)" else "Inactive"}\n" +
                        "AI Provider: ${state.aiProvider} · ${state.aiModel}\n" +
                        "Monthly Cap: $${"%.2f".format(state.monthlySpendLimitUsd)} (Used: $${"%.4f".format(state.estimatedSpendUsdMonth)})\n" +
                        "Daily AI Quota: ${state.status?.requestsUsedToday ?: 0} / ${state.status?.dailyRequestLimit ?: 250}",
                    style = MaterialTheme.typography.bodyMedium,
                    color = MaterialTheme.colorScheme.onSurfaceVariant,
                )

                Row(horizontalArrangement = Arrangement.spacedBy(10.dp)) {
                    if (!state.isPaired) {
                        Button(onClick = onOpenPairing) {
                            Text("Pair Device")
                        }
                    }
                    OutlinedButton(onClick = onToggleEmergencyPause) {
                        Icon(
                            imageVector = if (state.status?.emergencyPause == true) Icons.Default.PlayCircle else Icons.Default.PauseCircle,
                            contentDescription = null,
                        )
                        Text(if (state.status?.emergencyPause == true) "  Resume" else "  Emergency Pause")
                    }
                }
            }
        }

        Card(
            border = BorderStroke(1.dp, luxury.borderSubtle),
            colors = CardDefaults.cardColors(containerColor = luxury.surfaceCard),
        ) {
            Column(
                modifier = Modifier.padding(16.dp),
                verticalArrangement = Arrangement.spacedBy(8.dp),
            ) {
                Row(
                    modifier = Modifier.fillMaxWidth(),
                    horizontalArrangement = Arrangement.SpaceBetween,
                    verticalAlignment = Alignment.CenterVertically,
                ) {
                    Text("Daily Planner & Smart Reminders", style = MaterialTheme.typography.titleMedium)
                    OutlinedButton(onClick = onOpenPlanner) {
                        Text("Open Planner")
                    }
                }
                val dash = state.plannerDashboard
                Text(
                    text = "Done: ${dash.stats.completionRatePercent}% · Pending: ${dash.stats.pendingCount} · Overdue: ${dash.stats.overdueCount} · Due Reminders: ${dash.dueOrMissedReminders.size} · Active Rules: ${dash.activeAutomations.size}",
                    style = MaterialTheme.typography.labelMedium,
                    color = MaterialTheme.colorScheme.primary,
                )
                dash.dueOrMissedReminders.take(2).forEach { rem ->
                    Row(
                        modifier = Modifier.fillMaxWidth(),
                        horizontalArrangement = Arrangement.SpaceBetween,
                        verticalAlignment = Alignment.CenterVertically,
                    ) {
                        Text(
                            text = "${rem.title} (${rem.scheduledTime})",
                            style = MaterialTheme.typography.bodySmall,
                            modifier = Modifier.weight(1f),
                        )
                        OutlinedButton(
                            onClick = { onQuickSnoozeReminder(rem.id, 10) },
                            enabled = state.status?.emergencyPause != true && !state.isRevoked,
                        ) {
                            Text("Snooze 10m")
                        }
                    }
                }
                dash.todaysTasks.filter { it.status != "completed" }.take(2).forEach { task ->
                    Row(
                        modifier = Modifier.fillMaxWidth(),
                        horizontalArrangement = Arrangement.SpaceBetween,
                        verticalAlignment = Alignment.CenterVertically,
                    ) {
                        Text(
                            text = "${task.title} (${task.priority})",
                            style = MaterialTheme.typography.bodySmall,
                            modifier = Modifier.weight(1f),
                        )
                        OutlinedButton(
                            onClick = { onQuickCompleteTask(task.id) },
                            enabled = state.status?.emergencyPause != true && !state.isRevoked,
                        ) {
                            Text("Done")
                        }
                    }
                }
            }
        }

        Card(
            border = BorderStroke(1.dp, luxury.borderSubtle),
            colors = CardDefaults.cardColors(containerColor = luxury.surfaceCard),
        ) {
            Column(
                modifier = Modifier.padding(16.dp),
                verticalArrangement = Arrangement.spacedBy(8.dp),
            ) {
                Row(
                    modifier = Modifier.fillMaxWidth(),
                    horizontalArrangement = Arrangement.SpaceBetween,
                    verticalAlignment = Alignment.CenterVertically,
                ) {
                    Text("Communication Intelligence (Phase 7)", style = MaterialTheme.typography.titleMedium)
                    OutlinedButton(onClick = onOpenIntelligence) {
                        Text("Open Inbox")
                    }
                }
                Text(
                    text = "Needs Response: ${state.commMetrics.needsResponseCount} · Critical: ${state.commMetrics.criticalCount} · Missed Calls: ${state.commMetrics.missedCallsCount} · Suggestions: ${state.commMetrics.pendingSuggestionsCount}",
                    style = MaterialTheme.typography.labelMedium,
                    color = MaterialTheme.colorScheme.primary,
                )
                Text(
                    text = state.commMetrics.coverageNote,
                    style = MaterialTheme.typography.labelSmall,
                    color = MaterialTheme.colorScheme.onSurfaceVariant,
                )
            }
        }

        if (state.phaseStatuses.isNotEmpty()) {
            Card(
            border = BorderStroke(1.dp, luxury.borderSubtle),
            colors = CardDefaults.cardColors(containerColor = luxury.surfaceCard),
        ) {
                Column(
                    modifier = Modifier.padding(16.dp),
                    verticalArrangement = Arrangement.spacedBy(6.dp),
                ) {
                    Text("Ecosystem Phase Status (Phases 1–10)", style = MaterialTheme.typography.titleMedium)
                    state.phaseStatuses.forEach { phase ->
                        Text(
                            text = "P${phase.phase} · ${phase.title}: ${phase.status} (Web: ${phase.webStatus} · API: ${phase.backendStatus} · Android: ${phase.androidStatus})",
                            style = MaterialTheme.typography.labelSmall,
                            color = MaterialTheme.colorScheme.onSurfaceVariant,
                        )
                    }
                }
            }
        }

        Text(
            text = "Captured WhatsApp Notifications (${state.notifications.size})",
            style = MaterialTheme.typography.titleMedium,
        )

        if (state.notifications.isEmpty()) {
            Card(
            border = BorderStroke(1.dp, luxury.borderSubtle),
            colors = CardDefaults.cardColors(containerColor = luxury.surfaceCard),
        ) {
                Text(
                    text = "No WhatsApp notifications captured yet. Real incoming notifications appear here once paired and Notification Listener access is granted.",
                    style = MaterialTheme.typography.bodyMedium,
                    color = MaterialTheme.colorScheme.onSurfaceVariant,
                    modifier = Modifier.padding(18.dp),
                )
            }
        } else {
            state.notifications.forEach { item ->
                Card(
            border = BorderStroke(1.dp, luxury.borderSubtle),
            colors = CardDefaults.cardColors(containerColor = luxury.surfaceCard),
        ) {
                    Column(
                        modifier = Modifier.padding(16.dp),
                        verticalArrangement = Arrangement.spacedBy(6.dp),
                    ) {
                        Row(
                            modifier = Modifier.fillMaxWidth(),
                            horizontalArrangement = Arrangement.SpaceBetween,
                        ) {
                            Text(item.senderName, style = MaterialTheme.typography.titleMedium)
                            Text(
                                text = item.actionStatus,
                                style = MaterialTheme.typography.labelMedium,
                                color = MaterialTheme.colorScheme.primary,
                            )
                        }
                        Text(item.messageText, style = MaterialTheme.typography.bodyMedium)
                        Text(
                            text = "${item.packageName} · RemoteInput: ${if (item.remoteInputAvailable) "Ready" else "Intent Fallback"}",
                            style = MaterialTheme.typography.labelMedium,
                            color = MaterialTheme.colorScheme.onSurfaceVariant,
                        )
                        OutlinedButton(
                            onClick = {
                                replyTarget = item
                                draftReplyText = ""
                            },
                            enabled = state.status?.emergencyPause != true && !state.isRevoked,
                        ) {
                            Icon(Icons.Default.Reply, contentDescription = null)
                            Text("  Prepare Approved Reply")
                        }
                    }
                }
            }
        }
    }

    val target = replyTarget
    if (target != null) {
        AlertDialog(
            containerColor = luxury.surfaceElevated,
            onDismissRequest = { replyTarget = null },
            title = { Text("Confirm WhatsApp Reply", color = luxury.textPrimary) },
            text = {
                Column(verticalArrangement = Arrangement.spacedBy(10.dp)) {
                    Text(
                        text = "Replying to ${target.senderName}. No message is sent without your explicit approval.",
                        style = MaterialTheme.typography.bodyMedium,
                        color = luxury.textSecondary,
                    )
                    OutlinedTextField(
                        value = draftReplyText,
                        onValueChange = { draftReplyText = it },
                        label = { Text("Approved reply text") },
                        colors = OutlinedTextFieldDefaults.colors(
                            focusedContainerColor = luxury.inputSurface,
                            unfocusedContainerColor = luxury.inputSurface,
                            focusedBorderColor = luxury.accentPrimary,
                            unfocusedBorderColor = luxury.borderSubtle,
                        ),
                        modifier = Modifier.fillMaxWidth(),
                    )
                }
            },
            confirmButton = {
                Button(
                    onClick = {
                        onExecuteApprovedReply(target, draftReplyText)
                        replyTarget = null
                    },
                    enabled = draftReplyText.isNotBlank(),
                ) {
                    Text("Approve & Send")
                }
            },
            dismissButton = {
                TextButton(onClick = { replyTarget = null }) {
                    Text("Cancel")
                }
            },
        )
    }
}

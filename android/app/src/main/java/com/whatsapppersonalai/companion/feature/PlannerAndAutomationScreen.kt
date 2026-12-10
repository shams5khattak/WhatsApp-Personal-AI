package com.whatsapppersonalai.companion.feature

import android.Manifest
import android.os.Build
import androidx.activity.compose.rememberLauncherForActivityResult
import androidx.activity.result.contract.ActivityResultContracts
import androidx.compose.foundation.BorderStroke
import androidx.compose.foundation.horizontalScroll
import androidx.compose.foundation.layout.Arrangement
import androidx.compose.foundation.layout.Column
import androidx.compose.foundation.layout.Row
import androidx.compose.foundation.layout.fillMaxSize
import androidx.compose.foundation.layout.fillMaxWidth
import androidx.compose.foundation.layout.padding
import androidx.compose.foundation.rememberScrollState
import androidx.compose.foundation.verticalScroll
import androidx.compose.material.icons.Icons
import androidx.compose.material.icons.filled.Add
import androidx.compose.material.icons.filled.Alarm
import androidx.compose.material.icons.filled.Check
import androidx.compose.material.icons.filled.Delete
import androidx.compose.material.icons.filled.Notifications
import androidx.compose.material.icons.filled.PlayArrow
import androidx.compose.material.icons.filled.Refresh
import androidx.compose.material.icons.filled.Snooze
import androidx.compose.material.icons.filled.Warning
import androidx.compose.material3.AlertDialog
import androidx.compose.material3.Button
import androidx.compose.material3.Card
import androidx.compose.material3.CardDefaults
import androidx.compose.material3.Icon
import androidx.compose.material3.MaterialTheme
import androidx.compose.material3.OutlinedButton
import androidx.compose.material3.OutlinedTextField
import androidx.compose.material3.OutlinedTextFieldDefaults
import androidx.compose.material3.Switch
import androidx.compose.material3.Text
import androidx.compose.material3.TextButton
import androidx.compose.runtime.Composable
import androidx.compose.runtime.getValue
import androidx.compose.runtime.mutableStateOf
import androidx.compose.runtime.remember
import androidx.compose.runtime.setValue
import androidx.compose.ui.Alignment
import androidx.compose.ui.Modifier
import androidx.compose.ui.platform.LocalContext
import androidx.compose.ui.unit.dp
import com.whatsapppersonalai.companion.core.theme.LocalLuxuryTokens
import com.whatsapppersonalai.companion.core.theme.LuxuryFadeSlide
import com.whatsapppersonalai.companion.data.reminders.ReminderNotificationHelper

@Composable
fun PlannerAndAutomationScreen(
    state: CompanionUiState,
    onRefreshPlanner: () -> Unit,
    onCreateTask: (title: String, priority: String, category: String, scheduleText: String, recurrence: String) -> Unit,
    onCompleteTask: (taskId: String) -> Unit,
    onDeleteTask: (taskId: String) -> Unit,
    onCreateReminder: (title: String, message: String, scheduleText: String, recurrence: String) -> Unit,
    onReconcileReminders: () -> Unit,
    onSnoozeReminder: (reminderId: String, minutes: Int) -> Unit,
    onCompleteReminder: (reminderId: String) -> Unit,
    onCancelReminder: (reminderId: String) -> Unit,
    onDeleteReminder: (reminderId: String) -> Unit,
    onCreateAutomation: (name: String, triggerType: String, actionType: String, keywordsCsv: String, senderMatch: String) -> Unit,
    onToggleAutomation: (ruleId: String, enabled: Boolean) -> Unit,
    onRunAutomation: (ruleId: String) -> Unit,
    onDeleteAutomation: (ruleId: String) -> Unit,
    onPermissionUpdated: () -> Unit,
) {
    val context = LocalContext.current
    val luxury = LocalLuxuryTokens.current
    val isPaused = state.status?.emergencyPause == true || state.isRevoked
    val hasPostNotifPermission = remember(state.postNotificationsGranted, context) {
        state.postNotificationsGranted || ReminderNotificationHelper.hasNotificationPermission(context)
    }

    val notifPermLauncher = rememberLauncherForActivityResult(
        ActivityResultContracts.RequestPermission(),
    ) {
        onPermissionUpdated()
    }

    var section by remember { mutableStateOf("tasks") } // tasks | reminders | automations
    var showTaskDialog by remember { mutableStateOf(false) }
    var showReminderDialog by remember { mutableStateOf(false) }
    var showAutomationDialog by remember { mutableStateOf(false) }

    Column(
        modifier = Modifier
            .fillMaxSize()
            .verticalScroll(rememberScrollState())
            .padding(16.dp),
        verticalArrangement = Arrangement.spacedBy(14.dp),
    ) {
        if (isPaused) {
            Card(colors = CardDefaults.cardColors(containerColor = MaterialTheme.colorScheme.error.copy(alpha = 0.14f))) {
                Row(
                    modifier = Modifier.padding(14.dp),
                    verticalAlignment = Alignment.CenterVertically,
                    horizontalArrangement = Arrangement.spacedBy(8.dp),
                ) {
                    Icon(Icons.Default.Warning, contentDescription = null, tint = MaterialTheme.colorScheme.error)
                    Text(
                        text = "Emergency Pause is active. Task edits, reminders, and automations are paused.",
                        style = MaterialTheme.typography.bodyMedium,
                        color = MaterialTheme.colorScheme.error,
                    )
                }
            }
        }

        Card(
                            border = BorderStroke(1.dp, luxury.borderSubtle),
                            colors = CardDefaults.cardColors(containerColor = luxury.surfaceCard),
                        ) {
            Column(
                modifier = Modifier.padding(16.dp),
                verticalArrangement = Arrangement.spacedBy(10.dp),
            ) {
                Row(
                    modifier = Modifier.fillMaxWidth(),
                    horizontalArrangement = Arrangement.SpaceBetween,
                    verticalAlignment = Alignment.CenterVertically,
                ) {
                    Column(modifier = Modifier.weight(1f)) {
                        Text("Daily Planner & Automations", style = MaterialTheme.typography.titleMedium)
                        Text(
                            text = "Done ${state.taskStats.completionRatePercent}% · Pending ${state.taskStats.pendingCount} · Overdue ${state.taskStats.overdueCount} · Due Today ${state.taskStats.dueTodayCount}",
                            style = MaterialTheme.typography.labelMedium,
                            color = MaterialTheme.colorScheme.primary,
                        )
                    }
                    OutlinedButton(onClick = onRefreshPlanner, enabled = !state.plannerBusy) {
                        Icon(Icons.Default.Refresh, contentDescription = null)
                        Text(if (state.plannerBusy) " Sync" else " Refresh")
                    }
                }

                Row(
                    modifier = Modifier.horizontalScroll(rememberScrollState()),
                    horizontalArrangement = Arrangement.spacedBy(8.dp),
                ) {
                    listOf(
                        "tasks" to "Tasks (${state.tasks.size})",
                        "reminders" to "Reminders (${state.reminders.size})",
                        "automations" to "Rules (${state.automationRules.size})",
                    ).forEach { (key, label) ->
                        if (section == key) {
                            Button(onClick = { section = key }) { Text(label) }
                        } else {
                            OutlinedButton(onClick = { section = key }) { Text(label) }
                        }
                    }
                }
            }
        }

        LuxuryFadeSlide(visible = section == "tasks") {
            Column(verticalArrangement = Arrangement.spacedBy(10.dp)) {
                Row(
                    modifier = Modifier.fillMaxWidth(),
                    horizontalArrangement = Arrangement.SpaceBetween,
                    verticalAlignment = Alignment.CenterVertically,
                ) {
                    Text("Tasks & Recurring Schedule", style = MaterialTheme.typography.titleMedium)
                    Button(onClick = { showTaskDialog = true }, enabled = !isPaused) {
                        Icon(Icons.Default.Add, contentDescription = null)
                        Text(" New Task")
                    }
                }

                if (state.tasks.isEmpty()) {
                    Card(
                            border = BorderStroke(1.dp, luxury.borderSubtle),
                            colors = CardDefaults.cardColors(containerColor = luxury.surfaceCard),
                        ) {
                        Text(
                            text = "No tasks yet. Create one manually, type a schedule in English, Urdu, or Roman Urdu, or convert a WhatsApp suggestion.",
                            style = MaterialTheme.typography.bodyMedium,
                            color = MaterialTheme.colorScheme.onSurfaceVariant,
                            modifier = Modifier.padding(18.dp),
                        )
                    }
                } else {
                    state.tasks.forEach { task ->
                        val isDone = task.status == "completed"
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
                                    verticalAlignment = Alignment.CenterVertically,
                                ) {
                                    Text(
                                        text = task.title,
                                        style = MaterialTheme.typography.titleMedium,
                                        modifier = Modifier.weight(1f),
                                    )
                                    Text(
                                        text = "${task.priority.uppercase()} · ${task.status}",
                                        style = MaterialTheme.typography.labelMedium,
                                        color = when {
                                            isDone -> luxury.success
                                            task.priority == "critical" -> luxury.danger
                                            task.priority == "high" -> luxury.warning
                                            else -> MaterialTheme.colorScheme.primary
                                        },
                                    )
                                }
                                if (task.description.isNotBlank()) {
                                    Text(
                                        text = task.description,
                                        style = MaterialTheme.typography.bodyMedium,
                                        color = MaterialTheme.colorScheme.onSurfaceVariant,
                                    )
                                }
                                Text(
                                    text = buildList {
                                        add("Category: ${task.category}")
                                        if (!task.dueDate.isNullOrBlank()) {
                                            add("Due: ${task.dueDate}${task.dueTime?.let { " $it" } ?: ""}")
                                        }
                                        if (task.recurrence != "none") add("Repeat: ${task.recurrence}")
                                        if (!task.contactName.isNullOrBlank()) add("Contact: ${task.contactName}")
                                    }.joinToString(" · "),
                                    style = MaterialTheme.typography.labelSmall,
                                    color = MaterialTheme.colorScheme.onSurfaceVariant,
                                )
                                Row(horizontalArrangement = Arrangement.spacedBy(8.dp)) {
                                    if (!isDone) {
                                        Button(
                                            onClick = { onCompleteTask(task.id) },
                                            enabled = !isPaused && !state.plannerBusy,
                                        ) {
                                            Icon(Icons.Default.Check, contentDescription = null)
                                            Text(" Complete")
                                        }
                                    }
                                    OutlinedButton(
                                        onClick = { onDeleteTask(task.id) },
                                        enabled = !isPaused && !state.plannerBusy,
                                    ) {
                                        Icon(Icons.Default.Delete, contentDescription = null)
                                        Text(" Delete")
                                    }
                                }
                            }
                        }
                    }
                }
            }
        }

        LuxuryFadeSlide(visible = section == "reminders") {
            Column(verticalArrangement = Arrangement.spacedBy(10.dp)) {
                if (!hasPostNotifPermission && Build.VERSION.SDK_INT >= Build.VERSION_CODES.TIRAMISU) {
                    Card(colors = CardDefaults.cardColors(containerColor = MaterialTheme.colorScheme.surfaceVariant)) {
                        Column(
                            modifier = Modifier.padding(14.dp),
                            verticalArrangement = Arrangement.spacedBy(8.dp),
                        ) {
                            Text(
                                text = "Notification permission is not granted yet. Enable notifications so local reminder alarms appear on time.",
                                style = MaterialTheme.typography.bodyMedium,
                            )
                            Button(onClick = { notifPermLauncher.launch(Manifest.permission.POST_NOTIFICATIONS) }) {
                                Icon(Icons.Default.Notifications, contentDescription = null)
                                Text(" Grant Notification Permission")
                            }
                        }
                    }
                }

                Row(
                    modifier = Modifier.fillMaxWidth(),
                    horizontalArrangement = Arrangement.SpaceBetween,
                    verticalAlignment = Alignment.CenterVertically,
                ) {
                    Row(horizontalArrangement = Arrangement.spacedBy(8.dp)) {
                        Button(onClick = { showReminderDialog = true }, enabled = !isPaused) {
                            Icon(Icons.Default.Alarm, contentDescription = null)
                            Text(" New Reminder")
                        }
                        OutlinedButton(onClick = onReconcileReminders, enabled = !isPaused && !state.plannerBusy) {
                            Text("Check Due")
                        }
                    }
                }

                if (state.reminders.isEmpty()) {
                    Card(
                            border = BorderStroke(1.dp, luxury.borderSubtle),
                            colors = CardDefaults.cardColors(containerColor = luxury.surfaceCard),
                        ) {
                        Text(
                            text = "No smart reminders scheduled yet.",
                            style = MaterialTheme.typography.bodyMedium,
                            color = MaterialTheme.colorScheme.onSurfaceVariant,
                            modifier = Modifier.padding(18.dp),
                        )
                    }
                } else {
                    state.reminders.forEach { reminder ->
                        val isClosed = reminder.status == "completed" || reminder.status == "cancelled"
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
                                    Text(
                                        text = reminder.title,
                                        style = MaterialTheme.typography.titleMedium,
                                        modifier = Modifier.weight(1f),
                                    )
                                    Text(
                                        text = "${reminder.status} · ${reminder.deliveryStatus}",
                                        style = MaterialTheme.typography.labelMedium,
                                        color = when {
                                            reminder.deliveryStatus == "missed_catchup" -> luxury.danger
                                            reminder.deliveryStatus == "delivered" -> luxury.warning
                                            reminder.status == "completed" -> luxury.success
                                            else -> MaterialTheme.colorScheme.primary
                                        },
                                    )
                                }
                                if (reminder.message.isNotBlank()) {
                                    Text(reminder.message, style = MaterialTheme.typography.bodyMedium)
                                }
                                Text(
                                    text = "${reminder.scheduledDate} ${reminder.scheduledTime} (${reminder.timezone}) · Repeat: ${reminder.recurrence}",
                                    style = MaterialTheme.typography.labelSmall,
                                    color = MaterialTheme.colorScheme.onSurfaceVariant,
                                )
                                Row(
                                    modifier = Modifier.horizontalScroll(rememberScrollState()),
                                    horizontalArrangement = Arrangement.spacedBy(8.dp),
                                ) {
                                    if (!isClosed) {
                                        OutlinedButton(
                                            onClick = { onSnoozeReminder(reminder.id, 10) },
                                            enabled = !isPaused && !state.plannerBusy,
                                        ) {
                                            Icon(Icons.Default.Snooze, contentDescription = null)
                                            Text(" +10m")
                                        }
                                        OutlinedButton(
                                            onClick = { onSnoozeReminder(reminder.id, 30) },
                                            enabled = !isPaused && !state.plannerBusy,
                                        ) {
                                            Text("+30m")
                                        }
                                        Button(
                                            onClick = { onCompleteReminder(reminder.id) },
                                            enabled = !isPaused && !state.plannerBusy,
                                        ) {
                                            Text("Done")
                                        }
                                        OutlinedButton(
                                            onClick = { onCancelReminder(reminder.id) },
                                            enabled = !isPaused && !state.plannerBusy,
                                        ) {
                                            Text("Cancel")
                                        }
                                    }
                                    OutlinedButton(
                                        onClick = { onDeleteReminder(reminder.id) },
                                        enabled = !isPaused && !state.plannerBusy,
                                    ) {
                                        Text("Delete")
                                    }
                                }
                            }
                        }
                    }
                }
            }
        }

        LuxuryFadeSlide(visible = section == "automations") {
            Column(verticalArrangement = Arrangement.spacedBy(10.dp)) {
                Row(
                    modifier = Modifier.fillMaxWidth(),
                    horizontalArrangement = Arrangement.SpaceBetween,
                    verticalAlignment = Alignment.CenterVertically,
                ) {
                    Text("Safe Automation Rules", style = MaterialTheme.typography.titleMedium)
                    Button(onClick = { showAutomationDialog = true }, enabled = !isPaused) {
                        Icon(Icons.Default.Add, contentDescription = null)
                        Text(" New Rule")
                    }
                }
                Text(
                    text = "WhatsApp reply actions remain confirmation-gated and never auto-send without explicit approval.",
                    style = MaterialTheme.typography.labelSmall,
                    color = MaterialTheme.colorScheme.onSurfaceVariant,
                )

                if (state.automationRules.isEmpty()) {
                    Card(
                            border = BorderStroke(1.dp, luxury.borderSubtle),
                            colors = CardDefaults.cardColors(containerColor = luxury.surfaceCard),
                        ) {
                        Text(
                            text = "No automation rules configured yet.",
                            style = MaterialTheme.typography.bodyMedium,
                            color = MaterialTheme.colorScheme.onSurfaceVariant,
                            modifier = Modifier.padding(18.dp),
                        )
                    }
                } else {
                    state.automationRules.forEach { rule ->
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
                                    verticalAlignment = Alignment.CenterVertically,
                                ) {
                                    Column(modifier = Modifier.weight(1f)) {
                                        Text(rule.name, style = MaterialTheme.typography.titleMedium)
                                        Text(
                                            text = "${rule.triggerType} -> ${rule.actionType}",
                                            style = MaterialTheme.typography.labelSmall,
                                            color = MaterialTheme.colorScheme.primary,
                                        )
                                    }
                                    Switch(
                                        checked = rule.enabled,
                                        onCheckedChange = { onToggleAutomation(rule.id, it) },
                                        enabled = !isPaused && !state.plannerBusy,
                                    )
                                }
                                Text(
                                    text = "Last: ${rule.lastStatus} · Runs: ${rule.runCount} · Approval Gate: ${if (rule.requiresUserApproval) "Required" else "Follow-up Only"}",
                                    style = MaterialTheme.typography.labelSmall,
                                    color = MaterialTheme.colorScheme.onSurfaceVariant,
                                )
                                Row(horizontalArrangement = Arrangement.spacedBy(8.dp)) {
                                    OutlinedButton(
                                        onClick = { onRunAutomation(rule.id) },
                                        enabled = !isPaused && rule.enabled && !state.plannerBusy,
                                    ) {
                                        Icon(Icons.Default.PlayArrow, contentDescription = null)
                                        Text(" Run Now")
                                    }
                                    OutlinedButton(
                                        onClick = { onDeleteAutomation(rule.id) },
                                        enabled = !isPaused && !state.plannerBusy,
                                    ) {
                                        Icon(Icons.Default.Delete, contentDescription = null)
                                        Text(" Delete")
                                    }
                                }
                            }
                        }
                    }
                }

                if (state.automationExecutions.isNotEmpty()) {
                    Text(
                        text = "Recent Execution Logs (${state.automationExecutions.size})",
                        style = MaterialTheme.typography.titleMedium,
                    )
                    state.automationExecutions.take(8).forEach { log ->
                        Card(colors = CardDefaults.cardColors(containerColor = MaterialTheme.colorScheme.surfaceVariant)) {
                            Column(
                                modifier = Modifier.padding(12.dp),
                                verticalArrangement = Arrangement.spacedBy(4.dp),
                            ) {
                                Text(
                                    text = "${log.ruleName} · ${log.status} (Attempt #${log.attemptNumber})",
                                    style = MaterialTheme.typography.labelMedium,
                                    color = MaterialTheme.colorScheme.primary,
                                )
                                Text(log.summary, style = MaterialTheme.typography.bodySmall)
                            }
                        }
                    }
                }
            }
        }
    }

    if (showTaskDialog) {
        CreateTaskDialog(
            onDismiss = { showTaskDialog = false },
            onSubmit = { title, priority, category, scheduleText, recurrence ->
                onCreateTask(title, priority, category, scheduleText, recurrence)
                showTaskDialog = false
            },
        )
    }

    if (showReminderDialog) {
        CreateReminderDialog(
            onDismiss = { showReminderDialog = false },
            onSubmit = { title, message, scheduleText, recurrence ->
                onCreateReminder(title, message, scheduleText, recurrence)
                showReminderDialog = false
            },
        )
    }

    if (showAutomationDialog) {
        CreateAutomationDialog(
            onDismiss = { showAutomationDialog = false },
            onSubmit = { name, trigger, action, keywords, sender ->
                onCreateAutomation(name, trigger, action, keywords, sender)
                showAutomationDialog = false
            },
        )
    }
}

@Composable
private fun CreateTaskDialog(
    onDismiss: () -> Unit,
    onSubmit: (title: String, priority: String, category: String, scheduleText: String, recurrence: String) -> Unit,
) {
    val luxury = LocalLuxuryTokens.current
    val inputColors = OutlinedTextFieldDefaults.colors(
        focusedContainerColor = luxury.inputSurface,
        unfocusedContainerColor = luxury.inputSurface,
        focusedBorderColor = luxury.accentPrimary,
        unfocusedBorderColor = luxury.borderSubtle,
    )
    var title by remember { mutableStateOf("") }
    var scheduleText by remember { mutableStateOf("") }
    var priority by remember { mutableStateOf("high") }
    var category by remember { mutableStateOf("work") }
    var recurrence by remember { mutableStateOf("none") }

    AlertDialog(
        containerColor = luxury.surfaceElevated,
        onDismissRequest = onDismiss,
        title = { Text("Create Task", color = luxury.textPrimary) },
        text = {
            Column(verticalArrangement = Arrangement.spacedBy(8.dp)) {
                OutlinedTextField(
                    value = title,
                    onValueChange = { title = it },
                    label = { Text("Task title") },
                    colors = inputColors,
                    modifier = Modifier.fillMaxWidth(),
                )
                OutlinedTextField(
                    value = scheduleText,
                    onValueChange = { scheduleText = it },
                    label = { Text("Natural schedule (EN / UR / Roman Urdu)") },
                    placeholder = { Text("e.g. kal subah 10 baje or tomorrow 3pm") },
                    colors = inputColors,
                    modifier = Modifier.fillMaxWidth(),
                )
                Row(
                    modifier = Modifier.horizontalScroll(rememberScrollState()),
                    horizontalArrangement = Arrangement.spacedBy(6.dp),
                ) {
                    listOf("critical", "high", "normal", "low").forEach { p ->
                        if (priority == p) Button(onClick = { priority = p }) { Text(p) }
                        else OutlinedButton(onClick = { priority = p }) { Text(p) }
                    }
                }
                Row(
                    modifier = Modifier.horizontalScroll(rememberScrollState()),
                    horizontalArrangement = Arrangement.spacedBy(6.dp),
                ) {
                    listOf("none", "daily", "weekly", "weekdays").forEach { r ->
                        if (recurrence == r) Button(onClick = { recurrence = r }) { Text(r) }
                        else OutlinedButton(onClick = { recurrence = r }) { Text(r) }
                    }
                }
            }
        },
        confirmButton = {
            Button(
                onClick = { onSubmit(title, priority, category, scheduleText, recurrence) },
                enabled = title.isNotBlank(),
            ) {
                Text("Save Task")
            }
        },
        dismissButton = {
            TextButton(onClick = onDismiss) { Text("Cancel") }
        },
    )
}

@Composable
private fun CreateReminderDialog(
    onDismiss: () -> Unit,
    onSubmit: (title: String, message: String, scheduleText: String, recurrence: String) -> Unit,
) {
    val luxury = LocalLuxuryTokens.current
    val inputColors = OutlinedTextFieldDefaults.colors(
        focusedContainerColor = luxury.inputSurface,
        unfocusedContainerColor = luxury.inputSurface,
        focusedBorderColor = luxury.accentPrimary,
        unfocusedBorderColor = luxury.borderSubtle,
    )
    var title by remember { mutableStateOf("") }
    var message by remember { mutableStateOf("") }
    var scheduleText by remember { mutableStateOf("") }
    var recurrence by remember { mutableStateOf("none") }

    AlertDialog(
        containerColor = luxury.surfaceElevated,
        onDismissRequest = onDismiss,
        title = { Text("Schedule Smart Reminder", color = luxury.textPrimary) },
        text = {
            Column(verticalArrangement = Arrangement.spacedBy(8.dp)) {
                OutlinedTextField(
                    value = title,
                    onValueChange = { title = it },
                    label = { Text("Reminder title") },
                    colors = inputColors,
                    modifier = Modifier.fillMaxWidth(),
                )
                OutlinedTextField(
                    value = scheduleText,
                    onValueChange = { scheduleText = it },
                    label = { Text("When (EN / UR / Roman Urdu)") },
                    placeholder = { Text("e.g. rozana subah 9 baje or in 20 minutes") },
                    colors = inputColors,
                    modifier = Modifier.fillMaxWidth(),
                )
                OutlinedTextField(
                    value = message,
                    onValueChange = { message = it },
                    label = { Text("Notes (optional)") },
                    colors = inputColors,
                    modifier = Modifier.fillMaxWidth(),
                )
                Row(
                    modifier = Modifier.horizontalScroll(rememberScrollState()),
                    horizontalArrangement = Arrangement.spacedBy(6.dp),
                ) {
                    listOf("none", "daily", "weekly", "weekdays").forEach { r ->
                        if (recurrence == r) Button(onClick = { recurrence = r }) { Text(r) }
                        else OutlinedButton(onClick = { recurrence = r }) { Text(r) }
                    }
                }
            }
        },
        confirmButton = {
            Button(
                onClick = { onSubmit(title, message, scheduleText, recurrence) },
                enabled = title.isNotBlank(),
            ) {
                Text("Schedule")
            }
        },
        dismissButton = {
            TextButton(onClick = onDismiss) { Text("Cancel") }
        },
    )
}

@Composable
private fun CreateAutomationDialog(
    onDismiss: () -> Unit,
    onSubmit: (name: String, trigger: String, action: String, keywords: String, sender: String) -> Unit,
) {
    val luxury = LocalLuxuryTokens.current
    val inputColors = OutlinedTextFieldDefaults.colors(
        focusedContainerColor = luxury.inputSurface,
        unfocusedContainerColor = luxury.inputSurface,
        focusedBorderColor = luxury.accentPrimary,
        unfocusedBorderColor = luxury.borderSubtle,
    )
    var name by remember { mutableStateOf("") }
    var trigger by remember { mutableStateOf("whatsapp_message_received") }
    var action by remember { mutableStateOf("create_followup_task") }
    var keywords by remember { mutableStateOf("") }
    var sender by remember { mutableStateOf("") }

    AlertDialog(
        containerColor = luxury.surfaceElevated,
        onDismissRequest = onDismiss,
        title = { Text("Create Automation Rule", color = luxury.textPrimary) },
        text = {
            Column(verticalArrangement = Arrangement.spacedBy(8.dp)) {
                OutlinedTextField(
                    value = name,
                    onValueChange = { name = it },
                    label = { Text("Rule name") },
                    colors = inputColors,
                    modifier = Modifier.fillMaxWidth(),
                )
                Text("Trigger", style = MaterialTheme.typography.labelMedium)
                Row(
                    modifier = Modifier.horizontalScroll(rememberScrollState()),
                    horizontalArrangement = Arrangement.spacedBy(6.dp),
                ) {
                    listOf(
                        "whatsapp_message_received",
                        "whatsapp_missed_call",
                        "high_priority_event",
                        "keyword_match",
                    ).forEach { t ->
                        if (trigger == t) Button(onClick = { trigger = t }) { Text(t) }
                        else OutlinedButton(onClick = { trigger = t }) { Text(t) }
                    }
                }
                Text("Safe Action", style = MaterialTheme.typography.labelMedium)
                Row(
                    modifier = Modifier.horizontalScroll(rememberScrollState()),
                    horizontalArrangement = Arrangement.spacedBy(6.dp),
                ) {
                    listOf(
                        "create_followup_task",
                        "create_smart_reminder",
                        "prepare_whatsapp_reply_draft",
                    ).forEach { a ->
                        if (action == a) Button(onClick = { action = a }) { Text(a) }
                        else OutlinedButton(onClick = { action = a }) { Text(a) }
                    }
                }
                OutlinedTextField(
                    value = keywords,
                    onValueChange = { keywords = it },
                    label = { Text("Keywords (comma separated)") },
                    colors = inputColors,
                    modifier = Modifier.fillMaxWidth(),
                )
                OutlinedTextField(
                    value = sender,
                    onValueChange = { sender = it },
                    label = { Text("Sender match (optional)") },
                    colors = inputColors,
                    modifier = Modifier.fillMaxWidth(),
                )
            }
        },
        confirmButton = {
            Button(
                onClick = { onSubmit(name, trigger, action, keywords, sender) },
                enabled = name.isNotBlank(),
            ) {
                Text("Create Rule")
            }
        },
        dismissButton = {
            TextButton(onClick = onDismiss) { Text("Cancel") }
        },
    )
}

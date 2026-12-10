package com.whatsapppersonalai.companion.feature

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
import androidx.compose.material.icons.filled.AutoAwesome
import androidx.compose.material.icons.filled.Check
import androidx.compose.material.icons.filled.Close
import androidx.compose.material.icons.filled.PhoneMissed
import androidx.compose.material.icons.filled.Refresh
import androidx.compose.material.icons.filled.Send
import androidx.compose.material.icons.filled.Summarize
import androidx.compose.material3.Button
import androidx.compose.material3.Card
import androidx.compose.material3.CardDefaults
import androidx.compose.material3.Icon
import androidx.compose.material3.MaterialTheme
import androidx.compose.material3.OutlinedButton
import androidx.compose.material3.OutlinedTextField
import androidx.compose.material3.OutlinedTextFieldDefaults
import androidx.compose.material3.Text
import androidx.compose.runtime.Composable
import androidx.compose.runtime.getValue
import androidx.compose.runtime.mutableStateOf
import androidx.compose.runtime.remember
import androidx.compose.runtime.setValue
import androidx.compose.ui.Alignment
import androidx.compose.ui.Modifier
import androidx.compose.ui.unit.dp
import com.whatsapppersonalai.companion.core.network.CommunicationEventItem
import com.whatsapppersonalai.companion.core.network.SmartReplyDraftItem
import com.whatsapppersonalai.companion.core.theme.LocalLuxuryTokens
import com.whatsapppersonalai.companion.core.theme.LuxuryFadeSlide

@Composable
fun CommunicationIntelligenceScreen(
    state: CompanionUiState,
    onAnalyzeNotifications: () -> Unit,
    onGenerateDraft: (eventId: String, tone: String, language: String) -> Unit,
    onDraftAction: (draft: SmartReplyDraftItem, action: String, editedText: String?) -> Unit,
    onApproveAndDispatchDraft: (draft: SmartReplyDraftItem, editedText: String) -> Unit,
    onUpdateEventStatus: (eventId: String, responseStatus: String) -> Unit,
    onDecideSuggestion: (suggestionId: String, decision: String) -> Unit,
    onConvertSuggestion: (suggestionId: String, targetType: String) -> Unit,
    onGenerateSummary: (scope: String) -> Unit,
) {
    val luxury = LocalLuxuryTokens.current
    var sectionFilter by remember { mutableStateOf("triage") } // triage | missed_calls | drafts | suggestions
    var priorityFilter by remember { mutableStateOf("all") } // all | critical | high | needs_response
    var selectedTone by remember { mutableStateOf("polite") }
    var editingDraftId by remember { mutableStateOf<String?>(null) }
    var editingDraftText by remember { mutableStateOf("") }

    val isPaused = state.status?.emergencyPause == true || state.isRevoked
    val filteredEvents = remember(state.intelligenceEvents, priorityFilter, sectionFilter) {
        state.intelligenceEvents.filter { ev ->
            when {
                sectionFilter == "missed_calls" -> ev.eventType == "missed_call"
                priorityFilter == "critical" -> ev.priority == "critical"
                priorityFilter == "high" -> ev.priority == "high"
                priorityFilter == "needs_response" -> ev.responseStatus == "needs_response"
                else -> true
            }
        }
    }

    Column(
        modifier = Modifier
            .fillMaxSize()
            .verticalScroll(rememberScrollState())
            .padding(16.dp),
        verticalArrangement = Arrangement.spacedBy(14.dp),
    ) {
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
                        Text(
                            text = "Communication Intelligence (Phase 7)",
                            style = MaterialTheme.typography.titleMedium,
                        )
                        Text(
                            text = state.commMetrics.coverageNote,
                            style = MaterialTheme.typography.labelSmall,
                            color = MaterialTheme.colorScheme.onSurfaceVariant,
                        )
                    }
                    OutlinedButton(
                        onClick = onAnalyzeNotifications,
                        enabled = !isPaused && !state.intelBusy && state.notifications.isNotEmpty(),
                    ) {
                        Icon(Icons.Default.Refresh, contentDescription = null)
                        Text(if (state.intelBusy) " Working" else " Analyze")
                    }
                }

                Text(
                    text = "Needs Response: ${state.commMetrics.needsResponseCount} · Critical: ${state.commMetrics.criticalCount} · Missed Calls: ${state.commMetrics.missedCallsCount} · Pending Suggestions: ${state.commMetrics.pendingSuggestionsCount}",
                    style = MaterialTheme.typography.labelMedium,
                    color = MaterialTheme.colorScheme.primary,
                )

                Row(
                    modifier = Modifier.horizontalScroll(rememberScrollState()),
                    horizontalArrangement = Arrangement.spacedBy(8.dp),
                ) {
                    listOf(
                        "triage" to "Inbox (${state.intelligenceEvents.size})",
                        "missed_calls" to "Missed Calls (${state.commMetrics.missedCallsCount})",
                        "drafts" to "Drafts (${state.smartReplyDrafts.size})",
                        "suggestions" to "Suggestions (${state.commSuggestions.size})",
                    ).forEach { (key, label) ->
                        if (sectionFilter == key) {
                            Button(onClick = { sectionFilter = key }) { Text(label) }
                        } else {
                            OutlinedButton(onClick = { sectionFilter = key }) { Text(label) }
                        }
                    }
                }
            }
        }

        if (sectionFilter == "triage" || sectionFilter == "missed_calls") {
            if (sectionFilter == "triage") {
                Row(
                    modifier = Modifier.horizontalScroll(rememberScrollState()),
                    horizontalArrangement = Arrangement.spacedBy(6.dp),
                ) {
                    listOf(
                        "all" to "All",
                        "critical" to "Critical",
                        "high" to "High",
                        "needs_response" to "Needs Response",
                    ).forEach { (key, label) ->
                        if (priorityFilter == key) {
                            Button(onClick = { priorityFilter = key }) { Text(label) }
                        } else {
                            OutlinedButton(onClick = { priorityFilter = key }) { Text(label) }
                        }
                    }
                }
            }

            Row(
                modifier = Modifier.horizontalScroll(rememberScrollState()),
                horizontalArrangement = Arrangement.spacedBy(6.dp),
                verticalAlignment = Alignment.CenterVertically,
            ) {
                Text("Draft Tone:", style = MaterialTheme.typography.labelMedium)
                listOf("polite", "short", "formal", "friendly", "context_aware").forEach { tone ->
                    if (selectedTone == tone) {
                        Button(onClick = { selectedTone = tone }) { Text(tone) }
                    } else {
                        OutlinedButton(onClick = { selectedTone = tone }) { Text(tone) }
                    }
                }
            }

            if (filteredEvents.isEmpty()) {
                Card(
                    border = BorderStroke(1.dp, luxury.borderSubtle),
                    colors = CardDefaults.cardColors(containerColor = luxury.surfaceCard),
                ) {
                    Text(
                        text = if (state.notifications.isEmpty()) {
                            "No WhatsApp notifications captured yet. Captured notifications appear here once synced."
                        } else {
                            "Tap Analyze above to score priority, extract deadlines, and prepare smart reply options for captured notifications."
                        },
                        style = MaterialTheme.typography.bodyMedium,
                        color = MaterialTheme.colorScheme.onSurfaceVariant,
                        modifier = Modifier.padding(18.dp),
                    )
                }
            } else {
                filteredEvents.forEach { ev ->
                    CommunicationEventCard(
                        ev = ev,
                        isPaused = isPaused || state.intelBusy,
                        priorityColor = when (ev.priority) {
                            "critical" -> luxury.danger
                            "high" -> luxury.warning
                            "normal" -> luxury.success
                            else -> MaterialTheme.colorScheme.onSurfaceVariant
                        },
                        onDraftClick = { onGenerateDraft(ev.id, selectedTone, "auto") },
                        onMarkResponded = { onUpdateEventStatus(ev.id, "responded") },
                    )
                }
            }
        }

        if (sectionFilter == "drafts") {
            if (state.smartReplyDrafts.isEmpty()) {
                Card(
                    border = BorderStroke(1.dp, luxury.borderSubtle),
                    colors = CardDefaults.cardColors(containerColor = luxury.surfaceCard),
                ) {
                    Text(
                        text = "No Smart Reply drafts prepared yet. Select an analyzed message under Inbox to prepare an approval-gated reply draft.",
                        style = MaterialTheme.typography.bodyMedium,
                        color = MaterialTheme.colorScheme.onSurfaceVariant,
                        modifier = Modifier.padding(18.dp),
                    )
                }
            } else {
                state.smartReplyDrafts.forEach { draft ->
                    val isEditing = editingDraftId == draft.id
                    val textToUse = if (isEditing) editingDraftText else draft.draftText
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
                            ) {
                                Text(draft.recipientName, style = MaterialTheme.typography.titleMedium)
                                Text(
                                    text = "${draft.status} · ${draft.tone} · ${draft.language}",
                                    style = MaterialTheme.typography.labelMedium,
                                    color = MaterialTheme.colorScheme.primary,
                                )
                            }

                            if (isEditing) {
                                OutlinedTextField(
                                    value = editingDraftText,
                                    onValueChange = { editingDraftText = it },
                                    label = { Text("Edit Smart Reply Draft") },
                                    colors = OutlinedTextFieldDefaults.colors(
                                        focusedContainerColor = luxury.inputSurface,
                                        unfocusedContainerColor = luxury.inputSurface,
                                        focusedBorderColor = luxury.accentPrimary,
                                        unfocusedBorderColor = luxury.borderSubtle,
                                    ),
                                    modifier = Modifier.fillMaxWidth(),
                                )
                            } else {
                                Text(draft.draftText, style = MaterialTheme.typography.bodyMedium)
                            }

                            Text(
                                text = "Approval Gate: Replies never auto-send without your explicit Approve & Send confirmation.",
                                style = MaterialTheme.typography.labelSmall,
                                color = MaterialTheme.colorScheme.onSurfaceVariant,
                            )

                            Row(
                                modifier = Modifier.horizontalScroll(rememberScrollState()),
                                horizontalArrangement = Arrangement.spacedBy(8.dp),
                            ) {
                                if (isEditing) {
                                    OutlinedButton(
                                        onClick = {
                                            onDraftAction(draft, "save", editingDraftText)
                                            editingDraftId = null
                                        },
                                        enabled = !isPaused && editingDraftText.isNotBlank(),
                                    ) {
                                        Text("Save Edit")
                                    }
                                } else {
                                    OutlinedButton(
                                        onClick = {
                                            editingDraftId = draft.id
                                            editingDraftText = draft.draftText
                                        },
                                        enabled = !isPaused,
                                    ) {
                                        Text("Edit")
                                    }
                                }

                                Button(
                                    onClick = {
                                        onApproveAndDispatchDraft(draft, textToUse)
                                        if (isEditing) editingDraftId = null
                                    },
                                    enabled = !isPaused && textToUse.isNotBlank(),
                                ) {
                                    Icon(Icons.Default.Send, contentDescription = null)
                                    Text(" Approve & Send")
                                }

                                OutlinedButton(
                                    onClick = { onDraftAction(draft, "reject", null) },
                                    enabled = !isPaused && draft.status != "rejected",
                                ) {
                                    Text("Reject")
                                }
                            }
                        }
                    }
                }
            }
        }

        LuxuryFadeSlide(visible = sectionFilter == "suggestions") {
            Column(verticalArrangement = Arrangement.spacedBy(12.dp)) {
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
                            Text("Communication Summaries", style = MaterialTheme.typography.titleMedium)
                            OutlinedButton(
                                onClick = { onGenerateSummary("recent") },
                                enabled = !isPaused && !state.intelBusy,
                            ) {
                                Icon(Icons.Default.Summarize, contentDescription = null)
                                Text(" Summarize")
                            }
                        }
                        state.commSummaries.take(3).forEach { sum ->
                            Card(colors = CardDefaults.cardColors(containerColor = MaterialTheme.colorScheme.surfaceVariant)) {
                                Column(
                                    modifier = Modifier.padding(12.dp),
                                    verticalArrangement = Arrangement.spacedBy(4.dp),
                                ) {
                                    Text(
                                        text = "${sum.timePeriodLabel} (${sum.eventCount} events)",
                                        style = MaterialTheme.typography.labelMedium,
                                        color = MaterialTheme.colorScheme.primary,
                                    )
                                    Text(sum.summaryText, style = MaterialTheme.typography.bodyMedium)
                                    if (sum.coverageDisclosure.isNotBlank()) {
                                        Text(
                                            text = sum.coverageDisclosure,
                                            style = MaterialTheme.typography.labelSmall,
                                            color = MaterialTheme.colorScheme.onSurfaceVariant,
                                        )
                                    }
                                }
                            }
                        }
                    }
                }

                Text(
                    text = "Confirmation-Gated Suggestion Cards (${state.commSuggestions.size})",
                    style = MaterialTheme.typography.titleMedium,
                )
                Text(
                    text = "Explicit confirmation required before creating tasks, reminders, or WhatsApp replies.",
                    style = MaterialTheme.typography.labelSmall,
                    color = MaterialTheme.colorScheme.onSurfaceVariant,
                )

                state.commSuggestions.forEach { sug ->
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
                                Text(sug.title, style = MaterialTheme.typography.titleMedium)
                                Text(
                                    text = "${sug.suggestionType} · ${sug.status}",
                                    style = MaterialTheme.typography.labelMedium,
                                    color = MaterialTheme.colorScheme.primary,
                                )
                            }
                            Text(sug.explanation, style = MaterialTheme.typography.bodyMedium)
                            if (sug.status == "pending") {
                                Row(
                                    modifier = Modifier.horizontalScroll(rememberScrollState()),
                                    horizontalArrangement = Arrangement.spacedBy(8.dp),
                                ) {
                                    Button(
                                        onClick = { onConvertSuggestion(sug.id, "task") },
                                        enabled = !isPaused,
                                    ) {
                                        Text("Convert to Task")
                                    }
                                    OutlinedButton(
                                        onClick = { onConvertSuggestion(sug.id, "reminder") },
                                        enabled = !isPaused,
                                    ) {
                                        Text("Schedule Reminder")
                                    }
                                    OutlinedButton(
                                        onClick = { onDecideSuggestion(sug.id, "approved") },
                                        enabled = !isPaused,
                                    ) {
                                        Icon(Icons.Default.Check, contentDescription = null)
                                        Text(" Confirm")
                                    }
                                    OutlinedButton(
                                        onClick = { onDecideSuggestion(sug.id, "dismissed") },
                                        enabled = !isPaused,
                                    ) {
                                        Icon(Icons.Default.Close, contentDescription = null)
                                        Text(" Dismiss")
                                    }
                                }
                            }
                        }
                    }
                }
            }
        }
    }
}

@Composable
private fun CommunicationEventCard(
    ev: CommunicationEventItem,
    isPaused: Boolean,
    priorityColor: androidx.compose.ui.graphics.Color,
    onDraftClick: () -> Unit,
    onMarkResponded: () -> Unit,
) {
    val luxury = LocalLuxuryTokens.current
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
                Row(
                    verticalAlignment = Alignment.CenterVertically,
                    horizontalArrangement = Arrangement.spacedBy(6.dp),
                    modifier = Modifier.weight(1f),
                ) {
                    if (ev.eventType == "missed_call") {
                        Icon(
                            Icons.Default.PhoneMissed,
                            contentDescription = "Missed Call",
                            tint = priorityColor,
                        )
                    }
                    Text(ev.senderName, style = MaterialTheme.typography.titleMedium)
                }
                Text(
                    text = "${ev.priority.uppercase()} · ${(ev.priorityConfidence * 100).toInt()}%",
                    style = MaterialTheme.typography.labelMedium,
                    color = priorityColor,
                )
            }

            if (ev.summary.isNotBlank()) {
                Text(ev.summary, style = MaterialTheme.typography.bodyMedium)
            }
            Text(
                text = ev.messageText,
                style = MaterialTheme.typography.labelMedium,
                color = MaterialTheme.colorScheme.onSurfaceVariant,
            )
            if (ev.priorityReason.isNotBlank()) {
                Text(
                    text = "Reason: ${ev.priorityReason} · Status: ${ev.responseStatus}",
                    style = MaterialTheme.typography.labelSmall,
                    color = MaterialTheme.colorScheme.onSurfaceVariant,
                )
            }
            if (ev.deadlines.isNotEmpty()) {
                Text(
                    text = "Deadlines: ${ev.deadlines.joinToString(", ")}",
                    style = MaterialTheme.typography.labelSmall,
                    color = priorityColor,
                )
            }

            Row(horizontalArrangement = Arrangement.spacedBy(8.dp)) {
                Button(onClick = onDraftClick, enabled = !isPaused) {
                    Icon(Icons.Default.AutoAwesome, contentDescription = null)
                    Text(" Smart Draft")
                }
                if (ev.responseStatus != "responded") {
                    OutlinedButton(onClick = onMarkResponded, enabled = !isPaused) {
                        Text("Mark Responded")
                    }
                }
            }
        }
    }
}

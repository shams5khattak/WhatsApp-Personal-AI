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
import androidx.compose.material.icons.filled.BatteryChargingFull
import androidx.compose.material.icons.filled.Key
import androidx.compose.material.icons.filled.NotificationsActive
import androidx.compose.material.icons.filled.Sync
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
import androidx.compose.runtime.Composable
import androidx.compose.runtime.getValue
import androidx.compose.runtime.mutableStateOf
import androidx.compose.runtime.remember
import androidx.compose.runtime.setValue
import androidx.compose.ui.Alignment
import androidx.compose.ui.Modifier
import androidx.compose.ui.unit.dp
import com.whatsapppersonalai.companion.core.theme.LocalLuxuryTokens

@Composable
fun PairingAndDeviceScreen(
    state: CompanionUiState,
    onSaveBackendUrl: (String) -> Unit,
    onPairWithCode: (String, String) -> Unit,
    onToggleListenerOptIn: (Boolean) -> Unit,
    onOpenNotificationListenerSettings: () -> Unit,
    onRequestBatteryExemption: () -> Unit,
    onSyncNow: () -> Unit,
) {
    val luxury = LocalLuxuryTokens.current
    var pairingCode by remember { mutableStateOf("") }
    var nickname by remember { mutableStateOf(state.deviceNickname) }
    var backendUrlInput by remember(state.backendUrl) { mutableStateOf(state.backendUrl) }
    val inputColors = OutlinedTextFieldDefaults.colors(
        focusedContainerColor = luxury.inputSurface,
        unfocusedContainerColor = luxury.inputSurface,
        focusedBorderColor = luxury.accentPrimary,
        unfocusedBorderColor = luxury.borderSubtle,
    )

    Column(
        modifier = Modifier
            .fillMaxSize()
            .verticalScroll(rememberScrollState())
            .padding(16.dp),
        verticalArrangement = Arrangement.spacedBy(16.dp),
    ) {
        Card(
            border = BorderStroke(1.dp, luxury.borderSubtle),
            colors = CardDefaults.cardColors(containerColor = luxury.surfaceCard),
        ) {
            Column(
                modifier = Modifier.padding(18.dp),
                verticalArrangement = Arrangement.spacedBy(12.dp),
            ) {
                Row(
                    verticalAlignment = Alignment.CenterVertically,
                    horizontalArrangement = Arrangement.spacedBy(8.dp),
                ) {
                    Icon(Icons.Default.Key, contentDescription = null, tint = luxury.accentPrimary)
                    Text(
                        text = if (state.isPaired) "Paired Android Companion" else "Pair With Web Console",
                        style = MaterialTheme.typography.titleMedium,
                    )
                }

                Text(
                    text = "Device ID: ${state.deviceId}\nStatus: ${if (state.isRevoked) "Revoked" else if (state.isPaired) "Active & Paired" else "Not Paired"}",
                    style = MaterialTheme.typography.bodyMedium,
                    color = luxury.textSecondary,
                )

                OutlinedTextField(
                    value = backendUrlInput,
                    onValueChange = { backendUrlInput = it },
                    label = { Text("Shared Backend HTTPS URL") },
                    singleLine = true,
                    colors = inputColors,
                    modifier = Modifier.fillMaxWidth(),
                )
                if (backendUrlInput.isBlank()) {
                    Text(
                        text = "Backend not configured. Enter the deployed public HTTPS API URL before pairing. Preview links that require browser sign-in will not work here.",
                        style = MaterialTheme.typography.bodySmall,
                        color = luxury.textSecondary,
                    )
                }
                OutlinedButton(
                    onClick = { onSaveBackendUrl(backendUrlInput) },
                    modifier = Modifier.fillMaxWidth(),
                ) {
                    Text("Save Backend Endpoint")
                }

                OutlinedTextField(
                    value = nickname,
                    onValueChange = { nickname = it },
                    label = { Text("Device Nickname") },
                    singleLine = true,
                    colors = inputColors,
                    modifier = Modifier.fillMaxWidth(),
                )

                OutlinedTextField(
                    value = pairingCode,
                    onValueChange = { pairingCode = it },
                    label = { Text("Single-Use Pairing Code (from Web Console)") },
                    singleLine = true,
                    colors = inputColors,
                    modifier = Modifier.fillMaxWidth(),
                )

                Button(
                    onClick = { onPairWithCode(pairingCode, nickname) },
                    enabled = !state.loading && pairingCode.isNotBlank() && !state.isRevoked,
                    modifier = Modifier.fillMaxWidth(),
                ) {
                    Text(if (state.isPaired) "Re-Pair / Update Companion" else "Pair Device")
                }

                if (state.isPaired) {
                    OutlinedButton(
                        onClick = onSyncNow,
                        enabled = !state.loading,
                        modifier = Modifier.fillMaxWidth(),
                    ) {
                        Icon(Icons.Default.Sync, contentDescription = null)
                        Text("  Sync Now")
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
                verticalArrangement = Arrangement.spacedBy(12.dp),
            ) {
                Row(
                    verticalAlignment = Alignment.CenterVertically,
                    horizontalArrangement = Arrangement.spacedBy(8.dp),
                ) {
                    Icon(Icons.Default.NotificationsActive, contentDescription = null, tint = MaterialTheme.colorScheme.primary)
                    Text("WhatsApp Notification Bridge", style = MaterialTheme.typography.titleMedium)
                }

                Text(
                    text = "System Notification Permission: ${if (state.notificationPermissionGranted) "Granted" else "Not Granted"}.\nOnly com.whatsapp and com.whatsapp.w4b are inspected. Banking, SMS, and other notifications are strictly ignored.",
                    style = MaterialTheme.typography.bodyMedium,
                    color = MaterialTheme.colorScheme.onSurfaceVariant,
                )

                OutlinedButton(
                    onClick = onOpenNotificationListenerSettings,
                    modifier = Modifier.fillMaxWidth(),
                ) {
                    Text("Open Android Notification Access Settings")
                }

                Row(
                    modifier = Modifier.fillMaxWidth(),
                    verticalAlignment = Alignment.CenterVertically,
                    horizontalArrangement = Arrangement.SpaceBetween,
                ) {
                    Column(modifier = Modifier.weight(1f)) {
                        Text("Enable WhatsApp Listener Sync", style = MaterialTheme.typography.bodyMedium)
                        Text(
                            text = "Pauses automatically during Emergency Pause or Revocation.",
                            style = MaterialTheme.typography.labelMedium,
                            color = MaterialTheme.colorScheme.onSurfaceVariant,
                        )
                    }
                    Switch(
                        checked = state.listenerOptInEnabled,
                        onCheckedChange = onToggleListenerOptIn,
                        enabled = !state.isRevoked,
                    )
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
                    verticalAlignment = Alignment.CenterVertically,
                    horizontalArrangement = Arrangement.spacedBy(8.dp),
                ) {
                    Icon(Icons.Default.BatteryChargingFull, contentDescription = null, tint = MaterialTheme.colorScheme.secondary)
                    Text("Battery Optimization Guidance", style = MaterialTheme.typography.titleMedium)
                }
                Text(
                    text = if (state.batteryOptimizationIgnored) {
                        "Battery optimization is set to Unrestricted for reliable WhatsApp notification listening."
                    } else {
                        "Android OEM battery savers can suspend NotificationListenerService. Tap below to allow Unrestricted battery usage."
                    },
                    style = MaterialTheme.typography.bodyMedium,
                    color = MaterialTheme.colorScheme.onSurfaceVariant,
                )
                OutlinedButton(
                    onClick = onRequestBatteryExemption,
                    modifier = Modifier.fillMaxWidth(),
                ) {
                    Text("Configure Unrestricted Battery")
                }
            }
        }
    }
}

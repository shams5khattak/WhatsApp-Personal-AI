package com.whatsapppersonalai.companion.feature

import androidx.compose.foundation.BorderStroke
import androidx.compose.foundation.layout.Arrangement
import androidx.compose.foundation.layout.Column
import androidx.compose.foundation.layout.Row
import androidx.compose.foundation.layout.Spacer
import androidx.compose.foundation.layout.fillMaxSize
import androidx.compose.foundation.layout.fillMaxWidth
import androidx.compose.foundation.layout.height
import androidx.compose.foundation.layout.padding
import androidx.compose.foundation.rememberScrollState
import androidx.compose.foundation.verticalScroll
import androidx.compose.material.icons.Icons
import androidx.compose.material.icons.filled.Lock
import androidx.compose.material.icons.filled.MarkEmailRead
import androidx.compose.material3.Button
import androidx.compose.material3.Card
import androidx.compose.material3.CardDefaults
import androidx.compose.material3.CircularProgressIndicator
import androidx.compose.material3.Icon
import androidx.compose.material3.MaterialTheme
import androidx.compose.material3.OutlinedButton
import androidx.compose.material3.OutlinedTextField
import androidx.compose.material3.OutlinedTextFieldDefaults
import androidx.compose.material3.Surface
import androidx.compose.material3.Text
import androidx.compose.material3.TextButton
import androidx.compose.runtime.Composable
import androidx.compose.runtime.getValue
import androidx.compose.runtime.mutableStateOf
import androidx.compose.runtime.remember
import androidx.compose.runtime.setValue
import androidx.compose.ui.Alignment
import androidx.compose.ui.Modifier
import androidx.compose.ui.text.input.PasswordVisualTransformation
import androidx.compose.ui.unit.dp
import com.whatsapppersonalai.companion.core.theme.LocalLuxuryTokens
import com.whatsapppersonalai.companion.data.auth.AuthUserSnapshot

@Composable
fun AuthScreen(
    unverifiedUser: AuthUserSnapshot?,
    loading: Boolean,
    errorBanner: String?,
    infoBanner: String?,
    onSignInEmail: (String, String) -> Unit,
    onRegisterEmail: (String, String) -> Unit,
    onGoogleSignInClick: () -> Unit,
    onSendPasswordReset: (String) -> Unit,
    onRefreshVerification: () -> Unit,
    onResendVerification: () -> Unit,
    onSignOut: () -> Unit,
) {
    val luxury = LocalLuxuryTokens.current
    var email by remember { mutableStateOf("") }
    var password by remember { mutableStateOf("") }
    var isRegisterMode by remember { mutableStateOf(false) }

    val inputColors = OutlinedTextFieldDefaults.colors(
        focusedContainerColor = luxury.inputSurface,
        unfocusedContainerColor = luxury.inputSurface,
        focusedBorderColor = luxury.accentPrimary,
        unfocusedBorderColor = luxury.borderSubtle,
    )

    Surface(
        modifier = Modifier.fillMaxSize(),
        color = luxury.bgPrimary,
    ) {
        Column(
            modifier = Modifier
                .fillMaxSize()
                .verticalScroll(rememberScrollState())
                .padding(24.dp),
            verticalArrangement = Arrangement.Center,
            horizontalAlignment = Alignment.CenterHorizontally,
        ) {
            Card(
                modifier = Modifier.fillMaxWidth(),
                border = BorderStroke(1.dp, luxury.borderSubtle),
                colors = CardDefaults.cardColors(containerColor = luxury.surfaceCard),
            ) {
                Column(
                    modifier = Modifier.padding(24.dp),
                    verticalArrangement = Arrangement.spacedBy(14.dp),
                ) {
                    Row(
                        verticalAlignment = Alignment.CenterVertically,
                        horizontalArrangement = Arrangement.spacedBy(10.dp),
                    ) {
                        Icon(
                            imageVector = if (unverifiedUser != null) Icons.Default.MarkEmailRead else Icons.Default.Lock,
                            contentDescription = null,
                            tint = luxury.accentPrimary,
                        )
                        Text(
                            text = if (unverifiedUser != null) "Verify Your Email" else "WhatsApp Personal AI",
                            style = MaterialTheme.typography.headlineSmall,
                            color = luxury.textPrimary,
                        )
                    }

                    Text(
                        text = if (unverifiedUser != null) {
                            "Signed in as ${unverifiedUser.email ?: unverifiedUser.uid}. Email verification is required before pairing or syncing personal data."
                        } else {
                            "Sign in with the same Firebase account used on your Web Console to pair this Android Companion."
                        },
                        style = MaterialTheme.typography.bodyMedium,
                        color = luxury.textSecondary,
                    )

                    if (!errorBanner.isNullOrBlank()) {
                        Card(
                            border = BorderStroke(1.dp, luxury.danger.copy(alpha = 0.45f)),
                            colors = CardDefaults.cardColors(containerColor = luxury.danger.copy(alpha = 0.14f)),
                        ) {
                            Text(
                                text = errorBanner,
                                style = MaterialTheme.typography.bodyMedium,
                                color = luxury.danger,
                                modifier = Modifier.padding(12.dp),
                            )
                        }
                    }
                    if (!infoBanner.isNullOrBlank()) {
                        Card(
                            border = BorderStroke(1.dp, luxury.info.copy(alpha = 0.42f)),
                            colors = CardDefaults.cardColors(containerColor = luxury.info.copy(alpha = 0.13f)),
                        ) {
                            Text(
                                text = infoBanner,
                                style = MaterialTheme.typography.bodyMedium,
                                color = luxury.info,
                                modifier = Modifier.padding(12.dp),
                            )
                        }
                    }

                    if (unverifiedUser != null) {
                        Button(
                            onClick = onRefreshVerification,
                            enabled = !loading,
                            modifier = Modifier.fillMaxWidth(),
                        ) {
                            Text("I Have Verified — Continue")
                        }
                        OutlinedButton(
                            onClick = onResendVerification,
                            enabled = !loading,
                            modifier = Modifier.fillMaxWidth(),
                        ) {
                            Text("Resend Verification Email")
                        }
                        TextButton(
                            onClick = onSignOut,
                            modifier = Modifier.align(Alignment.End),
                        ) {
                            Text("Sign Out")
                        }
                    } else {
                        OutlinedTextField(
                            value = email,
                            onValueChange = { email = it },
                            label = { Text("Email") },
                            singleLine = true,
                            colors = inputColors,
                            modifier = Modifier.fillMaxWidth(),
                        )
                        OutlinedTextField(
                            value = password,
                            onValueChange = { password = it },
                            label = { Text("Password") },
                            singleLine = true,
                            colors = inputColors,
                            visualTransformation = PasswordVisualTransformation(),
                            modifier = Modifier.fillMaxWidth(),
                        )

                        Button(
                            onClick = {
                                if (isRegisterMode) onRegisterEmail(email, password)
                                else onSignInEmail(email, password)
                            },
                            enabled = !loading && email.isNotBlank() && password.length >= 6,
                            modifier = Modifier.fillMaxWidth(),
                        ) {
                            if (loading) {
                                CircularProgressIndicator(
                                    strokeWidth = 2.dp,
                                    modifier = Modifier.height(18.dp),
                                    color = MaterialTheme.colorScheme.onPrimary,
                                )
                            } else {
                                Text(if (isRegisterMode) "Create Account" else "Sign In")
                            }
                        }

                        OutlinedButton(
                            onClick = onGoogleSignInClick,
                            enabled = !loading,
                            modifier = Modifier.fillMaxWidth(),
                        ) {
                            Text("Continue with Google")
                        }

                        Row(
                            modifier = Modifier.fillMaxWidth(),
                            horizontalArrangement = Arrangement.SpaceBetween,
                        ) {
                            TextButton(onClick = { isRegisterMode = !isRegisterMode }) {
                                Text(if (isRegisterMode) "Have an account? Sign In" else "Create Account")
                            }
                            TextButton(onClick = { onSendPasswordReset(email) }) {
                                Text("Forgot Password?")
                            }
                        }
                    }

                    Spacer(modifier = Modifier.height(4.dp))
                    Text(
                        text = "Only English, Urdu, and Roman Urdu are supported. Zero API keys are stored inside the APK.",
                        style = MaterialTheme.typography.labelMedium,
                        color = luxury.textSecondary,
                    )
                }
            }
        }
    }
}

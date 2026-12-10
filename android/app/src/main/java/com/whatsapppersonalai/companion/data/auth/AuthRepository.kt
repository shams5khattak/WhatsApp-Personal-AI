package com.whatsapppersonalai.companion.data.auth

import com.google.firebase.auth.FirebaseAuth
import com.google.firebase.auth.FirebaseUser
import com.google.firebase.auth.GoogleAuthProvider
import com.whatsapppersonalai.companion.core.security.CompanionVault
import kotlinx.coroutines.tasks.await

data class AuthUserSnapshot(
    val uid: String,
    val email: String?,
    val displayName: String?,
    val emailVerified: Boolean,
)

class AuthRepository(
    private val vault: CompanionVault,
    private val firebaseAuth: FirebaseAuth = FirebaseAuth.getInstance(),
) {
    fun currentUser(): AuthUserSnapshot? = firebaseAuth.currentUser?.toSnapshot()

    suspend fun getFreshIdToken(forceRefresh: Boolean = false): String? {
        val user = firebaseAuth.currentUser ?: return null
        return runCatching { user.getIdToken(forceRefresh).await().token }.getOrNull()
    }

    suspend fun signInWithEmail(email: String, password: String): AuthUserSnapshot {
        val result = firebaseAuth.signInWithEmailAndPassword(email.trim(), password).await()
        val user = result.user ?: error("Authentication returned no user.")
        vault.setBoundUid(user.uid)
        return user.toSnapshot()
    }

    suspend fun registerWithEmail(email: String, password: String): AuthUserSnapshot {
        val result = firebaseAuth.createUserWithEmailAndPassword(email.trim(), password).await()
        val user = result.user ?: error("Registration returned no user.")
        user.sendEmailVerification().await()
        vault.setBoundUid(user.uid)
        return user.toSnapshot()
    }

    suspend fun signInWithGoogleIdToken(googleIdToken: String): AuthUserSnapshot {
        val credential = GoogleAuthProvider.getCredential(googleIdToken, null)
        val result = firebaseAuth.signInWithCredential(credential).await()
        val user = result.user ?: error("Google Sign-In returned no user.")
        vault.setBoundUid(user.uid)
        return user.toSnapshot()
    }

    suspend fun reloadAndCheckVerified(): AuthUserSnapshot? {
        val user = firebaseAuth.currentUser ?: return null
        user.reload().await()
        user.getIdToken(true).await()
        return firebaseAuth.currentUser?.toSnapshot()
    }

    suspend fun resendVerificationEmail() {
        firebaseAuth.currentUser?.sendEmailVerification()?.await()
    }

    suspend fun sendPasswordReset(email: String) {
        firebaseAuth.sendPasswordResetEmail(email.trim()).await()
    }

    fun signOut() {
        firebaseAuth.signOut()
        vault.clearUserSessionState()
    }

    private fun FirebaseUser.toSnapshot(): AuthUserSnapshot = AuthUserSnapshot(
        uid = uid,
        email = email,
        displayName = displayName,
        emailVerified = isEmailVerified,
    )
}

package com.whatsapppersonalai.companion

import com.whatsapppersonalai.companion.data.whatsapp.ReplySafetyCheckInput
import com.whatsapppersonalai.companion.data.whatsapp.ReplySafetyGuard
import org.junit.Assert.assertNotNull
import org.junit.Assert.assertNull
import org.junit.Assert.assertTrue
import org.junit.Test

class RemoteInputAndEmergencyPauseTest {
    @Test
    fun blocksReplyWhenEmergencyPauseIsActive() {
        val err = ReplySafetyGuard.evaluate(
            ReplySafetyCheckInput(
                emergencyPause = true,
                deviceRevoked = false,
                userExplicitlyApproved = true,
                replyText = "On my way",
            ),
        )
        assertNotNull(err)
        assertTrue(err!!.contains("Emergency Pause"))
    }

    @Test
    fun blocksReplyWhenDeviceIsRevoked() {
        val err = ReplySafetyGuard.evaluate(
            ReplySafetyCheckInput(
                emergencyPause = false,
                deviceRevoked = true,
                userExplicitlyApproved = true,
                replyText = "On my way",
            ),
        )
        assertNotNull(err)
        assertTrue(err!!.contains("revoked"))
    }

    @Test
    fun blocksReplyWithoutExplicitUserApproval() {
        val err = ReplySafetyGuard.evaluate(
            ReplySafetyCheckInput(
                emergencyPause = false,
                deviceRevoked = false,
                userExplicitlyApproved = false,
                replyText = "On my way",
            ),
        )
        assertNotNull(err)
        assertTrue(err!!.contains("Explicit user approval"))
    }

    @Test
    fun allowsApprovedReplyWhenActiveAndUnpaused() {
        val err = ReplySafetyGuard.evaluate(
            ReplySafetyCheckInput(
                emergencyPause = false,
                deviceRevoked = false,
                userExplicitlyApproved = true,
                replyText = "Ji theek hai, 10 baje milte hain.",
            ),
        )
        assertNull(err)
    }
}

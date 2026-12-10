package com.whatsapppersonalai.companion

import com.whatsapppersonalai.companion.data.whatsapp.RawNotificationInput
import com.whatsapppersonalai.companion.data.whatsapp.WhatsAppNotificationParser
import org.junit.Assert.assertEquals
import org.junit.Assert.assertNotNull
import org.junit.Assert.assertNull
import org.junit.Assert.assertTrue
import org.junit.Test

class WhatsAppNotificationParserTest {
    @Test
    fun rejectsBankingSmsAndNonWhatsAppPackages() {
        val bankNotification = RawNotificationInput(
            packageName = "com.bank.mobile",
            title = "OTP Alert",
            text = "Your OTP is 482910",
            conversationTitle = null,
            isGroupConversation = false,
            isGroupSummary = false,
            isOngoing = false,
            postTimeMillis = 1733500000000L,
            hasRemoteInput = false,
            notificationKey = "bank_1",
        )
        val smsNotification = bankNotification.copy(packageName = "com.google.android.apps.messaging")

        assertNull(WhatsAppNotificationParser.parse(bankNotification))
        assertNull(WhatsAppNotificationParser.parse(smsNotification))
    }

    @Test
    fun ignoresGroupSummariesAndOngoingSystemStatus() {
        val summary = RawNotificationInput(
            packageName = "com.whatsapp",
            title = "WhatsApp",
            text = "3 new messages",
            conversationTitle = null,
            isGroupConversation = false,
            isGroupSummary = true,
            isOngoing = false,
            postTimeMillis = 1733500000000L,
            hasRemoteInput = false,
            notificationKey = "wa_summary",
        )
        val ongoing = summary.copy(
            isGroupSummary = false,
            isOngoing = true,
            text = "WhatsApp Web is currently active",
        )
        assertNull(WhatsAppNotificationParser.parse(summary))
        assertNull(WhatsAppNotificationParser.parse(ongoing))
    }

    @Test
    fun parsesWhatsAppAndWhatsAppBusinessMessagesWithDeterministicDedupKey() {
        val personal = RawNotificationInput(
            packageName = "com.whatsapp",
            title = "Ali",
            text = "Kal 10 baje call karna",
            conversationTitle = null,
            isGroupConversation = false,
            isGroupSummary = false,
            isOngoing = false,
            postTimeMillis = 1733500000100L,
            hasRemoteInput = true,
            notificationKey = "0|com.whatsapp|1|tag|0",
        )
        val business = personal.copy(
            packageName = "com.whatsapp.w4b",
            conversationTitle = "Design Team",
            isGroupConversation = true,
        )

        val parsedPersonal = WhatsAppNotificationParser.parse(personal)
        val parsedPersonalDup = WhatsAppNotificationParser.parse(personal.copy(postTimeMillis = 1733500000900L))
        val parsedBusiness = WhatsAppNotificationParser.parse(business)

        assertNotNull(parsedPersonal)
        assertNotNull(parsedPersonalDup)
        assertNotNull(parsedBusiness)
        assertEquals(parsedPersonal!!.dedupKey, parsedPersonalDup!!.dedupKey)
        assertTrue(parsedPersonal.remoteInputAvailable)
        assertEquals("message", parsedPersonal.eventType)
        assertEquals("Design Team", parsedBusiness!!.conversationTitle)
        assertTrue(parsedBusiness.isGroup)
    }

    @Test
    fun classifiesMissedCallEditedAndRemovedEventsAndExtractsPhone() {
        val missedCall = RawNotificationInput(
            packageName = "com.whatsapp",
            title = "+92 300 1234567",
            text = "Missed voice call at 4:15 PM",
            conversationTitle = null,
            isGroupConversation = false,
            isGroupSummary = false,
            isOngoing = false,
            postTimeMillis = 1733500000100L,
            hasRemoteInput = false,
            notificationKey = "call_1",
        )
        val edited = missedCall.copy(
            title = "Sara",
            text = "Please come at 5 PM (edited)",
            notificationKey = "edit_1",
        )
        val removed = missedCall.copy(
            title = "Sara",
            text = "This message was deleted",
            notificationKey = "del_1",
        )

        val parsedCall = WhatsAppNotificationParser.parse(missedCall)
        val parsedEdited = WhatsAppNotificationParser.parse(edited)
        val parsedRemoved = WhatsAppNotificationParser.parse(removed)

        assertNotNull(parsedCall)
        assertEquals("missed_call", parsedCall!!.eventType)
        assertEquals("+923001234567", parsedCall.senderPhone)

        assertNotNull(parsedEdited)
        assertEquals("edited", parsedEdited!!.eventType)

        assertNotNull(parsedRemoved)
        assertEquals("removed", parsedRemoved!!.eventType)
    }
}

package com.whatsapppersonalai.companion

import com.whatsapppersonalai.companion.core.network.AutomationRuleItem
import com.whatsapppersonalai.companion.core.network.PendingDraftAction
import com.whatsapppersonalai.companion.core.network.PlannerDashboardItem
import com.whatsapppersonalai.companion.core.network.ReminderItem
import com.whatsapppersonalai.companion.core.network.CompanionSystemStatus
import com.whatsapppersonalai.companion.core.network.TaskItem
import com.whatsapppersonalai.companion.core.security.CompanionVault
import com.whatsapppersonalai.companion.core.theme.CustomMobileThemePreset
import com.whatsapppersonalai.companion.core.theme.LuxuryThemeId
import com.whatsapppersonalai.companion.core.theme.MobileColorOverrides
import com.whatsapppersonalai.companion.core.theme.normalizeHexString
import com.whatsapppersonalai.companion.core.theme.parseHexColorOrNull
import com.whatsapppersonalai.companion.core.theme.resolveMobileThemeSpec
import com.whatsapppersonalai.companion.data.reminders.ReminderNotificationHelper
import org.json.JSONArray
import org.json.JSONObject
import org.junit.Assert.assertEquals
import org.junit.Assert.assertFalse
import org.junit.Assert.assertNotNull
import org.junit.Assert.assertNull
import org.junit.Assert.assertTrue
import org.junit.Test

class Phase8PlannerTest {
    @Test
    fun parsesTaskReminderAutomationAndPlannerDashboardJsonCleanly() {
        val taskJson = JSONObject().apply {
            put("id", "task_1")
            put("ownerId", "uid_a")
            put("title", "Send invoice to Ali")
            put("description", "Monthly retainer invoice")
            put("priority", "high")
            put("category", "finance")
            put("status", "pending")
            put("dueDate", "2026-12-10")
            put("dueTime", "10:00")
            put("timezone", "Asia/Karachi")
            put("recurrence", "monthly")
            put("createdAt", "2026-12-09T10:00:00Z")
            put("updatedAt", "2026-12-09T10:00:00Z")
        }
        val task = TaskItem.fromJson(taskJson)
        assertEquals("task_1", task.id)
        assertEquals("high", task.priority)
        assertEquals("monthly", task.recurrence)
        assertEquals("2026-12-10", task.dueDate)

        val reminderJson = JSONObject().apply {
            put("id", "rem_1")
            put("ownerId", "uid_a")
            put("title", "Call Usman")
            put("message", "Confirm appointment")
            put("scheduledDate", "2026-12-10")
            put("scheduledTime", "09:30")
            put("timezone", "Asia/Karachi")
            put("recurrence", "weekdays")
            put("status", "upcoming")
            put("deliveryStatus", "pending")
            put("nextTriggerAt", "2026-12-10T04:30:00Z")
            put("dedupKey", "rem_dedup_1")
            put("createdAt", "2026-12-09T10:00:00Z")
            put("updatedAt", "2026-12-09T10:00:00Z")
        }
        val reminder = ReminderItem.fromJson(reminderJson)
        assertEquals("rem_1", reminder.id)
        assertEquals("weekdays", reminder.recurrence)
        assertEquals("rem_dedup_1", reminder.dedupKey)

        val ruleJson = JSONObject().apply {
            put("id", "rule_1")
            put("ownerId", "uid_a")
            put("name", "Urgent Client Draft")
            put("enabled", true)
            put("triggerType", "keyword_match")
            put("conditionKeywords", JSONArray().put("urgent").put("invoice"))
            put("actionType", "prepare_whatsapp_reply_draft")
            put("requiresUserApproval", true)
            put("maxRetries", 2)
            put("dedupWindowMinutes", 15)
            put("timezone", "Asia/Karachi")
            put("runCount", 3)
        }
        val rule = AutomationRuleItem.fromJson(ruleJson)
        assertEquals("Urgent Client Draft", rule.name)
        assertTrue(rule.requiresUserApproval)
        assertEquals(listOf("urgent", "invoice"), rule.conditionKeywords)

        val dashJson = JSONObject().apply {
            put("emergencyPause", false)
            put("stats", JSONObject().apply {
                put("totalCount", 4)
                put("pendingCount", 2)
                put("completedCount", 2)
                put("overdueCount", 1)
                put("dueTodayCount", 1)
                put("completionRatePercent", 50)
            })
            put("todaysTasks", JSONArray().put(taskJson))
            put("upcomingReminders", JSONArray().put(reminderJson))
            put("activeAutomations", JSONArray().put(ruleJson))
            put("aiInsights", JSONArray().put("1 overdue task requires attention."))
        }
        val dash = PlannerDashboardItem.fromJson(dashJson)
        assertEquals(50, dash.stats.completionRatePercent)
        assertEquals(1, dash.todaysTasks.size)
        assertEquals(1, dash.upcomingReminders.size)
        assertEquals(1, dash.activeAutomations.size)
        assertFalse(dash.emergencyPause)
    }

    @Test
    fun pendingDraftActionParsesPhase8TaskAndReminderProposals() {
        val taskProposal = PendingDraftAction.fromJson(
            JSONObject().apply {
                put("actionId", "act_task_1")
                put("functionName", "create_task")
                put("title", "Confirm Task Creation")
                put("summary", "Follow up with Sana tomorrow 10:00")
                put("status", "pending")
                put("payload", JSONObject().apply {
                    put("title", "Follow up with Sana")
                    put("dueDate", "2026-12-10")
                    put("dueTime", "10:00")
                    put("priority", "high")
                })
            },
        )
        assertNotNull(taskProposal)
        assertEquals("Follow up with Sana", taskProposal!!.payloadTitle)
        assertEquals("2026-12-10 10:00", taskProposal.payloadSchedule)
        assertEquals("high", taskProposal.payloadPriority)
    }

    @Test
    fun reminderAlarmUtilitiesAndEmergencyPauseGateWorkPredictably() {
        val rawVault = InMemoryKeyValueVault()
        val vault = CompanionVault(rawVault)
        vault.setEmergencyPauseCached(true)
        assertTrue(vault.isEmergencyPauseCached())

        val reqA = ReminderNotificationHelper.stableRequestCode("rem_alpha")
        val reqB = ReminderNotificationHelper.stableRequestCode("rem_beta")
        assertTrue(reqA >= 1 && reqB >= 1)
        assertTrue(reqA != reqB)

        val validMs = ReminderNotificationHelper.parseTriggerEpochMs("2026-12-10T04:30:00Z")
        assertNotNull(validMs)
        assertNull(ReminderNotificationHelper.parseTriggerEpochMs("not-an-iso-timestamp"))
        assertEquals(8, com.whatsapppersonalai.companion.core.network.CompanionSystemStatus.fromJson(JSONObject()).currentPhase)
        assertEquals(12, LuxuryThemeId.entries.size)
        assertEquals(LuxuryThemeId.PREMIUM_LIGHT_IVORY, LuxuryThemeId.fromKey("light"))
        assertEquals(LuxuryThemeId.LUXURY_OBSIDIAN, LuxuryThemeId.fromKey("dark"))
        assertEquals(2, LuxuryThemeId.entries.count { !it.isDark })
        assertEquals(10, LuxuryThemeId.entries.count { it.isDark })
        LuxuryThemeId.entries.forEach { theme ->
            val p = theme.paletteSpec
            assertEquals("Expected 8 palette colors for ${theme.displayName}", 8, theme.paletteHexes.size)
            assertEquals("Expected 8 palette names for ${theme.displayName}", 8, theme.paletteNames.size)
            assertTrue("${theme.displayName} must separate bgPrimary & bgSecondary", p.bgPrimary != p.bgSecondary)
            assertTrue("${theme.displayName} must separate bgSecondary & surfaceCard", p.bgSecondary != p.surfaceCard)
            assertTrue("${theme.displayName} must separate surfaceCard & surfaceElevated", p.surfaceCard != p.surfaceElevated)
            assertTrue("${theme.displayName} must separate accentPrimary & accentSecondary", p.accentPrimary != p.accentSecondary)
        }
    }

    @Test
    fun mobileThemeStudioCustomizationAndDeviceIsolationWorkPredictably() {
        // 1. Strict HEX validation & normalization
        assertEquals("#AABBCC", normalizeHexString(" aabbcc "))
        assertEquals("#1234EF", normalizeHexString("#1234ef"))
        assertNull(normalizeHexString("#12345"))
        assertNull(normalizeHexString("#GGGGGG"))
        assertNull(parseHexColorOrNull("invalid"))
        assertEquals(0xFFD4B46AL, parseHexColorOrNull("#d4b46a"))

        // 2. 8-color mobile override + custom preset resolution
        val customPreset = CustomMobileThemePreset(
            id = "custom_obsidian_gold",
            name = "Custom Executive Gold",
            baseThemeId = LuxuryThemeId.LUXURY_OBSIDIAN,
            isDark = true,
            colors = mapOf(
                "bgPrimary" to 0xFF0A0A0EL,
                "accentPrimary" to 0xFFE5C158L,
            ),
        )
        val overrides = MobileColorOverrides(
            surfaceCard = 0xFF1F2230L,
            borderSubtle = 0xFF424A60L,
        )
        val resolved = resolveMobileThemeSpec(
            selectedThemeId = customPreset.id,
            overrides = overrides,
            customThemes = listOf(customPreset),
        )
        assertEquals(LuxuryThemeId.LUXURY_OBSIDIAN, resolved.baseThemeId)
        assertEquals("Custom Executive Gold", resolved.themeName)
        assertEquals(0xFF0A0A0EL, resolved.paletteSpec.bgPrimary)
        assertEquals(0xFF1F2230L, resolved.paletteSpec.surfaceCard)
        assertEquals(0xFFE5C158L, resolved.paletteSpec.accentPrimary)
        assertEquals(0xFF424A60L, resolved.paletteSpec.borderSubtle)
        assertTrue(resolved.hasOverrides)

        // 3. CompanionSystemStatus ignores desktop theme & parses mobile + customThemes cleanly
        val statusPayload = JSONObject().apply {
            put("currentPhase", 8)
            put(
                "themePreferences",
                JSONObject().apply {
                    put(
                        "desktop",
                        JSONObject().apply {
                            put("selectedThemeId", "premium_light_ivory")
                            put("customColors", JSONObject().put("bgPrimary", "#FFFFFF"))
                        },
                    )
                    put(
                        "mobile",
                        JSONObject().apply {
                            put("selectedThemeId", "midnight_sapphire")
                            put(
                                "customColors",
                                JSONObject()
                                    .put("accentPrimary", "#38d6c4")
                                    .put("badKey", "#ZZZZZZ"),
                            )
                            put("updatedAt", "2026-12-10T03:00:00Z")
                        },
                    )
                    put("customThemes", JSONArray().put(customPreset.toJson()))
                },
            )
        }
        val parsedStatus = CompanionSystemStatus.fromJson(statusPayload)
        assertNotNull(parsedStatus.mobileThemePreference)
        assertEquals("midnight_sapphire", parsedStatus.mobileThemePreference!!.selectedThemeId)
        assertEquals("#38D6C4", parsedStatus.mobileThemePreference!!.customColors["accentPrimary"])
        assertFalse(parsedStatus.mobileThemePreference!!.customColors.containsKey("badKey"))
        assertEquals(1, parsedStatus.customThemes.size)
        assertEquals("custom_obsidian_gold", parsedStatus.customThemes[0].id)

        // 4. Vault preserves mobileSelectedThemeId, overrides & custom presets across clearUserSessionState()
        val vault = CompanionVault(InMemoryKeyValueVault())
        vault.setMobileSelectedThemeId("emerald_aurora")
        vault.setMobileColorOverrides(overrides)
        vault.setMobileCustomThemes(listOf(customPreset))
        vault.setMobileThemeUpdatedAt("2026-12-10T04:00:00Z")
        vault.setPaired(true)
        vault.setBoundUid("uid_theme_test")

        vault.clearUserSessionState()
        assertFalse(vault.isPaired())
        assertEquals("emerald_aurora", vault.getMobileSelectedThemeId())
        assertEquals(0xFF1F2230L, vault.getMobileColorOverrides().surfaceCard)
        assertEquals(1, vault.getMobileCustomThemes().size)
        assertEquals("2026-12-10T04:00:00Z", vault.getMobileThemeUpdatedAt())
    }
}

package com.whatsapppersonalai.companion.core.theme

import androidx.compose.foundation.shape.RoundedCornerShape
import androidx.compose.material3.ColorScheme
import androidx.compose.material3.MaterialTheme
import androidx.compose.material3.Shapes
import androidx.compose.material3.Typography
import androidx.compose.material3.darkColorScheme
import androidx.compose.material3.lightColorScheme
import androidx.compose.runtime.Composable
import androidx.compose.runtime.CompositionLocalProvider
import androidx.compose.runtime.staticCompositionLocalOf
import androidx.compose.ui.graphics.Color
import androidx.compose.ui.text.TextStyle
import androidx.compose.ui.text.font.FontFamily
import androidx.compose.ui.text.font.FontWeight
import androidx.compose.ui.unit.dp
import androidx.compose.ui.unit.sp
import org.json.JSONArray
import org.json.JSONObject
import kotlin.math.max
import kotlin.math.min
import kotlin.math.pow
import kotlin.math.roundToInt

private val STRICT_HEX_REGEX = Regex("^#[0-9A-Fa-f]{6}$")
private val BARE_HEX_REGEX = Regex("^[0-9A-Fa-f]{6}$")

val EDITABLE_MOBILE_COLOR_KEYS: List<String> = listOf(
    "bgPrimary",
    "bgSecondary",
    "surfaceCard",
    "surfaceElevated",
    "accentPrimary",
    "accentSecondary",
    "borderSubtle",
    "textPrimary",
)

fun normalizeHexString(raw: String?): String? {
    if (raw == null) return null
    val trimmed = raw.trim()
    return when {
        STRICT_HEX_REGEX.matches(trimmed) -> "#${trimmed.substring(1).uppercase()}"
        BARE_HEX_REGEX.matches(trimmed) -> "#${trimmed.uppercase()}"
        else -> null
    }
}

fun parseHexColorOrNull(raw: String?): Long? {
    val clean = normalizeHexString(raw) ?: return null
    val rgb = clean.substring(1).toLongOrNull(16) ?: return null
    return 0xFF000000L or rgb
}

fun formatColorHex(argb: Long): String {
    val rgb = argb and 0xFFFFFFL
    return String.format("#%06X", rgb)
}

fun relativeLuminanceArgb(argb: Long): Double {
    val r = ((argb shr 16) and 0xFFL).toDouble() / 255.0
    val g = ((argb shr 8) and 0xFFL).toDouble() / 255.0
    val b = (argb and 0xFFL).toDouble() / 255.0
    fun chan(c: Double): Double = if (c <= 0.03928) c / 12.92 else ((c + 0.055) / 1.055).pow(2.4)
    return 0.2126 * chan(r) + 0.7152 * chan(g) + 0.0722 * chan(b)
}

fun isArgbDark(argb: Long): Boolean = relativeLuminanceArgb(argb) < 0.42

fun pickContrastInk(bgArgb: Long): Long {
    val darkInk = 0xFF0B0905L
    val lightInk = 0xFFFFFFFFL
    val lBg = relativeLuminanceArgb(bgArgb)
    val lDark = relativeLuminanceArgb(darkInk)
    val lLight = relativeLuminanceArgb(lightInk)
    val ratioDark = (max(lBg, lDark) + 0.05) / (min(lBg, lDark) + 0.05)
    val ratioLight = (max(lBg, lLight) + 0.05) / (min(lBg, lLight) + 0.05)
    return if (ratioDark >= ratioLight) darkInk else lightInk
}

fun mixArgb(a: Long, b: Long, weightB: Float): Long {
    val w = weightB.coerceIn(0f, 1f)
    val rA = ((a shr 16) and 0xFFL).toFloat()
    val gA = ((a shr 8) and 0xFFL).toFloat()
    val bA = (a and 0xFFL).toFloat()
    val rB = ((b shr 16) and 0xFFL).toFloat()
    val gB = ((b shr 8) and 0xFFL).toFloat()
    val bB = (b and 0xFFL).toFloat()
    val r = (rA + (rB - rA) * w).roundToInt().coerceIn(0, 255).toLong()
    val g = (gA + (gB - gA) * w).roundToInt().coerceIn(0, 255).toLong()
    val bl = (bA + (bB - bA) * w).roundToInt().coerceIn(0, 255).toLong()
    return 0xFF000000L or (r shl 16) or (g shl 8) or bl
}

data class CustomMobileThemePreset(
    val id: String,
    val name: String,
    val baseThemeId: LuxuryThemeId,
    val isDark: Boolean,
    val colors: Map<String, Long>,
) {
    fun toJson(): JSONObject = JSONObject().apply {
        put("id", id)
        put("name", name)
        put("baseThemeId", baseThemeId.storageKey)
        put("isDark", isDark)
        val colorsObj = JSONObject()
        colors.forEach { (k, v) -> colorsObj.put(k, formatColorHex(v)) }
        put("colors", colorsObj)
    }

    companion object {
        fun fromJson(json: JSONObject): CustomMobileThemePreset? {
            val id = json.optString("id").trim()
            val name = json.optString("name").trim()
            if (id.isEmpty() || name.isEmpty()) return null
            val baseThemeId = LuxuryThemeId.fromKey(json.optString("baseThemeId", "luxury_obsidian"))
            val rawColors = json.optJSONObject("colors") ?: JSONObject()
            val parsed = linkedMapOf<String, Long>()
            EDITABLE_MOBILE_COLOR_KEYS.forEach { key ->
                val hexVal = parseHexColorOrNull(rawColors.optString(key))
                if (hexVal != null) {
                    parsed[key] = hexVal
                }
            }
            val bg = parsed["bgPrimary"] ?: baseThemeId.paletteSpec.bgPrimary
            return CustomMobileThemePreset(
                id = id,
                name = name.take(60),
                baseThemeId = baseThemeId,
                isDark = if (parsed.containsKey("bgPrimary")) isArgbDark(bg) else json.optBoolean("isDark", baseThemeId.isDark),
                colors = parsed,
            )
        }

        fun listFromJsonString(raw: String?): List<CustomMobileThemePreset> {
            if (raw.isNullOrBlank()) return emptyList()
            return runCatching {
                val arr = JSONArray(raw)
                buildList {
                    for (i in 0 until arr.length()) {
                        arr.optJSONObject(i)?.let { obj -> fromJson(obj)?.let(::add) }
                    }
                }
            }.getOrDefault(emptyList())
        }

        fun listToJsonString(list: List<CustomMobileThemePreset>): String {
            val arr = JSONArray()
            list.forEach { arr.put(it.toJson()) }
            return arr.toString()
        }
    }
}

data class MobileColorOverrides(
    val bgPrimary: Long? = null,
    val bgSecondary: Long? = null,
    val surfaceCard: Long? = null,
    val surfaceElevated: Long? = null,
    val accentPrimary: Long? = null,
    val accentSecondary: Long? = null,
    val borderSubtle: Long? = null,
    val textPrimary: Long? = null,
) {
    val hasOverrides: Boolean
        get() = listOf(
            bgPrimary,
            bgSecondary,
            surfaceCard,
            surfaceElevated,
            accentPrimary,
            accentSecondary,
            borderSubtle,
            textPrimary,
        ).any { it != null }

    fun valueForKey(key: String): Long? = when (key) {
        "bgPrimary" -> bgPrimary
        "bgSecondary" -> bgSecondary
        "surfaceCard" -> surfaceCard
        "surfaceElevated" -> surfaceElevated
        "accentPrimary" -> accentPrimary
        "accentSecondary" -> accentSecondary
        "borderSubtle" -> borderSubtle
        "textPrimary" -> textPrimary
        else -> null
    }

    fun withKey(key: String, argb: Long?): MobileColorOverrides = when (key) {
        "bgPrimary" -> copy(bgPrimary = argb)
        "bgSecondary" -> copy(bgSecondary = argb)
        "surfaceCard" -> copy(surfaceCard = argb)
        "surfaceElevated" -> copy(surfaceElevated = argb)
        "accentPrimary" -> copy(accentPrimary = argb)
        "accentSecondary" -> copy(accentSecondary = argb)
        "borderSubtle" -> copy(borderSubtle = argb)
        "textPrimary" -> copy(textPrimary = argb)
        else -> this
    }

    fun toHexMap(): Map<String, String> = buildMap {
        bgPrimary?.let { put("bgPrimary", formatColorHex(it)) }
        bgSecondary?.let { put("bgSecondary", formatColorHex(it)) }
        surfaceCard?.let { put("surfaceCard", formatColorHex(it)) }
        surfaceElevated?.let { put("surfaceElevated", formatColorHex(it)) }
        accentPrimary?.let { put("accentPrimary", formatColorHex(it)) }
        accentSecondary?.let { put("accentSecondary", formatColorHex(it)) }
        borderSubtle?.let { put("borderSubtle", formatColorHex(it)) }
        textPrimary?.let { put("textPrimary", formatColorHex(it)) }
    }

    fun toJsonString(): String {
        val obj = JSONObject()
        toHexMap().forEach { (k, v) -> obj.put(k, v) }
        return obj.toString()
    }

    companion object {
        fun fromStringMap(map: Map<String, String>): MobileColorOverrides = MobileColorOverrides(
            bgPrimary = parseHexColorOrNull(map["bgPrimary"]),
            bgSecondary = parseHexColorOrNull(map["bgSecondary"]),
            surfaceCard = parseHexColorOrNull(map["surfaceCard"]),
            surfaceElevated = parseHexColorOrNull(map["surfaceElevated"]),
            accentPrimary = parseHexColorOrNull(map["accentPrimary"]),
            accentSecondary = parseHexColorOrNull(map["accentSecondary"]),
            borderSubtle = parseHexColorOrNull(map["borderSubtle"]),
            textPrimary = parseHexColorOrNull(map["textPrimary"]),
        )

        fun fromJsonString(raw: String?): MobileColorOverrides {
            if (raw.isNullOrBlank()) return MobileColorOverrides()
            return runCatching {
                val obj = JSONObject(raw)
                val map = buildMap {
                    EDITABLE_MOBILE_COLOR_KEYS.forEach { key ->
                        val v = obj.optString(key)
                        if (v.isNotBlank() && v != "null") put(key, v)
                    }
                }
                fromStringMap(map)
            }.getOrDefault(MobileColorOverrides())
        }
    }
}

data class ResolvedMobileThemeSpec(
    val selectedThemeId: String,
    val baseThemeId: LuxuryThemeId,
    val themeName: String,
    val isDark: Boolean,
    val paletteSpec: LuxuryThemePaletteSpec,
    val hasOverrides: Boolean,
)

fun resolveMobileThemeSpec(
    selectedThemeId: String,
    overrides: MobileColorOverrides = MobileColorOverrides(),
    customThemes: List<CustomMobileThemePreset> = emptyList(),
): ResolvedMobileThemeSpec {
    val customPreset = customThemes.firstOrNull { it.id == selectedThemeId }
    val baseThemeId = customPreset?.baseThemeId ?: LuxuryThemeId.fromKey(selectedThemeId)
    val base = baseThemeId.paletteSpec

    val bgPrimary = overrides.bgPrimary ?: customPreset?.colors?.get("bgPrimary") ?: base.bgPrimary
    val bgSecondary = overrides.bgSecondary ?: customPreset?.colors?.get("bgSecondary") ?: base.bgSecondary
    val surfaceCard = overrides.surfaceCard ?: customPreset?.colors?.get("surfaceCard") ?: base.surfaceCard
    val surfaceElevated = overrides.surfaceElevated ?: customPreset?.colors?.get("surfaceElevated") ?: base.surfaceElevated
    val accentPrimary = overrides.accentPrimary ?: customPreset?.colors?.get("accentPrimary") ?: base.accentPrimary
    val accentSecondary = overrides.accentSecondary ?: customPreset?.colors?.get("accentSecondary") ?: base.accentSecondary
    val borderSubtle = overrides.borderSubtle ?: customPreset?.colors?.get("borderSubtle") ?: base.borderSubtle
    val textPrimary = overrides.textPrimary ?: customPreset?.colors?.get("textPrimary") ?: base.textPrimary

    val hasCustom = overrides.hasOverrides || customPreset != null
    val isDark = isArgbDark(bgPrimary)
    val textSecondary = if (hasCustom) mixArgb(textPrimary, bgPrimary, 0.36f) else base.textSecondary
    val inputBg = if (hasCustom) {
        if (isDark) mixArgb(bgPrimary, surfaceCard, 0.38f) else mixArgb(surfaceCard, 0xFFFFFFFFL, 0.6f)
    } else {
        base.inputBg
    }

    val merged = base.copy(
        bgPrimary = bgPrimary,
        bgSecondary = bgSecondary,
        surfaceCard = surfaceCard,
        surfaceElevated = surfaceElevated,
        inputBg = inputBg,
        accentPrimary = accentPrimary,
        onPrimary = pickContrastInk(accentPrimary),
        accentSecondary = accentSecondary,
        onSecondary = pickContrastInk(accentSecondary),
        info = accentSecondary,
        onInfo = pickContrastInk(accentSecondary),
        borderSubtle = borderSubtle,
        textPrimary = textPrimary,
        textSecondary = textSecondary,
        success = if (isDark) 0xFF38B889L else 0xFF157A56L,
        successButton = if (isDark) 0xFF1A7C59L else 0xFF157A56L,
        warning = if (isDark) 0xFFDFAC54L else 0xFFA9610BL,
        danger = if (isDark) 0xFFDF6C74L else 0xFFB92B2BL,
        dangerButton = if (isDark) 0xFFB43841L else 0xFFB92B2BL,
        paletteHexes = listOf(
            bgPrimary,
            bgSecondary,
            surfaceCard,
            surfaceElevated,
            accentPrimary,
            accentSecondary,
            borderSubtle,
            textPrimary,
        ),
    )

    return ResolvedMobileThemeSpec(
        selectedThemeId = customPreset?.id ?: baseThemeId.storageKey,
        baseThemeId = baseThemeId,
        themeName = customPreset?.name ?: baseThemeId.displayName,
        isDark = isDark,
        paletteSpec = merged,
        hasOverrides = overrides.hasOverrides,
    )
}
import org.json.JSONArray
import org.json.JSONObject
import kotlin.math.max
import kotlin.math.min
import kotlin.math.pow
import kotlin.math.roundToInt

private val STRICT_HEX_REGEX = Regex("^#[0-9A-Fa-f]{6}$")
private val BARE_HEX_REGEX = Regex("^[0-9A-Fa-f]{6}$")

val EDITABLE_MOBILE_COLOR_KEYS: List<String> = listOf(
    "bgPrimary",
    "bgSecondary",
    "surfaceCard",
    "surfaceElevated",
    "accentPrimary",
    "accentSecondary",
    "borderSubtle",
    "textPrimary",
)

fun normalizeHexString(raw: String?): String? {
    if (raw == null) return null
    val trimmed = raw.trim()
    return when {
        STRICT_HEX_REGEX.matches(trimmed) -> "#${trimmed.substring(1).uppercase()}"
        BARE_HEX_REGEX.matches(trimmed) -> "#${trimmed.uppercase()}"
        else -> null
    }
}

fun parseHexColorOrNull(raw: String?): Long? {
    val clean = normalizeHexString(raw) ?: return null
    val rgb = clean.substring(1).toLongOrNull(16) ?: return null
    return 0xFF000000L or rgb
}

fun formatColorHex(argb: Long): String {
    val rgb = argb and 0xFFFFFFL
    return String.format("#%06X", rgb)
}

fun relativeLuminanceArgb(argb: Long): Double {
    val r = ((argb shr 16) and 0xFFL).toDouble() / 255.0
    val g = ((argb shr 8) and 0xFFL).toDouble() / 255.0
    val b = (argb and 0xFFL).toDouble() / 255.0
    fun chan(c: Double): Double = if (c <= 0.03928) c / 12.92 else ((c + 0.055) / 1.055).pow(2.4)
    return 0.2126 * chan(r) + 0.7152 * chan(g) + 0.0722 * chan(b)
}

fun isArgbDark(argb: Long): Boolean = relativeLuminanceArgb(argb) < 0.42

fun pickContrastInk(bgArgb: Long): Long {
    val darkInk = 0xFF0B0905L
    val lightInk = 0xFFFFFFFFL
    val lBg = relativeLuminanceArgb(bgArgb)
    val lDark = relativeLuminanceArgb(darkInk)
    val lLight = relativeLuminanceArgb(lightInk)
    val ratioDark = (max(lBg, lDark) + 0.05) / (min(lBg, lDark) + 0.05)
    val ratioLight = (max(lBg, lLight) + 0.05) / (min(lBg, lLight) + 0.05)
    return if (ratioDark >= ratioLight) darkInk else lightInk
}

fun mixArgb(a: Long, b: Long, weightB: Float): Long {
    val w = weightB.coerceIn(0f, 1f)
    val rA = ((a shr 16) and 0xFFL).toFloat()
    val gA = ((a shr 8) and 0xFFL).toFloat()
    val bA = (a and 0xFFL).toFloat()
    val rB = ((b shr 16) and 0xFFL).toFloat()
    val gB = ((b shr 8) and 0xFFL).toFloat()
    val bB = (b and 0xFFL).toFloat()
    val r = (rA + (rB - rA) * w).roundToInt().coerceIn(0, 255).toLong()
    val g = (gA + (gB - gA) * w).roundToInt().coerceIn(0, 255).toLong()
    val bl = (bA + (bB - bA) * w).roundToInt().coerceIn(0, 255).toLong()
    return 0xFF000000L or (r shl 16) or (g shl 8) or bl
}

data class CustomMobileThemePreset(
    val id: String,
    val name: String,
    val baseThemeId: LuxuryThemeId,
    val isDark: Boolean,
    val colors: Map<String, Long>,
) {
    fun toJson(): JSONObject = JSONObject().apply {
        put("id", id)
        put("name", name)
        put("baseThemeId", baseThemeId.storageKey)
        put("isDark", isDark)
        val colorsObj = JSONObject()
        colors.forEach { (k, v) -> colorsObj.put(k, formatColorHex(v)) }
        put("colors", colorsObj)
    }

    companion object {
        fun fromJson(json: JSONObject): CustomMobileThemePreset? {
            val id = json.optString("id").trim()
            val name = json.optString("name").trim()
            if (id.isEmpty() || name.isEmpty()) return null
            val baseThemeId = LuxuryThemeId.fromKey(json.optString("baseThemeId", "luxury_obsidian"))
            val rawColors = json.optJSONObject("colors") ?: JSONObject()
            val parsed = linkedMapOf<String, Long>()
            EDITABLE_MOBILE_COLOR_KEYS.forEach { key ->
                val hexVal = parseHexColorOrNull(rawColors.optString(key))
                if (hexVal != null) {
                    parsed[key] = hexVal
                }
            }
            val bg = parsed["bgPrimary"] ?: baseThemeId.paletteSpec.bgPrimary
            return CustomMobileThemePreset(
                id = id,
                name = name.take(60),
                baseThemeId = baseThemeId,
                isDark = if (parsed.containsKey("bgPrimary")) isArgbDark(bg) else json.optBoolean("isDark", baseThemeId.isDark),
                colors = parsed,
            )
        }

        fun listFromJsonString(raw: String?): List<CustomMobileThemePreset> {
            if (raw.isNullOrBlank()) return emptyList()
            return runCatching {
                val arr = JSONArray(raw)
                buildList {
                    for (i in 0 until arr.length()) {
                        arr.optJSONObject(i)?.let { obj -> fromJson(obj)?.let(::add) }
                    }
                }
            }.getOrDefault(emptyList())
        }

        fun listToJsonString(list: List<CustomMobileThemePreset>): String {
            val arr = JSONArray()
            list.forEach { arr.put(it.toJson()) }
            return arr.toString()
        }
    }
}

data class MobileColorOverrides(
    val bgPrimary: Long? = null,
    val bgSecondary: Long? = null,
    val surfaceCard: Long? = null,
    val surfaceElevated: Long? = null,
    val accentPrimary: Long? = null,
    val accentSecondary: Long? = null,
    val borderSubtle: Long? = null,
    val textPrimary: Long? = null,
) {
    val hasOverrides: Boolean
        get() = listOf(
            bgPrimary,
            bgSecondary,
            surfaceCard,
            surfaceElevated,
            accentPrimary,
            accentSecondary,
            borderSubtle,
            textPrimary,
        ).any { it != null }

    fun valueForKey(key: String): Long? = when (key) {
        "bgPrimary" -> bgPrimary
        "bgSecondary" -> bgSecondary
        "surfaceCard" -> surfaceCard
        "surfaceElevated" -> surfaceElevated
        "accentPrimary" -> accentPrimary
        "accentSecondary" -> accentSecondary
        "borderSubtle" -> borderSubtle
        "textPrimary" -> textPrimary
        else -> null
    }

    fun withKey(key: String, argb: Long?): MobileColorOverrides = when (key) {
        "bgPrimary" -> copy(bgPrimary = argb)
        "bgSecondary" -> copy(bgSecondary = argb)
        "surfaceCard" -> copy(surfaceCard = argb)
        "surfaceElevated" -> copy(surfaceElevated = argb)
        "accentPrimary" -> copy(accentPrimary = argb)
        "accentSecondary" -> copy(accentSecondary = argb)
        "borderSubtle" -> copy(borderSubtle = argb)
        "textPrimary" -> copy(textPrimary = argb)
        else -> this
    }

    fun toHexMap(): Map<String, String> = buildMap {
        bgPrimary?.let { put("bgPrimary", formatColorHex(it)) }
        bgSecondary?.let { put("bgSecondary", formatColorHex(it)) }
        surfaceCard?.let { put("surfaceCard", formatColorHex(it)) }
        surfaceElevated?.let { put("surfaceElevated", formatColorHex(it)) }
        accentPrimary?.let { put("accentPrimary", formatColorHex(it)) }
        accentSecondary?.let { put("accentSecondary", formatColorHex(it)) }
        borderSubtle?.let { put("borderSubtle", formatColorHex(it)) }
        textPrimary?.let { put("textPrimary", formatColorHex(it)) }
    }

    fun toJsonString(): String {
        val obj = JSONObject()
        toHexMap().forEach { (k, v) -> obj.put(k, v) }
        return obj.toString()
    }

    companion object {
        fun fromStringMap(map: Map<String, String>): MobileColorOverrides = MobileColorOverrides(
            bgPrimary = parseHexColorOrNull(map["bgPrimary"]),
            bgSecondary = parseHexColorOrNull(map["bgSecondary"]),
            surfaceCard = parseHexColorOrNull(map["surfaceCard"]),
            surfaceElevated = parseHexColorOrNull(map["surfaceElevated"]),
            accentPrimary = parseHexColorOrNull(map["accentPrimary"]),
            accentSecondary = parseHexColorOrNull(map["accentSecondary"]),
            borderSubtle = parseHexColorOrNull(map["borderSubtle"]),
            textPrimary = parseHexColorOrNull(map["textPrimary"]),
        )

        fun fromJsonString(raw: String?): MobileColorOverrides {
            if (raw.isNullOrBlank()) return MobileColorOverrides()
            return runCatching {
                val obj = JSONObject(raw)
                val map = buildMap {
                    EDITABLE_MOBILE_COLOR_KEYS.forEach { key ->
                        val v = obj.optString(key)
                        if (v.isNotBlank() && v != "null") put(key, v)
                    }
                }
                fromStringMap(map)
            }.getOrDefault(MobileColorOverrides())
        }
    }
}

data class ResolvedMobileThemeSpec(
    val selectedThemeId: String,
    val baseThemeId: LuxuryThemeId,
    val themeName: String,
    val isDark: Boolean,
    val paletteSpec: LuxuryThemePaletteSpec,
    val hasOverrides: Boolean,
)

fun resolveMobileThemeSpec(
    selectedThemeId: String,
    overrides: MobileColorOverrides = MobileColorOverrides(),
    customThemes: List<CustomMobileThemePreset> = emptyList(),
): ResolvedMobileThemeSpec {
    val customPreset = customThemes.firstOrNull { it.id == selectedThemeId }
    val baseThemeId = customPreset?.baseThemeId ?: LuxuryThemeId.fromKey(selectedThemeId)
    val base = baseThemeId.paletteSpec

    val bgPrimary = overrides.bgPrimary ?: customPreset?.colors?.get("bgPrimary") ?: base.bgPrimary
    val bgSecondary = overrides.bgSecondary ?: customPreset?.colors?.get("bgSecondary") ?: base.bgSecondary
    val surfaceCard = overrides.surfaceCard ?: customPreset?.colors?.get("surfaceCard") ?: base.surfaceCard
    val surfaceElevated = overrides.surfaceElevated ?: customPreset?.colors?.get("surfaceElevated") ?: base.surfaceElevated
    val accentPrimary = overrides.accentPrimary ?: customPreset?.colors?.get("accentPrimary") ?: base.accentPrimary
    val accentSecondary = overrides.accentSecondary ?: customPreset?.colors?.get("accentSecondary") ?: base.accentSecondary
    val borderSubtle = overrides.borderSubtle ?: customPreset?.colors?.get("borderSubtle") ?: base.borderSubtle
    val textPrimary = overrides.textPrimary ?: customPreset?.colors?.get("textPrimary") ?: base.textPrimary

    val hasCustom = overrides.hasOverrides || customPreset != null
    val isDark = isArgbDark(bgPrimary)
    val textSecondary = if (hasCustom) mixArgb(textPrimary, bgPrimary, 0.36f) else base.textSecondary
    val inputBg = if (hasCustom) {
        if (isDark) mixArgb(bgPrimary, surfaceCard, 0.38f) else mixArgb(surfaceCard, 0xFFFFFFFFL, 0.6f)
    } else {
        base.inputBg
    }

    val merged = base.copy(
        bgPrimary = bgPrimary,
        bgSecondary = bgSecondary,
        surfaceCard = surfaceCard,
        surfaceElevated = surfaceElevated,
        inputBg = inputBg,
        accentPrimary = accentPrimary,
        onPrimary = pickContrastInk(accentPrimary),
        accentSecondary = accentSecondary,
        onSecondary = pickContrastInk(accentSecondary),
        info = accentSecondary,
        onInfo = pickContrastInk(accentSecondary),
        borderSubtle = borderSubtle,
        textPrimary = textPrimary,
        textSecondary = textSecondary,
        success = if (isDark) 0xFF38B889L else 0xFF157A56L,
        successButton = if (isDark) 0xFF1A7C59L else 0xFF157A56L,
        warning = if (isDark) 0xFFDFAC54L else 0xFFA9610BL,
        danger = if (isDark) 0xFFDF6C74L else 0xFFB92B2BL,
        dangerButton = if (isDark) 0xFFB43841L else 0xFFB92B2BL,
        paletteHexes = listOf(
            bgPrimary,
            bgSecondary,
            surfaceCard,
            surfaceElevated,
            accentPrimary,
            accentSecondary,
            borderSubtle,
            textPrimary,
        ),
    )

    return ResolvedMobileThemeSpec(
        selectedThemeId = customPreset?.id ?: baseThemeId.storageKey,
        baseThemeId = baseThemeId,
        themeName = customPreset?.name ?: baseThemeId.displayName,
        isDark = isDark,
        paletteSpec = merged,
        hasOverrides = overrides.hasOverrides,
    )
}

data class LuxuryThemePaletteSpec(
    val bgPrimary: Long,
    val bgSecondary: Long,
    val surfaceCard: Long,
    val surfaceElevated: Long,
    val inputBg: Long,
    val accentPrimary: Long,
    val onPrimary: Long,
    val accentSecondary: Long,
    val onSecondary: Long,
    val info: Long,
    val onInfo: Long,
    val borderSubtle: Long,
    val textPrimary: Long,
    val textSecondary: Long,
    val success: Long,
    val successButton: Long,
    val warning: Long,
    val danger: Long,
    val dangerButton: Long,
    val paletteHexes: List<Long>,
    val paletteNames: List<String>,
)

enum class LuxuryThemeId(
    val storageKey: String,
    val displayName: String,
    val subtitle: String,
    val isDark: Boolean,
    val paletteSpec: LuxuryThemePaletteSpec,
) {
    LUXURY_OBSIDIAN(
        storageKey = "luxury_obsidian",
        displayName = "Luxury Obsidian",
        subtitle = "Deep black & charcoal layers with champagne gold, muted bronze & platinum silver",
        isDark = true,
        paletteSpec = LuxuryThemePaletteSpec(
            bgPrimary = 0xFF08090C,
            bgSecondary = 0xFF111319,
            surfaceCard = 0xFF171A23,
            surfaceElevated = 0xFF202431,
            inputBg = 0xFF0D1016,
            accentPrimary = 0xFFD4B46A,
            onPrimary = 0xFF0A0907,
            accentSecondary = 0xFF9C7A4C,
            onSecondary = 0xFFFCF7EC,
            info = 0xFF88A6CC,
            onInfo = 0xFF08111C,
            borderSubtle = 0xFF343946,
            textPrimary = 0xFFF3EFE6,
            textSecondary = 0xFF9FA6B5,
            success = 0xFF38B889,
            successButton = 0xFF1A7C59,
            warning = 0xFFDFAC54,
            danger = 0xFFDF6C74,
            dangerButton = 0xFFB43841,
            paletteHexes = listOf(0xFF08090C, 0xFF111319, 0xFF171A23, 0xFF202431, 0xFFD4B46A, 0xFF9C7A4C, 0xFF88A6CC, 0xFFF3EFE6),
            paletteNames = listOf("Deep Black", "Charcoal", "Champagne Gold", "Platinum", "Muted Bronze", "Silver", "Obsidian Slate", "Ivory Ink"),
        ),
    ),
    MIDNIGHT_SAPPHIRE(
        storageKey = "midnight_sapphire",
        displayName = "Midnight Sapphire",
        subtitle = "Midnight navy & royal blue depth paired with sapphire, ice blue, silver & subtle cyan",
        isDark = true,
        paletteSpec = LuxuryThemePaletteSpec(
            bgPrimary = 0xFF060B18,
            bgSecondary = 0xFF0B142A,
            surfaceCard = 0xFF111D3B,
            surfaceElevated = 0xFF182952,
            inputBg = 0xFF091124,
            accentPrimary = 0xFF60C5FA,
            onPrimary = 0xFF051324,
            accentSecondary = 0xFF2EC4D6,
            onSecondary = 0xFF041A21,
            info = 0xFF3B6FE0,
            onInfo = 0xFFFFFFFF,
            borderSubtle = 0xFF283D6D,
            textPrimary = 0xFFEAF2FF,
            textSecondary = 0xFF98B0D3,
            success = 0xFF34D399,
            successButton = 0xFF157D58,
            warning = 0xFFF6B747,
            danger = 0xFFF47272,
            dangerButton = 0xFFBD363D,
            paletteHexes = listOf(0xFF060B18, 0xFF0B142A, 0xFF111D3B, 0xFF182952, 0xFF60C5FA, 0xFF2EC4D6, 0xFF3B6FE0, 0xFFEAF2FF),
            paletteNames = listOf("Midnight Navy", "Royal Blue", "Sapphire", "Ice Blue", "Silver", "Subtle Cyan", "Steel Blue", "Frost Ink"),
        ),
    ),
    GRAPHITE_PLATINUM(
        storageKey = "graphite_platinum",
        displayName = "Graphite Platinum",
        subtitle = "Dark charcoal & graphite architecture with titanium, steel grey & brushed silver",
        isDark = true,
        paletteSpec = LuxuryThemePaletteSpec(
            bgPrimary = 0xFF0E1014,
            bgSecondary = 0xFF161920,
            surfaceCard = 0xFF1E222B,
            surfaceElevated = 0xFF272C37,
            inputBg = 0xFF12141A,
            accentPrimary = 0xFFE4E7EC,
            onPrimary = 0xFF0F1116,
            accentSecondary = 0xFF9AA3B2,
            onSecondary = 0xFF0E1014,
            info = 0xFF7CA4D4,
            onInfo = 0xFF0B1420,
            borderSubtle = 0xFF373D4B,
            textPrimary = 0xFFF8F9FA,
            textSecondary = 0xFFA4ACB9,
            success = 0xFF3AC292,
            successButton = 0xFF167C58,
            warning = 0xFFE5A94C,
            danger = 0xFFEA7474,
            dangerButton = 0xFFB8393F,
            paletteHexes = listOf(0xFF0E1014, 0xFF161920, 0xFF1E222B, 0xFF272C37, 0xFFE4E7EC, 0xFF9AA3B2, 0xFF7CA4D4, 0xFFF8F9FA),
            paletteNames = listOf("Dark Charcoal", "Graphite", "Titanium", "Steel Grey", "Platinum", "Brushed Silver", "Alloy Edge", "Crisp White"),
        ),
    ),
    CHAMPAGNE_GOLD(
        storageKey = "champagne_gold",
        displayName = "Champagne Gold",
        subtitle = "Elegant brown & deep bronze surfaces accented with warm champagne, muted gold & ivory",
        isDark = true,
        paletteSpec = LuxuryThemePaletteSpec(
            bgPrimary = 0xFF120D08,
            bgSecondary = 0xFF1B140D,
            surfaceCard = 0xFF241B12,
            surfaceElevated = 0xFF302418,
            inputBg = 0xFF17110B,
            accentPrimary = 0xFFE7C87D,
            onPrimary = 0xFF160F08,
            accentSecondary = 0xFFBA8B4E,
            onSecondary = 0xFF160F08,
            info = 0xFFC8A87A,
            onInfo = 0xFF160F08,
            borderSubtle = 0xFF473626,
            textPrimary = 0xFFFAF3E3,
            textSecondary = 0xFFC2B097,
            success = 0xFF43BC8E,
            successButton = 0xFF187854,
            warning = 0xFFECA748,
            danger = 0xFFE6736D,
            dangerButton = 0xFFB63834,
            paletteHexes = listOf(0xFF120D08, 0xFF1B140D, 0xFF241B12, 0xFF302418, 0xFFE7C87D, 0xFFBA8B4E, 0xFFC8A87A, 0xFFFAF3E3),
            paletteNames = listOf("Elegant Brown", "Deep Bronze", "Umber", "Warm Champagne", "Muted Gold", "Ivory", "Cream", "Antique Brass"),
        ),
    ),
    PREMIUM_LIGHT_IVORY(
        storageKey = "premium_light_ivory",
        displayName = "Premium Light Ivory",
        subtitle = "Warm ivory & soft beige daylight canvas with pearl white cards, taupe & champagne",
        isDark = false,
        paletteSpec = LuxuryThemePaletteSpec(
            bgPrimary = 0xFFF5F1E8,
            bgSecondary = 0xFFEAE3D4,
            surfaceCard = 0xFFFFFFFF,
            surfaceElevated = 0xFFFAF7F0,
            inputBg = 0xFFFFFFFF,
            accentPrimary = 0xFF8A6528,
            onPrimary = 0xFFFFFFFF,
            accentSecondary = 0xFF6E5E4F,
            onSecondary = 0xFFFFFFFF,
            info = 0xFF2B6CB0,
            onInfo = 0xFFFFFFFF,
            borderSubtle = 0xFFD6CCB9,
            textPrimary = 0xFF1B1916,
            textSecondary = 0xFF5A554E,
            success = 0xFF157A56,
            successButton = 0xFF157A56,
            warning = 0xFFA9610B,
            danger = 0xFFB92B2B,
            dangerButton = 0xFFB92B2B,
            paletteHexes = listOf(0xFFF5F1E8, 0xFFEAE3D4, 0xFFFFFFFF, 0xFFFAF7F0, 0xFF8A6528, 0xFF6E5E4F, 0xFFD6CCB9, 0xFF1B1916),
            paletteNames = listOf("Warm Ivory", "Soft Beige", "Pearl White", "Champagne", "Taupe", "Refined Grey", "Linen", "Espresso Ink"),
        ),
    ),
    ROYAL_AMETHYST(
        storageKey = "royal_amethyst",
        displayName = "Royal Amethyst",
        subtitle = "Deep purple & velvet plum layers illuminated by royal violet, lavender & soft lilac",
        isDark = true,
        paletteSpec = LuxuryThemePaletteSpec(
            bgPrimary = 0xFF0D0814,
            bgSecondary = 0xFF150E22,
            surfaceCard = 0xFF1E1532,
            surfaceElevated = 0xFF291D43,
            inputBg = 0xFF120C1E,
            accentPrimary = 0xFFC792FA,
            onPrimary = 0xFF130920,
            accentSecondary = 0xFF8B5CF6,
            onSecondary = 0xFFFFFFFF,
            info = 0xFFE2CCFC,
            onInfo = 0xFF1B0D2E,
            borderSubtle = 0xFF3C2D5E,
            textPrimary = 0xFFF4EFFC,
            textSecondary = 0xFFB0A2CB,
            success = 0xFF38C998,
            successButton = 0xFF177E5C,
            warning = 0xFFF3B749,
            danger = 0xFFF2728B,
            dangerButton = 0xFFBF2F50,
            paletteHexes = listOf(0xFF0D0814, 0xFF150E22, 0xFF1E1532, 0xFF291D43, 0xFFC792FA, 0xFF8B5CF6, 0xFFE2CCFC, 0xFFF4EFFC),
            paletteNames = listOf("Deep Purple", "Plum", "Royal Violet", "Lavender", "Soft Lilac", "Silver", "Amethyst Dusk", "Pearl Mist"),
        ),
    ),
    EMERALD_AURORA(
        storageKey = "emerald_aurora",
        displayName = "Emerald Aurora",
        subtitle = "Forest green & dark teal canopy paired with emerald, jade, mint, champagne & soft sage",
        isDark = true,
        paletteSpec = LuxuryThemePaletteSpec(
            bgPrimary = 0xFF05110E,
            bgSecondary = 0xFF0A1C17,
            surfaceCard = 0xFF102822,
            surfaceElevated = 0xFF16362E,
            inputBg = 0xFF081814,
            accentPrimary = 0xFF3AD69C,
            onPrimary = 0xFF041610,
            accentSecondary = 0xFFD4BA82,
            onSecondary = 0xFF161208,
            info = 0xFF2EC4B6,
            onInfo = 0xFF041A18,
            borderSubtle = 0xFF234B40,
            textPrimary = 0xFFEAF8F3,
            textSecondary = 0xFF96BCB0,
            success = 0xFF3AD69C,
            successButton = 0xFF167A56,
            warning = 0xFFE5B558,
            danger = 0xFFEC7476,
            dangerButton = 0xFFBE373C,
            paletteHexes = listOf(0xFF05110E, 0xFF0A1C17, 0xFF102822, 0xFF16362E, 0xFF3AD69C, 0xFFD4BA82, 0xFF2EC4B6, 0xFFEAF8F3),
            paletteNames = listOf("Forest Green", "Dark Teal", "Emerald", "Jade", "Mint", "Champagne", "Soft Sage", "Botanical Mist"),
        ),
    ),
    ARCTIC_GLACIER(
        storageKey = "arctic_glacier",
        displayName = "Arctic Glacier",
        subtitle = "Ice blue & glacier white daylight surfaces anchored by steel blue, pale cyan & deep navy",
        isDark = false,
        paletteSpec = LuxuryThemePaletteSpec(
            bgPrimary = 0xFFE9F1F8,
            bgSecondary = 0xFFDCE7F2,
            surfaceCard = 0xFFFFFFFF,
            surfaceElevated = 0xFFF3F8FD,
            inputBg = 0xFFFFFFFF,
            accentPrimary = 0xFF1D5E91,
            onPrimary = 0xFFFFFFFF,
            accentSecondary = 0xFF0E7C86,
            onSecondary = 0xFFFFFFFF,
            info = 0xFF3B82A6,
            onInfo = 0xFFFFFFFF,
            borderSubtle = 0xFFC4D5E6,
            textPrimary = 0xFF0F1E33,
            textSecondary = 0xFF465B75,
            success = 0xFF0F7A5A,
            successButton = 0xFF0F7A5A,
            warning = 0xFFB45E09,
            danger = 0xFFBE1E3E,
            dangerButton = 0xFFBE1E3E,
            paletteHexes = listOf(0xFFE9F1F8, 0xFFDCE7F2, 0xFFFFFFFF, 0xFFF3F8FD, 0xFF1D5E91, 0xFF0E7C86, 0xFF3B82A6, 0xFF0F1E33),
            paletteNames = listOf("Ice Blue", "Glacier White", "Steel Blue", "Pale Cyan", "Silver", "Deep Navy", "Frost Slate", "Arctic Ink"),
        ),
    ),
    CRIMSON_VELVET(
        storageKey = "crimson_velvet",
        displayName = "Crimson Velvet",
        subtitle = "Velvet charcoal & burgundy layers finished with wine red, rose gold & muted blush",
        isDark = true,
        paletteSpec = LuxuryThemePaletteSpec(
            bgPrimary = 0xFF120A0D,
            bgSecondary = 0xFF1D0E14,
            surfaceCard = 0xFF28131B,
            surfaceElevated = 0xFF351A24,
            inputBg = 0xFF170C10,
            accentPrimary = 0xFFE6B098,
            onPrimary = 0xFF1B090F,
            accentSecondary = 0xFFD94662,
            onSecondary = 0xFFFFFFFF,
            info = 0xFFD493A3,
            onInfo = 0xFF1B090F,
            borderSubtle = 0xFF4D2835,
            textPrimary = 0xFFFCF2F4,
            textSecondary = 0xFFC49EA7,
            success = 0xFF3AC897,
            successButton = 0xFF167B58,
            warning = 0xFFEAB152,
            danger = 0xFFF25C69,
            dangerButton = 0xFFBD283B,
            paletteHexes = listOf(0xFF120A0D, 0xFF1D0E14, 0xFF28131B, 0xFF351A24, 0xFFE6B098, 0xFFD94662, 0xFFD493A3, 0xFFFCF2F4),
            paletteNames = listOf("Charcoal", "Burgundy", "Wine Red", "Deep Crimson", "Rose Gold", "Muted Blush", "Claret", "Ivory Blush"),
        ),
    ),
    OCEANIC_TEAL(
        storageKey = "oceanic_teal",
        displayName = "Oceanic Teal",
        subtitle = "Deep ocean blue & abyssal teal depth balanced with turquoise, aqua, sea green & platinum",
        isDark = true,
        paletteSpec = LuxuryThemePaletteSpec(
            bgPrimary = 0xFF05131B,
            bgSecondary = 0xFF091E29,
            surfaceCard = 0xFF0F2A38,
            surfaceElevated = 0xFF153848,
            inputBg = 0xFF071923,
            accentPrimary = 0xFF38D6C4,
            onPrimary = 0xFF04191D,
            accentSecondary = 0xFF5EC7A4,
            onSecondary = 0xFF051A13,
            info = 0xFF45B8E0,
            onInfo = 0xFF041720,
            borderSubtle = 0xFF214A5C,
            textPrimary = 0xFFECF9FC,
            textSecondary = 0xFF92B7C4,
            success = 0xFF38C998,
            successButton = 0xFF157B59,
            warning = 0xFFECB64D,
            danger = 0xFFEE7378,
            dangerButton = 0xFFB9353E,
            paletteHexes = listOf(0xFF05131B, 0xFF091E29, 0xFF0F2A38, 0xFF153848, 0xFF38D6C4, 0xFF5EC7A4, 0xFF45B8E0, 0xFFECF9FC),
            paletteNames = listOf("Deep Ocean", "Teal", "Turquoise", "Aqua", "Sea Green", "Platinum", "Reef Slate", "Seafoam Ink"),
        ),
    ),
    CYBER_NEON(
        storageKey = "cyber_neon",
        displayName = "Cyber Neon",
        subtitle = "Deep space black & graphite architecture with neon cyan, electric blue, violet & magenta",
        isDark = true,
        paletteSpec = LuxuryThemePaletteSpec(
            bgPrimary = 0xFF07080F,
            bgSecondary = 0xFF0F1220,
            surfaceCard = 0xFF151B2E,
            surfaceElevated = 0xFF1D253E,
            inputBg = 0xFF0B0E1A,
            accentPrimary = 0xFF22D3EE,
            onPrimary = 0xFF04131B,
            accentSecondary = 0xFFD946B8,
            onSecondary = 0xFFFFFFFF,
            info = 0xFF3B82F6,
            onInfo = 0xFFFFFFFF,
            borderSubtle = 0xFF283558,
            textPrimary = 0xFFEEF6FF,
            textSecondary = 0xFF98A9CB,
            success = 0xFF2EE09A,
            successButton = 0xFF127A52,
            warning = 0xFFF4B844,
            danger = 0xFFF45D7A,
            dangerButton = 0xFFBE294B,
            paletteHexes = listOf(0xFF07080F, 0xFF0F1220, 0xFF151B2E, 0xFF1D253E, 0xFF22D3EE, 0xFFD946B8, 0xFF3B82F6, 0xFFEEF6FF),
            paletteNames = listOf("Space Black", "Graphite", "Electric Blue", "Violet", "Neon Cyan", "Controlled Magenta", "Tech Slate", "Ice White"),
        ),
    ),
    SUNSET_TITANIUM(
        storageKey = "sunset_titanium",
        displayName = "Sunset Titanium",
        subtitle = "Warm charcoal & titanium depth infused with deep bronze, copper, burnt orange & warm gold",
        isDark = true,
        paletteSpec = LuxuryThemePaletteSpec(
            bgPrimary = 0xFF120F11,
            bgSecondary = 0xFF1B1618,
            surfaceCard = 0xFF251D1C,
            surfaceElevated = 0xFF322623,
            inputBg = 0xFF171213,
            accentPrimary = 0xFFF2AE49,
            onPrimary = 0xFF180E03,
            accentSecondary = 0xFFE67648,
            onSecondary = 0xFF1C0903,
            info = 0xFFD98D62,
            onInfo = 0xFF1A0D05,
            borderSubtle = 0xFF483734,
            textPrimary = 0xFFFDF4EB,
            textSecondary = 0xFFC1ABA3,
            success = 0xFF3AC897,
            successButton = 0xFF177B58,
            warning = 0xFFF2AE49,
            danger = 0xFFED6B6E,
            dangerButton = 0xFFBB3239,
            paletteHexes = listOf(0xFF120F11, 0xFF1B1618, 0xFF251D1C, 0xFF322623, 0xFFF2AE49, 0xFFE67648, 0xFFD98D62, 0xFFFDF4EB),
            paletteNames = listOf("Charcoal", "Titanium", "Deep Bronze", "Copper", "Burnt Orange", "Muted Coral", "Warm Gold", "Warm Ivory"),
        ),
    );

    val swatchPrimaryHex: Long
        get() = paletteSpec.accentPrimary

    val swatchSecondaryHex: Long
        get() = paletteSpec.accentSecondary

    val swatchSurfaceHex: Long
        get() = paletteSpec.surfaceCard

    val paletteHexes: List<Long>
        get() = paletteSpec.paletteHexes

    val paletteNames: List<String>
        get() = paletteSpec.paletteNames

    companion object {
        fun fromKey(key: String?): LuxuryThemeId {
            if (key == "light") return PREMIUM_LIGHT_IVORY
            if (key == "dark") return LUXURY_OBSIDIAN
            return entries.firstOrNull { it.storageKey == key } ?: LUXURY_OBSIDIAN
        }
    }
}

data class LuxuryAccentTokens(
    val bgPrimary: Color,
    val bgSecondary: Color,
    val surfaceCard: Color,
    val surfaceElevated: Color,
    val inputSurface: Color,
    val accentPrimary: Color,
    val accentSecondary: Color,
    val info: Color,
    val borderSubtle: Color,
    val textPrimary: Color,
    val textSecondary: Color,
    val success: Color,
    val successButton: Color,
    val warning: Color,
    val danger: Color,
    val dangerButton: Color,
    val reducedMotion: Boolean,
)

private fun defaultTokens(): LuxuryAccentTokens {
    val p = LuxuryThemeId.LUXURY_OBSIDIAN.paletteSpec
    return LuxuryAccentTokens(
        bgPrimary = Color(p.bgPrimary),
        bgSecondary = Color(p.bgSecondary),
        surfaceCard = Color(p.surfaceCard),
        surfaceElevated = Color(p.surfaceElevated),
        inputSurface = Color(p.inputBg),
        accentPrimary = Color(p.accentPrimary),
        accentSecondary = Color(p.accentSecondary),
        info = Color(p.info),
        borderSubtle = Color(p.borderSubtle),
        textPrimary = Color(p.textPrimary),
        textSecondary = Color(p.textSecondary),
        success = Color(p.success),
        successButton = Color(p.successButton),
        warning = Color(p.warning),
        danger = Color(p.danger),
        dangerButton = Color(p.dangerButton),
        reducedMotion = false,
    )
}

val LocalLuxuryTokens = staticCompositionLocalOf { defaultTokens() }

private fun schemeForSpec(isDark: Boolean, p: LuxuryThemePaletteSpec): ColorScheme {
    return if (isDark) {
        darkColorScheme(
            primary = Color(p.accentPrimary),
            onPrimary = Color(p.onPrimary),
            primaryContainer = Color(p.surfaceElevated),
            onPrimaryContainer = Color(p.textPrimary),
            secondary = Color(p.accentSecondary),
            onSecondary = Color(p.onSecondary),
            secondaryContainer = Color(p.surfaceElevated),
            onSecondaryContainer = Color(p.textPrimary),
            tertiary = Color(p.info),
            onTertiary = Color(p.onInfo),
            background = Color(p.bgPrimary),
            onBackground = Color(p.textPrimary),
            surface = Color(p.surfaceCard),
            onSurface = Color(p.textPrimary),
            surfaceVariant = Color(p.surfaceElevated),
            onSurfaceVariant = Color(p.textSecondary),
            surfaceContainerLowest = Color(p.bgPrimary),
            surfaceContainerLow = Color(p.bgSecondary),
            surfaceContainer = Color(p.surfaceCard),
            surfaceContainerHigh = Color(p.surfaceElevated),
            surfaceContainerHighest = Color(p.surfaceElevated),
            outline = Color(p.borderSubtle),
            outlineVariant = Color(p.borderSubtle),
            error = Color(p.danger),
            onError = Color(0xFFFFFFFF),
            errorContainer = Color(p.dangerButton).copy(alpha = 0.24f),
            onErrorContainer = Color(p.danger),
        )
    } else {
        lightColorScheme(
            primary = Color(p.accentPrimary),
            onPrimary = Color(p.onPrimary),
            primaryContainer = Color(p.surfaceElevated),
            onPrimaryContainer = Color(p.textPrimary),
            secondary = Color(p.accentSecondary),
            onSecondary = Color(p.onSecondary),
            secondaryContainer = Color(p.surfaceElevated),
            onSecondaryContainer = Color(p.textPrimary),
            tertiary = Color(p.info),
            onTertiary = Color(p.onInfo),
            background = Color(p.bgPrimary),
            onBackground = Color(p.textPrimary),
            surface = Color(p.surfaceCard),
            onSurface = Color(p.textPrimary),
            surfaceVariant = Color(p.surfaceElevated),
            onSurfaceVariant = Color(p.textSecondary),
            surfaceContainerLowest = Color(p.bgPrimary),
            surfaceContainerLow = Color(p.bgSecondary),
            surfaceContainer = Color(p.surfaceCard),
            surfaceContainerHigh = Color(p.surfaceElevated),
            surfaceContainerHighest = Color(p.surfaceElevated),
            outline = Color(p.borderSubtle),
            outlineVariant = Color(p.borderSubtle),
            error = Color(p.danger),
            onError = Color(0xFFFFFFFF),
            errorContainer = Color(p.dangerButton).copy(alpha = 0.14f),
            onErrorContainer = Color(p.danger),
        )
    }
}

private val LuxuryTypography = Typography(
    headlineSmall = TextStyle(
        fontFamily = FontFamily.SansSerif,
        fontWeight = FontWeight.SemiBold,
        fontSize = 22.sp,
        lineHeight = 28.sp,
    ),
    titleMedium = TextStyle(
        fontFamily = FontFamily.SansSerif,
        fontWeight = FontWeight.SemiBold,
        fontSize = 16.sp,
        lineHeight = 22.sp,
    ),
    bodyMedium = TextStyle(
        fontFamily = FontFamily.SansSerif,
        fontWeight = FontWeight.Normal,
        fontSize = 14.sp,
        lineHeight = 20.sp,
    ),
    labelMedium = TextStyle(
        fontFamily = FontFamily.SansSerif,
        fontWeight = FontWeight.Medium,
        fontSize = 12.sp,
        lineHeight = 16.sp,
    ),
)

private val LuxuryShapes = Shapes(
    small = RoundedCornerShape(10.dp),
    medium = RoundedCornerShape(14.dp),
    large = RoundedCornerShape(18.dp),
)

@Composable
fun WhatsAppPersonalAiTheme(
    themeId: LuxuryThemeId,
    reducedMotion: Boolean = false,
    selectedThemeId: String? = null,
    colorOverrides: MobileColorOverrides = MobileColorOverrides(),
    customThemes: List<CustomMobileThemePreset> = emptyList(),
    content: @Composable () -> Unit,
) {
    val resolved = resolveMobileThemeSpec(
        selectedThemeId = selectedThemeId ?: themeId.storageKey,
        overrides = colorOverrides,
        customThemes = customThemes,
    )
    val spec = resolved.paletteSpec
    val scheme = schemeForSpec(resolved.isDark, spec)
    val tokens = LuxuryAccentTokens(
        bgPrimary = Color(spec.bgPrimary),
        bgSecondary = Color(spec.bgSecondary),
        surfaceCard = Color(spec.surfaceCard),
        surfaceElevated = Color(spec.surfaceElevated),
        inputSurface = Color(spec.inputBg),
        accentPrimary = Color(spec.accentPrimary),
        accentSecondary = Color(spec.accentSecondary),
        info = Color(spec.info),
        borderSubtle = Color(spec.borderSubtle),
        textPrimary = Color(spec.textPrimary),
        textSecondary = Color(spec.textSecondary),
        success = Color(spec.success),
        successButton = Color(spec.successButton),
        warning = Color(spec.warning),
        danger = Color(spec.danger),
        dangerButton = Color(spec.dangerButton),
        reducedMotion = reducedMotion,
    )

    CompositionLocalProvider(LocalLuxuryTokens provides tokens) {
        MaterialTheme(
            colorScheme = scheme,
            typography = LuxuryTypography,
            shapes = LuxuryShapes,
            content = content,
        )
    }
}

package com.whatsapppersonalai.companion.core.theme

import androidx.compose.animation.AnimatedVisibility
import androidx.compose.animation.core.FastOutSlowInEasing
import androidx.compose.animation.core.tween
import androidx.compose.animation.fadeIn
import androidx.compose.animation.fadeOut
import androidx.compose.animation.slideInVertically
import androidx.compose.runtime.Composable
import androidx.compose.ui.Modifier

/**
 * Unified Luxury Motion primitives for Android Companion.
 * Mirrors Web CSS / Motion reduced-motion behavior: subtle, crisp transitions
 * that degrade immediately to instant state changes when reducedMotion is enabled.
 */
object LuxuryMotion {
    const val FAST_DURATION_MS = 150
    const val STANDARD_DURATION_MS = 240

    fun <T> standardTween(reducedMotion: Boolean) = tween<T>(
        durationMillis = if (reducedMotion) 0 else STANDARD_DURATION_MS,
        easing = FastOutSlowInEasing,
    )

    fun <T> fastTween(reducedMotion: Boolean) = tween<T>(
        durationMillis = if (reducedMotion) 0 else FAST_DURATION_MS,
        easing = FastOutSlowInEasing,
    )
}

@Composable
fun LuxuryFadeSlide(
    visible: Boolean,
    modifier: Modifier = Modifier,
    content: @Composable () -> Unit,
) {
    val reduced = LocalLuxuryTokens.current.reducedMotion
    if (reduced) {
        if (visible) {
            content()
        }
        return
    }
    AnimatedVisibility(
        visible = visible,
        modifier = modifier,
        enter = fadeIn(LuxuryMotion.fastTween(false)) +
            slideInVertically(LuxuryMotion.standardTween(false)) { it / 12 },
        exit = fadeOut(LuxuryMotion.fastTween(false)),
    ) {
        content()
    }
}

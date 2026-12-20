package com.example.ui

import androidx.compose.foundation.Canvas
import androidx.compose.foundation.background
import androidx.compose.foundation.border
import androidx.compose.foundation.layout.Arrangement
import androidx.compose.foundation.layout.Box
import androidx.compose.foundation.layout.Column
import androidx.compose.foundation.layout.Row
import androidx.compose.foundation.layout.fillMaxSize
import androidx.compose.foundation.layout.navigationBarsPadding
import androidx.compose.foundation.layout.padding
import androidx.compose.foundation.layout.size
import androidx.compose.foundation.shape.CircleShape
import androidx.compose.material3.MaterialTheme
import androidx.compose.material3.Text
import androidx.compose.runtime.Composable
import androidx.compose.runtime.getValue
import androidx.compose.runtime.mutableFloatStateOf
import androidx.compose.runtime.mutableStateOf
import androidx.compose.runtime.remember
import androidx.compose.runtime.setValue
import androidx.compose.ui.Alignment
import androidx.compose.ui.Modifier
import androidx.compose.ui.draw.clip
import androidx.compose.ui.geometry.Offset
import androidx.compose.ui.graphics.Color
import androidx.compose.ui.graphics.drawscope.Stroke
import androidx.compose.ui.input.pointer.PointerEventType
import androidx.compose.ui.input.pointer.PointerId
import androidx.compose.ui.input.pointer.pointerInput
import androidx.compose.ui.platform.LocalDensity
import androidx.compose.ui.platform.testTag
import androidx.compose.ui.res.stringResource
import androidx.compose.ui.text.font.FontWeight
import androidx.compose.ui.unit.Dp
import androidx.compose.ui.unit.dp
import androidx.compose.ui.unit.sp
import com.example.R
import com.example.game.TouchInputState
import com.example.ui.theme.WormColors
import kotlin.math.hypot

@Composable
fun WormTowerTouchControls(
    touch: TouchInputState,
    grappleReady: Boolean,
    showHint: Boolean,
    modifier: Modifier = Modifier
) {
    Box(
        modifier = modifier
            .fillMaxSize()
            .navigationBarsPadding()
    ) {
        // Left-side Floating Virtual Analog Stick
        FloatingStickZone(
            touch = touch,
            modifier = Modifier
                .align(Alignment.BottomStart)
                .size(width = 210.dp, height = 210.dp)
                .padding(start = 12.dp, bottom = 12.dp)
                .testTag("mobile_joystick")
        )

        if (showHint) {
            Text(
                text = stringResource(R.string.touch_controls_hint),
                style = MaterialTheme.typography.labelSmall,
                color = WormColors.ParchmentLight.copy(alpha = 0.72f),
                modifier = Modifier
                    .align(Alignment.BottomCenter)
                    .padding(bottom = 14.dp)
                    .background(WormColors.BgObsidian.copy(alpha = 0.55f), MaterialTheme.shapes.small)
                    .padding(horizontal = 10.dp, vertical = 4.dp)
            )
        }

        // Right-side Action Cluster: DASH, HOOK (Grapple), JUMP
        Row(
            horizontalArrangement = Arrangement.spacedBy(12.dp),
            verticalAlignment = Alignment.Bottom,
            modifier = Modifier
                .align(Alignment.BottomEnd)
                .padding(end = 18.dp, bottom = 20.dp)
        ) {
            Column(
                verticalArrangement = Arrangement.spacedBy(12.dp),
                horizontalAlignment = Alignment.End
            ) {
                ActionHoldOrTapButton(
                    label = stringResource(R.string.action_dash),
                    subLabel = null,
                    size = 60.dp,
                    accent = WormColors.SteamCyan,
                    highlighted = false,
                    tag = "dash_button",
                    onPress = { touch.dashTapPending = true },
                    onRelease = {}
                )
                ActionHoldOrTapButton(
                    label = stringResource(R.string.action_hook),
                    subLabel = if (grappleReady) stringResource(R.string.hook_lock) else null,
                    size = 66.dp,
                    accent = if (grappleReady) WormColors.EmeraldRune else WormColors.GoldAmber,
                    highlighted = grappleReady,
                    tag = "hook_button",
                    onPress = { touch.grappleTapPending = true },
                    onRelease = {}
                )
            }

            ActionHoldOrTapButton(
                label = stringResource(R.string.action_jump),
                subLabel = null,
                size = 82.dp,
                accent = WormColors.GoldAmber,
                highlighted = false,
                tag = "jump_button",
                onPress = {
                    touch.jumpHeld = true
                    touch.jumpTapPending = true
                },
                onRelease = {
                    touch.jumpHeld = false
                }
            )
        }
    }
}

@Composable
private fun FloatingStickZone(
    touch: TouchInputState,
    modifier: Modifier = Modifier
) {
    val maxRadiusPx = with(LocalDensity.current) { 58.dp.toPx() }
    var activePointer by remember { mutableStateOf<PointerId?>(null) }
    var origin by remember { mutableStateOf(Offset.Zero) }
    var knob by remember { mutableStateOf(Offset.Zero) }
    var isEngaged by remember { mutableStateOf(false) }

    Box(
        modifier = modifier.pointerInput(touch, maxRadiusPx) {
            awaitPointerEventScope {
                while (true) {
                    val event = awaitPointerEvent()
                    if (activePointer == null && event.type == PointerEventType.Press) {
                        val pressed = event.changes.firstOrNull { it.pressed }
                        if (pressed != null) {
                            activePointer = pressed.id
                            origin = pressed.position
                            knob = pressed.position
                            isEngaged = true
                            touch.stickActive = true
                            touch.stickX = 0f
                            touch.stickY = 0f
                            pressed.consume()
                        }
                    } else if (activePointer != null) {
                        val tracked = event.changes.firstOrNull { it.id == activePointer }
                        if (tracked == null || !tracked.pressed) {
                            activePointer = null
                            isEngaged = false
                            touch.stickActive = false
                            touch.stickX = 0f
                            touch.stickY = 0f
                        } else {
                            val dx = tracked.position.x - origin.x
                            val dy = tracked.position.y - origin.y
                            val dist = hypot(dx, dy)
                            val clamped = if (dist > maxRadiusPx) maxRadiusPx / dist else 1f
                            knob = Offset(origin.x + dx * clamped, origin.y + dy * clamped)
                            val nx = ((dx / maxRadiusPx)).coerceIn(-1f, 1f)
                            val ny = (-(dy / maxRadiusPx)).coerceIn(-1f, 1f)
                            touch.stickX = nx
                            touch.stickY = ny
                            touch.stickActive = true
                            tracked.consume()
                        }
                    }
                }
            }
        }
    ) {
        val baseGold = WormColors.GoldAmber
        val emerald = WormColors.EmeraldRune
        val darkFill = WormColors.BgObsidian
        Canvas(modifier = Modifier.fillMaxSize()) {
            val defaultCenter = Offset(size.width * 0.42f, size.height * 0.56f)
            val baseCenter = if (isEngaged) origin else defaultCenter
            val stickCenter = if (isEngaged) knob else defaultCenter
            val outerR = maxRadiusPx

            drawCircle(
                color = darkFill.copy(alpha = if (isEngaged) 0.55f else 0.34f),
                radius = outerR,
                center = baseCenter
            )
            drawCircle(
                color = (if (isEngaged) emerald else baseGold).copy(alpha = if (isEngaged) 0.72f else 0.35f),
                radius = outerR,
                center = baseCenter,
                style = Stroke(width = 2.5.dp.toPx())
            )
            drawCircle(
                color = (if (isEngaged) emerald else baseGold).copy(alpha = if (isEngaged) 0.92f else 0.58f),
                radius = 22.dp.toPx(),
                center = stickCenter
            )
            drawCircle(
                color = WormColors.ParchmentLight.copy(alpha = 0.65f),
                radius = 22.dp.toPx(),
                center = stickCenter,
                style = Stroke(width = 1.5.dp.toPx())
            )
        }
    }
}

@Composable
private fun ActionHoldOrTapButton(
    label: String,
    subLabel: String?,
    size: Dp,
    accent: Color,
    highlighted: Boolean,
    tag: String,
    onPress: () -> Unit,
    onRelease: () -> Unit
) {
    var pressed by remember { mutableStateOf(false) }
    var activePointer by remember { mutableStateOf<PointerId?>(null) }

    val fillAlpha = when {
        pressed -> 0.52f
        highlighted -> 0.38f
        else -> 0.68f
    }
    val bg = if (pressed || highlighted) accent.copy(alpha = fillAlpha) else WormColors.BgObsidian.copy(alpha = fillAlpha)
    val borderColor = if (highlighted || pressed) accent else accent.copy(alpha = 0.62f)

    Box(
        contentAlignment = Alignment.Center,
        modifier = Modifier
            .size(size)
            .clip(CircleShape)
            .background(bg)
            .border(if (highlighted) 2.5.dp else 1.5.dp, borderColor, CircleShape)
            .testTag(tag)
            .pointerInput(tag) {
                awaitPointerEventScope {
                    while (true) {
                        val event = awaitPointerEvent()
                        if (activePointer == null && event.type == PointerEventType.Press) {
                            val change = event.changes.firstOrNull { it.pressed }
                            if (change != null) {
                                activePointer = change.id
                                pressed = true
                                onPress()
                                change.consume()
                            }
                        } else if (activePointer != null) {
                            val change = event.changes.firstOrNull { it.id == activePointer }
                            if (change == null || !change.pressed) {
                                activePointer = null
                                pressed = false
                                onRelease()
                            } else {
                                change.consume()
                            }
                        }
                    }
                }
            }
    ) {
        Column(horizontalAlignment = Alignment.CenterHorizontally) {
            Text(
                text = label,
                color = if (highlighted && !pressed) WormColors.EmeraldRune else WormColors.ParchmentLight,
                fontWeight = FontWeight.ExtraBold,
                fontSize = if (size >= 76.dp) 14.sp else 12.sp,
                letterSpacing = 0.8.sp
            )
            if (subLabel != null) {
                Text(
                    text = subLabel,
                    color = WormColors.EmeraldRune,
                    fontWeight = FontWeight.Bold,
                    fontSize = 9.sp,
                    letterSpacing = 0.5.sp
                )
            }
        }
    }
}

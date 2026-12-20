package com.example.ui

import android.opengl.GLSurfaceView
import androidx.activity.compose.BackHandler
import androidx.compose.foundation.layout.Box
import androidx.compose.foundation.layout.fillMaxSize
import androidx.compose.foundation.layout.padding
import androidx.compose.runtime.Composable
import androidx.compose.runtime.DisposableEffect
import androidx.compose.runtime.getValue
import androidx.compose.runtime.remember
import androidx.compose.ui.Alignment
import androidx.compose.ui.Modifier
import androidx.compose.ui.platform.LocalContext
import androidx.compose.ui.unit.dp
import androidx.compose.ui.viewinterop.AndroidView
import androidx.lifecycle.Lifecycle
import androidx.lifecycle.LifecycleEventObserver
import androidx.lifecycle.compose.LocalLifecycleOwner
import androidx.lifecycle.compose.collectAsStateWithLifecycle
import androidx.lifecycle.viewmodel.compose.viewModel
import com.example.game.GamePhase
import com.example.game.WormAIState
import com.example.graphics.WormTowerRenderer

@Composable
fun WormTowerScreen(
    vm: WormTowerViewModel = viewModel()
) {
    val uiState by vm.uiState.collectAsStateWithLifecycle()
    val context = LocalContext.current
    val lifecycleOwner = LocalLifecycleOwner.current

    val glSurfaceView = remember {
        GLSurfaceView(context).apply {
            setEGLContextClientVersion(3)
            preserveEGLContextOnPause = true
            setRenderer(WormTowerRenderer(vm.simulation))
            renderMode = GLSurfaceView.RENDERMODE_CONTINUOUSLY
            addOnLayoutChangeListener { _, left, top, right, bottom, _, _, _, _ ->
                val w = right - left
                val h = bottom - top
                if (w > 0 && h > 0) {
                    val maxDim = kotlin.math.max(w, h)
                    if (maxDim > 1280) {
                        val scale = 1280f / maxDim.toFloat()
                        val targetW = (w * scale).toInt().coerceAtLeast(1)
                        val targetH = (h * scale).toInt().coerceAtLeast(1)
                        if (holder.surfaceFrame.width() != targetW || holder.surfaceFrame.height() != targetH) {
                            holder.setFixedSize(targetW, targetH)
                        }
                    }
                }
            }
        }
    }

    DisposableEffect(lifecycleOwner, glSurfaceView) {
        val observer = LifecycleEventObserver { _, event ->
            when (event) {
                Lifecycle.Event.ON_PAUSE -> {
                    glSurfaceView.onPause()
                    vm.onLifecyclePause()
                }
                Lifecycle.Event.ON_RESUME -> {
                    glSurfaceView.onResume()
                    vm.onLifecycleResume()
                }
                else -> Unit
            }
        }
        lifecycleOwner.lifecycle.addObserver(observer)
        onDispose {
            lifecycleOwner.lifecycle.removeObserver(observer)
        }
    }

    BackHandler(
        enabled = uiState.isOutpostOpen ||
            uiState.isHowToPlayOpen ||
            uiState.isGameMenuOpen ||
            uiState.gameState.status == GamePhase.PLAYING
    ) {
        vm.handleBackPressed()
    }

    val status = uiState.gameState.status
    val hasModalOpen = uiState.isGameMenuOpen || uiState.isOutpostOpen || uiState.isHowToPlayOpen
    val isPlayingActive = status == GamePhase.PLAYING && !hasModalOpen
    val wormDanger = isPlayingActive &&
        (uiState.telemetry.wormState == WormAIState.TELEGRAPH || uiState.telemetry.wormState == WormAIState.LUNGE)

    Box(modifier = Modifier.fillMaxSize()) {
        // 1. Live 3D OpenGL ES 3.0 Diorama Viewport
        AndroidView(
            factory = { glSurfaceView },
            modifier = Modifier.fillMaxSize()
        )

        // 2. Fiery Breach Warning Vignette
        BreachVignetteOverlay(active = wormDanger)

        // 3. Top Compact HUD Bar (during active climb)
        if (status == GamePhase.PLAYING) {
            HudBar(
                uiState = uiState,
                onOpenMenu = { vm.toggleGameMenu(true) },
                modifier = Modifier.align(Alignment.TopCenter)
            )
        }

        // 4. Slow-Mo Freefall Banner
        FreefallBanner(
            visible = isPlayingActive && uiState.telemetry.freefalling,
            modifier = Modifier
                .align(Alignment.Center)
                .padding(bottom = 80.dp)
        )

        // 5. Dual-Thumb Multi-Touch Controls
        if (isPlayingActive && !uiState.telemetry.freefalling) {
            WormTowerTouchControls(
                touch = vm.touchInput,
                grappleReady = uiState.telemetry.grappleReady,
                showHint = uiState.showControlsHint
            )
        }

        // 6. Start Screen Overlay
        if (status == GamePhase.START && !hasModalOpen) {
            StartOverlay(
                uiState = uiState,
                onStart = { vm.initGame() },
                onAdjustTier = { vm.adjustStartTier(it) },
                onOpenOutpost = { vm.openOutpost(true) },
                onOpenHowToPlay = { vm.openHowToPlay(true) }
            )
        }

        // 7. Tier Complete / Game Over / Victory Overlays
        if ((status == GamePhase.LEVEL_COMPLETE || status == GamePhase.GAME_OVER || status == GamePhase.VICTORY) && !hasModalOpen) {
            EndStateOverlay(
                uiState = uiState,
                onAdvanceNextTier = { vm.advanceNextTier() },
                onOpenOutpost = { vm.openOutpost(true) },
                onRetryTier = { vm.retryCurrentTier() },
                onPlayAgain = { vm.resetGame() },
                onMainMenu = { vm.quitToMenu() }
            )
        }

        // 8. Pause / Game Menu Modal
        if (uiState.isGameMenuOpen && !uiState.isOutpostOpen && !uiState.isHowToPlayOpen) {
            GameMenuModal(
                uiState = uiState,
                onResume = { vm.toggleGameMenu(false) },
                onOpenOutpost = { vm.openOutpost(true) },
                onToggleSfx = { vm.toggleSfx() },
                onToggleMusic = { vm.toggleMusic() },
                onToggleAssist = { vm.toggleAssist() },
                onRetryLevel = { vm.retryCurrentTier() },
                onOpenHowToPlay = { vm.openHowToPlay(true) },
                onQuitToMenu = { vm.quitToMenu() }
            )
        }

        // 9. Climber's Outpost Store Modal
        if (uiState.isOutpostOpen) {
            OutpostModal(
                uiState = uiState,
                onSelectTab = { vm.setOutpostTab(it) },
                onBuyAttribute = { vm.buyAttribute(it) },
                onBuyGear = { vm.buyGear(it) },
                onClose = { vm.openOutpost(false) }
            )
        }

        // 10. How To Play Guide Modal
        if (uiState.isHowToPlayOpen) {
            HowToPlayModal(onClose = { vm.openHowToPlay(false) })
        }
    }
}

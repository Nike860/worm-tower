package com.example.ui

import android.app.Application
import androidx.lifecycle.AndroidViewModel
import androidx.lifecycle.viewModelScope
import com.example.audio.SoundEngine
import com.example.data.ProgressionRepository
import com.example.game.AttributeKey
import com.example.game.GameConfig
import com.example.game.GamePhase
import com.example.game.GameState
import com.example.game.GearKey
import com.example.game.HudTelemetry
import com.example.game.PlayerProgression
import com.example.game.ProgressionCatalog
import com.example.game.SimulationEngine
import com.example.game.SimulationListener
import com.example.game.TouchInputState
import kotlinx.coroutines.Job
import kotlinx.coroutines.delay
import kotlinx.coroutines.flow.MutableStateFlow
import kotlinx.coroutines.flow.StateFlow
import kotlinx.coroutines.flow.asStateFlow
import kotlinx.coroutines.flow.first
import kotlinx.coroutines.flow.update
import kotlinx.coroutines.launch
import kotlin.math.min

enum class OutpostTab {
    ATTRIBUTES,
    GEAR
}

data class WormTowerUiState(
    val gameState: GameState = GameState(),
    val progression: PlayerProgression = PlayerProgression(),
    val selectedStartTier: Int = 1,
    val telemetry: HudTelemetry = HudTelemetry(),
    val isGameMenuOpen: Boolean = false,
    val isHowToPlayOpen: Boolean = false,
    val isOutpostOpen: Boolean = false,
    val outpostTab: OutpostTab = OutpostTab.ATTRIBUTES,
    val isMusicMuted: Boolean = false,
    val isSfxMuted: Boolean = false,
    val assistOn: Boolean = false,
    val showControlsHint: Boolean = true,
    val runId: Int = 0
)

class WormTowerViewModel(application: Application) : AndroidViewModel(application) {
    private val repository = ProgressionRepository(application.applicationContext)
    val soundEngine = SoundEngine()
    val touchInput = TouchInputState()

    private val _uiState = MutableStateFlow(WormTowerUiState())
    val uiState: StateFlow<WormTowerUiState> = _uiState.asStateFlow()

    private var levelStartScore = 0
    private var hintTimerJob: Job? = null
    private var isResumed = true

    private val simListener = object : SimulationListener {
        override fun onTelemetry(telemetry: HudTelemetry) {
            _uiState.update { it.copy(telemetry = telemetry) }
        }

        override fun onScoreChanged(delta: Int) {
            _uiState.update { st ->
                st.copy(gameState = st.gameState.copy(score = st.gameState.score + delta))
            }
        }

        override fun onEarnCoins(amount: Int) {
            var updatedProg: PlayerProgression? = null
            _uiState.update { st ->
                val nextProg = st.progression.copy(coins = st.progression.coins + amount)
                updatedProg = nextProg
                st.copy(progression = nextProg)
            }
            updatedProg?.let { prog ->
                simulation.progression = prog
                persistProgression(prog)
            }
        }

        override fun onLivesChanged(lives: Int) {
            _uiState.update { st ->
                st.copy(gameState = st.gameState.copy(lives = lives))
            }
        }

        override fun onTierCleared(tier: Int, tierBonus: Int, isFinalSummit: Boolean) {
            var updatedProg: PlayerProgression? = null
            _uiState.update { st ->
                val unlocked = min(GameConfig.TOTAL_TIERS, if (isFinalSummit) GameConfig.TOTAL_TIERS else tier + 1)
                val nextProg = if (unlocked > st.progression.highestTier) {
                    st.progression.copy(highestTier = unlocked)
                } else {
                    st.progression
                }
                updatedProg = nextProg
                st.copy(
                    progression = nextProg,
                    selectedStartTier = unlocked,
                    gameState = st.gameState.copy(
                        status = if (isFinalSummit) GamePhase.VICTORY else GamePhase.LEVEL_COMPLETE,
                        score = st.gameState.score + tierBonus
                    )
                )
            }
            updatedProg?.let { prog ->
                simulation.progression = prog
                persistProgression(prog)
            }
            syncSimulationAndAudio()
        }

        override fun onGameOver() {
            _uiState.update { st ->
                st.copy(
                    gameState = st.gameState.copy(
                        status = GamePhase.GAME_OVER,
                        lives = 0
                    )
                )
            }
            syncSimulationAndAudio()
        }
    }

    val simulation: SimulationEngine = SimulationEngine(soundEngine, touchInput, simListener)

    init {
        viewModelScope.launch {
            val saved = repository.stateFlow.first()
            soundEngine.sfxMuted = saved.sfxMuted
            soundEngine.setMusicMuted(saved.musicMuted)
            simulation.progression = saved.progression
            simulation.assistOn = saved.assistOn
            val initialTier = saved.progression.highestTier.coerceIn(1, GameConfig.TOTAL_TIERS)
            _uiState.update { st ->
                val updated = st.copy(
                    progression = saved.progression,
                    selectedStartTier = initialTier,
                    isSfxMuted = saved.sfxMuted,
                    isMusicMuted = saved.musicMuted,
                    assistOn = saved.assistOn,
                    gameState = if (st.gameState.status == GamePhase.START) {
                        st.gameState.copy(level = initialTier)
                    } else {
                        st.gameState
                    }
                )
                updated
            }
            if (_uiState.value.gameState.status == GamePhase.START) {
                simulation.requestReset(initialTier)
            }
        }
    }

    fun initGame() {
        soundEngine.playCrispClick()
        val startTier = _uiState.value.selectedStartTier.coerceIn(1, _uiState.value.progression.highestTier)
        levelStartScore = 0
        touchInput.reset()
        _uiState.update { st ->
            st.copy(
                isGameMenuOpen = false,
                isOutpostOpen = false,
                isHowToPlayOpen = false,
                runId = st.runId + 1,
                gameState = GameState(
                    status = GamePhase.PLAYING,
                    score = 0,
                    level = startTier,
                    lives = GameConfig.STARTING_LIVES
                ),
                telemetry = HudTelemetry(
                    hearts = GameConfig.STARTING_LIVES,
                    maxHearts = GameConfig.STARTING_LIVES
                )
            )
        }
        simulation.requestReset(startTier)
        syncSimulationAndAudio()
        triggerHintTimer()
    }

    fun resetGame() {
        soundEngine.playCrispClick()
        val startTier = _uiState.value.progression.highestTier.coerceIn(1, GameConfig.TOTAL_TIERS)
        levelStartScore = 0
        touchInput.reset()
        _uiState.update { st ->
            st.copy(
                isGameMenuOpen = false,
                isOutpostOpen = false,
                isHowToPlayOpen = false,
                selectedStartTier = startTier,
                runId = st.runId + 1,
                gameState = GameState(
                    status = GamePhase.PLAYING,
                    score = 0,
                    level = startTier,
                    lives = GameConfig.STARTING_LIVES
                ),
                telemetry = HudTelemetry(
                    hearts = GameConfig.STARTING_LIVES,
                    maxHearts = GameConfig.STARTING_LIVES
                )
            )
        }
        simulation.requestReset(startTier)
        syncSimulationAndAudio()
        triggerHintTimer()
    }

    fun advanceNextTier() {
        soundEngine.playCrispClick()
        val current = _uiState.value
        val nextLevel = (current.gameState.level + 1).coerceIn(1, GameConfig.TOTAL_TIERS)
        levelStartScore = current.gameState.score
        touchInput.reset()
        _uiState.update { st ->
            st.copy(
                isGameMenuOpen = false,
                isOutpostOpen = false,
                runId = st.runId + 1,
                gameState = st.gameState.copy(
                    status = GamePhase.PLAYING,
                    level = nextLevel,
                    lives = GameConfig.STARTING_LIVES
                )
            )
        }
        simulation.requestReset(nextLevel)
        syncSimulationAndAudio()
    }

    fun retryCurrentTier() {
        soundEngine.playCrispClick()
        val currentLevel = _uiState.value.gameState.level.coerceIn(1, GameConfig.TOTAL_TIERS)
        touchInput.reset()
        _uiState.update { st ->
            st.copy(
                isGameMenuOpen = false,
                isOutpostOpen = false,
                runId = st.runId + 1,
                gameState = st.gameState.copy(
                    status = GamePhase.PLAYING,
                    score = levelStartScore,
                    lives = GameConfig.STARTING_LIVES
                )
            )
        }
        simulation.requestReset(currentLevel)
        syncSimulationAndAudio()
    }

    fun quitToMenu() {
        soundEngine.playCrispClick()
        touchInput.reset()
        val tier = _uiState.value.progression.highestTier.coerceIn(1, GameConfig.TOTAL_TIERS)
        _uiState.update { st ->
            st.copy(
                isGameMenuOpen = false,
                isOutpostOpen = false,
                isHowToPlayOpen = false,
                selectedStartTier = tier,
                gameState = GameState(
                    status = GamePhase.START,
                    score = 0,
                    level = tier,
                    lives = GameConfig.STARTING_LIVES
                )
            )
        }
        simulation.requestReset(tier)
        syncSimulationAndAudio()
    }

    fun adjustStartTier(delta: Int) {
        soundEngine.playCrispClick()
        _uiState.update { st ->
            val maxTier = st.progression.highestTier.coerceIn(1, GameConfig.TOTAL_TIERS)
            val next = (st.selectedStartTier + delta).coerceIn(1, maxTier)
            st.copy(
                selectedStartTier = next,
                gameState = if (st.gameState.status == GamePhase.START) {
                    st.gameState.copy(level = next)
                } else {
                    st.gameState
                }
            )
        }
        if (_uiState.value.gameState.status == GamePhase.START) {
            simulation.requestReset(_uiState.value.selectedStartTier)
        }
    }

    fun toggleGameMenu(open: Boolean? = null) {
        soundEngine.playCrispClick()
        touchInput.reset()
        _uiState.update { st ->
            val next = open ?: !st.isGameMenuOpen
            st.copy(isGameMenuOpen = next)
        }
        syncSimulationAndAudio()
    }

    fun openOutpost(open: Boolean) {
        soundEngine.playCrispClick()
        touchInput.reset()
        _uiState.update { it.copy(isOutpostOpen = open) }
        syncSimulationAndAudio()
    }

    fun setOutpostTab(tab: OutpostTab) {
        soundEngine.playCrispClick()
        _uiState.update { it.copy(outpostTab = tab) }
    }

    fun openHowToPlay(open: Boolean) {
        soundEngine.playCrispClick()
        touchInput.reset()
        _uiState.update { it.copy(isHowToPlayOpen = open) }
        syncSimulationAndAudio()
    }

    fun buyAttribute(key: AttributeKey) {
        val item = ProgressionCatalog.ATTRIBUTES.firstOrNull { it.key == key } ?: return
        var boughtProg: PlayerProgression? = null
        _uiState.update { st ->
            val lv = st.progression.attributeLevel(key)
            val cost = ProgressionCatalog.getAttributeCost(item, lv)
            if (lv >= ProgressionCatalog.MAX_ATTR_LEVEL || st.progression.coins < cost) {
                return@update st
            }
            val nextProg = st.progression.withAttributeIncremented(key, cost)
            boughtProg = nextProg
            st.copy(progression = nextProg)
        }
        boughtProg?.let { prog ->
            soundEngine.playPowerupChime()
            simulation.progression = prog
            persistProgression(prog)
        }
    }

    fun buyGear(key: GearKey) {
        val item = ProgressionCatalog.GEAR.firstOrNull { it.key == key } ?: return
        var boughtProg: PlayerProgression? = null
        _uiState.update { st ->
            val cur = st.progression.gearTier(key)
            val cost = ProgressionCatalog.getGearNextCost(item, cur)
            if (cur >= ProgressionCatalog.MAX_GEAR_TIER || st.progression.coins < cost) {
                return@update st
            }
            val nextProg = st.progression.withGearUpgraded(key, cost)
            boughtProg = nextProg
            st.copy(progression = nextProg)
        }
        boughtProg?.let { prog ->
            soundEngine.playLevelUpStinger()
            simulation.progression = prog
            persistProgression(prog)
        }
    }

    fun toggleSfx() {
        val nextMuted = !_uiState.value.isSfxMuted
        soundEngine.sfxMuted = nextMuted
        if (!nextMuted) soundEngine.playCrispClick()
        _uiState.update { it.copy(isSfxMuted = nextMuted) }
        persistSettings()
    }

    fun toggleMusic() {
        soundEngine.playCrispClick()
        val nextMuted = !_uiState.value.isMusicMuted
        soundEngine.setMusicMuted(nextMuted)
        _uiState.update { it.copy(isMusicMuted = nextMuted) }
        persistSettings()
    }

    fun toggleAssist() {
        soundEngine.playCrispClick()
        val nextAssist = !_uiState.value.assistOn
        simulation.assistOn = nextAssist
        _uiState.update { it.copy(assistOn = nextAssist) }
        persistSettings()
    }

    fun handleBackPressed(): Boolean {
        val st = _uiState.value
        return when {
            st.isOutpostOpen -> {
                openOutpost(false)
                true
            }
            st.isHowToPlayOpen -> {
                openHowToPlay(false)
                true
            }
            st.isGameMenuOpen -> {
                toggleGameMenu(false)
                true
            }
            st.gameState.status == GamePhase.PLAYING -> {
                toggleGameMenu(true)
                true
            }
            else -> false
        }
    }

    fun onLifecyclePause() {
        isResumed = false
        touchInput.reset()
        soundEngine.onPause()
        syncSimulationAndAudio()
    }

    fun onLifecycleResume() {
        isResumed = true
        soundEngine.onResume()
        syncSimulationAndAudio()
    }

    private fun triggerHintTimer() {
        hintTimerJob?.cancel()
        _uiState.update { it.copy(showControlsHint = true) }
        hintTimerJob = viewModelScope.launch {
            delay(5500L)
            _uiState.update { it.copy(showControlsHint = false) }
        }
    }

    private fun syncSimulationAndAudio() {
        val st = _uiState.value
        val modalPaused = st.isGameMenuOpen || st.isOutpostOpen || st.isHowToPlayOpen || !isResumed
        simulation.phase = st.gameState.status
        simulation.isPaused = modalPaused
        simulation.progression = st.progression
        simulation.assistOn = st.assistOn
        if (st.gameState.status != GamePhase.PLAYING || modalPaused) {
            touchInput.reset()
        }
        val playMusic = isResumed &&
            !modalPaused &&
            (st.gameState.status == GamePhase.PLAYING || st.gameState.status == GamePhase.LEVEL_COMPLETE)
        soundEngine.setMusicPlaying(playMusic)
    }

    private fun persistProgression(prog: PlayerProgression) {
        viewModelScope.launch {
            repository.saveProgression(prog)
        }
    }

    private fun persistSettings() {
        val st = _uiState.value
        viewModelScope.launch {
            repository.saveSettings(
                sfxMuted = st.isSfxMuted,
                musicMuted = st.isMusicMuted,
                assistOn = st.assistOn
            )
        }
    }

    override fun onCleared() {
        super.onCleared()
        soundEngine.release()
    }
}

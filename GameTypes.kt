package com.example.game

enum class PlatformKind {
    BALCONY,
    CRUMBLE,
    WALLPANEL,
    SANCTUARY
}

data class PlatformData(
    val id: String,
    val kind: PlatformKind,
    val theta: Float,
    val arcSpan: Float,
    val y: Float,
    val thickness: Float,
    val innerRadius: Float,
    val outerRadius: Float,
    val hasArchway: Boolean = false,
    val archOffsetAngle: Float = 0f,
    val corbelCount: Int = 2
)

data class AlcoveData(
    val id: String,
    val theta: Float,
    val y: Float,
    val width: Float,
    val height: Float,
    val depth: Float
)

data class GrappleAnchorData(
    val id: String,
    val theta: Float,
    val y: Float,
    val radius: Float
)

data class SteamVentData(
    val id: String,
    val theta: Float,
    val y: Float,
    val radius: Float,
    val boostHeight: Float
)

data class BrazierData(
    val id: String,
    val theta: Float,
    val pivotY: Float,
    val chainLength: Float,
    val radius: Float,
    val swingAmplitude: Float,
    val swingSpeed: Float,
    val phase: Float
)

data class CoinData(
    val id: String,
    val theta: Float,
    val y: Float,
    val radius: Float
)

data class MasonryBrickData(
    val theta: Float,
    val y: Float,
    val radius: Float,
    val scaleX: Float,
    val scaleY: Float,
    val scaleZ: Float,
    val pitch: Float,
    val yawJitter: Float,
    val roll: Float,
    val colorInt: Int
)

data class TowerTierData(
    val tier: Int,
    val baseY: Float,
    val goalY: Float,
    val goalTheta: Float,
    val spawnTheta: Float,
    val spawnY: Float,
    val platforms: List<PlatformData>,
    val alcoves: List<AlcoveData>,
    val grapples: List<GrappleAnchorData>,
    val steamVents: List<SteamVentData>,
    val braziers: List<BrazierData>,
    val coins: List<CoinData>,
    val bricks: List<MasonryBrickData>
)

enum class WormAIState {
    PATROL,
    TELEGRAPH,
    LUNGE,
    COOLDOWN
}

enum class WormVariant {
    STONE,
    ARMORED,
    TWIN
}

fun wormVariantForTier(tier: Int): WormVariant = when {
    tier >= 12 -> WormVariant.TWIN
    tier >= 6 -> WormVariant.ARMORED
    else -> WormVariant.STONE
}

enum class ClimberAnimState {
    IDLE,
    RUN,
    JUMP,
    MANTLE,
    GRAPPLE,
    DASH,
    FREEFALL
}

enum class GamePhase {
    START,
    PLAYING,
    GAME_OVER,
    VICTORY,
    LEVEL_COMPLETE
}

data class GameState(
    val status: GamePhase = GamePhase.START,
    val score: Int = 0,
    val level: Int = 1,
    val lives: Int = GameConfig.STARTING_LIVES
)

data class HudTelemetry(
    val inAlcove: Boolean = false,
    val wormState: WormAIState = WormAIState.PATROL,
    val wormVariant: WormVariant = WormVariant.STONE,
    val wormWarning: Float = 0f,
    val grappleReady: Boolean = false,
    val altitudePct: Int = 0,
    val staminaPct: Int = 100,
    val combo: Int = 0,
    val hearts: Int = GameConfig.STARTING_LIVES,
    val maxHearts: Int = GameConfig.STARTING_LIVES,
    val freefalling: Boolean = false
)

enum class CrumbleStage {
    SOLID,
    SHAKING,
    FALLEN
}

class CrumbleRuntime(
    var stage: CrumbleStage = CrumbleStage.SOLID,
    var timer: Float = 0f
)

class TouchInputState {
    @Volatile var stickX: Float = 0f
    @Volatile var stickY: Float = 0f
    @Volatile var stickActive: Boolean = false
    @Volatile var jumpHeld: Boolean = false
    @Volatile var jumpTapPending: Boolean = false
    @Volatile var grappleTapPending: Boolean = false
    @Volatile var dashTapPending: Boolean = false

    fun reset() {
        stickX = 0f
        stickY = 0f
        stickActive = false
        jumpHeld = false
        jumpTapPending = false
        grappleTapPending = false
        dashTapPending = false
    }
}

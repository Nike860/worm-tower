package com.example.game

import com.example.audio.SoundEngine
import kotlin.math.PI
import kotlin.math.abs
import kotlin.math.asin
import kotlin.math.atan2
import kotlin.math.cos
import kotlin.math.exp
import kotlin.math.floor
import kotlin.math.hypot
import kotlin.math.max
import kotlin.math.min
import kotlin.math.pow
import kotlin.math.roundToInt
import kotlin.math.sign
import kotlin.math.sin
import kotlin.math.sqrt
import kotlin.random.Random

class SparkParticle {
    var x = 0f; var y = -999f; var z = 0f
    var vx = 0f; var vy = 0f; var vz = 0f
    var life = 0f; var maxLife = 0.5f; var scale = 0.1f
}

class DebrisParticle {
    var x = 0f; var y = -999f; var z = 0f
    var vx = 0f; var vy = 0f; var vz = 0f
    var rx = 0f; var ry = 0f; var rz = 0f
    var avx = 0f; var avy = 0f
    var life = 0f; var scale = 0.35f
}

class PebbleParticle {
    var x = 0f; var y = -999f; var z = 0f
    var vx = 0f; var vy = 0f; var vz = 0f
    var life = 0f; var size = 0.12f
}

class EmberParticle {
    var x = 0f; var y = -999f; var z = 0f
    var vx = 0f; var vy = 0f; var vz = 0f
    var life = 0f; var maxLife = 0.8f; var size = 0.1f
}

interface SimulationListener {
    fun onTelemetry(telemetry: HudTelemetry)
    fun onScoreChanged(delta: Int)
    fun onEarnCoins(amount: Int)
    fun onLivesChanged(lives: Int)
    fun onTierCleared(tier: Int, tierBonus: Int, isFinalSummit: Boolean)
    fun onGameOver()
}

class SimulationEngine(
    private val sound: SoundEngine,
    private val touch: TouchInputState,
    private val listener: SimulationListener
) {
    companion object {
        const val MAX_SPARKS = 48
        const val MAX_DEBRIS = 32
        const val PEBBLE_COUNT = 22
        const val EMBER_COUNT = 44
        private const val PI_F = PI.toFloat()
    }

    var tierData: TowerTierData = TowerGenerator.generateTowerTier(1)
        private set
    var wormVariant: WormVariant = WormVariant.STONE
        private set

    // Player runtime state
    var theta = 0f
    var radius = GameConfig.PLAYER_ORBIT_RADIUS
    var y = 1f
    var vTheta = 0f
    var vy = 0f
    var facingDir = 1f
    var rotY = -PI_F / 2f
    var grounded = true
    var groundedPlatId: String? = null
    var coyoteTimer = 0f
    var jumpBuffer = 0f
    var mantleTimer = 0f
    var mantleStartY = 0f
    var mantleTargetY = 0f
    var dashTimer = 0f
    var dashCooldown = 0f
    var dashDir = 1f
    var grappleActive = false
    var grappleTarget: GrappleAnchorData? = null
    var grappleTimer = 0f
    var activeGrappleId: String? = null
    var inAlcove = false
    var wasInAlcove = false
    var invulnTimer = 0f
    var hearts = GameConfig.STARTING_LIVES
    var maxHearts = GameConfig.STARTING_LIVES
    var stamina = 100f
    var maxStamina = 100f
    var combo = 0
    var stepSoundTimer = 0f
    var rumbleSoundTimer = 0f
    var shakeIntensity = 0f
    var hurtFlash = 0f
    var animState = ClimberAnimState.IDLE
    var speedRatio = 0f
    var wallProximity = 0.4f

    var freefallActive = false
    var freefallTimer = 0f
    var tierCompleted = false
    private var prevJumpHeld = false

    // Camera state
    var camTheta = 0f
    var camY = 4.8f
    var camDist = GameConfig.CAMERA_Z
    var camYaw = 0f
    var camPitch = -0.14f
    var camRoll = 0f
    var camPosX = 0f
    var camPosY = 5.5f
    var camPosZ = 16.5f
    var camLookX = 0f
    var camLookY = 2.5f
    var camLookZ = 0f

    // Worm AI state
    var wormHeadTheta = 0f
    var wormHeadY = 4.6f
    var wormHeadRadius = GameConfig.TOWER_RADIUS + 3.1f
    var wormCoilDir = 1f
    var wormAiState = WormAIState.PATROL
    var wormStateTimer = 4.5f
    var wormJawOpen = 0.2f
    var wormTargetTheta = 0f
    var wormTargetY = 1f
    var wormLungeHitDone = false

    var twinTheta = 0f
    var twinY = 7.4f
    var twinRadius = GameConfig.TOWER_RADIUS + 3.4f
    var twinJawOpen = 0.25f

    // Breach telegraph
    var breachActive = false
    var breachTheta = 0f
    var breachY = 2f
    var breachIntensity = 0f

    // World sync maps
    val crumbleMap = HashMap<String, CrumbleRuntime>()
    val collectedCoins = HashSet<String>()

    // Particles
    val sparks = Array(MAX_SPARKS) { SparkParticle() }
    private var sparkCursor = 0
    val debris = Array(MAX_DEBRIS) { DebrisParticle() }
    private var debrisCursor = 0
    val pebbles = Array(PEBBLE_COUNT) { PebbleParticle() }
    private var pebbleCursor = 0
    private var pebbleAccum = 0f
    val embers = Array(EMBER_COUNT) { EmberParticle() }
    private var emberCursor = 0
    private var emberAccum = 0f

    var totalTime = 0f
        private set

    // Synchronized external commands from ViewModel
    @Volatile var phase: GamePhase = GamePhase.START
    @Volatile var isPaused: Boolean = false
    @Volatile var assistOn: Boolean = false
    @Volatile var progression: PlayerProgression = PlayerProgression()

    private var activeResetToken = -1
    @Volatile private var requestedResetToken = 0
    @Volatile private var requestedTier = 1
    @Volatile var tierMeshRebuildVersion = 0
        private set

    private var lastHud = HudTelemetry()

    init {
        resetForTier(1, progression)
    }

    fun requestReset(tier: Int) {
        requestedTier = tier.coerceIn(1, GameConfig.TOTAL_TIERS)
        requestedResetToken++
    }

    private fun resetForTier(tierNum: Int, prog: PlayerProgression) {
        val tier = tierNum.coerceIn(1, GameConfig.TOTAL_TIERS)
        tierData = TowerGenerator.generateTowerTier(tier)
        wormVariant = wormVariantForTier(tier)
        tierMeshRebuildVersion++

        val eff = getEffectiveStats(prog)
        theta = tierData.spawnTheta
        radius = GameConfig.PLAYER_ORBIT_RADIUS
        y = tierData.spawnY
        vTheta = 0f
        vy = 0f
        facingDir = if (tier % 2 == 1) 1f else -1f
        rotY = if (facingDir > 0f) -PI_F / 2f else PI_F / 2f
        grounded = true
        groundedPlatId = tierData.platforms.firstOrNull()?.id
        coyoteTimer = 0f
        jumpBuffer = 0f
        mantleTimer = 0f
        dashTimer = 0f
        dashCooldown = 0f
        grappleActive = false
        grappleTarget = null
        activeGrappleId = null
        inAlcove = false
        wasInAlcove = false
        invulnTimer = 0.6f
        hearts = GameConfig.STARTING_LIVES
        maxHearts = GameConfig.STARTING_LIVES
        stamina = eff.maxStamina
        maxStamina = eff.maxStamina
        combo = 0
        shakeIntensity = 0f
        hurtFlash = 0f
        animState = ClimberAnimState.IDLE
        freefallActive = false
        freefallTimer = 0f
        tierCompleted = false
        prevJumpHeld = false

        camTheta = tierData.spawnTheta
        camY = tierData.spawnY + 3.8f
        camDist = GameConfig.CAMERA_Z
        camYaw = tierData.spawnTheta
        camPitch = -0.14f
        camRoll = 0f

        crumbleMap.clear()
        collectedCoins.clear()
        breachActive = false
        breachIntensity = 0f

        wormHeadTheta = tierData.spawnTheta + PI_F * 0.78f
        wormHeadY = tierData.spawnY + 3.6f
        wormHeadRadius = GameConfig.TOWER_RADIUS + 3.1f
        wormCoilDir = 1f
        wormAiState = WormAIState.PATROL
        wormStateTimer = max(2.8f, 5.0f - tier * 0.1f)
        wormJawOpen = 0.2f
        wormLungeHitDone = false

        twinTheta = tierData.spawnTheta - PI_F * 0.78f
        twinY = tierData.spawnY + 6.4f
        twinRadius = GameConfig.TOWER_RADIUS + 3.4f
        twinJawOpen = 0.24f

        for (d in debris) d.life = 0f
        for (s in sparks) s.life = 0f
        for (pb in pebbles) pb.life = 0f
        for (em in embers) em.life = 0f

        val initHud = HudTelemetry(
            inAlcove = false,
            wormState = WormAIState.PATROL,
            wormVariant = wormVariant,
            wormWarning = 0f,
            grappleReady = false,
            altitudePct = 0,
            staminaPct = 100,
            combo = 0,
            hearts = hearts,
            maxHearts = maxHearts,
            freefalling = false
        )
        lastHud = initHud
        listener.onTelemetry(initHud)
    }

    fun step(deltaSec: Float, aspectRatio: Float) {
        if (requestedResetToken != activeResetToken) {
            activeResetToken = requestedResetToken
            resetForTier(requestedTier, progression)
        }

        val rawDt = min(deltaSec, 0.05f)
        totalTime += rawDt
        val t = totalTime
        val tier = tierData.tier

        // Showcase idle orbit when not in PLAYING
        if (phase != GamePhase.PLAYING) {
            val orbitAngle = tierData.spawnTheta + sin(t * 0.28f) * 0.65f
            camTheta = orbitAngle
            val pullback =
                if (aspectRatio < 1f) min(1.5f, 1f / sqrt(max(aspectRatio, 0.45f))) else 1f
            val dist = (GameConfig.CAMERA_Z + 1.8f) * pullback
            val targetY = tierData.spawnY + 3.6f + sin(t * 0.35f) * 1.2f
            val desiredX = sin(orbitAngle) * dist
            val desiredY = targetY + 4.2f
            val desiredZ = cos(orbitAngle) * dist
            val k = min(1f, rawDt * 3f)
            camPosX = lerp(camPosX, desiredX, k)
            camPosY = lerp(camPosY, desiredY, k)
            camPosZ = lerp(camPosZ, desiredZ, k)
            camLookX = 0f
            camLookY = targetY - 0.3f
            camLookZ = 0f

            wormHeadTheta += rawDt * 0.42f
            wormHeadY = tierData.spawnY + 4.8f + sin(t * 0.7f) * 2.2f
            wormJawOpen = 0.25f + sin(t * 2.1f) * 0.18f
            if (wormVariant == WormVariant.TWIN) {
                twinTheta -= rawDt * 0.5f
                twinY = tierData.spawnY + 7.2f + cos(t * 0.85f) * 1.8f
            }
            updateEmbers(rawDt)
            return
        }

        if (isPaused) return

        // --- 0. Dramatic Slow-Motion Freefall ---
        if (freefallActive) {
            val slowDt = rawDt * 0.28f
            freefallTimer -= rawDt
            radius = lerp(radius, GameConfig.PLAYER_ORBIT_RADIUS + 3.4f, rawDt * 1.6f)
            theta += (vTheta / max(5f, radius)) * slowDt
            vy += GameConfig.GRAVITY * 0.65f * slowDt
            y += vy * slowDt
            rotY += rawDt * 1.8f
            shakeIntensity = max(0f, shakeIntensity - rawDt * 0.5f)
            animState = ClimberAnimState.FREEFALL

            val wx = sin(theta) * radius
            val wz = cos(theta) * radius
            val pullback =
                if (aspectRatio < 1f) min(1.5f, 1f / sqrt(max(aspectRatio, 0.45f))) else 1f
            val dist = (GameConfig.CAMERA_Z + 4.5f) * pullback
            camTheta += TowerGenerator.wrapAngleDelta(theta - camTheta) * min(1f, rawDt * 3.5f)
            camY = lerp(camY, y + 6.8f, min(1f, rawDt * 3.5f))
            val k = min(1f, rawDt * 5f)
            camPosX = lerp(camPosX, sin(camTheta) * dist, k)
            camPosY = lerp(camPosY, camY, k)
            camPosZ = lerp(camPosZ, cos(camTheta) * dist, k)
            camLookX = wx * 0.65f
            camLookY = y - 1.2f
            camLookZ = wz * 0.65f
            camRoll = lerp(camRoll, 0.14f, min(1f, rawDt * 3f))

            if (!lastHud.freefalling) {
                val next = lastHud.copy(hearts = 0, freefalling = true)
                lastHud = next
                listener.onTelemetry(next)
            }
            updateParticles(rawDt, t)
            if (freefallTimer <= 0f) {
                freefallActive = false
                breachActive = false
                listener.onGameOver()
            }
            return
        }

        val dt = rawDt
        val stats = getEffectiveStats(progression)
        val extraAssist = assistOn

        // --- 1. Touch Input Shaping ---
        var moveX = 0f
        var moveY = 0f
        if (touch.stickActive) {
            val sx = touch.stickX
            val sy = touch.stickY
            val r = hypot(sx, sy)
            if (r > GameConfig.TOUCH_DEAD_ZONE) {
                val norm = ((r - GameConfig.TOUCH_DEAD_ZONE) / (1f - GameConfig.TOUCH_DEAD_ZONE)).coerceIn(0f, 1f)
                val k = norm.pow(GameConfig.TOUCH_STEER_EXPO) / r
                moveX = sx * k
                moveY = sy * k
            }
        }

        val jumpHeld = touch.jumpHeld
        val jumpTap = touch.jumpTapPending
        touch.jumpTapPending = false
        val jumpPressed = (jumpHeld && !prevJumpHeld) || jumpTap
        prevJumpHeld = jumpHeld

        val grapplePressed = touch.grappleTapPending
        touch.grappleTapPending = false

        val dashPressed = touch.dashTapPending
        touch.dashTapPending = false

        // Timers
        maxStamina = stats.maxStamina
        if (invulnTimer > 0f) invulnTimer = max(0f, invulnTimer - dt)
        if (dashCooldown > 0f) dashCooldown = max(0f, dashCooldown - dt)
        if (shakeIntensity > 0f) shakeIntensity = max(0f, shakeIntensity - dt * 1.45f)
        if (hurtFlash > 0f) hurtFlash = max(0f, hurtFlash - dt)

        if (grounded && dashTimer <= 0f && mantleTimer <= 0f) {
            val regenMult = if (inAlcove) 2.2f else 1.0f
            stamina = min(maxStamina, stamina + stats.staminaRegen * regenMult * dt)
        }

        // --- 2. Update Crumbling Platforms ---
        val crumbleDelay = GameConfig.CRUMBLE_DELAY * (if (extraAssist) 1.35f else 1.0f)
        for (plat in tierData.platforms) {
            if (plat.kind != PlatformKind.CRUMBLE) continue
            val rt = crumbleMap[plat.id] ?: continue
            if (rt.stage == CrumbleStage.SHAKING) {
                rt.timer -= dt
                if (rt.timer <= 0f) {
                    rt.stage = CrumbleStage.FALLEN
                    rt.timer = 3.4f
                    shakeIntensity = max(shakeIntensity, 0.28f)
                    sound.playChiptuneExplosion()
                    spawnDebrisChunks(plat)
                }
            } else if (rt.stage == CrumbleStage.FALLEN) {
                rt.timer -= dt
                if (rt.timer <= 0f) {
                    rt.stage = CrumbleStage.SOLID
                }
            }
        }

        // --- 3. Grapple Target Lock & Trigger ---
        val grappleMaxRange = stats.grappleRange * (if (extraAssist) 1.2f else 1.0f)
        val bestAnchor = findBestGrappleAnchor(theta, y, grappleMaxRange)
        activeGrappleId = bestAnchor?.id

        if (grapplePressed && bestAnchor != null && !grappleActive) {
            grappleActive = true
            grappleTarget = bestAnchor
            grappleTimer = 0.42f
            grounded = false
            mantleTimer = 0f
            inAlcove = false
            stamina = max(0f, stamina - 10f * stats.staminaDrainScale)
            sound.playSwordClash()
            spawnSparks(
                sin(bestAnchor.theta) * bestAnchor.radius,
                bestAnchor.y - 0.3f,
                cos(bestAnchor.theta) * bestAnchor.radius,
                10,
                4.2f
            )
        }

        // --- 4. Dash Trigger ---
        val dashStaminaCost = 20f * stats.staminaDrainScale
        if (dashPressed && dashCooldown <= 0f && !grappleActive && stamina >= dashStaminaCost * 0.6f) {
            dashTimer = 0.2f
            dashCooldown = stats.dashCooldown
            stamina = max(0f, stamina - dashStaminaCost)
            dashDir = if (abs(moveX) > 0.15f) sign(moveX) else facingDir
            facingDir = dashDir
            sound.playRetroJump()
            spawnSparks(sin(theta) * radius, y + 0.6f, cos(theta) * radius, 8, 3.5f)
        }

        // --- 5. Swept Polar Parkour Kinematics ---
        val coyoteWindow = 0.19f + (if (extraAssist) 0.06f else 0f)
        if (jumpPressed) {
            jumpBuffer = 0.18f
        } else if (jumpBuffer > 0f) {
            jumpBuffer = max(0f, jumpBuffer - dt)
        }

        if (grappleActive && grappleTarget != null) {
            val anchor = grappleTarget!!
            val dTheta = TowerGenerator.wrapAngleDelta(anchor.theta - theta)
            val targetY = anchor.y + 0.6f
            theta += dTheta * min(1f, dt * stats.grappleZipRate)
            y = lerp(y, targetY, min(1f, dt * (stats.grappleZipRate * 0.92f)))
            radius = lerp(radius, GameConfig.PLAYER_ORBIT_RADIUS, dt * 10f)
            vy = 8.2f
            grappleTimer -= dt
            if (abs(dTheta) > 0.02f) facingDir = sign(dTheta)
            val distToApex = hypot(dTheta * GameConfig.PLAYER_ORBIT_RADIUS, targetY - y)
            if (grappleTimer <= 0f || distToApex < 0.85f) {
                grappleActive = false
                grappleTarget = null
                vy = max(8.8f, stats.jumpVelocity * 0.76f)
                vTheta = facingDir * stats.climbSpeed * 0.65f
            }
        } else if (mantleTimer > 0f) {
            mantleTimer = max(0f, mantleTimer - dt)
            val frac = 1f - mantleTimer / 0.16f
            y = lerp(mantleStartY, mantleTargetY, frac)
            vy = 0f
            if (mantleTimer <= 0f) {
                y = mantleTargetY
                grounded = true
                sound.playJumpLandingThud()
            }
        } else {
            val targetVTheta =
                if (dashTimer > 0f) dashDir * stats.dashSpeed else moveX * stats.climbSpeed
            if (dashTimer > 0f) {
                dashTimer = max(0f, dashTimer - dt)
                vy = max(vy, 0.5f)
            }
            val rate =
                if (abs(moveX) > 0.05f) GameConfig.MOVE_APPROACH_RATE else GameConfig.MOVE_RETURN_RATE
            vTheta = approach(vTheta, targetVTheta, rate, dt)

            if (abs(moveX) > 0.12f) {
                facingDir = sign(moveX)
            }

            if (grounded) {
                coyoteTimer = coyoteWindow
            } else {
                coyoteTimer = max(0f, coyoteTimer - dt)
            }

            if (jumpBuffer > 0f && coyoteTimer > 0f) {
                vy = stats.jumpVelocity
                grounded = false
                coyoteTimer = 0f
                jumpBuffer = 0f
                inAlcove = false
                sound.playRetroJump()
                spawnSparks(sin(theta) * radius, y + 0.1f, cos(theta) * radius, 7, 3.0f)
            }

            val effectiveGravity = GameConfig.GRAVITY * stats.gravityScale
            if (!jumpHeld && vy > 4.2f && dashTimer <= 0f) {
                vy += effectiveGravity * 1.12f * dt
            }

            val prevY = y
            theta += (vTheta / max(4.5f, radius)) * dt
            vy += effectiveGravity * dt
            vy = max(vy, -24f)
            y += vy * dt

            var landedPlat: PlatformData? = null
            var mantlePlat: PlatformData? = null

            for (plat in tierData.platforms) {
                if (plat.kind == PlatformKind.CRUMBLE) {
                    val rt = crumbleMap[plat.id]
                    if (rt != null && rt.stage == CrumbleStage.FALLEN) continue
                }
                val angMargin = 0.068f
                val dAng = abs(TowerGenerator.wrapAngleDelta(theta - plat.theta))
                if (dAng > plat.arcSpan * 0.5f + angMargin) continue

                if (vy <= 0f && prevY >= plat.y - 0.22f && y <= plat.y + 0.12f) {
                    if (landedPlat == null || plat.y > landedPlat.y) {
                        landedPlat = plat
                    }
                } else if (
                    !grounded &&
                    y < plat.y - 0.12f &&
                    y >= plat.y - stats.mantleReach &&
                    vy > -10.5f &&
                    stamina >= 6f &&
                    dAng <= plat.arcSpan * 0.5f + 0.15f
                ) {
                    if (mantlePlat == null || plat.y > mantlePlat.y) {
                        mantlePlat = plat
                    }
                }
            }

            if (landedPlat != null) {
                val impactVy = -vy
                y = landedPlat.y
                vy = 0f
                if (!grounded && impactVy > 4.5f) {
                    sound.playJumpLandingThud()
                    spawnSparks(sin(theta) * radius, y + 0.05f, cos(theta) * radius, 6, 2.4f)
                }
                grounded = true
                groundedPlatId = landedPlat.id
                if (landedPlat.kind == PlatformKind.CRUMBLE) {
                    val rt = crumbleMap[landedPlat.id]
                    if (rt == null) {
                        crumbleMap[landedPlat.id] = CrumbleRuntime(CrumbleStage.SHAKING, crumbleDelay)
                    } else if (rt.stage == CrumbleStage.SOLID) {
                        rt.stage = CrumbleStage.SHAKING
                        rt.timer = crumbleDelay
                    }
                }
            } else if (mantlePlat != null) {
                mantleTimer = 0.16f
                mantleStartY = y
                mantleTargetY = mantlePlat.y
                vy = 0f
                groundedPlatId = mantlePlat.id
                stamina = max(0f, stamina - 12f * stats.staminaDrainScale)
            } else {
                grounded = false
                groundedPlatId = null
            }

            if (grounded && abs(vTheta) > 2.2f) {
                stepSoundTimer -= dt
                if (stepSoundTimer <= 0f) {
                    sound.playFootstepStone()
                    stepSoundTimer = 0.28f
                }
            }
        }

        // --- 6. Recessed Emerald Safe Alcoves ---
        var activeAlcove: AlcoveData? = null
        for (a in tierData.alcoves) {
            val halfClearAng = asin(min(0.85f, (a.width * 0.5f - 0.32f) / GameConfig.TOWER_RADIUS))
            val dAng = abs(TowerGenerator.wrapAngleDelta(theta - a.theta))
            if (dAng <= halfClearAng && abs(y - a.y) < 1.25f) {
                activeAlcove = a
                break
            }
        }
        val wantsAlcove =
            activeAlcove != null && grounded && (moveY > 0.12f || (inAlcove && moveY >= -0.22f))
        inAlcove = wantsAlcove
        if (inAlcove && !wasInAlcove) {
            sound.playPowerupChime()
        }
        wasInAlcove = inAlcove

        val targetRadius = if (inAlcove) {
            GameConfig.ALCOVE_DEPTH_RADIUS
        } else {
            GameConfig.PLAYER_ORBIT_RADIUS - (moveY * 0.35f).coerceIn(-0.35f, 0.3f)
        }
        radius = lerp(radius, targetRadius, min(1f, dt * (if (inAlcove) 9.5f else 13.5f)))

        // --- 7. Pressurized Steam Vents ---
        for (v in tierData.steamVents) {
            val dAng = abs(TowerGenerator.wrapAngleDelta(theta - v.theta))
            if (dAng < 0.14f && y >= v.y - 0.35f && y <= v.y + 1.4f && vy < 11f) {
                vy = GameConfig.STEAM_BOOST_VELOCITY
                grounded = false
                inAlcove = false
                sound.playRetroJump()
                spawnSparks(sin(v.theta) * v.radius, v.y + 0.5f, cos(v.theta) * v.radius, 10, 5.0f)
            }
        }

        // --- 8. Swinging Iron-Chain Braziers ---
        for (b in tierData.braziers) {
            val swing = sin(t * b.swingSpeed + b.phase) * b.swingAmplitude
            val bowlTheta = b.theta + (sin(swing) * b.chainLength) / b.radius
            val bowlY = b.pivotY - cos(swing) * b.chainLength
            val dAng = TowerGenerator.wrapAngleDelta(theta - bowlTheta)
            val dist = hypot(dAng * radius, y + 0.9f - bowlY)
            if (dist < 0.95f && !inAlcove && dashTimer <= 0f) {
                damagePlayer(if (dAng >= 0f) 1f else -1f)
            }
        }

        // --- 9. Collectible Gold Coins ---
        val collectRadius = if (extraAssist) 1.45f else 1.15f
        var newlyCollected = 0
        for (c in tierData.coins) {
            if (collectedCoins.contains(c.id)) continue
            val dAng = TowerGenerator.wrapAngleDelta(theta - c.theta)
            val dist = hypot(dAng * radius, y + 0.9f - c.y)
            if (dist < collectRadius) {
                collectedCoins.add(c.id)
                newlyCollected++
                combo++
                sound.playCoinPickup()
                spawnSparks(sin(c.theta) * c.radius, c.y, cos(c.theta) * c.radius, 8, 3.8f)
            }
        }
        if (newlyCollected > 0) {
            val bonus = newlyCollected * GameConfig.COIN_SCORE_VALUE + min(combo, 10) * 5
            listener.onScoreChanged(bonus)
            listener.onEarnCoins(newlyCollected * 5)
        }

        // --- 10. Giant Chitinous Leviathan Worm + Breach Telegraphing + Twin Variant ---
        val aggroScale =
            GameConfig.WORM_AGGRESSION *
                (0.85f + ((tier - 1).toFloat() / (GameConfig.TOTAL_TIERS - 1).toFloat()) * 0.65f) *
                (if (extraAssist) 0.78f else 1.0f)

        wormStateTimer -= dt
        when (wormAiState) {
            WormAIState.PATROL -> {
                breachActive = false
                breachIntensity = 0f
                wormHeadTheta += dt * (0.58f * aggroScale) * wormCoilDir
                val desiredY = lerp(wormHeadY, y + 1.8f, dt * 1.4f)
                wormHeadY = desiredY + sin(t * 2.2f) * 0.03f
                wormHeadRadius = lerp(wormHeadRadius, GameConfig.TOWER_RADIUS + 3.2f, dt * 3f)
                wormJawOpen = lerp(wormJawOpen, 0.22f, dt * 4f)

                if (wormStateTimer <= 0f && !inAlcove) {
                    val telegraphDur = if (extraAssist) 1.8f else max(1.08f, 1.5f - tier * 0.018f)
                    wormAiState = WormAIState.TELEGRAPH
                    wormStateTimer = telegraphDur
                    wormTargetTheta = theta
                    wormTargetY = y + 0.95f
                    wormCoilDir = if (TowerGenerator.wrapAngleDelta(theta - wormHeadTheta) >= 0f) 1f else -1f
                    wormLungeHitDone = false

                    breachActive = true
                    breachTheta = theta - wormCoilDir * 0.58f
                    breachY = y + 1.15f
                    breachIntensity = 0.25f
                    shakeIntensity = max(shakeIntensity, 0.26f)
                    rumbleSoundTimer = 0.35f
                    sound.playJumpLandingThud()
                    sound.playChiptuneExplosion()
                }
            }

            WormAIState.TELEGRAPH -> {
                if (inAlcove) {
                    wormAiState = WormAIState.COOLDOWN
                    wormStateTimer = 3.2f
                    breachActive = false
                } else {
                    wormTargetTheta = theta
                    wormTargetY = y + 0.95f
                    val dAng = TowerGenerator.wrapAngleDelta(wormTargetTheta - wormHeadTheta)
                    val s = if (dAng == 0f) 1f else sign(dAng)
                    val desiredAng = wormTargetTheta - s * 1.08f
                    wormHeadTheta += TowerGenerator.wrapAngleDelta(desiredAng - wormHeadTheta) * min(1f, dt * 3.8f)
                    wormHeadY = lerp(wormHeadY, wormTargetY + 0.45f, dt * 4f)
                    wormHeadRadius = lerp(wormHeadRadius, GameConfig.TOWER_RADIUS + 3.5f, dt * 4f)
                    wormJawOpen = lerp(wormJawOpen, 0.94f, dt * 6f)

                    breachActive = true
                    breachIntensity = min(1.0f, breachIntensity + dt * 0.72f)
                    shakeIntensity = max(shakeIntensity, 0.12f + breachIntensity * 0.2f)
                    rumbleSoundTimer -= dt
                    if (rumbleSoundTimer <= 0f) {
                        sound.playJumpLandingThud()
                        rumbleSoundTimer = 0.42f
                    }
                    if (wormStateTimer <= 0f) {
                        wormAiState = WormAIState.LUNGE
                        wormStateTimer = 0.95f
                        wormCoilDir =
                            if (TowerGenerator.wrapAngleDelta(wormTargetTheta - wormHeadTheta) >= 0f) 1f else -1f
                        shakeIntensity = max(shakeIntensity, 0.56f)
                        sound.playChiptuneExplosion()
                        spawnSparks(
                            sin(breachTheta) * (GameConfig.TOWER_RADIUS + 0.4f),
                            breachY,
                            cos(breachTheta) * (GameConfig.TOWER_RADIUS + 0.4f),
                            14,
                            5.5f
                        )
                    }
                }
            }

            WormAIState.LUNGE -> {
                val lungeSpeed =
                    (if (wormVariant == WormVariant.ARMORED) 2.95f else 2.68f) * aggroScale
                wormHeadTheta += wormCoilDir * lungeSpeed * dt
                wormHeadY = lerp(wormHeadY, wormTargetY, dt * 5.8f)
                wormHeadRadius = lerp(wormHeadRadius, GameConfig.PLAYER_ORBIT_RADIUS + 0.25f, dt * 7.5f)
                wormJawOpen = 1.0f
                breachIntensity = max(0.2f, breachIntensity - dt * 0.8f)

                if (!wormLungeHitDone && !inAlcove && dashTimer <= 0f) {
                    val dAng = TowerGenerator.wrapAngleDelta(theta - wormHeadTheta)
                    val hitDist = hypot(dAng * GameConfig.PLAYER_ORBIT_RADIUS, y + 0.9f - wormHeadY)
                    if (hitDist < 1.55f) {
                        wormLungeHitDone = true
                        damagePlayer(wormCoilDir)
                    }
                }
                if (wormStateTimer <= 0f) {
                    wormAiState = WormAIState.COOLDOWN
                    wormStateTimer = max(2.0f, 3.8f - tier * 0.08f)
                    breachActive = false
                }
            }

            WormAIState.COOLDOWN -> {
                breachActive = false
                wormHeadTheta += wormCoilDir * 0.95f * dt
                wormHeadRadius = lerp(wormHeadRadius, GameConfig.TOWER_RADIUS + 4.0f, dt * 3f)
                wormJawOpen = lerp(wormJawOpen, 0.15f, dt * 4f)
                if (wormStateTimer <= 0f) {
                    wormAiState = WormAIState.PATROL
                    wormStateTimer = max(2.5f, 4.9f - tier * 0.11f)
                }
            }
        }

        if (wormVariant == WormVariant.TWIN) {
            twinTheta -= wormCoilDir * (0.78f * aggroScale) * dt
            twinY = lerp(twinY, y + 1.1f + sin(t * 1.9f) * 2.4f, dt * 1.6f)
            val twinClose =
                abs(TowerGenerator.wrapAngleDelta(theta - twinTheta)) < 0.65f &&
                    abs(y + 0.9f - twinY) < 2.2f &&
                    !inAlcove
            twinRadius = lerp(
                twinRadius,
                if (twinClose) GameConfig.PLAYER_ORBIT_RADIUS + 0.4f else GameConfig.TOWER_RADIUS + 3.4f,
                dt * 4f
            )
            twinJawOpen = lerp(twinJawOpen, if (twinClose) 0.95f else 0.25f, dt * 5f)
            if (!inAlcove && dashTimer <= 0f) {
                val dAngT = TowerGenerator.wrapAngleDelta(theta - twinTheta)
                val twinDist = hypot(dAngT * GameConfig.PLAYER_ORBIT_RADIUS, y + 0.9f - twinY)
                if (twinDist < 1.25f) {
                    damagePlayer(-wormCoilDir)
                }
            }
        }

        // --- 11. Sanctuary Goal Reach & Cloud Sea Freefall Check ---
        val goalDistAng = abs(TowerGenerator.wrapAngleDelta(theta - tierData.goalTheta))
        if (!tierCompleted && goalDistAng < 0.34f && abs(y - tierData.goalY) < 1.85f) {
            tierCompleted = true
            breachActive = false
            val tierBonus = GameConfig.TIER_CLEAR_BONUS + tier * 25
            val coinReward = 20 + tier * 5
            listener.onEarnCoins(coinReward)
            if (tier >= GameConfig.TOTAL_TIERS) {
                sound.playVictoryFanfare()
                listener.onTierCleared(tier, tierBonus + 500, true)
            } else {
                sound.playLevelUpStinger()
                listener.onTierCleared(tier, tierBonus, false)
            }
            return
        }

        if (y < tierData.baseY - 7.5f && !freefallActive) {
            triggerSlowMoFreefall(facingDir)
            return
        }

        // --- 12. Sync Climber Visuals & Particles ---
        val desiredRotY = if (inAlcove && abs(vTheta) < 0.6f) {
            atan2(-sin(theta), -cos(theta))
        } else {
            val tx = cos(theta) * facingDir
            val tz = -sin(theta) * facingDir
            atan2(-tx, -tz)
        }
        val rotDelta = TowerGenerator.wrapAngleDelta(desiredRotY - rotY)
        rotY += rotDelta.coerceIn(-12f * dt, 12f * dt)

        wallProximity = (1f - (radius - GameConfig.TOWER_RADIUS) / 2.2f).coerceIn(0f, 1f)
        speedRatio = min(1f, abs(vTheta) / stats.climbSpeed)
        animState = when {
            grappleActive -> ClimberAnimState.GRAPPLE
            mantleTimer > 0f -> ClimberAnimState.MANTLE
            dashTimer > 0f -> ClimberAnimState.DASH
            !grounded -> ClimberAnimState.JUMP
            abs(vTheta) > 0.6f -> ClimberAnimState.RUN
            else -> ClimberAnimState.IDLE
        }

        updateParticles(dt, t)

        // --- 13. Smart Off-Center Orbit Camera ---
        val wormAttacking = wormAiState == WormAIState.TELEGRAPH || wormAiState == WormAIState.LUNGE
        var onWallPanel = false
        if (groundedPlatId != null) {
            for (pl in tierData.platforms) {
                if (pl.id == groundedPlatId) {
                    onWallPanel = pl.kind == PlatformKind.WALLPANEL
                    break
                }
            }
        }
        val climbingCloseWall = !inAlcove && (onWallPanel || mantleTimer > 0f)
        val horizontalLead = if (inAlcove) 0f else facingDir * 0.2f
        val leadTheta = if (inAlcove && activeAlcove != null) activeAlcove.theta else theta + horizontalLead
        camTheta += TowerGenerator.wrapAngleDelta(leadTheta - camTheta) * min(1f, dt * 6.5f)

        val targetCamY = if (inAlcove) {
            y + 2.65f
        } else {
            y + GameConfig.CAMERA_Y +
                (if (grappleActive) 1.2f else 0f) +
                (if (wormAttacking) 0.9f else 0f) -
                (if (climbingCloseWall) 0.55f else 0f)
        }
        camY = lerp(camY, targetCamY, min(1f, dt * 6.0f))

        val portraitPullback =
            if (aspectRatio < 1f) min(1.48f, 1f / sqrt(max(aspectRatio, 0.45f))) else 1f

        val contextMult = when {
            wormAttacking -> 1.24f
            grappleActive -> 1.12f
            inAlcove -> 0.88f
            climbingCloseWall -> 0.87f
            else -> 1.0f
        }
        val targetDist = GameConfig.CAMERA_Z * contextMult * portraitPullback
        camDist = lerp(camDist, targetDist, min(1f, dt * 4.5f))

        val shakeX = if (shakeIntensity > 0f) (Random.nextFloat() - 0.5f) * shakeIntensity else 0f
        val shakeY = if (shakeIntensity > 0f) (Random.nextFloat() - 0.5f) * shakeIntensity else 0f
        camRoll = if (shakeIntensity > 0f) (Random.nextFloat() - 0.5f) * shakeIntensity * 0.08f else lerp(camRoll, 0f, min(1f, dt * 12f))

        val desiredCamX = sin(camTheta) * camDist + shakeX
        val desiredCamY = camY + shakeY
        val desiredCamZ = cos(camTheta) * camDist
        val camLerp = min(1f, dt * 9f)
        camPosX = lerp(camPosX, desiredCamX, camLerp)
        camPosY = lerp(camPosY, desiredCamY, camLerp)
        camPosZ = lerp(camPosZ, desiredCamZ, camLerp)

        val wx = sin(theta) * radius
        val wz = cos(theta) * radius
        if (inAlcove) {
            camLookX = wx
            camLookY = y + 1.35f
            camLookZ = wz
        } else {
            camLookX = sin(camTheta) * 2.4f
            camLookY = y + 1.2f
            camLookZ = cos(camTheta) * 2.4f
        }

        // --- 14. Throttled HUD Telemetry Push ---
        val altPct = (((y - tierData.spawnY) / max(1f, tierData.goalY - tierData.spawnY)) * 100f)
            .roundToInt().coerceIn(0, 100)
        val stamPct = ((stamina / max(1f, maxStamina)) * 100f).roundToInt().coerceIn(0, 100)
        val wormWarn = when (wormAiState) {
            WormAIState.LUNGE -> 1f
            WormAIState.TELEGRAPH -> 0.7f
            else -> 0f
        }
        val grappleReady = bestAnchor != null
        if (
            lastHud.inAlcove != inAlcove ||
            lastHud.wormState != wormAiState ||
            lastHud.wormVariant != wormVariant ||
            lastHud.grappleReady != grappleReady ||
            abs(lastHud.altitudePct - altPct) >= 2 ||
            abs(lastHud.staminaPct - stamPct) >= 4 ||
            lastHud.combo != combo ||
            lastHud.hearts != hearts ||
            lastHud.freefalling != freefallActive
        ) {
            val next = HudTelemetry(
                inAlcove = inAlcove,
                wormState = wormAiState,
                wormVariant = wormVariant,
                wormWarning = wormWarn,
                grappleReady = grappleReady,
                altitudePct = altPct,
                staminaPct = stamPct,
                combo = combo,
                hearts = hearts,
                maxHearts = maxHearts,
                freefalling = freefallActive
            )
            lastHud = next
            listener.onTelemetry(next)
        }
    }

    private fun updateParticles(dt: Float, t: Float) {
        val g = GameConfig.GRAVITY
        for (d in debris) {
            if (d.life > 0f) {
                d.life -= dt
                d.vy += g * 0.65f * dt
                d.x += d.vx * dt
                d.y += d.vy * dt
                d.z += d.vz * dt
                d.rx += d.avx * dt
                d.ry += d.avy * dt
            }
        }
        for (sp in sparks) {
            if (sp.life > 0f) {
                sp.life -= dt
                sp.vy -= 9.5f * dt
                sp.x += sp.vx * dt
                sp.y += sp.vy * dt
                sp.z += sp.vz * dt
            }
        }
        if (breachActive) {
            pebbleAccum += dt * (18f + breachIntensity * 24f)
            val bx = sin(breachTheta) * (GameConfig.TOWER_RADIUS + 0.4f)
            val bz = cos(breachTheta) * (GameConfig.TOWER_RADIUS + 0.4f)
            val tanX = cos(breachTheta)
            val tanZ = -sin(breachTheta)
            while (pebbleAccum >= 1f) {
                pebbleAccum -= 1f
                val pb = pebbles[pebbleCursor]
                pebbleCursor = (pebbleCursor + 1) % PEBBLE_COUNT
                val spread = (Random.nextFloat() - 0.5f) * 1.9f
                pb.x = bx + tanX * spread
                pb.y = breachY + (Random.nextFloat() - 0.5f) * 1.6f
                pb.z = bz + tanZ * spread
                pb.vx = sin(breachTheta) * (1.2f + Random.nextFloat() * 2.2f) + tanX * (Random.nextFloat() - 0.5f) * 2f
                pb.vy = 0.6f + Random.nextFloat() * 1.8f
                pb.vz = cos(breachTheta) * (1.2f + Random.nextFloat() * 2.2f) + tanZ * (Random.nextFloat() - 0.5f) * 2f
                pb.life = 1.2f + Random.nextFloat() * 0.6f
                pb.size = 0.09f + Random.nextFloat() * 0.16f
            }
        }
        for (pb in pebbles) {
            if (pb.life > 0f) {
                pb.life -= dt
                pb.vy -= 18f * dt
                pb.x += pb.vx * dt
                pb.y += pb.vy * dt
                pb.z += pb.vz * dt
            }
        }
        updateEmbers(dt)
    }

    private fun updateEmbers(dt: Float) {
        val emitRate = when (wormAiState) {
            WormAIState.LUNGE -> 42f
            WormAIState.TELEGRAPH -> 30f
            else -> 12f
        }
        val hx = sin(wormHeadTheta) * wormHeadRadius
        val hz = cos(wormHeadTheta) * wormHeadRadius
        emberAccum += dt * emitRate
        while (emberAccum >= 1f) {
            emberAccum -= 1f
            val e = embers[emberCursor]
            emberCursor = (emberCursor + 1) % EMBER_COUNT
            e.x = hx + (Random.nextFloat() - 0.5f) * 1.1f
            e.y = wormHeadY + (Random.nextFloat() - 0.5f) * 0.9f
            e.z = hz + (Random.nextFloat() - 0.5f) * 1.1f
            e.vx = (Random.nextFloat() - 0.5f) * 2.8f
            e.vy = 1.6f + Random.nextFloat() * 2.8f
            e.vz = (Random.nextFloat() - 0.5f) * 2.8f
            e.maxLife = 0.55f + Random.nextFloat() * 0.55f
            e.life = e.maxLife
            e.size = 0.08f + Random.nextFloat() * 0.12f
        }
        for (e in embers) {
            if (e.life > 0f) {
                e.life -= dt
                e.x += e.vx * dt
                e.y += e.vy * dt
                e.z += e.vz * dt
                e.vy += 0.8f * dt
            }
        }
    }

    private fun findBestGrappleAnchor(theta: Float, y: Float, maxRange: Float): GrappleAnchorData? {
        var best: GrappleAnchorData? = null
        var bestScore = Float.MAX_VALUE
        val px = sin(theta) * GameConfig.PLAYER_ORBIT_RADIUS
        val pz = cos(theta) * GameConfig.PLAYER_ORBIT_RADIUS
        for (a in tierData.grapples) {
            val dy = a.y - y
            if (dy < 0.8f || dy > maxRange) continue
            val ax = sin(a.theta) * a.radius
            val az = cos(a.theta) * a.radius
            val dist = hypot(hypot(ax - px, dy), az - pz)
            if (dist <= maxRange && dist < bestScore) {
                bestScore = dist
                best = a
            }
        }
        return best
    }

    private fun triggerSlowMoFreefall(pushDir: Float) {
        if (freefallActive || tierCompleted) return
        freefallActive = true
        freefallTimer = 1.75f
        hearts = 0
        grounded = false
        grappleActive = false
        grappleTarget = null
        inAlcove = false
        vy = -4.2f
        vTheta = pushDir * 4.5f
        shakeIntensity = 0.72f
        sound.playDefeatMotif()
        spawnSparks(sin(theta) * radius, y + 1.0f, cos(theta) * radius, 18, 6.5f)
        listener.onLivesChanged(0)
    }

    private fun damagePlayer(pushDir: Float) {
        if (invulnTimer > 0f || tierCompleted || freefallActive) return
        hearts = max(0, hearts - 1)
        invulnTimer = 1.6f
        combo = 0
        shakeIntensity = 0.62f
        hurtFlash = 0.45f
        sound.playMeleePunch()
        spawnSparks(sin(theta) * radius, y + 1.0f, cos(theta) * radius, 12, 5.5f)
        if (hearts <= 0) {
            triggerSlowMoFreefall(pushDir)
        } else {
            vy = max(vy, 6.8f)
            vTheta = pushDir * 6.6f
            listener.onLivesChanged(hearts)
        }
    }

    private fun spawnDebrisChunks(plat: PlatformData) {
        for (k in 0 until 5) {
            val d = debris[debrisCursor]
            debrisCursor = (debrisCursor + 1) % MAX_DEBRIS
            val a = plat.theta + (k - 2) * 0.1f
            val r = (plat.innerRadius + plat.outerRadius) * 0.52f
            d.x = sin(a) * r
            d.y = plat.y - 0.22f
            d.z = cos(a) * r
            d.vx = sin(a) * (1.2f + Random.nextFloat() * 2.2f) + (Random.nextFloat() - 0.5f) * 1.4f
            d.vy = -0.8f - Random.nextFloat() * 2.2f
            d.vz = cos(a) * (1.2f + Random.nextFloat() * 2.2f) + (Random.nextFloat() - 0.5f) * 1.4f
            d.rx = Random.nextFloat() * PI_F
            d.ry = Random.nextFloat() * PI_F
            d.rz = Random.nextFloat() * PI_F
            d.avx = (Random.nextFloat() - 0.5f) * 7f
            d.avy = (Random.nextFloat() - 0.5f) * 7f
            d.life = 2.6f
            d.scale = 0.28f + Random.nextFloat() * 0.22f
        }
    }

    private fun spawnSparks(x: Float, y: Float, z: Float, count: Int, speed: Float = 4.5f) {
        for (i in 0 until count) {
            val p = sparks[sparkCursor]
            sparkCursor = (sparkCursor + 1) % MAX_SPARKS
            val a = Random.nextFloat() * PI_F * 2f
            val up = 0.5f + Random.nextFloat() * 1.4f
            p.x = x
            p.y = y
            p.z = z
            p.vx = cos(a) * speed * (0.4f + Random.nextFloat() * 0.7f)
            p.vy = up * speed * 0.65f
            p.vz = sin(a) * speed * (0.4f + Random.nextFloat() * 0.7f)
            p.maxLife = 0.32f + Random.nextFloat() * 0.25f
            p.life = p.maxLife
            p.scale = 0.08f + Random.nextFloat() * 0.09f
        }
    }

    private fun lerp(a: Float, b: Float, t: Float): Float = a + (b - a) * t
    private fun approach(current: Float, target: Float, rate: Float, dt: Float): Float =
        current + (target - current) * (1f - exp(-rate * dt))
}

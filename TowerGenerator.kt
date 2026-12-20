package com.example.game

import android.graphics.Color
import kotlin.math.PI
import kotlin.math.abs
import kotlin.math.asin
import kotlin.math.ceil
import kotlin.math.floor
import kotlin.math.max
import kotlin.math.min
import kotlin.math.roundToInt
import kotlin.math.sqrt

object TowerGenerator {
    private const val TWO_PI = (PI * 2.0).toFloat()
    private const val PI_F = PI.toFloat()

    /** Normalize angle into (-PI, PI] for shortest angular delta calculations. */
    fun wrapAngleDelta(delta: Float): Float {
        var d = (delta + PI_F) % TWO_PI
        if (d < 0f) d += TWO_PI
        return d - PI_F
    }

    /** Seeded Mulberry32 PRNG matching utils.ts deterministic output. */
    fun createSeededRandom(seed: Int): () -> Float {
        var s = seed
        return {
            s += 0x6d2b79f5
            var t = (s xor (s ushr 15)) * (s or 1)
            t = t xor (t + (t xor (t ushr 7)) * (t or 61))
            val u = (t xor (t ushr 14)).toLong() and 0xFFFFFFFFL
            u.toFloat() / 4294967296f
        }
    }

    private val BRICK_PALETTE = intArrayOf(
        Color.parseColor("#cbb38c"),
        Color.parseColor("#b89f79"),
        Color.parseColor("#a68f6d"),
        Color.parseColor("#d6c29e"),
        Color.parseColor("#9c8868"),
        Color.parseColor("#b2966e"),
        Color.parseColor("#8f8465"),
        Color.parseColor("#97956f"),
        Color.parseColor("#c4a272"),
        Color.parseColor("#85735c")
    )

    fun generateTowerTier(tierNum: Int): TowerTierData {
        val tier = tierNum.coerceIn(1, GameConfig.TOTAL_TIERS)
        val rng = createSeededRandom(tier * 7919 + 4219)

        val progress = (tier - 1).toFloat() / (GameConfig.TOTAL_TIERS - 1).toFloat()
        val steps = (7f + progress * 5f).roundToInt()
        val baseY = 0f

        val platforms = mutableListOf<PlatformData>()
        val alcoves = mutableListOf<AlcoveData>()
        val grapples = mutableListOf<GrappleAnchorData>()
        val steamVents = mutableListOf<SteamVentData>()
        val braziers = mutableListOf<BrazierData>()
        val coins = mutableListOf<CoinData>()
        val bricks = mutableListOf<MasonryBrickData>()

        val spawnTheta = 0f
        val spawnY = baseY + 1.0f

        platforms.add(
            PlatformData(
                id = "t$tier-start",
                kind = PlatformKind.BALCONY,
                theta = spawnTheta,
                arcSpan = 1.48f,
                y = spawnY,
                thickness = 0.72f,
                innerRadius = GameConfig.TOWER_RADIUS - 0.15f,
                outerRadius = GameConfig.TOWER_RADIUS + 2.45f,
                hasArchway = true,
                archOffsetAngle = -0.54f,
                corbelCount = 5
            )
        )

        alcoves.add(
            AlcoveData(
                id = "t$tier-alcove-start",
                theta = spawnTheta + 0.16f,
                y = spawnY,
                width = 3.35f,
                height = 3.35f,
                depth = 1.0f
            )
        )

        var lastAlcoveY = spawnY
        val dirSign = if (tier % 2 == 1) 1f else -1f
        var curTheta = spawnTheta
        var curY = spawnY

        for (i in 1..steps) {
            val isFinal = i == steps
            val roll = rng()
            val useSteam = !isFinal && tier >= 2 && i % 3 == 1 && roll < 0.65f
            val useGrapple =
                !isFinal && !useSteam && ((tier == 1 && i == 3) || (i % 3 == 2 && roll < 0.78f))
            val useCrumble =
                !isFinal && !useSteam && tier >= 2 && i > 1 && roll > 0.45f && !useGrapple
            val useWallPanel =
                !isFinal && !useSteam && !useCrumble && tier >= 3 && roll < 0.32f

            var dY = 2.05f + rng() * 0.48f + progress * 0.25f
            var dTheta = (0.62f + rng() * 0.24f + progress * 0.14f) * dirSign

            if (useSteam) {
                val prevPlat = platforms.last()
                val ventTheta =
                    prevPlat.theta + dirSign * min(prevPlat.arcSpan * 0.28f, 0.26f)
                steamVents.add(
                    SteamVentData(
                        id = "t$tier-steam-$i",
                        theta = ventTheta,
                        y = prevPlat.y,
                        radius = GameConfig.PLAYER_ORBIT_RADIUS + 0.15f,
                        boostHeight = 4.5f
                    )
                )
                dY = 3.55f + rng() * 0.5f
                dTheta = (0.58f + rng() * 0.2f) * dirSign

                for (c in 1..3) {
                    coins.add(
                        CoinData(
                            id = "t$tier-scoin-$i-$c",
                            theta = ventTheta + dTheta * (c / 4.2f),
                            y = prevPlat.y + c * 1.15f + 0.4f,
                            radius = GameConfig.PLAYER_ORBIT_RADIUS
                        )
                    )
                }
            } else if (useGrapple) {
                val anchorTheta = curTheta + dTheta * 0.55f
                val anchorY = curY + 4.35f
                grapples.add(
                    GrappleAnchorData(
                        id = "t$tier-grapple-$i",
                        theta = anchorTheta,
                        y = anchorY,
                        radius = GameConfig.TOWER_RADIUS + 1.55f
                    )
                )
                dY = 3.35f + rng() * 0.45f
                dTheta = (0.9f + rng() * 0.28f + progress * 0.12f) * dirSign

                coins.add(
                    CoinData(
                        id = "t$tier-gcoin-$i-1",
                        theta = anchorTheta - dTheta * 0.18f,
                        y = curY + 2.2f,
                        radius = GameConfig.PLAYER_ORBIT_RADIUS
                    )
                )
                coins.add(
                    CoinData(
                        id = "t$tier-gcoin-$i-2",
                        theta = anchorTheta + dTheta * 0.12f,
                        y = curY + 3.4f,
                        radius = GameConfig.PLAYER_ORBIT_RADIUS
                    )
                )
            } else {
                coins.add(
                    CoinData(
                        id = "t$tier-coin-$i-mid",
                        theta = curTheta + dTheta * 0.5f,
                        y = curY + dY * 0.65f + 1.1f,
                        radius = GameConfig.PLAYER_ORBIT_RADIUS
                    )
                )
            }

            curTheta += dTheta
            curY += dY

            val kind = when {
                isFinal -> PlatformKind.SANCTUARY
                useCrumble -> PlatformKind.CRUMBLE
                useWallPanel -> PlatformKind.WALLPANEL
                else -> PlatformKind.BALCONY
            }

            val wantsAlcoveHere =
                !isFinal &&
                    kind == PlatformKind.BALCONY &&
                    curY - lastAlcoveY >= 4.4f &&
                    (i % 3 == 0 || i == steps / 2)

            val baseArcSpan = when {
                isFinal -> 1.25f
                kind == PlatformKind.CRUMBLE -> max(0.46f, 0.62f - progress * 0.12f)
                kind == PlatformKind.WALLPANEL -> max(0.55f, 0.72f - progress * 0.1f)
                else -> max(0.68f, 0.94f - progress * 0.18f)
            }

            val arcSpan = if (wantsAlcoveHere) max(baseArcSpan, 1.18f) else baseArcSpan

            val outerRadius = when {
                isFinal -> GameConfig.TOWER_RADIUS + 2.55f
                kind == PlatformKind.WALLPANEL -> GameConfig.TOWER_RADIUS + 1.85f
                kind == PlatformKind.CRUMBLE -> GameConfig.TOWER_RADIUS + 2.05f
                wantsAlcoveHere -> GameConfig.TOWER_RADIUS + 2.45f
                else -> GameConfig.TOWER_RADIUS + 2.3f
            }

            platforms.add(
                PlatformData(
                    id = "t$tier-plat-$i",
                    kind = kind,
                    theta = curTheta,
                    arcSpan = arcSpan,
                    y = curY,
                    thickness = if (kind == PlatformKind.WALLPANEL) 0.45f else 0.64f,
                    innerRadius = GameConfig.TOWER_RADIUS - 0.15f,
                    outerRadius = outerRadius,
                    hasArchway = !isFinal && !wantsAlcoveHere && kind == PlatformKind.BALCONY && i % 3 == 1,
                    archOffsetAngle = -dirSign * (arcSpan * 0.22f),
                    corbelCount = if (isFinal || wantsAlcoveHere) 4 else if (kind == PlatformKind.BALCONY) 3 else 2
                )
            )

            if (!isFinal && rng() < 0.75f) {
                coins.add(
                    CoinData(
                        id = "t$tier-pcoin-$i",
                        theta = curTheta,
                        y = curY + 0.95f,
                        radius = GameConfig.PLAYER_ORBIT_RADIUS
                    )
                )
            }

            if (wantsAlcoveHere) {
                alcoves.add(
                    AlcoveData(
                        id = "t$tier-alcove-$i",
                        theta = curTheta,
                        y = curY,
                        width = 3.35f,
                        height = 3.35f,
                        depth = 1.0f
                    )
                )
                lastAlcoveY = curY
            }

            if (
                !isFinal &&
                tier >= 3 &&
                i >= 2 &&
                i < steps - 1 &&
                (i % 4 == 2 || (tier >= 10 && i % 3 == 1))
            ) {
                braziers.add(
                    BrazierData(
                        id = "t$tier-brazier-$i",
                        theta = curTheta - dTheta * 0.45f,
                        pivotY = curY + 3.4f,
                        chainLength = 2.75f,
                        radius = GameConfig.PLAYER_ORBIT_RADIUS + 0.1f,
                        swingAmplitude = 0.46f + progress * 0.24f,
                        swingSpeed = 1.7f + progress * 0.9f + (rng() - 0.5f) * 0.25f,
                        phase = rng() * TWO_PI
                    )
                )
            }
        }

        // 3D staggered running-bond stone bricks around the tower shaft
        val brickMinY = baseY - 11.5f
        val brickMaxY = curY + 8.5f
        val courseHeight = 0.78f
        val bricksPerRing = 20
        val arcStep = TWO_PI / bricksPerRing
        val baseBrickW = (TWO_PI * GameConfig.TOWER_RADIUS) / bricksPerRing
        val totalCourses = ceil((brickMaxY - brickMinY) / courseHeight).toInt()
        val maxTiltRad = (1.5f * PI_F) / 180f

        for (row in 0 until totalCourses) {
            val rowY = brickMinY + row * courseHeight
            val staggerOffset = (row % 2) * (arcStep * 0.5f)

            for (col in 0 until bricksPerRing) {
                val theta = col * arcStep + staggerOffset + (rng() - 0.5f) * 0.012f

                val hitsAlcove = alcoves.any { a ->
                    val halfAng = asin(min(0.92f, (a.width * 0.5f + 0.18f) / GameConfig.TOWER_RADIUS))
                    val dAng = abs(wrapAngleDelta(theta - a.theta))
                    if (dAng >= halfAng) return@any false
                    val springY = a.y + (a.height - 1.05f)
                    val archFrac = min(1f, dAng / halfAng)
                    val archCeilingY = springY + sqrt(max(0f, 1f - archFrac * archFrac)) * 1.15f
                    rowY > a.y - 0.18f && rowY < archCeilingY + 0.18f
                }
                if (hitsAlcove) continue

                val isProtrudingHeader = rng() < 0.14f
                val microRadialOffset = ((row * 7 + col * 3) % 5) * 0.0035f
                val microYOffset = (((row * 5 + col * 11) % 3) - 1) * 0.004f
                val radialJitter =
                    (rng() - 0.5f) * 0.09f + (if (isProtrudingHeader) 0.095f else 0f) + microRadialOffset
                val radius = GameConfig.TOWER_RADIUS - 0.08f + radialJitter

                val wScale = baseBrickW * (0.91f + rng() * 0.07f)
                val hScale = courseHeight * (0.87f + rng() * 0.07f)
                val dScale = 0.44f + (if (isProtrudingHeader) 0.14f else rng() * 0.08f)
                val colorInt = BRICK_PALETTE[floor(rng() * BRICK_PALETTE.size).toInt().coerceIn(0, BRICK_PALETTE.lastIndex)]

                bricks.add(
                    MasonryBrickData(
                        theta = theta,
                        y = rowY + (rng() - 0.5f) * 0.025f + microYOffset,
                        radius = radius,
                        scaleX = wScale,
                        scaleY = hScale,
                        scaleZ = dScale,
                        pitch = (rng() - 0.5f) * 2f * maxTiltRad,
                        yawJitter = (rng() - 0.5f) * 2f * maxTiltRad,
                        roll = (rng() - 0.5f) * 2f * maxTiltRad,
                        colorInt = colorInt
                    )
                )
            }
        }

        return TowerTierData(
            tier = tier,
            baseY = baseY,
            goalY = curY,
            goalTheta = curTheta,
            spawnTheta = spawnTheta,
            spawnY = spawnY,
            platforms = platforms,
            alcoves = alcoves,
            grapples = grapples,
            steamVents = steamVents,
            braziers = braziers,
            coins = coins,
            bricks = bricks
        )
    }
}
